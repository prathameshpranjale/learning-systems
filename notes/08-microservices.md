# Microservices
> Service boundaries, communication, data consistency, resilience, observability and deployment.
@@lesson When to use microservices, and how to split
A **monolith** is one deployable unit. **Microservices** are small services, each owning its data and deployed independently.

| | Monolith | Microservices |
|---|---|---|
| Development | Simple at first | Needs platform and tooling |
| Calls | In-process, fast | Network, can fail |
| Transactions | One database transaction | Sagas, eventual consistency |
| Deploy | Everything together | Independently |
| Scaling | Whole app | Per service |
| Debugging | One stack trace | Distributed tracing |

The main benefit is **organisational**: teams release without waiting for each other. With one small team, a **modular monolith** is usually the better start.

> Follow-up: "Do microservices make an app faster?" Usually not for one request. A method call takes nanoseconds, and a network call inside a data centre often takes around a millisecond. They help you scale and release parts separately.

## Finding boundaries
Split by **business capability**, not by technical layer. Domain-driven design calls these *bounded contexts*: Orders, Payments, Inventory, Shipping. "Customer" can mean different things in each, and that is fine.

Signs of a bad split (a **distributed monolith**):
- Services must be deployed together.
- Two services share the same tables.
- One user action needs a long chain of synchronous calls.
- Most features change several services.

The most common form is a shared database. The services look separate, but one table change can break all of them:

```graph
node Orders 0 0
node Shipping 1 0
node Billing 2 0
node Shared DB 1 1 bad
Orders -> Shared DB
Shipping -> Shared DB
Billing -> Shared DB
```

With one database each, the others must ask through an API or listen to events:

```graph
node Orders 0 0
node Shipping 1 0
node Billing 2 0
node Orders DB 0 1 store
node Shipping DB 1 1 store
node Billing DB 2 1 store
Orders -> Shipping: event
Shipping -> Billing: event
Orders -> Orders DB
Shipping -> Shipping DB
Billing -> Billing DB
```

## Moving off a monolith
Use the **strangler fig** pattern: put a proxy in front, move one capability at a time, route its traffic to the new service, and delete the old code.

```graph
node Clients 0 0.5 user
node Proxy 1 0.5
node New Payments 2 0
node Monolith 2 1
Clients -> Proxy
Proxy -> New Payments: /payments
Proxy -> Monolith: everything else
```

If the new service has problems, the proxy sends `/payments` back to the monolith. That works only while the old data is kept in sync, so plan the data move together with the routing.

```real
Where: A food delivery company has 60 developers in eight teams. Menu, orders, payments and driver tracking are separate services, so the menu team can release on Friday evening without asking the payments team.
Problem: A team of five copies this design and creates 20 services. A small feature such as "add a tip" now needs four pull requests, four releases in the right order, and a test environment that is often broken.
Fix: They merge services that always change together, until one team owns two or three. The boundaries stay as modules in the code. A module becomes its own service later, only when it needs different scaling, a different team or a separate release.
Story: Segment ran one service per destination, more than 140 in total, and three engineers spent most of their time keeping the system alive. In 2018 they described how they merged everything into one service, which a single engineer can deploy in minutes. | https://www.twilio.com/en-us/blog/developers/best-practices/goodbye-microservices/
```

@@lesson Communication: synchronous and asynchronous
| | Synchronous (REST, gRPC) | Asynchronous (queue, events) |
|---|---|---|
| Coupling in time | Both must be up | Consumer can be down |
| Result | Immediate | Later |
| Failure | Spreads to the caller | Absorbed by the queue |
| Harder part | Cascading failure | Duplicates, order, debugging |

Rule: synchronous when the user needs the answer now, asynchronous for everything that can happen afterwards.

The same order, two ways. In the first row the user waits for the email. In the second, only for the payment:

```timeline
unit ms
All sync: 0-50 save; 50-350 charge card; 350-650! user waits for email
Async email: 0-50 save; 50-350 charge card; 350-360 +
Email worker: 360-660 email, nobody waits
```

The small `+` step after the payment is putting a message on the queue. In real designs it goes through an outbox, see the next lesson.

**Availability multiplies.** Five services at 99.9%, all needed for one request, give 0.999^5, about 99.5%. In 30 days that is about 3.6 hours of failure instead of 43 minutes. Calling them in parallel makes the request faster but does not change this number, because all five must still answer.

## Queue or log?
| | RabbitMQ, SQS | Kafka |
|---|---|---|
| Model | A message is removed once processed | Retained log; consumers track an offset |
| Replay | Not normally | Yes |
| Ordering | Limited | Within a **partition** |
| Fits | Task distribution | Event streams, several consumers |

In Kafka, one partition is read by at most one consumer **within a consumer group**, so partitions limit parallelism. Use a key such as `order_id` to keep related events in order.

A newer option, **share groups**, is production-ready since Kafka 4.2. There, several consumers can read one partition and acknowledge single records, like a queue. The price is that order is no longer kept. In an interview, explain consumer groups first and mention this after.

## Delivery guarantees
- **At most once**: may lose messages.
- **At least once**: may duplicate. This is the normal choice.
- **Exactly once**: available inside some systems, but not for outside effects such as sending email.

So make consumers **idempotent**: record processed message IDs in the same transaction as the change. Send messages that keep failing to a **dead letter queue**, and alert on it.

## API gateway
One entry point for routing, authentication, rate limiting and TLS. Keep business logic out of it. A **backend for frontend** is a gateway shaped for one client, such as mobile.

```real
Where: In a team chat app, sending a message is synchronous, because the sender must know that it was saved. Push notifications, link previews and search indexing go to a queue and happen a moment later.
Problem: At 9 am the workers fall behind. The queue holds two million jobs, and people get push notifications for messages they read an hour ago. The web app itself looks healthy, so no alert fires.
Fix: The team alerts on the **age of the oldest job**, not on server health. Urgent jobs get their own queue and workers. Jobs with an expiry time are dropped when they are too old to be useful.
Story: Slack's queue used Redis. When a slow database delayed the workers, Redis reached its memory limit, and it needed a little free memory even to take a job out, so the queue stayed stuck. Slack then put Kafka in front as durable storage. | https://slack.engineering/scaling-slacks-job-queue/
```

@@lesson Data consistency: saga, outbox and CQRS
Each service owns its database. Others use its API or events, never its tables. So one transaction can no longer cover an order, its payment and its stock.

**Two-phase commit** exists, but it blocks if the coordinator fails and many systems do not support it.

Here is why it blocks. Both databases have promised to commit, so they must keep their locks until they hear the decision:

```timeline
unit s
Coordinator: 0-1 prepare; 1-8! crashed; 8-9 commit
Orders DB: 0-1 ready; 1-8! locks held, waiting; 8-9 done
Stock DB: 0-1 ready; 1-8! locks held, waiting; 8-9 done
```

## Saga
A chain of local transactions. If a step fails, run **compensating** actions for the earlier ones.

```seq
Orders -> Inventory: reserve stock
Inventory --> Orders: reserved
Orders -> Payments: charge card
Payments --> Orders: declined
Orders -> Inventory: release stock (compensate)
note: Order marked as cancelled
```

| | Choreography | Orchestration |
|---|---|---|
| Control | Services react to events | One coordinator directs |
| Good for | 2 to 3 steps | Longer or complex flows |
| Risk | Nobody sees the whole flow | Coordinator holds too much logic |

**Choreography.** Each service listens and reacts. No service knows the whole path:

```graph
node Orders 0 0
node Inventory 1 0
node Payments 2 0
node Shipping 3 0
Orders -> Inventory: OrderPlaced
Inventory -> Payments: StockReserved
Payments -> Shipping: OrderPaid
```

**Orchestration.** One coordinator sends commands and stores the progress:

```graph
node Order saga 1 0
node Inventory 0 1
node Payments 1 1
node Shipping 2 1
Order saga -> Inventory: 1. reserve
Order saga -> Payments: 2. charge
Order saga -> Shipping: 3. ship
```

A saga has no isolation. Others may see half-finished states, so use explicit ones such as `PENDING`. Put steps that are hard to undo last.

## The dual write problem and the outbox
Saving an order and then publishing an event can fail in between. The database and the **broker** (the server that receives and hands out messages, such as Kafka) then disagree.

```graph
node Order service 0 0
node orders 1 0 store
node outbox 1 1 store
node Relay or CDC 2 1
node Kafka 2 2 queue
Order service -> orders: one transaction
Order service -> outbox: same transaction
Relay or CDC -> outbox: read
Relay or CDC -> Kafka: publish
```

**CDC** (change data capture) means reading the database's own change log, for example with Debezium.

The **transactional outbox** writes the event into an `outbox` table in the same transaction. A relay publishes it afterwards. The relay may publish twice, so consumers still need to be idempotent.

## CQRS and event sourcing
**CQRS** separates the write model from read models, for example a search index fed by events. It suits reads that look very different from writes, at the cost of slightly stale data.

```graph
node User 0 0.5 user
node Write API 1 0
node Read API 1 1
node Orders DB 2 0 store
node Search index 2 1 store
User -> Write API: place order
User -> Read API: search orders
Write API -> Orders DB
Orders DB -> Search index: events, a bit later
Read API -> Search index
```

**Event sourcing** stores every change as an event and derives the state. It gives a full audit trail but is hard to change later. Do not propose it without a reason. How 2PC and sagas behave at each possible crash is in "Transactions across machines: 2PC, sagas and newer ideas" in the topic Distributed Systems.

```real
Where: A travel site sells a flight and a hotel as one package. The two bookings live in different companies' systems, so no database transaction can cover both. A saga books one, then the other, and cancels the first if the second fails.
Problem: The service saves the booking and then publishes `BookingConfirmed`. One day it is restarted between the two steps. The customer has paid, but no ticket is ever sent, and nothing shows up in the error logs.
Fix: The event is written to an `outbox` table in the same transaction as the booking, and a relay publishes it later. A nightly job also compares bookings with sent tickets, so that a bug in the relay is found within a day.
Story: SeatGeek uses Postgres, Debezium and Kafka for this. Their applications do not fill an outbox table: they write the event straight into the Postgres write-ahead log, inside the same transaction, with `pg_logical_emit_message()`. | https://chairnerd.seatgeek.com/transactional-outbox-pattern
```

@@lesson Resilience patterns
Assume every remote call can be slow or fail. **Slow is worse than down**, because it holds threads and connections. The mathematics behind this and code for a retry budget are in "Overload and resilience: retries, breakers, shedding, cells" in the topic Distributed Systems.

## 1. Timeouts
On every call. The caller's total time budget should cover its downstream calls, including retries. Below, the gateway gives up after 2 seconds, but Orders waits up to 3 seconds for each try. Orders keeps working for a user who has already gone:

```timeline
unit s
Gateway: 0-2 waits; 2-3! 504 sent
Orders: 0-3 first try, waits; 3-6! retry, useless
```

Fix it by making inner timeouts shorter: for example two tries of 800 ms inside a 2 second budget. How to choose a value: start a little above the **p99** of the dependency (99 of 100 calls are faster than this), then check it against the budget.

## 2. Retries
Only for temporary errors and idempotent operations. Use **exponential backoff with jitter**:

```
wait = random(0, min(cap, base * 2^attempt))
```

With `base` = 100 ms, the maximum wait before each retry grows like this, until it reaches `cap`:

```bars
Retry 1: 100 ms
Retry 2: 200 ms
Retry 3: 400 ms
Retry 4: 800 ms
```

Without jitter all clients retry together. Retries also multiply. With 3 attempts in each layer, one request can become this many calls at the bottom:

```bars
1 layer: 3 calls
2 layers: 9 calls
3 layers: 27 calls
```

Retry at one layer only.

## 3. Circuit breaker
```graph
node Closed 0 0
node Open 2 0 bad
node Half-open 1 1
Closed -> Open: too many failures
Open -> Half-open: pause is over
Half-open -> Open: test fails
Half-open -> Closed: tests succeed
```
After too many failures it opens and fails immediately, giving the dependency time to recover. After a pause it lets a few test calls through.

```viz breaker
```


## 4. Bulkhead
Separate pools per dependency, so a slow recommendations service cannot use every thread needed by checkout.

One shared pool, then two separate pools. `R` is a thread waiting for recommendations:

```cells
Shared pool: *R, *R, *R, *R, *R, *R, *R, *R
Recommendations: *R, *R, *R
Checkout: free, free, free, free, free
```

In the shared pool nothing is left for checkout. With a bulkhead, only recommendations suffer.

## 5. Fallback and load shedding
Return cached or default data when that is acceptable: hide recommendations, never invent a payment result. Under overload, reject extra work early with 503 so accepted requests still succeed.

## 6. Backpressure
Use bounded queues. An unbounded queue turns overload into high latency and then an out-of-memory crash.

> Example answer: "Checkout has a budget of 2 seconds. It calls Payments with a timeout of 800 ms, one retry with jitter using an idempotency key, and a circuit breaker. If it is open, we keep the order as pending and process payment from a queue."

```real
Where: A cinema app shows films, seats and reviews on one page. Films and seats are essential. Reviews come from another service and may be missing, so they get a short timeout and an empty fallback.
Problem: The review service restarts and needs two minutes to warm up. All clients retry three times without a pause, so it receives several times its normal traffic exactly when it is weakest. It falls over again, and the restart never ends.
Fix: Retries get exponential backoff, jitter and a limit, for example at most 10% extra traffic from retries. The service also refuses work above its capacity with a fast 503. If it is still stuck, traffic is stopped and let back in slowly.
Story: In an Amazon DynamoDB event, a short network problem made storage servers ask an internal metadata service for data, time out and retry. The load was so high that engineers could not add capacity until they paused the requests. | https://aws.amazon.com/message/5467D2/
```

@@lesson Observability, deployment and security
## The three signals
- **Metrics**: numbers over time, for alerts and dashboards. Avoid labels with many values, such as user ID.
- **Logs**: structured JSON with a `trace_id`. Never log secrets.
- **Traces**: one request's path across services. OpenTelemetry is the common standard. Pass the `traceparent` header on, including through queues.

A trace drawn as a timeline shows the problem at once. Each bar is a **span**. Here Orders calls three services one after another, and Payments is the slow one:

```timeline
unit ms
Gateway: 0-500 GET /checkout
Orders: 10-490 handle checkout
Catalog: 20-70 50 ms
Inventory: 70-130 60 ms
Payments: 130-480! slow query
```

Two ideas follow from the picture: fix the slow query, and call Catalog and Inventory in parallel.

**The four golden signals**: latency, traffic, errors, saturation. Alert on what users feel, not on CPU alone. Use **percentiles**, because averages hide slow requests.

**SLI, SLO, SLA**: what you measure, your internal target, and the contract with customers. A 99.9% target allows about **43 minutes** of downtime in 30 days. That is the *error budget*.

```bars
log
99%: 432 min in 30 days
99.9%: 43 min in 30 days
99.99%: 4.3 min in 30 days
```

When the budget is used up, the team stops risky releases and works on stability.

## Deployment strategies
| Strategy | How | Trade-off |
|---|---|---|
| Rolling | Replace a few at a time | Two versions run together |
| Blue-green | Switch all traffic to a new environment | Fast rollback, double resources |
| Canary | 1%, then 10%, then 100% | Safest, needs good metrics |
| Feature flag | Deploy off, turn on later | Old flags need cleanup |

```cells
Rolling, step 1: old, old, old, *new
Rolling, step 2: old, old, *new, *new
Canary, 10%: old, old, old, old, old, old, old, old, old, *new
Blue-green, before: blue: live, green: idle
Blue-green, after: blue: ready for rollback, *green: live
```

In all of these, two versions exist at the same time, or you may need to go back to the old one. So database and API changes must be **backward compatible**. Only a *recreate* deployment, which stops everything first, avoids this, and it causes downtime.

## Kubernetes in brief
- **Pod**: one or more containers sharing a network. **Deployment**: keeps N pods running. **Service**: stable name and address. **Ingress**: HTTP routing from outside.
- **Requests** are used for scheduling and **limits** are the maximum. Above the CPU limit a container is throttled; above the memory limit it is killed. Why a Pod can be throttled while its average CPU looks low is in "The CPU limit, throttling, and limits on processes and disk" in the topic Docker and Containers.

## Testing
Many unit tests, some integration tests, few end-to-end tests. **Contract tests** (such as Pact) check that a provider still meets its consumers' expectations without starting everything.

## Security
Do not trust the internal network. Use **mTLS** between services (mutual TLS: both sides show a certificate, so each knows who the other is), pass the user's identity on, give each service minimum permissions, and keep secrets in a secret manager.

```real
Where: An online bank releases its transfer service on a Tuesday morning. First 1% of the users get the new version. A dashboard compares its error rate and p99 latency with the old version before the share grows.
Problem: Code goes through a canary, but a configuration or data file goes to everybody at once, because "it is only data". A bad file then stops every server in the same minute, and there is no healthy half left to switch to.
Fix: Treat configuration like code: validate it, send it to a small group first, watch the metrics, then continue in steps. Keep the last good version ready, and make the program use it when it cannot read the new file.
Story: On 19 July 2024 CrowdStrike released a faulty content update for its Windows sensor at 04:09 UTC, and took it back at 05:27 UTC. A bug in its validator had let the file pass. The company then promised staggered releases that begin with a canary. | https://www.crowdstrike.com/en-us/blog/falcon-content-update-preliminary-post-incident-report/
```

@@lesson Service discovery and the API gateway in depth
## Why a fixed address is not enough
The Orders service needs Payments. Writing `http://10.0.0.12:8080` in a file fails quickly: instances start, stop, move and scale, and each gets a new IP. **Service discovery** answers the question "where are the healthy copies of Payments right now?"

## The registry
```seq
Payments -> Registry: register payments, 10.0.0.12:8080
Payments -> Registry: heartbeat every 30 s
Orders -> Registry: where is payments?
Registry --> Orders: 10.0.0.12, 10.0.0.15
Orders -> Payments: POST /charges
```

**Netflix Eureka** works like this. By default each instance sends a heartbeat every 30 seconds. The limit without one is set to 90 seconds, but because of a known mistake in the code an entry really expires only after 180. Clients keep a **local copy** of the list, so they still work for some time when the registry is down.

That copy has a price: it can be old. A client may call an instance that stopped seconds ago. So discovery never replaces timeouts and retries.

**Self-preservation**: if many heartbeats disappear at the same moment, Eureka assumes the network is broken, not that all services died. It stops removing entries. An old address is better than an empty list.

## Client side or server side?
| | Client-side | Server-side |
|---|---|---|
| Who picks the instance | The caller, with a library | A load balancer or proxy |
| Examples | Eureka + Spring Cloud LoadBalancer | Kubernetes Service, AWS load balancer |
| Good | One hop less, smart choices | Works for every language |
| Cost | A library in each service | One more piece to run |

In Kubernetes you usually do not need Eureka. A **Service** gives a stable DNS name such as `payments`, and the platform sends the traffic to ready Pods.

**A trap:** a normal Kubernetes Service chooses a Pod for each new **connection**, not for each request. gRPC and HTTP/2 keep one connection open and send everything over it. So you can scale from 1 to 3 Pods and still see one busy Pod:

```graph
node Orders 0 1
node Payments 1 1 0
node Payments 2 1 1 bad
node Payments 3 1 2
Orders --> Payments 1: idle
Orders -> Payments 2: all calls
Orders --> Payments 3: idle
```

Solutions: balance in the client with a **headless Service** (DNS returns the Pod addresses), use a mesh or proxy that balances per request, or close connections after some time.

## What a gateway does with one request
Follow `GET /api/orders/42` from a mobile app:

