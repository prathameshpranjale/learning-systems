# API Design
> REST resources, errors, pagination, idempotency, versioning, auth and rate limiting.
@@lesson Designing REST resources
Model **nouns**, and let HTTP methods be the verbs.

| Action | Request | Success |
|---|---|---|
| List | `GET /orders?status=paid` | 200 |
| Create | `POST /orders` | 201 + `Location` header |
| Read | `GET /orders/42` | 200 |
| Replace | `PUT /orders/42` | 200 or 204 (201 if it creates) |
| Change part | `PATCH /orders/42` | 200 |
| Delete | `DELETE /orders/42` | 204 |
| Business action | `POST /orders/42/cancel` | 200 or 202 |

## Conventions
- Plural nouns, consistent naming, and one case style for JSON fields.
- Nest at most one level: `/users/7/orders` is fine. Deeper paths become rigid.
- Send times in ISO 8601 UTC: `2026-12-25T10:15:00Z`.
- Send money as integer minor units plus a currency: `{"amount": 49900, "currency": "INR"}`.
- Use hard-to-guess public IDs (UUID or prefixed random). They are **not** a replacement for authorisation checks.

A small URL tree shows most of these rules at once:

```tree
/v1
  /users/{id} | one user
    /orders | orders of this user, one level of nesting
  /orders | the list, and POST to create
    /{id} | GET, PATCH, DELETE
      /cancel | POST only, a business action
```

## Return an object, not a bare list
```json
{
  "data": [{ "id": "ord_9f2", "status": "paid" }],
  "next_cursor": "eyJpZCI6OTAwfQ"
}
```
An object lets you add fields later without breaking clients.

## Long-running work
```seq
Client -> API: POST /reports
API --> Client: 202 Accepted, Location: /reports/81
Client -> API: GET /reports/81
API --> Client: 200 status: running
Client -> API: GET /reports/81
API --> Client: 200 status: done, download_url
```
Alternatively, call the client back with a **webhook**. Cancelling, progress, repeated starts and crashes are in the lesson "Long-running operations: start, watch, cancel, repeat".

```real
Where: The backend of a grocery app. The phone app, the picker's handheld device and the finance team's scripts all use the same `/orders` resource. Good nouns and stable IDs let three very different clients work without three separate APIs.
Problem: Money was sent as a decimal number, `449.9`. The app showed 449.90, a script added floating point values, and the monthly total differed from the bank by a few rupees. Nobody could say which number was right.
Fix: Send integers in the smallest unit with a currency, `{"amount": 44990, "currency": "INR"}`. Only the screen formats it. Add the new field next to the old one, move each client, then remove the decimal field.
Problem: The monthly report ran inside `GET /reports/march` and took 90 seconds. The proxy cut the request after 60 seconds, users pressed refresh, and four copies of the same heavy query ran at once.
Fix: `POST /reports` creates a job and returns 202 with a URL to check. The same user and month return the existing job, so refreshing costs nothing. The finished file is offered as a short-lived download link.
```

@@lesson Errors, validation and pagination
## One error format everywhere
```json
{
  "error": {
    "code": "INSUFFICIENT_STOCK",
    "message": "Only 2 items are left.",
    "fields": [{ "name": "quantity", "issue": "maximum is 2" }],
    "request_id": "req_7c1e"
  }
}
```

- `code` is stable and for programs. `message` is for people and may change.
- `request_id` lets support find the logs.
- Never return 200 with an error inside: it hides failures from monitoring, proxies and retry logic.
- Never leak stack traces or SQL.

## Which error wins?
A request can be wrong in several ways at once. Check in a fixed order, cheapest and safest first:

```layers
1. Who are you? | 401 when the token is missing or expired
2. Too many calls? | 429
3. Can I read the body? | 415 for a wrong format, 400 for broken JSON
4. May this role do this at all? | 403
5. Are the values valid? | 422, all field errors together
6. Does it exist, and is it yours? | 404
7. Does the current state allow it? | 409
```

The order can differ a little between teams. The important part is that a stranger gets 401 before any detail about the data, and that a rejected request changes nothing. Many systems also limit by IP address before step 1, to protect the login itself.

RFC 9457 (`application/problem+json`) is a standard format if you prefer one.

## Can the client retry?
| Response | Retry? |
|---|---|
| 400, 401, 403, 404, 422 | No, fix the request |
| 409 | After resolving the conflict |
| 429, 503 | Yes, after `Retry-After`. A POST still needs an idempotency key |
| 500, 502, 504, timeout | Yes, **if the request is idempotent** |

## Pagination
| | Offset | Cursor |
|---|---|---|
| Request | `?page=5&size=20` | `?after=abc&limit=20` |
| Jump to page N | Yes | No |
| Speed on deep pages | Slow | Constant |
| Items inserted while paging | Duplicates or gaps | Stable |
| Good for | Small admin tables | Feeds, large data, public APIs |

Sort by a unique order, such as `(created_at, id)`. Keep the cursor opaque so you can change it later. Always enforce a maximum page size.

### See the duplicate appear
Page size is 3, newest first. After the user has read page 1, order 10 arrives and pushes every row down by one.

```cells
Page 1 (offset 0): *9, *8, *7, 6, 5, 4
Order 10 arrives: 10, 9, 8, 7, 6, 5, 4
Offset 3 returns: 10, 9, 8, *7, *6, *5, 4
Cursor "after 7": 10, 9, 8, 7, *6, *5, *4
```

With an offset, the user sees order 7 twice. If a row on page 1 were deleted instead, one order would be skipped. The cursor is stable only if the sort value does not change. A list sorted by `updated_at` can still move under the reader. How a client can follow all changes, including deletions, is in the lesson "Keeping a copy in step: change feeds, sync tokens and deletions".

```real
Where: A courier company's parcel list. Shop owners scroll through thousands of parcels in the web panel, and some shops read the same list by script every ten minutes to update their own system.
Problem: A script used `?page=1`, `?page=2` while new parcels arrived at the top. Some parcels came twice and, after deletions, a few never came. Shops reported missing deliveries, but every parcel was in the database.
Fix: Page by a cursor on `(created_at, id)` with a matching index and a maximum page size. Scripts that need only changes ask for "everything after this cursor" and save the last cursor, instead of reading all pages again.
Problem: The form showed only "Bad request". Support asked for screenshots and still could not find the request in the logs, because the message had no code, no field name and no ID.
Fix: Return one error shape with a stable `code`, all field errors together and a `request_id`. Show that ID on the screen. Support pastes it into the log search and finds the line in seconds.
Story: Slack described in 2017 why it moved its Web API to cursors. With `LIMIT` and `OFFSET`, the database reads all skipped rows too, and frequent writes could make a page skip or repeat results. | https://slack.engineering/evolving-api-pagination-at-slack/
```

@@lesson Idempotency, concurrency and versioning
## The problem
A client sends `POST /payments`, the server charges the card, and the reply is lost. The client retries. Was the customer charged twice?

## Idempotency keys
```seq
Client -> API: POST /payments, Idempotency-Key: k1
note: API stores k1 and charges the card
API --> Client: response lost
Client -> API: retry with the same key k1
API --> Client: the saved response, no second charge
```

Implementation details that interviewers look for:

1. The **client** generates the key, once per intended operation.
2. Store the key with a **unique constraint**, together with the user ID. This also handles two copies arriving at the same moment.
3. If the change is only in your own database, save the key and the change in the **same transaction**.
4. Store a hash of the request. The same key with a different body is an error, usually 422.
5. Return the saved response. Expire keys after, say, 24 hours.

### When the work is outside your database
Point 3 is not enough for a card charge. A database transaction cannot roll back a call to a payment provider. So the key record gets states, and each step is saved before the next one starts:

```graph
node New request 0 0 user
node IN_PROGRESS 0 1
node DONE 1 0
node FAILED 1 2
node Ask provider 2 1
New request -> IN_PROGRESS: insert key
IN_PROGRESS -> DONE: charge confirmed
IN_PROGRESS -> FAILED: card declined
IN_PROGRESS -> Ask provider: timeout or crash
Ask provider -> DONE: it was charged
Ask provider -> FAILED: it was not
```

- A retry that finds `IN_PROGRESS` gets 409, "try again shortly".
- A retry that finds `DONE` or `FAILED` gets the saved response.
- After a timeout the result is **unknown**, not failed. A background job asks the provider, using the same key you sent with the charge.

> `Idempotency-Key` is widely used, but in December 2026 its description was still an IETF draft, not an RFC. So document your own rules: how long keys live and what each error means. Why "exactly once" is really "at least once plus a check" is shown in "Idempotency and the truth about "exactly once"" in the topic Distributed Systems.

## Concurrent edits
Return an `ETag`, a short label for this version of the object. The client sends it back in `If-Match` when it updates. If the version has changed since then, answer **412**. No silent overwriting.

```seq
Asha -> API: GET /products/9
API --> Asha: 200, ETag "5"
Ben -> API: GET /products/9
API --> Ben: 200, ETag "5"
Ben -> API: PATCH, If-Match "5"
API --> Ben: 200, ETag "6"
Asha -> API: PATCH, If-Match "5"
API --> Asha: 412, load it again
```

Without `If-Match`, the last request would silently remove Ben's change.

## Versioning
| Style | For | Against |
|---|---|---|
| `/v1/orders` | Obvious, easy to route | The URL changes |
| Header or media type | Clean URLs | Harder to test and see |

**Avoid needing a new version.** Safe changes: adding an optional field or a new endpoint. Breaking changes: removing or renaming a field, changing a type, making an input required, or changing a default. Adding an enum value can also break strict clients.

When both versions run, keep one set of business rules. The old version is only a thin translation layer:

```graph
node Old app 0 0 user
node New app 0 1 user
node v1 adapter 1 0
node v2 handler 1 1
node Order rules 2 1
node Database 3 1 store
Old app -> v1 adapter: /v1/orders
New app -> v2 handler: /v2/orders
v1 adapter -> Order rules: translate
v2 handler -> Order rules
Order rules -> Database
```

When retiring a version: announce it, send `Deprecation` and `Sunset` headers, measure who still uses it, then turn it off. `Deprecation` (RFC 9745) says since when the version should not be used. `Sunset` (RFC 8594) says when it may stop working. Their date formats differ:

```
Deprecation: @1798761600
Sunset: Thu, 01 Jul 2027 00:00:00 GMT
```

```real
Where: A UPI-style payment app on a train. The phone sends the payment, enters a tunnel and never sees the reply. The app must be able to send the same request again without moving the money a second time.
Problem: The key was created inside the retry function, so each attempt had a **new** key. The server saw three different payments and charged three times. All tests passed, because no test ever lost a reply.
Fix: Create the key once, when the user opens the confirm screen, and save it with the payment on the phone. Add a test that performs the charge, drops the reply and retries. It must end with one charge.
Problem: Two shop admins edited the same product. One changed the price, the other the description, and the price went back to the old value without any error message.
Fix: Return an `ETag`, require `If-Match`, and answer 412 when the version has changed. The screen then loads the new version and shows what differs, so the second admin decides what to keep.
Story: In a February 2017 post, Stripe explained that a client creates a unique ID for one operation, so the server can recognise a repeat. It also recommends exponential backoff with random jitter for the retries. | https://stripe.com/blog/idempotency
```

@@lesson Authentication, authorisation and rate limiting
**Authentication** is who you are. **Authorisation** is what you may do.

| Method | Good for | Notes |
|---|---|---|
| Session cookie | Your own web app | Easy to revoke |
| JWT | Services verifying without a lookup | Hard to revoke, so keep it short-lived |
| OAuth 2.0 + OIDC | Third-party access, login with a provider | Use authorisation code with PKCE |
| API key | Server-to-server | Store hashed, allow rotation |

### Where is the login state kept?
```graph
node Browser 0 0 user
node API server 1 0
node Session store 2 0 store
node Mobile app 0 1 user
node Any service 1 1
node Public key 2 1
Browser -> API server: cookie: sid=8f2
API server -> Session store: look up 8f2
Mobile app -> Any service: Bearer JWT
Any service -> Public key: check signature
```

With a session, the store decides on every request, so deleting the row logs the user out at once. With a JWT, the service already has the public key in memory and asks nobody. That is why it is fast, and also why it is hard to revoke.

## JWT facts
- Three parts: header, payload, signature. The payload is **encoded, not encrypted**. Anyone can read it.
- Verify the signature, `exp`, `iss` and `aud`, and fix the allowed algorithm on the server.
- Typical setup: an access token of about 15 minutes plus a refresh token that is rotated and stored on the server.

## The most common API vulnerability
**Broken object level authorisation**: user A requests `/orders/43`, which belongs to user B, and gets it. Check ownership on **every** request, ideally in the query itself: `WHERE id = ? AND user_id = ?`.

## Rate limiting
| Algorithm | Behaviour |
|---|---|
| Fixed window | Simple, but allows up to double the limit at the window edge |
| Sliding window log | Exact, uses more memory |
| Sliding window counter | Good approximation, cheap |
| **Token bucket** | Allows short bursts and a steady average. Popular default. |
| Leaky bucket | Smooth constant output |

The fixed window problem, with a limit of 100 per minute:

```timeline
unit s
Counter: 0-60 window 1: 100 of 100; 60-120 window 2: 100 of 100
Requests: 50-60! 100; 60-70! 100
```

Both windows are inside their limit, but the server received 200 requests in 20 seconds.

Reply with **429** and `Retry-After`. For logged-in traffic, limit by user or API key rather than IP, because a whole office can share one IP. Login and sign-up have no user yet, so limit those by IP **and** by the account name that is tried. With several servers, keep the counters in Redis and update them atomically (Lua script). Each algorithm with code is in "Rate limiting, every algorithm" in the topic Distributed Systems, and a class design with tests is in "Design round: a rate limiter as a library" in the topic Low-Level Design.

```viz bucket
```

```real
Where: A hospital booking page. Patients see their own appointments, doctors see their patients, and a partner laboratory uses an API key to upload results. One API serves three kinds of caller with very different rights.
Problem: A patient changed `/appointments/8101` to `/appointments/8102` and saw another person's visit. The login worked perfectly. The code checked that there was a user, but not that this appointment belonged to that user.
Fix: Put the owner into the query, `WHERE id = ? AND patient_id = ?`, and return 404 when nothing is found. Add an automatic test that logs in as one patient and requests the objects of another, for each endpoint.
Problem: Slow, steady copying stayed under the per-minute rate limit. The dashboards were green, although one key read far more different records in a week than any normal partner needs.
Fix: Add daily limits per key and an alert on unusual behaviour, such as the number of **different** customer IDs read. A per-second limit protects the servers. A volume limit protects the data.
Story: In January 2023, T-Mobile said that hackers had misused an API and taken data of 37 million customers. The theft began on 25 November and was detected on 5 January, more than a month later. | https://techcrunch.com/2023/01/19/t-mobile-data-breach/
```

@@lesson REST, GraphQL, gRPC and real-time
| | REST | GraphQL | gRPC |
|---|---|---|---|
| Format | Usually JSON | JSON | Protobuf (binary) |
| Contract | OpenAPI, optional | Schema, required | `.proto`, required |
| Strength | Simple, cacheable, universal | Client picks its fields | Fast, typed, streaming |
| Weakness | Over- or under-fetching | Caching, N+1, costly queries | Browser needs a proxy |
| Typical use | Public APIs | Many different front ends | Internal services |

**GraphQL cautions**: limit query depth and cost, and avoid the **N+1 problem**: one query for a list, and then one more for each of its N items. A DataLoader collects the IDs and asks once.

**Protobuf compatibility**: never reuse a field number. Mark removed fields as `reserved`.

## Real-time choices
| | Direction | Use |
|---|---|---|
| Polling | Client asks | Rare updates, simplest |
| Long polling | Server holds the request | Fallback |
| Server-Sent Events | Server to client | Notifications, live scores, token streaming |
| WebSocket | Both ways | Chat, games, collaborative editing |
| Webhook | Server to server | Payment events |

An event happens at second 12. How soon does the client know?

```timeline
unit s
Poll at 0, 10, 20: 0-12 nothing new; 12-20! unaware for 8 s; 20-30 knows
Long polling: 0-12 one request held open; 12-30 reply, then a new request is held open
SSE, WebSocket: 0-30 one open connection, the event is sent at 12
```

Polling costs a request even when nothing is new. An open connection is quick, but it uses memory on the server, needs a reconnect plan, and must be allowed by every proxy on the way.

SSE is ordinary HTTP with a reply that does not end. WebSocket starts as HTTP and then changes protocol:

```seq
Browser -> Server: GET /chat, Upgrade: websocket
Server --> Browser: 101 Switching Protocols
note: From here both sides send frames at any time
Browser -> Server: "typing..."
Server -> Browser: "Ben: hello"
```

## Webhooks done well
- Sign the payload together with a timestamp (an **HMAC**, a hash that needs a shared secret), so receivers can verify it and reject replays.
- Retry with backoff. Receivers must handle **duplicates and wrong order**.
- The receiver should store the event, return 200 quickly, and process it later.

```graph
node Provider 0 0 user
node Endpoint 1 0
node Events table 2 0 store
node Worker 2 1
node Orders 1 1 store
Provider -> Endpoint: 1. signed POST
Endpoint -> Events table: 2. save by event ID
Endpoint --> Provider: 3. 200
Events table -> Worker: 4. later
Worker -> Orders: 5. update
```

If the event ID already exists in step 2, skip the rest and still answer 200. If events can arrive in the wrong order, do not trust the payload blindly. Compare its version or time with what you have, or fetch the current object from the provider.

## API review checklist
> Consistent names? Clear errors? Pagination limits? Idempotent writes? Ownership checks? Rate limits? Timeouts documented? Can it change without breaking clients?

```real
Where: A cricket score app during a final. Millions of phones want the score a second after each ball. The article pages are normal REST calls with caching, and only the live score needs a different channel.
Problem: The first version polled every two seconds. Nearly all replies said "nothing new", but each one still cost a request, some battery and a cache lookup. When the match became exciting, request volume was the first thing to fail.
Fix: Use Server-Sent Events for the score and let a small set of servers hold the connections. Send a full snapshot on connect, so a client that missed messages is correct again. Keep slow polling as a fallback.
Problem: A deployment restarted the connection servers. All phones reconnected in the same second, and the login service, which was sized for normal days, went down under the wave.
Fix: Reconnect after a random delay that grows with each failure, and drain old servers slowly, a few hundred connections at a time, instead of closing every connection at once.
Story: In 2016 GitHub explained why it built a GraphQL API. Its REST API caused over 60% of the requests to its database tier, and clients sometimes needed two or three calls for one complete view. | https://blog.github.com/developer-skills/github/the-github-graphql-api/
```

@@lesson REST rules, the maturity model and SOAP
**REST** (Representational State Transfer) is an architectural style, not a protocol or a library. HTTP is the protocol. An API is called RESTful when it follows the REST constraints.

## The six constraints
| Constraint | Meaning | What you gain |
|---|---|---|
| Client-server | UI and data storage are separate | Each side changes on its own |
| Stateless | Every request carries all it needs | Any server can answer it |
| Cacheable | Responses say if they can be reused | Fewer calls to the server |
| Uniform interface | Same rules for every resource | Clients are easy to write |
| Layered system | Proxies and gateways can sit between | TLS, caching, load balancing |
| Code on demand (optional) | Server may send code, such as JavaScript | Flexible clients |

**Stateless does not mean "no database".** Orders and users are still stored. It means the server does not remember the conversation between two requests. "Give me the next page" is stateful. `GET /orders?after=ord_90` is stateless.

What goes wrong when a server remembers:

```seq
Client -> Server A: POST /login
Server A --> Client: 200, session in A's memory
Client -> Server B: GET /orders
Server B --> Client: 401, I do not know you
note: Stateless: the token travels with each request
Client -> Server B: GET /orders + token
Server B --> Client: 200
```

## Resource, representation, endpoint
- A **resource** is the thing: order 42.
- A **representation** is one form of it: JSON, XML or PDF.
- An **endpoint** is a method plus a path that acts on it: `GET /orders/42`.

The client chooses a representation with **content negotiation**:

```
GET /orders/42 HTTP/1.1
Accept: application/json

HTTP/1.1 200 OK
Content-Type: application/json
Vary: Accept
```

`Accept` is what the client wants back. `Content-Type` describes the body being sent. If the server cannot produce the wanted format it may answer **406**. If it cannot read the format it was sent, it answers **415**. `Vary: Accept` tells caches to keep the formats apart.