```graph
node Mobile app 0 1 user
node Web 0 2 user
node API gateway 1 1.5
node Redis 1 0 store
node Orders 2 0.5
node Payments 2 1.5
node Catalog 2 2.5
Mobile app -> API gateway
Web -> API gateway
API gateway -> Redis: rate limit
API gateway -> Orders: /api/orders
API gateway -> Payments: /api/payments
API gateway -> Catalog: /api/catalog
```

1. **TLS** ends at the gateway or at the load balancer before it.
2. The **token** is verified once: signature, expiry, audience. Bad tokens stop here with 401.
3. The **rate limit** for this user is checked. Over the limit: 429.
4. The **route** `/api/orders/**` points to the Orders service.
5. The path is rewritten to `/orders/42`, and a trace ID is added.
6. The request goes to a healthy instance with a **timeout**.

As a Spring Cloud Gateway route it looks like this. The property names above `routes` differ between versions, so check the documentation of yours:

```
routes:
  - id: orders
    uri: lb://orders-service      # lb = find it through discovery
    predicates:
      - Path=/api/orders/**       # when does this route apply?
    filters:
      - StripPrefix=1             # /api/orders/42 becomes /orders/42
```

A **predicate** decides if a route matches. A **filter** changes the request or response.

## Aggregation
The home screen needs the profile, orders and offers. Over a mobile network three calls are slow. A gateway or a **backend for frontend** can call the three services in parallel and return one answer. If offers fail, return the rest without offers.

## What does not belong in a gateway
- Business rules such as discounts. Every change would need a gateway release.
- Ownership checks. "Does order 42 belong to this user?" is known only by the Orders service.
- **Blind trust behind it.** If services accept an `X-User-Id` header from anyone, any caller inside the network can pretend to be any user. Pass on a signed token, or allow only the gateway to connect.

## Gateway, load balancer or service mesh?
| | Traffic | Main job |
|---|---|---|
| Load balancer | Any | Spread requests over instances |
| API gateway | Outside to inside | Auth, limits, routing, one entry |
| Service mesh | Service to service | mTLS, retries, metrics without code changes |

A mesh often uses the **sidecar** pattern: a small proxy container (such as Envoy) runs in each Pod, and all traffic goes through it. The application code does not change. The cost is more memory, a little delay per hop, and one more system to understand. Istio also has an *ambient* mode that uses a proxy per node instead of one per Pod.

```graph
node Orders app 0 0
node Orders proxy 0 1
node Payments proxy 1 1
node Payments app 1 0
node Control plane 0.5 2
Orders app -> Orders proxy: plain HTTP
Orders proxy -> Payments proxy: mTLS + retries
Payments proxy -> Payments app: plain HTTP
Control plane --> Orders proxy
Control plane --> Payments proxy
```

Each app talks only to the proxy in its own Pod. The two proxies talk to each other over the network. The control plane sends them rules and certificates (dashed).

> Follow-up: "Is the gateway a single point of failure?" It is if you run one. Run several stateless instances behind a load balancer, keep rate limit counters in Redis, and keep the gateway simple.

```real
Where: The app of a supermarket knows only `api.shop.example`. Behind it, the gateway checks the login once and sends each request to one of thirty services. Their addresses come from discovery and change with every release.
Problem: During a release, some calls fail with "connection refused" for about half a minute. The callers still have the old address in their local copy of the list, although that instance has already stopped.
Fix: A stopping instance first removes itself from discovery, waits longer than the clients' refresh time, and only then exits. Callers retry once on **another** instance when the connection is refused, because the request was never processed.
Story: Roblox was offline for 73 hours in October 2021. Its services find each other through Consul, and Consul became too slow under a new feature and an old storage problem. Monitoring depended on the same system, which made the search harder. | https://about.roblox.com/newsroom/2022/01/roblox-return-to-service-10-28-10-31-2021
```

@@lesson Worked example: splitting an online shop
The task: *an online shop is one large application. Split it.* Do it in this order, and say each step aloud.

## Step 1. Write down what the business does
Listen for verbs: *browse* products, *place* an order, *reserve* stock, *charge* a card, *ship* a parcel, *send* an email. Each group of verbs that changes together is a candidate.

| Service | Owns this data | Answers |
|---|---|---|
| Catalog | Names, pictures, descriptions, prices | What do we sell? |
| Inventory | Stock and reservations | Can we deliver it? |
| Orders | Orders, order lines, status | What was bought? |
| Payments | Charges, refunds | Was it paid? |
| Shipping | Parcels, tracking | Where is it? |
| Notifications | Templates, send history | Did we tell the customer? |

Not services: "Database service", "Validation service", "Utils service". Those are technical layers, and every feature would touch them.

## Step 2. One word, several meanings
"Product" is different in each place. In Catalog it has pictures. In Inventory it is a stock number (**SKU**) with a count. In Shipping it is a box with a weight. Do **not** build one shared `Product` class for all. They share only the ID. Each area where a word has one clear meaning is a **bounded context**.

## Step 3. Give each its own database
Before the split, one query was enough:

```
SELECT o.id, p.name FROM orders o JOIN products p ON p.id = o.product_id;
```

After the split this join is impossible. The solution is to **copy what belongs to the order**: name and price at the time of purchase go into the order line. That is also more correct, because a price change must not change old bills.

A separate database does not have to mean a separate server. A separate schema with its own login also stops other services from reading the tables.

## Step 4. Choose how they talk
| Interaction | Style | Why |
|---|---|---|
| Orders asks Inventory to reserve | Synchronous | The user must know now if it is available |
| Orders asks Payments to charge | Synchronous start, event for the result | Providers can be slow |
| Shipping learns of a paid order | Event | The user does not wait for it |
| Notifications sends an email | Event | A failure must not stop the sale |

## Step 5. Follow one order
```seq
Client -> Orders: POST /orders
Orders -> Inventory: reserve 2 x sku-9 for 15 min
Inventory --> Orders: reservation r1
Orders --> Client: 201, PENDING_PAYMENT
note: Payments confirms. Orders saves PAID + outbox row
Orders -> Kafka: OrderPaid
```

The event that other services read:

```json
{
  "event_id": "evt_71c",
  "type": "OrderPaid",
  "version": 1,
  "occurred_at": "2026-12-25T10:15:00Z",
  "order_id": "ord_42",
  "lines": [{ "sku": "sku-9", "quantity": 2 }]
}
```

`event_id` lets consumers skip duplicates. `version` lets the format change later. The name is in the past tense, because it is a fact, not a command.

The whole picture. Solid arrows are calls where someone waits. Dashed arrows are events:

```graph
node Client 0 1 user
node Orders 1 1
node Inventory 1 0
node Payments 1 2
node Kafka 2 1 queue
node Shipping 3 0.5
node Email 3 1.5
Client -> Orders: POST
Orders -> Inventory: reserve
Orders -> Payments: charge
Orders --> Kafka: OrderPaid
Kafka --> Shipping
Kafka --> Email
Kafka --> Inventory
```

## Step 6. Ask what happens if
| Failure | What the design does |
|---|---|
| Inventory is down | Refuse the order politely, or accept it as "to be confirmed" |
| Payment never confirms | Orders cancels after 10 minutes, the reservation ends after 15 |
| Payment confirms after the cancel | Refund automatically |
| Order is paid, but the reservation still ends after 15 minutes | Inventory must read `OrderPaid` too and turn `r1` into a sale. It keeps `r1` longer than Orders waits for the payment. If `r1` is gone all the same, refund |
| Email service is down for an hour | Events wait in Kafka, emails go out late |
| Shipping reads `OrderPaid` twice | Finds `evt_71c` in its table, ignores it |

## Do not split everything at once
Start with **one** service that has few connections and a clear reason. Notifications is a common first choice: it is fed by events and a mistake there does not lose money. Learn deployment, monitoring and on-call with it. Orders, at the centre, comes last.

**Conway's law** says that systems end up looking like the communication structure of the organisation. If one team of four owns all six services, six services give mostly extra work. Then six modules in one application may be the better design.

> Follow-up: "Is your service too small?" Signs: it always calls the same neighbour, it is always released with it, or it has no data of its own. Merge them. Joining two services is a normal, good decision.

```real
Where: A furniture shop sells online and in twelve stores. Catalog changes daily, Orders must be exact, and Shipping talks to three delivery firms. These three areas have different speeds and risks, so they are the natural first borders.
Problem: After the split, the order list page needs product names. The developer calls Catalog once per line. A page with 50 orders now makes 150 network calls and needs four seconds.
Fix: Copy the name and price into the order line at the time of purchase. For live data such as the picture, use one batch call, `GET /products?ids=1,2,3`. Watch for a loop with a network call inside it in every code review.
Story: By 2020 Uber had around 2,200 critical microservices, and it was hard to see which depended on which. It grouped them into 70 **domains**, each with one entry point for other teams. Uber reports 25 to 50% less onboarding time for new features on its platforms. | https://www.uber.com/blog/microservice-architecture/
```

@@lesson Docker and configuration
The files in this lesson are examples to read. They were not run here.

## Image, container, layer
- An **image** is a read-only package: your app, its runtime and its libraries.
- A **container** is a running process started from an image, with its own file system view and network. Ten containers can come from one image.
- A **layer** is the file change made by one build step. Layers are cached and shared.

| | Virtual machine | Container |
|---|---|---|
| Contains | A full operating system | App and libraries only |
| Kernel | Its own | Shared with the host |
| Start time | Usually longer | Usually very short |
| Isolation | Stronger | Weaker, since the kernel is shared |

On Linux, containers are built from **namespaces** (what a process can see) and **cgroups** (how much CPU and memory it may use). Both are opened by hand, command by command, in the topic Docker and Containers.

```layers
Container A | app + libraries
Container B | app + libraries
Container runtime | containerd, used by Docker
One host kernel | shared by all containers
Hardware or a cloud VM | the machine below
```

So a Linux container needs a Linux kernel. On Windows and macOS, Docker Desktop starts a small Linux virtual machine for it.

## A Dockerfile, line by line
```
FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /src
COPY pom.xml .
RUN mvn -q dependency:go-offline
COPY src ./src
RUN mvn -q package -DskipTests

FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=build /src/target/orders.jar app.jar
USER 1001
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "app.jar"]
```

- **Order matters.** `pom.xml` is copied before the source code. When only code changes, the slow dependency layer comes from the cache. If you copy everything first, each small change downloads all libraries again.
- **Two stages.** Maven and the source stay in the first stage. Only the second becomes the final image: smaller, and with less for an attacker to use.
- **`USER 1001`** means the app does not run as root.
- **`EXPOSE`** is only documentation. `docker run -p 8080:8080` really opens the port.
- **The list form** of `ENTRYPOINT` starts Java directly as process 1, so it receives the stop signal. With the plain text form, a shell may be process 1 and the app may not shut down cleanly.

What the final image looks like, and what a running container adds on top:

```layers
Writable layer | only while the container exists, lost with it
COPY app.jar | your code, changes in every build
WORKDIR /app | changes almost never
eclipse-temurin:21-jre | base image, shared by all your Java services
```

Ten containers from this image share the lower layers. Each has only its own small writable layer.

`ENTRYPOINT` is the program. `CMD` gives default arguments that are easy to replace. `COPY` copies files. `ADD` can also unpack archives and fetch URLs, so prefer `COPY`.

## Everyday commands
```
docker build -t orders:1.4 .
docker run -d --name orders -p 8080:8080 -e DB_HOST=db orders:1.4
docker ps                    # running containers, -a shows stopped ones
docker logs -f orders
docker exec -it orders sh    # a shell inside
docker stop orders
```

## Compose: several containers on your laptop
```
services:
  orders:
    build: .
    ports: ["8080:8080"]
    environment:
      DB_HOST: db
    depends_on:
      db: { condition: service_healthy }
  db:
    image: postgres:17
    environment: { POSTGRES_PASSWORD: dev-only }
    volumes: ["pgdata:/var/lib/postgresql/data"]
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U postgres"]
      interval: 5s
volumes:
  pgdata:
```

The service name `db` works as a host name. **A classic mistake**: using `localhost` for the database. Inside a container, `localhost` is the container itself. The **volume** keeps data when the container is removed.

```graph
node Browser 0 0 user
node orders 1 0
node db 2 0
node pgdata 2 1 store
Browser -> orders: localhost:8080
orders -> db: db:5432
db -> pgdata: volume
```

Your browser is outside the Docker network, so it needs the published port. `orders` is inside, so it uses the name `db`.

## Configuration
The same image must run in test and production. So settings come from **outside**: environment variables, mounted files, or a config server.

With **Spring Cloud Config**, a server reads settings from a Git repository. The client needs one line:

```
spring.config.import=optional:configserver:http://config:8888
```

`optional:` means "start even if the server cannot be reached". Without it the app stops at startup. Older tutorials use a `bootstrap.yml` file, which is no longer needed for this.

Passwords do not belong in Git or in an image. A layer keeps a file even if a later step deletes it. Use a secret manager.

## The 12-factor app, the parts interviewers ask about
| Factor | In plain words |
|---|---|
| Config | Settings in the environment, not in code |
| Backing services | Database and queue can be swapped by changing config |
| Build, release, run | Build once, use the same image everywhere |
| Processes | No state in memory that another request needs |
| Disposability | Start fast, stop cleanly |
| Dev/prod parity | Keep environments alike |
| Logs | Write to standard output, let the platform collect them |

> Follow-up: "Users lose their cart when we scale to three copies. Why?" The cart is in the memory of one copy. That breaks the *processes* factor. Move it to Redis or a database.

```real
Where: A new developer joins a payroll company, runs `docker compose up`, and has the service, PostgreSQL and a fake mail server running before lunch. The same image later runs in test and in production with other settings.
Problem: The image works in test, but in production it starts and stops at once. The log says `DB_HOST is undefined`. Somebody added a new setting to the code and only told the test environment about it.
Fix: The app checks all settings at startup and stops with one clear message that names what is missing. A template of required settings lives next to the code, and the pipeline compares it with each environment before the release.
Story: On 18 November 2025 a generated file at Cloudflare doubled in size after a database permission change. The proxy allowed at most 200 features, the file had more, and the proxy crashed. One of the planned fixes: check internal configuration files as strictly as user input. | https://blog.cloudflare.com/18-november-2025-outage/
```

@@lesson Kubernetes with real YAML
Docker runs containers on one machine. **Kubernetes** runs them on many: it chooses the machine, restarts what fails, updates without downtime and scales.

You do not give commands such as "start a container". You describe the **desired state**, and controllers keep comparing it with reality and fixing the difference. This is the *reconciliation loop*. (The YAML in this lesson is an example and was not run on a cluster here.)

## A Deployment
```
apiVersion: apps/v1
kind: Deployment
metadata: { name: orders }
spec:
  replicas: 3
  selector: { matchLabels: { app: orders } }
  strategy:
    rollingUpdate: { maxSurge: 1, maxUnavailable: 0 }
  template:
    metadata: { labels: { app: orders } }
    spec:
      containers:
        - name: orders
          image: registry.example.com/orders:1.4
          ports: [{ containerPort: 8080 }]
          envFrom:
            - configMapRef: { name: orders-config }
            - secretRef: { name: orders-secret }
          resources:
            requests: { cpu: 250m, memory: 512Mi }
            limits: { memory: 512Mi }
          startupProbe:
            httpGet: { path: /actuator/health/liveness, port: 8080 }
            periodSeconds: 5
            failureThreshold: 30
          livenessProbe:
            httpGet: { path: /actuator/health/liveness, port: 8080 }
          readinessProbe:
            httpGet: { path: /actuator/health/readiness, port: 8080 }
```

`250m` means a quarter of a CPU core. The **labels** are the glue: the Deployment and the Service both find Pods by `app: orders`.

## A Service
```
apiVersion: v1
kind: Service
metadata: { name: orders }
spec:
  selector: { app: orders }
  ports: [{ port: 80, targetPort: 8080 }]
```

Other Pods in the namespace now call `http://orders`. Types: **ClusterIP** (inside only, the default), **NodePort** (a port on every node), **LoadBalancer** (a cloud load balancer). For HTTP routing from outside, use an **Ingress** or the newer **Gateway API**. Kubernetes recommends the Gateway API, and Ingress stays supported but gets no new features.

One detail for interviews: the old community controller called **Ingress NGINX** was announced as retired, with maintenance ending in March 2026. The Ingress *API* is not removed, and other controllers for it exist.

How the objects fit together:

```graph
node Internet 0 0 user
node Ingress 1 0
node Service 2 0
node Pod 1 3 0
node Pod 2 3 1
node Pod 3 3 2
node ReplicaSet 2 2
node Deployment 1 2
Internet -> Ingress
Ingress -> Service: by path
Service -> Pod 1
Service -> Pod 2
Deployment -> ReplicaSet: creates
ReplicaSet -> Pod 2
ReplicaSet -> Pod 3
```

The Service finds all three Pods by label, and the ReplicaSet keeps all three alive. Some arrows are left out to keep the drawing readable.

## The three probes
| Probe | Question | If it keeps failing |
|---|---|---|
| Startup | Has it finished starting? | Container is restarted |
| Liveness | Is it stuck for good? | Container is restarted |
| Readiness | Can it take traffic now? | Removed from the Service, **not** restarted |

Above, startup may take 5 × 30 = 150 seconds. The other two probes wait until it succeeds.

**The famous mistake**: checking the database in the liveness probe. The database is slow for a minute, all Pods fail the check, Kubernetes restarts all of them, and a small problem becomes a full outage. Liveness should check only the process itself.

## A rolling update, traced
With 3 replicas, `maxSurge: 1` and `maxUnavailable: 0`:

1. One new Pod starts: 3 old + 1 new.
2. When the new Pod is **ready**, one old Pod is stopped.
3. This repeats until 3 new Pods run. The rollout never goes below 3 ready Pods.

```timeline
unit s
Old Pod 1: 0-20 serving
Old Pod 2: 0-40 serving
Old Pod 3: 0-60 serving
New Pod 1: 0-20! starting; 20-80 ready
New Pod 2: 20-40! starting; 40-80 ready
New Pod 3: 40-60! starting; 60-80 ready
```

If the new version never becomes ready, the rollout gets stuck and the old Pods keep serving. After 10 minutes (the default) it is marked as failed, but Kubernetes does **not** go back by itself. You do that with `kubectl rollout undo deployment/orders`.

A stopping Pod gets the **SIGTERM** signal and, by default, 30 seconds to finish before it is killed. The app should finish current requests in that time.

**Why users can still see errors.** Two things start at the same moment: the Pod is told to stop, and it is removed from the Service. The second needs a little time to reach every node, so new requests still arrive. A short `preStop` wait keeps the app running until then:

```timeline
unit s
New requests: 0-4! still arriving
preStop wait: 0-8 app works as normal
After SIGTERM: 8-20 finish open requests
Grace period: 0-30 30 s in total, then SIGKILL
```

The wait is part of the 30 seconds, not extra.

## Autoscaling, with the arithmetic
The **Horizontal Pod Autoscaler** uses this formula:

```
desired = ceil(current replicas × current value / target value)
```

Example: 4 Pods at 90% average CPU, target 60%. `4 × 90 / 60 = 6` Pods. The percentage is relative to the CPU **request**, so without a request it cannot work. By default it checks every 15 seconds, ignores differences within 10%, and waits 5 minutes before scaling down.

Scaling to 6 Pods does not help if the database is the bottleneck. More Pods open more connections and can make it worse.

## Finding a problem
```
kubectl get pods
kubectl describe pod orders-7c9f     # events at the bottom
kubectl logs orders-7c9f --previous  # logs of the crashed container
```

| Status | Usual reason |
|---|---|
| `Pending` | No node has enough free CPU or memory |
| `ImagePullBackOff` | Wrong image name or no registry access |
| `CrashLoopBackOff` | The app starts and exits again and again |
| `OOMKilled` | More memory used than the limit |

> Follow-up: "Is a Secret encrypted?" Its values are only Base64 encoded. The cluster must be configured for encryption at rest, and access limited with RBAC. Many teams use an outside secret manager.

```real
Where: A video course platform gets most of its visitors after 7 pm. The autoscaler grows the web Pods from 4 to 20 in the evening and removes them at night. Releases happen in the afternoon without a break.
Problem: New Pods show `Pending`, and the site slows down although the autoscaler asked for more. The nodes have free CPU, but the Pods **request** far more than they use, so no node has room for them on paper.
Fix: Measure the real use for a week and set the requests close to it. Add a node autoscaler with a little spare capacity, because a new machine needs minutes to start. Set a sensible upper limit so that a bug cannot scale without end.
Story: In January 2019 the product pages of Zalando returned errors for over an hour. Retries caused a wave of DNS lookups, and the cluster's DNS Pods, limited to 100 MiB of memory, were killed again and again. Raising the limit to 2,000 MiB brought them back. | https://github.com/zalando-incubator/kubernetes-on-aws/blob/dev/docs/postmortems/jan-2019-dns-outage.md
```

@@lesson Kafka from the inside
## The parts
- A **topic** is a named stream, such as `orders`. It is split into **partitions**.
- A partition is a file-like log. New records go to the end. Each has a number, the **offset**.
- A **broker** is a server. Each partition has a **leader** broker and copies on others (**replicas**).
- A **consumer group** shares the partitions. Each group has its own offsets.

One topic with three partitions. The number is the offset, and the marked cell is the next record this group will read:

```cells
Partition 0: 0, 1, 2, 3, *4, 5
Partition 1: 0, 1, *2
Partition 2: 0, 1, 2, 3, 4, *5, 6, 7
```

Offsets count inside one partition only. Offset 2 in partition 0 and offset 2 in partition 1 are different records, and nothing says which was first.

Older Kafka versions needed ZooKeeper for cluster metadata. Kafka 4 uses its own **KRaft** mode, so new clusters have no ZooKeeper. Older online answers may still mention it.

## Writing: which partition?
```
partition = hash(key) % number_of_partitions
```

All events with key `ord_42` go to the same partition, so their order is kept. Without a key, the producer fills a batch for one partition and then moves to another.

**Trap:** adding partitions changes the result of `%`. New events for `ord_42` may go to another partition while old ones are still unread, so order can break for a time. Plan the number of partitions early.

## When is a write safe?
| `acks` | Producer waits for | Can data be lost? |
|---|---|---|
| `0` | Nothing | Yes, easily |
| `1` | The leader only | Yes, if the leader dies before copying |
| `all` | All in-sync replicas | Safest |

`acks=all` alone is not enough. If only the leader is in sync, "all" means one. A common setup is **replication factor 3, `min.insync.replicas=2`, `acks=all`**. One broker can fail and writes continue. If two fail, writes are refused rather than put at risk.

```graph
node Producer 0 1 user
node Leader 1 1
node Follower 1 2 0
node Follower 2 2 2 bad
Producer -> Leader: 1. write
Leader -> Producer: 3. ack
Leader -> Follower 1: 2. copied
Leader --> Follower 2: down
```

Here two copies exist (leader and follower 1), so the write is accepted. Followers really pull the data from the leader. The arrows show where the data goes.

In current versions `acks=all` and the **idempotent producer** are defaults. The broker recognises a batch that the producer sent twice after a network error. It does not remove duplicates that your own code creates by calling `send` twice.

## Reading: the offset decides everything
A consumer reads records 100 to 104 and must **commit** its position. The order of the two steps gives the guarantee:

| Order | Crash in the middle | Guarantee |
|---|---|---|
| Commit, then process | Records are skipped | At most once |
| Process, then commit | Records are read again | At least once |

Trace of the second case: the consumer handles 100, 101 and 102, and crashes before the commit. Another consumer takes the partition and starts again at 100. Three records are processed twice. So the handler checks an ID first:

```
BEGIN;
INSERT INTO processed_events (event_id) VALUES ('evt_71c')
  ON CONFLICT DO NOTHING;
-- 0 rows inserted? It is a duplicate: skip the next line.
UPDATE stock SET reserved = reserved - 2 WHERE sku = 'sku-9';
COMMIT;
```

## Groups and rebalancing
```graph
node P0 1 0 queue
node P1 1 1 queue
node P2 1 2 queue
node P3 1 3 queue
node shipping A 0 0.5
node shipping B 0 2.5
node email 2 1.5
P0 -> shipping A
P1 -> shipping A
P2 -> shipping B
P3 -> shipping B
P0 --> email
P1 --> email
P2 --> email
P3 --> email
```

`shipping A` and `shipping B` are one group, so they share the work. `email` is another group with one consumer, so it reads all four partitions.

Both groups get **every** event. Inside a group, each partition has one reader. When a consumer joins or dies, partitions are given out again. This is a **rebalance**, and processing can pause during it.

Older rebalances stopped every consumer in the group. *Cooperative* assignment moves only the partitions that must move. Kafka 4 also offers a newer group protocol that does this work on the broker (`group.protocol=consumer`).

A common production problem: one record takes too long. If the consumer does not call `poll` again within `max.poll.interval.ms` (5 minutes by default), the group thinks it is dead and gives its partitions away. The record is then processed again elsewhere, is slow again, and the loop continues. Make the work shorter, read fewer records per poll, or raise the limit.

```viz kafka
```


## Lag, with numbers
**Lag** is the newest offset minus the committed offset: how far behind a consumer is.

```cells
Partition 0: 100, 101, 102, *103, 104, 105, 106
```

Records up to 102 are done, and the group will read 103 next. The next record written will get 107. So the lag is 107 - 103 = 4 records: 103 to 106.

Producers send 1,000 records per second. One consumer handles 200. You need at least 5 consumers, and so at least 5 partitions.

After an outage the lag is 600,000. With 8 consumers you handle 1,600 per second, so you catch up by 600 per second: 600,000 / 600 = 1,000 seconds, about 17 minutes. That needs at least 8 partitions.

## One bad record
A record that always fails blocks everything behind it in its partition. Retry a few times, then move it to a **dead letter topic** with the error, commit and continue. Alert on that topic. If order per key matters, remember that later events of the same key now overtake it.

> Follow-up: "Why is Kafka fast?" It appends to the end of files, uses the operating system's page cache, sends records in batches that can be compressed, and spreads the load over partitions. The files on disk, the high watermark and transactions are in "Logs and queues inside: Kafka, RabbitMQ, SQS" in the topic Distributed Systems.

```real
Where: A taxi company writes every trip event to Kafka. Billing, fraud checks and the data team read the same topic, each at its own speed. When billing had a bug last month, they fixed it and read the week again.
Problem: The billing consumer writes each event to the database one by one. On New Year's Eve the lag grows to three million events, and customers get their receipts the next day.
Fix: Read a few hundred records per poll and write them in one batch insert. Create enough partitions before the peak, not during it. Alert on lag **in minutes**, because "three million" means nothing to the person on call.
Story: LinkedIn, where Kafka was created, wrote in 2019 that it ran over 100 Kafka clusters with more than 4,000 brokers and 7 million partitions. Together they handled more than 7 trillion messages per day. | https://www.linkedin.com/blog/engineering/open-source/apache-kafka-trillion-messages
```

@@lesson Circuit breaker in code, and the Spring Cloud map
## Build one to understand it
A small version. It opens after 3 failures in a row.

```js
class CircuitBreaker {
  constructor(call, { failures = 3, openMs = 1000, now = Date.now } = {}) {
    Object.assign(this, { call, failures, openMs, now, state: 'CLOSED', count: 0 });
  }
  async run(...args) {
    if (this.state === 'OPEN') {
      if (this.now() - this.openedAt < this.openMs) throw new Error('circuit open');
      this.state = 'HALF_OPEN';           // this call is the test call
    } else if (this.state === 'HALF_OPEN') {
      throw new Error('circuit open');    // a test call is already running
    }
    try {
      const result = await this.call(...args);
      this.state = 'CLOSED'; this.count = 0;
      return result;
    } catch (err) {
      this.count++;
      if (this.state === 'HALF_OPEN' || this.count >= this.failures) {
        this.state = 'OPEN'; this.openedAt = this.now();
      }
      throw err;
    }
  }
}
```

```python
import threading, time

class CircuitOpen(Exception): pass

class CircuitBreaker:
    def __init__(self, call, failures=3, open_s=1.0, clock=time.monotonic):
        self.call, self.failures, self.open_s, self.clock = call, failures, open_s, clock
        self.state, self.count, self.opened_at = "CLOSED", 0, 0.0
        self._lock = threading.Lock()

    def run(self, *args):
        with self._lock:                             # only the decision is locked, never the call
            if self.state == "HALF_OPEN" or (self.state == "OPEN" and self.clock() - self.opened_at < self.open_s):
                raise CircuitOpen("circuit open")
            if self.state == "OPEN": self.state = "HALF_OPEN"      # this call is the test call
        try:
            result = self.call(*args)
        except BaseException:                        # also a cancel, or HALF_OPEN would stay for ever
            with self._lock:
                self.count += 1
                if self.state == "HALF_OPEN" or self.count >= self.failures:
                    self.state, self.opened_at = "OPEN", self.clock()
            raise
        with self._lock: self.state, self.count = "CLOSED", 0
        return result

now, broken, real = [0.0], [True], [0]
def charge():
    real[0] += 1
    if broken[0]: raise TimeoutError("timeout")
    return "paid"

cb = CircuitBreaker(charge, clock=lambda: now[0])
for t in (0, 0, 0, 0.5, 1.1, 2.2):
    now[0] = t
    broken[0] = t < 2
    try: result = cb.run()
    except Exception as e: result = str(e)
    print(t, result, cb.state, real[0])
# -> 0 timeout CLOSED 1
# -> 0 timeout CLOSED 2
# -> 0 timeout OPEN 3
# -> 0.5 circuit open OPEN 3
# -> 1.1 timeout OPEN 4
# -> 2.2 paid CLOSED 5
```

```java
import java.util.concurrent.Callable;
import java.util.function.LongSupplier;

public class Breaker {
    enum State { CLOSED, OPEN, HALF_OPEN }
    static class CircuitOpen extends Exception {
        private static final long serialVersionUID = 1L;
        CircuitOpen() { super("circuit open"); }
    }

    private final int failures; private final long openMs; private final LongSupplier clock;
    private State state = State.CLOSED;
    private int count; private long openedAt;

    Breaker(int failures, long openMs, LongSupplier clock) {
        this.failures = failures; this.openMs = openMs; this.clock = clock;
    }

    <T> T run(Callable<T> call) throws Exception {
        before();
        T result;
        try { result = call.call(); }                    // no lock is held during the call
        catch (Throwable e) { failed(); throw e; }       // also an Error, or HALF_OPEN would stay
        succeeded();
        return result;
    }
    private synchronized void before() throws CircuitOpen {
        if (state == State.HALF_OPEN || (state == State.OPEN && clock.getAsLong() - openedAt < openMs))
            throw new CircuitOpen();
        if (state == State.OPEN) state = State.HALF_OPEN;    // this call is the test call
    }
    private synchronized void failed() {
        count++;
        if (state == State.HALF_OPEN || count >= failures) { state = State.OPEN; openedAt = clock.getAsLong(); }
    }
    private synchronized void succeeded() { state = State.CLOSED; count = 0; }
    synchronized State state() { return state; }

    public static void main(String[] args) {
        long[] now = {0};
        int[] real = {0};
        var cb = new Breaker(3, 1000, () -> now[0]);
        for (long t : new long[] {0, 0, 0, 500, 1100, 2200}) {
            now[0] = t;
            String result;
            try {
                result = cb.run(() -> {
                    real[0]++;
                    if (t < 2000) throw new java.util.concurrent.TimeoutException("timeout");
                    return "paid";
                });
            } catch (Exception e) { result = e.getMessage(); }
            System.out.println(t + " " + result + " " + cb.state() + " " + real[0]);
        }
        // -> 0 timeout CLOSED 1
        // -> 0 timeout CLOSED 2
        // -> 0 timeout OPEN 3
        // -> 500 circuit open OPEN 3
        // -> 1100 timeout OPEN 4
        // -> 2200 paid CLOSED 5
    }
}
```

Output with a simulated clock. The dependency is repaired after the call at 1100 ms:

| Time | Result | State after | Real calls so far |
|---|---|---|---|
| 0 | timeout | CLOSED | 1 |
| 0 | timeout | CLOSED | 2 |
| 0 | timeout | OPEN | 3 |
| 500 | circuit open | OPEN | **3** |
| 1100 | timeout (test call) | OPEN | 4 |
| 2200 | paid (test call) | CLOSED | 5 |

At 500 ms the dependency was **not** called. That is the whole point: a fast answer for the user and a rest for the sick service.

This version is for learning. A real one looks at a failure *rate* in a sliding window and counts slow calls. Two weak points here: a call that started before the breaker opened and succeeds late closes it at once, although the service is still sick. A real one ignores such old calls. And while the test call hangs, all others are refused, so the call needs a timeout. Notice in the Python and Java versions that the lock is held only for the decision, never during the call. With the lock held during a slow call, the breaker itself would stop all other calls. What to count, and what to do when it is open, is in "Overload and resilience: retries, breakers, shedding, cells" in the topic Distributed Systems.

## The same in Spring with Resilience4j
The Spring samples in this lesson were not run here, because they need the libraries.

```
@CircuitBreaker(name = "payments", fallbackMethod = "payLater")
public PaymentResult charge(Order order) {
    return paymentClient.charge(order);
}

private PaymentResult payLater(Order order, CallNotPermittedException ex) {
    return PaymentResult.pending(order.id());   // breaker is open
}
```

```
resilience4j.circuitbreaker:
  instances:
    payments:
      slidingWindowSize: 20
      minimumNumberOfCalls: 10
      failureRateThreshold: 50
      waitDurationInOpenState: 30s
      permittedNumberOfCallsInHalfOpenState: 3
```

Three details people get wrong:

1. The fallback must be in the same class, with the same parameters plus the exception.
2. The annotation works through a Spring proxy. Calling `this.charge(...)` inside the same class **skips** the breaker.
3. By default, `@Retry` wraps around `@CircuitBreaker`. If the breaker has a fallback that catches everything, Retry only sees success and never retries. Put the fallback on the outer one.

```layers
Retry | outermost: calls everything below again
CircuitBreaker | counts each try, or refuses it
RateLimiter | limits calls per period
TimeLimiter | limits the time of one call
Bulkhead | limits calls at the same time
Your method | the real HTTP call
```

Also set a timeout on the HTTP client itself. A breaker cannot count a call as failed while it is still hanging.

## Spring Boot and Spring Cloud
**Spring Boot** makes one service easy to start: auto-configuration, an embedded server, starters. **Spring Cloud** adds what many services need together: discovery, configuration, gateway, load balancing.

**Actuator** adds operational endpoints to Boot, such as `/actuator/health` and `/actuator/metrics`. Only `health` is available over HTTP by default. Do not open the others to the internet: `env` and `heapdump` can reveal secrets.

## Old names in interviews, current names in projects
Some question lists online still use the first column. Knowing both shows experience.

| Job | Older answer | Status | Today |
|---|---|---|---|
| Circuit breaker | Hystrix | Maintenance mode | Resilience4j |
| Client load balancing | Ribbon | Removed from Spring Cloud | Spring Cloud LoadBalancer |
| Gateway | Zuul 1 | Removed from Spring Cloud | Spring Cloud Gateway |
| Tracing | Sleuth | Not for Boot 3 and later | Micrometer Tracing |
| HTTP client | RestTemplate | Deprecated in Spring Framework 7 | RestClient, WebClient |
| Declarative client | OpenFeign | Works, no new features planned | Spring HTTP service clients |
| Discovery | Eureka | Still supported | Eureka, or Kubernetes Services |

Each Spring Cloud **release train** fits certain Spring Boot versions. Example, checked in December 2026: 2025.1 (Oakwood) goes with Boot 4.0, and with Boot 4.1 from 2025.1.2 on. A wrong pair often fails at startup with a missing class or method.

## A declarative client
```
@HttpExchange("/payments")
public interface PaymentClient {
    @GetExchange("/{id}")
    Payment find(@PathVariable String id);
}
```

You write only the interface. Spring creates the class that makes the HTTP call. OpenFeign has the same idea with `@FeignClient` and `@GetMapping`.

> Follow-up: "Do you need Spring Cloud on Kubernetes?" Often only parts of it. Kubernetes already gives discovery, load balancing and configuration. Circuit breakers and tracing are still useful in the application, unless a service mesh covers them.

```real
Where: A hotel site asks an outside service for exchange rates. When that service fails, the breaker opens and the site shows prices with the rate from an hour ago and a small note. Booking continues.
Problem: The breaker opens every night, although the service is healthy. It counts every exception as a failure, including the 404 answers for old currency codes that a nightly job asks for.
Fix: Count only timeouts, connection errors and 5xx answers, and ignore 4xx. Set a minimum number of calls, so that two errors at 3 am do not open it. Record each state change as a metric, so that somebody can see it.
Story: Netflix's Hystrix page gives the arithmetic behind breakers: 30 dependencies with 99.99% uptime each still give only 99.7% together, more than two hours of downtime a month. Many teams there used Hystrix. It is now in maintenance mode. | https://github.com/Netflix/Hystrix/wiki
```

@@lesson Saga and outbox, step by step
This lesson takes one order through a saga and shows the tables. Interviewers often ask "and what if it crashes here?" after each step.

## The saga is a row in a table
The Orders service is the coordinator. It saves its progress **before** each command, so that a restart can continue:

```
sagas(id PK, order_id, step, status, updated_at)
```

```graph
node STARTED 0 0
node RESERVED 1 0
node PAID 2 0
node DONE 3 0
node COMPENSATING 1 1 bad
node CANCELLED 0 1 bad
STARTED -> RESERVED: stock
RESERVED -> PAID: card ok
PAID -> DONE: shipped
RESERVED -> COMPENSATING: declined
PAID -> COMPENSATING: failed
COMPENSATING -> CANCELLED: undone
```

If there is no stock in the first step (not drawn), nothing has to be undone and the order is cancelled directly.

| Step | Action | Compensation |
|---|---|---|
| 1 | Reserve stock | Release the reservation |
| 2 | Charge the card | Refund |
| 3 | Create the parcel | Cancel the parcel |
| 4 | Send the email | None. An email cannot be taken back, so it comes last |

A compensation is **not a rollback**. After a refund the customer sees two lines on the bank statement: the charge and the refund. The history stays.

## What if the coordinator crashes?
After a restart it looks for sagas that did not finish:

```sql
SELECT id, step FROM sagas
WHERE status = 'RUNNING' AND updated_at < NOW() - INTERVAL '1 minute';
```

A saga that is compensating counts as `RUNNING` too. Otherwise a crash during the refund is never repaired. If you run several coordinators, let only one take each saga, for example with `FOR UPDATE SKIP LOCKED` and a new `updated_at`.

Then it sends the last command again. It does not know if the first one arrived. So every command carries an ID such as `saga-77-charge`, and the receiver returns the old result when it sees the same ID.

**What if the refund fails?** Compensations must be retried until they work. They may not be refused for a business reason. If one still fails after many tries, a person gets an alert. Say this openly in an interview. There is no magic step here. A compensation can also overtake a slow command: "release" arrives before "reserve". Then the receiver must remember the release and refuse the late reserve.