## Safe and idempotent
| Method | Safe (only reads) | Idempotent (repeat gives same state) |
|---|---|---|
| GET, HEAD, OPTIONS | Yes | Yes |
| PUT, DELETE | No | Yes |
| POST, PATCH | No | Not guaranteed |

Idempotent is about the **state on the server**, not the reply. The first `DELETE /orders/42` may return 204 and the second 404. The order is gone in both cases, so DELETE is still idempotent.

## Richardson maturity model
It measures how fully an API uses HTTP.

| Level | Style | Example |
|---|---|---|
| 0 | One URL, one method | `POST /api` with `{"action":"getOrder","id":42}` |
| 1 | Many resources | `POST /orders/42` for everything |
| 2 | Methods and status codes | `GET /orders/42` returns 200 or 404 |
| 3 | Links in responses (HATEOAS) | The reply says what can be done next |

A level 3 response:

```json
{
  "id": "ord_42",
  "status": "PENDING_PAYMENT",
  "_links": {
    "self":   { "href": "/orders/ord_42" },
    "pay":    { "href": "/orders/ord_42/payments", "method": "POST" },
    "cancel": { "href": "/orders/ord_42/cancel", "method": "POST" }
  }
}
```

After delivery, the `cancel` link disappears. The client does not need to copy the business rule. Many real APIs stop at level 2, because clients are often written against fixed paths anyway. Say this honestly in an interview.

## SOAP compared with REST
**SOAP** is a protocol. Every message is an XML envelope, normally sent by POST.

```
<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope">
  <soap:Body>
    <GetOrder><id>42</id></GetOrder>
  </soap:Body>
</soap:Envelope>
```

| | SOAP | REST |
|---|---|---|
| Type | Protocol with strict rules | Style |
| Format | XML only | Any, usually JSON |
| Contract | WSDL file | OpenAPI, optional |
| Errors | `Fault` element | HTTP status plus body |
| Security | TLS, plus WS-Security per message | TLS, plus tokens |
| HTTP caching | Hard, since calls are POST | Built in for GET |
| Seen in | Older bank, insurance, government systems | Most new web APIs |

## Common mistakes
- Saying REST and HTTP are the same.
- Verbs in paths: `/getOrders`, `/deleteUser?id=7`.
- Changing data in a GET. Crawlers and prefetching can call it.

> Likely follow-up: "Is your last API truly RESTful?" A good answer: "It is level 2. We use resources, methods and status codes, but no hypermedia links, because we control both clients."

```real
Where: A new loan app that must connect to an older core banking system. The app speaks JSON over REST. The bank offers a SOAP service with a WSDL file, and that will not change for this project.
Problem: SOAP classes generated from the WSDL were used in the whole app. When the bank renamed one element, forty files had to change, and the mobile team had to learn XML names such as `CustAcctInqRs`.
Fix: Hide SOAP behind one adapter with simple methods such as `getBalance(accountId)`. Map its `Fault` codes to your own error codes there. The rest of the app never sees XML, and tests use a fake adapter.
Problem: A mail scanner opened every link in a message to check it for malware. One link was `GET /loans/77/cancel`, so loans were cancelled although no customer had clicked.
Fix: GET must only read. The link opens a page with a button, and the button sends a POST. This is the practical reason behind the word "safe" in the HTTP rules.
```

@@lesson Worked design: a food ordering API
Interviewers often ask you to design a small API aloud. Use the same six steps each time. Here the task is: *customers browse restaurants, place an order, pay, and follow it.*

## Step 1. Ask before designing
- Who calls it? A mobile app and a restaurant tablet.
- Can one order include several restaurants? Assume no.
- Is payment immediate? Assume an outside payment provider that confirms later.

## Step 2. Find the resources
Nouns in the story: restaurant, menu item, order, payment. An order holds **a copy** of each item's name and price, because menu prices change later and old bills must not.

```graph
node Restaurant 0 0 store
node Menu item 0 1 store
node Order 1 0 store
node Order item 1 1 store
node Payment 2 0 store
Restaurant -> Menu item: 1 to many
Order -> Restaurant: many to 1
Order -> Order item: 1 to many
Order item --> Menu item: ID + copied price
Order -> Payment: 1 to many
```

One order can have several payments, because the first attempt may be declined.

## Step 3. Draw the states
```graph
node PENDING_PAYMENT 0 0
node PAID 1 0
node PREPARING 2 0
node ON_THE_WAY 2 1
node DELIVERED 1 1
node CANCELLED 0 1 bad
PENDING_PAYMENT -> PAID: paid
PAID -> PREPARING: accepted
PREPARING -> ON_THE_WAY: picked up
ON_THE_WAY -> DELIVERED: handed over
PENDING_PAYMENT -> CANCELLED: cancel
PAID -> CANCELLED: cancel + refund
```

There is no arrow from `PREPARING` to `CANCELLED`. That is a business decision, so ask about it: may a customer cancel when the food is already cooking?

A request that breaks these rules, such as cancelling a delivered order, gets **409 Conflict**.

## Step 4. List the endpoints
| Request | Who | Success | Main errors |
|---|---|---|---|
| `GET /v1/restaurants?city=pune&cuisine=thai` | Anyone | 200 | 400 |
| `GET /v1/restaurants/{id}/menu` | Anyone | 200 | 404 |
| `POST /v1/orders` | Customer | 201 | 409, 422 |
| `GET /v1/orders/{id}` | Owner | 200 | 404 |
| `GET /v1/orders?after=...&limit=20` | Customer | 200 | 400 |
| `POST /v1/orders/{id}/cancel` | Owner | 200 | 409 |
| `PATCH /v1/orders/{id}` with a status | Restaurant | 200 | 403, 409 |

For someone else's order, return **404** rather than 403. A 403 confirms that the ID exists.

## Step 5. Write the contract
**OpenAPI** is the standard description format. **Swagger** is a set of tools that work with it, such as Swagger UI. From one file you can get documentation, client code, a mock server and request validation.

```
openapi: 3.1.0
info: { title: Food Ordering API, version: 1.0.0 }
paths:
  /v1/orders:
    post:
      summary: Place an order
      parameters:
        - { name: Idempotency-Key, in: header, required: true,
            schema: { type: string, maxLength: 64 } }
      requestBody:
        required: true
        content:
          application/json:
            schema: { $ref: '#/components/schemas/NewOrder' }
      responses:
        '201': { description: Created }
        '422': { description: Validation failed }
components:
  schemas:
    NewOrder:
      type: object
      required: [restaurant_id, items]
      properties:
        restaurant_id: { type: string }
        items:
          type: array
          minItems: 1
          items:
            type: object
            required: [menu_item_id, quantity]
            properties:
              menu_item_id: { type: string }
              quantity: { type: integer, minimum: 1, maximum: 20 }
```

Notice what is **missing**: a price. If the client could send one, a user could order for 1 rupee. The server reads prices from its own menu.

## Step 6. Test it with curl
These calls were run against a small local demo server. Some headers are left out.

```
$ curl -i http://localhost:8099/v1/orders \
    -H 'Content-Type: application/json' -H 'Idempotency-Key: k1' \
    -d '{"restaurant_id":"res_1","items":[{"menu_item_id":"mi_4","quantity":2}]}'

HTTP/1.1 201 Created
Location: /v1/orders/ord_1

{"id":"ord_1","status":"PENDING_PAYMENT","total":{"amount":45000,"currency":"INR"}}
```

Send the same command again: the reply is still `ord_1`, so no second order was made. Now an empty list with a new key:

```
{"error":{"code":"VALIDATION_FAILED","fields":[{"name":"items","issue":"must not be empty"}]}}
422
```

Useful flags: `-i` shows response headers, `-v` shows the full exchange, `-X` sets the method, `-H` adds a header, and `-w '%{http_code}'` prints the status. Postman does the same with a screen, saved collections and test scripts.

## What to test
1. The normal case, and each documented error.
2. No token, an expired token, and **another user's token**.
3. The same idempotency key twice, and twice at the same moment.
4. Limits: quantity 0, 20 and 21, and a very large body.

> Follow-ups to expect: "What if the payment succeeds but your server crashes?" "How does the app learn that the status changed?" "How would you add coupons without breaking old app versions?"

```real
Where: A food app at 8 pm on a rainy Friday. Orders, kitchens and riders all change the same order. The states and allowed moves from this lesson decide what each of them may do at each moment.
Problem: A customer cancelled in the same second in which the kitchen accepted. Both requests read `PAID`, both wrote a new state, and the kitchen cooked a meal that had already been refunded.
Fix: Put the expected state into the update: `UPDATE orders SET status = 'CANCELLED' WHERE id = 42 AND status = 'PAID'`. Only one request changes a row. The other gets 409 and the current state, so the screen can explain it.
Problem: The restaurant raised a price while carts were open. Customers saw 220 in the cart and 250 on the bill, and wrote to support in anger.
Fix: The server calculates the total and compares it with the total the app showed. If they differ, return 409 with the new amounts and ask the customer to confirm. Never charge a surprise, and never trust the client's price.
```

@@lesson Lists, bulk work, uploads and caching
## Filtering, sorting and searching
```
GET /v1/orders?status=paid,preparing&created_from=2026-12-01&sort=-created_at&limit=20
```

- Different filters combine with AND. Values inside one filter combine with OR.
- `sort=-created_at` uses a minus sign for descending. This is a common convention, not a standard.
- `fields=id,status` can shrink the response for mobile clients.
- Keep an **allow-list** of sort and filter fields. Column names cannot be bound as SQL parameters, so a raw `sort` value is an injection risk. It could also sort by a column with no index.
- Reject unknown filters with 400. If `?statsu=paid` is silently ignored, the client gets every order.

When filters no longer fit in a URL, use `POST /orders/search` with a JSON body. HTTP also gained a **QUERY** method (RFC 10008, 2026): safe and idempotent like GET, but with a body. Check that your servers and proxies support it before using it.

## Cursor pagination, traced
Orders are sorted by `(created_at, id)`, newest first, with `limit=2`.

| id | created_at |
|---|---|
| 9 | 10:05 |
| 8 | 10:05 |
| 7 | 10:01 |

1. The server asks the database for `limit + 1` = 3 rows. It returns orders 9 and 8. The third row proves that another page exists.
2. The cursor is the last row returned, encoded: `{"t":"10:05","id":8}`.
3. The next request runs the query below and returns order 7.

```
SELECT id, created_at FROM orders
WHERE user_id = 7
  AND (created_at, id) < ('10:05', 8)
ORDER BY created_at DESC, id DESC
LIMIT 3;
```

Order 9 and order 8 have the same time. Without `id` in the comparison, one of them could be skipped. An index on `(user_id, created_at, id)` lets the database jump straight to the right place.

How many index entries must the database read to return 20 rows?

```bars
log
Offset, page 1: 20 rows
Offset, page 5000: 100,000 rows
Cursor, any page: 21 rows
```

`OFFSET 99980` does not jump. The database walks over 99,980 entries and throws them away.

## Bulk operations
`POST /v1/products/bulk` with up to, say, 500 items. Choose one behaviour and document it:

| | All or nothing | Partial success |
|---|---|---|
| How | One transaction | Each item alone |
| Reply | 201, or 422 and nothing saved | A result per item |
| Good for | Items that belong together | Imports |

```json
{
  "results": [
    { "index": 0, "status": 201, "id": "prd_11" },
    { "index": 1, "status": 422, "error": { "code": "PRICE_NEGATIVE" } }
  ]
}
```

Some APIs return **207 Multi-Status** here, others 200. What matters is that the client can see which items failed. For very large imports return 202 and a job URL.

## File upload
Small files can use `multipart/form-data` through your API. For large files, use a **pre-signed URL** so the bytes do not pass through your servers:

```seq
App -> API: POST /uploads (name, size, type)
API --> App: 201, upload_id, signed URL (10 min)
App -> Storage: PUT file bytes to signed URL
Storage --> App: 200
App -> API: POST /uploads/{id}/complete
API --> App: 202, scanning
```

Safety checks: limit the size, detect the type from the content rather than the file name, create your own storage name, scan for malware, and serve files from a separate domain. A path like `../../etc/passwd` in a file name is an attack.

## Caching a GET
```seq
Client -> API: GET /menu/1
API --> Client: 200, ETag "a1", max-age=60
note: For 60 s the client uses its own copy
Client -> API: GET /menu/1, If-None-Match "a1"
API --> Client: 304 Not Modified, no body
```

| Header | Meaning |
|---|---|
| `max-age=60` | Reuse for 60 seconds without asking |
| `no-cache` | May store it, but must check before each use |
| `no-store` | Never store it |
| `private` | Only the user's browser, never a shared cache |
| `public` | A CDN may store it too |

A 304 saves bandwidth. It saves server work only if you can find the ETag cheaply, for example from a `version` column. What a browser and a CDN do with these headers in detail is in the topic Caching in Systems.

> Common mistake: sending `public, max-age=600` on `/me`. A CDN could then show one user's profile to another. Use `private` or `no-store` for personal data.

```real
Where: An online shop's product pages and account pages behind a CDN. Product photos and descriptions are the same for everybody, while the header shows a name, a cart and an address that belong to one person.
Problem: During a sale, someone added a rule to cache all pages for five minutes. Load dropped at once. Then customers wrote that they saw a stranger's name and address at the top of the page.
Fix: Purge the cache first. Then send `private` or `no-store` on every personal response, and let the CDN cache only listed public paths. Load the header by a separate, uncached call, so the page itself can be public.
Problem: A supplier uploaded 40,000 products in one request. It timed out after 60 seconds, and nobody knew which products had been saved and which were missing.
Fix: Upload the file to storage, return 202 with a job, and process it in batches. Give a result for every line. A supplier SKU as a unique key makes it safe to upload the same file again.
Story: On 25 December 2015, a wrong caching configuration made Steam show some users store pages generated for other users. Valve said it was deployed during an attack and affected page requests of about 34,000 users. | https://store.steampowered.com/news/19852/
```

@@lesson OAuth 2.0 with PKCE, step by step
## The problem it solves
A photo printing app wants your pictures from a storage service. Giving it your password would allow everything, forever. **OAuth 2.0** gives it a limited token instead.

| Role | In the example |
|---|---|
| Resource owner | You |
| Client | The printing app |
| Authorisation server | The login service that issues tokens |
| Resource server | The photo API |

OAuth is about **authorisation**. **OpenID Connect** (OIDC) adds login on top of it with an **ID token** that says who the user is. "Login with Google" uses OIDC.

## The full flow
```seq
Browser -> App: Click "Connect photos"
App --> Browser: Redirect with state, code_challenge
Browser -> Auth server: GET /authorize, user logs in
Auth server --> Browser: Redirect to app with code, state
Browser -> App: GET /callback?code=c1&state=s1
App -> Auth server: POST /token, code + code_verifier
Auth server --> App: access token, refresh token
```

### Step 1. The app prepares its random values
- `state`: a random value linked to the user's session. It protects against CSRF, which the topic HTTP, HTTPS and TLS explains.
- With OpenID Connect also `nonce`: a random value that comes back **inside the ID token**. The app compares it, so an old or stolen ID token cannot be used for this login.
- `code_verifier`: a random string of 43 to 128 characters. The app keeps it private.

It then calculates `code_challenge = BASE64URL(SHA256(code_verifier))`. With the example value from the PKCE standard:

```
verifier  = dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk
challenge = E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM
```

You can check it yourself:

```js
crypto.createHash('sha256').update(verifier).digest('base64url')
```

```python
import base64, hashlib, secrets

def challenge(verifier):
    return base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()

print(challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"))
# -> E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM
verifier = secrets.token_urlsafe(32)          # a new one for every login, 43 characters
```

```java
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;

public class Pkce {
    private static final Base64.Encoder B64 = Base64.getUrlEncoder().withoutPadding();

    static String challenge(String verifier) throws Exception {
        byte[] hash = MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII));
        return B64.encodeToString(hash);
    }
    static String newVerifier() {
        byte[] random = new byte[32];
        new SecureRandom().nextBytes(random);            // never java.util.Random
        return B64.encodeToString(random);               // 43 characters
    }
    public static void main(String[] args) throws Exception {
        System.out.println(challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"));
        // -> E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM
        System.out.println(newVerifier().length());      // -> 43
    }
}
```

### Step 2. The browser goes to the authorisation server
Shown on several lines to read:

```
GET /authorize?response_type=code
  &client_id=print-app
  &redirect_uri=https://print.example/callback
  &scope=photos.read
  &state=s1
  &code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM
  &code_challenge_method=S256
```

The server compares `redirect_uri` with the registered one. The user logs in **there**, so the app never sees the password.

### Step 3. The code comes back
`https://print.example/callback?code=c1&state=s1`. The app checks that `state` matches the session. The code is short-lived and works once.

### Step 4. The app swaps the code for tokens
```
POST /token
Content-Type: application/x-www-form-urlencoded

grant_type=authorization_code&code=c1
&redirect_uri=https://print.example/callback
&client_id=print-app&code_verifier=dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk
```

The server hashes the verifier and compares it with the challenge from step 2. Only then does it send tokens. An app with its own backend also authenticates itself here, for example with a client secret.

## Why PKCE matters
Suppose malware on the phone catches the redirect and steals `c1`. It saw at most the challenge. It cannot turn a SHA-256 hash back into the verifier, so `/token` refuses it. Without PKCE, a mobile app has no protection at this point, because a secret inside an installed app can be extracted.

```seq
App -> Auth server: login with challenge = SHA256(v)
Auth server --> Thief: redirect with code c1 is caught
Thief -> Auth server: POST /token, c1, guessed verifier
Auth server --> Thief: 400 invalid_grant
note: Only the app knows v
```

## Which grant for which case?
| Case | Use |
|---|---|
| Web, mobile, single-page app with a user | Authorisation code + PKCE |
| Service to service, no user | Client credentials |
| TV or command line tool | Device authorisation |
| New access token without login | Refresh token |
| Implicit, password grant | Do not use in new systems |

**OAuth 2.1** collects these lessons in one document: PKCE is required (one narrow exception: clients with a secret that use the OIDC `nonce` correctly), implicit and password grants are gone, and redirect URIs must match exactly. In December 2026 it was still an IETF draft, not a finished RFC.

## Common mistakes
- Using an access token as proof of login. It says what the holder may do. Use the ID token for identity.
- Sending the ID token to APIs. Send the access token.
- Treating scopes as ownership checks. `photos.read` does not mean *every* user's photos.
- Keeping refresh tokens in `localStorage`, where any injected script can read them. Prefer a backend that holds the tokens and gives the browser an `HttpOnly`, `Secure`, `SameSite` cookie.

### Rules that became stricter
RFC 9700 (January 2025) is the current list of security rules for OAuth 2.0. It answers many follow-up questions:

| Attack | How it works | Rule in RFC 9700 |
|---|---|---|
| Loose redirect address | A pattern such as `https://*.shop.example` matches a forgotten page | Compare the address character by character. Only the port of a `localhost` address in an installed app may differ |
| Open redirect | Your page `/go?to=...` sends the browser, with the code, to a stranger | Neither client nor server may have such a page |
| Stolen refresh token | Copied from an app or a backup | For public clients: rotate it, or bind it to a key of the client |
| Token used at another API | The photo API sends your token on to the invoice API | Limit a token to one API with `aud`, and check it there |
| Mix-up | A client with two login servers sends the code of one to the other | Know which server answered, for example by the `iss` value in the reply |
| Token in the address | It is saved in logs and history | Never put an access token in the query |
| Password grant | The app sees the password | Must not be used |

**A trap with many services:** service A receives a user's token and passes the same token on to B, C and D. If D is hacked, the thief can call A with it. It is better to exchange it for a new token that is valid only for the next service (**token exchange**, RFC 8693), or to use a service identity plus the user ID.

> Follow-up: "Why return a code and not the token directly?" The redirect passes through the browser, its history and maybe logs. The code alone is useless there. Tokens travel in a direct HTTPS call.