## The outbox in SQL
```sql
BEGIN;
UPDATE orders SET status = 'PAID' WHERE id = 42 AND status = 'PENDING';
-- continue only if 1 row changed
INSERT INTO outbox (event_id, aggregate_id, type, payload)
VALUES ('evt_71c', 'ord_42', 'OrderPaid', '{"order_id": "ord_42"}');
COMMIT;
```

The relay runs again and again:

```sql
SELECT * FROM outbox WHERE published_at IS NULL ORDER BY id LIMIT 100;
-- publish each one to Kafka with key = aggregate_id and wait for the ack
UPDATE outbox SET published_at = NOW() WHERE id IN (...);
```

Where can it crash?

```timeline
unit step
Relay: 0-1 read; 1-2 publish; 2-3! crash; 3-4 read again; 4-5! publish again; 5-6 mark
```

The event is published twice, but never lost. If one event cannot be published, the relay stops there and marks only those with an ack. Otherwise a later event of the same order overtakes it. This is at-least-once, so the consumer checks `event_id`.

## Three traps
1. **Remembering the last ID.** A relay that asks for `id > 500` can miss rows. Row 501 may be committed after row 502, because transactions finish in a different order. The `published_at IS NULL` check does not have this problem.
2. **Several relays at once.** With `FOR UPDATE SKIP LOCKED`, two relays can work in parallel, but they may publish two events of the same order in the wrong order. Use one active relay, or split the rows by `aggregate_id`.
3. **A table that only grows.** Delete published rows after some days.

## Polling or CDC?
| | Polling | CDC (such as Debezium) |
|---|---|---|
| Setup | A query in a loop | One more system to run |
| Delay | The polling interval | Usually very short |
| Load | Extra queries | Reads the database log |
| Good for | A first version | Many tables and high volume |

> Follow-up: "Why not publish first and then save?" If the save fails, the others heard about an order that does not exist. With the outbox, the event exists only if the change exists.

```real
Where: A phone shop sells a contract with a new phone. The saga checks the customer's credit, reserves a phone, activates the SIM card and ships the parcel. Each step belongs to another department's system and can take minutes.
Problem: Support finds 40 orders that say "in progress" for three days. The SIM step answered with an error that nobody had planned for, so the saga neither continued nor went back.
Fix: Every step gets a deadline and a plan for "unknown answer": ask for the status, then retry, then compensate. Sagas older than a limit appear on a list with a button for "try again" and "cancel", because a person must be able to finish the rest.
```

@@lesson RabbitMQ in practice
Many first projects use RabbitMQ, not Kafka. Interviewers ask how a message finds its queue and what happens when a worker dies.

## The path of a message
A producer does not send to a queue directly. It sends to an **exchange** with a **routing key**. **Bindings** decide which queues get a copy:

```graph
node Orders 0 1 user
node Exchange 1 1
node email-queue 2 0 queue
node stock-queue 2 1 queue
node audit-queue 2 2 queue
node Email app 3 0
node Stock app 3 1
node Audit app 3 2
Orders -> Exchange: order.paid
Exchange -> email-queue: order.paid
Exchange -> stock-queue: order.*
Exchange -> audit-queue: #
email-queue -> Email app
stock-queue -> Stock app
audit-queue -> Audit app
```

| Exchange type | Sends to | Example |
|---|---|---|
| Direct | Queues whose binding equals the key | `order.paid` |
| Topic | Queues whose pattern fits. `*` is one word, `#` is zero or more words | `order.*` |
| Fanout | All bound queues, the key is ignored | Clear every local cache |
| Headers | Queues that match header values | Rare |

It can look as if you publish straight to a queue. Then you use the **default exchange**, which sends to the queue with the same name as the key.

If no queue matches, the message is dropped silently, unless the producer sets the `mandatory` flag or an alternate exchange exists. This is a common reason for "my message disappeared".

## Acknowledgements
```seq
Queue -> Worker A: message 1
note: Worker A crashes before the ack
Queue -> Worker B: message 1, redelivered
Worker B --> Queue: ack
note: Only now is message 1 deleted
```

- **Automatic ack**: the message counts as done when it is sent. A crash loses it.
- **Manual ack after the work**: a crash means another delivery. This is at-least-once, so the worker must handle duplicates.

**Prefetch** is the number of messages a worker may hold without an ack. Without a limit, one worker can receive the whole queue while the others have nothing:

```cells
No limit, worker A: m1, m2, m3, m4, m5, m6
No limit, worker B: idle
Prefetch 1, worker A: m1, m3, m5
Prefetch 1, worker B: m2, m4, m6
```

1 is fair for slow jobs. For fast messages, a value such as 20 to 100 saves waiting time on the network.

## When does a message survive a crash of the broker?
You need all of these:

1. The queue is **durable**.
2. The message is marked **persistent**.
3. The producer waits for a **publisher confirm**. Without it, the producer does not know if the broker took the message. A confirm does not prove that a queue has it: a message that fits no queue is confirmed too, so also set `mandatory`.
4. For the loss of a whole server: a **quorum queue**, which keeps copies on several nodes. The older mirrored queues were removed in RabbitMQ 4.0.

## A message that always fails
Putting it back with `requeue=true` returns it at once, and it fails again thousands of times. Use a **dead letter exchange** instead:

```graph
node work queue 0 0 queue
node Worker 1 0
node retry queue 1 1 queue
node dead queue 2 0 queue
work queue -> Worker
Worker -> retry queue: failed, try later
retry queue -> work queue: after 30 s
Worker -> dead queue: failed 5 times
```

The retry queue has no consumer. Its messages expire after 30 seconds (a **TTL**), and expired messages go back to the work queue. Since version 4.0, quorum queues also limit redelivery by themselves: after 20 failed deliveries a message is dead-lettered, or dropped if no dead letter exchange is set. Since 4.3, only a `reject` or a crash counts as a failure. A `nack` with requeue does not, so it can still loop for ever.

## RabbitMQ or Kafka?
Choose RabbitMQ for jobs: "resize this image", with flexible routing, retry per message and many workers. Choose Kafka for a stream of facts that several systems read, maybe again next week, with order per key.

> Follow-up: "Does RabbitMQ keep order?" One queue with one consumer, yes. With several workers, message 2 can finish before message 1, and a redelivered message comes late. If order matters, use one active consumer per queue and split by key into several queues.

```real
Where: A photo print shop puts each uploaded picture on a queue. Ten workers resize pictures and create print files. In December they start thirty workers, and nothing else changes.
Problem: One damaged picture crashes the worker process. RabbitMQ gives the message to the next worker, which crashes too. After some minutes all workers restart in a loop, and healthy pictures wait behind the bad one.
Fix: Use a quorum queue with a delivery limit and a dead letter exchange, so a crashing message leaves the queue after a few tries. Catch errors per message, log its ID, and test the worker with a broken file.
Story: Kraken had to move its Celery workers to quorum queues after RabbitMQ removed classic queue mirroring. Global QoS is not supported there, which affected delayed tasks. They moved environments at about 340,000 messages per minute. | https://engineering.kraken.tech/news/2026/01/09/upgrading-rabbit-mq-without-breaking-celery-eta-tasks.html
```

@@lesson Mock interview: microservices
Cover the answers. Say yours aloud first, then compare.

## Chain 1. Splitting a system
**"Your company has a five-year-old shop as a monolith. The manager wants microservices. What do you say first?"**

I ask which problem we want to solve. Are releases slow because teams wait for each other? Does one part need much more hardware? If neither is true, I would first clean up the modules inside the monolith.

**"Releases are the problem. Twelve developers block each other. What do you take out first?"**

I look at the change history for a part that changes often and has few links to the rest. Notifications is a good first step because a mistake there does not lose money. If its real purpose is only to practise, I say so.

**"The new service needs customer names, and they are in the old database. Do you read that table?"**

No. Then the monolith cannot change the table without breaking me. I call an API of the monolith, or it sends `CustomerChanged` events and I keep a small copy of the name.

**"With the copy, a customer changes her name and the next email is wrong. Is that acceptable?"**

For a few seconds in an email, usually yes. For an invoice, maybe not, so there I would ask the owner at that moment. I decide per use, together with the business.

*A weak answer sounds like:* "Microservices are scalable and modern, so I would create one service for each table."

## Chain 2. Money and failure
**"An order needs stock and payment, in two services. How do you keep them consistent?"**

With a saga. Orders reserves the stock, then asks for the payment. If the payment fails, it releases the stock.

**"The payment call times out. Do you release the stock?"**

Not yet. A timeout means I do not know the result. I ask Payments for the status with the same payment ID, or send the request again with the same idempotency key. I release the stock only when I know that it failed.

**"Payments is down for an hour. Do customers wait for an hour?"**

No. The order stays `PENDING`, and the user sees "we are confirming your payment". After a limit, such as 15 minutes, we cancel. If the payment turns out to be successful later, we refund it automatically.

**"How do you find orders that are stuck because of a bug?"**

I alert on the age of the oldest pending saga. In addition, a daily job compares orders, payments and stock, and reports differences.

*A weak answer sounds like:* "I would use a distributed transaction and roll everything back."

## Chain 3. One slow service
**"At 6 pm the site is slow. CPU is low everywhere. Where do you look?"**

Low CPU with slow answers means that something is waiting. I open a trace of a slow request and look for the longest span. I also check whether thread pools and connection pools are full.

**"The trace shows Reviews taking 20 seconds. Why does the cart page suffer? It does not use Reviews."**

Both pages run in the same service and share its threads. Product pages hold all threads while they wait for Reviews, so cart requests stand in a queue.

**"What do you change tonight, and what next week?"**

Tonight: switch reviews off with a flag, or roll back Reviews if it was just released. Next week: a timeout of a few hundred milliseconds, a circuit breaker, a separate small pool, and a page that works without reviews.

**"You added three retries as well. Good idea?"**

Not for this. The service is overloaded, and retries send it up to three times more work. For a part that the page can live without, I would not retry at all.

*A weak answer sounds like:* "I would add more servers." More servers wait just as long.

## Chain 4. Kafka in practice
**"Why did you choose the order ID as the key?"**

All events of one order go to one partition and stay in order. Different orders spread over the partitions, so we can process them in parallel.

**"One customer creates 40% of all orders. Is that a problem?"**

Not with the order ID as the key, because that customer's orders still spread out. With the customer ID it would be a hot partition: one consumer is busy and the others are not.

**"You have 6 partitions and 6 consumers, and the lag grows. You start 6 more. What happens?"**

Nothing gets better. A partition has one reader in the group, so 6 consumers are idle. I make the processing faster, for example with batch writes, or add partitions. Adding partitions moves keys, so I must plan for a time when order is not guaranteed.

**"The consumer was fixed. Now you must process yesterday again. How?"**

I stop the group and set its offsets back to yesterday's time. This works only if the retention time is long enough, and only if the consumer is idempotent. I also make sure that the replay does not send emails again.

*A weak answer sounds like:* "Kafka guarantees order and exactly once, so there is nothing to do."

## Chain 5. Release day
**"You deploy to Kubernetes, and some users get 502 for a few seconds. Why?"**

Either a new Pod receives traffic before it is ready, or an old Pod stops while requests still arrive. I check the readiness probe first, then the shutdown.

**"The readiness probe is right. What about the shutdown?"**

The Pod gets SIGTERM at about the same moment as it is removed from the Service. For a short time, requests still arrive at an app that is closing. I add a `preStop` wait of a few seconds and turn on graceful shutdown.

**"Now the new version has a bug and you roll back. The old version crashes at once. What happened?"**

Probably the release changed the database, for example by renaming a column. The old code looks for the old name. The change should have been done in steps: add the new column, write both, switch reads, and remove the old one in a later release.

**"The database change cannot be undone. What now?"**

I do not run a risky reverse migration in a hurry. I add the old column back, or fix the bug and release forward. The feature flag is the fastest help if we have one.

*A weak answer sounds like:* "Kubernetes does zero downtime automatically."

## Chain 6. Trust inside the network
**"The gateway checks the token. Do the services still check anything?"**

Yes. The gateway knows that the token is valid. Only Orders knows whether order 42 belongs to this user, so Orders must check that.

**"How does Orders know who the user is?"**

It receives a signed token and verifies the signature itself. A simple `X-User-Id` header is not enough, because any program in the network can send it.

**"Then Orders calls Payments. Which identity does it use?"**

Two. mTLS or a service token says "I am Orders". The user's identity says for whom. Payments can then decide: Orders may create charges, but Email may not.

**"The token expires after 5 minutes and the event is processed after an hour. What then?"**

I do not put the user's token into an event. The event carries the user ID as a fact, and the consumer acts with its own service identity. The permission was checked when the user made the request.

*A weak answer sounds like:* "It is an internal network, so it is safe."

@@lesson RabbitMQ: one order, with retries and dead letters
The earlier lesson explained exchanges, acks and prefetch. This one builds a complete flow, because the usual follow-up is: "The email provider is down for ten minutes. Show me what happens to each message."

## The layout
```graph
node Orders 0 1 user
node Exchange 1 1
node stock 2 0 queue
node email 2 1 queue
node Worker 3 1
node email.dead 3 2 queue
node email.retry 2 2 queue
Orders -> Exchange: order.paid
Exchange -> stock
Exchange -> email
email -> Worker
Worker -> email.dead: 5th failure
email -> email.retry: rejected
email.retry -> email: after 60 s
```

The exchange is called `orders` and has the type topic. `stock` and `email` are both bound with `order.paid`, so each gets its own copy.

| Queue | Important settings |
|---|---|
| `email` | Quorum queue. Dead letters go to `email.retry` |
| `email.retry` | No consumer. TTL 60 s. Dead letters go back to `email` |
| `email.dead` | No TTL. An alert fires when it is not empty |

**The trap in this picture:** a retry must return to the `email` queue only. If expired messages go back to the `orders` exchange with the key `order.paid`, the `stock` queue gets a second copy, and the stock is reduced twice. So the retry queue uses the **default exchange** with the routing key `email`.

## The worker
```js
await ch.prefetch(20);
await ch.consume('email', async msg => {
  if (!msg) process.exit(1);                    // null: the broker ended this consumer, start again
  try {
    await sendEmail(JSON.parse(msg.content));   // idempotency key: event_id
    ch.ack(msg);
  } catch (err) {
    if (!err.permanent && triesOf(msg) < 4)
      return ch.nack(msg, false, false);        // no requeue: go to email.retry
    ch.sendToQueue('email.dead', msg.content, { persistent: true });
    await ch.waitForConfirms();                 // ch is a confirm channel
    ch.ack(msg);
  }
});

function triesOf(msg) {
  const deaths = msg.properties.headers['x-death'] || [];
  const d = deaths.find(x => x.queue === 'email' && x.reason === 'rejected');
  return d ? d.count : 0;
}
```

RabbitMQ writes the `x-death` header itself. It holds one entry per queue and reason, with a count. With this code a message is tried 5 times in total. It was run here only with a fake channel, not with a real broker.

- **Permanent errors**, such as an invalid address, go to the dead queue at once. Trying again cannot help.
- **The order of the last two steps matters.** If the worker acknowledged first and crashed, the message would be gone. Create `email.dead` before the worker starts: if the queue is missing, the broker drops the message and still confirms it.

One message while the provider is down for three minutes. Red is a failed try, and `+` is the sent email:

```timeline
unit s
Try 1: 0-5! x; 5-65 waits in email.retry
Try 2: 65-70! x; 70-130 waits in email.retry
Try 3: 130-135! x; 135-195 waits in email.retry
Try 4: 195-200 +
```

Five tries with 60 seconds between them cover about four minutes. The provider in the question is down for ten. So use growing delays, for example 1, 5 and 30 minutes, with **one queue per delay**.

Why not one retry queue with a different TTL on each message? Because messages expire only at the **head** of a queue. A message with 30 minutes at the front blocks one with 1 minute behind it:

```cells
One queue, mixed TTL: *30 min, 1 min (stuck), 1 min (stuck)
Queue 1 min: 1 min, 1 min
Queue 30 min: 30 min
```

## What newer versions do for you
- Quorum queues have **delayed retry** since RabbitMQ 4.3. You switch it on per queue. The queue itself then holds back a returned message, longer after each failure. Then you need no retry queue.
- The **delivery limit** of quorum queues is 20 by default since 4.0. Since 4.3 only failed deliveries count: a `reject` or a crash counts, but a `nack` with requeue does not. Code that relies on `nack` can loop for ever after an upgrade.
- Dead lettering is at-most-once by default, so a message can be lost if the target queue is not available. Quorum queues offer an at-least-once mode.

## How many brokers?
A quorum queue needs a **majority** of its members:

| Members | Majority | May fail |
|---|---|---|
| 3 | 2 | 1 |
| 4 | 3 | 1 |
| 5 | 3 | 2 |

So a fourth member costs disk and network, but brings no extra safety.

## RabbitMQ or Kafka, by need
| You need | Choose | Why |
|---|---|---|
| A job done by any free worker | RabbitMQ | One ack per message |
| Retry one message later, continue with the others | RabbitMQ | A bad message does not block a partition |
| Read last week's events again | Kafka | The log stays after reading |
| Order for each customer with many consumers | Kafka | Key to partition |
| Five teams read the same stream | Kafka | One stored copy, one offset per group |

> Follow-up: "The dead queue has 3,000 messages. What do you do?" Group them by error. Fix the cause first, then move them back slowly, because the workers must also handle new messages. Check that the messages still make sense: a login code from yesterday must not be sent.

```real
Where: A clinic sends "Your appointment is tomorrow at 9" by SMS. Each reminder is one message on a queue. A worker calls the SMS provider, and a failed reminder returns after some minutes without holding up the others.
Problem: The provider's password expires on Friday evening. Every message fails five times and lands in the dead queue. Nobody looks at that queue until Monday, and 800 patients got no reminder.
Fix: Alert when the dead queue is not empty, and send the alert to a person on duty. An error such as 401 hits **all** messages, so the worker should pause and raise an alarm instead of using up the tries of each message.
Problem: Consumers stop for an hour, and the queue grows until the broker reaches its memory or disk limit. Then it blocks the publishers, and suddenly the booking page hangs too.
Fix: Set a maximum queue length, alert on the age of the oldest message, and give the publisher a short timeout. With an outbox, a blocked broker only delays the messages, and the booking still works.
```

@@lesson Moving a monolith to services, step by step
"How would you take Payments out of the monolith?" The interviewer wants a sequence in which every step is small, runs in production, and can be undone. The routing is the easy half. The data is the hard half.

## Step 0. Make a border inside the monolith
First collect all payment code behind one interface. Other code may call `payments.charge()`, but may not touch the `payments` table.

```graph
node Orders code 0 0
node Invoices code 0 1
node Payments API 1 0.5
node payments table 2 0.5 store
Orders code -> Payments API: charge()
Invoices code -> Payments API: find()
Payments API -> payments table
```

This step costs the most time and brings value by itself. If the project stops here, you have a modular monolith. It also shows the truth: if 30 places join the `payments` table, the split is not ready.

## Step 1. Put a proxy in front
All traffic goes through it, and it sends everything to the monolith. Nothing changes for the user. Now you can change the route of one path, for 1% of users, in seconds.

## Step 2. Build the new service and move the data
The new service has its own database. For a time, both databases hold the payments, but at each moment exactly **one** is the truth:

| Phase | Truth | Written to | Read from | Way back |
|---|---|---|---|---|
| 1. Copy | Old | Old, events fill the new one | Old | Stop the copy |
| 2. Compare | Old | Old, events fill the new one | Both, the user gets the old answer | Stop comparing |
| 3. Move reads | Old | Old, events fill the new one | New | Route back to old |
| 4. Move writes | **New** | New, events fill the old one | New | Route back, the old one is up to date |
| 5. Clean up | New | New | New | None |

Phase 4 is the one people forget. If the old database gets no more updates after the switch, there is no way back after the first hour. The moment of the switch needs an order: stop the writes on the old side, wait until its last events have arrived, start the events in the other direction, and only then open the new side. Otherwise the last old writes are missing there. The seconds of this step are in "Changing a live system: migrations without downtime" in the topic System Design.

In phase 3 the new side is a little late, so a user may not see their own change for a second.

**The backfill needs a number.** 40 million old payments at 2,000 rows per second take 20,000 seconds, about 5.6 hours. Start the events first, then copy in ID order, save the position, and run it slowly enough that users do not notice. A copied row must never replace a newer one that came by event, so compare a version.

## Step 3. Compare before you trust
In phase 2, each read goes to both. The user gets the old answer, and a job compares it with the new one:

```graph
node Client 0 0.5 user
node Proxy 1 0.5
node Monolith 2 0
node Payments 2 1
node Differences 3 1 store
Client -> Proxy
Proxy -> Monolith: real answer
Proxy --> Payments: copy of a read
Payments --> Differences: compare
```

Suppose 1,000,000 reads are compared and 200 differ. That is only 0.02%, but find the cause of each one. Typical causes: a time zone, a rounding rule, or an event that arrived later than the read. Send only **reads** twice. A charge sent twice takes the money twice.

## Step 4. Switch in small parts
Reads first: 1%, 10%, 50%, 100%. Then writes, for example shop by shop. A payment must be handled from start to end by one side, so decide by order ID and not at random for each request.

```timeline
unit week
Proxy in place: 0-1 ok
Copy, compare: 1-5 old is the truth
Reads on new: 5-7 step by step
Writes on new: 7-9 step by step
Way back open: 1-10 events keep both in sync
Old code: 10-11! delete
```

The weeks are only an example. The order is the point.

## Step 5. Delete
Remove the old code, the old table and the sync. A migration that stops at 90% is worse than none: two systems, two sets of bugs, and every new developer asks which one is right.

## Four traps
1. **The new service reads the old database "for now".** It never ends, and neither side can change the table.
2. **Lost transactions.** Saving an order and a payment was one commit. Now it needs a saga and an outbox. Plan this before step 4.
3. **Old names inside the new model.** If the old system calls a customer `KD_NR`, translate at the border. This is an **anti-corruption layer**.
4. **IDs.** Both sides may create payment 5001. Give one side the job, or use UUIDs.

> Follow-up: "Why not rewrite it all in six months?" The old system keeps changing in that time, so you chase a moving target. Nothing is tested by real users until the last day, and then everything changes at once.

```real
Where: An insurance company has one application from 2009. Claims, customers and letters are all inside. The team moves "send letters" out first, because it only consumes data. The customer records come last.
Problem: The proxy sends the claims page to the new service, but the old nightly job still writes into the old table. On Monday, 300 claims show an old status, and nobody knows which database is right.
Fix: Before the move, find **every** writer: the web app, jobs, imports and scripts used by support. Give the table a separate database user per program for some weeks, and the log shows who writes. Then block all writers except one.
Story: Shopify used the strangler fig pattern **inside** its monolith to take settings out of a `Shop` class of over 3,000 lines. Its seven steps include writing to the old and new tables in one transaction, filling in old data, and only then moving the reads. | https://shopify.engineering/refactoring-legacy-code-strangler-fig-pattern
```

@@lesson From commit to production: tests, CI/CD and GitOps
**Continuous integration** (CI): every change is merged often, and built and tested automatically. **Continuous delivery**: every good build could go to production, and a person decides when. **Continuous deployment**: it goes there without that person. (The pipeline file below is an example and was not run here.)

## One pipeline
```graph
node Commit 0 0 user
node Build + unit 1 0
node Service tests 2 0
node Image 2 1 store
node Test cluster 1 1
node Production 0 1
Commit -> Build + unit: 2 min
Build + unit -> Service tests: 5 min
Service tests -> Image: push once
Image -> Test cluster: same image
Test cluster -> Production: canary
```

The fast checks come first, so a typing error fails after two minutes and not after thirty. The image is built **once**. Test and production run the same bytes, and only the configuration differs. If you build again for production, you release something that nobody has tested.

Name images by the commit, such as `orders:9f3c1a2`. With `latest`, two Pods may run different code, and "go back to the last version" has no clear meaning.

```
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: ./mvnw -B verify                        # unit + service tests
      - run: docker build -t $REGISTRY/orders:$GITHUB_SHA .
      - run: docker push $REGISTRY/orders:$GITHUB_SHA
```

This is a short GitHub Actions example. A real one also logs in to the registry, scans the image, and pushes only from the main branch.

## Testing one service of thirty on a laptop
Nobody can start 30 services on a laptop, and nobody needs to. Run **your** service for real, its database for real, and replace the neighbours:

| Neighbour | On the laptop | Why |
|---|---|---|
| PostgreSQL, Kafka | Real, in a container (Compose or Testcontainers) | An in-memory database accepts SQL that the real one refuses |
| Payments service | A fake HTTP server with saved answers | You can make it slow or broken on purpose |
| Card provider | Its test environment, only in a few tests | Slow and not under your control |

A fake can be wrong: it still returns `status`, but the real service renamed the field last week. **Contract tests** close this gap.

**The three answers to test for each neighbour:** a good one, an error, and none at all. The last one finds missing timeouts.

## GitOps
In a classic pipeline, the CI server has a password for the cluster and pushes changes into it. In **GitOps**, a Git repository describes what should run, and an agent in the cluster (Argo CD or Flux) pulls it and removes differences:

```graph
node CI 0 0
node Config repo 1 0 store
node Agent 2 0
node Cluster 2 1
node Developer 0 1 user
CI -> Config repo: new image tag
Developer -> Config repo: pull request
Agent -> Config repo: pull
Agent -> Cluster: apply, compare
```

- The history of production is the Git log: who, when, why.
- A rollback is `git revert`.
- A manual `kubectl edit` is noticed as **drift**, and can be undone automatically.
- The CI server needs no access to the cluster.

Secrets do not go into this repository in plain text. Store a reference to a secret manager, or encrypted values.

## Is the canary good? Count first
A canary gets 1% of 100 requests per second: 1 request per second, or 300 in five minutes. The old version has 0.1% errors. So you expect 0.3 errors, and see 0. That proves nothing: the new version could be five times worse, and you would still often see 0 or 1.

So wait longer, or give it 10%. In five minutes that is 3,000 requests, where 3 errors are normal and 15 are a clear warning. Compare the canary with old Pods in the **same** minutes, because yesterday had other traffic.

## Code and database do not switch together
Renaming `phone` to `mobile` takes several releases (**expand and contract**):

| Release | Database | Code |
|---|---|---|
| 1 | Add `mobile` | Writes both, reads `phone` |
| 2 | Copy old values where `mobile` is empty or different, **before** this code goes live | Writes both, reads `mobile` |
| 3 | `phone` may now be empty (drop `NOT NULL`) | Uses only `mobile` |
| 4 | Drop `phone` | |

After each release you can go back one step, because the version before still finds what it needs. How to copy the old values without locking the table is in "Changing a live system: migrations without downtime" in the topic System Design.

> Follow-up: "A test fails in one of ten runs. What do you do?" I do not press "run again" for weeks, because then people ignore real failures too. I take it out of the required set, open a task with an owner, and look for the cause: a fixed wait time, shared data, or tests that depend on their order.

```real
Where: A bank's app team releases the "split a bill" feature twenty times before customers see it. The code is in production behind a flag, first for employees, then for 5% of the customers.
Problem: On a Friday, a developer fixes a wrong setting directly in the cluster. On Tuesday the next release overwrites it, and the same outage comes back. Nobody remembers what was changed.
Fix: Production changes only through the repository. In an emergency a person may change the cluster, but the tool reports the difference, and the change must arrive in Git on the same day.
Story: In February 2025 users of the hotel system Mews could not create reservations or check guests in for a time. A bug in the automatic deployment updated the database schema before the application, so the two did not fit together. | https://status.mews.com/incidents/f3ngg68l76v1
```

@@lesson Finding a slow request with OpenTelemetry
**OpenTelemetry** (OTel) is a standard for creating and sending traces, metrics and logs. It is not a place to look at them. For that you need a backend such as Jaeger, Tempo, Prometheus or a commercial product. The benefit: your code does not change when the backend changes.

## The path of the data
```graph
node Orders app 0 0
node Payments app 0 1
node Collector 1 0.5
node Traces 2 0 store
node Metrics 2 1 store
node Dashboard 3 0.5 user
Orders app -> Collector: OTLP
Payments app -> Collector: OTLP
Collector -> Traces
Collector -> Metrics
Dashboard -> Traces
Dashboard -> Metrics
```

**OTLP** is the protocol, with port 4317 for gRPC and 4318 for HTTP. The **Collector** is a separate process. It receives data, processes it (batches, removes secrets, adds the cluster name) and exports it. The app hands over its data quickly, and the Collector deals with a slow backend.

## Start without changing code
For a Node service:

```
npm install @opentelemetry/api @opentelemetry/auto-instrumentations-node
export OTEL_SERVICE_NAME=orders
export OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318
export NODE_OPTIONS="--require @opentelemetry/auto-instrumentations-node/register"
node server.js
```

The samples in this section were not run here. With them, incoming requests, outgoing HTTP calls and common database clients create spans, and the `traceparent` header is sent on. Java has an agent that works in the same way.

Automatic spans do not know your business. Add a few of your own:

```js
const { trace, SpanStatusCode } = require('@opentelemetry/api');
const tracer = trace.getTracer('orders');

async function reserveStock(order) {
  return tracer.startActiveSpan('reserve stock', async span => {
    span.setAttribute('order.lines', order.lines.length);
    try { return await stock.reserve(order); }
    catch (err) {
      span.recordException(err);
      span.setStatus({ code: SpanStatusCode.ERROR });
      throw err;
    } finally { span.end(); }          // without this, the span never appears
  });
}
```

## Follow one problem
**Metrics say that something is wrong.** The alert: p99 of `POST /orders` rose from 400 ms to 3 s at 14:05. The p50 did not change, so only some requests are slow.

**A trace says where.** We open a slow one:

```timeline
unit ms
POST /orders: 0-3000 3,000 ms
Reserve stock, 100 ms: 20-120 +
Wait for connection: 120-2600! 2,480 ms, nobody works here
INSERT order, 20 ms: 2600-2620 +
Publish event, 30 ms: 2620-2650 +
```

The database is fast. The request waits for a free connection from the pool.

**Logs say why.** We filter by this `trace_id`, and then look at what else ran at 14:05: `export started, customer 88, 400,000 rows`. The export runs in the same service and holds most of the connections for minutes.

The fix: give the export its own small pool or its own worker, and set a time limit for waiting on a connection.

## Which traces do you keep?
Suppose 2,000 requests per second with 10 spans each: 1.7 billion spans a day. Keeping all is expensive.

| | Head sampling | Tail sampling |
|---|---|---|
| Decision | At the start of the request | After the trace is complete |
| Can keep all errors? | No, it does not know the future | Yes |
| Cost | Very low | The collector must hold all spans of a trace in memory |

At 1% head sampling, an error that happens 20 times a day is in your traces about once every five days. If support must be able to find **every** case, such as failed payments, keep those at 100%.

## The price of a label
Each different combination of labels is one stored time series. 20 routes × 5 status classes × 50 Pods = 5,000 series. Add a `user_id` with 100,000 users, and it could become 500 million. IDs belong in traces and logs, never in metric labels.

## Through a queue
HTTP clients pass the context on by themselves. With a queue, the context must travel in the **message headers**. If the library does not do this, the trace ends at the producer, and the consumer starts a new one. For a consumer that takes 100 messages at once, use **links** to the 100 original traces, because a span can have only one parent.

> Follow-up: "Is tracing not enough? Why logs too?" A trace shows structure and time. A log line can hold the details of one decision, such as why a discount was refused. The trace ID connects them, so log it on every line.

```real
Where: In a food app, "Place order" passes through nine services. When it takes six seconds at lunch, one trace shows that eight of them were fast and the coupon service called the same address 40 times in a loop.
Problem: The trace stops in the middle. Three services show spans, then nothing. One old service does not forward the `traceparent` header, so everything behind it appears as separate traces.
Fix: Make forwarding part of the shared HTTP client or the mesh, and add a simple test: send a request with a known trace ID and check that each service logs the same one.
Story: Observability can also cause an outage. On 11 December 2024 OpenAI released a new telemetry service, and every node sent expensive requests to the Kubernetes API. The small test cluster had shown no problem. Services were down or limited for more than four hours. | https://status.openai.com/incidents/01JMYB483C404VMPCW726E8MET/write-up
```

@@lesson When not to use microservices: the price, and the modular monolith
The question "monolith or microservices?" is really "what do you pay, and what do you get for it?" This lesson gives you the bill, a way to keep the borders without the network, and the point at which the split is worth it.

Martin Fowler calls the extra cost the **microservice premium**. His advice is not even to consider microservices unless the system is too complex to manage as a monolith.

## The bill, for one feature
Take "show the customer's loyalty points on the order page". In a monolith it is one method call. In two services:

| Work | Monolith | Two services |
|---|---|---|
| Get the points | `points.of(customerId)` | API, client, timeout, retry, fallback |
| Release | One | Two, in the right order |
| Test | One process | Fake server, contract test |
| Points are wrong | One log, one debugger | Trace over two services, two logs |
| Points are slow | Fix the query | Fix it, and protect the order page meanwhile |
| Who is called at night | The team | Two teams, or one team for two things |

And there is a fixed cost for **each** service, even one that never changes: a pipeline, a database with backups, certificates, dashboards, alerts, library updates. As an illustration, assume 2 hours per service and month. 5 services need 10 hours. 60 services need 120 hours, which is most of one person's month.

```bars
5 services: 10 hours per month
20 services: 40 hours per month
60 services: 120 hours per month
```

## The price in time and errors
Assume that one page needs six steps one after another. In one process a call takes well under a microsecond. Between services, assume 1 ms for each on the network, plus the work itself:

```timeline
unit ms
Monolith: 0-30 six steps of work, 5 ms each
Services: 0-1! network; 1-6 step 1; 6-7! network; 7-12 step 2; 12-13! network; 13-36 steps 3 to 6
```

Six milliseconds more is not dramatic. The slowest cases are. If each call is slow in 1% of cases, a page with six calls meets at least one slow call in 1 - 0.99^6 = 5.9% of cases. The page is six times more often slow than one service.

## The third option: a modular monolith
Most benefits of a good split come from the **borders**, not from the network. You can have borders in one program:

```graph
node Web 1 0
node Orders 0 1
node Payments 1 1
node Catalog 2 1
node orders.* 0 2 store
node payments.* 1 2 store
node catalog.* 2 2 store
Web -> Orders
Web -> Payments
Web -> Catalog
Orders -> Payments: public API only
Orders -> orders.*
Payments -> payments.*
Catalog -> catalog.*
```

Four rules make it real:

1. Each module has a small **public** part. Everything else is hidden.
2. Each module has its own tables, best in its own database schema. No module reads the tables of another.
3. Modules talk by method calls or by events inside the process.
4. A **test checks the rules** in every build. Without a test, the borders are gone after some months.

How a language helps with rule 1 and 4:

| Language | Hide the inside | Check it in the build |
|---|---|---|
| Java | Package-private classes, `module-info.java` | ArchUnit, Spring Modulith |
| Python | Only a convention: names with `_`, and `__all__` | `import-linter`, or a small test with the `ast` module |
| C++ | Private headers that are not installed, C++20 modules | One build target per module, with its allowed links |

What you still do not get: separate releases, separate scaling, and protection from a crash. If the catalog module uses all memory, the payments stop too.

## When the split is worth it
Ask for a **reason that a module cannot satisfy**:

| Reason | Example | Is a module enough? |
|---|---|---|
| Teams wait for each other's releases | 8 teams, one release train per week | No |
| Very different load | Video conversion needs 200 cores at night | No, take this part out |
| Different risk | Card data must live in a small, checked system | No |
| Different technology | A model in Python, the rest in Java | Usually no |
| "The code is a mess" | Everything calls everything | **Yes**. The network will not tidy it up |
| "It should scale" | 200 requests per second | **Yes**. Run three copies of the monolith |

The last line surprises many. A stateless monolith scales by copies too. You split when parts need **different** scaling.

## Going back is allowed
Two services that always change together can become one again. Move the code into one repository as two modules, replace the network call by a method call behind the same interface, release, then merge the databases last.

> Likely next question: "Our company has 15 developers and wants 30 services. What do you say?" I ask which releases block each other today. With three teams I would expect three to six services, or one modular monolith with one or two parts taken out. Thirty services means two for each person, who must also be reachable at night.

```real
Where: A start-up with six developers builds a booking product. An investor asks for "a modern microservice architecture", so they begin with 14 services.
Problem: After four months, a third of the time goes into pipelines, local set-up and errors between services. The product idea changes twice, and each change moves a border that is now a network API with its own database.
Fix: They put 11 services into one program with modules. The border tests stay. Payment, the calendar import and the public web site remain separate, because each has a clear reason.
Problem: One year later the modules have grown together, because nobody ran the border tests after a build change.
Fix: The build fails when a module uses the inside of another. Exceptions are listed in a file, and the list may only get shorter.
Story: A team at Prime Video built a tool that checks streams for errors from serverless parts. It reached only about 5% of the expected load, because each second of video needed many steps of orchestration and the frames travelled through S3. Moved into one process, the data stays in memory, and the costs fell by 90%. | https://infoq.com/news/2023/05/prime-ec2-ecs-saves-costs
```

@@lesson Who owns the data: queries over several services
"Each service owns its data" is easy to say. The next day somebody needs a page with orders, customer names and delivery status, and a report over everything. This lesson is about those questions. They come in almost every interview after the first drawing.

## One writer for each fact
For each piece of data exactly one service is the **owner**. Only the owner changes it, and the owner decides the rules. Others may read it, ask for it or keep a copy.

| Fact | Owner | Others |
|---|---|---|
| Customer's current address | Customers | Shipping keeps a copy for new parcels |
| Address **of this order** | Orders | It is a different fact, fixed when the order is placed |
| Price in the shop | Catalog | Orders stores the price of the sale |
| "Is it delivered?" | Shipping | Orders shows it |

The second line is the one to remember. If a customer moves, old bills must not change. So "the address" is two facts with two owners, not one fact that is stored twice.

**A test for the owner:** who gets the call when the value is wrong?

## Four ways to answer a question over several services
The task: a list of 50 orders with customer name and delivery status.

```graph
node Browser 0 1 user
node Composer 1 1
node Orders 2 0
node Customers 2 1
node Shipping 2 2
node Order view 0 2 store
Browser -> Composer: GET /order-list
Composer -> Orders: 50 orders
Composer -> Customers: names for 40 IDs
Composer -> Shipping: status for 50 IDs
Browser --> Order view: or read one table
```

**1. API composition.** One part, such as a backend for frontend, asks each service and joins the answers in memory. Always ask for many IDs in one call: 3 calls and not 1 + 50 + 50 = 101.

Good for one page with few sources. It is bad for sorting and filtering: "sort by customer name" needs **all** orders, not 50.

**2. A copy of a few fields.** Orders listens to `CustomerChanged` and keeps `customer_id, name`. The join is a normal SQL join again, and the list works when Customers is down. The price: the copy is a little old, and you must build and repair it.

**3. A read model.** A separate table or search index, filled by the events of all three services, with exactly the columns of this page. Sorting and filtering are fast. This is the CQRS idea from the earlier lesson. It is a small system of its own, so use it when the page is important.