```real
Where: An accounting tool that reads invoices from a customer's mailbox. The user clicks "Connect", approves read access on the mail provider's page, and the tool receives tokens. It never sees the mail password.
Problem: Staging and production shared one client registration with a wide redirect rule, `https://*.tool.example/`. An old test page on a subdomain could receive the code, and with it a way into real accounts.
Fix: Register exact redirect URIs, one client per environment, and use PKCE and `state`. Delete old subdomains. Exact matching is dull, but it closes the most common hole in this flow.
Problem: The tool asked for full mailbox access because it was easier. Many users stopped at the consent page, and a leak of its token table would have exposed all their mail.
Fix: Ask for the smallest scope at the moment it is needed. Encrypt stored refresh tokens, and build the "disconnect" function and a mass revoke script before the first incident.
Story: In April 2022 GitHub reported that an attacker used stolen OAuth tokens issued to two integrators, Heroku and Travis CI. With them the attacker downloaded data from dozens of organisations, including npm. | https://blog.github.com/news-insights/company-news/security-alert-stolen-oauth-user-tokens/
```

@@lesson JWT: create it, verify it, attack it
## Build one by hand
A JSON Web Token is `header.payload.signature`, each part in Base64URL. This Node code uses no library, so you can see every step. In real projects use a maintained library.

```graph
node Header 0 0
node Payload 0 1
node HMAC-SHA256 1 0.5
node Secret key 1 1.5 store
node Signature 2 0.5
Header -> HMAC-SHA256
Payload -> HMAC-SHA256
Secret key -> HMAC-SHA256: server only
HMAC-SHA256 -> Signature: Base64URL
```

The header and payload go in as Base64URL text, so changing one letter in either gives a different signature. Nothing in this picture hides the payload.

```
const crypto = require('crypto');
const b64 = x => Buffer.from(x).toString('base64url');
const mac = (text, key) => crypto.createHmac('sha256', key).update(text).digest();

function sign(claims, key) {
  const head = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64(JSON.stringify(claims));
  return `${head}.${body}.${mac(`${head}.${body}`, key).toString('base64url')}`;
}
```

## The claims
| Claim | Meaning | Example |
|---|---|---|
| `sub` | Who it is about | `u7` |
| `iss` | Who issued it | `https://auth.example.com` |
| `aud` | Which API it is for | `orders-api` |
| `exp` | Expiry, in seconds since 1970 | `1800000900` |
| `iat`, `jti` | Issue time, unique token ID | |

A common bug: `Date.now()` in JavaScript gives **milliseconds**. Used as `exp`, it creates a token that is valid for tens of thousands of years.

## Verify, in the right order
```js
function verify(token, key, now = Math.floor(Date.now() / 1000)) {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('malformed');
  const [head, body, sig] = parts;

  // 1. The server decides the algorithm, not the token.
  const { alg } = JSON.parse(Buffer.from(head, 'base64url'));
  if (alg !== 'HS256') throw new Error('algorithm not allowed');

  // 2. Signature, compared in constant time.
  const want = mac(`${head}.${body}`, key), got = Buffer.from(sig, 'base64url');
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got))
    throw new Error('bad signature');

  // 3. Only now trust the claims.
  const c = JSON.parse(Buffer.from(body, 'base64url'));
  if (typeof c.exp !== 'number' || now >= c.exp) throw new Error('expired');
  if (c.iss !== 'https://auth.example.com') throw new Error('wrong issuer');
  if (c.aud !== 'orders-api') throw new Error('wrong audience');
  return c;
}
```

```python
import base64, hashlib, hmac, json

def b64(raw): return base64.urlsafe_b64encode(raw).rstrip(b"=")
def unb64(text): return base64.urlsafe_b64decode(text + b"=" * (-len(text) % 4))
def mac(text, key): return hmac.new(key, text, hashlib.sha256).digest()

def sign(claims, key):
    text = b64(b'{"alg":"HS256","typ":"JWT"}') + b"." + b64(json.dumps(claims).encode())
    return text + b"." + b64(mac(text, key))

def verify(token, key, now):
    parts = token.split(b".")
    if len(parts) != 3: raise ValueError("malformed")
    head, body, sig = parts
    if json.loads(unb64(head)).get("alg") != "HS256": raise ValueError("algorithm not allowed")
    if not hmac.compare_digest(mac(head + b"." + body, key), unb64(sig)): raise ValueError("bad signature")
    c = json.loads(unb64(body))                            # only now trust the claims
    if not isinstance(c.get("exp"), int) or now >= c["exp"]: raise ValueError("expired")
    if c.get("iss") != "https://auth.example.com": raise ValueError("wrong issuer")
    if c.get("aud") != "orders-api": raise ValueError("wrong audience")
    return c

key = b"at least 32 random bytes in real life"
claims = {"sub": "u7", "iss": "https://auth.example.com", "aud": "orders-api", "exp": 1_800_000_900}
good = sign(claims, key)
edited = good.split(b".")[0] + b"." + b64(json.dumps({**claims, "sub": "admin"}).encode()) + b"." + good.split(b".")[2]
none = b64(b'{"alg":"none"}') + b"." + good.split(b".")[1] + b"."

print(verify(good, key, 1_800_000_000)["sub"])             # -> u7
for token, now in ((good, 1_800_000_900), (edited, 1_800_000_000), (none, 1_800_000_000)):
    try: verify(token, key, now)
    except ValueError as e: print(e)
# -> expired
# -> bad signature
# -> algorithm not allowed
```

The Python version contains the whole program with the four tests from the table below. Both versions are simplified. A real check also refuses a token before its `nbf` time, accepts a list in `aud`, and looks at `typ`, so that an ID token is not taken for an access token. In a Java service, use a library such as Nimbus JOSE + JWT or the resource server support of Spring Security, because the JDK has no JSON parser.

## Attack it
Results from running this code with a token whose `exp` is 1800000900:

| Test | Result |
|---|---|
| Correct token at 1800000000 | Claims returned |
| Same token at 1800000900 | `expired` |
| Payload changed to `"sub":"admin"` | `bad signature` |
| Header changed to `"alg":"none"`, no signature | `algorithm not allowed` |

The third row shows what the signature gives you: anyone can **read and edit** the payload, but cannot sign the edited version without the key.

## HS256 or RS256?
| | HS256 | RS256, ES256 |
|---|---|---|
| Keys | One shared secret | Private key signs, public key verifies |
| Who can create tokens | Everyone who can verify | Only the auth server |
| Good for | One application | Many services |

With HS256 and ten services, one hacked service can create admin tokens for all. With RS256, services hold only the public key, usually downloaded from a **JWKS** URL. The header's `kid` says which key to use. To rotate: publish the new key, start signing with it, and remove the old key after its last tokens expire.

A key rotation, with access tokens that live 15 minutes:

```timeline
unit min
JWKS lists: 0-10 old; 10-45 old and new; 45-60 new
Signs with: 0-20 old key; 20-60 new key
Old tokens valid: 0-35 until 20 + 15 = 35
```

The new key is published 10 minutes before it is used, so services that cache the key list have time to reload it.

**Algorithm confusion**: a badly written server that accepts whatever `alg` says can be given an HS256 token signed with the *public* RSA key as the secret. Fixing the algorithm on the server blocks this.

## Logout and refresh
A signed access token stays valid until `exp`. So keep it short and rotate refresh tokens:

```seq
Client -> Auth: refresh with R1
Auth --> Client: new access token + R2 (R1 is used)
note: A thief now tries the stolen R1
Thief -> Auth: refresh with R1
Auth --> Thief: 400 invalid_grant, all revoked
```

Seeing R1 twice means it was copied. The server cannot tell which user is real, so it revokes R1, R2 and everything after them. The real user logs in again.

For urgent cases, keep a small deny list of `jti` values in Redis until their `exp`, or compare a `token_version` with the user record. Both add a lookup, which removes part of the benefit of JWT.

> Follow-up: "What do you put in a JWT?" User ID, roles or scopes, and the standard claims. No passwords and no personal data. The token goes with every request, so keep it small.

```real
Where: A travel site with separate services for search, booking and loyalty points. The login service signs a token, and each service checks it with the public key, so a page with six calls does not cause six session lookups.
Problem: An employee left the company and the account was closed, but the admin tool still worked for that person until the evening. The token was valid for 12 hours, and nothing looked at the account again.
Fix: Give access tokens 5 to 15 minutes and put the check into the refresh step. For admin actions, look up the user record every time. The small delay does not matter there, and closing an account works at once.
Problem: After a key change, one service rejected all users with `bad signature`. It had loaded the key list once at startup and never looked at it again.
Fix: When a token has an unknown `kid`, reload the JWKS once, with a limit on how often. Publish new keys before you sign with them, and practise the rotation when nothing is wrong.
Story: In 2015 Tim McLean showed that some JWT libraries accepted unsigned tokens with the algorithm `none`. Others could be tricked into using the RSA public key as an HMAC secret, so anyone with that key could forge tokens. | https://auth0.com/blog/critical-vulnerabilities-in-json-web-token-libraries/
```

@@lesson GraphQL, gRPC and compatibility by example
## GraphQL: one small schema
```
type Query { order(id: ID!): Order }
type Order { id: ID!  status: String!  items: [Item!]! }
type Item  { name: String!  quantity: Int!  restaurant: Restaurant! }
type Restaurant { name: String! }
```

The client asks for exactly what its screen needs, in one request:

```
POST /graphql
{ "query": "query($id: ID!) { order(id: $id) { status items { name } } }",
  "variables": { "id": "42" } }

{ "data": { "order": { "status": "PAID", "items": [ { "name": "Pad Thai" } ] } } }
```

`!` means "never null". A **query** reads, a **mutation** writes, a **subscription** streams updates.

### The N+1 problem, counted
Each field has a **resolver** function. For an order with 20 items that also asks for `restaurant`:

- Without batching: 1 query for the order, 1 for the items, and 20 for restaurants = **22**.
- With a **DataLoader**: it collects the 20 IDs and runs one `WHERE id IN (...)` = **3**.

```bars
Without batching: 22 queries
With DataLoader: 3 queries
```

### Errors look different
A GraphQL response can hold both `data` and `errors`. If some data was returned, most servers send HTTP 200 even though one field failed. (In December 2026 the working draft of "GraphQL over HTTP" suggests a separate code, 294, for partial success. Do not expect it from older servers.) So monitoring must also read `errors`, not only status codes. Also set limits on query depth and cost, because clients write the queries.

## gRPC: contract first
```
syntax = "proto3";
service Inventory {
  rpc Reserve (ReserveRequest) returns (ReserveReply);
  rpc WatchStock (StockRequest) returns (stream StockUpdate);
}
message ReserveRequest { string order_id = 1; string sku = 2; int32 quantity = 3; }
message ReserveReply   { bool reserved = 1; }
message StockRequest   { string sku = 1; }
message StockUpdate    { string sku = 1; int32 available = 2; }
```

The `protoc` compiler creates the client and server classes. A remote call then looks like a local one, so remember it can still fail or be slow. **Always set a deadline.** What a deadline does over several services is in the lesson "gRPC and GraphQL in production: deadlines, retries, cost limits".

There are four call types: unary, server streaming, client streaming and bidirectional streaming.

### Why Protobuf is small
Field **numbers** are sent, not names. For a message `{ int32 id = 1; }` with `id = 150`:

| Format | Bytes |
|---|---|
| JSON `{"id":150}` | 10 |
| Protobuf `08 96 01` | 3 |

`08` means "field 1, integer". `96 01` is 150 in variable-length form. This is also why renaming a field is safe on the wire, but changing its **number** breaks old clients.

```fields
0:1, 0001 field number 1:4, 000 type varint:3
1 more follows:1, 0010110 low 7 bits:7
0 last byte:1, 0000001 high bits:7
```

Put the two 7-bit groups together, high part first: `0000001 0010110` = 128 + 22 = 150. One warning: if you also use the JSON form of Protobuf, names **are** sent there, and a rename does break clients.

gRPC has its own status codes: `INVALID_ARGUMENT` is like 400, `NOT_FOUND` like 404, `UNAVAILABLE` like 503 and `DEADLINE_EXCEEDED` like 504.

## Compatibility exercises
Decide each one before reading the answer. Old mobile apps are still in use.

| Change | Breaking? | Why |
|---|---|---|
| Add `discount` to a response | No | Clients should ignore unknown fields |
| Rename `total` to `amount` | Yes | Old clients read `total` |
| Add optional `note` to a request | No | Old requests stay valid |
| Make `phone` required | Yes | Old requests now fail |
| Allow quantity 50, was 20 | Usually no | Input rules became looser |
| Allow quantity 10, was 20 | Yes | Input rules became stricter |
| Return `null` where it never was | Yes | Old code may crash |
| Add status `ON_HOLD` | Can be | Clients with a fixed list may fail |
| Default page size 100 to 20 | Can be | Clients that never paged lose data |

The pattern: **accept more, and keep every promise about what you return.**

## Rename a field safely
This is called *expand and contract*.

1. **Expand**: return both `total` and `amount`. Mark `total` as deprecated in the docs.
2. **Migrate**: move your own clients, tell the others, and measure who still uses the old version.
3. **Contract**: remove `total` in the next major version, or when nobody uses it.

```timeline
unit weeks
Response has total: 0-20 old field, deprecated from week 2
Response has amount: 2-26 new field
Old apps in use: 0-18 fewer each week
```

The old field goes only after the usage line has ended, not on a date chosen in advance.

For a request field, accept both names for a while. If both arrive with different values, return 422.

> Follow-up: "How do you stop a teammate from breaking the API by accident?" Keep the OpenAPI or proto file in the repository and run a tool in CI that compares it with the released version. The build fails on a breaking change.

```real
Where: A taxi app with versions from the last three years still on people's phones. Each response field may be read by an old version that the company can no longer change, so every small edit is a compatibility question.
Problem: The backend added the trip status `SCHEDULED`. Old apps had a fixed list in a `switch` with no default branch, and showed a blank white screen to users who booked a ride for tomorrow.
Fix: Clients need an "unknown" branch from their first version. For old ones, the server looks at the app version and sends the nearest known status. Test each release against recorded calls from the oldest supported app.
Problem: One GraphQL query asked for all trips, their drivers and each driver's trips. It was a few lines long and kept the database busy for a minute.
Fix: Limit depth and calculate a cost before running a query. Page every list. For your own apps, allow only queries that were registered at build time, so a stranger cannot send new ones.
Story: Stripe wrote in 2017 that it had kept every API version since 2011 working. An account is fixed to the newest version at its first request, and small "version change modules" translate responses for older ones. | https://stripe.com/blog/api-versioning
```

@@lesson Inside one endpoint: from request to commit
Many interviews move from the contract to the code: "Show me what happens inside `PATCH /users/7`." Use layers, and give each one a single job.

```graph
node Client 0 0 user
node Middleware 1 0
node Controller 2 0
node Service 2 1
node Repository 1 1
node Database 0 1 store
Client -> Middleware: HTTP
Middleware -> Controller: known user
Controller -> Service: checked input
Service -> Repository: business change
Repository -> Database: SQL
```

| Layer | Its job | Not its job |
|---|---|---|
| Middleware | Token, request ID, body size limit, final error handler | Business rules |
| Controller | Read input, check its shape, choose the status code | SQL |
| Service | Rules, ownership, transaction | Status codes, headers |
| Repository | Queries | Decisions |

The benefit is practical. You can test the service without HTTP, and you can call it from a queue worker too.

## Do not expose the table
Use separate classes for the request, the stored row and the response. They are often called **DTOs** (data transfer objects).

- The request class lists only the fields a client may set. This stops `"role":"admin"` from being saved.
- The response class lists only the fields a client may see. This stops `password_hash` from leaking when someone adds a column.
- You can rename a column without changing the API.

## PATCH: missing, null and empty
These three requests mean different things:

| Body | Meaning |
|---|---|
| `{}` | Leave `phone` as it is |
| `{"phone": null}` | Remove the phone number |
| `{"phone": ""}` | Set an empty text, which is probably invalid |

In many languages a missing field and a null field both become `null` after parsing. Then `{}` could delete data by accident. **JSON Merge Patch** (RFC 7396) defines the rules in the table. The core is short:

```js
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

function mergePatch(target, patch) {
  const result = isObject(target) ? { ...target } : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete result[key];
    else result[key] = isObject(value) ? mergePatch(result[key], value) : value;
  }
  return result;
}
// {name:'Asha', phone:'555-0100', address:{city:'Pune', pin:'411001'}}
// + {phone:null, address:{city:'Goa'}}
// = {name:'Asha', address:{city:'Goa', pin:'411001'}}
```

```python
def merge_patch(target, patch):
    result = dict(target) if isinstance(target, dict) else {}
    for key, value in patch.items():
        if value is None: result.pop(key, None)              # null: remove
        elif isinstance(value, dict): result[key] = merge_patch(result.get(key), value)
        else: result[key] = value
    return result

user = {"name": "Asha", "phone": "555-0100", "address": {"city": "Pune", "pin": "411001"}}
print(merge_patch(user, {"phone": None, "address": {"city": "Goa"}}))
# -> {'name': 'Asha', 'address': {'city': 'Goa', 'pin': '411001'}}
```

```java
import java.util.LinkedHashMap;
import java.util.Map;

public class Merge {
    static Map<String, Object> mergePatch(Object target, Map<?, ?> patch) {
        Map<String, Object> result = new LinkedHashMap<>();
        if (target instanceof Map<?, ?> old) old.forEach((k, v) -> result.put((String) k, v));
        patch.forEach((k, value) -> {
            String key = (String) k;
            if (value == null) result.remove(key);                                    // null: remove
            else if (value instanceof Map<?, ?> inner) result.put(key, mergePatch(result.get(key), inner));
            else result.put(key, value);
        });
        return result;
    }
    public static void main(String[] args) {
        Map<String, Object> user = new LinkedHashMap<>();
        user.put("name", "Asha");
        user.put("phone", "555-0100");
        user.put("pin", "411001");
        Map<String, Object> patch = new LinkedHashMap<>();   // Map.of does not allow null
        patch.put("phone", null);
        patch.put("pin", "403001");
        System.out.println(mergePatch(user, patch));         // -> {name=Asha, pin=403001}
    }
}
```

Run it only on a patch that has already passed an allow-list of fields. Without the list, a key named `__proto__` in the JavaScript version changes the prototype of the result, and `result.admin` can become true. An array is replaced as a whole. To change one item in a list, give the items their own URL.

## What belongs inside the transaction?
```timeline
unit ms
Good: 0-40 validate; 40-100 transaction; 100-140 reply; 140-340 email in a worker
Bad: 0-40 validate; 40-300! transaction stays open during the email call; 300-340 reply
```

Keep the transaction short, and never wait for another service inside it. An open transaction holds a connection and row locks, so other users wait too. Save an "email to send" row in the same transaction, and let a worker send it. This is the **outbox** pattern.

## Reply only after the commit
If the code sends 201 and the commit then fails, the client believes in an order that does not exist. Commit first, then reply. The opposite case, committed but the reply is lost, is what idempotency keys are for.

> Likely next question: "Where do you check that the order belongs to the user?" In the service or the query, not only in the controller. Then every caller of the service is protected, including a new endpoint written next year.

```real
Where: The "edit profile" call of a job portal. It looks trivial, but it passes the token check, validation, an ownership check, one transaction and a search index update. A mistake in any layer has a different symptom.
Problem: At 9 am every morning the site became slow with "no connection available", while the database was nearly idle. The code called an address-checking service **inside** the transaction, and that service was slow at 9 am.
Fix: Call the outside service before the transaction starts, or later in a worker. Set a timeout on it. Then graph how long transactions stay open, because this number shows the problem days before users do.
Problem: A phone number disappeared when users changed only their city. An older app sent `"phone": null` for fields it did not show, and the server read that as "delete".
Fix: Treat a missing field and a null field as different things, and test both. For the older app, ignore null in this field until its users have updated.
Story: In March 2012 a user added a key to the Rails organisation on GitHub through the public key form. GitHub named the cause: incoming form parameters were not checked properly, a problem known as **mass assignment**. | https://blog.github.com/news-insights/the-library/public-key-security-vulnerability-and-mitigation/
```

@@lesson Calling someone else's API safely
In daily work you use APIs more often than you design them. A typical question is: "Your code calls a courier API. What can go wrong?"

## Four results, not two
| Result | What you know | Action |
|---|---|---|
| 2xx | It worked | Continue |
| 4xx | It was refused | Fix the request, do not repeat (429 is the exception) |
| 5xx | It probably failed | Retry if the call is idempotent |
| Timeout | **Nothing** | It may have worked. Check, or retry with the same key |

```seq
Shop -> Courier: POST /shipments, key s-77
note: Courier creates shipment 501
Courier --> Shop: reply arrives after the timeout
Shop -> Courier: POST /shipments, key s-77 again
Courier --> Shop: 201, shipment 501
```