**4. The data warehouse.** Reports over months, for people who can wait an hour. Services send their events or a nightly export. Reports must not run on the databases of the services.

| | Fresh | Sort and filter over all | Works if a source is down | Work to build |
|---|---|---|---|---|
| Composition | Yes | No | Partly | Small |
| Copy of fields | Seconds old | Yes, in one service | Yes | Medium |
| Read model | Seconds old | Yes | Yes | Large |
| Warehouse | Hours old | Yes | Yes | Shared by all |

## Keeping a copy right
Events can arrive twice, or in the wrong order. "Name changed to Rao" (version 2) can come before "Name changed to Patil" (version 1). If you simply save what arrives, the old name stays for ever. So the owner puts a **version** in each event, and the copy only moves forward:

```sql
INSERT INTO customer_copy (customer_id, name, version) VALUES (7, 'Asha Rao', 2)
ON CONFLICT (customer_id) DO UPDATE SET name = EXCLUDED.name, version = EXCLUDED.version
WHERE customer_copy.version < EXCLUDED.version;      -- older or equal: change nothing
```

Run on PostgreSQL with version 2 first and version 1 after it, the table still says `Asha Rao`, 2. The same statement also handles a repeated event.

```cells
Arrives: *v2 Rao, v1 Patil, v2 Rao
Copy after each: *v2 Rao, v2 Rao, v2 Rao
```

**Deleting:** do not remove the row at once. Mark it as deleted and keep the version. Otherwise a late `v1` creates the customer again.

**How do you fill it the first time?** Events tell only about changes. So start to listen, then load all customers through a bulk API with their versions, with the same statement. The version rule makes the order of these two unimportant.

**How do you repair it?** Bugs happen. A job each night compares a count and a checksum per range of IDs with the owner, and loads the ranges that differ.

## The shared database, and how to leave it
Many real systems have five services and one database. You will not fix it in a week. Small steps:

1. Give each service its own database user. Now you see in the log who reads what.
2. Write down the owner for each table.
3. Take away the right to **write** from all others. Their writes become calls to the owner.
4. Give readers a **view**, not the table. The view is now the contract, and the owner can change the table behind it.
5. Replace the views by events or an API, one after another.

After step 3 the worst part is over, although the picture still shows one database.

## Rules over two services
"A customer with an open bill cannot order." The bill is in Billing, the order in Orders. No transaction covers both. Three honest answers:

- **Ask at that moment.** Orders calls Billing. Billing can change its mind a second later, so a small gap stays.
- **Keep a copy** of "is blocked". Faster and more robust, with a larger gap.
- **Allow it and correct it later.** The order starts as `PENDING`, and a check before shipping can stop it.

Ask the business how bad a wrong case is. For a late bill, the third way is often right. If the rule may **never** be broken, both facts belong to one service.

> Likely next question: "Is copying data not a violation of clean design?" A copy with one owner, a version and a way to repair it is a cache. Two places that both accept changes are the real violation.

```real
Where: A chain of gyms has the services Members, Bookings and Billing. The trainer's screen shows today's course with names, photos and "has paid".
Problem: The screen asks Members and Billing for each of the 30 people. On Monday at 18:00, 25 trainers open it, and Billing gets 750 calls in some seconds. Its breaker opens, and nobody sees who may enter.
Fix: One call with 30 IDs, and a copy of "paid until" in Bookings. The door also works when Billing is down.
Problem: A member paid, but the door still says no. The event was lost during a release two weeks ago, and nobody compared the copy with the owner.
Fix: Send events through an outbox, compare every night, and give the desk a button "ask Billing now" for one member.
```

@@lesson Changing an API or event that others use: versions and contracts
Services are released at different times. So for some minutes, or some months, an old reader meets a new message, and a new reader meets an old one. This lesson shows which changes are safe, how to make the others safe, and how a build can stop the wrong ones.

## Two directions
```graph
node Old Orders 0 0
node New Orders 0 1
node Topic 1 0.5 queue
node Old Billing 2 0
node New Shipping 2 1
Old Orders -> Topic: v1 events
New Orders -> Topic: v2 events
Topic -> Old Billing: must read v2 (forward)
Topic -> New Shipping: must read v1 (backward)
```

- **Backward compatible**: the **new** reader can read **old** messages. Needed when old messages are still in the topic, or are read again next month.
- **Forward compatible**: the **old** reader can read **new** messages. Needed when the sender is released first.
- **Full**: both.

The words follow the reader's schema. A schema registry can refuse a schema that breaks the chosen rule. In the Confluent registry the default is backward, and then you update the **readers** first. This default compares only with the version before. If you read a topic from its beginning, choose the *transitive* form, which compares with all. With forward, you update the **senders** first.

| Change to an event | Old reader, new message | New reader, old message |
|---|---|---|
| Add an optional field | Fine, ignores it | Fine, uses a default |
| Remove an optional field | Fine if it has a default | Fine |
| Add a required field | Fine | **Breaks** on old messages |
| Remove a required field | **Breaks** | Fine |
| Rename a field | **Breaks**: it is remove plus add | **Breaks** |
| New value in a list, such as `ON_HOLD` | **Can break** | Fine |
| Same name, new meaning (rupees, then paise) | **Wrong numbers, no error** | **Wrong numbers, no error** |

The last line is the worst. No tool sees it. A new meaning needs a **new name**: `total_paise`.

## The tolerant reader
Write each consumer so that it survives normal changes:

1. Read only the fields that you need. Ignore the rest without an error.
2. Have a default for each optional field.
3. Have a branch for an unknown value: store it and alert, do not crash.
4. Do not check the full message against a strict schema that forbids extra fields.

## When you must break it
**Send both for a time.** The new sender puts `total` and `total_paise` in one event. Readers move one by one. When nobody reads `total`, remove it. This is expand and contract, as with a database column.

**Or a new event type** beside the old one: `OrderPaid` and `OrderPaid.v2`. It is right when the structure is really different. The trap: a consumer that listens to both handles one order twice. Give both the same `event_id`.

**Or translate in between.** A small consumer reads v1 and writes v2 to another topic. Good if you cannot change the sender.

```timeline
unit week
Sender: 0-2 total; 2-14 total and total_paise; 14-18 total_paise
Billing: 0-6 reads total; 6-18 reads total_paise
Shipping: 0-12 reads total; 12-18 reads total_paise
```

## Contract tests: whom would I break?
An end-to-end test finds the problem too, but late, slowly and with all services running. A **consumer-driven contract** turns it round. Each consumer writes down what it needs, and the **provider's** build checks all of these files.

The core idea fits in a few lines. Here Orders wants to replace `total_paise` with an object:

```python
TYPES = {"text": str, "int": int, "list": list}

def broken_promises(contract, message, path=""):
    """What does this consumer need that the message does not give? Extra fields are fine."""
    problems = []
    for name, wanted in contract.items():
        where = path + name
        if name not in message: problems.append(f"{where}: missing")
        elif isinstance(wanted, dict):
            if isinstance(message[name], dict): problems += broken_promises(wanted, message[name], where + ".")
            else: problems.append(f"{where}: not an object")
        elif type(message[name]) is not TYPES[wanted]:
            problems.append(f"{where}: is not {wanted}")
    return problems

shipping = {"order_id": "text", "address": {"zip": "text"}}          # written by the Shipping team
billing = {"order_id": "text", "total_paise": "int"}                 # written by the Billing team

new_event = {"order_id": "ord_42", "total": {"paise": 249900, "currency": "INR"},
             "address": {"zip": "411001", "city": "Pune"}}           # what the new Orders code sends
print("shipping", broken_promises(shipping, new_event))              # -> shipping []
print("billing", broken_promises(billing, new_event))                # -> billing ['total_paise: missing']
```

```java
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

public class Contract {
    /** What does this consumer need that the message does not give? Extra fields are fine. */
    static List<String> brokenPromises(Map<String, ?> contract, Map<?, ?> message, String path) {
        List<String> problems = new ArrayList<>();
        new TreeMap<>(contract).forEach((name, wanted) -> {
            String where = path + name;
            Object value = message.get(name);
            if (value == null) problems.add(where + ": missing");
            else if (wanted instanceof Map<?, ?> inner) {
                Map<String, Object> next = new TreeMap<>();
                inner.forEach((k, v) -> next.put((String) k, v));
                if (value instanceof Map<?, ?> m) problems.addAll(brokenPromises(next, m, where + "."));
                else problems.add(where + ": not an object");
            } else if (!((Class<?>) wanted).isInstance(value)) problems.add(where + ": is not " + wanted);
        });
        return problems;
    }
    public static void main(String[] args) {
        Map<String, Object> shipping = Map.of("order_id", String.class, "address", Map.of("zip", String.class));
        Map<String, Object> billing = Map.of("order_id", String.class, "total_paise", Integer.class);

        Map<String, Object> newEvent = Map.of("order_id", "ord_42",
            "total", Map.of("paise", 249900, "currency", "INR"),
            "address", Map.of("zip", "411001", "city", "Pune"));      // what the new Orders code sends
        System.out.println("shipping " + brokenPromises(shipping, newEvent, ""));   // -> shipping []
        System.out.println("billing " + brokenPromises(billing, newEvent, ""));     // -> billing [total_paise: missing]
    }
}
```

Shipping does not care about the change. Billing would break, and the build of **Orders** says so by name, before the release. Without this, the team would ask in a chat, "does anybody use `total_paise`?", and nobody would answer.

Real tools such as Pact do more. The consumer's test runs against a fake provider and writes the file itself, so the contract contains exactly what the code uses. A **broker** stores the files and the results.

**Which versions fit together?** The provider's main branch may be fine with the consumer's main branch, but production still runs the consumer of last week. So the broker keeps a table of tested pairs, and `can-i-deploy` asks: "Is this version verified with the versions that are in production **now**?"

```seq
Billing build -> Broker: contract of version 51
Orders build -> Broker: which contracts?
Broker --> Orders build: Billing 48 (production), 51 (main)
Orders build -> Orders build: check both
Orders build -> Broker: 48 failed, 51 ok
Orders build -> Broker: can I deploy?
Broker --> Orders build: no, Billing 48 is in production
```

## What contract tests do not find
- Wrong behaviour: the field is there, but the number is wrong.
- Consumers that never wrote a contract. So check the access log or the list of consumer groups too.
- Time limits and load.

## Which tests, for which service?
| Test | Starts | Finds |
|---|---|---|
| Unit | Nothing | Wrong rules |
| Service test | The service, its real database in a container, fake neighbours | SQL, configuration, timeouts, retries |
| Contract | The service | A change that breaks somebody |
| One or two full journeys | All | Wrong connections between them |
| Checks in production | A test customer orders every minute | What all others missed |

> Likely next question: "How do you delete a field that ten teams might read?" Mark it as old, find readers by contracts and logs, and give a date. Then switch it off for one hour at an announced time. This is a **brownout**. Who depended on it calls you, and you can switch it back on.

```real
Where: A parcel company publishes `ParcelScanned` events. Seven teams read them. The schema is a page in the wiki, last changed two years ago.
Problem: The scan team changes `weight` from kilograms to grams, because "the field name stays the same". Prices are calculated from it, and for two hours each parcel costs a thousand times more.
Fix: A new field `weight_g`, and `weight` stays for three months. The rule for all events: a name never changes its meaning or its unit.
Problem: The new status `HELD_AT_CUSTOMS` stops the consumer of the web team. It throws an error, reads the same record again, and all later scans wait.
Fix: Show an unknown status as "in transit", count it, and alert. After some failed tries, a record goes to the dead letter topic.
Story: In August 2025 GitHub announced that it would remove fields from its events, among them the commit summaries in push events, because they needed slow calls. Events could take up to eight hours to appear. It planned a test switch-off for 8 September, and the real change for 7 October. | https://blog.github.com/changelog/2025-08-08-upcoming-changes-to-github-events-api-payloads/
```

@@quiz
? What is the strongest sign of a distributed monolith?
- Services use different languages
+ Services must be released together
- Services have separate databases
- There is an API gateway
! Independent deployment is the main point of microservices.
? What problem does the transactional outbox solve?
- Slow queries
- Too many partitions
+ Saving to the database and publishing an event can fail separately
- Service discovery
! The event is stored in the same transaction as the change, then published by a relay.
? Why add jitter to exponential backoff?
- To encrypt retries
+ To stop clients retrying at the same moment
- To make retries faster
- To keep messages in order
! Without randomness, synchronised retries hit a recovering service in waves.
? Within one Kafka consumer group, a topic with 4 partitions has 6 consumers. How many get messages?
- 6
+ 4
- 1
- 24
! Each partition goes to at most one consumer in the group, so two stay idle.
? A payment succeeds but shipping fails permanently. What does a saga do?
- Rolls back all databases with one command
- Ignores the failure
+ Runs a compensating action such as a refund
- Locks all services
! Earlier steps are already committed, so they are undone by new business actions.
? What does an open circuit breaker do?
- Lets all calls through
+ Fails calls immediately without contacting the dependency
- Retries forever
- Restarts the dependency
! It protects the caller's resources and gives the dependency time to recover.
? With at-least-once delivery, what must consumers do?
- Commit before processing
- Use one partition
+ Handle duplicates safely
- Reject old messages
! Messages can be delivered again after a crash or missed acknowledgement.
? Three layers each make up to 3 attempts. How many calls can reach the bottom service for one request?
- 3
- 9
+ 27
- 81
! 3 × 3 × 3 = 27. Retry in one layer to avoid this amplification.
? Roughly how much downtime does 99.9% allow in 30 days?
- 4 minutes
+ 43 minutes
- 7 hours
- 26 seconds
! 0.1% of 43,200 minutes is 43.2 minutes.
? Which pattern stops one slow dependency from using all threads?
- Saga
- Sidecar
+ Bulkhead
- CQRS
! Separate limited pools keep the damage inside one compartment.
? Which rollout exposes a new version to a small share of users first?
- Blue-green
+ Canary
- Recreate
- Strangler fig
! Canary increases traffic step by step while watching metrics.
? Why does a client still need timeouts when it uses a service registry?
- The registry forwards all requests and can become slow
+ The list can be old and include an instance that just died
- A registry can store only one address for each service name
- Eureka refuses to register a service without a timeout
! Discovery data is always slightly behind reality, so calls can still fail.
? Who picks the target instance in client-side discovery?
- The DNS root server
- The database of the called service
- A load balancer in front of the services
+ The calling service, using the registry's list
! For example, Spring Cloud LoadBalancer inside the caller chooses from Eureka's list.
? Which job does NOT belong in an API gateway?
+ Calculating the discount for an order
- Checking the signature of a token
- Limiting the number of requests per user
- Routing /api/orders to the Orders service
! Business rules belong in the service that owns them. Otherwise the gateway changes with every feature.
? Your app container uses localhost:5432 and cannot reach the PostgreSQL container. Why?
- PostgreSQL cannot run inside a container
- Containers can only talk to each other on port 80
+ Inside a container, localhost means that container
- The image must be built again for each database
! Use the service name, such as db:5432, on a shared Docker network.
? Why copy pom.xml or package.json before the rest of the source in a Dockerfile?
- Docker requires configuration files to be copied first
+ The dependency layer stays cached when only code changes
- It makes the final container use less memory at run time
- It hides the list of dependencies from users of the image
! Docker rebuilds from the first changed layer. Dependencies change less often than code.
? A password file is copied in one Dockerfile step and deleted in the next. Is it safe?
- Yes, the final container cannot show the file
- Yes, if the image is stored in a private registry
- No, because Docker does not support deleting files
+ No, the earlier layer still contains the file
! Anyone with the image can read its layers. Use build secrets or give the value at run time.
? A readiness probe keeps failing, while liveness passes. What does Kubernetes do?
+ Stops sending traffic to the Pod but leaves it running
- Restarts the container at once and resets the probe count
- Deletes the Deployment
- Moves the Pod to another node
! Only startup and liveness failures restart the container.
? An HPA has 4 Pods at 90% average CPU with a target of 60%. How many Pods does it want?
- 5
+ 6
- 8
- 12
! ceil(4 × 90 / 60) = 6.
? What usually happens to a container that uses more memory than its limit?
- It is slowed down, in the same way as with CPU
- It gets more memory if the node has some free
- It is moved to a node with more memory
+ It is killed and then started again
! CPU above the limit is throttled. Memory cannot be throttled, so the process is OOMKilled.
? Two services both need every OrderPaid event from Kafka. How do you set them up?
- The same consumer group and one partition
- The same consumer group and two partitions
+ A different consumer group for each service
- Two topics with half of the events in each
! Each group has its own offsets and receives the full stream. Inside one group the events would be shared out.
? A consumer commits the offset first and then crashes before processing. What is the result?
- The record is processed twice
- Kafka sends the record to a dead letter topic
+ The record is skipped by the group
- The producer sends the record again
! That is at-most-once. Commit after processing to get at-least-once.
? Replication factor is 3, min.insync.replicas is 2 and acks is all. How many of the brokers holding a partition can fail while writes still work?
- 0
+ 1
- 2
- 3
! With one down, two in-sync replicas remain. With two down, writes are refused.
? Which statement about Hystrix is right for a new Spring project?
- It is the default circuit breaker inside Spring Boot itself
- It was renamed to Eureka
- It must be installed before you can use Spring Cloud Gateway
+ It is in maintenance mode, so Resilience4j is preferred
! The Hystrix project itself points new projects to Resilience4j.
? What does a consumer-driven contract test check?
- That the user interface looks the same after a release
- That a provider can handle the expected number of requests
+ That the provider still returns what its consumers rely on
- That every service uses the same version of the database
! The consumer records its expectations, and the provider's build checks them.
? What does a sidecar proxy in a service mesh let you do?
- Join tables from two services in one SQL query without an API
+ Add mTLS, retries and metrics without changing the app code
- Run a service on a node without using any container
- Replace the message broker between services
! All traffic of the Pod passes through the proxy, so these features live outside the application.
? A retry queue has no consumer and a TTL of 60 seconds. Where should its expired messages go?
- To the original topic exchange, with the original routing key
+ Straight back to the one queue whose worker failed
- To the dead queue, so that a person can check them
- To the producer, which must publish the message again
! Through the original exchange, every other bound queue would get a second copy of the message.
? Messages with different TTLs share one RabbitMQ queue. The first has 30 minutes, the second 1 minute. When does the second leave the queue?
- After 1 minute, because each message has its own timer
- Never, because only one TTL per queue is allowed
+ After about 30 minutes, when it reaches the head
- As soon as the first consumer connects
! Expired messages are removed only at the head of the queue, so use one queue per delay.
? A quorum queue has 5 members. How many may fail while it still accepts messages?
- 1
+ 2
- 3
- 4
! It needs a majority: 3 of 5. So two may fail.
? A team moves Payments out of the monolith. When should writes move to the new service?
- First, because writes are rarer than reads
- At the same time as the first copy of the data
- Only after the old table has been deleted
+ After the data is copied, compared and read from the new side
! Reads are easy to route back. Writes change the truth, so they move last.
? You send each request to the old and the new service to compare answers. Which requests are safe to duplicate?
+ Reads that change nothing
- All requests, if the answers are thrown away
- Only POST requests with a small body
- Card charges, because the provider removes them
! A duplicated charge or email has a real effect, even if you ignore the answer.
? Why build the container image only once and use it in every environment?
- Registries refuse a second image with the same size
- It avoids the need for configuration in production
+ Production then runs exactly what was tested
- Images built twice cannot be rolled back
! A second build can pick up another library version. Only the configuration should differ.
? In GitOps, how does a change usually reach the cluster?
- The CI server logs in to the cluster and pushes it
- A developer runs kubectl apply from a laptop
- The registry starts the new image by itself
+ An agent in the cluster pulls the desired state from Git
! The agent also keeps comparing, so manual changes show up as drift.
? A canary gets 300 requests. The old version has 0.1% errors, and the canary shows 0 errors. What can you say?
- The new version is better than the old one
+ Almost nothing yet, because there are too few requests
- The canary is broken and receives no traffic
- The error rate of the new version is exactly 0%
! You expect only 0.3 errors in 300 requests, so 0 is normal even for a somewhat worse version.
? You must keep every trace that contains an error. Which method can do this?
- Head sampling at 1%
- Head sampling at 10% with a longer trace ID
+ Tail sampling, after the spans of the trace have arrived
- No sampling method can look at errors
! Head sampling decides at the start, when nobody knows yet if the request will fail.
? Why is user_id a bad label for a metric?
- Metrics can store only numbers as labels
- It makes the p99 calculation wrong
- The Collector removes labels that contain digits
+ Each user creates new time series, so storage explodes
! Put IDs into traces and logs, where one more value costs little.
? A small company says "our code is a mess, so we need microservices". What is the best answer?
- Yes, separate services force clean code
+ Clean the borders inside the monolith first
- Yes, but only with Kubernetes
- Rewrite everything in another language
! A network between two parts does not repair unclear borders. It makes each wrong call slower and harder to change. Modules with checked borders solve the problem at a lower price.

? One page needs six services, and each answers slowly in 1% of cases. How often does the page meet at least one slow answer?
- In 1% of cases
- In 0.01% of cases
- In half of the cases
+ In about 6% of cases
! The chance that all six are fast is 0.99^6, about 94.1%. So about 5.9% of the pages contain at least one slow call. This is why the slow tail matters more when you split.

? An event with customer version 1 arrives after version 2. What should a service with a copy do?
+ Ignore it, because its version is older
- Save it, because it arrived last
- Ask the user which one is right
- Delete the customer
! Arrival order is not the order of the changes. The owner numbers the changes, and the copy only moves forward. The same rule also handles repeated events.

? Orders should be sorted by customer name, and the names are in another service. Which way does not work well?
- A copy of the names in Orders
- A read model filled by events
+ Load one page of orders, then ask for the names
- A search index with both
! Sorting needs all names before the first page is chosen. Joining after loading a page can only sort these 50 orders. Composition is fine for showing names, not for sorting by them.

? An event field `total` was in rupees and will be in paise. What is the safest change?
- Keep the name and tell all teams in a mail
- Change it at night
- Add a version number and keep the name
+ Add a new field `total_paise`, and remove `total` later
! A changed meaning under the same name gives wrong numbers without any error. With a new name, each reader moves when it is ready, and old readers still get what they expect.

? In consumer-driven contract testing, whose build fails when a provider removes a field that a consumer reads?
- The consumer's build
+ The provider's build
- No build, only a test in production
- The build of the message broker
! The consumer writes down what it needs, and the provider checks its changes against all these files. So the person who makes the change learns about it before the release.
@@qa
? {0-1} Monolith or microservices for a new product?
! Usually a modular monolith: boundaries are still unclear, the team is small, and one database keeps transactions simple. Split a module out when it needs independent scaling, a different release pace or its own team. Clean module boundaries make that split possible.
? {2-3*} How do you keep data consistent across services?
! Use local transactions plus a saga with compensations, publish events through a transactional outbox, and make consumers idempotent. Show users pending states. Add a reconciliation job that compares systems and finds differences. If two things truly need strong consistency, consider keeping them in one service.
? {2-3} How do you query data spread over several services?
! For a few items, API composition: call each service in parallel and join in memory. For lists, filters and reports, build a read model from events (CQRS) or send data to a warehouse. Avoid reading another service's database.
? {2-3} One request is slow across ten services. How do you find the cause?
! Open its distributed trace and look for the longest span and for sequential calls that could be parallel. Then check that service's metrics and logs by trace ID: queries, pool waits, garbage collection, retries. Compare p50 and p99 to see if it affects everyone or only some requests.
? {1-2*} Explain a circuit breaker and how you would configure it.
! It wraps a remote call. It opens when, for example, at least 50% of the last 20 calls fail (and at least 10 calls were made, so that one early error does not open it), waits 30 seconds, then allows a few test calls. Count timeouts as failures, but not 4xx errors. Keep one breaker per dependency, set a fallback, and alert when it opens. Tune the numbers from real traffic.
? {2-3} How do you handle messages that must be processed in order?
! First ask which messages really need order. Usually it is per entity, so partition by order ID and process each partition sequentially. Add a version number to detect old or missing events. Global order means one partition and little throughput.
? {0-1*} What are microservices, and what are their main advantages and disadvantages?
! Microservices split one application into small services. Each one covers a business area, owns its data, and can be deployed alone.

**Advantages**: teams release independently, each service scales by itself, a failure can stay in one area, and teams may choose suitable technology.

**Disadvantages**: calls go over a network that can fail or be slow, data is no longer in one transaction, debugging needs tracing, and you must run many deployments, pipelines and dashboards.

So it is a trade: less waiting between teams, for more operational work. For a small team, a well-structured monolith is often the better choice.
? {0-1*} How do microservices communicate with each other?
! In two ways. **Synchronous**: the caller waits for an answer, using REST or gRPC. It is simple and good when the user needs the result now. But both services must be running, and a slow one slows the caller.

**Asynchronous**: a service puts a message on a broker such as RabbitMQ or Kafka and continues. The other one reads it later. This handles peaks and failures better, but the result comes later, and messages can arrive twice.

Example: checking stock during checkout is synchronous. Sending the confirmation email is asynchronous. I avoid long chains of synchronous calls.
? {0-1*} What is an API gateway, and why use one?
! It is the single entry point in front of the services. The mobile app knows one address, and the gateway sends each request to the right service.

It also handles shared tasks in one place: TLS, checking tokens, rate limiting, logging and sometimes combining several answers into one. Without it, each service must do this again, and clients must know every address.

Risks: it can become a single point of failure, so run several instances. And it can collect business logic, which should stay in the services. Examples are Spring Cloud Gateway, Kong, NGINX and AWS API Gateway.
? {0-1*} What is service discovery, and what does Eureka do?
! Instances start and stop all the time, so their addresses change. Service discovery finds the current healthy ones by name.

Eureka is a registry. Each service registers with its name and address when it starts, and sends a heartbeat, every 30 seconds by default. Callers download the list and keep a local copy. If heartbeats stop, the instance is removed after some time.

With Spring you add the Eureka client and call `http://payments-service/...` through a load-balanced client. In Kubernetes, a Service with a DNS name does the same job, so Eureka is often not needed there.
? {0-1*} What is the difference between Spring Boot and Spring Cloud?
! Spring Boot helps you build **one** application quickly. It configures Spring automatically, includes a web server, and creates a runnable JAR.

Spring Cloud helps **many** applications work together. It provides a config server, service discovery, a gateway, client-side load balancing and circuit breaker support. It is built on top of Spring Boot.

You can use Boot without Cloud, and many teams do. The versions must match: each Spring Cloud release train supports certain Boot versions, so I check the table on the project page before an upgrade.
? {0-1*} What is Spring Boot Actuator used for?
! Actuator adds endpoints that show the state of a running application: `/actuator/health`, `/actuator/metrics`, `/actuator/info` and others. Load balancers and Kubernetes can use the health endpoint. Monitoring tools such as Prometheus can read the metrics.

Only `health` is open over HTTP by default. Others are opened with `management.endpoints.web.exposure.include=health,info`.

Security matters here. `env` can show configuration and `heapdump` contains the memory of the app, including tokens. I expose only what is needed, put the rest on a separate port, and protect it.
? {0-1*} Why are containers used for microservices, and how do they differ from virtual machines?
! A container packs the app with its runtime and libraries, so it runs the same on my laptop, in test and in production. Each service can use its own language and version without conflicts.

A virtual machine includes a complete operating system with its own kernel. Containers share the host's kernel, so they are smaller and start faster, and more of them fit on one server. That suits many small services that scale often.

The trade-off is weaker isolation, because the kernel is shared. In the cloud, containers usually run inside virtual machines, so both are used together.
? {0-1} What is the difference between a Docker image and a container?
! An image is a read-only template: files, libraries and the start command. A container is a running instance of it with a thin writable layer on top. A useful comparison: the image is the class, the container is the object.

`docker build` creates an image. `docker run` creates and starts a container. From one image I can start many containers.

When a container is removed, its writable layer is lost. So data that must survive goes into a **volume** or a database. And I do not repair a running container by hand. I change the Dockerfile and build a new image.
? {0-1*} What do coupling and cohesion mean?
! **Cohesion** is how well the things inside one service belong together. **Coupling** is how much services depend on each other. We want high cohesion and low coupling.

Example of high cohesion: everything about refunds is in Payments. Example of tight coupling: Shipping reads the `orders` table directly. If Orders renames a column, Shipping breaks, although nobody changed it.

A practical test: when a new feature arrives, how many services must change? If the answer is usually one, the boundaries are good. If it is usually four, they are wrong.
? {0-1*} What is Kubernetes, and what does it add to Docker?
! Docker builds images and runs containers on a machine. Kubernetes manages containers across many machines.

You say "I want three copies of orders:1.4". Kubernetes chooses the nodes, starts the containers, replaces those that crash, gives the group one stable name, updates it step by step, and can scale it with the load. If a node dies, it starts the lost Pods somewhere else.

So they are not competitors. You build the image with Docker or a similar tool, and Kubernetes runs it. For one small application, Kubernetes may be more work than it saves.
? {0-1*} Explain Pod, Deployment and Service in Kubernetes.
! A **Pod** is the smallest unit: one container, or a few that must run together and share a network address. Pods are temporary, and each new one gets a new IP.

A **Deployment** says how many Pods should run and with which image. It creates a ReplicaSet, replaces lost Pods, and performs rolling updates and rollbacks.

A **Service** gives a stable name and address to a group of Pods found by label, and spreads traffic over the ready ones.

Together: the Deployment keeps three order Pods alive, and other services call `http://orders` without knowing which Pod answers.
? {1-2} Why should each service have its own database?
! Because a shared database is hidden coupling. If two services use one table, neither can change it alone, one service's heavy query slows the other, and business rules can be bypassed.

With its own database, a service can change its schema, pick a fitting type, and scale by itself. Others use its API or events.

The price: no joins and no single transaction across services. We handle this with API composition, read models, sagas, and by copying needed values such as the product name into the order. To save cost, services can share one server with separate schemas and logins.
? {1-2*} How do you manage configuration for 20 services in three environments?
! The same image runs in all environments, and only the configuration differs. It comes from environment variables, Kubernetes ConfigMaps, or a config server.

With Spring Cloud Config, a server reads files from Git, such as `orders-prod.yml`. Every change has a history and can be reviewed. Services load settings at startup. They can reload some of them with a refresh, but a rolling restart is simpler and more predictable.

Secrets are separate: in Vault, a cloud secret manager or an encrypted store. I also validate settings at startup, so a missing value stops the new version immediately, instead of failing at the first customer request.
? {1-2*} What is the difference between client-side and server-side load balancing?
! With **server-side** balancing, the caller sends the request to one address, and a load balancer chooses the instance. Examples are NGINX, a cloud load balancer or a Kubernetes Service. The caller stays simple and any language works.

With **client-side** balancing, the caller has the list of instances, often from Eureka, and chooses by itself. Spring Cloud LoadBalancer does this. It saves one network hop, but every service needs the library.

Older material names Ribbon here. It was removed from Spring Cloud and replaced by Spring Cloud LoadBalancer.
? {1-2*} What is the difference between liveness and readiness probes?
! **Liveness** asks "is this container stuck?" If it keeps failing, Kubernetes restarts the container. **Readiness** asks "can it serve requests now?" If it fails, the Pod gets no traffic from the Service, but it is not restarted. When it passes again, traffic returns.

Example: while the app loads its cache, it is alive but not ready.

The big mistake is checking the database in the liveness probe. If the database has a short problem, all Pods restart together and make it worse. For slow starts I add a **startup probe**, which holds the other two back until the app is up.
? {1-2*} What are ConfigMaps and Secrets?
! Both keep settings outside the image. A **ConfigMap** holds normal values, such as a log level or URL. A **Secret** holds sensitive values, such as a password. Pods read them as environment variables or as mounted files.

A Secret is not automatically safe. Its values are only Base64 encoded, and anyone allowed to read it can decode it. So: limit access with RBAC, turn on encryption at rest, do not commit it to Git, and consider an external secret manager.

One detail worth knowing: mounted files are normally updated after a change, with some delay. Environment variables are fixed until the container restarts.
? {1-2*} A Pod is in CrashLoopBackOff. What do you do?
! It means the container starts, exits, and Kubernetes waits longer each time before trying again. I look in this order:

1. `kubectl describe pod <name>`: events, exit code, and the last state.
2. `kubectl logs <name> --previous`: the output of the container that crashed.
3. `kubectl rollout history deployment/<name>`: what changed recently.

Common causes: a missing environment variable, a wrong database address, a liveness probe that is too strict for a slow start, too little memory (`OOMKilled`, exit code 137), or a start command that ends at once.

If it began with the new release, I run `kubectl rollout undo` first and look for the cause after that.
? {1-2*} A Java service keeps getting OOMKilled. How do you find out why?
! The container used more memory than its limit, so the kernel killed it. First question: is the limit too low, or is there a leak? The memory graph helps. A flat line near the limit means it is too low. A line that grows for hours until each kill suggests a leak.

In Java, total memory is more than the heap: there are also thread stacks, metaspace and direct buffers. If the heap maximum is equal to the container limit, a kill is likely. I set `-XX:MaxRAMPercentage` to about 70 to 75 and leave room.

For a leak I take a heap dump and look for collections that only grow, such as a cache without a size limit.
? {1-2*} What does idempotent mean, and how do you make a consumer idempotent?
! Idempotent means that handling the same request or message twice has the same effect as handling it once. Brokers usually deliver at least once, so duplicates will come.

Three ways:

- **Store the ID**: insert `event_id` into a table with a unique key, in the same transaction as the change. If it already exists, skip.
- **Set, do not add**: `status = 'PAID'` is safe to repeat. `balance = balance + 100` is not.
- **Check the state**: update only `WHERE status = 'PENDING'`.

For outside effects such as charging a card, I send an idempotency key to that provider, because my database transaction cannot cover it.
? {1-2*} What is contract testing, and what does Pact do?
! It checks that two services still understand each other, without running both together.

With consumer-driven contracts, the **consumer** writes a test: "when I call `GET /orders/42`, I need `id` and `status`". Pact runs this against a mock and saves the expectation as a contract file. The **provider's** build then replays the contract against the real provider. If someone renames `status`, the provider's build fails before release.

It checks only the fields a consumer really uses, so the provider can change the rest. It does not check business logic, so unit and integration tests are still needed.
? {1-2*} How do you test a system of microservices?
! I follow the test pyramid: many fast tests at the bottom, few slow ones at the top.

| Level | Example |
|---|---|
| Unit | The discount rule, no network |
| Integration | The repository with a real PostgreSQL in Testcontainers |
| Component | The whole service, with its neighbours faked |
| Contract | The agreement between two services |
| End to end | Login, order and pay, only the key paths |

End-to-end tests are slow and can fail for reasons that have nothing to do with the change, so I keep only a few. After a release, monitoring, canary traffic and automated checks of key journeys continue the testing in production.
? {1-2*} What is distributed tracing, and how does the trace ID travel?
! It shows the path of one request across all services. The first service creates a **trace ID**. Each piece of work is a **span** with a start, a duration and a parent. The ID moves to the next service in the HTTP header `traceparent`:

```
traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01
```

The parts are version, trace ID, parent span ID and flags. Every service sends its spans to a tool such as Jaeger or Zipkin, which draws a timeline.

For Kafka, put the value into the record headers, or the trace ends there. In Spring Boot 3 and later, Micrometer Tracing can do this, but you must turn observation on for the Kafka template and the listener. Spring Boot records 10% of requests by default, so not every request has a trace.
? {1-2*} How do you release a new version without downtime?
! With a **rolling update**, new instances start, pass their readiness check, and then old ones stop. **Blue-green** prepares a full second environment and switches all traffic. **Canary** sends a small share first and grows it while errors and latency look good.

The tool is only half of it. Old and new versions run together, so:

- Database changes must work with both. Add a column first, use it, and remove the old one in a later release.
- The app must finish open requests after the stop signal.
- Readiness checks must be honest.

I also decide the rollback plan before the release. Feature flags let me turn a feature off without a new deployment.
? {1-2*} What does Conway's law say, and why does it matter here?
! It says that organisations design systems that copy their own communication structure. If the database team, backend team and front-end team are separate, you often get layers, and every feature needs all three teams.

For microservices, this means service boundaries and team boundaries should match. One team should own a service completely: code, database, deployment and support. A service shared by three teams becomes slow to change.

The idea also works in reverse. You first form teams around business areas, and the architecture then follows. It also warns against 30 services for a team of five.
? {1-2} Shipping and Email both need the same Kafka event, but only one gets it. What is wrong?
! Most likely both services use the same `group.id`. In one consumer group, each partition is read by only one member, so the events are **shared out** between the two services instead of copied to both.

The fix is a separate group for each service: `shipping-service` and `email-service`. Each group has its own offsets and reads everything. Several instances of the *same* service keep the same group, because there we do want to share the work.

One more point: a new group starts where `auto.offset.reset` says, and that is `latest` by default. So it does not see older events unless I set `earliest`.
? {2-3*} What is Domain-Driven Design, and how does a bounded context help you split a system?
! DDD means building the software around the business and its language. A **bounded context** is an area where each word has one clear meaning. "Product" in Catalog has a description and pictures. In Shipping it has weight and size.

To split a system, I talk with business people, list the events ("order placed", "parcel sent"), group them, and look for places where the language changes. Those are good borders. A context can be one service, but it can also stay a module.

An **aggregate** is the group of objects changed in one transaction, such as an order with its lines. An aggregate should not be split across two services.
? {2-3*} What goes wrong when teams move from a monolith to microservices?
! The mistakes I would look for:

1. **Rewriting everything at once.** Replace one capability at a time behind a proxy instead.
2. **Splitting code but not data.** A shared database keeps everything coupled.
3. **Splitting too small or by technical layer**, so each feature changes five services.
4. **No platform first.** Without CI/CD, central logs, tracing and monitoring, ten services cannot be run safely.
5. **Ignoring network failure.** A method call became a remote call, but has no timeout.
6. **No clear reason.** If release speed or scaling is not a problem, the cost brings nothing.

I also plan the data move carefully: copy, keep in sync, compare, switch reads, then switch writes.
? {2-3*} What is eventual consistency, and how do you explain it to a user who cannot see a new order?
! It means that copies of the data may differ for a short time, but become equal if no new changes arrive. In microservices it appears when an event updates another service's read model.

Example: the user places an order, and the "My orders" page reads from a model that is 2 seconds behind. The order looks lost, so they order again.

Solutions: show the new order directly from the response of the POST, read the user's own recent orders from the Orders service, or show "processing". I also measure the delay and alert when it grows.

For money and the last item in stock, I decide in one service with a local transaction.
? {2-3} A consumer charges a card and crashes before it commits the offset. What happens?
! After the crash the partition moves to another consumer. It starts from the last committed offset, so it reads the same message and may charge the card **again**.

A table of processed IDs alone is not enough. The charge happens at an external provider, outside my transaction. There is always a moment between "charged" and "saved".

So I use a key that is the same for each attempt, such as `payment-ord_42`, as the idempotency key at the provider. The second call then returns the first result. I save the attempt as `STARTED` before the call and as `DONE` after it. A regular job checks payments that stay in `STARTED` by asking the provider.
? {2-3} Kafka consumer lag keeps growing. What do you check?
! First, is it all partitions or only one?