If the courier has no idempotency keys, send your own order number as a reference. Then search by that reference before you create a second shipment.

## Set timeouts yourself
Some HTTP clients wait for a very long time, or for ever, by default. Set two limits:

- **Connect timeout**: short, about one second. If the server is reachable, connecting is fast.
- **Response timeout**: a little above the provider's normal slow case, for example its p99 (99 of 100 calls are faster than this).

Your own caller also has a limit. If your user waits at most 3 seconds, three tries of 3 seconds each make no sense.

## Retry with backoff and jitter
```js
async function callWithRetry(send, tries = 4) {
  for (let i = 0; ; i++) {
    let wait = Math.random() * 200 * 2 ** i;   // up to 200, 400, 800 ms
    try {
      const res = await send(AbortSignal.timeout(3000));
      if (![429, 502, 503, 504].includes(res.status) || i === tries - 1) return res;
      const after = Number(res.headers.get('retry-after'));
      if (after > 0) wait += after * 1000;
    } catch (err) {
      if (i === tries - 1) throw err;          // network error or timeout
    }
    await new Promise(r => setTimeout(r, wait));
  }
}
```

```python
import random, time

def call_with_retry(send, tries=4, sleep=time.sleep):
    """send(timeout) returns (status, headers, body) and raises OSError for network errors."""
    for i in range(tries):
        wait = random.uniform(0, 0.2 * 2 ** i)              # up to 0.2, 0.4, 0.8 s
        try:
            status, headers, body = send(timeout=3)
            if status not in (429, 502, 503, 504) or i == tries - 1: return status, body
            after = headers.get("Retry-After", "")
            if after.isdigit(): wait += int(after)
        except OSError:                                     # TimeoutError is an OSError too
            if i == tries - 1: raise
        sleep(wait)

answers = iter([TimeoutError("slow"), (503, {"Retry-After": "2"}, ""), (200, {}, "done")])
def fake(timeout):
    a = next(answers)
    if isinstance(a, Exception): raise a
    return a

waits = []
print(call_with_retry(fake, sleep=waits.append))            # -> (200, 'done')
print(len(waits), waits[0] <= 0.2, 2 <= waits[1] <= 2.4)    # -> 2 True True
```

```java
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Set;
import java.util.concurrent.ThreadLocalRandom;

public class Retry {
    private static final Set<Integer> TEMPORARY = Set.of(429, 502, 503, 504);
    private static final HttpClient CLIENT = HttpClient.newBuilder()
        .connectTimeout(Duration.ofSeconds(1)).build();        // the default is no timeout at all

    static HttpResponse<String> send(HttpRequest.Builder request, int tries) throws IOException, InterruptedException {
        for (int i = 0; ; i++) {
            long wait = ThreadLocalRandom.current().nextLong(1 + (200L << i));    // up to 200, 400, 800 ms
            try {
                var res = CLIENT.send(request.timeout(Duration.ofSeconds(3)).build(),
                                      HttpResponse.BodyHandlers.ofString());
                if (!TEMPORARY.contains(res.statusCode()) || i == tries - 1) return res;
                String after = res.headers().firstValue("Retry-After").orElse("0");
                if (after.matches("[0-9]{1,4}")) wait += Long.parseLong(after) * 1000;
            } catch (IOException e) {                          // also HttpTimeoutException
                if (i == tries - 1) throw e;
            }
            Thread.sleep(wait);
        }
    }

    public static void main(String[] args) throws Exception {
        int[] calls = {0};
        var server = com.sun.net.httpserver.HttpServer.create(new java.net.InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", x -> {                       // fails twice, then works
            byte[] body = "done".getBytes();
            x.sendResponseHeaders(++calls[0] < 3 ? 503 : 200, body.length);
            x.getResponseBody().write(body);
            x.close();
        });
        server.start();
        var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + server.getAddress().getPort() + "/"));
        System.out.println(send(request, 4).body() + " after " + calls[0] + " calls");   // -> done after 3 calls
        server.stop(0);
    }
}
```

**Defaults to know:** `java.net.http.HttpClient` and the Python library `requests` have no time limit unless you set one. In C++ with libcurl, the limit for the whole transfer (`CURLOPT_TIMEOUT`) is also off by default, and connecting may take 300 seconds.

`send` receives the signal and passes it to `fetch`. Use this helper only for idempotent calls. It leaves out 500, because that is often a bug that fails again. Add it if the other API returns 500 for short problems. `Retry-After` can also hold a date, which this short version ignores.

Without the random part, all clients that failed together also come back together:

```cells
No jitter, calls per 100 ms: *900, 0, 0, 0, *900, 0, 0, 0
With jitter: 220, 240, 210, 230, 220, 230, 230, 220
```

The numbers are an illustration of the shape. The total is the same, but the peak is much lower.

## Keep the other API in one place
Put the calls behind one small class, an **adapter**. It holds the base URL, the key, the timeouts and the mapping from their fields to yours. When you change the courier, only this class changes. In tests, replace it with a fake that can also return errors and be slow.

Log the status, the duration and their request ID. Do not log the key or personal data.

> Likely next question: "And if the courier is down for an hour?" The order must still be accepted. Save it together with an outbox row "create shipment" in one transaction, show "preparing", and retry later. A circuit breaker stops useless calls in the meantime.

```real
Where: A shop's checkout that calls a payment provider, a courier and a tax service. None of them belongs to the shop, but customers blame the shop when one of them is slow at 6 pm.
Problem: The courier became slow, not dead. Each call took 30 seconds, all web threads waited for it, and even the home page stopped loading. No error was logged, because nothing had failed yet.
Fix: Set a timeout of a few seconds, limit how many calls to this courier may run at once, and move shipment creation to a queue. Then a slow courier delays labels, not the whole shop.
Problem: After an outage, all waiting jobs retried in the same second. The provider answered 429, everyone waited exactly one minute, and the same wave came back.
Fix: Add a random part to each wait, honour `Retry-After`, and limit total retries, for example to 10% of normal calls. Count retries on a dashboard, because they hide a problem before they become one.
Story: The Amazon Builders' Library warns that if each layer of a deep call chain retries on its own, database load can rise 243 times. It recommends retrying at one point only, and adding jitter to the delay. | https://builder.aws.com/content/3EumjoZascWd1oZiEgL8ORlv3qE/timeouts-retries-and-backoff-with-jitter
```

@@lesson Mock interview: API design
Read the question, answer aloud, and only then read the answer. The follow-ups go deeper on purpose. It is normal to reach a point where you say "I would check that".

## Chain 1: create a payment
**Design the call that pays for an order.**
`POST /orders/42/payments` with the payment method and an `Idempotency-Key`. The amount is not in the body, because the server knows it. The provider confirms later, so I return 202 with a payment in state `PENDING` and its URL.

**Why not just 201? You did create something.**
201 is also defensible: the payment *object* exists. I use 202 to stress that the result is still open. More important is the `status` field, because the client must not read either code as "paid".

**The provider call times out. What do you store?**
"Unknown", not "failed". The money may be taken. I leave the record in progress and ask the provider with the same key. The user sees "we are confirming your payment".

**The webhook and your status check both say "paid" at the same moment.**
Both run `UPDATE payments SET status = 'PAID' WHERE id = 7 AND status = 'PENDING'`. Only one changes a row, and only that one continues with the receipt and the stock. It writes these two tasks into an outbox table in the same transaction. Otherwise a crash after the `UPDATE` loses them, because the next try changes no row.

A weak answer: "If it times out, we show an error and the user tries again."

## Chain 2: a list that grew
**`GET /orders` returns everything and is now slow. Fix it.**
I add a limit and a cursor, sorted by `(created_at, id)`, with a matching index.

**Old clients expect the full list. Do you break them?**
A default limit would silently hide data from them. So I measure who calls without a limit, and offer paging as an optional parameter first. The limit becomes a rule only in a new version or after those clients have moved.

**The product manager wants "page 7 of 312".**
I ask what the user does with it. Usually they search for one order, so filters help more. If numbers are required, I use offset for the first pages, cap the depth, and show an estimated total.

**A client sends a cursor it edited by hand. What happens?**
The cursor is input, so I validate it and return 400 if it is broken. It never decides access: the query always contains `user_id` from the token. I can also sign it, so changes are detected.

A weak answer: "I add `LIMIT` and `OFFSET`," with no word about existing clients or an index.

## Chain 3: login and logout
**How does your mobile app stay logged in?**
A short access token, about 15 minutes, and a longer refresh token kept in the phone's secure storage. When the access token expires, the app asks for a new pair.

**The user presses "log out on all devices". Is it immediate?**
Not fully. I revoke all refresh tokens at once, but an access token works until it expires, so up to 15 minutes. If the product needs immediate logout, I check a token version on each request and pay for one lookup.

**Then why use a JWT at all?**
Fair point. With one application and one database, a server session is simpler. A JWT is worth it when many services must check the user without calling a central store.

**The app sends five requests in parallel and all get 401. What goes wrong?**
All five try to refresh. With rotation, the second one uses an old refresh token, which looks like theft, and the user is logged out. The app should run one refresh at a time and let the others wait for it.

A weak answer: "Logout deletes the token from the phone." A stolen copy still works.

## Chain 4: change a field
**`name` must become `first_name` and `last_name`. How?**
Expand and contract. I add the two new fields and keep `name` in responses, built from both.

**An old app sends only `name`. What do you save?**
I accept it and split it with a simple rule, and keep the original text too, because names do not split reliably. I document the rule. The new fields win if both arrive.

**When can you delete `name`?**
When usage is near zero. I log the app version of each caller that sends it. Reading is harder to see, because a server cannot know which fields a client uses. So I look at app versions in use, not only at requests.

**A partner never answers your emails.**
I give a clear date, send the `Deprecation` and `Sunset` headers, and may switch the field off for one hour in advance, at an announced time. This makes a silent dependency visible while it is still easy to undo.

A weak answer: "We release v2 and delete v1."

## Chain 5: one user sees another's data
**A customer reports seeing someone else's invoice. What do you do first?**
I treat it as a security incident. I tell the responsible people, keep the logs, and switch the endpoint off if I can repeat the problem.

**What are the likely causes?**
A missing ownership check on `/invoices/{id}`, or a shared cache that stored a personal response. I look at the response headers: a `HIT` from the CDN points to the cache.

**It was the CDN. How do you fix it?**
Purge the cache, then send `Cache-Control: private` or `no-store` on personal responses. I also check the CDN rules, because a rule such as "cache everything" can override the header.

**How do you stop it from coming back?**
An automatic test logs in as user A and requests objects of user B, for every endpoint with an ID. A second test checks that personal endpoints never return a public cache header.

A weak answer: "We use random UUIDs, so nobody can guess the URL."

## Chain 6: choose the style
**The mobile team complains that the home screen needs seven calls. What now?**
First I check whether they run in parallel and which ones are slow. HTTP/2 makes many small calls cheaper than they used to be.

**They are sequential, because each needs an ID from the one before.**
That is the real cost: seven round trips. On a mobile network with 100 ms each, that is 700 ms before any server work. I would add one endpoint for this screen, `GET /home`, which collects the data on the server side.

**Why not GraphQL?**
It fits if many screens have this problem and change often. For one screen, it adds a server, query cost limits and new caching rules. I would start with the endpoint and look again when we have five of them.

**One of the seven parts fails. What does `/home` return?**
200 with the parts that work, and a clear marker for the missing one, such as `"recommendations": null` with a reason. Only if the main part fails do I return an error.

A weak answer: "GraphQL is more modern," without a cost.

@@lesson Webhooks from the sending side
Most tutorials show how to **receive** a webhook. An interviewer may turn it round: "Our customers want to know when an order is paid. Design the sender." Now slow and broken servers of other people are your problem.

## The parts
```graph
node Order service 0 0
node Database 1 0 store
node Fan-out job 1 1
node Deliveries 2 1 store
node Senders 2 2
node Customer URL 1 2 user
Order service -> Database: order + event
Fan-out job -> Database: read events
Fan-out job -> Deliveries: one per URL
Senders -> Deliveries: claim due rows
Senders -> Customer URL: signed POST
```

1. The order and its **event** are saved in one transaction. So no event is lost, and none exists for an order that was rolled back.
2. The fan-out job creates one **delivery** row for each customer URL that wants this event type, and marks the event as done in the same transaction. It must not remember only the last event ID, because an event with a lower ID can be committed later.
3. Senders take rows whose time has come, send the POST, and save the result. Taking a row moves its next try some minutes ahead. If the sender crashes, the row comes back by itself, and the customer may get the event twice.

| Table | Main columns |
|---|---|
| `endpoints` | tenant, URL, event types, secrets, status |
| `events` | ID, tenant, type, payload, created time |
| `deliveries` | event ID, endpoint ID, attempts, next try, last status |

A unique constraint on `(event_id, endpoint_id)` lets the fan-out job run twice without creating a second delivery.

## Sign every request
Without a signature, anyone who learns the URL can send a false "order paid". The timestamp is part of the signed text, so an old request cannot be sent again with a new time.

```js
const mac = (secret, t, body) =>                  // body: the raw bytes, as received
  crypto.createHmac('sha256', secret).update(`${t}.`).update(body).digest('hex');

function signature(secrets, body, now) {          // sender
  return [`t=${now}`,
    ...secrets.map(s => `v1=${mac(s, now, body)}`)].join(',');
}

function verify(header, body, secret, now, tolerance = 300) {   // receiver
  const parts = header.split(',').map(p => p.split('='));
  const t = Number(parts.find(([k]) => k === 't')?.[1]);
  const want = Buffer.from(mac(secret, t, body));
  const match = parts.some(([k, v = '']) => {
    const got = Buffer.from(v);                   // compare the lengths in bytes
    return k === 'v1' && got.length === want.length && crypto.timingSafeEqual(got, want);
  });
  if (!match) return 'bad signature';
  return Math.abs(now - t) <= tolerance ? 'ok' : 'too old';
}
```

```python
import hashlib, hmac

def mac(secret, t, body):                                   # body is bytes, exactly as received
    return hmac.new(secret.encode(), str(t).encode() + b"." + body, hashlib.sha256).hexdigest()

def signature(secrets, body, now):                          # sender
    return ",".join([f"t={now}"] + [f"v1={mac(s, now, body)}" for s in secrets])

def verify(header, body, secret, now, tolerance=300):       # receiver
    parts = [p.partition("=")[::2] for p in header.split(",")]
    t = next((v for k, v in parts if k == "t"), "")
    if not (t.isascii() and t.isdigit()): return "bad signature"
    want = mac(secret, t, body).encode()
    if not any(k == "v1" and hmac.compare_digest(v.encode(), want) for k, v in parts): return "bad signature"
    return "ok" if abs(now - int(t)) <= tolerance else "too old"

body = b'{"id":"evt_1","type":"order.paid"}'
head = signature(["new-secret", "old-secret"], body, 1_800_000_000)
print(verify(head, body, "old-secret", 1_800_000_010))         # -> ok
print(verify(head, body, "new-secret", 1_800_000_010))         # -> ok
print(verify(head, body + b" ", "new-secret", 1_800_000_010))  # -> bad signature
print(verify(head, body, "new-secret", 1_800_000_400))         # -> too old
```

```java
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.List;
import java.util.stream.Collectors;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

public class Webhook {
    static String mac(String secret, String t, byte[] body) throws Exception {
        Mac m = Mac.getInstance("HmacSHA256");
        m.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        m.update((t + ".").getBytes(StandardCharsets.UTF_8));
        return HexFormat.of().formatHex(m.doFinal(body));                  // body: the raw bytes
    }

    static String signature(List<String> secrets, byte[] body, long now) throws Exception {     // sender
        var header = new StringBuilder("t=" + now);
        for (String s : secrets) header.append(",v1=").append(mac(s, Long.toString(now), body));
        return header.toString();
    }

    static String verify(String header, byte[] body, String secret, long now) throws Exception {  // receiver
        var values = java.util.Arrays.stream(header.split(",")).map(p -> p.split("=", 2))
            .filter(p -> p.length == 2)
            .collect(Collectors.groupingBy(p -> p[0], Collectors.mapping(p -> p[1], Collectors.toList())));
        String t = values.getOrDefault("t", List.of("")).get(0);
        if (!t.matches("[0-9]{1,12}")) return "bad signature";
        byte[] want = mac(secret, t, body).getBytes(StandardCharsets.UTF_8);
        boolean match = false;
        for (String v : values.getOrDefault("v1", List.of()))              // isEqual: constant time
            match |= MessageDigest.isEqual(v.getBytes(StandardCharsets.UTF_8), want);
        if (!match) return "bad signature";
        return Math.abs(now - Long.parseLong(t)) <= 300 ? "ok" : "too old";
    }

    public static void main(String[] args) throws Exception {
        byte[] body = "{\"id\":\"evt_1\",\"type\":\"order.paid\"}".getBytes(StandardCharsets.UTF_8);
        String head = signature(List.of("new-secret", "old-secret"), body, 1_800_000_000L);
        System.out.println(verify(head, body, "old-secret", 1_800_000_010L));      // -> ok
        byte[] changed = java.util.Arrays.copyOf(body, body.length + 1);
        System.out.println(verify(head, changed, "new-secret", 1_800_000_010L));   // -> bad signature
        System.out.println(verify(head, body, "new-secret", 1_800_000_400L));      // -> too old
    }
}
```

Results of a run, signed with a new and an old secret:

| Check | Result |
|---|---|
| Receiver knows only the old secret | `ok` |
| Receiver knows the new secret | `ok` |
| One space added to the body | `bad signature` |
| Checked 400 seconds later | `too old` |

The first two rows show how to **change a secret** without a break. For some days the sender signs with both, and the receiver updates when it is ready. The third row shows why the receiver must use the raw bytes, not JSON that was parsed and written again. One gap stays: an exact copy sent again within the five minutes still passes. So the receiver also remembers the event IDs it has seen.

## Retry for days, not for seconds
A customer's server may be down for a night. A possible plan, with waits of 1 minute, 5 minutes, 30 minutes, 2 hours, 6 hours, 12 hours and 24 hours:

```bars
log
After try 2: 1 min
After try 4: 36 min
After try 6: 516 min
After try 8: 2,676 min
```

That is almost 45 hours in total. Each wait also gets a random part. Any 2xx answer is a success. A timeout (say 10 seconds), a redirect, a 4xx or a 5xx is a failure.

If an endpoint fails for several days, switch it **off**, send an email, and keep the events so they can be sent later.

## One slow customer must not delay the others
With one simple queue, 50,000 events for a dead server stand in front of everyone else.

```cells
One queue: *A, *A, *A, *A, B, C
Limit per endpoint: *A, B, C, *A
```

Let senders take at most a few running deliveries per endpoint. A dead endpoint then blocks only itself.

## The URL is untrusted input
A customer could register `http://169.254.169.254/` or an internal host name, and your sender would call it from inside your network. This is **SSRF**. Defences:

- Allow only `https`, and do not follow redirects.
- Resolve the name, refuse private and local addresses, and **connect to the address you checked**. Otherwise DNS can give a different answer the second time.
- Run senders in a separate network without access to internal systems.
- Show the customer only the status and a short part of the reply.

## What customers need from you
- A page with every attempt: time, status, duration, and a **resend** button.
- A "send test event" button.
- `GET /v1/events?after=...`, so a customer who was offline can catch up.
- Honest documentation: events can arrive **twice** and in the **wrong order**. Each has a unique `id`.

> Likely next question: "Full object or only an ID in the payload?" The full object saves a call but may be old when it arrives, and it copies personal data to more places. An ID with a type forces the receiver to fetch the current state. Many teams send a small summary plus the ID.

```real
Where: An invoicing service that tells 3,000 small shops when an invoice is paid. Some receivers are modern, some are a PHP script on shared hosting that is offline every night between 2 and 3 am.
Problem: One large customer imported 200,000 invoices, and its server answered in nine seconds. All sender threads worked for this one customer, and other shops got their "paid" message three hours late.
Fix: Limit running deliveries per endpoint and take work from endpoints in turn. Watch the age of the oldest delivery **per endpoint**, not only in total, so you see whether one customer or everybody is late.
Problem: A shop said "we never got the event". The logs were already deleted, so support could neither prove nor repair anything.
Fix: Keep each attempt with its status code for 30 days and show it to the customer. Most of these tickets end when the customer sees their own server's `500` and presses "resend".
Story: Segment described in 2018 how it delivers to over 200 outside endpoints, dozens of which are failing at any moment. Plain queues let one bad endpoint slow the rest. So it stores jobs in a database and retries for four hours. | https://www.twilio.com/en-us/blog/archive/2018/introducing-centrifuge/
```