**All partitions**: consumers are slower than producers. Has traffic increased? Is each message slower, because of a database or an API call? I improve the slow part, write in batches, or add consumers. More consumers help only up to the number of partitions.

**One partition**: maybe a message that always fails and is retried forever, or a **hot key**, such as one very large customer. Move the bad message to a dead letter topic, or choose a better key.

I also look for constant rebalances. They can happen when processing takes longer than `max.poll.interval.ms`. After the fix I calculate the catch-up time from the spare capacity.
? {2-3} How do you change an event's format when five services read it?
! I treat the event as a public API. Adding an optional field is safe if consumers ignore unknown fields. Removing, renaming or changing a type is not.

A schema registry with Avro, Protobuf or JSON Schema can refuse incompatible versions before they are published. With **backward** compatibility, new consumers can read old events. This matters in Kafka because old events stay in the log and may be replayed.

For a breaking change, I publish `OrderPaid` v2 next to v1, for example on a new topic, move the consumers one by one, and then stop v1. I also need to know who the consumers are, so I keep a list of owners.
? {2-3} When would you add a service mesh, and when not?
! A mesh moves network concerns out of the code. A proxy handles all traffic of a service and gives mTLS, retries, timeouts, traffic splitting and the same metrics for every language.

I would consider it with many services in several languages, a rule that all internal traffic must be encrypted, or a need for fine canary control.

I would not add it for five services in one language. A library such as Resilience4j is simpler. A mesh needs extra CPU and memory, adds delay per hop, and somebody must operate it.

One danger: retries in both the mesh and the application multiply. Decide on one place.
? {2-3} An old project uses Hystrix, Ribbon, Zuul and Sleuth. What do you tell the team?
! These names are still in many tutorials, but they block upgrades. Hystrix is in maintenance mode. Ribbon and Zuul 1 are no longer in current Spring Cloud. Sleuth does not support Spring Boot 3.

| Old | New |
|---|---|
| Hystrix | Resilience4j |
| Ribbon | Spring Cloud LoadBalancer |
| Zuul | Spring Cloud Gateway |
| Sleuth | Micrometer Tracing |

I would not change all at once. First add tests around timeouts and fallbacks. Then replace Hystrix, Ribbon and Zuul one per release while still on Boot 2. Sleuth goes last, together with the move to Boot 3 and a matching Spring Cloud version. Eureka can stay, because it is still supported.
? {2-3} One slow service makes the whole site slow. Explain why, and fix it.
! Say Recommendations now takes 30 seconds. Each product page waits for it and holds a thread. With 200 threads and 50 product page requests per second, all threads are busy after about 4 seconds. Now even pages that do not need recommendations wait. This is a **cascading failure**.

Right now: turn the feature off with a flag, or roll back that service.

Then fix the caller:

1. A timeout of, for example, 300 ms on this call.
2. A circuit breaker, so we stop calling when it is unhealthy.
3. A bulkhead: at most 20 threads for recommendations.
4. A fallback: show popular products or nothing.

Finally, test it by adding delay on purpose in a test environment.

```graph
node Users 0 0.5 user
node Product page 1 0.5
node Cart 2 0
node Recommend 2 1 bad
Users -> Product page
Product page -> Cart: never reached
Product page -> Recommend: 200 threads wait
```
? {2-3} How do you secure communication between services?
! I do not trust a request only because it comes from the internal network.

- **Service identity**: mTLS, where both sides show a certificate, or signed tokens from the client credentials grant.
- **User identity**: pass on the user's token, or exchange it for one meant for the next service, so that service can check permissions itself.
- **Least privilege**: Email may read events, but may not call `POST /refunds`. Kubernetes NetworkPolicies limit who can connect at all, if the cluster's network plugin supports them.
- **Secrets**: from a secret manager, short-lived and rotated.
- **Images**: scanned, updated, and not running as root.

A common gap is an internal admin endpoint without any authentication, "because nobody outside can reach it".
? {0-1} What is a distributed monolith, and how do you recognise one?
! It is a system that is split into services but still behaves like one block. You pay the price of the network and get no independence.

Signs: services must be released together, they share database tables, one user click needs a long chain of calls, or a shared library must be updated everywhere at once.

The test I use: "Can I release this service on a Tuesday without telling anyone?" If not, I look for the reason. Often the repair is to merge two services, or to move data to the service that really owns it.
? {1-2} Choreography or orchestration: which do you choose for an order process?
! In choreography, each service reacts to events. It is loosely coupled and good for two or three steps. But nobody can answer "where is order 42 now?" without looking at several services.

In orchestration, one coordinator sends commands and stores the state. The flow is visible in one place, and timeouts and compensations are easier. The risk is that it collects business logic that belongs in the services.

For order, stock, payment and shipping with refunds, I choose orchestration. For "send an email after payment", an event is enough. Many systems use both.
? {1-2} Why not use two-phase commit instead of a saga?
! In the first phase every database promises that it can commit, and keeps its locks. In the second phase the coordinator says commit. If the coordinator dies between the phases, the databases wait with their locks held, and other users wait too.

There are more reasons. Every participant must be available at the same moment, it adds round trips, and many brokers, NoSQL databases and outside APIs such as card providers do not take part in it.

A saga holds only short local transactions. The price is that others can see the state in the middle. 2PC still makes sense inside one product, for example within a distributed SQL database.
? {1-2} Which errors do you retry, and which not?
! I retry errors that can go away by themselves: connection refused, a timeout, 503, and 429 after the time in `Retry-After`. I do not retry 400, 401, 403, 404 or 422. The same request will fail again.

A timeout needs care, because the first call may have worked. I retry only if the operation is idempotent: a GET, a PUT, or a POST with an idempotency key.

I limit it to one or two tries, use exponential backoff with jitter, and stop when the total time budget is used up. If a dependency is down for longer, the circuit breaker takes over.
? {1-2} You scaled a gRPC service from 1 to 5 Pods, but one Pod still does all the work. Why?
! A Kubernetes Service picks a Pod when a **connection** is opened. gRPC uses HTTP/2, which keeps one connection open and sends all calls through it. So existing clients stay with the old Pod.

With HTTP/1.1 and many short connections this problem is much smaller, so it often appears after a move from REST to gRPC.

Fixes: use a headless Service, so that the client gets all Pod addresses and balances per call. Or use a service mesh or an L7 proxy that understands HTTP/2. A maximum connection age on the server also helps, because clients connect again from time to time.
? {1-2} How do you choose a timeout value?
! I start with two numbers: how long the user can wait, and how fast the dependency normally is. Suppose checkout has a budget of 2 seconds and Payments has a p99 of 400 ms. Then a timeout of about 700 ms allows one retry inside the budget.

Below the p99, I would cut off healthy requests. Far above it, threads wait for nothing.

I set the **connection** timeout separately and shorter, because opening a connection inside a data centre is fast. Then I watch the timeout rate. The default of many HTTP clients is very long or unlimited, so I always set it myself.
? {1-2} When would you choose RabbitMQ and when Kafka?
! RabbitMQ is a broker for **tasks**. A message goes to a queue, one worker does the job, and the message is deleted. It has flexible routing, retry per message, priorities and delays.

Kafka is a log for **events**. Records stay for a set time, several groups read them independently, and a new service can read old events. Order is kept per partition, and the throughput is very high.

Resizing images or sending emails: RabbitMQ. Order events for shipping, analytics and search: Kafka. If the team already runs one of them well and the load is normal, I would use that one.
? {2-3} An outbox relay publishes events, but consumers sometimes see `OrderCancelled` before `OrderPaid`. Why?
! I check three places.

1. **The key.** If the events have no key, or different keys, they go to different partitions. All events of one order need the order ID as the key.
2. **The relay.** Two relays running in parallel can each take one event of the same order and publish in the wrong order. Use one active relay, or give each relay fixed order IDs.
3. **Retries.** If the consumer moves `OrderPaid` to a retry topic, the later event overtakes it.

As protection, I put a version number per order into the event. The consumer ignores an older version and can wait or ask when it sees a gap.
? {2-3} Orders needs the customer's address for every order. Call the Customers service, or keep a copy?
! A call gives the newest data, but Orders now depends on Customers being up and fast. A copy, updated by events, keeps Orders working alone, but it can be a little old and somebody must maintain it.

For an order, I would copy the address into the order at the moment of purchase. That is not only for speed. It is a fact: this parcel goes to the address the customer confirmed, even if she moves next week.

For a list of 50 orders with customer names, I use one batch call or a local read model, never 50 single calls.
? {2-3} CPU use of a Pod looks low, but its p99 latency is bad. Can Kubernetes be the reason?
! Yes, CPU **throttling**. On Linux the limit is applied in short periods, normally 100 ms. With a limit of 1 CPU, the container may use 100 ms of CPU time per period. Four busy threads use that up in 25 ms, and then all wait for 75 ms.

```timeline
unit ms
4 threads: 0-25 run; 25-100! paused; 100-125 run; 125-200! paused
```

The average over a minute can still look low if the work comes in short bursts. I check the throttling metric, `container_cpu_cfs_throttled_periods_total`.

Fixes: raise or remove the CPU limit but keep the request, or use fewer threads. I also check garbage collection and pool waits, because they look similar.
? {1-2} An outside API is down for ten minutes. How do you retry messages in RabbitMQ without blocking the others?
! I do not requeue at once, because the message would fail thousands of times. The worker rejects it without requeue, and it goes to a **retry queue** that has a TTL and no consumer. After the time, it returns to the work queue. Other messages continue in the meantime.

For growing delays I use one queue per delay, such as 1, 5 and 30 minutes, because messages expire only at the head of a queue. After the last try, the message goes to a dead queue with an alert.

In RabbitMQ 4.3 and later, quorum queues can delay retries by themselves, so I would check the version first. If **every** message fails, I pause the worker instead, because then the problem is the API and not the message.
? {1-2} What is the difference between `ack`, `nack` and `reject` in RabbitMQ?
! `ack` says "done", and the broker deletes the message. `reject` says "I could not process this one message". `nack` says the same, but can cover several messages at once.

Both `reject` and `nack` have a `requeue` flag. With `true` the message returns to the queue. With `false` it goes to the dead letter exchange, or it is deleted if there is none. That last case surprises people.

A detail for quorum queues since version 4.3: a `reject` counts towards the delivery limit, a `nack` with requeue does not. So a loop with `nack` never stops by itself.
? {2-3} How do you move a table with 40 million rows from the monolith to a new service without downtime?
! At each moment one side is the truth, and I can go back until the last step.

1. New changes flow to the new database through events or CDC.
2. A backfill copies old rows in ID order, slowly. At 2,000 rows per second that is about 5.6 hours. It never overwrites a newer row.
3. I compare both sides: counts, random samples, and real reads sent to both.
4. Reads move, 1% first. Then writes move, and events now flow in the **other** direction, so that the old side stays usable.
5. After some quiet weeks I delete the old table and the sync.

Before all this, I look for hidden writers such as nightly jobs and support scripts.
? {0-1} What is CI/CD?
! **CI**, continuous integration, means that developers merge small changes often, and each one is built and tested automatically. A mistake is found in minutes, while the author still remembers the change.

**CD** has two meanings. With continuous **delivery**, every good build is ready for production, and a person presses the button. With continuous **deployment**, it goes live without a button.

A typical pipeline: compile, unit tests, tests with a real database, build one image, deploy it to a test environment, then to production step by step. For microservices this matters more, because ten services mean ten times as many releases.
? {1-2} What is GitOps, and how is it different from a normal pipeline?
! In both cases a pipeline builds and tests the image. The difference is the last step. Normally the CI server has access to the cluster and pushes the change. With GitOps, the desired state is in a Git repository, and an agent such as Argo CD or Flux inside the cluster pulls it and keeps the cluster equal to it.

I get a full history, a review for each production change, rollback with `git revert`, and a warning when somebody changes the cluster by hand. The CI server needs no cluster password.

The price is one more repository and tool. Secrets must not be in Git as plain text. And a `git revert` does not undo a database change.
? {1-2} How do you develop and test one service locally when it depends on ten others?
! I run my service and its own database for real, because SQL and locks behave differently in a fake. Compose or Testcontainers starts them.

The other services become small fake HTTP servers with prepared answers. I test three cases for each: success, an error, and no answer at all. The third shows whether I have a timeout.

A fake can be out of date, so contract tests check it against the real provider in the pipeline. For the few cases that need everything, I use a shared test environment. Some teams connect the local service to a remote cluster, which is useful for debugging but not for each test run.
? {2-3} Your trace shows a gap of two seconds in which no span is active. What could it be?
! The service did something that has no span, or it was waiting. My list:

- Waiting for a connection from the database or HTTP pool
- Waiting for a free thread, a lock or a rate limiter
- Garbage collection or CPU throttling, which stops everything
- Heavy work in our own code, such as building a large JSON
- A call through a library that is not instrumented

I compare with the metrics of the same Pod at that time: pool usage, GC pauses, throttling. Then I add a span around the suspicious part, so that the next trace answers the question. If the gap is between two services, I also think of clock differences between machines.
? {2-3} How does one service prove its identity to another, and what exactly is checked?
! There are two common ways.

**mTLS**: both sides show a certificate during the TLS handshake. The receiver checks that a trusted internal authority signed it, that it is still valid, and which service name it contains. A service mesh can issue and renew the certificates.

**Signed token**: Orders gets a short-lived JWT from the identity server with the client credentials grant. Payments checks the signature, the issuer, the expiry and the **audience**. Without the audience check, a token made for Email would also work at Payments.

This is only authentication. Then Payments needs a rule: Orders may create charges, Reports may only read. A shared API key for all services is weak, because nobody can tell who called, and changing it affects everybody.
? {1-2} What is a modular monolith, and when would you choose it?
! It is one program with strict modules. Each one has a small public interface and its own tables, and a test in the build checks that nobody goes around the border. I get clear ownership without network calls, sagas and many pipelines.

I choose it for one to a few teams. I take a part out when it needs its own releases, its own scaling or a stricter protection.
? {2-3} A report needs data from six services. Where do you run it?
! Not on their databases. The services publish events or a nightly export, and these go to a data warehouse. The report runs there. It is some minutes or hours old, which is fine for a report.

For a page that users see, I build a read model with just its columns. I would not let the reporting tool read the tables of the services, because then no team can change its tables.
? {2-3} How do you first fill a local copy of another service's data, while changes keep coming?
! I start listening to the change events first. Then I load all records through a bulk API. Both write with the same rule: insert, or update only if the version is higher. So it does not matter whether the event or the bulk record comes first.

Afterwards a nightly job compares counts and checksums with the owner, because sooner or later an event is lost.
? {1-2} What is the difference between backward and forward compatible?
! Backward: a new reader understands old messages. I need it when old events are still in the topic. Forward: an old reader understands new messages. I need it when the sender is released before the readers.

Adding an optional field with a default is both. Renaming a field is neither.
? {2-3} Your provider tests are green, but a deployment still breaks a consumer. How can contract tests be used wrongly?
! The provider was checked against the newest consumer version, but production runs an older one. I must verify against the versions that are deployed now, for example with Pact's `can-i-deploy`.

Other reasons: a consumer without a contract, or a contract written by hand that does not match the code. And a contract checks the form, not whether the numbers are right.
@@sources
- Microservices Interview Questions, GeeksforGeeks | https://www.geeksforgeeks.org/system-design/microservices-interview-questions/
- Microservices Interview Questions, Simplilearn | https://www.simplilearn.com/microservices-interview-questions-article
- Microservices Interview Questions, Hackr.io | https://hackr.io/blog/microservices-interview-questions
- 29 Top Microservice Interview Questions, DEV Community | https://dev.to/testmuai/29-top-microservice-interview-questions-for-2024-4boe
- Top 50 Kubernetes Interview Questions, roadmap.sh | https://roadmap.sh/questions/kubernetes
- Kubernetes Interview Questions, Hyring | https://hyring.com/jobseeker-toolkit/interview-questions/technical/kubernetes
- Spring Cloud project page, spring.io | https://spring.io/projects/spring-cloud
- Spring Cloud Netflix reference, spring.io | https://docs.spring.io/spring-cloud-netflix/reference/spring-cloud-netflix.html
- Spring Cloud Config client, spring.io | https://docs.spring.io/spring-cloud-config/reference/client.html
- Spring Cloud OpenFeign reference, spring.io | https://docs.spring.io/spring-cloud-openfeign/reference/
- Spring Cloud Sleuth repository, GitHub | https://github.com/spring-cloud/spring-cloud-sleuth
- Spring REST clients, spring.io | https://docs.spring.io/spring-framework/reference/integration/rest-clients.html
- Spring Boot Actuator endpoints, spring.io | https://docs.spring.io/spring-boot/reference/actuator/endpoints.html
- Spring Boot tracing, spring.io | https://docs.spring.io/spring-boot/reference/actuator/tracing.html
- Hystrix repository, GitHub | https://github.com/Netflix/Hystrix
- Resilience4j with Spring Boot, Resilience4j docs | https://resilience4j.readme.io/docs/getting-started-3
- Liveness, readiness and startup probes, kubernetes.io | https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/
- Horizontal Pod Autoscaling, kubernetes.io | https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/
- Ingress, kubernetes.io | https://kubernetes.io/docs/concepts/services-networking/ingress/
- Multi-stage builds, Docker docs | https://docs.docker.com/get-started/docker-concepts/building-images/multi-stage-builds/
- Kafka producer configuration, Apache Kafka | https://kafka.apache.org/41/configuration/producer-configs/
- Kafka consumer configuration, Apache Kafka | https://kafka.apache.org/41/configuration/consumer-configs/
- Kafka topic configuration, Apache Kafka | https://kafka.apache.org/41/configuration/topic-configs/
- Istio data plane modes, istio.io | https://istio.io/latest/docs/overview/dataplane-modes/
- The Twelve-Factor App, 12factor.net | https://12factor.net/
- Kafka 4.2.0 release announcement, Apache Kafka | https://kafka.apache.org/blog/2026/02/17/apache-kafka-4.2.0-release-announcement/
- Ingress NGINX retirement, kubernetes.io | https://kubernetes.io/blog/2025/11/11/ingress-nginx-retirement/
- Quorum queues, RabbitMQ documentation | https://www.rabbitmq.com/docs/quorum-queues
- Dead letter exchanges, RabbitMQ documentation | https://www.rabbitmq.com/docs/dlx
- Time-to-live and expiration, RabbitMQ documentation | https://www.rabbitmq.com/docs/ttl
- Strangler Fig Application, Martin Fowler | https://martinfowler.com/bliki/StranglerFigApplication.html
- GitOps principles, OpenGitOps | https://opengitops.dev/
- OpenTelemetry Collector, opentelemetry.io | https://opentelemetry.io/docs/collector/
- Sampling, opentelemetry.io | https://opentelemetry.io/docs/concepts/sampling/
- JavaScript zero-code instrumentation, opentelemetry.io | https://opentelemetry.io/docs/zero-code/js/
- Microservice premium, Martin Fowler | https://martinfowler.com/bliki/MicroservicePremium.html
- Prime Video: from serverless to one process, InfoQ | https://infoq.com/news/2023/05/prime-ec2-ecs-saves-costs
- Schema evolution and compatibility, Confluent docs | https://docs.confluent.io/platform/current/schema-registry/fundamentals/schema-evolution.html
- Can I deploy, Pact docs | https://docs.pact.io/can_i_deploy
- Changes to GitHub events API payloads | https://blog.github.com/changelog/2025-08-08-upcoming-changes-to-github-events-api-payloads/