@@lesson Break it, then fix it: API security
A good security answer is concrete. Here is a small shop API with ten faults, one for each entry of the **OWASP API Security Top 10 (2023)**. Cover the right columns and find them yourself first.

| # | What the API does | What an attacker does |
|---|---|---|
| 1 | `GET /orders/{id}` returns any order to any logged-in user | Counts through the IDs |
| 2 | `POST /login` allows endless attempts | Tries leaked passwords |
| 3 | `GET /users/{id}` returns the full row, `PATCH /me` saves the full body | Reads hidden fields, sends `"role":"admin"` |
| 4 | `GET /orders?limit=1000000` works | Fills memory with a few calls |
| 5 | `POST /admin/refunds` is only hidden in the menu | Calls it directly |
| 6 | The "new customer" coupon has no limits | A bot opens 5,000 accounts |
| 7 | `POST /avatar {"url": ...}` loads any URL | Reads internal services |
| 8 | Errors show stack traces, CORS allows every origin | Learns versions and paths |
| 9 | `/v0/` is still online and forgotten | Uses the old, unprotected version |
| 10 | The courier's reply is stored without checks | Sends script code through the courier |

## Names and fixes
| # | OWASP name | Fix |
|---|---|---|
| 1 | Broken object level authorisation | Owner in the query, 404 if not found |
| 2 | Broken authentication | Limits per account and IP, second factor |
| 3 | Broken object **property** level authorisation | Allow-lists for input and output |
| 4 | Unrestricted resource consumption | Maximum page size, body size, time and cost |
| 5 | Broken **function** level authorisation | Role check on the server, deny by default |
| 6 | Unrestricted access to sensitive business flows | Limits per person or card, delay, review |
| 7 | Server side request forgery | Check the address, separate network |
| 8 | Security misconfiguration | Same safe settings everywhere, tested in CI |
| 9 | Improper inventory management | A list of all hosts and versions, with owners |
| 10 | Unsafe consumption of APIs | Validate partner data like user input |

Numbers 1, 3 and 5 are easy to mix up. Ask: is the wrong thing the **object**, a **field** of it, or the **action**?

```tree
May this request pass?
  Action | may a customer call refunds? (5)
    Object | is order 43 yours? (1)
      Field | may you set role, or see margin? (3)
```

## Fix number 3 in code
```js
// Before: whatever arrives is saved
Object.assign(user, body);
return { status: 200, body: user };      // includes password_hash
```

```js
// After: one list for input, one for output
const EDITABLE = ['name', 'phone'];

function updateMe(user, body) {
  const unknown = Object.keys(body).filter(k => !EDITABLE.includes(k));
  if (unknown.length) return { status: 422, body: { unknown } };
  Object.assign(user, body);
  return { status: 200, body: { id: user.id, name: user.name, phone: user.phone } };
}
// updateMe(user, { role: 'admin' })  ->  422, { unknown: ['role'] }
```

Each value still needs its own check for type and length. The list only decides **which** fields may come in.

## Faults that work together
A real attack often uses several small faults:

```flow
Old v0 host (9) > No ownership check (1) > No limits (4) > All customers copied
```

None of the three is unusual alone. Together they lose the whole customer table. So one layer must not depend on another being perfect.

## Where to put each defence
| Place | Good for | Not enough for |
|---|---|---|
| Gateway | TLS, token check, rate and size limits | Ownership: it does not know who owns order 43 |
| Service | Roles, ownership, allowed fields | Floods of traffic |
| Database | Tenant rules, least rights for the app user | Business rules |
| Monitoring | Unusual volume, many 403 and 404 | Stopping the first request |

## Test the holes
1. For each endpoint with an ID: user A requests an object of user B and must get 404.
2. For each admin endpoint: a normal token must get 403.
3. For each write: extra fields such as `role` and `price` must be refused.
4. Compare the routes of the running server with the OpenAPI file. A route that is missing there is number 9.

> Likely next question: "A security report says order IDs can be guessed. Is that the bug?" No. The missing ownership check is the bug. Random IDs make guessing harder, but a link that was shared or logged still opens a stranger's order.

```real
Where: A phone company's self-service API. The app shows a customer's plan, bills and address. Behind it are a new version, an older one for a partner shop, and a test host that was made public "for one week".
Problem: A review found that the check for tokens was active on the main host but not on the old partner host. Both used the same customer database. The team had fixed the fault once and believed it was gone.
Fix: Search for the same fault on **every** host when you fix it on one. Keep a list of hosts and versions, compare it with DNS and the gateway each week, and switch off what has no owner.
Problem: A normal user of the web shop found `/admin/export` in the JavaScript file and opened it. The button was hidden, but the server never asked for a role.
Fix: Deny by default: a route without a declared permission does not start. Then a forgotten check becomes a failed build and not a data leak.
Story: After the 2022 Optus breach, the Australian regulator alleged in court papers that a coding error had weakened an API's access control. Optus noticed it on its main site in August 2021, but not on an unused API that was still online. | https://www.itnews.com.au/news/optus-breach-allegedly-enabled-by-access-control-coding-error-608985
```

@@lesson Testing an API: contracts, mocks and useful cases
"How do you test your API?" is a common question, and "with Postman" is a weak answer. Say what each kind of test proves, and what it cannot prove.

## Four kinds of test
| Test | What runs | Finds | Cost |
|---|---|---|---|
| Unit | One function, no network | Wrong rules, such as a total or a state change | Milliseconds |
| API test | Real HTTP, real test database | Status codes, validation, permissions, SQL | A second or less |
| Contract | Compares messages with an agreed description | A change that breaks a client | Fast |
| End-to-end | All services in a test environment | Wrong settings and connections | Slow, sometimes fails without a reason |

Use many of the first two, a contract test for each partner, and only a few end-to-end tests for the main journeys, such as "order and pay".

## A table of cases
Do not write one test for each idea. Write the cases as data. This test uses only Node's built-in tools and passed when it was run:

```js
const cases = [
  ['owner',            '/orders/42', 'tok-asha', 200],
  ['another customer', '/orders/42', 'tok-ben',  404],
  ['no token',         '/orders/42', null,       401],
  ['unknown order',    '/orders/99', 'tok-asha', 404],
];

test('GET /orders/{id}', async t => {
  await new Promise(r => server.listen(0, r));      // any free port
  const base = `http://localhost:${server.address().port}`;
  for (const [who, path, token, want] of cases)
    await t.test(who, async () => {
      const headers = token ? { authorization: `Bearer ${token}` } : {};
      const res = await fetch(base + path, { headers });
      assert.equal(res.status, want);
      if (want === 200)
        assert.equal(typeof (await res.json()).total.amount, 'number');
    });
  server.close();
});
```

The second row is the most valuable one. A new endpoint gets the same four rows, so nobody can forget the ownership check.

## Words for test doubles
- A **stub** gives a fixed answer: "the courier says 201".
- A **mock** also checks how it was called: "exactly once, with this key".
- A **fake** is a small working version, such as an in-memory store.
- A **sandbox** is a test system that the provider runs.

## The mock that lied
You replace the payment service by a mock. All tests are green. Then the real service changes, and production breaks:

```seq
Test -> Your code: pay order 42
Your code -> Mock: POST /charges
Mock --> Your code: amount: 45000
note: green, but the real service changed
Your code -> Real service: POST /charges
Real service --> Your code: total: { amount: 45000 }
```

The mock repeats what **you** believed on the day you wrote it. A **contract test** closes the gap from both sides:

```graph
node Your tests 0 0
node Contract file 1 0 store
node Provider CI 2 0
Your tests -> Contract file: what I use
Provider CI -> Contract file: do I still do it?
```

1. Your tests write down which requests you send and which fields you read. This is a **consumer-driven contract**. Pact is a known tool.
2. The provider's build replays these requests against the real service. If it removes a field that you read, **its** build fails, before the release.

If the provider is another company, it will not run your file. Then record a real answer from its sandbox, use it as the stub, and run a small check against the sandbox every night.

## The cases people forget
| Group | Examples |
|---|---|
| Slow and broken partners | A reply after your timeout, half a JSON body, a 200 with an HTML page |
| Repeats | The same key twice, also at the same moment |
| Edges | Quantity 0, 1, maximum, maximum + 1, an empty list, an emoji in a name |
| Time | The last day of a month, a token that expires during the call |
| Old clients | Requests recorded from the oldest supported app |

## Tests that sometimes fail
A **flaky** test fails without a change in the code. Usual causes: a fixed waiting time, shared test data, the real clock, or a dependence on test order. Wait for a condition instead of a time, let each test create its own data, and pass the clock in. If people learn to press "run again", they will also ignore a real fault.

> Likely next question: "Is 100% coverage your goal?" No. Coverage shows which lines ran, not whether the result was checked. I first cover money, permissions and state changes, and I add a test for each bug that reached users.

```real
Where: A travel site that sells trains, hotels and insurance from three partners. Each partner has a sandbox, but the hotel sandbox is empty at weekends and the train sandbox answers in 50 ms, unlike production.
Problem: The full test run took 70 minutes and failed in one of four runs because of a partner's sandbox. Developers pressed "run again" until it was green, and a real booking fault passed through in the same way.
Fix: Block a merge only on tests you control: API tests with stubs and contracts. Run sandbox checks on a schedule and send their failures to a separate channel. The main run now takes minutes, and red means something again.
Problem: The train partner answered in eight seconds during a holiday. The code had a timeout, but no test had ever used it, and the error handler itself crashed.
Fix: Add a stub that waits, one that closes the connection, and one that returns an HTML page with status 200. Each partner adapter must pass these three before it is released.
Story: On 19 July 2024 a CrowdStrike update made Windows machines crash. Its summary says the sensor expected 20 input fields, but the update provided 21. New checks count the fields, and updates now pass through several release rings. | https://crowdstrike.com/wp-content/uploads/2024/08/Executive-Summary_Root-Cause-Analysis_Channel-File-291.pdf
```

@@lesson Multi-tenant APIs, keys, quotas and developer experience
Many products are sold to companies, not to single users. Each company is a **tenant**: a school, a clinic, a shop. All use the same servers, and none may ever see another's data.

## Three ways to separate the data
| | Shared tables | Schema per tenant | Database per tenant |
|---|---|---|---|
| How | A `tenant_id` column | Same tables, own namespace | Own database |
| Cost for 5,000 tenants | Low | Medium, migrations take long | High |
| A forgotten filter | Shows a stranger's data | Harder to do | Nearly impossible |
| Restore one customer | Difficult | Possible | Easy |
| Fits | Many small customers | Some hundreds | A few large ones with strict rules |

A mix is common: shared tables for most, and an own database for the largest customers. So keep "where does tenant 7 live?" in one lookup.

## Where does the tenant ID come from?
From the token or the API key, **never** from the body or a header that the client can choose.

```seq
Client -> API: GET /invoices, key sk_live_...
API -> Database: hash of the key: which tenant?
Database --> API: tenant 7
API -> Database: invoices WHERE tenant_id = 7
API --> Client: 200, only tenant 7
```

One forgotten `WHERE tenant_id` is a data leak, so add a second wall. PostgreSQL offers **row-level security**:

```
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
CREATE POLICY one_tenant ON invoices
  USING (tenant_id = current_setting('app.tenant_id')::bigint);

-- for each request, inside its transaction:
SELECT set_config('app.tenant_id', '7', true);
```

Now a query without a filter still returns only tenant 7. Superusers and roles with `BYPASSRLS` skip these rules, and so does the owner of the table unless you add `FORCE ROW LEVEL SECURITY`. So the app must connect as a different, normal user.

The tenant must also be part of **every** other key: cache keys (`t7:invoice:81`), file paths, search filters, queue messages and log lines. A unique rule becomes `UNIQUE (tenant_id, invoice_number)`.

## API keys done well
```js
const digest = key => crypto.createHash('sha256').update(key).digest('hex');

function createKey(tenantId, mode, table) {
  const key = `sk_${mode}_${crypto.randomBytes(24).toString('base64url')}`;
  table.set(digest(key), { tenantId, mode, hint: key.slice(-4), revoked: false });
  return key;                       // shown once, never stored
}
function findTenant(key, table) {
  const row = table.get(digest(key));
  return row && !row.revoked ? row.tenantId : null;
}
```

```python
import hashlib, secrets

def digest(key): return hashlib.sha256(key.encode()).hexdigest()

def create_key(tenant, mode, table):
    key = f"sk_{mode}_{secrets.token_urlsafe(24)}"         # 192 random bits
    table[digest(key)] = {"tenant": tenant, "hint": key[-4:], "revoked": False}
    return key                                             # shown once, never stored

def find_tenant(key, table):
    row = table.get(digest(key))
    return row["tenant"] if row and not row["revoked"] else None

table = {}
key = create_key(7, "live", table)
print(find_tenant(key, table), find_tenant("sk_live_guess", table), key in str(table))   # -> 7 None False
```

- The database holds only the hash. A plain SHA-256 is enough here, because the key has 192 random bits. A **password** needs a slow hash, because people choose weak ones.
- The prefix shows what it is. Tools can then find a key that was committed to a repository by mistake, and `test` is easy to tell from `live`.
- Allow two active keys, so a customer can change keys without a break.
- Save the last use and give each key only the rights it needs.

## Quotas and noisy neighbours
One tenant's import must not slow the others. You need several limits, because they protect different things:

| Limit | Example | Protects |
|---|---|---|
| Rate | 50 requests per second | Servers, short peaks |
| Running at once | 10 requests in progress | Database, slow calls |
| Quota | 100,000 calls per month | Price plan, cost |
| Size | 100 items per page | Memory |

```timeline
unit s
Tenant A, export: 0-10 10 calls running; 10-40! further calls get 429
Tenant B, normal: 0-40 not affected
```

Say in the headers and the documentation how much is left. Return 429 for a rate limit. For a used-up monthly plan, use a different error `code`, because waiting a second will not help.

## Developer experience
Your users are developers. The measure is simple: how long until the first successful call?

- One `curl` command that works after copying, and a **test mode** with invented data.
- Client libraries (**SDKs**) that already contain retries, timeouts, paging and signature checks. Generate the base from the OpenAPI file and add the comfortable parts by hand.
- Error messages that say what to do: "`amount` must be an integer in the smallest unit, for example 45000".
- A changelog, a status page, and a request ID in each response.

> Likely next question: "One customer wants all its data in Europe. What changes?" The lookup from tenant to database now also gives a region. Requests are sent there, and copies count too: backups, logs, search and analytics must stay in that region.

```real
Where: A school management system used by 900 schools. Teachers enter marks, parents read them, and some schools connect their own software through the API. All schools share the same tables, with a `school_id` column.
Problem: A developer added a report and cached it under `report:class-5b`. Two schools have a class 5B. The second school saw the first one's marks for ten minutes, although every SQL query had the correct filter.
Fix: Build cache keys in one function that requires the tenant and cannot be called without it. Add a test with two tenants that have **the same names and numbers** everywhere, because equal data makes such mix-ups visible.
Problem: One school's script loaded the full pupil list every minute, day and night. Each call was cheap, but together they took a third of the database's time.
Fix: Graph database time per tenant, not only requests. Offer what the script really needs, such as `?updated_after=` or a webhook, and set a limit on running requests per key.
Story: Stripe wrote in 2017 that it runs four kinds of limiter: request rate, requests in progress, and two that drop less important work under load. It advises watching what a new limiter would block before you switch it on. | https://stripe.com/blog/rate-limiters
```

@@lesson Long-running operations: start, watch, cancel, repeat
Some work takes minutes: a yearly report, a video conversion, an import of 40,000 products. No HTTP request should stay open that long. Proxies cut it, phones lose the network, and a refresh starts the work again. The first lesson showed the short answer, 202 and a URL. This lesson handles the questions that follow.

**When?** Google's API rules use about 10 seconds as a rule of thumb. If the work can take longer, return an operation.

## The operation is a resource
Do not only return "accepted". Create a thing with an address:

```
POST /v1/reports          Idempotency-Key: k1
{"year": 2026}

202 Accepted
Location: /v1/operations/job_81
Retry-After: 5
{"id": "job_81", "state": "QUEUED"}
```

```
GET /v1/operations/job_81

200 OK
Retry-After: 5
{"id": "job_81", "state": "RUNNING", "progress": {"done": 40, "of": 100, "unit": "stores"},
 "created_at": "2027-01-10T09:00:00Z", "expires_at": null}
```

And at the end one of these two, never both:

```json
{ "id": "job_81", "state": "DONE", "result": { "report": "/v1/reports/2026" }, "expires_at": "2027-02-09T09:05:00Z" }
```

```json
{ "id": "job_81", "state": "FAILED", "error": { "code": "SOURCE_MISSING", "message": "No data for March.", "retryable": false } }
```

Look at the status code of the last answer. It is **200**, although the job failed. The question "how is job 81?" was answered correctly. The error of the job is in the body. This is not the mistake "200 with an error inside", because the request itself did work.

Errors that are known at once, such as a wrong year, do not create an operation. Answer the `POST` with 422.

## The life of an operation
```graph
node QUEUED 0 0
node RUNNING 1 0
node DONE 2 0
node FAILED 2 1 bad
node CANCELLED 0 1 bad
QUEUED -> RUNNING: worker takes it
RUNNING -> DONE
RUNNING -> FAILED
RUNNING -> CANCELLED: worker stops
QUEUED -> CANCELLED
```

`DONE`, `FAILED` and `CANCELLED` are final. A client can rely on it: after a final state nothing changes any more.

## Started twice
The user presses "Create report" again, from another tab, with a new idempotency key. For the same user and the same input, the running job is the right answer. The database can guarantee that:

```sql
CREATE UNIQUE INDEX one_active ON jobs (owner_id, kind, params_hash)
WHERE state IN ('QUEUED', 'RUNNING');            -- finished jobs do not count

INSERT INTO jobs (id, owner_id, kind, params_hash) VALUES ('job_82', 7, 'report', 'march')
ON CONFLICT DO NOTHING RETURNING id;             -- no row: read the active job and return it
```

Run on PostgreSQL, the first insert returned `job_81`, the second one returned no row, and after `job_81` was cancelled a new job could start. If the active job ends just before you read it, the read finds nothing. Then repeat the `INSERT`. Both protections are useful: the idempotency key handles a repeated **request**, and the index handles a repeated **wish**.

## How does the client learn the end?
```seq
App -> API: POST /reports
API --> App: 202, job_81, Retry-After: 5
App -> API: GET job_81
API --> App: RUNNING 40 of 100, Retry-After: 5
Worker -> Worker: finishes
Worker -> Partner: webhook operation.done
App -> API: GET job_81
API --> App: DONE, link to the result
```

- **Polling** with `Retry-After` is always there. The server chooses the speed and can slow all clients down. The client waits a little longer each time, up to a limit such as 30 seconds.
- **A long poll** saves requests: `GET /operations/job_81?wait=20` answers when the state changes, or after 20 seconds.
- **A webhook** for servers, **server-sent events** or a push message for people.

Whichever you add, keep the `GET`. A webhook can be lost, and then the client needs a way to ask.

10,000 clients that ask every 5 seconds make 2,000 requests per second. So this `GET` must be one read by primary key, or come from a cache for one second.

## Cancel is a wish
`POST /v1/operations/job_81/cancel` cannot stop a program on another machine at once. It writes down the wish, and the worker looks at it between two steps:

```sql
UPDATE jobs SET cancel_wanted = true
WHERE id = 'job_81' AND owner_id = 7 AND state IN ('QUEUED', 'RUNNING');

-- the worker, after each store: save the progress and read the wish in one step
-- attempt: which start of the job this is, see "The worker dies" below. No row back: stop
UPDATE jobs SET progress = 40 WHERE id = 'job_81' AND attempt = 1 RETURNING cancel_wanted;
```

A job that is still `QUEUED` is ended by the worker that takes it: it reads the wish before the first step. Answer 202, because the job may still end as `DONE` if it was faster. Document what happens with half of the work: is it removed, or kept?

```timeline
unit s
Client: 0-30 waits; 30-31! cancel; 31-40 sees RUNNING; 40-50 sees CANCELLED
Worker: 0-38 stores 1 to 12; 38-40 cleans up
```

**In your language:** Python has no safe way to stop a thread from outside, so the worker checks a flag. In Java, `future.cancel(true)` only sends an interrupt, and the code must react to it. In C++, `std::jthread` gives the work a `stop_token` to check. In all three it is the same idea: the work asks "should I stop?"

## The worker dies
The state says `RUNNING`, but nobody works. So the worker renews a time stamp, for example every 20 seconds. If it is older than a minute, another worker takes the job. This is the lease from the lesson "Distributed job scheduler" in System Design Case Studies. The first worker may not be dead, only slow, and wake up later. So each start raises an attempt number, and every `UPDATE` of a worker also asks for its own number. If no row changes, the worker has lost the job and must stop. The job must be safe to start again: write the result under a new name first, and make it visible in the last step.

## Progress that is honest
Do not send only "73%". Send counted things: 40 of 100 stores. If you do not know the total, say so and send only `done`. A bar that waits at 99% for ten minutes creates more support calls than no bar.

## Clean up
Results cost storage and may hold personal data. Give each finished operation an `expires_at`, for example 30 days, and answer **410 Gone** or 404 after that. Check the owner on every `GET`: a job ID is not a password.

> Likely next question: "Why not simply raise the timeout to ten minutes?" Then one connection and often one thread per user is held for ten minutes. Each deploy and each lost network breaks the work, the client cannot ask how far it is, and a retry starts it again.

```real
Where: An accounting service creates the yearly report for 5,000 small firms. All of them press the button in the first week of January.
Problem: The work ran inside the request. The proxy stopped it after 60 seconds, but the server continued. People pressed again, and the same report was calculated six times at once.
Fix: An operation with a unique index for active jobs. A second click shows the running job and its progress.
Problem: After a deploy, 200 jobs stayed at "RUNNING" for ever. Their workers had been stopped, and nobody renewed or ended them.
Fix: A lease with an end time, and an alert on the oldest job without a sign of life. On shutdown, a worker gives its job back to the queue.
```

@@lesson Keeping a copy in step: change feeds, sync tokens and deletions
Many API clients do not read a page. They keep a **copy**: a phone with an offline calendar, a shop that mirrors your product list, a partner's database. Their question is: "What has changed since I was here last?" The simple answer loses data in three ways. Interviewers like it, because each way looks impossible at first.

## The simple answer and its three holes
```
GET /items?updated_after=2027-01-10T09:00:00Z&limit=100
```

**Hole 1: the same time.** 150 items were changed by one import and have the same `updated_at`. The page ends at 100. "After this time" jumps over the other 50. "From this time" returns the same 100 for ever. The repair is known from pagination: a second column that is unique, so compare `(updated_at, id)`.

**Hole 2: deleted items.** A deleted row is not in any list. The client keeps it for ever. The repair: do not delete at once. Mark the row (`deleted = true`) and send this as a change. Such a mark is a **tombstone**.

**Hole 3: the late commit.** This one surprises even experienced people:

```timeline
unit s
Transaction A: 0-1 takes number 1; 1-6! still open; 6-7 commit
Transaction B: 2-3 takes number 2, commits
Sync client: 3-4 reads, sees only 2; 7-8 asks after 2: nothing
```

Number 1 became visible after number 2. The client has already gone past it, and **never** gets it. This is true for times and for counters from a sequence, because both are taken before the commit.

It was easy to show on PostgreSQL. A transaction inserted a row, waited two seconds and then committed. A reader in between got only the later row, and the question "after 2" stayed empty afterwards.

## Three repairs for the late commit
| Repair | How | Price |
|---|---|---|
| Look back | Ask again for the last 60 seconds each time, ignore what you know | Simple. Fails if a transaction runs longer |
| Read only finished history | The query stops before the oldest open transaction | One long writing transaction delays all |
| Take the order from the log | Read changes from the database log (CDC) or an event topic | One more system |

The second one in PostgreSQL. Each change stores the ID of its transaction, and this ID is the first part of the cursor:

```sql
ALTER TABLE items ADD COLUMN changed_by xid8 NOT NULL DEFAULT pg_current_xact_id(),
                  ADD COLUMN change_no bigserial;
-- each UPDATE also sets changed_by = pg_current_xact_id(), change_no = nextval('items_change_no_seq')

SELECT changed_by, change_no, id, name, deleted FROM items
WHERE tenant_id = 7
  AND (changed_by, change_no) > ($1::xid8, $2)                    -- the cursor
  AND changed_by < pg_snapshot_xmin(pg_current_snapshot())        -- all of these are finished
ORDER BY changed_by, change_no
LIMIT 100;
```

This `ALTER TABLE` writes the whole table again and blocks it during that time, because each old row needs its own number. That is fine for a small table. For a large one, go in steps, as in "Changing a live system: migrations without downtime" in the topic System Design. You also need an index on `(tenant_id, changed_by, change_no)`.

`pg_snapshot_xmin` is the lowest transaction ID that is still active. Everything below it is committed or rolled back, so nothing can appear there later. In the same test this reader first got **nothing**, and after the slow commit it got both rows in the right order. One warning: if you load the table into a new database server from a dump, the transaction IDs there start low again. Then answer old tokens with 410, and give all rows a new `changed_by`.

Why is `change_no` alone not enough as a cursor? Because an older transaction can take a later number. The test had such a case too. The first read returned number 3, and the next read, after that cursor, returned number 2 from the slower transaction. With `change_no` alone, number 2 would have been lost.

## The API around it
```
GET /v1/items/changes?limit=100
-> {"changes": [...], "next": "tok_a1", "more": true}

GET /v1/items/changes?after=tok_a1
-> {"changes": [{"id": "it_5", "name": "Desk", "price": 9900},
                {"id": "it_9", "deleted": true}],
    "next": "tok_a2", "more": false}
```

- The token is **opaque**: the client stores it and sends it back, and never looks inside. Then you can change the method later.
- `next` comes also on the last page and when nothing has changed. The client needs it for tomorrow.
- An item that changed five times comes once, in its newest form. The client wants the state, not the history.

```seq
Phone -> API: changes, no token
API --> Phone: 100 items, tok_a1, more
Phone -> API: after tok_a1
API --> Phone: 40 items, tok_a2, no more
note: next day
Phone -> API: after tok_a2
API --> Phone: 2 changed, 1 deleted, tok_a3
note: after three months
Phone -> API: after tok_a3
API --> Phone: 410 Gone, start again
```

**Why 410?** Tombstones cannot stay for ever. If you remove them after 60 days, a token of 90 days ago can no longer give a complete answer. So say it openly. The client deletes its copy and loads everything again. A quiet, incomplete answer is much worse.

## The client's side
1. Save the changes **and** the token in one local transaction. If the app saves the token first and crashes, it has lost these changes.
2. Expect the same change twice. "Set item 5 to this" is safe to repeat.
3. Changes made on the phone while it was offline go up with the version they are based on. If the server has a newer one, it answers 409 or 412, and the app must decide or ask.
4. After an error, wait with a random delay. Otherwise all phones start their full reload together.

## Lists that people look at
For a list on a screen, small errors matter less. Choose what fits:

| The user | Use |
|---|---|
| Scrolls through a feed | Cursor. New items only behind a "12 new" button |
| Works through a list of tasks and finishes them | Cursor. With an offset, each finished task makes the next page skip one |
| Exports everything | A snapshot: a job that writes a file, not 5,000 pages |
| Sorts by a value that changes, such as price | A cursor can show one twice. Accept it, or use a snapshot |

The second line is a classic bug: read page 1, handle its 20 tasks, read page 2. After the 20 have left the list, page 2 starts at the old position 41. Twenty tasks are never seen.

> Likely next question: "Why not only webhooks?" A webhook is quick but can be lost, or arrive while the receiver is down. The change feed is slower but complete. Good integrations use both: the webhook says "something is new", and the client then reads the feed.

```real
Where: A cash desk app keeps the price list of a shop on 300 tablets, because the network in the shop often fails.
Problem: A product was withdrawn, but some tablets still sell it. The server had deleted the row, and the sync only sent rows that exist.
Fix: Keep a tombstone for 90 days. A tablet that was switched off longer gets 410 and loads the full list.
Problem: About once a week, one new price is missing on all tablets. An import takes 40 seconds in one transaction, and tablets that sync in these seconds go past its time stamps.
Fix: Read only finished history, or look back further than the longest transaction. Compare a checksum of the list each night, so the next hole of this kind is found by you.
Story: Google Calendar's API works this way. The client stores a sync token and gets everything that changed since then, always with the deleted entries. If the server no longer accepts the token, it answers 410, and the client must delete its copy and begin a new full sync. | https://developers.google.com/workspace/calendar/api/guides/sync
```

@@lesson gRPC and GraphQL in production: deadlines, retries, cost limits
An earlier lesson showed what both look like. This one covers what you must set before real traffic arrives. The defaults of both are friendly for a demo and dangerous in production.

## gRPC: the deadline travels
A **timeout** says "wait at most 500 ms". A **deadline** says "this must be done by 09:00:00.500". The difference shows when one service calls another:

```timeline
unit ms
Gateway, limit 500: 0-500 waits
Orders: 20-120 own work; 120-500 waits for Stock
Stock with deadline: 130-500 works, stops at 500
Stock without deadline: 130-500 works; 500-2000! works for nobody
```

By default gRPC sets **no** deadline, so a client may wait for ever. When a server calls the next service, the remaining time should go along. Java and Go pass it on by default, if you use the current context. In C++ you must switch it on. In Python, calculate it yourself from `context.time_remaining()`:

```python
def Reserve(self, request, context):
    left = context.time_remaining()                      # None: the caller set no deadline
    budget = min(left - 0.05, 0.4) if left is not None else 0.4     # keep 50 ms for our own answer
    if budget <= 0:
        context.abort(grpc.StatusCode.DEADLINE_EXCEEDED, "no time left")
    return self.stock.Check(request, timeout=budget)
```

```java
var reply = stock.withDeadlineAfter(400, TimeUnit.MILLISECONDS)   // the shorter one wins:
                 .check(request);                                  // this one, or that of our own caller
```

```cpp
auto ctx = grpc::ClientContext::FromServerContext(*server_context);     // carries deadline and cancel on
ctx->set_deadline(std::chrono::system_clock::now() + std::chrono::milliseconds(400));
grpc::Status s = stock->Check(ctx.get(), request, &reply);
```

These three pieces show the calls only. They need generated classes and a server, and they were not run here.

On the wire the deadline goes as the **remaining time**, not as a clock time. So two servers with different clocks still agree.

## gRPC: which errors to retry
Without a retry policy, gRPC repeats a call only when it is sure that no server has processed it. More must be configured, for each service or method:

| Status | Meaning | Retry? |
|---|---|---|
| `UNAVAILABLE` | Not reachable, or going away | Yes, with backoff, if the call is safe to repeat |
| `DEADLINE_EXCEEDED` | Time is over. It may have worked | Usually no time left. Else only with an idempotency key |
| `RESOURCE_EXHAUSTED` | Limit or quota | Only after a wait |
| `ABORTED` | A conflict, such as a newer version | Read again, then repeat the whole step |
| `INVALID_ARGUMENT`, `NOT_FOUND`, `FAILED_PRECONDITION` | The request is the problem | No |
| `INTERNAL`, `UNKNOWN` | A bug, often | No, look at it |

You can also set a budget (`retryThrottling`): the client counts failures against successes and stops retrying when too many calls fail. For streams, remember that a retry is no longer possible after the first part of the answer has arrived. The application must continue by itself, for example "from number 512 on".

## gRPC: connections and streams
- **Reuse the channel.** It holds the connection. A new channel for each call means a new TCP and TLS handshake each time.
- **One connection has a limit of parallel calls.** Further calls wait in the client, and it looks like a slow server. With many long streams, use several channels.
- **A stream stays on one server.** A load balancer cannot move it. After you add servers, they stay empty until streams end. So let a stream end after some minutes, and let the client open a new one.
- **Slow readers.** HTTP/2 stops the sender when the reader does not read. If your code puts messages into its own list meanwhile, that list grows without end. Check whether the stream is ready, and drop or join old values.

## GraphQL: the client writes the query
In REST you know the cost of each endpoint. In GraphQL a stranger decides. This short query is legal:

```
{ orders(first: 100) { items(first: 50) { restaurant { orders(first: 100) { id } } } } }
```

Count the objects: 100 orders, 5,000 items, 5,000 restaurants, 500,000 orders. That is 510,100 objects from one line. **A depth limit alone does not help**: the query is only four levels deep. So calculate a cost **before** running it, and let each list multiply what is below it:

```python
COST = {"orders": 1, "items": 1, "restaurant": 1}          # price of loading one object

def cost(query, times=1):
    """query: {field: (limit, {sub fields})}. A list multiplies everything below it."""
    total = 0
    for field, (limit, inside) in query.items():
        objects = times * limit
        total += objects * COST.get(field, 0) + cost(inside, objects)
    return total

small = {"orders": (10, {"items": (5, {})})}
deep = {"orders": (100, {"items": (50, {"restaurant": (1, {"orders": (100, {})})})})}
print(cost(small))                                         # -> 60
print(cost(deep))                                          # -> 510100
```

```java
import java.util.Map;

public class Cost {
    record Field(int limit, Map<String, Field> inside) {}
    static final Map<String, Integer> COST = Map.of("orders", 1, "items", 1, "restaurant", 1);

    static long cost(Map<String, Field> query, long times) {     // a list multiplies everything below it
        long total = 0;
        for (var e : query.entrySet()) {
            long objects = Math.multiplyExact(times, e.getValue().limit());
            total += objects * COST.getOrDefault(e.getKey(), 0) + cost(e.getValue().inside(), objects);
        }
        return total;
    }
    public static void main(String[] args) {
        var none = Map.<String, Field>of();
        var small = Map.of("orders", new Field(10, Map.of("items", new Field(5, none))));
        var deep = Map.of("orders", new Field(100, Map.of("items", new Field(50,
            Map.of("restaurant", new Field(1, Map.of("orders", new Field(100, none))))))));
        System.out.println(cost(small, 1));                      // -> 60
        System.out.println(cost(deep, 1));                       // -> 510100
    }
}
```

```bars
log
Small query: 60 points
Deep query: 510100 points
```

With a limit of, for example, 5,000 points, the second one is refused before it touches the database. The cost can also be taken from the client's rate limit, so ten cheap queries cost less than one large one.

| Protection | Stops | For |
|---|---|---|
| Registered queries only (**trusted documents**) | Every unknown query | Your own apps. Send only an ID |
| Cost limit | Wide and deep queries | Public APIs |
| Limit on aliases and on queries in one request | `a1: login(...) a2: login(...)` one hundred times | Everybody |
| Time limit for the whole query | What you forgot | Everybody |

The third line matters for logins. A rate limiter that counts HTTP requests sees **one** request with 100 password tries inside.

## GraphQL: three more traps
- **Permissions belong to the object, not to the path.** `order(id: 42)` checks the owner. But `restaurant { orders { customer { phone } } }` reaches the same data by another way. So check in the layer that loads the object, not in one resolver.
- **Null spreads upwards.** If a field with `!` fails, its parent becomes null, up to the next field that may be null. One broken required field can empty the whole page. Use `!` only where the page has no sense without the value.
- **Caching.** All queries are `POST` to one URL, so a CDN sees nothing to keep. With registered queries you can use `GET` with the ID, and the CDN works again. Inside the server, a DataLoader lives for **one** request. If it lives longer, one user can get objects that were loaded for another.

## Which one, and where?
```graph
node Partner 0 0 user
node Own apps 0 1 user
node REST API 1 0
node GraphQL layer 1 1
node Orders 2 0
node Stock 2 1
Partner -> REST API: simple, cacheable
Own apps -> GraphQL layer: many screens
REST API -> Orders: gRPC
GraphQL layer -> Stock: gRPC
GraphQL layer -> Orders: gRPC
```

This mix is common and easy to defend: REST for strangers, GraphQL for many different screens of your own, gRPC between services.

> Likely next question: "A gRPC client gets `DEADLINE_EXCEEDED`. Was the order created?" Unknown. The deadline is about the client's patience. The server may have finished one millisecond later. So the request needs an ID that lets it be repeated safely, as with REST.

```real
Where: A travel site has a GraphQL layer over eight gRPC services. The mobile team loves it, because each screen asks for exactly its fields.
Problem: On a Monday the search page needs 12 seconds. A new screen asks for hotels, their rooms, and for each room the reviews of the hotel. Nobody noticed that the same reviews are loaded 400 times.
Fix: A DataLoader for reviews, and a cost limit that is checked when a query is registered in the build, not in production.
Problem: The price service is slow. Users leave after 3 seconds, but the services behind go on for 30 seconds with work that nobody needs, and new requests wait for them.
Fix: A deadline at the gateway that is passed on through every call, and a check in long loops whether the call was cancelled.
```

@@quiz
? A client times out on POST /payments and retries. What prevents a double charge?
- Using PUT for reads
+ An idempotency key stored with a unique constraint
- A longer timeout
- Returning 202
! The server recognises the key and returns the saved result instead of charging again.
? Which change is safe for existing clients?
- Renaming a response field
- Making an optional input required
+ Adding an optional response field
- Changing an ID from number to string
! Additive optional changes are backwards compatible, provided clients ignore unknown fields.
? User A can open /orders/43, which belongs to user B. What is this called?
- CSRF
- SQL injection
+ Broken object level authorisation
- Rate limit bypass
! The user is authenticated, but the server does not check ownership of the object.
? What is true about a normal signed JWT?
- The payload is encrypted
+ Anyone holding it can read the payload
- It can be revoked instantly by default
- It must be stored in a database
! It is only Base64URL encoded and signed. Do not put secrets in it.
? Which rate limiter allows short bursts but keeps a steady average?
- Fixed window
+ Token bucket
- Leaky bucket
- Round robin
! Saved tokens allow bursts up to the bucket size, and the refill rate sets the average.
? Which response fits a request accepted for background processing?
- 200
- 201
+ 202
- 204
! 202 Accepted says the work is not finished. Include a status URL.
? Why is cursor pagination better for a busy feed?
- It lets users jump to page 50
- It needs no sorting
+ New items do not cause duplicates or gaps, and deep pages stay fast
- It encrypts the results
! It continues from a known position instead of counting rows to skip.
? What should happen when If-Match does not match the current ETag?
- 200, overwrite
- 304
- 404
+ 412 Precondition Failed
! The resource changed since the client read it, so the update is refused.
? You need one-way live updates from server to browser. What is the simplest good fit?
- gRPC bidirectional streaming
+ Server-Sent Events
- Webhooks
- UDP sockets
! SSE works over plain HTTP and reconnects automatically. WebSocket is for two-way traffic.
? A webhook receiver is given the same event twice. What should it do?
- Return 500 the second time
- Process both
+ Detect the event ID and ignore the duplicate, returning 200
- Block the sender
! Webhooks are usually at-least-once, so receivers must be idempotent.
? What is wrong with returning 200 and {"error": "not found"}?
- JSON cannot hold errors
+ Monitoring, caches and clients treat it as success
- 200 cannot have a body
- Nothing, it is best practice
! Status codes are the shared signal for every tool in the path.
? What does "stateless" mean in REST?
- The server must not use a database for any of its data
- The client may not store any data
- Responses can never be cached
+ Each request carries everything needed to process it
! Business data is still stored. The server only does not keep the conversation between requests.
? The second DELETE /orders/42 returns 404, the first returned 204. Is DELETE still idempotent?
+ Yes, the server state is the same after both calls
- No, because the two calls return different status codes
- No, because only GET can be idempotent
- Yes, but only if the server always returns 204
! Idempotency is about the effect on the server, not about identical responses.
? An API uses resource URLs, HTTP methods and status codes, but no links. Which Richardson level is it?
- Level 0
- Level 1
+ Level 2
- Level 3
! Level 3 would add hypermedia links (HATEOAS).
? A client sends XML to an endpoint that only reads JSON. Which status fits best?
- 405 Method Not Allowed
+ 415 Unsupported Media Type
- 406 Not Acceptable
- 409 Conflict
! 415 is about the format of the request body. 406 is about the format the client wants back.
? A user has a valid token but is not an admin, and calls an admin endpoint. Which status is correct?
- 400
- 401
- 409
+ 403
! 401 means the server does not know who you are. 403 means it knows, and the answer is no.
? What does PKCE protect against?
- An attacker guessing weak user passwords on the login page
+ A stolen authorisation code being exchanged for tokens
- An access token that is too large
- A resource server that is offline
! The thief has the code but not the code_verifier, so the token endpoint refuses.
? Which OAuth grant fits a nightly job that calls another service with no user present?
- Authorisation code with PKCE
- Implicit
+ Client credentials
- Device authorisation
! The service acts as itself, so it authenticates with its own credentials.
? Why must a JWT verifier fix the allowed algorithm itself?
+ An attacker controls the header and could choose "none" or HS256
- The header is encrypted, so the verifier cannot read the algorithm
- Different browsers support different algorithms
- The payload would otherwise be too long to decode
! The header is part of untrusted input until the signature is checked.
? Ten services must verify tokens, but only the auth server may create them. What do you choose?
- HS256 with one secret shared by all
- HS256 with a different secret stored in each token
- Unsigned tokens inside a private network
+ RS256, with the public key given to the services
! With HS256 every verifier could also create tokens. A public key can only verify.
? Which Cache-Control value lets a browser store a response but makes it check before every use?
- no-store
+ no-cache
- max-age=3600
- public
! The name is confusing: no-cache allows storing. no-store forbids it.
? A GraphQL query lists 20 items and each needs its restaurant. No batching is used. How many restaurant queries run?
- 1
- 2
+ 20
- 400
! One per item. A DataLoader would combine them into one query with IN.
? Which change to a Protobuf message breaks existing clients?
- Adding a new optional field with an unused number
+ Giving an existing field a different number
- Renaming a field in the .proto file
- Marking a removed number as reserved
! The number identifies the field on the wire. Names are not sent in the binary format.
? Why does a server fetch limit + 1 rows for a page?
- To fill the cache for the next user
- To make up for rows deleted while the user was reading the page
- To allow sorting by two columns
+ To know whether another page exists without a COUNT query
! If the extra row comes back, there is a next page. It is not sent to the client.
? What is the best way to let a mobile app upload a 2 GB video?
+ Give it a pre-signed URL and let it upload to object storage
- Put the file as Base64 inside a JSON body
- Send it in the query string in small pieces
- Raise the API server's memory limit and send it in a single POST
! The bytes skip your API servers. Base64 would also add about 33% in size.
? Which statement about OpenAPI and Swagger is right?
- They are two competing description formats
- OpenAPI describes GraphQL APIs, while Swagger describes REST APIs
+ OpenAPI is the specification, Swagger is a set of tools for it
- Swagger is the newer name of OpenAPI
! The Swagger specification was renamed to OpenAPI. The tools, such as Swagger UI, kept the old name.
? You design the sender of webhooks. Why save the event in the same transaction as the order?
- It makes the POST to the customer's server faster
+ So an event exists exactly when the order was really saved
- Because the receiver needs a transaction ID to verify the signature
- It guarantees that the receiver gets the event only once
! This is the outbox pattern. Delivery can still happen twice, so receivers must handle duplicates.
? Why is a timestamp part of the signed text of a webhook?
- It lets the receiver put all events into the right order
- HMAC cannot be calculated without a time value
+ An attacker cannot resend an old request with a new time
- It makes each event ID unique
! The receiver rejects old timestamps, and changing the timestamp breaks the signature.
? A customer registers the webhook URL http://169.254.169.254/. What is the danger?
+ Your sender would call an address inside your own network
- The customer's server will be overloaded by retries
- The signature cannot be calculated for an IP address
- The event would arrive in the wrong order
! This is server side request forgery (SSRF). Check the resolved address and use a separate network for senders.
? PATCH /me saves the body {"role":"admin"} for a normal user. Which OWASP API risk is this?
- Broken object level authorisation
+ Broken object property level authorisation
- Broken function level authorisation
- Improper inventory management
! The object is the user's own. The problem is a field that this user may not set. It is also called mass assignment.
? Why can an API gateway usually not fix a missing ownership check?
- Gateways cannot read the token in the request
- Gateways work only with internal traffic
- Ownership checks are always done by the browser
+ It does not know which user owns order 43
! Ownership is in the service's data. The gateway is good for tokens, limits and TLS.
? All your tests with a mocked payment service pass, but production fails after the provider renamed a field. Which test would catch it best?
- More unit tests with the same mock
- A load test of your own service
+ A contract test that the provider's build also runs
- A higher code coverage target
! A mock repeats your old belief. A contract is checked against the real provider before its release.
? What is the difference between a stub and a mock?
+ A stub gives fixed answers, a mock also checks how it was called
- A stub is written by hand, a mock is always generated by a tool
- A stub is used for databases, a mock only for HTTP services
- A stub runs in production, a mock runs in tests
! Many people mix the words, so explain what you mean in the interview.
? In a multi-tenant API, where should the tenant ID come from?
- A field in the request body
- A header that the client sets, such as X-Tenant
- The query string, so that it appears in the logs
+ The verified token or API key
! Anything else the client can choose freely, so it could ask for another company's data.
? Why is a plain SHA-256 hash acceptable for long random API keys but not for passwords?
- API keys are less important than passwords
+ A key with 192 random bits cannot be guessed, a human password often can
- SHA-256 cannot process text that was typed by people
- API keys are always sent over HTTPS, passwords are not
! Slow hashes such as Argon2id protect weak secrets against guessing. A long random key is not weak.
? A report job has failed. The client calls `GET /operations/job_81`. Which status code fits?
+ 200, with state FAILED and the error in the body
- 500, because the job failed
- 404, because there is no report
- 202, because it was once accepted
! The question "how is this job?" was answered without a problem. With 500, clients and proxies would repeat the request and monitoring would report a broken API. The error belongs to the job, so it is a field of the operation.

? A user starts the same report again from another tab, with a new idempotency key. What prevents a second run?
- The idempotency key
- A longer timeout
+ A unique index on owner, kind and input for active jobs
- The load balancer
! An idempotency key recognises a repeated request, but here the key is new. The index says that only one active job with this input may exist. The second start can then return the running job.

? A sync client asks for changes after number 2. A slow transaction commits number 1 a moment later. What happens with a simple counter as the cursor?
- The client gets number 1 next time
- The database refuses the commit
- The client gets both numbers twice
+ The client never sees number 1
! Numbers are given out before the commit, so they can become visible in another order. The client is already past number 1. Read only changes of transactions that are finished, or look back over a safe time.

? Why does a change feed answer 410 to a very old token?
- To save bandwidth
+ Records of deletions are removed after a time, so the answer would be incomplete
- Because the token was guessed
- Because the client sent too many requests
! Tombstones cannot be kept for ever. After they are gone, the server cannot tell the client what was deleted. An honest 410 makes the client load everything again.

? A gRPC server has 200 ms left of its caller's deadline and calls another service. What should it do?
- Set a new deadline of 30 seconds
- Set no deadline, because the caller has one
+ Pass on at most the time that is left
- Wait for ever, because the network is internal
! After 200 ms nobody waits for the answer. Without a limit, the next service goes on with useless work and keeps threads and connections busy.

? A GraphQL API limits the depth of queries to five. Why can a query with four levels still overload it?
- Depth counts only mutations
- Four levels always need four seconds
- The limit works only with GET
+ Lists inside lists multiply the number of objects
! 100 orders with 50 items each, and 100 more orders for each item, are over half a million objects. A cost that multiplies the list sizes finds this before the query runs.
@@qa
? {2-3} Design an API for placing an order.
! `POST /orders` with items, address ID and an Idempotency-Key header. The server calculates prices; it never trusts the client's. Return 201 with the order, 422 for invalid input, and 409 when stock is short. Then `GET /orders/{id}`, a cursor-paginated `GET /orders`, and `POST /orders/{id}/cancel`. Mention authentication, ownership checks and async payment status.
? {0-1*} PUT or PATCH?
! PUT replaces the full resource and is idempotent. PATCH changes only the given fields and may not be idempotent, for example "add 1". In PATCH, define how to clear a field: a null value compared to a missing one.
? {1-2*} How do you version an API?
! First design changes to be additive. When a break is unavoidable, publish `/v2`, run both, translate v1 calls to the new core internally, tell clients with a date, measure v1 usage, then remove it.
? {1-2} JWT or server sessions?
! Sessions are simple to revoke but need a shared store. JWTs verify locally, which suits many services, but stay valid until they expire. A common mix is a short JWT access token with a revocable refresh token. For one ordinary web app, sessions are often the better choice.
? {2-3*} How would you implement a distributed rate limiter?
! A token bucket per API key in Redis. A Lua script reads the tokens and last refill time, adds the refill, takes one token and saves, all atomically. Return 429 with Retry-After when empty. Decide whether to fail open or closed when Redis is down, and add a small local limit as a backup.
? {2-3*} When would you pick gRPC over REST?
! For internal calls between services with high volume or streaming, where typed contracts and generated clients help. Choose REST for public APIs and browsers because of simplicity, tooling and HTTP caching.
? {0-1*} What is REST, and what makes an API RESTful?
! REST is an architectural style for APIs. Data is modelled as **resources** with URLs, and clients work with them through standard HTTP methods.

An API is RESTful when it follows the constraints: client and server are separate, requests are stateless, responses say whether they can be cached, all resources use a uniform interface, and layers such as proxies can sit in between. Code on demand is optional.

In daily work this means: `GET /orders/42` instead of `/getOrder?id=42`, correct status codes, and no hidden server session. Strictly, REST also asks for links in responses, which many APIs skip.
? {0-1*} What is a resource, and how is it different from an endpoint?
! A resource is the thing the API exposes, for example an order or a user. It has an identity, usually a URL such as `/orders/42`. An endpoint is a specific operation a client can call: a method plus a path.

So one resource can have several endpoints: `GET /orders/42`, `PATCH /orders/42` and `DELETE /orders/42`. The JSON you receive is a **representation** of the resource, not the resource itself. The same order could also be returned as XML or PDF.
? {0-1*} What does stateless mean, and why does it help?
! The server keeps no conversation state between requests. Each request brings what is needed, such as the token, the filters and the cursor. The application still stores data in a database.

It helps in three ways. Any server behind the load balancer can answer any request, so scaling out is simple. If one server dies, no session is lost. And requests are easier to test, because one request can be repeated alone.

The cost is slightly bigger requests and validating the token each time. A server-side session in Redis works in practice, but strictly it is not stateless.
? {0-1*} What are the main HTTP methods, and when do you use PUT rather than POST?
! GET reads, POST creates or starts an action, PUT replaces, PATCH changes part, DELETE removes.

The difference between PUT and POST is **who knows the URL**. With `POST /orders` the server picks the new ID. With `PUT /users/7/avatar` the client already knows the exact address, and the full body replaces what is there.

PUT is idempotent: sending it twice gives the same state. POST is not guaranteed to be, so two POST calls may create two orders. That matters when the network fails and the client retries.
? {0-1*} When do you use a path parameter and when a query parameter?
! A path parameter **identifies** a resource: `/orders/42`. Without it, you are talking about a different thing. A query parameter **changes how you view** a collection: filter, sort, page or search, as in `/orders?status=paid&limit=20`. Query parameters are normally optional.

A quick test: if removing the value should still give a sensible answer, it is a query parameter. If it should give 404, it belongs in the path. Do not put tokens or passwords in either one, because URLs are saved in logs and browser history.
? {0-1*} Which status codes do you use most, and what do the groups mean?
! The first digit gives the group: 2xx success, 3xx redirect or not modified, 4xx the client must change something, 5xx the server failed.

| Code | Use |
|---|---|
| 200, 201, 204 | OK, created, done with no body |
| 304 | Your cached copy is still good |
| 400, 422 | Cannot read it, or the values are invalid |
| 401, 403 | Not logged in, or not allowed |
| 404, 409 | Not found, or conflicts with current state |
| 429 | Too many requests |
| 500, 503 | Bug on the server, or temporarily unavailable |

The group matters for tools: retries and alerts depend on it.
? {0-1*} What is the difference between 401 and 403?
! 401 Unauthorized is about **authentication**: there is no token, or it is wrong or expired. The client can fix it by logging in or refreshing. The HTTP standard requires a `WWW-Authenticate` header in this response.

403 Forbidden is about **authorisation**: the server knows who you are, but you may not do this. Logging in again as the same user does not help.

Example: a normal user calls `DELETE /users/9`. With an expired token, 401. With a valid token but without the admin role, 403. For another user's private object, some APIs return 404 so they do not reveal that it exists.
? {0-1} What is the difference between 404 and 405?
! 404 means the server has nothing to show at that URL: a wrong path, or an ID that does not exist. 405 Method Not Allowed means the URL is known, but not with this method.

For example, if only `GET /reports/81` exists, then `POST /reports/81` returns 405. The response must include an `Allow` header, such as `Allow: GET, HEAD`, so the client knows what works.

If you see a 405 you did not expect, check three things: the method in the client, a redirect that turned a POST into a GET, and a missing route for that method.
? {0-1*} What is the difference between REST and SOAP?
! SOAP is a protocol with strict rules: XML envelopes, a WSDL contract, `Fault` elements for errors, and extra standards such as WS-Security that can sign and encrypt each message. REST is a style that uses normal HTTP: URLs, methods, status codes and usually JSON.

REST is lighter, easier for browsers and mobile apps, and GET responses can be cached. SOAP still appears in banks, insurance and government systems, where strict contracts were chosen years ago.

For a new public API I would choose REST. If I had to connect to a SOAP system, I would generate a client from its WSDL and hide it behind a small adapter.
? {0-1} When would you accept JSON and when XML?
! JSON is the normal choice for web APIs. It is shorter, maps directly to objects in most languages, and browsers parse it with `JSON.parse`. XML has features JSON lacks: attributes, namespaces, comments and mature schema validation with XSD. It is used in SOAP, documents and older business formats.

One warning about XML: parsers may load external entities, which causes the **XXE** vulnerability. Disable external entities in the parser. One warning about JSON: large integers lose precision in JavaScript above 2^53 - 1, so send big IDs as strings.
? {0-1*} What are good practices for naming URLs?
! Use plural nouns and let the method be the verb: `GET /orders`, not `/getAllOrders`. Use lower case with hyphens: `/order-items`. Keep the same style everywhere.

Nest only to show real ownership, and only one level: `/users/7/orders`. Once an item has its own ID, use `/orders/42` directly. Filters go in the query string.

Actions that are not simple updates can be a sub-path with POST: `POST /orders/42/cancel`. Leave out file extensions and internal names such as table names. Good names let a developer guess the next URL.
? {1-2*} What is the difference between safe and idempotent methods?
! A **safe** method only reads: GET, HEAD and OPTIONS. The client does not ask for any change. An **idempotent** method may change data, but sending it five times leaves the same state as sending it once: PUT and DELETE. All safe methods are also idempotent. POST and PATCH are not guaranteed to be.

Why it matters: browsers, proxies and client libraries may repeat idempotent requests after a network error. So a GET that changes data is dangerous.

Follow-up: can PATCH be idempotent? Yes, if it sets a value, like `{"status":"paid"}`. "Add 1 to quantity" is not.
? {1-2*} What is HATEOAS, and have you used it?
! HATEOAS means the response includes links to the next possible actions. A pending order returns links for `pay` and `cancel`. A delivered order does not have the `cancel` link. The client follows links instead of building URLs and copying business rules.

It is level 3 of the Richardson maturity model. The advantage is that the server can move URLs or change rules. The cost is larger responses and more complex clients.

An honest answer is fine: many teams stop at level 2, and use links only where they clearly help, such as `next` in pagination.
? {1-2*} What is content negotiation?
! The client and server agree on the format of a response through headers. The client sends `Accept: application/json` or `Accept: application/pdf`, and the server answers in one of the formats it supports, naming it in `Content-Type`. The same idea works for language (`Accept-Language`) and compression (`Accept-Encoding`).

If nothing matches, the server may return 406, or send its default format. If the client **sends** a body in a format the server cannot read, that is 415.

Remember `Vary: Accept` when responses are cached, or a CDN may give the PDF to a client that wanted JSON.
? {1-2} When do you return 400, 409 or 422?
! I use 400 when the request cannot be understood, for example broken JSON or a missing required parameter. I use 422 when the JSON is fine but the values break a rule, for example quantity -3 or an end date before the start date. I use 409 when the request is valid but does not fit the **current state**: the email is already registered, the seat is taken, or the order was already shipped.

Many APIs use 400 for both of the first two, and that is acceptable. Being consistent and returning a clear error `code` for each case is more important.
? {1-2*} How does caching with Cache-Control and ETag work?
! `Cache-Control: max-age=60` lets the client reuse a response for 60 seconds with no request at all. After that, it asks with `If-None-Match: "a1"`, sending the ETag it saved. If nothing changed, the server replies **304** with no body and the client uses its copy again. Otherwise it sends 200 with new data and a new ETag.

So `max-age` removes requests, and ETag makes the remaining ones cheap.

- Shared data such as menus: `public, max-age=60`.
- Personal data: `private, no-cache`.
- Secrets: `no-store`.

The hard part is stale data. Use short times, or put a version in the URL for files that never change.
? {1-2*} How would you add pagination to an endpoint that returns a million rows?
! First enforce a limit, with a default of 20 and a maximum of 100, so no client can ask for everything.

For a small admin table, offset is fine: `?page=3&size=20`. For a million rows I use a **cursor**. The next page is `WHERE (created_at, id) < (?, ?) ORDER BY created_at DESC, id DESC LIMIT 21`, with a matching index. It stays fast on deep pages, and new rows do not cause duplicates.

The response returns `data` and `next_cursor`, which is null on the last page. I avoid an exact total, because counting a million rows on every request is slow. If the screen needs a number, I show an estimate or a cached count.
? {1-2*} How do you design filtering and sorting?
! I use query parameters: `GET /orders?status=paid&created_from=2026-12-01&sort=-created_at`. A minus sign means descending. Different filters combine with AND.

On the server I keep an allow-list that maps public names to columns. Values go in as bound parameters. The sort column cannot be a bound parameter, so the allow-list is what prevents SQL injection. Unknown fields return 400 instead of being ignored.

I also add indexes for the common combinations and always add `id` as the last sort field, so the order is stable. For text search or many optional filters, a search engine such as Elasticsearch may fit better.
? {1-2*} A user double-clicks "Pay" and two identical POST requests arrive. What happens?
! Without protection, two payments. Disabling the button helps the user, but is not enough, because retries and slow networks create duplicates too.

The app creates an `Idempotency-Key` when the payment screen opens and sends it with both requests. The server inserts the key into a table with a **unique constraint**. Exactly one insert succeeds and charges the card. The second request finds the key:

- If the first is finished, return the saved response.
- If it is still running, return 409 and let the client retry shortly.

I also pass a key to the payment provider, so a retry between my server and the provider is safe too.
? {1-2*} How do you secure a REST API?
! I go layer by layer.

1. **Transport**: HTTPS only.
2. **Authentication**: verify the session or token on every request, including `exp` and `aud`.
3. **Authorisation**: check the role *and* that this object belongs to this user.
4. **Input**: validate type, length and range, use bound SQL parameters, and limit body size.
5. **Output**: return only chosen fields, never the whole database object.
6. **Abuse**: rate limits, stricter on login.
7. **Operations**: secrets in a secret manager, no tokens in logs, updated libraries, alerts for many 401 or 403 responses.

If I can name only one, it is the ownership check, because a valid user changing an ID in the URL is so easy to miss.
? {1-2*} What is CORS, and why does the API work in Postman but not in the browser?
! Browsers follow the same-origin policy: JavaScript from `https://app.example` cannot read a response from `https://api.example` unless that API allows it. CORS is the set of headers that allow it. Postman and curl are not browsers, so they do not check.

For requests that are not "simple", such as those with JSON bodies or an `Authorization` header, the browser first sends a **preflight** `OPTIONS` request. The API must answer with `Access-Control-Allow-Origin`, `-Methods` and `-Headers`.

The fix is on the server: allow the exact origins you trust. With cookies, `*` is not allowed. CORS does not protect the API from other callers, so it never replaces authentication.
? {1-2*} What should API documentation contain?
! A developer who has never met me should make a successful call in a few minutes. So I start with a quick start: base URL, how to get a key, and one curl command that works.

For each endpoint: purpose, parameters with limits, example request and response, every error code, and the required permission. Then the general rules: pagination, rate limits, idempotency, versioning and a changelog.

I keep an OpenAPI file in the repository, show it with Swagger UI or a similar tool, and check it in CI against the real responses. Documentation written by hand in a wiki soon stops matching the code.
? {1-2*} How do you handle errors in an API consistently?
! One error shape for the whole API: a stable `code`, a readable `message`, a list of field errors, and a `request_id`. RFC 9457 defines a standard version of this, called problem details.

In code I use one central handler, such as `@RestControllerAdvice` in Spring or error middleware in Express. It maps validation errors to 422, missing data to 404, conflicts to 409 and everything unknown to a plain 500. The full stack trace goes to the log with the same `request_id`, never to the client.

I return all validation errors together, so the user can correct the form once.
? {1-2} Your API suddenly returns many 500 errors. How do you investigate?
! First I look at the size and shape: which endpoint, since when, all users or some, all servers or one. I compare the start time with the last **deployment or config change**. If they match, I roll back first and study later.

Then I open the logs for one failing `request_id` and read the stack trace. Common causes: the database refuses connections, a downstream service times out, a null value nobody expected, or a migration that ran before the code.

I check the basics on the dashboards: connection pool, memory, disk and error rate of dependencies. After the fix I add a test and an alert for it. If a dependency was at fault, I also ask why its failure became our 500.
? {2-3*} An endpoint takes four seconds. How do you make it faster?
! I measure before changing anything. A trace, or timing logs, show where the four seconds go: database, other services, or our own code.

| Finding | Fix |
|---|---|
| Many small queries (N+1) | Join, or one query with IN |
| One slow query | Check the plan, add an index |
| Calls to services one after another | Run them in parallel |
| Huge response | Pagination, fewer fields, compression |
| Same data computed each time | Cache with a short lifetime |
| Work the user need not wait for | Move it to a queue |
| Waiting for a connection | Fix slow queries, then tune the pool |

I check p95 and p99, not only the average, and test with a production-like amount of data. Then I measure again to prove the change helped.
? {2-3*} How do you change an API without breaking existing clients?
! I prefer additive changes: new optional fields and new endpoints. To rename a field I use expand and contract: return both names, move clients, measure usage, then remove the old one.

When a real break is needed, I publish `/v2` next to `/v1`. The v1 layer translates to the new core, so there is one business logic. I tell clients the date early, send `Deprecation` and `Sunset` headers, and contact those who still call v1.

To prevent accidents, CI compares the OpenAPI file with the released one and fails on breaking changes. Mobile apps need extra care: people keep old versions for years.
? {2-3*} REST or GraphQL for a new product?
! GraphQL fits when many different screens need different parts of connected data, and front-end teams want to move without asking for new endpoints. One request can fetch an order, its items and the restaurant.

The cost moves to the server: HTTP caching is harder because calls are usually POST to one URL, resolvers can cause N+1 queries, and clients can write very expensive queries. I need batching, depth or cost limits, and authorisation per field.

For a simple product or a public API, I start with REST. A middle way is a backend for frontend: a REST endpoint shaped for one screen.
? {2-3*} How do you handle an operation that takes five minutes?
! I do not keep the HTTP request open, because proxies and mobile networks will cut it.

1. `POST /reports` validates the input, saves a job with status `QUEUED` and returns **202** with `Location: /reports/81`.
2. A worker takes the job from the table, or from a queue that an outbox fills, and updates its status and progress.
3. The client polls `GET /reports/81`, guided by `Retry-After`, or gets a webhook or push message.
4. When done, the response contains a short-lived download URL.

Details to mention: an idempotency key so a retry does not start two jobs, a timeout and retry limit for the worker, a `FAILED` state with a reason, and a way to cancel.
? {2-3*} How do you implement webhooks and prove they are genuine?
! The customer registers a URL and receives a secret. For each event we send a POST with an event ID, a timestamp and a signature: `HMAC-SHA256(secret, timestamp + "." + raw_body)`.

The receiver recalculates the signature over the **raw bytes**, before JSON parsing, compares in constant time, and rejects timestamps older than about five minutes to stop replays. It saves the event ID, returns 200 fast and works later.

On our side: retry with backoff for hours, then mark as failed, and offer a list to resend. Also protect ourselves: a customer could register `http://localhost` or an internal address, which is **SSRF**, so block private IP ranges.
? {2-3} Your client sometimes gets 429. What do you change in the client, and what in the API?
! In the client: respect `Retry-After`, back off with jitter, send fewer requests by caching and batching, and use a queue so ten workers do not call at once. Retrying immediately makes it worse.

In the API, I check whether the limit is fair. Is it per user or per IP? With a per-IP limit, a whole office behind one address shares it. Is it a fixed window, where traffic is refused in peaks at the edge? A token bucket allows short bursts. I return the remaining quota in headers, document the limits, and give different limits per plan. I also watch which clients are limited, to separate abuse from a limit that is too low.
? {2-3} A stolen access token is being used. What can you do right now, and what do you change later?
! Right now: revoke the user's refresh tokens so no new access tokens are issued. The stolen token itself works until `exp`, so if that is too long, add its `jti` to a deny list or increase the user's `token_version`. If the signing key may have leaked, rotate the key and stop accepting the old one, which makes every current access token invalid. Then check the logs to see what the token did.

Later: access tokens of 5 to 15 minutes, refresh token rotation with reuse detection, `HttpOnly` cookies instead of `localStorage`, no tokens in URLs or logs, narrow scopes, and login again before sensitive actions. Tokens bound to a client key (DPoP or mTLS) make a stolen token useless alone.
? {2-3} Two admins edit the same product, and one change disappears. How do you prevent it?
! This is a **lost update**. Both read version 5, both save, and the second save overwrites the first.

I use optimistic locking. `GET /products/9` returns `ETag: "5"`. The update must send `If-Match: "5"`. The server runs one atomic statement:

```
UPDATE products SET price = 200, version = 6
WHERE id = 9 AND version = 5;
```

If zero rows changed, someone was faster. I return 412, and the client loads the new version and shows the difference. If the header is missing, 428 Precondition Required tells the client to send it. PATCH with only the changed fields also reduces conflicts, but does not fully remove them.
? {2-3} Design a REST API for hotel booking. How do you stop double booking?
! Main endpoints:

| Request | Purpose |
|---|---|
| `GET /hotels?city=goa&from=2027-01-10&to=2027-01-12` | Search |
| `GET /hotels/{id}/availability?from=&to=` | Rooms and prices |
| `POST /bookings` with Idempotency-Key | Hold a room, `PENDING` for 10 minutes |
| `POST /bookings/{id}/payments` | Pay, then `CONFIRMED` |
| `POST /bookings/{id}/cancel` | Cancel by policy |

Search results may be slightly old. The booking must be exact. I keep one row per room type and night with a count, and in one transaction run `UPDATE ... SET available = available - 1 WHERE ... AND available > 0` for each night, in date order. If any night changes zero rows, roll back and return 409. A job releases expired holds. A payment confirms a booking only while it is still `PENDING`. If the hold is already gone, refund.

`to` is the checkout day, so that night is not booked. I would state this clearly in the documentation.
? {2-3} What happens if a client sends a field your API does not know?
! There are two options. **Ignore** it, which makes the API tolerant: a newer client can talk to an older server. Or **reject** it with 400 or 422, which catches typing errors such as `quantitty`.

For responses, clients should always ignore unknown fields, or adding a field becomes a breaking change. For requests, I prefer to reject on write endpoints where a silent mistake costs money, and document it.

What must never happen is writing unknown fields straight into the database object. If a user sends `"role":"admin"` in a profile update and the code copies every field, they become admin. This is **mass assignment**. Use a request class with only the allowed fields.
? {0-1} Why should an API not return the database row directly?
! Because the table then becomes the public contract. If I rename a column, every client breaks. If a teammate adds `password_hash` or `internal_note`, it is suddenly public.

I map the row to a response class that lists the allowed fields. The cost is some repeated code. The gain is that I can change the storage freely, and that leaking a field needs an active decision, not a forgotten one.

The same is true for input: a request class lists what the client may set, which prevents mass assignment.
? {0-1} Can a GET request have a body?
! HTTP does not forbid the bytes, but it gives them no defined meaning. Many clients, proxies and servers drop or reject the body, and caches do not use it to tell two requests apart. So I do not use it.

For filters, I use the query string. If the filter is too large, I use `POST /orders/search`, and accept that it is not cached by default. The newer QUERY method was made for this case, if all parts of the path support it.
? {0-1} Are sequential IDs such as /orders/1001 a problem?
! They are not a security hole on their own, but they make one worse. If an ownership check is missing, an attacker simply counts upwards. They also show business numbers: two orders a week apart reveal how many you sell.

So I often use random IDs in public and keep a number inside. But the order matters: first the ownership check on every request, then the ID format. A UUID that appears in a shared link or a log is no longer secret.
? {1-2} Should DELETE really remove the row?
! It depends on the data. With a **hard delete** the row is gone, which is simple and right for private data that must be erased. With a **soft delete** I set `deleted_at`, so support can restore it and old bills keep their references.

For the client both look the same: 204, then 404 on the next GET.

Soft delete has hidden costs. Every query needs `deleted_at IS NULL`, and forgetting it once shows deleted data. A unique email blocks a new sign-up unless the unique index covers only active rows. And a legal request to erase data still needs real removal.
? {1-2} Your phone app gets ten 401 responses at the same time. How should it refresh the token?
! Once. The first 401 starts a refresh, and the other nine wait for the same result. This is called **single flight**. Then each request is repeated once with the new token.

Without this, ten refresh calls run together. If refresh tokens rotate, the second call presents a used token. The server may see this as theft and log the user out.

I also set a limit: if the repeated request still gets 401, show the login screen. Otherwise the app loops for ever. Refreshing a little before expiry avoids most of these cases.
? {1-2} The client got 201, but the order is not in the list. What could be wrong?
! I check a few causes in order.

1. The list is read from a **replica** that is some seconds behind, or from a cache.
2. The code replied **before the commit**, and the commit then failed. The logs for that `request_id` will show it.
3. The list has a **filter** the new order does not match, such as `status=paid`.
4. The two calls used different users or environments.

To find out, I ask the primary database for the order by ID. If it exists, the read path is the problem. If not, the write path is. For the first cause, I return the full order in the 201 reply so the screen can show it at once.
? {1-2} Why put an API gateway in front of your services?
! It handles work that every service would otherwise repeat: TLS, token checks, rate limits, request IDs and routing by path. Clients see one address, so I can split a service without changing them.

I keep business rules out of it, or it becomes a place that every team must change. The service must still check ownership, because the gateway does not know who owns order 42.

It adds one network hop and must run on several instances, since all traffic depends on it. For a single application, a load balancer and some middleware are enough.
? {1-2} How do you test an API automatically?
! In layers. Many fast **unit tests** cover rules such as price and state changes. **Integration tests** call the real endpoint with a real database and check status, body and stored rows. A few **end-to-end tests** cover the most important path, such as order and pay.

The cases I would not skip: another user's token, the same request twice, two requests at once for the last item, limits such as 0 and the maximum, and a dependency that times out.

A **contract test** compares real responses with the OpenAPI file, so documentation and code cannot drift apart.
? {2-3} A webhook arrives before your own API call has returned. How do you handle it?
! This really happens. I call the provider to create a payment, and its webhook reaches me before I have saved the payment ID. My handler looks for the ID and finds nothing.

I prevent it by saving my own payment row **before** the call and sending its ID as a reference. The webhook contains that reference, so I can always match it.

If there is still no match, I store the event and retry it a little later. I do not answer 200 and forget it. State changes only move forward, so a late "pending" cannot overwrite "paid".
? {2-3} How do you deploy a new version without cutting off running requests?
! Each instance shuts down **gracefully**. The platform sends a stop signal. The instance reports "not ready" so the load balancer sends no new traffic. It finishes the open requests, up to a limit such as 30 seconds, closes its connections and exits.

New instances get traffic only after the readiness check passes. During the change, both versions run together, so the API and the database schema must fit both.

Open WebSocket or SSE connections do not end by themselves. The server closes them, and clients reconnect after a random delay so they do not all return at once.
? {2-3} What is the difference between role-based and attribute-based access control?
! With **roles** (RBAC), a user has a role and the role has permissions: "support can read orders". It is easy to explain and to audit. With **attributes** (ABAC), a rule looks at details: "support can read orders from their own country, during a shift".

I start with roles plus an ownership check, which covers most products. A sign that roles are not enough is names such as `support_india_readonly`, one for each combination.

In both cases I keep the decision in one function, such as `can(user, 'refund', order)`, log every refusal, and deny by default.
? {2-3} Design a system that sends webhooks to thousands of customers.
! I save the event in the same transaction as the business change. A job creates one delivery row for each endpoint that subscribed. Senders take due rows, sign the body with a timestamp, and POST with a timeout of about 10 seconds.

A failure is tried again with growing waits for up to two or three days. After that the endpoint is switched off and the customer gets an email. I limit running deliveries **per endpoint**, so one dead server cannot delay the others.

The URL is untrusted, so I refuse private addresses and do not follow redirects. Customers get a page with all attempts and a resend button, and an events endpoint to catch up. Delivery is at least once, so each event has a unique ID and the documentation says that duplicates happen.
? {1-2} How do you change a webhook secret without losing events?
! For some days, both secrets are valid. The sender adds two signatures to each request, one with the old and one with the new secret. The receiver accepts the request if **one** of them matches the secret it knows.

The customer creates the new secret, updates the receiver when it suits them, and checks that events are still accepted. Then the old secret is removed.

If the secret was stolen, I would not wait. I remove the old one at once and accept some failed deliveries. They are retried later, so nothing is lost if the customer updates soon.
? {1-2} Which security problems do you look for first in an API?
! I start with authorisation, because a valid user can abuse it easily. Three questions: may this user call this **action**, is this **object** theirs, and may they read or set these **fields**?

After that I check limits: login attempts, page size, body size. Then what is reachable at all: old versions, test hosts and admin routes that are only hidden in the menu. Then errors with stack traces, wide CORS rules and secrets in logs.

I turn the important ones into tests. User A requests an object of user B, a normal token calls an admin route, and extra fields such as `role` are sent. These tests run on every build.
? {0-1} What is the difference between a stub, a mock and a fake?
! All three replace a real part in a test. A **stub** gives a prepared answer, for example "payment accepted". A **mock** also checks the calls: "charge was called exactly once with 45000". A **fake** is a simple working version, such as a store that keeps its data in memory.

I use stubs for answers from other systems, above all for errors and slow replies that are hard to produce for real. I use mocks only when the call itself is the result, such as "an email was sent". Too many mocks make tests break whenever the code is rearranged, although the behaviour is still right.
? {1-2} What is contract testing, and why not only end-to-end tests?
! A contract test checks that two services agree about their messages. The client writes down the requests it sends and the fields it reads. The provider's build runs these requests against the real code. If the provider removes a field that the client uses, its build fails before the release.

End-to-end tests can find the same fault, but they need all services running, they are slow, and they fail for many reasons. When one is red, it is not clear who must fix it.

I keep a few end-to-end tests for the main journeys, and contracts for each pair of services.
? {2-3} How do you keep the data of different companies apart in a shared database?
! Every table has a `tenant_id`, and the value comes from the verified token or key, never from the request body. A shared data access layer adds the filter, so developers do not write it by hand each time.

As a second wall I use row-level security in the database. The app connects as a user that cannot bypass it. Then a forgotten filter returns no foreign rows.

The tenant also belongs in cache keys, file paths, search queries and queue messages. These are forgotten more often than SQL. My tests use two tenants with the same names and numbers, and try to read across. For a large customer with strict rules, I would offer an own database.
? {1-2} How do you create and store API keys?
! I generate at least 128 random bits with a cryptographic generator and add a prefix such as `sk_live_`. I show the key once. In the database I keep a SHA-256 hash, the tenant, the allowed actions, the last four characters and the time of last use.

On a request I hash the received key and look it up through an index. For passwords I would use a slow hash instead, but a long random key cannot be guessed.

Customers can have two keys at once to change them safely, and can remove one immediately. If a key appears in a public repository, the prefix helps scanners find it.
? {2-3} One customer's traffic slows the API for all others. What do you do?
! First I confirm it with numbers per tenant: requests, but also database time, because ten heavy exports can cost more than thousands of small reads.

Now: I lower the limit for this key, above all the number of requests **in progress**, and tell the customer. I do not block them completely if I can avoid it.

Later: limits per tenant for rate, running requests and page size, a separate queue and workers for exports, and perhaps a replica for reports. I also ask what they want to achieve. If they load everything each minute to find changes, a filter for changed items or a webhook solves the cause.
? {2-3} A client cancels a long-running operation. What happens exactly?
! The API saves the wish and answers 202. The worker reads the flag between two steps, cleans up and sets the state to `CANCELLED`. It can also be too late, and then the state is `DONE`. So the client must read the final state.

I would never kill the worker from outside, because it could be in the middle of a write.
? {2-3} A partner keeps a copy of your product list. Design the API for keeping it up to date.
! A change feed: `GET /products/changes?after=token`. It returns new, changed and deleted products and a new opaque token. Deletions are sent as small records and kept for some weeks. A token that is too old gets 410, and the partner loads the full list again.

The cursor must not skip transactions that commit late, so I read only finished history. A webhook can say "something is new", but the feed is the complete source.
? {2-3} Your sync by `updated_at` sometimes misses a row, but only a few times a month. Where do you look?
! At long transactions. The row gets its time when it is written, but others see it only after the commit. A client that syncs in between moves its cursor past that time.

I check for it by comparing the length of the longest transactions with the missing rows. Quick help: look back further than the longest transaction. Better: a cursor on transaction IDs below the oldest active one, or the database log.
? {1-2} What is the difference between a timeout and a deadline?
! A timeout is a length: 500 ms from now. A deadline is a point in time for the whole request. When service A calls B and B calls C, a new timeout at each step can add up to more than the user waits. With a deadline, each service gets only the time that is left.

gRPC sets none by default, so I set one on every call.
? {2-3} How do you protect a public GraphQL API from expensive queries?
! I calculate a cost before the query runs. Each list multiplies the cost below it, and queries over the limit are refused. I also limit aliases, the number of operations in one request, and the total time.

For my own apps I accept only registered queries, sent by ID. Hiding the schema is not a protection by itself.
? {2-3} A service passes the user's access token on to three other services. What is wrong with that?
! Each of them can now act as the user at every API that accepts the token. If one is hacked, the attacker has a token for all. RFC 9700 recommends tokens that are limited to one API.

I exchange the token for one with the right audience, or call with the service's own identity and pass the user ID in a signed form.
@@sources
- Top REST API Interview Questions, roadmap.sh | https://roadmap.sh/questions/rest-api
- REST API Interview Questions and Answers, DataCamp | https://www.datacamp.com/blog/rest-api-interview-questions
- REST API Interview Questions for Freshers and Experienced, Internshala | https://internshala.com/blog/rest-api-interview-questions-and-answers/
- REST API Interview Questions, Simplilearn | https://www.simplilearn.com/rest-api-interview-questions-answers-article
- REST API Interview Questions, Hackr.io | https://hackr.io/blog/rest-api-interview-questions
- OAuth 2.1 draft, IETF | https://datatracker.ietf.org/doc/draft-ietf-oauth-v2-1/
- HTTP QUERY method, IETF | https://datatracker.ietf.org/doc/draft-ietf-httpbis-safe-method-w-body/
- OpenAPI Specification, OpenAPI Initiative | https://spec.openapis.org/oas/latest.html
- Serving GraphQL over HTTP, graphql.org | https://graphql.org/learn/serving-over-http/
- Idempotency-Key header draft, IETF | https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/
- The Deprecation HTTP response header field, RFC 9745 | https://www.rfc-editor.org/rfc/rfc9745.html
- API Security Top 10 (2023), OWASP | https://api-security.owasp.org/editions/2023/en/0x11-t10
- Receive events in a webhook endpoint, Stripe documentation | https://docs.stripe.com/webhooks
- Best current practice for OAuth 2.0 security, RFC 9700 | https://www.rfc-editor.org/rfc/rfc9700.html
- The HTTP QUERY method, RFC 10008 | https://www.rfc-editor.org/info/rfc10008
- Long-running operations, Google AIP-151 | https://google.aip.dev/151
- Synchronize resources efficiently, Google Calendar API | https://developers.google.com/workspace/calendar/api/guides/sync
- Snapshot functions, PostgreSQL docs | https://www.postgresql.org/docs/current/functions-info.html
- Deadlines, gRPC docs | https://grpc.io/docs/guides/deadlines/
- Retry, gRPC docs | https://grpc.io/docs/guides/retry/
- Performance best practices, gRPC docs | https://grpc.io/docs/guides/performance/
- Security, graphql.org | https://graphql.org/learn/security/
