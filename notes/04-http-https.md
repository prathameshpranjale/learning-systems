# HTTP, HTTPS and TLS
> HTTP versions, caching, the TLS handshake, certificates and web security basics.
@@lesson HTTP essentials
HTTP is a **stateless** request and response protocol. The server keeps no memory between requests. So each request must say again who you are, with a cookie or a token.

## Methods
| Method | Safe | Idempotent | Use |
|---|---|---|---|
| GET | Yes | Yes | Read |
| HEAD | Yes | Yes | Headers only |
| PUT | No | Yes | Replace the whole resource |
| DELETE | No | Yes | Remove |
| POST | No | **No** | Create, or run an action |
| PATCH | No | Not guaranteed | Partial update |

**Safe** means no intended change. **Idempotent** means that repeating the request leaves the server in the same state as sending it once. The response may differ: a second DELETE can return 404 and still be idempotent.

Why this matters: when no answer comes in time (a timeout), the client cannot know whether the work was done. Is it safe to send the request again?

```seq
Client -> Server: POST /orders
note: The server creates order 1, but the reply is lost
Client -> Server: POST /orders again
Server --> Client: 201, order 2 (a duplicate!)
Client -> Server: PUT /users/5, city = Pune
note: The reply is lost again
Client -> Server: PUT /users/5, city = Pune
Server --> Client: 200, still one user in Pune
```

A client or proxy may repeat an idempotent request by itself. For a POST you need an **idempotency key**, so that the server can recognise the repeat.

## Status codes to know
| Code | Meaning | Note |
|---|---|---|
| 200, 201, 202, 204 | OK, Created, Accepted, No Content | 202 for async work |
| 301, 308 | Permanent redirect | 308 keeps the method |
| 302, 307 | Temporary redirect | 307 keeps the method |
| 304 | Not Modified | Use your cached copy |
| 400, 422 | Bad request, validation failed | |
| 401, 403 | Not authenticated, not allowed | 401 really means "who are you?" |
| 404, 409, 410 | Not found, conflict, gone | |
| 429 | Too many requests | Send `Retry-After` |
| 500, 502, 503, 504 | Server, bad gateway, unavailable, gateway timeout | |

## Versions
A **stream** is one request with its answer on a shared connection. A **frame** is one small piece of it. HPACK and QPACK replace repeated headers with short numbers.

| | HTTP/1.1 | HTTP/2 | HTTP/3 |
|---|---|---|---|
| Transport | TCP | TCP | QUIC over UDP |
| Format | Text | Binary frames | Binary frames |
| Parallel requests | Several connections | Many streams on one connection | Many independent streams |
| Header compression | No | HPACK | QPACK |
| Loss blocks everything? | Per connection | **Yes**, at TCP level | No, only that stream |

Three files on **one** connection. Each needs 100 ms on the server:

```timeline
unit ms
HTTP/1.1 file A: 0-100 A
HTTP/1.1 file B: 0-100! waits; 100-200 B
HTTP/1.1 file C: 0-200! waits; 200-300 C
HTTP/2 file A: 0-100 A
HTTP/2 file B: 0-100 B
HTTP/2 file C: 0-100 C
```

Browsers hide this HTTP/1.1 limit by opening about six connections per host. HTTP/2 does not need that.

```real
Where: A UPI-style payment app sends `POST /payments` from a phone in a lift. The request reaches the server, the money moves, and then the signal is lost before the answer arrives. The phone shows "something went wrong".
Problem: The customer taps again and pays twice. Support sees two correct payments a few seconds apart, and nothing in the log looks like an error.
Fix: The app creates one idempotency key per payment and sends the same key with every retry. The server stores the key with the result under a unique constraint and returns the saved answer for a repeat.
Problem: The API answers `200` with `{"error": "no balance"}`. Dashboards stay green while payments fail. Clients and caches also believe that the call was successful, so nobody is warned until customers complain.
Fix: Use a 4xx code for a problem the client must solve and a 5xx code for a server fault, and put the details in the body.
Story: Stripe explained this design in 2017. A call can fail before it arrives, in the middle, or after success when only the answer is lost. Clients send an `Idempotency-Key` header, so that a repeated charge runs once. | https://stripe.com/blog/idempotency
```

@@lesson Caching with HTTP headers
There are two separate questions: *may I use my copy without asking?* (freshness) and *is my old copy still good?* (validation). Example: for one hour the browser shows its copy of a picture without a request. After that it asks, "I have version v7. Is it still right?"

What a browser or a CDN (a network of cache servers near the users) stores, and how it decides on a hit or a miss, is in the caching topic: "HTTP caching from the inside" and "CDN caches: keys, purging and private data".

## Freshness: Cache-Control
| Directive | Meaning |
|---|---|
| `max-age=3600` | Fresh for one hour |
| `s-maxage=600` | Same, for shared caches such as CDNs |
| `no-cache` | May store, but **must revalidate** before use |
| `no-store` | Do not store at all |
| `private` | Only the browser may store it |
| `immutable` | Will not change while it is fresh, so do not revalidate, even on a page reload |
| `stale-while-revalidate=30` | Serve stale briefly while refreshing in the background |

`no-cache` does not mean "do not cache". That is `no-store`. Interviewers like this one.

This is the decision that a cache makes for every request:

```graph
node Request 0 0 user
node Stored? 1 0
node Fresh? 2 0
node Use copy 3 0 store
node Fetch it 1 1
node Ask server 2 1
node Store new 3 1
Request -> Stored?
Stored? -> Fresh?: yes
Stored? -> Fetch it: no
Fresh? -> Use copy: yes
Fresh? -> Ask server: no
Ask server -> Use copy: 304
Ask server -> Store new: 200
```

And this is the life of a copy with `max-age=60, stale-while-revalidate=30`:

```timeline
unit s
Cached copy: 0-60 fresh, used at once; 60-90 stale, used; 90-120! must ask first
```

Between second 60 and 90 the user still gets a fast answer, and the cache fetches a new copy in the background. The last part of the picture is reached only if nobody asks in this time.

If the server sends no `Cache-Control` and no `Expires`, a cache may **guess** a lifetime, often from `Last-Modified`. So always send the header, even when the answer is "do not store".

## Validation: ETag
An **ETag** is a short label for one version of a page. If the label is still right, the server does not send the body again:

```seq
Browser -> Server: GET /profile
Server --> Browser: 200, ETag "v7", body
note: Later, the copy is stale
Browser -> Server: GET /profile, If-None-Match "v7"
Server --> Browser: 304 Not Modified, no body
```

ETags also prevent **lost updates**: send `If-Match: "v7"` with a PUT, and the server returns 412 if someone changed it first.

```seq
Asha -> Server: GET /page/1
Server --> Asha: 200, ETag "v7"
Ravi -> Server: GET /page/1
Server --> Ravi: 200, ETag "v7"
Ravi -> Server: PUT, If-Match "v7"
Server --> Ravi: 200, new ETag "v8"
Asha -> Server: PUT, If-Match "v7"
Server --> Asha: 412, read the page again
```

Without `If-Match`, Asha would silently delete Ravi's change.

There is an older pair for validation: `Last-Modified` in the response and `If-Modified-Since` in the request. It works with a date in whole seconds, so two changes in one second look the same. If a request has both, `If-None-Match` wins.

## A good default
- Hashed assets (`app.3f9c.js`): `public, max-age=31536000, immutable`
- HTML: `no-cache`, so users pick up new asset names at once
- Personal API data: `private, no-cache` or `no-store`

> Dangerous mistake: a CDN caching a personalised response. User B then sees user A's data. Mark it `private`. And use `Vary` when a response depends on a request header: `Vary: Accept-Language` makes the cache keep one copy for each language.

```seq
User A -> CDN: GET /account
CDN -> Origin: GET /account, cookie of A
Origin --> CDN: data of A, marked public
CDN --> User A: data of A
User B -> CDN: GET /account
CDN --> User B: data of A, from the cache!
```

```real
Where: An online shop shows the same product page to thousands of people. The CDN answers most requests, and the server creates the page about once a minute. The basket and the account page must never be shared like this.
Problem: After a price change, some customers still see the old price for an hour, and support cannot explain why only some of them do. The answer depends on which CDN location they reach.
Fix: Give the price a short shared lifetime, such as `s-maxage=60`, and purge the CDN when a price changes. Always check the price again on the server at checkout.
Problem: To survive a traffic peak, someone sets "cache everything" at the CDN, and private pages are stored too. The site is fast again, but the next visitor may see the account of the last one.
Fix: Send `private, no-store` on every page for logged-in users, and test with two accounts after each change of the cache rules. Automate this test, because it is easy to forget.
Story: On 25 December 2015 Steam was under attack and put new caching rules in place. The rules wrongly stored pages of logged-in users. For about 90 minutes, pages requested by about 34,000 users could be shown to others, some with billing addresses. | https://store.steampowered.com/news/19852/
```

@@lesson How TLS works
HTTPS is HTTP over TLS. It provides three things:

1. **Confidentiality**: others cannot read the data.
2. **Integrity**: changes are detected.
3. **Authentication**: you are talking to the real owner of the domain.

It does not hide the destination IP, and the host name is usually visible too. The browser sends it in the **SNI** field, so that the server can choose the right certificate. Encrypted Client Hello hides it.

What someone on the same Wi-Fi can see of one HTTPS request:

```layers
IP packet | Visible: your IP, the server's IP
TCP segment | Visible: port 443, amount and timing of data
TLS ClientHello | Usually visible: the host name (SNI)
HTTP request | Hidden: path, query, headers, cookies, body
HTTP response | Hidden: status, headers, body
```

## Two kinds of cryptography
**Asymmetric** cryptography (key pairs) is slow. It is used to agree on a secret and prove identity. **Symmetric** encryption (AES-GCM, ChaCha20) is fast and protects the actual data.

## TLS 1.3 handshake
In the handshake both sides agree on keys, and the server proves who it is:

```seq
Client -> Server: ClientHello: key share, ciphers, SNI
Server --> Client: ServerHello: key share
Server --> Client: Certificate, signature, Finished (encrypted)
note: Client checks the certificate and signature
Client -> Server: Finished + first HTTP request
```

- **1 round trip** in TLS 1.3, against 2 in TLS 1.2.
- The keys come from an **ephemeral Diffie-Hellman** exchange. Both sides compute the same secret without sending it. The key shares in the picture are only the public halves, so everybody may see them. "Ephemeral" means new for each connection and then thrown away.
- The server signs the handshake with its private key, proving it owns the certificate.
- **Forward secrecy**: stealing the server's private key later does not decrypt recorded traffic, because session keys were temporary.
- With **0-RTT** resumption, a returning client sends its request in the very first message. But an attacker can copy this message and send it again (a **replay**). Allow it only for safe requests. "TLS up close: tickets, 0-RTT and how the chain is checked" shows such a replay.

> A common wrong answer: "the client encrypts a secret with the server's public key". That was the old RSA key exchange. TLS 1.3 removed it.

## How long until the first byte?
Assume a round trip of 50 ms, a new connection, and a server that needs no time to think:

```timeline
unit ms
TLS 1.2 over TCP: 0-50 TCP; 50-150 TLS, 2 trips; 150-200 HTTP
TLS 1.3 over TCP: 0-50 TCP; 50-100 TLS; 100-150 HTTP
HTTP/3 (QUIC): 0-50 QUIC + TLS; 50-100 HTTP
Open connection: 0-50 HTTP
```

The last row is the most important one. **Reusing** a connection saves more than any protocol upgrade.

```real
Where: You check your bank balance on airport Wi-Fi. The owner of the network can see that your phone talks to the bank, but not the balance or the password. The TLS handshake also proves that the server is really the bank.
Problem: A library that implements TLS has a bug. The protocol is correct, but the server gives away pieces of its own memory. Nothing unusual appears in the access log.
Fix: Patch and restart, then act as if the key was stolen: create a new key and certificate, revoke the old one, end all sessions and ask users for new passwords. Forward secrecy protects the traffic recorded before.
Story: Heartbleed, in 2014, was a missing length check in OpenSSL that let anyone read up to 64 KB of server memory per request. Cloudflare first thought that private keys were probably safe and asked the public to try. Two people got the key within about nine hours. | https://blog.cloudflare.com/answering-the-critical-question-can-you-get-private-ssl-keys-using-heartbleed/
```

@@lesson Certificates and trust
A certificate binds a **domain name to a public key**, signed by a certificate authority (CA). Your device has a list of CAs that it trusts, the **roots**. A root normally signs an **intermediate**, and this one signs the site's certificate:

```flow
Root CA (in your OS or browser) > Intermediate CA > example.com certificate
```

## What the client verifies
1. Every signature in the chain, up to a trusted root.
2. The host name is in the **Subject Alternative Name** list.
3. The current time is within the validity dates.
4. It has not been revoked (declared invalid by its CA), where this is checked.
5. The server holds the matching private key (shown by the handshake signature).

## Failures you will meet
| Error | Usual cause |
|---|---|
| Works in a browser, fails in curl or Java | Server does not send the **intermediate** certificate |
| Host name mismatch | Wrong certificate, or a wildcard used too deep: `*.example.com` does not cover `a.b.example.com` |
| Expired | Automatic renewal failed, or renewed but not reloaded |
| Not yet valid | Client clock is wrong |

The first row of the table, as a picture:

```graph
node Your site 0 0
node Intermediate CA 1 0 bad
node Root CA 2 0 store
Intermediate CA -> Your site: signed
Root CA -> Intermediate CA: signed
```

The client has the root, and the server sends its own certificate. If the middle one is not sent, the client cannot connect the two. The fix is on the **server**: configure the full chain file. The root itself does not need to be sent.

```bash
openssl s_client -connect example.com:443 -servername example.com </dev/null
curl -v https://example.com
```

## mTLS
In mutual TLS the client also presents a certificate. It is used between microservices, often automatically through a service mesh (small proxies next to the services).

```seq
Orders service -> Payment service: ClientHello
Payment service --> Orders service: my certificate, and show me yours
note: Orders checks the certificate of Payment
Orders service -> Payment service: my certificate + signature
note: Payment checks it: this is really "orders"
Payment service --> Orders service: encrypted data can flow
```

mTLS answers "which service is calling?" It does not say what that service or user is allowed to do. You still need authorisation.

## Where to terminate TLS
At the load balancer: simple, central certificates, and the balancer can read the HTTP request (layer 7, L7). For sensitive data, encrypt again from the balancer to the service so internal traffic is protected too.

```flow
Browser > HTTPS > Load balancer decrypts > plain HTTP > Service
Browser > HTTPS > Load balancer decrypts > new HTTPS > Service
Browser > HTTPS > L4 balancer passes on > same HTTPS > Service
```

The three rows are called **termination** (or offloading), **re-encryption** (or bridging) and **passthrough**. With passthrough the balancer works on layer 4 (L4): it only moves the bytes of the TCP connection. It cannot read paths, headers or cookies, so it cannot route by them. In the first two, the service sees plain connections from the balancer. It needs `X-Forwarded-Proto: https` to know that the user came by HTTPS. If this header is missing, an app that redirects HTTP to HTTPS can create an endless redirect loop.

```real
Where: A courier company has an API that is used by its website, its phone app, and old barcode scanners in the warehouse. All three check the same certificate, but each has its own list of trusted root CAs.
Problem: One morning the scanners stop and the website works. The certificate itself is valid. The scanners have not been updated for years, so they do not know the root that the chain now ends in.
Fix: Know which clients you have and which roots they trust. Test with the oldest one before the CA changes its chain. Plan a way to update the trust list on devices before you ship them.
Story: On 30 September 2021 an old root that had helped Let's Encrypt, DST Root CA X3, expired. Most sites needed no change, but old devices showed warnings. Clients with OpenSSL 1.0 could fail even if they trusted the new root, because of how they handled the chain. | https://letsencrypt.org/docs/dst-root-ca-x3-expiration-september-2021/
```

@@lesson Web security basics
## Cookies
| Attribute | Protects against |
|---|---|
| `HttpOnly` | JavaScript reading the cookie (limits XSS theft) |
| `Secure` | Sending it over plain HTTP |
| `SameSite=Lax` or `Strict` | Most cross-site request forgery |

## Attacks to explain clearly
- **XSS** (cross-site scripting): the attacker's script runs in your page. Escape output, use a framework that escapes by default, add a Content Security Policy. This header says which scripts may run.
- **CSRF** (cross-site request forgery): another site makes the user's browser send a request with their cookies. Use SameSite cookies and CSRF tokens. A CSRF token is a random value that your server puts into its own form and checks on return. The other site cannot read it, so its request fails. APIs that read a token from the `Authorization: Bearer` header are not exposed, because browsers do not attach it automatically. (HTTP Basic login is different: the browser does repeat those credentials by itself.)
- **SQL injection**: use parameterised queries, never string concatenation.
- **SSRF** (server-side request forgery): your server is tricked into fetching an internal URL, such as the cloud metadata address. Only the cloud machine itself can reach this address, and it can hand out temporary keys. Fetch only from a fixed list of allowed destinations.

SSRF is easier to understand with a picture. The attacker cannot reach the internal address, but your server can:

```graph
node Attacker 0 0 user-x
node Your app 1 0 server
node Metadata service 1 1 key
Attacker -> Your app
Your app -> Metadata service
Attacker -> Metadata service
start Metadata service: cloud keys
step The attacker tries the metadata address directly. It works only from inside the cloud machine, so nothing arrives. | Attacker -x Metadata service: keys?
step But your app has a friendly feature: it loads a picture from any URL. The attacker enters the internal address there. | Attacker -> Your app: url=169.254... | Your app: !url=169.254...
step Your app runs inside. It fetches the address, and for the metadata service this is a normal request. | Your app -> Metadata service: GET
step The service answers with temporary cloud keys. The app believes that this is the picture. | Metadata service -> Your app: cloud keys | Your app: !cloud keys
step The app shows the "picture" to the user. Now the attacker has the keys. | Your app -> Attacker: cloud keys | Attacker: !cloud keys
step The fix: the app has a list of allowed addresses. The same URL comes again, and it is not on the list. | Attacker -> Your app: url=169.254... | Attacker: - | Your app: *list of allowed
step The app refuses and sends no request to the inside. The keys stay where they are. | Your app -> Attacker: refused | *Metadata service
```

## CORS
Without a rule, any page that you open could read your mail. So the browser's same-origin policy stops scripts from **reading** responses from other origins. An origin is scheme + host + port. With CORS headers, a server says which other origins may read its answers.

For requests that are not "simple" (a JSON content type, custom headers, PUT) the browser first sends an `OPTIONS` **preflight**: it asks for permission before it sends the real request.

- CORS is enforced by **browsers**. It does not protect your API from curl or other servers.
- `Access-Control-Allow-Origin: *` cannot be combined with credentials.

## HSTS
`Strict-Transport-Security: max-age=31536000` tells the browser to use only HTTPS for the site. It blocks downgrade attacks after the first visit. In such an attack, somebody on the network keeps the user on plain HTTP.

```real
Where: A job portal lets users enter the address of their profile picture, and the server downloads it. This is a small, friendly feature. It also lets a stranger choose which address **your server** calls.
Problem: Someone enters the internal metadata address of the cloud. The server fetches it and stores the "picture", which contains temporary cloud keys. Then the person simply downloads the picture.
Fix: Allow only `https` and public addresses, check the address after the DNS lookup and after every redirect, and require the newer metadata service that needs a token. Give the server role only the rights it needs, so that a leaked key opens little.
Story: In the Capital One case of 2019, a badly configured web application firewall was tricked into sending requests to the cloud metadata service, which returned its credentials. That role had too many permissions, and data from more than 100 million credit applications was taken. | https://krebsonsecurity.com/2019/08/what-we-can-learn-from-the-capital-one-hack/
```
@@lesson Anatomy of a request and a response
Many interviews start with "what is inside an HTTP request?" The best preparation is to read a raw one.

## The URL first
`https://shop.example.com:443/items?color=red&page=2#reviews`

| Part | Value | Sent to the server? |
|---|---|---|
| Scheme | `https` | Decides the protocol |
| Host | `shop.example.com` | Yes, in the `Host` header |
| Port | `443` (default for https) | Used for the connection |
| Path | `/items` | Yes |
| Query | `color=red&page=2` | Yes |
| Fragment | `reviews` | **No**, only the browser uses it |

## A raw request
```http
POST /orders HTTP/1.1
Host: api.example.com
Content-Type: application/json
Content-Length: 23
Accept: application/json
Authorization: Bearer eyJhbGci...

{"item":"pen","qty":10}
```

It has four parts: the **request line** (method, path, version), the **headers**, one **empty line**, and an optional **body**. In HTTP/1.1 each line ends with the two characters CR and LF. The empty line tells the server that the headers are finished. `Content-Length` counts **bytes**, not characters. A wrong value makes the server wait for more data, or cut the body.

## A raw response
```http
HTTP/1.1 201 Created
Content-Type: application/json
Location: /orders/981
Cache-Control: no-store
Content-Length: 31

{"id":981,"status":"confirmed"}
```

The first line is the **status line**. HTTP/2 and HTTP/3 carry the same meaning in binary form. There the request line becomes fields such as `:method` and `:path`, and `:authority` replaces `Host`.

## Headers worth knowing
| Header | Direction | Job |
|---|---|---|
| `Host` | Request | Which site, when one IP serves many. Required in HTTP/1.1 |
| `Content-Type` | Both | Format of the body being **sent** |
| `Accept` | Request | Formats the client can **receive** |
| `Authorization` | Request | Credentials |
| `User-Agent` | Request | Client software. Easy to fake |
| `Location` | Response | Target of a redirect, or the new resource |
| `Retry-After` | Response | When to try again |
| `X-Forwarded-For` | Request | Original client IP, added by proxies |

Behind a proxy, your app sees only connections from the proxy. So proxies write the client's address into `X-Forwarded-For` (XFF). Trust it only when your own proxy sets it. Any client can send that header with a false address:

```graph
node Client 0 0 user
node CDN 1 0 globe
node Balancer 1 1 split
node App 0 1 server
Client -> CDN
CDN -> Balancer
Balancer -> App
start Client: 198.51.100.7
step An honest client sends no such header. The CDN writes down where the connection comes from. | Client -> CDN: request | CDN: *198.51.100.7
step Now a client lies. It sends the header itself, with a false address. The CDN adds the real one behind it. | Client -> CDN: XFF: 10.0.0.1 | CDN: !10.0.0.1, *198.51.100.7
step The balancer sees a connection from the CDN, so it adds the address of the CDN. | CDN -> Balancer: request + XFF | CDN: - | Balancer: !10.0.0.1, 198.51.100.7, *203.0.113.20
step The app gets three addresses. If it takes the first one, it believes the lie. | Balancer -> App: request + XFF | Balancer: - | App: !10.0.0.1, 198.51.100.7, 203.0.113.20
step You control two proxies, so the app takes the second from the right. Your own CDN wrote this one, and it is true. | App: ~10.0.0.1, *198.51.100.7, 203.0.113.20
```

Each proxy adds the address that it received the connection from. So the reliable part is on the **right**. Count from the right by the number of proxies that you control. If you take the first value from the left, an attacker can choose it freely and avoid your rate limit.

## Body formats
- `application/json`: most APIs.
- `application/x-www-form-urlencoded`: simple HTML forms, such as `name=Asha&city=Pune`.
- `multipart/form-data`: file uploads. A boundary string separates the parts.

Special characters in a URL must be **percent-encoded**. A space becomes `%20`, and `&` inside a value becomes `%26`. Without this, `q=salt&pepper` is read as two parameters.

## Content negotiation
One URL can have several forms. The client states what it prefers and the server chooses:

```http
GET /report/7 HTTP/1.1
Host: api.example.com
Accept: text/csv, application/json;q=0.8
Accept-Language: hi, en;q=0.7
```

`q` is a weight from 0 to 1, and the default is 1. This client prefers CSV. The server should add `Vary: Accept, Accept-Language`, so a cache does not give the CSV copy to a client that wants JSON. If no format fits, the server may return **406**. If the server cannot read the format that the client *sent*, it returns **415**.

## See it yourself
`curl -v` prints the conversation. `>` marks what you sent and `<` what you received. This is shortened output from a real run:

```text
$ curl -v --http1.1 https://example.com
> GET / HTTP/1.1
> Host: example.com
> User-Agent: curl/8.21.0
> Accept: */*
>
< HTTP/1.1 200 OK
< Content-Type: text/html; charset=utf-8
< Transfer-Encoding: chunked
< Connection: keep-alive
```

> Follow-up: *what if `Host` is missing in HTTP/1.1?* The server must answer 400. In a test, a small Node.js server returned `400 Bad Request`.

```real
Where: Every tool in front of your application reads the parts of a request: the balancer reads the `Host`, the firewall searches the path and body for attacks, and the log stores the first line and the status.
Problem: A rate limit by IP address blocks a whole office, because the application sees only the address of the balancer. Someone then trusts `X-Forwarded-For`, and attackers simply send a false one.
Fix: Set the number of trusted proxies in the framework, and count from the right. Remove the header at the edge if it comes from outside.
Problem: A filter reads every request with a complicated regular expression, and one unusual body makes it run for seconds. All workers become busy with it, and normal visitors get 502 errors.
Fix: Limit input size, use a regex engine with a guaranteed run time, and release rules to a few servers first. Keep a switch that turns the filter off within a minute.
Story: On 2 July 2019 one new firewall rule at Cloudflare contained a regular expression that used all CPU. It went to all servers within seconds, and visitors of its customers' sites saw 502 errors for 27 minutes. | https://blog.cloudflare.com/details-of-the-cloudflare-outage-on-july-2-2019/
```

@@lesson How bodies travel: chunks, compression, ranges and frames
## Where does the body end?
On a reused connection the receiver must know where one message stops. HTTP/1.1 has two normal ways:

1. `Content-Length: 5120`, when the size is known.
2. `Transfer-Encoding: chunked`, when the server creates the body as it goes.

Real bytes from a Node.js server that writes `Hello, ` and then `world`:

```text
Transfer-Encoding: chunked

7
Hello, 
5
world
0

```

Each chunk starts with its size in **hexadecimal**, and a chunk of size 0 ends the body. HTTP/2 does not use chunked encoding, because its frames already carry lengths.

> Security point: if a proxy uses `Content-Length` and the backend uses chunked for the same request, they disagree about where it ends. An attacker can hide a second request there. This is **request smuggling**. Reject unclear requests and keep proxies updated. The lesson "Request smuggling, byte by byte" follows such a request.

```cells
Proxy, by length: POST /, 0, GET /admin
Backend, by chunks: POST /, 0, *GET /admin is a new request
```

The proxy forwards everything as **one** body. The backend stops at the chunk of size 0 and reads the rest as the start of the next request.

## Compression
The client sends `Accept-Encoding: gzip, br`. The server replies with `Content-Encoding: br`. A test with 500 small JSON objects gave these sizes:

| Form | Bytes |
|---|---|
| Plain | 20,781 |
| gzip | 2,517 |
| Brotli, highest level | 1,101 |

Repeated text such as JSON shrinks a lot. JPEG, video and ZIP files are already compressed, so skip them. Add `Vary: Accept-Encoding` for caches.

**How it works.** Two steps follow each other. First, a repeated piece of text is replaced by a pointer: "go back 57 bytes and copy 12". Then frequent symbols get short bit codes (Huffman coding). The compressor can only point to text that it still remembers, its **window**: 32 KB for gzip, up to 16 MB for Brotli. In a list of JSON objects the key names repeat every 70 bytes, so almost every key becomes a pointer.

**Level against time.** A higher level searches longer for repeats. I compressed 34,852 bytes of JSON (500 products) with Python 3.14:

| Method | Bytes |
|---|---|
| gzip level 1 | 7,102 |
| gzip level 6 | 4,731 |
| gzip level 9 | 4,640 |
| Zstandard level 3 | 4,033 |
| Zstandard level 19 | 3,014 |

From level 6 to 9 the gain is small. So use a middle level for answers that are created for each request, and the highest level once, at build time, for static files. **Zstandard** (`Content-Encoding: zstd`) decompresses fast, and Chrome, Edge and Firefox accept it. Safari accepts it since version 26.3 (February 2026), on Macs only with macOS 26.3 or newer. Always decide by `Accept-Encoding`, because not every client knows it.

**Where it goes wrong:**

- **Compressed twice or never.** Decide for one layer, usually the proxy. Even with `gzip on`, Nginx compresses only `text/html`, so JSON needs `gzip_types application/json`.
- **Very small answers** can become larger. Set a minimum of about 1 KB.
- **Streaming.** A compressor collects data before it writes. If your server sends live events (SSE), it must flush after each one. Otherwise they arrive late and in groups.
- **Decompression bombs.** One megabyte of zeros is about 1 KB as gzip. If your API accepts compressed bodies, limit the size **after** decompression.

**Secrets and compression.** If an answer contains a secret and also text that the attacker chose, the size gives a hint. I compressed a page with the hidden value `csrf=8f31ca97d2` and a search word. With the guess `csrf=8` the result had 73 bytes, and with the wrong guess `csrf=1` it had 74. A correct guess is a longer repeat, so it costs less. An attacker who can watch the size of encrypted answers finds the secret one character at a time. This attack is called **BREACH**. Give each response a differently masked CSRF token, or do not compress pages that mix secrets with user input.

## Range requests
A client can ask for one part of a file. Video seeking and resumed downloads use this.

```http
GET /movie.mp4 HTTP/1.1
Host: cdn.example.com
Range: bytes=1000-1999
```

```http
HTTP/1.1 206 Partial Content
Content-Range: bytes 1000-1999/50000
Content-Length: 1000
```

Both ends are included, so 1000 to 1999 is 1,000 bytes. A range outside the file gives **416**. A server that does not support ranges returns 200 with the whole file.

## Keep-alive and pipelining
In HTTP/1.0 a connection normally closed after each response. In HTTP/1.1 it stays open until someone sends `Connection: close`, or one side closes it after some idle time.

**Pipelining** means sending several requests without waiting. Responses must return in the same order, so one slow response blocks the others. Many proxies also handled it badly, so browsers do not use it. The usual workaround was about six connections per host.

## HTTP/2 frames
HTTP/2 cuts every message into **frames**. Each has a 9-byte header with a length, a type, flags and a **stream ID**. One request and its response use one stream.

```fields
Length:24, Type:8, Flags:8, R:1, Stream ID:31
```

The numbers are bits, and together they are 72 bits, or 9 bytes. `R` is one reserved bit. The payload of the frame follows.

```seq
Browser -> Server: HEADERS stream 1 (GET /app.js)
Browser -> Server: HEADERS stream 3 (GET /style.css)
Server --> Browser: HEADERS stream 3, DATA stream 3
Server --> Browser: HEADERS stream 1, DATA stream 1
Server --> Browser: DATA stream 3 (end)
Server --> Browser: DATA stream 1 (end)
```

The answers are mixed on one connection and joined again by stream ID. Streams started by the client have odd numbers. The real bytes of these frames, with the header tables and the two flow-control windows, are in "One request in bytes: HTTP/1.1, HTTP/2 and HTTP/3".

| Frame | Job |
|---|---|
| HEADERS | Compressed headers |
| DATA | Body bytes |
| SETTINGS | Limits, such as the number of parallel streams |
| WINDOW_UPDATE | Flow control for a stream or the connection |
| RST_STREAM | Cancel one stream and keep the connection |
| GOAWAY | "I am closing, open no new streams here" |

**HPACK** compresses headers. Both sides remember headers already sent, so a repeated cookie becomes a short index number. It uses fixed Huffman codes and avoids general compression of secrets together with attacker-chosen text, which was the cause of the CRIME attack.

## What this changes for you
- Joining many files into one is less important than with HTTP/1.1.
- Splitting assets over many domains can hurt, because it needs more connections.
- An L4 load balancer sends one long HTTP/2 connection to one backend. For gRPC, use an L7 balancer that balances each request.
- Server push was meant to send files early, but Chrome removed it. Use preload hints instead. With the status **103 Early Hints**, a server can send them while it still prepares the page.

```real
Where: A learning site shows recorded classes. The player asks for small byte ranges, so a student can jump to minute 40 without downloading the start. The page around it comes as compressed text over many HTTP/2 streams.
Problem: Jumping forward restarts the video from the beginning. A proxy removes the `Range` header, so the server sends `200` with the full file. Students with little mobile data complain first.
Fix: Send a GET with `curl -s -o /dev/null -D - -H 'Range: bytes=0-99'` and look for status 206 at each layer. Do not use `-I`, because `Range` is defined only for GET. Turn off compression for video files.
Problem: Very few clients create a very high load, although each keeps the allowed number of parallel streams. The backend works on requests that the client has already cancelled, and other visitors see 502 errors.
Fix: Count cancelled streams for each connection, and close connections that cancel too many. Keep the server software updated. A limit on requests per client at the edge stops many of them before they reach the backend.
Story: In August 2023 attackers opened HTTP/2 streams and cancelled them at once with RST_STREAM. Cancelled streams did not count for the limit. Cloudflare saw a peak of 201 million requests per second from only about 20,000 machines. | https://blog.cloudflare.com/technical-breakdown-http2-rapid-reset-ddos-attack/
```

@@lesson Cookies, sessions, tokens and the login flow
HTTP forgets you after each request. Every login system is a way to say again who you are.

## Session login, step by step
```seq
Browser -> Server: POST /login, email + password
Server -> Store: save session s9x to user 42
Server --> Browser: Set-Cookie: sid=s9x
Browser -> Server: GET /cart, Cookie: sid=s9x
Server -> Store: who is s9x?
Store --> Server: user 42
Server --> Browser: 200 cart
```

The cookie holds only a random ID. The data stays on the server. A good session cookie looks like this:

```http
Set-Cookie: __Host-sid=s9x...; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=28800
```

- No `Domain` means only this exact host receives it. `Domain=example.com` would send it to all subdomains too.
- `Max-Age=28800` is 8 hours. Without `Max-Age` or `Expires`, it is a *session cookie* and ends with the browser session, although "restore tabs" can bring it back.
- The `__Host-` prefix makes the browser reject the cookie unless it is Secure, has `Path=/` and has no `Domain`.

## Token login
A **JWT** has three parts: header, payload and signature. The server checks the signature and reads the user from the payload, with no store lookup. The payload is **encoded, not encrypted**. Anyone who holds the token can read it, so never put secrets in it.

| | Server session | JWT access token |
|---|---|---|
| State on the server | Yes, usually Redis or a database | None for the basic check |
| Log out now | Delete the session | Hard before expiry, needs a deny list |
| Size per request | Small | Often several hundred bytes |
| Good for | One website | Several services checking the same user |

## Where can the browser keep data?
| | Cookie | localStorage | sessionStorage |
|---|---|---|---|
| Size | About 4 KB each | About 5 MB per origin | About 5 MB per origin |
| Sent automatically | Yes | No | No |
| Lives until | Its expiry | Someone deletes it | The tab closes |
| Readable by JavaScript | Not with HttpOnly | Yes | Yes |

"Cookie or JWT?" is not a real choice. A cookie is a **place to carry** a value, and a JWT is a **kind of value**. A JWT can travel inside a cookie.

## "Log in with ..." over HTTP
Here a **provider**, such as Google, checks the password, and your app only gets the result. OAuth 2.0 lets an app act for you without seeing your password. OpenID Connect adds an **ID token** that says who you are. The recommended flow is the authorization code flow with **PKCE**.

```seq
Browser -> App: GET /login
App --> Browser: 302 to provider + state + challenge
Browser -> Provider: log in and agree
Provider --> Browser: 302 /callback?code=abc&state=xyz
Browser -> App: GET /callback?code=abc&state=xyz
App -> Provider: POST /token, code + verifier
Provider --> App: access token, ID token
App --> Browser: Set-Cookie, own session
```

Each part has a reason:

- **code**: short-lived and used once. Only the code passes through the browser address bar, not the tokens.
- **state**: a random value that the app checks on return. It stops an attacker from completing a login in your browser (login CSRF).
- **PKCE**: the app first sends a hash (the challenge), and later the original secret (the verifier). A stolen code is useless without the verifier.
- **redirect URI**: the provider must compare it exactly with the registered one. Otherwise the code could be sent to an attacker.

## Good habits
1. Create a **new session ID after login**. Otherwise an attacker who planted an old ID can use it (session fixation).
2. Delete the session on the server at logout, not only the cookie.
3. Keep access tokens short, for example 15 minutes, and replace refresh tokens each time they are used.

Replacing refresh tokens is called **rotation**. It also shows when a token was stolen:

```seq
App -> Auth server: refresh with R1
Auth server --> App: new access token + R2
Thief -> Auth server: refresh with R1 (stolen copy)
note: R1 was used before, so something is wrong
Auth server --> Thief: 400, all tokens cancelled
App -> Auth server: refresh with R2
Auth server --> App: 400, please log in again
```

The real user must log in again, and the thief has nothing. This is a good trade.

> Common mistake: checking a JWT by only decoding it. The code must verify the signature with a fixed, expected algorithm, then check `exp`, `iss` and `aud`.

```real
Where: A college portal has 5,000 students who log in at the same hour to choose courses. The cookie holds a random session ID, and Redis holds the user behind it. The portal runs on four servers.
Problem: A student reports: "I refreshed the page and I was logged in as somebody else." It happens rarely, and nobody can repeat it. The logs show one session ID used from two addresses.
Fix: Treat it as a security incident. Look for a cached `Set-Cookie` header, for user data in global variables, and for objects that are reused between requests. End all sessions if you cannot prove which ones are safe.
Story: In March 2021 GitHub found that, in rare cases, one user received the session cookie of another. A new background thread shared an object with the web server, which reused it for the next request. GitHub fixed the race and logged **everyone** out to be safe. | https://blog.github.com/security/vulnerability-research/how-we-found-and-fixed-a-rare-race-condition-in-our-session-handling/
```

@@lesson The cryptography behind HTTPS
You need four tools and one clever exchange.

| Tool | Key | Reversible? | Gives you | Example |
|---|---|---|---|---|
| Symmetric encryption | One shared key | Yes, with the key | Secrecy | AES-GCM, ChaCha20-Poly1305 |
| Asymmetric cryptography | Public and private pair | Depends on use | Key agreement, signatures | RSA, ECDSA, X25519 |
| Hash | None | **No** | Fingerprint of data | SHA-256 |
| MAC | One shared key | No | Proof that data was not changed | HMAC-SHA-256 |

**Encoding** such as Base64 is not on the list. It has no key and gives no protection.

## Hashing
A hash turns any input into a fixed size. One changed letter changes everything:

```text
sha256("hello") = 2cf24dba5fb0a30e26e83b2ac5b9e29e...
sha256("Hello") = 185f8db32271fe25f561a6fc938b2e26...
```

A plain hash alone does not stop an attacker, who can change the data **and** compute a new hash. An HMAC or a signature needs a key that the attacker does not have.

## Passwords need a slow hash
SHA-256 is made to be fast, so stolen hashes can be guessed very quickly. Use **Argon2id**, scrypt or bcrypt. They are slow on purpose. Give each user a random **salt**, so equal passwords get different hashes and prepared tables are useless. Do not *encrypt* passwords. Whoever steals the key gets them all.

```graph
node Asha: "sun123" 0 0 user
node Ravi: "sun123" 0 1 user
node salt 7f2a + hash 1 0
node salt c91e + hash 1 1
node $argon2id...Qx 2 0 store
node $argon2id...8k 2 1 store
Asha: "sun123" -> salt 7f2a + hash
Ravi: "sun123" -> salt c91e + hash
salt 7f2a + hash -> $argon2id...Qx
salt c91e + hash -> $argon2id...8k
```

Both users have the same password, but the stored values are different. The salt is **not** a secret. It is stored next to the hash. An attacker must now guess for each user separately.

## Digital signatures
```flow
message > hash > sign with PRIVATE key > signature
message + signature > verify with PUBLIC key > valid or not
```

Everyone can check a signature and only the key owner can make it. HMAC is different: both sides share the key, so either side could have made the value.

This was run with OpenSSL. The message was signed, then changed from 100 to 900:

```bash
openssl dgst -sha256 -sign site.key -out msg.sig msg.txt
openssl dgst -sha256 -verify site.pub -signature msg.sig msg.txt
# Verified OK
printf 'pay 900 to Ravi' > msg.txt
openssl dgst -sha256 -verify site.pub -signature msg.sig msg.txt
# Verification failure
```

## Diffie-Hellman with small numbers
How can two strangers agree on a secret while someone listens? Public values: p = 23 and g = 5. `5^6 mod 23` means: compute 5 to the power of 6, divide by 23 and keep only the remainder.

| Step | Asha | Ravi |
|---|---|---|
| Private number, never sent | a = 6 | b = 15 |
| Compute the public value | 5^6 mod 23 = **8** | 5^15 mod 23 = **19** |
| Exchange | sends 8 | sends 19 |
| Compute the secret | 19^6 mod 23 = **2** | 8^15 mod 23 = **2** |

Both get 2. The listener sees 23, 5, 8 and 19, but not 6 or 15. With 23 you can try every number. With real sizes that is not possible today. TLS normally uses elliptic curves such as X25519, where the idea is the same and the keys are small.

```viz dh
```


## Why signatures are still needed
Diffie-Hellman does not say **who** you are talking to. An attacker in the middle could do one exchange with Asha and another with Ravi:

```seq
Browser -> Attacker: my key share
Attacker -> Server: attacker's key share
Server --> Attacker: server's key share
Attacker --> Browser: attacker's key share
note: Without a signature, nobody notices
```

In TLS the server signs the handshake, including the key shares, with its certificate key. The attacker cannot make that signature for the real domain, so the browser stops.

## Putting it together in TLS 1.3
1. Diffie-Hellman gives a shared secret.
2. The certificate and signature prove who the server is.
3. A hash-based function turns the secret into several keys, one for each direction.
4. AES-GCM or ChaCha20-Poly1305 encrypts the data and also detects changes.

Step 3 in a picture. Each job and each direction gets its own key:

```tree
Shared secret from Diffie-Hellman
  Handshake keys | encrypt the certificate and the signature
    Client to server
    Server to client
  Application keys | encrypt the HTTP data
    Client to server
    Server to client
  Resumption secret | for a faster handshake next time
```

> Follow-up: *what about quantum computers?* A large one could break today's Diffie-Hellman, and an attacker can record traffic now and decrypt it later. Major browsers therefore already support a hybrid key exchange, X25519MLKEM768, which combines a classic and a post-quantum method.

```real
Where: A hospital sends lab results to insurance companies. AES keeps the file secret, a signature shows which hospital sent it, and a hash shows that nothing changed. Staff passwords are stored with a slow hash.
Problem: A private key is found in a Git repository. Deleting the file does not help, because the old commit still contains it and copies may exist.
Fix: Replace the key first, then clean the history. Tell the partners the new public key through a second channel, so that they do not accept a false one. Scan every commit for secrets before it is accepted.
Problem: After such a change, scripts stop with "host identification has changed", and people simply delete the warning. This is dangerous, because a real attacker in the middle causes exactly the same warning.
Fix: Publish the new fingerprint on a page they already trust, and ask them to compare it. For scripts, distribute the new key centrally, so that nobody has to accept it by hand.
Story: In March 2023 GitHub replaced its RSA host key for SSH, because the private key had been visible in a public repository for a short time. It had no sign of misuse. Users had to remove the old key and trust the new one. | https://blog.github.com/news-insights/company-news/we-updated-our-rsa-ssh-host-key/
```

@@lesson Certificates in practice, SSL and TLS versions
## SSL or TLS?
TLS is the newer name of the same protocol family. People still say "SSL certificate", but the certificate is not tied to SSL or to a TLS version.

| Version | Year | Status |
|---|---|---|
| SSL 2.0, SSL 3.0 | 1995, 1996 | Broken, never use |
| TLS 1.0, TLS 1.1 | 1999, 2006 | Formally deprecated in 2021 |
| TLS 1.2 | 2008 | Fine with modern cipher suites |
| TLS 1.3 | 2018 | Preferred |

## Reading a cipher suite name
A cipher suite is a set of methods that work together. Client and server choose one in the handshake, and its name lists the parts. TLS 1.2: `TLS_ECDHE_RSA_WITH_AES_128_GCM_SHA256`

- `ECDHE`: how the keys are agreed. The last E means temporary, which gives forward secrecy.
- `RSA`: how the server proves its identity.
- `AES_128_GCM`: how data is encrypted and protected from changes.
- `SHA256`: the hash used to derive keys.

TLS 1.3: `TLS_AES_128_GCM_SHA256`. It is shorter because key exchange and signature type are negotiated separately. Weak choices such as RSA key exchange, CBC mode and RC4 were removed.

## What is inside a certificate
Subject, Subject Alternative Names, issuer, validity dates, the **public key**, allowed uses, a serial number, and the issuer's signature. The private key is **never** in it.

```layers
Subject Alternative Names | shop.example.com, www.shop.example.com
Issuer | the intermediate CA that signed it
Validity | not before, not after
Public key | for example a 256-bit elliptic curve key
Allowed uses | server authentication
Signature of the issuer | covers everything above
```

The signature is at the end for a reason. If one letter in the certificate changes, the check fails.

## How you get one
You create a key pair and send the CA a **CSR** (certificate signing request): your name and your public key. Before it signs, the CA checks that the name is yours:

```seq
Server -> CA: CSR with name + public key
CA --> Server: prove that you control the domain
Server -> CA: challenge file or DNS record is ready
CA --> Server: signed certificate + intermediate
```

The private key stays on your server. ACME, used by Let's Encrypt, automates these steps. A normal "domain validated" certificate proves only control of the domain. It does **not** prove that the business is honest. A phishing site can have a valid lock icon.

## Build a small CA and see trust work
```bash
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes \
  -keyout ca.key -out ca.pem -days 365 -subj "/CN=Demo Root CA"
openssl req -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes \
  -keyout site.key -out site.csr -subj "/CN=shop.test"
printf "subjectAltName=DNS:shop.test" > san.ext
openssl x509 -req -in site.csr -CA ca.pem -CAkey ca.key \
  -CAcreateserial -days 90 -extfile san.ext -out site.pem
```

Now verify it, first without and then with our CA:

```text
$ openssl verify site.pem
error 20 at 0 depth lookup: unable to get local issuer certificate
$ openssl verify -CAfile ca.pem site.pem
site.pem: OK
```

The certificate did not change. Only the **trust** changed. This is also why a self-signed certificate gives a browser warning: the encryption works, but nobody you trust confirms the identity.

## Revocation
If a private key leaks, the certificate must stop working before it expires.

| Method | Idea | Weakness |
|---|---|---|
| CRL | Download a list of revoked certificates | Lists can be large and old |
| OCSP | Ask the CA about one certificate | Slow, and the CA learns what you visit |
| OCSP stapling | The server attaches a recent signed answer | The server must support it |

In practice many clients ignore a failed check. OCSP is also disappearing: Let's Encrypt switched its OCSP service off in August 2025 and publishes only CRLs. Browsers download prepared, compressed lists instead. And the industry is moving to **shorter lifetimes**. The limit for public certificates has been 200 days since March 2026 and is planned to fall to 47 days in 2029. Manual renewal is no longer practical.

```bars
Until March 2026: 398 days
From March 2026: 200 days
From March 2027: 100 days
From March 2029: 47 days
```

This is the maximum. A CA may use less. Let's Encrypt certificates have been valid for 90 days by default, and it has announced 64 days from February 2027 and 45 days from February 2028. A renewal job with a fixed "every 60 days" will then be too late.

## Debugging a TLS failure
1. `openssl s_client -connect host:443 -servername host` shows the chain and the version.
2. Look at `Verify return code`. `21` often means a missing intermediate, `10` means expired, `18` means self-signed.
3. Always send the name with `-servername`. Without SNI, a server with many sites may return the wrong certificate.
4. Check dates with `openssl x509 -in site.pem -noout -dates -ext subjectAltName`.
5. Test an old client with `-tls1_2`. The error `protocol version` means that no common version exists.

> Never "fix" an error with `curl -k` or `verify=False` in production. It accepts any certificate, so an attacker in the middle is accepted too. Add the right CA to the trust store.

```real
Where: A company has one certificate for its shop, its API, its test site and an old campaign page. One renewal job takes care of all of them, and it has worked for two years without anybody looking at it.
Problem: The campaign page is removed from DNS. From that day each renewal fails, because the CA cannot check that name. The job writes the failure to a log that nobody reads, until the certificate expires for **all** names.
Fix: Alert on the days that remain on the certificate that visitors really receive, not on the job. Use separate certificates for unrelated systems. When a name is deleted from DNS, remove it from the certificate too.
Story: On 26 December 2025 the certificate for many `bazel.build` sites expired, and software builds failed for about 13 hours. A staging name had been removed from DNS but was still in the certificate, so automatic renewal had failed for a month without an alert. | https://blog.bazel.build/2026/01/16/ssl-cert-expiry.html
```

@@lesson Web attacks with vulnerable and fixed code
OWASP publishes a Top 10 list of web application risks. Its 2025 edition is current. You do not need to recite it. You should be able to **find and fix** the common problems in code.

## SQL injection
Vulnerable, because input becomes part of the SQL text:

```js
const sql = `SELECT * FROM users WHERE email = '${email}'`;
db.query(sql);
```

If `email` is `' OR '1'='1`, the query becomes:

```sql
SELECT * FROM users WHERE email = '' OR '1'='1'
```

The condition is always true. On a test table with two users it returned **both**. Fixed:

```js
db.query('SELECT * FROM users WHERE email = ?', [email]);
```

The same input now returns no rows. The database receives the query and the value separately, so the value can never become a command. Placeholders work for **values** only. For a column name in `ORDER BY`, compare the input with a fixed list.

## Cross-site scripting (XSS)
Vulnerable:

```js
app.get('/search', (req, res) => {
  res.send(`<h1>Results for ${req.query.q}</h1>`);
});
```

A link with `q=<script>...</script>` runs the attacker's code in your page. Fixed, by escaping for HTML:

```js
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
res.send(`<h1>Results for ${esc(req.query.q)}</h1>`);
```

`<script>` becomes `&#60;script&#62;`, which is shown as text.

| Type | Where the script comes from |
|---|---|
| Reflected | The current request, such as a search link |
| Stored | Your database, such as a comment. It hits every visitor |
| DOM-based | Page code that writes input with `innerHTML` |

Stored XSS is the most dangerous, because the victim does not need to click a special link:

```seq
Attacker -> Your site: comment with a script inside
note: The comment is saved in the database
Victim -> Your site: opens the page
Your site --> Victim: page + comment, not escaped
note: The script runs with the victim's rights
Victim -> Attacker: the script sends private data
```

In React, normal output is escaped. `dangerouslySetInnerHTML` is not. In plain JavaScript use `textContent`. A **Content Security Policy** is a second wall:

```http
Content-Security-Policy: script-src 'self'; object-src 'none'; base-uri 'self'
```

## Broken access control
This is a very common real problem, and beginners often miss it. Vulnerable:

```js
app.get('/invoices/:id', requireLogin, async (req, res) => {
  res.json(await Invoice.findById(req.params.id));
});
```

The user is logged in, but may change `/invoices/101` to `/invoices/102` and read another customer's invoice. This is called **IDOR**. Fixed:

```js
app.get('/invoices/:id', requireLogin, async (req, res) => {
  const inv = await Invoice.findOne({ id: req.params.id, ownerId: req.user.id });
  if (!inv) return res.sendStatus(404);
  res.json(inv);
});
```

Random IDs make guessing harder, but they do not replace the ownership check.

## CSRF
```seq
User -> bank.com: logs in, gets a cookie
User -> evil.com: opens a page
evil.com --> User: hidden form that posts to bank.com
User -> bank.com: POST /transfer + cookie sent by browser
```

`SameSite=Lax` stops the cookie on this cross-site POST. Do not rely on the browser default, because browsers differ. Set it yourself, add a CSRF token for forms, and never change data with a GET request, because Lax still sends cookies when a user follows a link.

## Other checks to name
- **Clickjacking**: your site is shown in an invisible frame. Send `Content-Security-Policy: frame-ancestors 'none'`. The older header is `X-Frame-Options: DENY`.
- **MIME sniffing**: send `X-Content-Type-Options: nosniff`.
- **Path traversal**: `../../etc/passwd` in a file name. Resolve the path, then check that it is still inside the allowed folder.
- **Secrets in code**: keep them in a secret manager, and replace any key that reached Git.
- **Old dependencies**: scan and update them.

> Rule for interviews: validate input, escape output for its context, check permission on every object, and give each part the least access it needs.

```real
Where: A forum lets members format their profile text. The team wants bold text and links, so it removes the word `script` from the input and thinks that this is enough.
Problem: A member finds a way around the filter. There are many ways to run code in HTML: event attributes, special links, strange spelling that browsers repair. A list of forbidden words is never complete.
Fix: Do the opposite. Parse the HTML and keep only a short list of allowed tags and attributes, with a tested library. Escape everything else, and add a Content Security Policy as a second wall.
Story: The author of the MySpace worm describes how his profile page ran a script for each visitor, added him as a friend, and copied itself to the visitor's profile. MySpace blocked script tags, event attributes and the word "javascript", but he found a gap in each filter. | https://sa.my/myspace/tech.html
```
@@lesson CORS step by step, and how to debug it
A browser does not let a page read an answer from another origin, unless that server allows it. CORS (cross-origin resource sharing) is the set of headers for this permission. CORS errors are part of daily work, so interviewers ask about them often. The goal here is to know what happens on the network.

## Origin and site are different words
| URL | Compared with `https://app.example.com` | Same origin? | Same site? |
|---|---|---|---|
| `https://app.example.com/help` | Only the path is different | Yes | Yes |
| `https://api.example.com` | Other host | No | Yes |
| `https://app.example.com:8443` | Other port | No | Yes |
| `http://app.example.com` | Other scheme | No | No |
| `https://other.com` | Other domain | No | No |

**CORS** works with origins. **SameSite** cookies work with sites. So a call from `app.example.com` to `api.example.com` needs CORS headers, but a `SameSite=Lax` cookie can still travel with it.

## A simple request
A request is "simple" if the method is GET, HEAD or POST, there are no special headers, and the content type is one that an HTML form could send (`text/plain`, `multipart/form-data` or `application/x-www-form-urlencoded`).

```seq
Page on app.com -> api.com: GET /items, Origin: https://app.com
note: The server does the work
api.com --> Page on app.com: 200, Allow-Origin: https://app.com
note: The browser compares, then the script may read
```

If the header is missing, the request was **still sent and executed**. Only reading the answer is blocked. This is why CORS is no protection against CSRF.

## A request with a preflight
JSON, a custom header such as `Authorization`, or methods such as PUT and DELETE need permission first:

```seq
Browser -> api.com: OPTIONS /items/5, no cookies
note: Method: DELETE, Header: authorization
api.com --> Browser: 204, origin, method, header allowed
Browser -> api.com: DELETE /items/5 with the token
api.com --> Browser: 200, Allow-Origin again
```

```http
OPTIONS /items/5 HTTP/1.1
Host: api.com
Origin: https://app.com
Access-Control-Request-Method: DELETE
Access-Control-Request-Headers: authorization
```

```http
HTTP/1.1 204 No Content
Access-Control-Allow-Origin: https://app.com
Access-Control-Allow-Methods: GET, POST, DELETE
Access-Control-Allow-Headers: authorization, content-type
Access-Control-Max-Age: 600
Vary: Origin
```

`Access-Control-Max-Age` lets the browser remember the permission, so it does not ask before each call. Browsers have their own upper limit.

## With cookies
1. The page must ask for it: `fetch(url, { credentials: 'include' })`.
2. The server must send `Access-Control-Allow-Credentials: true`.
3. The server must name the exact origin. `*` is refused.
4. The cookie itself must be allowed to travel. For a different **site** it needs `SameSite=None; Secure`, and some browsers block such third-party cookies anyway.

## Reading the error
| What you see | Usual cause |
|---|---|
| No `Access-Control-Allow-Origin` header | The origin is not on the list, or an error page from a proxy has no CORS headers |
| Preflight does not have HTTP ok status | The login check runs before the CORS code and answers OPTIONS with 401 |
| Header is not allowed | It is missing in `Access-Control-Allow-Headers` |
| Contains multiple values | Both the proxy and the application add the header |
| Works in Postman, fails in the browser | Normal. Postman is not a browser page |

The first row hides a trap. If the API crashes with 500 and the error page has no CORS headers, the console shows a **CORS error**. The real problem is the 500. Always check the status in the network tab.

You can repeat a preflight without a browser:

```bash
curl -i -X OPTIONS https://api.com/items/5 \
  -H 'Origin: https://app.com' \
  -H 'Access-Control-Request-Method: DELETE'
```

> Common wrong fix: copying the received `Origin` into the response for everybody, together with credentials. Then every website can read the data of your logged-in users. Compare with a fixed list, and send `Vary: Origin` so that a cache does not mix the answers.

```real
Where: A shop has its website on `www.shop.example` and its API on `api.shop.example`. A partner site also shows the products. The browser asks the API for each of these origins: may this page read the answer?
Problem: The partner needs access quickly, so a developer returns whatever `Origin` arrives and allows credentials. Everything works, and now **every** website can read the account data of a logged-in customer.
Fix: Compare the full origin with a fixed list. Do not check only the start or the end of the name, because `shop.example.evil.example` starts correctly. Never allow `null`. For public product data use `*` without credentials.
Story: A PortSwigger researcher found in 2016 that a bitcoin exchange accepted any origin together with credentials, so a hostile page could read a visitor's private API key. The exchange fixed it 20 minutes after the report. | https://portswigger.net/research/exploiting-cors-misconfigurations-for-bitcoins-and-bounties
```

@@lesson Live updates over HTTP: polling, SSE and WebSocket
HTTP lets only the client start. So how does a page show a new message at once? There are four answers, and "WebSocket" is not always the best one.

## The four ways
A new message appears at second 7. The box "new" shows when the user gets it:

```timeline
unit s
Polling, every 5 s: 0-1 ask; 5-6 ask; 10-11 new
Long polling: 0-7 server holds the request; 7-8 new; 8-12 asks again, waits
SSE: 0-7 open stream; 7-8 new; 8-12 same stream
WebSocket: 0-7 open; 7-8 new; 8-12 open, both directions
```

| | Direction | Runs on | Reconnects by itself |
|---|---|---|---|
| Polling | Client asks | Normal requests | Not needed |
| Long polling | Server answers late | Normal requests | Your code sends the next one |
| SSE | Server to client | One long HTTP response | **Yes**, in the browser |
| WebSocket | Both | Own protocol after an upgrade | No, you write it |

**Cost of polling**: 10,000 users who ask every 5 seconds are 2,000 requests per second, even when nothing is new. Still, for data that changes every few minutes, polling with an ETag is simple and good enough.

## Server-Sent Events
The response has the type `text/event-stream` and does not end. Each event is a few lines of text and one empty line:

```text
id: 41
data: {"price": 101}

id: 42
event: alert
data: {"text": "Market closes soon"}

```

If the connection breaks, the browser connects again and sends `Last-Event-ID: 42`. The server can then send what was missed. This works only if you save recent events.

```js
const es = new EventSource('/prices');
es.onmessage = e => show(JSON.parse(e.data));
es.addEventListener('alert', e => warn(JSON.parse(e.data)));
```

`onmessage` receives only events without a name. An event with `event: alert` needs its own listener.

Limits: text only, and one direction. With HTTP/1.1, each stream uses one of about six connections per host, so several open tabs can block the site. HTTP/2 removes this problem. A proxy that **buffers** responses holds the events back, so turn buffering off for this path. Streaming tokens from a language model is a typical use.

## WebSocket
It starts as an HTTP request and then changes the protocol:

```http
GET /chat HTTP/1.1
Host: example.com
Upgrade: websocket
Connection: Upgrade
Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==
Sec-WebSocket-Version: 13
Origin: https://example.com
```

```http
HTTP/1.1 101 Switching Protocols
Upgrade: websocket
Connection: Upgrade
Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=
```

After `101`, the same TCP connection carries small WebSocket frames in both directions. The `Sec-WebSocket-Accept` value is computed from the key. It proves that the server understands WebSocket. It is not a login or encryption. Use `wss://` for TLS.

> Security: the browser sends cookies with this request, and CORS does **not** apply to WebSocket. The server must check the `Origin` header itself. Otherwise another website can open a socket as the logged-in user.

## Many servers
An open connection lives on **one** server. If Asha is on server 1 and Ravi is on server 2, a message must cross. A **pub/sub** system does this: servers subscribe to topics, and it passes each published message to all subscribers.

```graph
node Asha 0 0 user
node Server 1 1 0 server
node Pub/sub 1 1 queue
node Server 2 1 2 server
node Ravi 0 2 user
Asha -> Server 1
Server 1 -> Pub/sub
Pub/sub -> Server 2
Server 2 -> Ravi
start Server 1: holds Asha
start Server 2: holds Ravi
step Asha sends a message for Ravi. Server 1 looks at its own connections, and Ravi is not there. | Asha -> Server 1: hi, Ravi | Server 1: holds Asha, !Ravi?
step Without a link between the servers, the message ends here. Ravi sees nothing, and nobody gets an error. | *Ravi | Server 1: holds Asha, !message stuck
step Now with pub/sub. Server 2 holds the connection of Ravi, so it subscribes to messages for him. | Server 2 -> Pub/sub: subscribe Ravi | Pub/sub: *Ravi: server 2 | Server 1: holds Asha
step Asha sends again. Server 1 does not need to know where Ravi is. It only publishes. | Asha -> Server 1: hi, Ravi | Server 1 -> Pub/sub: for Ravi: hi
step Pub/sub passes the message to every server that subscribed to Ravi. Here this is server 2. | Pub/sub -> Server 2: for Ravi: hi | Server 2: holds Ravi, *hi | Pub/sub: Ravi: server 2
step Server 2 holds the open connection, so it can push the message at once. | Server 2 -> Ravi: hi | Ravi: *hi | Server 2: holds Ravi
```

Other things that you need in production, explained with numbers in "WebSocket and SSE at scale: frames, memory, slow clients and deployments":

1. **Heartbeats.** Proxies close idle connections, often after about a minute. A ping also finds dead clients.
2. **Reconnect with random delay.** After a deploy, thousands of clients return together.
3. **Catching up.** Give each message a number, so that a client can ask for "everything after 42".
4. **A limit for slow clients.** Do not let unsent messages fill the memory.

## How to choose
- New data every few minutes: polling.
- The server speaks, the client listens: SSE.
- Both speak often, such as chat, games or shared editing: WebSocket.
- Another **server** must be told: a webhook, not an open connection.

> Follow-up: *you use SSE for a chat. How does the user send a message?* With a normal POST. SSE for receiving plus POST for sending is a good design, and simpler to run than WebSocket.

```real
Where: A cricket score page has 200,000 open viewers. The server speaks and the viewers listen, so Server-Sent Events fit well. The comment box on the same page sends normal POST requests.
Problem: One server restarts, and 50,000 viewers reconnect in the same second and all ask for the full score. The other servers become slow, drop connections, and create even more reconnects.
Fix: Wait a random and growing time before each new try. Reset this time only after the connection has been healthy for a while, not at the first success. Send only what was missed, and restart servers one by one.
Story: On 1 June 2025 the T3 Chat app was unusable for hours. Its backend Convex was overloaded and dropped WebSockets. The clients reconnected at once and repeated all queries, because each successful connection reset their waiting time. | https://news.convex.dev/how-convex-took-down-t3-chat-june-1-2025-postmortem/
```

@@lesson Mock interview: HTTP, HTTPS and TLS
Answer aloud first. Then read the answer, and notice what the next question attacks.

## Chain 1: the lock icon
**What does the lock in the browser tell the user?**

The connection is encrypted, and the server has proved that it controls the domain name in the address bar. It says nothing about honesty. A phishing site can have it too.

**How exactly did the server prove it?**

It sent a certificate that connects the name to a public key, signed by a CA that the browser trusts. Then it signed the handshake with the matching private key. The certificate alone is public, so only this signature proves ownership.

**Why does the browser trust that CA?**

Its root certificate is in the trust store of the browser or operating system. The site certificate is normally signed by an intermediate, and the intermediate by the root.

**If one CA in that store is hacked, what happens?**

It could sign a certificate for any domain. Protections are Certificate Transparency logs, which make every public certificate visible, CAA records, which honest CAs must respect, and browsers that remove the bad CA. This weakness is real: the system is as strong as its weakest CA.

**Weak answer:** "The lock means the site is safe."

## Chain 2: the payment that ran twice
**A mobile app sends POST /payments and gets a timeout. What should it do?**

It does not know the result. A blind retry may charge twice, and doing nothing may lose the payment. So the request needs an idempotency key, which the app creates once and sends again with each retry.

**What does the server do with the key?**

In the same database transaction, it saves the key with a unique constraint and creates the payment. If the key exists, it returns the saved result.

**Two copies of the request arrive at the same moment. Is it still safe?**

Yes, because of the unique constraint. One insert wins. The other fails or waits, and then the server returns the first result, or 409 if the first one is still running. "Check first, then insert" without the constraint would not be safe.

**Would PUT solve it without a key?**

If the client chooses the ID, yes: `PUT /payments/abc-123` can be repeated. The ID then has the job of the key. But the server must really treat the second request as a repeat and not charge the card again. The method name alone does nothing.

**Weak answer:** "I disable the button after the first click." That does not help with network retries.

## Chain 3: the stale page
**After a deploy, some users see a broken page. A reload with Ctrl+F5 fixes it. Why?**

They have an old HTML page or an old script in the cache. The old HTML asks for `app.3f9c.js`, which no longer exists after the deploy.

**How should the headers look?**

The HTML gets `no-cache`, so the browser checks each time. The hashed files get one year and `immutable`, because a new version has a new name.

**You set this. Some users still have the problem for minutes after each deploy.**

They opened the page before the deploy, and the page loads another part later. Or, during a rolling deploy, one server has the new HTML and another has only the old files. I keep the files of the last versions available, for example in object storage, and upload new assets **before** the new HTML.

**Last month we cached the HTML for a year by mistake. How do we fix it for those browsers?**

I can purge the CDN, but I cannot reach into a browser. A user who reloads will revalidate. For the others, a new URL helps, or a `Clear-Site-Data` header on another request that the browser still makes to our site. That is why long lifetimes belong only on names that change.

**Weak answer:** "Tell the users to clear the cache."

## Chain 4: where to keep the login
**Where do you store a login token in a web app?**

In a cookie with `HttpOnly`, `Secure` and `SameSite=Lax`. Scripts cannot read it, so XSS cannot copy it.

**So XSS is no longer a problem?**

It is. The script runs in the page and can send requests, and the browser adds the cookie. The attacker acts as the user while the page is open. HttpOnly only stops them from taking the token away.

**With cookies you now have CSRF. Is SameSite=Lax enough?**

It stops cross-site POSTs. It does not help if a GET changes data, or if the attack comes from another subdomain of the same site. For important actions I add a CSRF token, and I check the `Origin` header.

**A user clicks "log out on all devices". How does it work with your design?**

With server sessions, I delete all sessions of this user. With JWTs, I cancel the refresh tokens, and the access tokens live on for up to 15 minutes. If that is too long, I store a "valid after" time per user and compare it with `iat`. That is a lookup again, so sessions may be the simpler choice.

**Weak answer:** "JWT in localStorage, because it is stateless", with no risk named.

## Chain 5: HTTP/2 and HTTP/3
**Why is HTTP/2 faster than HTTP/1.1?**

It sends many requests at the same time on one connection, and it compresses headers. In HTTP/1.1 a connection handles one request at a time.

**Is it always faster?**

No. For one large file there is little difference. On a network with loss it can be slower, because all streams share one TCP connection, and TCP must deliver in order.

**You said HTTP/2 has separate streams. Why does one lost packet stop all of them?**

TCP does not know about streams. It sees one row of bytes, and it holds back everything after the gap. QUIC knows the streams, so in HTTP/3 only the stream with the missing data waits.

```timeline
unit ms
HTTP/2 stream A: 0-40 data; 40-140! packet lost; 140-180 data
HTTP/2 stream B: 0-40 data; 40-140! waits for A; 140-180 data
HTTP/3 stream A: 0-40 data; 40-140! packet lost; 140-180 data
HTTP/3 stream B: 0-80 data, not affected
```

**We turn on HTTP/3. How does the browser learn about it, and what if UDP is blocked?**

It connects with HTTP/2 first and sees the `Alt-Svc` header, or it reads a DNS HTTPS record. If QUIC does not work, it uses HTTP/2 over TCP. So we must always keep that running.

**Weak answer:** "HTTP/3 is faster because UDP is faster." The reasons are the shorter handshake and the independent streams.

## Chain 6: the certificate night
**At 2 a.m. all clients report certificate errors. What do you check first?**

The dates of the certificate that the server really sends: `openssl s_client -connect host:443 -servername host`, and then `openssl x509 -noout -dates`. Expiry is the most likely cause, because everybody fails at the same moment.

**It is expired, but the renewal job says "success" ten days ago.**

Then the new file is on the disk, but the process still has the old one in memory. I reload the server and check from outside again. If there are several servers, I check each one.

**After the reload, browsers work, but a Java partner still fails.**

I suspect the chain. The new file may contain only our certificate without the intermediate. Browsers often find it themselves, and Java does not by default. I configure the full chain. If the CA has moved to a new root, an old Java trust store may not know it either.

**How do you make sure it never happens again?**

Renewal with an automatic reload, an outside check of the served certificate with alerts at 14 and 7 days, and a list of all certificates with an owner. Public lifetimes are getting shorter, so a manual step will fail sooner or later.

**Weak answer:** "Ask the partner to turn off certificate checks for now."
@@lesson CORS lab: broken requests, exact messages and fixes
The earlier CORS lesson explained the rules. This one is practice. A page on `http://localhost:3000` called an API on `http://localhost:4000`, and the API was broken in a different way each time. The messages below come from a real run in Microsoft Edge 159. Chrome uses the same engine, so its text is the same or very similar.

## What your code sees
In every blocked case, `fetch` failed with the same words:

```text
TypeError: Failed to fetch
```

The reason is only in the console, on purpose. A script should not learn details about another site. So your error log from users can never tell you *which* CORS rule failed. You must repeat the request yourself.

## The broken requests
Remember that a *preflight* is the OPTIONS request in which the browser first asks for permission. Each message starts with "Access to fetch at ... from origin ... has been blocked by CORS policy:". Here is the part that matters:

| No. | Message after that | Cause | Fix on the server |
|---|---|---|---|
| 1 | No 'Access-Control-Allow-Origin' header is present | Header missing | Add the exact origin |
| 2 | The **same** message | The API crashed with 500, and the error page had no header | Fix the crash, and add the headers to errors too |
| 3 | has a value 'http://localhost:3000/' that is not equal to the supplied origin | A slash at the end | An origin has no path and no slash |
| 4 | Response to preflight request doesn't pass access control check: It does not have HTTP ok status | The login check answered OPTIONS with 401 | Answer the preflight before the login check |
| 5 | Request header field content-type is not allowed by Access-Control-Allow-Headers | JSON body, header not listed | List `content-type` |
| 6 | Method PUT is not allowed by Access-Control-Allow-Methods | Method not listed | List `PUT` |
| 7 | must not be the wildcard '*' when the request's credentials mode is 'include' | Cookies together with `*` | Send the exact origin |
| 8 | 'Access-Control-Allow-Credentials' header in the response is '' which must be 'true' | Cookies, but no permission for them | Send `true` |
| 9 | contains multiple values, but only one is allowed | Proxy **and** application add it | Keep it in one place |
| 10 | Redirect is not allowed for a preflight request | `/items` redirects to `/items/`, or http to https | Call the final URL |

Firefox uses other words, for example "Reason: CORS header 'Access-Control-Allow-Origin' missing". The causes are the same.

## Two problems without an error message
**A header that is `null`.** The API sent `X-Total-Count: 42`, the network tab showed it, but the script read `null`. Scripts may read only a few standard headers. The server must name the others:

```http
Access-Control-Expose-Headers: X-Total-Count
```

**The `no-cors` trap.** Somebody adds `mode: 'no-cors'`, and the red message disappears. This was the result:

```text
type=opaque status=0 body=""
```

The request was sent, but the script can read nothing. `no-cors` does not solve the problem. It hides it.

## A server that gets it right
```js
const http = require('http');
const ALLOWED = new Set(['http://localhost:3000']);      // exact values, no slash at the end

function cors(req, res) {                                // returns true when it has answered
  res.setHeader('Vary', 'Origin');
  if (!ALLOWED.has(req.headers.origin)) return false;
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Expose-Headers', 'X-Total-Count');
  if (req.method !== 'OPTIONS' || !req.headers['access-control-request-method']) return false;
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE');
  res.setHeader('Access-Control-Allow-Headers', 'content-type, authorization');
  res.setHeader('Access-Control-Max-Age', '600');
  res.writeHead(204).end();
  return true;
}

http.createServer((req, res) => {
  if (cors(req, res)) return;                            // first, before the login check
  if (!req.headers.authorization) return res.writeHead(401).end('who are you?');
  if (req.url === '/crash') return res.writeHead(500).end('boom');
  res.setHeader('X-Total-Count', '42');
  res.end('[]');
}).listen(4000);
```

In the same browser test, the PUT with JSON and credentials worked, and the count was readable. The 401 and the 500 arrived as normal responses, so the page could show a useful message. That is the point of adding CORS headers **before** anything can fail.

## Order of work
```flow
Network tab: is there an OPTIONS? > Its status and headers > Then the real request > Its status > Repeat with curl
```

1. If the OPTIONS request is red, ignore the real request for now.
2. If the real request has status 500 or 502, forget CORS and fix the server.
3. Repeat with `curl -i` and an `Origin` header, first through the public address and then directly at the application. If only one of them has the header, you know which layer removes or adds it.
4. "It works on localhost" often means that a development proxy makes everything one origin. Production does not have this proxy.

> Interview line: "I read the exact message, then I look at the preflight, then at the status of the real request. The fix is on the server or in the proxy, never a browser extension that turns CORS off."

```real
Where: A clinic moves its booking page to a new address, `booking.clinic.example`. The API stays at `api.clinic.example`. The API has a list of allowed origins, and the reverse proxy in front adds CORS headers as well.
Problem: The new page fails with "No 'Access-Control-Allow-Origin' header". A developer adds the header in the application, and now the message says "contains multiple values", because the proxy was adding it for some paths.
Fix: Decide on **one** place, normally the application, because it knows the routes. Remove the header from the proxy, and check with `curl -i -H 'Origin: ...'` at both layers.
Problem: Bookings work in the morning and fail at lunch with the same CORS message. At lunch the API is overloaded, and the proxy sends its own 502 page without CORS headers.
Fix: Read the status in the network tab first. Fix the overload, and let the proxy add the headers only to the error pages that it creates itself.
```
@@lesson Web performance: critical path, Core Web Vitals and a caching plan
"The page is slow. What do you do?" is a favourite question, because it touches DNS, TCP, TLS, HTTP and the browser at once.

## What the user must wait for
```graph
node HTML 0 1
node CSS 1 0 bad
node Script in head 1 2 bad
node First text 2 1
node Main image 3 1
HTML -> CSS
HTML -> Script in head
CSS -> First text: blocks drawing
Script in head -> First text: blocks parsing
First text -> Main image
```

- **CSS blocks drawing.** The browser does not want to show an ugly page first.
- **A normal script in the head blocks reading the HTML.** With `defer` it loads in parallel and runs after the HTML is read, in order. With `async` it runs as soon as it arrives, in any order.
- This chain is called the **critical rendering path**. Make it shorter, smaller, or start its parts earlier.

## The three numbers
Google's Core Web Vitals describe what users feel. A page is good if at least 75% of visits reach the target:

| Metric | Question | Good | Usual causes of a bad value |
|---|---|---|---|
| **LCP** | When is the largest image or text visible? | 2.5 s or less | Slow server, image found late, blocking files |
| **INP** | How fast does the page react to a click or key? | 200 ms or less | Long JavaScript tasks |
| **CLS** | Does the page jump while loading? | 0.1 or less | Images without size, late banners |

The 75th percentile matters because an average hides slow phones. Measure real users (**field data**) to know whether there is a problem, and use a **lab** test such as Lighthouse to find out why. INP needs a real person who clicks, so a loading test cannot measure it.

## A worked example
The round trip is 100 ms. The main image is written in the CSS as a background, so the browser finds it only after the CSS has arrived.

```timeline
unit ms
Before, HTML: 0-300 DNS, TCP, TLS; 300-600 HTML
Before, CSS: 600-800 CSS
Before, image: 800-1400! big image, found late
After, HTML: 0-300 DNS, TCP, TLS; 300-600 HTML
After, CSS: 600-800 CSS
After, image: 600-850 image
```

Two changes moved the image from 1,400 ms to 850 ms:

1. **Find it early**: use an `<img fetchpriority="high">` in the HTML, or `<link rel="preload">`. Never use `loading="lazy"` on the main image.
2. **Make it smaller**: a modern format, and the right size for a phone.

The next target is the first 600 ms. A CDN near the user makes the connection round trips shorter, and a cached page removes server time.

## Reading the network tab
| Phase in DevTools | A long bar means |
|---|---|
| Queueing, Stalled | Too many requests per host, or low priority |
| Initial connection, SSL | No reuse, or a far server |
| Waiting for server response (TTFB) | Slow backend, or no cache |
| Content Download | File too big, or slow network |

Turn on "Disable cache" for the first visit and turn it off for the second. Use the slow network and slow CPU settings, because your laptop is faster than your users' phones. **Copy as cURL** lets you repeat one request in a terminal.

## A caching plan for a shop
| What | Header | Reason |
|---|---|---|
| `app.3f9c.js`, `style.a1b2.css` | `public, max-age=31536000, immutable` | A new version has a new name |
| Product images | `public, max-age=86400` | A day-old picture is fine |
| Product page | `public, max-age=0, s-maxage=60, stale-while-revalidate=300` | The CDN answers, the browser asks again |
| Search results | `public, s-maxage=30` | Popular searches repeat |
| Basket, account | `private, no-store` | Personal |

The product page can be public only if it contains nothing personal. Load the name and the basket count with a separate request.

## Fast fixes, in order of value
1. Send less JavaScript. It must be downloaded, read **and** run.
2. Give images `width` and `height`, so the page does not jump.
3. Compress text with Brotli or gzip.
4. Split long tasks, so that the browser can react between them.
5. Check third-party scripts for chat, ads and statistics. Each one competes with your own code.

> Common mistake: "We use a CDN, so it is fast." A CDN shortens the way. It does not help with 2 MB of JavaScript on a cheap phone.

```real
Where: A news site opens from a link in a chat app. The reader is on a cheap phone with a weak signal and leaves if nothing appears within a few seconds. The largest element is the photo above the headline.
Problem: The office measures a perfect score, but real users report a slow page. The office has new laptops, a fast line and a warm cache. The photo is also loaded lazily, by a rule that applies to all images.
Fix: Collect LCP, INP and CLS from real visits, split by phone and desktop, and look at the 75th percentile. Load the first photo with high priority, and the others lazily. Set a size limit for JavaScript in the build.
Problem: Readers click the wrong link, because an advert loads late and pushes the text down. The page looked ready, so they had already started to tap. The CLS value is far above 0.1.
Fix: Reserve the space for the advert before it loads, with a fixed height in the CSS. If no advert comes, leave the space empty or fill it with a link to another article.
Story: Vodafone sent half of its paid traffic to a faster version of a landing page that looked the same. LCP improved by 31%, from 8.3 to 5.7 seconds, and sales rose by 8%. The team moved work from the browser to the server and used smaller images. | https://web.dev/case-studies/vodafone
```
@@lesson Security headers and Content Security Policy in practice
Security headers are instructions from your server to the browser. They do not repair a bug, but they can turn a serious bug into a small one.

## The headers to know
| Header | Example | What it stops |
|---|---|---|
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` | Later visits over plain HTTP |
| `Content-Security-Policy` | See below | Scripts you did not approve |
| `X-Content-Type-Options` | `nosniff` | Guessing that a text file is a script |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | Sending your full URL to other sites |
| `Permissions-Policy` | `camera=(), geolocation=()` | Use of features the page does not need |
| `frame-ancestors` in the CSP | `'none'` | Your page inside a foreign frame |

`X-XSS-Protection` is an old header for a filter that current browsers do not have. Do not depend on it.

## A modern CSP uses a nonce
How can the browser tell your script from an injected one? By a secret mark, the **nonce** ("number used once"). The server creates a new random value for **each response** and puts it in the header and in its own script tags:

```http
Content-Security-Policy: default-src 'self'; script-src 'nonce-r4nd0m'; object-src 'none'; base-uri 'none'
```

```html
<script nonce="r4nd0m">startApp()</script>
<script>stealData()</script>
```

```seq
Browser -> Server: GET /comments
note: Server creates nonce r4nd0m for this response
Server --> Browser: CSP header + page with an attack
note: Script with the right nonce runs
note: Injected script has no nonce, so it is blocked
```

The attacker's text is stored earlier and cannot know a value that is created later. This was tested in Edge 159, and the console showed:

```text
Executing inline script violates the following Content Security Policy directive
'script-src 'nonce-r4nd0m''. ... The action has been blocked.
```

In the same test, `<button onclick="...">` and `eval()` were blocked too. An image and a `fetch` to another host failed, because `img-src` and `connect-src` were not set, and then `default-src` is used.

## The mistakes that make a CSP useless
- `script-src 'unsafe-inline'` without a nonce. It allows exactly what the attacker injects.
- **One fixed nonce** in the configuration, or a cached page. Then the attacker can read the nonce and use it.
- A long list of allowed hosts. If one of them serves files from other people, the attacker loads a script from there.
- No `base-uri`. An injected `<base>` tag can change where your relative script URLs point.

## How to introduce it without breaking the site
Start with a header that only reports:

```http
Content-Security-Policy-Report-Only: script-src 'self'; report-uri /report
```

The page works as before, and the browser sends a report for each problem. A real one, shortened:

```json
{"csp-report": {"document-uri": "http://localhost:3000/ro",
  "effective-directive": "script-src-elem", "disposition": "report",
  "blocked-uri": "inline", "line-number": 1}}
```

1. Collect reports for some weeks. Many come from browser extensions, so look for patterns, not for zero.
2. Move inline event handlers into script files.
3. Add the nonce in the page template.
4. Switch on the blocking header for a small part of the traffic, then for all.
5. Keep reports on. A new report after a release is an early warning.

`report-uri` is the older way and still works widely. `report-to` is the newer one. Many sites send both.

## HSTS needs care
The browser remembers HSTS for the full `max-age`, and you cannot reach into it. Sending `max-age=0` removes the rule, but only in browsers that visit your site again over HTTPS. With `includeSubDomains`, an old internal tool that has only HTTP stops working. So start with 5 minutes, then a week, then a year. Add `preload` only when **every** subdomain has HTTPS, because removal from the browser lists takes a long time.

## Check a site
```bash
curl -sI https://example.com | grep -iE 'strict-transport|content-security|x-content-type|referrer'
```

Check error pages too. They are often created by a different layer without the headers.

> Good answer: "Escaping output is the fix for XSS. The CSP is the second wall for the day we forget to escape." A person who says that CSP replaces escaping has not understood it.

```real
Where: A payment page of a small shop loads its own script, a chat widget and a statistics tool. Any of these scripts can read what the customer types into the card field, because all of them run with the rights of the page.
Problem: The company behind the chat widget is hacked, and its script now also sends card numbers to a foreign host. Your own code did not change, so your tests see nothing.
Fix: Keep the payment page free of scripts that it does not need. Allow the rest by nonce, limit `connect-src` and `form-action` to known hosts, and put the card field in the payment provider's own frame.
Problem: The policy is switched on for everybody on a Friday, and the login button stops, because it used `onclick`. Nobody can log in, and support is closed until Monday.
Fix: Run in report-only mode first, and test every flow, also login with another provider. Release on a weekday morning, for a small part of the traffic, with a fast way back.
Story: GitHub described its CSP work in 2016. It removed `self` from `script-src` and allowed scripts only from its CDN. One problem was a surprise: limiting `form-action` broke the OAuth login for other apps, because the form ended in a redirect to a foreign site. | https://blog.github.com/engineering/platform-security/githubs-csp-journey/
```
@@lesson Single sign-on and passkeys: OIDC, SAML and WebAuthn
The login lesson showed one app with one provider. In a company, one login opens many apps. This is **single sign-on (SSO)**. And with passkeys, the password can disappear completely.

## The roles
- **Identity provider (IdP)**: knows the users and checks the login.
- **Your app**: trusts the signed answer of the IdP. It is called *relying party* in OIDC and *service provider* in SAML.

Why is the second app opened without a login? Because the browser still has a session **at the IdP**:

```seq
Browser -> Mail app: open, no session
Mail app --> Browser: go to the IdP
Browser -> IdP: password + second factor
IdP --> Browser: IdP session cookie + answer for Mail
Browser -> Wiki app: open, no session
Wiki app --> Browser: go to the IdP
Browser -> IdP: sends the IdP cookie
IdP --> Browser: answer for Wiki, no login form
```

## OIDC or SAML?
| | OpenID Connect | SAML 2.0 |
|---|---|---|
| Age | 2014 | 2005 |
| Format | JSON, ID token is a JWT | XML, signed assertion |
| Common in | New web and mobile apps | Older company software |
| Travels by | Code in the URL, then a server call | Usually a form POST through the browser |
| Finding keys | A well-known URL with JSON | Metadata file, exchanged before |

For a new app, choose OIDC. If you sell to large companies, some will ask for SAML. Then use a tested library, because safe checking of XML signatures is hard.

## Check the answer
For an ID token, all of these must pass:

1. The **signature**, with a key from the provider's published list and an algorithm that you expect.
2. `iss` is exactly your provider.
3. `aud` is **your** client ID. Otherwise a token made for another app would open yours.
4. `exp` is in the future.
5. `nonce` is the value that you sent with this login.

Then use `iss` + `sub` as the user's identity. An email address can change or be given to a new employee.

## Logout and leaving the company
Three sessions exist: in the app, at the IdP, and in the other apps. A click on "log out" ends the first one. If the IdP session lives on, one click logs the user in again.

A bigger question: an employee leaves on Friday. The IdP account is closed, but the app session is valid for 30 days. So keep app sessions short, or let the IdP tell the apps. **SCIM** is a standard API that creates and removes accounts in each app.

## Passkeys
A passkey is a **key pair** for one site. The private key stays in the phone, computer or password manager. The server stores only the public key. The standard in the browser is **WebAuthn**.

```seq
Browser -> Server: I want to log in
Server --> Browser: random challenge
Browser -> Phone key: sign this for bank.example
note: The user confirms with a finger, face or PIN
Phone key --> Browser: signature
Browser -> Server: signature + the real origin
note: Server checks challenge, origin and signature
```

This small model shows the idea. It is not the real message format:

```js
const { generateKeyPairSync, randomBytes, sign, verify } = require('crypto');
const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const challenge = randomBytes(32).toString('base64url');   // server: new for each login

function phoneSigns(challenge, originInBrowser) {          // the browser adds the origin
  const data = Buffer.from(JSON.stringify({ challenge, origin: originInBrowser }));
  return { data, signature: sign('sha256', data, privateKey) };
}
function serverChecks({ data, signature }) {
  if (!verify('sha256', data, publicKey, signature)) return 'bad signature';
  const got = JSON.parse(data);
  if (got.challenge !== challenge) return 'old or wrong challenge';
  if (got.origin !== 'https://bank.example') return 'wrong origin: ' + got.origin;
  return 'welcome';
}
console.log(serverChecks(phoneSigns(challenge, 'https://bank.example')));
console.log(serverChecks(phoneSigns(challenge, 'https://bank-login.example')));
console.log(serverChecks(phoneSigns('recorded-yesterday', 'https://bank.example')));
```

```text
welcome
wrong origin: https://bank-login.example
old or wrong challenge
```

| Attack | Password | Passkey |
|---|---|---|
| Fake website | User types it | The browser does not offer it for another domain |
| Database stolen | Hashes can be guessed | Public keys are useless for login |
| Reused on other sites | Very common | Impossible, one key pair per site |
| Recorded and sent again | Works | The challenge is new each time |

The fingerprint never leaves the device. It only unlocks the key.

**The hard part is recovery.** A user loses the phone. Many passkeys are synchronised through the user's account at the platform or password manager, but not all. Allow several passkeys for each account, and protect the recovery way. If "forgot passkey" sends a simple SMS code, attackers will use that door.

> Follow-up: *is a passkey one factor or two?* It can be two in one step: something you have (the device with the key) and something you are or know (finger, face or PIN).

```real
Where: A company with 300 employees uses a mail service, a wiki, a payroll system and its own booking app. Employees want one login. The security team wants one place where access can be closed.
Problem: Someone left three weeks ago and can still open the booking app. The account at the identity provider is closed, but the app never asks again, because its own session lives for 90 days.
Fix: Shorten the app session and check again with the IdP when it ends. Connect the app to SCIM or a similar feed, so that closing the account also ends its sessions. Test this with a real test user each quarter.
Problem: After the change to passkeys, support gets many calls from people with a new phone. They have no password any more, and the old phone with the passkey is lost or sold.
Fix: Ask each user to add a second passkey, and create a recovery process with a real identity check before the launch. Practise it with the support team first.
Story: The Japanese art platform pixiv reported that sign-in with a passkey succeeded in about 99% of tries, against about 70% with user name and password. After a successful login, a screen offers to create a passkey. | https://web.dev/case-studies/pixiv-passkeys
```

@@lesson One request in bytes: HTTP/1.1, HTTP/2 and HTTP/3
The meaning of a request is the same in all three versions: a method, a path, headers and a body. Only the **bytes** differ. We send this request three times and look at every byte. The HTTP/2 bytes come from a real conversation that I recorded with a Node.js 24 server on my machine.

```http
GET /hello HTTP/1.1
Host: shop.test
Cookie: sid=7f3a91c2

```

As HTTP/1.1 these are 62 bytes of text. The next request on the same connection is another 62 bytes, with the same host and the same cookie. Real browser requests carry 500 to 2,000 bytes of headers, and most of them repeat each time.

## HTTP/2: how a connection begins
```seq
Client -> Server: PRI * HTTP/2.0 (24 fixed bytes)
Client -> Server: SETTINGS (empty = all defaults)
Client -> Server: HEADERS stream 1, 35 bytes
Server --> Client: SETTINGS: max 100 parallel streams (set in my test)
Server --> Client: SETTINGS with ACK flag
Server --> Client: HEADERS stream 1, DATA stream 1 (end)
```

The first 24 bytes look like an HTTP/1.1 request with an impossible method. An old server answers with an error and does not misunderstand what follows. Over TLS both sides already agreed on `h2` during the handshake, so no round trip is lost. The field for this is called **ALPN**: the client lists its protocols, and the server picks one. The client may send its first request before it has seen the server's SETTINGS.

## HPACK, byte by byte
**HPACK** is how HTTP/2 makes headers short. Both sides keep the same numbered tables of headers, and the sender sends the number instead of the text. This is the HEADERS frame for stream 1:

```text
00 00 23   length 35
01         type HEADERS
05         flags: END_STREAM (1) + END_HEADERS (4)
00 00 00 01                                stream 1
82                                         :method GET      (static table, entry 2)
86                                         :scheme http     (static table, entry 6)
44 06 2f 68 65 6c 6c 6f                    :path /hello     (name from entry 4, value here, remember)
41 09 73 68 6f 70 2e 74 65 73 74           :authority shop.test   (name from entry 1, remember)
60 0c 73 69 64 3d 37 66 33 61 39 31 63 32  cookie sid=7f3a91c2    (name from entry 32, remember)
```

HPACK works with two tables:

- The **static table** has 61 fixed entries, such as "2 = `:method: GET`". Both sides know it from the RFC.
- The **dynamic table** starts empty. "Remember" adds a header to it. The newest entry has number 62 and older ones move up.

After this frame, both sides hold the same three new entries:

```cells
Dynamic table: 62 cookie: sid=7f3a91c2, 63 :authority: shop.test, 64 :path: /hello
```

The **same** request again, on stream 3, is five bytes:

```text
00 00 05  01  05  00 00 00 03
82 86 c0 bf be      GET, http, entry 64, entry 63, entry 62
```

| | First request | Second request |
|---|---|---|
| HTTP/1.1 | 62 bytes | 62 bytes |
| HTTP/2, frame header included | 44 bytes | **14 bytes** |

**Hit, miss and eviction.** If the header is in a table (hit), one or two bytes are sent. If only the name is there, the value is written out. If nothing matches, both are written. The dynamic table has 4,096 bytes by default, and each entry counts as name + value + 32 bytes. When it is full, the oldest entries fall out. A cookie of 5 KB is larger than the whole table: adding it **empties** the table, and the cookie is sent in full each time.

Secrets need care. A header can be marked **never indexed**, and then no proxy on the way may store it in a table either. Libraries use this for short secrets that an attacker could try to guess.

## Two windows control the body
A fast sender must not flood a slow receiver. So the receiver gives **credit**, the *window*: the number of bytes that may still be sent. Each DATA frame uses some of it, and a WINDOW_UPDATE frame gives new credit. A sender may send DATA only if **both** the stream and the whole connection have credit. Each starts with 65,535 bytes. HEADERS frames do not count.

I asked the same server for 100,000 bytes and sent no WINDOW_UPDATE:

```text
DATA 16384   total 16384
DATA 16384   total 32768
DATA 16384   total 49152
DATA 16347   total 65499
(silence)
```

Why 65,499 and not 65,535? The two earlier answers had 18 bytes each. The new stream had its full 65,535, but the **connection** had only 65,535 - 36 = 65,499 left. The smaller number wins. After I sent WINDOW_UPDATE with 40,000 for stream 0 (the connection) **and** for stream 5, the other 34,501 bytes came. The same story with both credits after each step:

```graph
node Client 0 0 laptop
node Server 1 0 server
Client -> Server
start Server: connection 65,499, stream 65,535
start Client: 0 bytes
step The client asks for 100,000 bytes on stream 5. Two earlier answers have already used 36 bytes of the connection credit. | Client -> Server: GET 100,000 bytes
step The first DATA frame. Every byte counts twice: for its stream and for the connection. | Server -> Client: DATA 16,384 | Server: *connection 49,115, *stream 49,151 | Client: 16,384 bytes
step Two more full frames. Both credits become smaller by the same amount. | Server -> Client: 2 x DATA 16,384 | Server: connection 16,347, stream 16,383 | Client: 49,152 bytes
step The next frame is a little smaller, because the connection allows only 16,347 bytes. | Server -> Client: DATA 16,347 | Server: !connection 0, stream 36 | Client: 65,499 bytes
step Silence. The stream still has 36 bytes, but the connection has nothing. No packet is lost, and still nothing moves. | !Server
step The client gives new credit, 40,000 bytes for the connection and 40,000 for the stream. | Client -> Server: 2 WINDOW_UPDATE | +Server | Server: *connection 40,000, *stream 40,036
step The server can send the rest at once. | Server -> Client: 34,501 bytes | Server: connection 5,499, stream 5,535 | Client: *100,000 bytes
```

This has a consequence for design. Speed is at most window divided by round trip:

- 65,535 bytes at 1 ms is 524 Mbit/s. Nobody notices a limit in one data centre.
- 65,535 bytes at 100 ms is **5.2 Mbit/s**, on any link.

So a gRPC stream between regions can be slow while TCP is fine and no packet is lost. Browsers announce large windows. For server libraries, look for "initial window size" or automatic tuning.

One slow reader is a second trap. If a program stops reading stream 5, that stream blocks after its window. But if the library also delays credit for the **connection**, all other streams stop too.

## HTTP/3: the same idea, without one order for all
QUIC already has streams, lengths, flow control and "end of stream". So an HTTP/3 frame has only a type and a length, and no stream ID:

```text
01 25               HEADERS, length 37
00 00               this block uses no dynamic entries
d1                  :method GET       (static entry 17)
d6                  :scheme http      (static entry 22)
51 06 2f 68 ...     :path /hello      (name from entry 1)
50 09 73 68 ...     :authority        (name from entry 0)
55 0c 73 69 ...     cookie            (name from entry 5)
```

I built these bytes by hand from RFC 9204. A real client would use `https` (entry 23), because HTTP/3 always runs over TLS.

Why does HTTP/3 not use HPACK? HPACK needs all header blocks in the **same order** on both sides. In QUIC, stream 3 may arrive before stream 1. With HPACK, stream 3 could point to an entry that is not there yet. **QPACK** therefore sends table changes on a stream of their own:

```layers
Control stream (type 0x00) | SETTINGS first, later GOAWAY
QPACK encoder stream (type 0x02) | "Add this entry to the table"
QPACK decoder stream (type 0x03) | "I have processed it"
Request streams | HEADERS and DATA of one request each
```

The two bytes `00 00` say how many table entries this request needs. If they have not arrived, the request must wait. The sender may avoid that and write the header in full. This is a choice between fewer bytes and no waiting. The dynamic table is off (size 0) until the receiver allows it in its SETTINGS.

## Ending one request, or the whole connection
| Wish | HTTP/1.1 | HTTP/2 | HTTP/3 |
|---|---|---|---|
| Cancel one request | Close the TCP connection | RST_STREAM with an error code | Reset that QUIC stream |
| Stop taking new requests | `Connection: close` | GOAWAY with the last stream ID | GOAWAY on the control stream |
| Safe to repeat? | Unclear | Streams **above** the ID in GOAWAY were not processed | Requests with the ID **or above** were not processed |

GOAWAY is valuable in a deployment. The server says "I may have worked on streams up to 41, and on nothing above". The client can send stream 43 again on a new connection without any doubt, even if it is a POST. The error code `REFUSED_STREAM` gives the same promise for one stream. HTTP/1.1 has nothing like this.

> Follow-up: *is HTTP/2 always faster?* No. For one large file it is about equal. With packet loss it can be slower than six HTTP/1.1 connections, because one lost packet holds back all streams of its single TCP connection.

```real
Where: A photo app uploads originals to a server on another continent. The team moved the endpoint from HTTP/1.1 to HTTP/2 to "make it faster".
Problem: Uploads become slower for users with fast lines who are far away. TCP shows no loss. The server gives each stream a fixed window of 64 KB, so at 120 ms the speed cannot pass 4.4 Mbit/s.
Fix: Raise the initial stream and connection windows on the receiving side, or turn on automatic tuning. Test with a simulated delay, because a test in the same city never shows this limit.
Problem: An internal gRPC service restarts during each deployment, and callers see a short row of errors.
Fix: Send GOAWAY, finish the open streams, then exit. Let the client library repeat streams that the server says it did not process.
Story: Cloudflare measured slow HTTP/2 uploads on a path with 200 Mbit/s and 40 ms. The buffer behind the HTTP/2 window was fixed at 128 KB, while TCP grows its buffers by itself. After the window could grow automatically, HTTP/2 was as fast as HTTP/1.1 or slightly faster in the same test. | https://blog.cloudflare.com/delivering-http-2-upload-speed-improvements/
```


@@lesson TLS up close: tickets, 0-RTT and how the chain is checked
"How TLS works" explained the first handshake. This lesson covers what happens on the **second** visit, and how a client really decides that a certificate is good. All outputs come from OpenSSL 3.0 and a small test CA on my machine.

## Why a second handshake can be cheaper
In a full handshake the server sends its certificates and signs. The signature is the most expensive step for a server, and the certificates are most of the bytes. If both sides still share a secret from last time, neither is needed. So after the first handshake the server gives the client a **ticket**, and the client shows it on the next visit:

```seq
Client -> Server: ClientHello
Server --> Client: ServerHello, certificates, signature, Finished
Client -> Server: Finished, GET /
Server --> Client: NewSessionTicket + response
note: Hours later, a new TCP connection
Client -> Server: ClientHello + ticket + binder
Server --> Client: ServerHello "ticket accepted", Finished (no certificate)
Client -> Server: Finished, GET /
```

| | Full handshake | Resumed |
|---|---|---|
| Bytes from the server | 1,222 | **241** |
| Certificate and signature | Yes | No |
| Round trips before the request (TLS 1.3) | 1 | 1, or 0 with early data |

My certificates were small. A typical public chain has 3 to 5 KB, so the saving is larger. In TLS 1.3 resumption saves bytes and CPU time, but **not** a round trip. Only early data saves the round trip.

## What a ticket contains
The server sends a NewSessionTicket message after the handshake:

```layers
ticket_lifetime | seconds, at most 604,800 (7 days)
ticket_age_add | random number that hides the real age of the ticket
ticket_nonce | makes the secret of each ticket different
ticket | for the client only a block of bytes
max_early_data_size | present if 0-RTT is allowed
```

There are two ways to fill the `ticket` field:

| | Ticket holds the state | Ticket is only a number |
|---|---|---|
| Where is the secret? | In the ticket, encrypted with a key that only the server has | In the server's memory |
| Server memory | None | Grows with the number of clients |
| Works on another server | If all have the same **ticket key** | If all share one cache |
| Can be used only once? | Not without extra memory | Yes, delete it after use |

On the next connection the client sends the ticket and a **binder**. The binder is an HMAC over the ClientHello, made with a key from the old secret. It proves that the client knows the secret. A thief who only copied the ticket from the network cannot create it.

## Hit, miss and expiry
| Situation | What happens |
|---|---|
| Server can open the ticket, binder is right | Resumed |
| Ticket expired, or another server has another key | Full handshake. No error, only slower |
| Ticket opens, but the binder is wrong | The handshake fails |

The second row is a quiet production problem. With four servers behind a balancer, each with its own random ticket key, a returning client reaches the right one in one of four cases. **75% of returning clients pay for a full handshake**, and nobody sees an error. A restart also creates a new key in most servers, so after a deployment every client does a full handshake at the same time.

The cure is one ticket key for all servers, changed regularly. Keep the previous key for reading, so that yesterday's tickets still work:

```cells
Hour 1: *write with A
Hour 2: *write with B, read A
Hour 3: *write with C, read B, read A
```

Do not keep one key for a year. Whoever steals it can open all tickets that were recorded. TLS 1.3 normally runs a new Diffie-Hellman exchange during resumption too, so the traffic stays protected, but **early data does not have this protection**.

## 0-RTT, tested
With early data, the request travels in the first packet, encrypted with a key from the ticket. This is what an attacker can do with it:

```graph
node Client 0 0 user
node Server 1 0 server
node Attacker 0.5 1 user-x
Client -> Server
Client -> Attacker
Attacker -> Server
start Client: ticket
step A returning client sends a payment as early data. The server accepts it at once and pays. | Client -> Server: POST /pay 50 | Server: 1 payment
step An attacker on the network has copied the packets. They are encrypted, so the attacker cannot read them. | Client -> Attacker: copy | Attacker: ~encrypted packets
step But the attacker can send the same bytes again. For the server they are a correct request, and it pays twice. | Attacker -> Server: same packets | Server: !2 payments
step The same again, now with a server that accepts each ticket only once. It pays and marks the ticket. The attacker copies again. | Client -> Server: POST /pay 50 | Client -> Attacker: copy | Server: 1 payment, *ticket used
step The copy arrives. The ticket was already used, so the server ignores the early data and asks for a full handshake. | Attacker -> Server: same packets | Server -> Attacker: full handshake | Server: 1 payment, ticket used
step The attacker does not have the client's keys and cannot finish the handshake. It stays at one payment. | Attacker: !cannot continue | *Server
```

I tested both servers. I sent `POST /pay amount=50` as early data, three times with the **same** ticket:

| Server setting | First | Second | Third | Payments seen |
|---|---|---|---|---|
| OpenSSL default (ticket works once) | accepted | rejected, full handshake | rejected | 1 |
| Replay protection off | accepted | accepted | accepted | **3** |

The server answered nothing special in the last row. It saw three correct requests. An attacker does not need to read the data for this. Copying the first packets is enough.

Protection inside one server is possible, because it can remember used tickets. With servers in many places it is hard: a copy sent to another region arrives where nobody knows the ticket. So the application must take part:

1. The edge accepts early data only for `GET` without side effects.
2. It adds the header `Early-Data: 1` when it passes such a request on.
3. A backend that does not want the risk answers **425 Too Early**. The client repeats the request after the handshake is complete.

`ssl_early_data` is off by default in Nginx. If you turn it on, also pass the header: `proxy_set_header Early-Data $ssl_early_data;`.

## How the chain is built
The client receives a list of certificates and has its own list of roots. It must find a path:

1. Take the server's certificate. Read its **issuer** name and its *authority key identifier*.
2. Look for a certificate whose **subject** and *subject key identifier* match, in the received list and then in the local store.
3. Repeat until the found certificate is a trusted root.

More than one path can exist, because an intermediate can be signed by two roots. That is why the same server can work in one client and fail in another.

Then every certificate on the path is checked:

| Check | Test on my chain | Result |
|---|---|---|
| Is a certificate missing? | Intermediate removed | `error 20: unable to get local issuer certificate` |
| May this certificate sign others? | A normal server certificate signs one for `bank.test` | `error 79: invalid CA certificate` |
| Is the path too long? | Same test, `pathlen:0` in the intermediate | `error 25: path length constraint exceeded` |
| Is the time right? | Clock 100 days ahead | `error 10: certificate has expired` |
| Is it for this host? | `a.shop.test` with `*.shop.test` | OK |
| | `a.b.shop.test` with `*.shop.test` | Failed. A star covers one label |

The second row is the most important rule in the whole system. Without it, everybody with a certificate for `shop.test` could create a valid one for any bank. The field `basicConstraints: CA:TRUE` decides who may sign.

A certificate chain proves only who **owns the name**. The signature inside the handshake then proves that the server has the private key **now**. Both are needed: certificates are public, so anyone can copy one.

## What the languages do by themselves
| | Resumes automatically? | Trusted roots from |
|---|---|---|
| Browser, curl within one run | Yes | System or own store |
| Java | Yes. Client cache of 20,480 sessions for 24 hours | The file `cacerts` of the JDK, **not** the system |
| Node.js | Yes, inside one `https.Agent` | A list built into Node |
| Go | Only if you set `ClientSessionCache` | System |
| Python `ssl` | Only if you pass the old session | System or OpenSSL paths. `requests` uses the package `certifi` |
| C with OpenSSL | Only if you store and set the session | What you load. Checking is **off** until you enable it |

The last column explains a classic surprise. An administrator adds the company CA to the system store. `curl` works, but Java and Node still fail.

Resumption by hand in Python:

```python
import socket
import ssl
import sys

host, port, ca = "127.0.0.1", 4433, sys.argv[1]
ctx = ssl.create_default_context(cafile=ca)      # one context, shared by all connections

def fetch(session=None):
    with socket.create_connection((host, port), timeout=2) as raw:
        with ctx.wrap_socket(raw, server_hostname="shop.test", session=session) as s:
            s.sendall(b"GET / HTTP/1.0\r\n\r\n")
            while s.recv(4096):                  # the ticket arrives after the handshake
                pass
            return s.session_reused, s.session

reused, ticket = fetch()
print("first: ", reused)
print("second:", fetch(ticket)[0])
print("third, without the ticket:", fetch()[0])
```

```text
first:  False
second: True
third, without the ticket: False
```

> In C, `SSL_connect` can succeed with a certificate for any name. Call `SSL_CTX_set_default_verify_paths`, `SSL_CTX_set_verify(ctx, SSL_VERIFY_PEER, NULL)` and `SSL_set1_host(ssl, "shop.test")`. Without the last call the host name is not checked.

## A larger first packet
Modern browsers and OpenSSL 3.5 add a post-quantum key share (X25519MLKEM768) to the ClientHello. It is about 1,200 bytes larger than before, so the first message often needs **two** TCP segments. Some old firewalls and balancers expect the whole ClientHello, with the host name, in one segment. They drop or misroute the connection. If only new browsers fail and an old `curl` works, test this with `openssl s_client -groups X25519`.

```real
Where: A news site has six servers behind a layer 4 balancer. Readers come back many times a day, mostly on phones with a round trip of 80 ms.
Problem: CPU on the servers is much higher than expected, and it jumps after every deployment. In the access log, `$ssl_session_reused` is `.` (not reused) for most returning readers, and `r` (reused) for few. Each server creates its own ticket key at start.
Fix: Give all servers the same keys with `ssl_session_ticket_key`, change them every day, and keep one or two old ones for reading. Then measure the same field again. To test by hand, save a ticket with `openssl s_client -sess_out t.pem` and use it with `-sess_in t.pem`. The older option `-reconnect` always showed `New` with TLS 1.3 in my test, because it does not wait for the ticket.
Problem: A partner's Java client fails with "PKIX path building failed", while every browser works.
Fix: The server sends no intermediate. Browsers often know it from other sites or download it, Java does not. Configure the full chain file on the server, and test with `openssl s_client`, which behaves like the strict client.
Story: Cloudflare described in 2015 how it shares ticket keys between all its servers. A program creates a new key every hour in memory, never on disk. Servers use the present key to write and keep the keys of the last 18 hours to read older tickets. | https://blog.cloudflare.com/tls-session-resumption-full-speed-and-secure/
```


@@lesson Request smuggling, byte by byte
Behind a proxy, requests of **different users** travel one after the other on the same TCP connection to the backend. There is no line between them. The only thing that separates your request from the next one is agreement on **where the body ends**. If proxy and backend disagree, one user can put bytes in front of another user's request. This attack is called **request smuggling**.

## The request with two lengths
HTTP/1.1 knows two ways to give the length, `Content-Length` and `Transfer-Encoding: chunked`. This request uses both:

```http
POST /search HTTP/1.1
Host: shop.test
Content-Length: 43
Transfer-Encoding: chunked

0

GET /admin/export HTTP/1.1
X-Ignore: 
```

The last line has no line break at the end. Now two programs read the same bytes:

| | Uses | Body ends after | Rest of the bytes |
|---|---|---|---|
| Proxy | `Content-Length: 43` | all 43 bytes | Nothing. It sees one harmless search |
| Backend | `chunked` | the chunk `0` | `GET /admin/export ...` is the start of the next request |

The proxy checked `/search` and allowed it. It never saw `/admin/export`, so a rule that blocks `/admin` at the proxy does not help. Here is the whole attack in order:

```graph
node Attacker 0 0 user-x
node Victim 1 0 user
node Proxy 0.5 1 router
node Backend 0.5 2 server
Attacker -> Proxy
Victim -> Proxy
Proxy -> Backend
step The attacker sends one POST with both length headers. A second request is hidden in its body. | Attacker -> Proxy: POST /search | Proxy: POST /search, ~43 bytes of body
step The proxy uses Content-Length. For it, all 43 bytes are one harmless body, and it passes everything on. | Proxy -> Backend: POST /search | Proxy: - | Backend: POST /search, GET /admin/export
step The backend uses the chunks. At the chunk 0 the body ends, so it answers the search. | Backend -> Proxy: answer to /search | Backend: !GET /admin/export
step The rest stays in the connection. For the backend it is the start of a next request that is not complete yet. | *Backend
step Now a victim opens the account page. The proxy uses the same backend connection for this request. | Victim -> Proxy: GET /account | Proxy: GET /account, cookie of victim
step The bytes of the victim come directly after the rest. The backend reads both as one request. | Proxy -> Backend: GET /account | Proxy: - | Backend: !GET /admin/export, !cookie of victim
step The fix: the proxy refuses a request with two lengths and closes the connection. No bytes reach the backend. | Attacker -> Proxy: POST /search | Proxy -> Attacker: 400 | Proxy: *two lengths: no | Backend: -
```

These are the bytes that the backend joined in step 6. The victim's request is glued to the open line:

```text
GET /admin/export HTTP/1.1
X-Ignore: GET /account HTTP/1.1
Host: shop.test
Cookie: sid=victim
```

The backend runs the attacker's **path** with the victim's **cookie**. In other variants the victim receives a wrong answer, or a cache stores the wrong page for everybody.

## See the disagreement
This program contains no network code. It reads the same bytes with both rules:

```python
def by_length(stream):
    """Reads bodies with Content-Length and ignores Transfer-Encoding."""
    out = []
    while stream:
        head, _, rest = stream.partition(b"\r\n\r\n")
        size = 0
        for line in head.split(b"\r\n")[1:]:
            name, _, value = line.partition(b":")
            if name.lower() == b"content-length":
                size = int(value)
        out.append((head.split(b"\r\n")[0], rest[:size]))
        stream = rest[size:]
    return out

def by_chunks(stream):
    """Prefers Transfer-Encoding: chunked, otherwise uses Content-Length."""
    out = []
    while stream:
        head, _, rest = stream.partition(b"\r\n\r\n")
        if b"transfer-encoding: chunked" not in head.lower():
            first = by_length(stream)[0]
            out.append(first)
            stream = rest[len(first[1]):]
            continue
        body = b""
        while True:
            size, _, rest = rest.partition(b"\r\n")
            n = int(size, 16)
            body, rest = body + rest[:n], rest[n + 2:]
            if n == 0:
                break
        out.append((head.split(b"\r\n")[0], body))
        stream = rest
    return out

hidden = b"GET /admin/export HTTP/1.1\r\nX-Ignore: "
body = b"0\r\n\r\n" + hidden
attack = (b"POST /search HTTP/1.1\r\nHost: shop.test\r\nContent-Length: %d\r\n"
          b"Transfer-Encoding: chunked\r\n\r\n" % len(body)) + body
victim = b"GET /account HTTP/1.1\r\nHost: shop.test\r\nCookie: sid=victim\r\n\r\n"

for parser in (by_length, by_chunks):
    print(parser.__name__, [line.decode() for line, _ in parser(attack + victim)])
print("the backend sees as second request:", (hidden + victim).split(b"\r\n\r\n")[0])
```

```text
by_length ['POST /search HTTP/1.1', 'GET /account HTTP/1.1']
by_chunks ['POST /search HTTP/1.1', 'GET /admin/export HTTP/1.1']
the backend sees as second request: b'GET /admin/export HTTP/1.1\r\nX-Ignore: GET /account HTTP/1.1\r\nHost: shop.test\r\nCookie: sid=victim'
```

## The variants
| Name | Proxy uses | Backend uses |
|---|---|---|
| CL.TE | `Content-Length` | `Transfer-Encoding` |
| TE.CL | `Transfer-Encoding` | `Content-Length` |
| TE.TE | Both know chunked, but one does not recognise a strange spelling such as `Transfer-Encoding : chunked` | |
| H2.CL, H2.TE | Lengths of HTTP/2 frames | A header that the attacker wrote into the HTTP/2 request |

The last row surprises many teams. HTTP/2 itself is safe here, because every frame has a length. The danger appears when the edge **translates** HTTP/2 to HTTP/1.1 for the backend. In HTTP/2 a `content-length` header has no function for framing. If the edge copies a wrong value into the HTTP/1.1 request, it becomes the length:

```seq
Attacker -> Edge: HTTP/2, content-length: 0, DATA 40 bytes, END_STREAM
note: The edge knows from the frames that the body has 40 bytes
Edge -> Backend: HTTP/1.1, Content-Length: 0, then the 40 bytes
note: Backend: no body. The 40 bytes are the next request
```

## What the standard says
RFC 9112 is clear:

- If both headers are present, `Transfer-Encoding` wins, and the message "ought to be handled as an error".
- A proxy that forwards such a request must **remove** `Content-Length`.
- A server may refuse it, and must close the connection after its answer.
- RFC 9113: an HTTP/2 request whose `content-length` is not equal to the sum of its DATA frames is malformed.

So the attack needs at least one program that does not follow the rules. With four layers from different makers, that happens.

## Defence, in order of value
1. **HTTP/2 from the edge to the backend.** Then lengths come from frames on the whole way. This removes the cause.
2. **Refuse, do not repair.** Requests with both headers, two different `Content-Length` values, or spaces before the colon get 400, and the connection is closed.
3. **Keep every layer updated.** Most cases are bugs in one product with a known fix.
4. **Authorise in the backend.** If only the proxy protects `/admin`, one parser mistake opens it.
5. **No shared backend connections** for a very sensitive path. It costs speed, but no other user can be hit.

A web application firewall alone is weak here, because it is one more parser that may disagree.

## How to notice it
- Backend logs show methods such as `GPOST` or `0GET`, or paths that no client uses.
- The proxy log and the backend log have a **different number** of requests for the same minute.
- Some users receive answers that belong to other users. Treat this as a security incident at once, not as a cache bug.

Test only systems that you are allowed to test, and use a copy without real users. The test itself can put your bytes in front of somebody's request.

```real
Where: A company puts a new CDN in front of an old load balancer, which is in front of a Java server. Three different parsers now read each request.
Problem: A user reports that the account page showed another person's name. The team looks for a cache mistake for two days. The real cause is that the CDN speaks HTTP/2 with users and passes on a wrong length to the balancer.
Fix: Stop reuse of backend connections for the moment. Update the balancer, set it to refuse unclear lengths, and then use HTTP/2 or a strict parser up to the backend.
Story: In 2021 the researcher James Kettle showed this against www.netflix.com. The front end changed HTTP/2 to HTTP/1.1 and did not check a wrong `content-length`, so his bytes became the start of the next visitor's request. It was reported and patched. | https://portswigger.net/research/http2
```


@@lesson Where 502, 503 and 504 come from: proxies, pools and the timeout chain
A request passes several programs that speak HTTP. Each one is a **server** for the one before it and a **client** of the one after it. So each hop has its own connection pool, its own timeouts, and its own reasons to give up. A 502 tells you only that **some** hop was unhappy with the **next** hop.

```graph
node Browser 0 0 user
node CDN 1 0
node Balancer 2 0
node Nginx 3 0
node App 4 0
Browser -> CDN: 1
CDN -> Balancer: 2
Balancer -> Nginx: 3
Nginx -> App: 4
```

## The three codes, exactly
Two TCP words appear in the table. **FIN** means "I have finished sending". **RST** means "this connection is not valid, stop at once".

| Code | The proxy says | What really happened at the next hop |
|---|---|---|
| 502 | "I got no valid answer" | Connection refused, RST or FIN before the answer, broken headers, headers too large, TLS failure |
| 503 | "I did not even try", or the app says "not now" | No healthy backend, limit reached, maintenance |
| 504 | "I got nothing in time" | Connect timeout, or the app is still working |

A 502 often comes **fast**, and a 504 comes after a **round number** of seconds. So the duration in the log is the first hint: 502 after 1 ms is a refused port, and 504 after 60.0 s is a timeout setting.

## Who made the error? One field per product
| Layer | Its own error | How to prove it |
|---|---|---|
| Cloudflare | 520 strange answer, 521 refused, 522 no TCP connection, 524 no HTTP answer in time (125 s by default) | These numbers exist only there |
| AWS ALB | 502, 503, 504 | `elb_status_code` is 502 and `target_status_code` is `-` |
| Nginx | 502, 504 | `$upstream_status` and `$upstream_response_time`, plus the text in `error.log` |
| Kubernetes Service | None. It works on layer 4, so you see "refused" or a timeout | The proxy in front shows 502 or 504 |
| Application | 500, 503 | The request ID is in the application log |

The Nginx error text is precise:

- `connect() failed (111: Connection refused)`: no process listens on that port. The app crashed or has not started yet.
- `upstream prematurely closed connection while reading response header`: the app took the request and died, or closed an idle connection.
- `upstream timed out (110: Connection timed out) while reading response header`: slow app, 504.
- `no live upstreams`: all backends are marked as failed, 502.
- `upstream sent too big header`: often a large cookie or token. Raise `proxy_buffer_size`.

A useful log line shows both times next to each other:

```text
log_format up '$status up=$upstream_status rt=$request_time urt=$upstream_response_time '
              'uct=$upstream_connect_time addr=$upstream_addr id=$request_id';
```

`rt` much larger than `urt` means that the **client** is slow to send or receive. Two values in `up=502, 200` mean that Nginx tried a second server.

## The race on an idle connection
Pools keep connections open. Somebody must close them in the end. If the **server** closes first, a request can be on its way at that moment:

```seq
note: The connection has been idle for almost 5 s
App -> Proxy: FIN (the idle limit of the app is reached)
Proxy -> App: GET /orders (sent before the FIN arrived)
App --> Proxy: RST
note: No answer. The proxy reports 502, the app logs nothing
```

It hits few requests, often one in thousands, and mostly in quiet hours, when connections become idle. The rule: **the side that sends requests must close first**. So the idle limit must grow in the direction of the app:

| Server | Default idle limit | Behind a balancer with 60 s |
|---|---|---|
| Node.js | 5 s (plus 1 s buffer since 24.6 and 22.19) | Set `server.keepAliveTimeout = 65_000` |
| Uvicorn | 5 s | `--timeout-keep-alive 65` |
| Gunicorn | 2 s | `--keep-alive 65`, with a worker type that supports it |
| Tomcat | 20 s in the `server.xml` it ships with, otherwise 60 s | Set `keepAliveTimeout="65000"` |
| Nginx (toward clients) | 75 s | Fine |
| Google Cloud balancer | It keeps idle backend connections for **600 s**, fixed | The app needs more, for example 620 s |

## What the client does when it happens
I wrote a small server that answers the first request on each connection. It reads the second one and closes without an answer. Then I sent a second request with several clients:

| Client | `GET` | `POST` |
|---|---|---|
| Java 25 `HttpClient` | Repeats without telling you | `IOException: ... received no bytes` |
| Go `net/http` | Repeats without telling you | Error `EOF` |
| Python `urllib3` | Repeats | `ProtocolError` |
| Python `requests` | `ConnectionError` | `ConnectionError` |
| Node.js 24 `http.Agent` | `ECONNRESET` | `ECONNRESET` |

So the same server fault is invisible in one service and an error in another. Two lessons follow. First, `GET` handlers must be safe to repeat, because libraries repeat them **without asking you**. Second, for `POST` you must decide yourself. The client cannot know if the server did the work before it closed. An idempotency key makes the repeat safe.

Nginx has the same rule. `proxy_next_upstream` tries another server after an error or a timeout, but not for `POST` once the request was sent, unless you add `non_idempotent`.

## The timeout chain
Each hop waits for the next one. If the outer hop gives up first, the inner ones continue to work for nobody. A bad chain:

```timeline
unit s
Browser: 0-30 waits; 30-34! error, user clicks again
Balancer, limit 60 s: 0-60 still waiting
App, no limit: 0-30 query runs; 30-90! works for nobody
step 0 The browser sends the request. Each hop waits for the next one, and the app starts a slow query.
step 30 The browser gives up first and shows an error. Nobody tells the app, so its query goes on for nobody.
step 34 The user has clicked again. A second query of 90 seconds now runs next to the first one.
step 60 The balancer gives up on the first request too. The app still works on it.
step 90 The first query is ready, and nobody wants the result. The second one still runs.
```

The user clicks again after about 30 seconds and starts a **second** 90-second query. Each impatient user adds load, so a slow database becomes a dead one.

In a good chain the limits get **shorter** toward the inside, and the innermost one fires first:

| Hop | Limit | Leaves time for |
|---|---|---|
| Browser code | 10 s | Showing a message |
| Balancer | 9 s | Returning a 504 |
| App, whole request | 8 s | Its own error text and log line |
| App to payment service | 3 s, with one retry | 2 x 3 = 6 s, still under 8 |
| Database statement | 2 s | Cancelling the query itself |

Check the retries in this calculation. Three tries of 5 seconds each do not fit in an 8-second request.

Do not mix up what a timeout measures. `proxy_read_timeout 60s` in Nginx is the time **between two reads**, not for the whole answer. A backend that sends one byte each 50 seconds never reaches it. `proxy_connect_timeout` is also 60 s by default, which is far too long inside one data centre. One second is enough there.

> Follow-up: *the idle limit must grow toward the app, but request limits must shrink. Is that a contradiction?* No. They are different clocks. One runs while **nothing** happens, the other while a request is in work.

## During a deployment
To stop an app, the platform first sends it a signal, **SIGTERM** ("please end"). An app that exits at once on SIGTERM produces 502 errors, because the proxy still sends requests to it for some seconds. The order that avoids them:

1. Report "not ready", or let a `preStop` hook sleep 5 to 15 seconds, while the app still answers.
2. Stop accepting, send `Connection: close` or GOAWAY, and finish open requests.
3. Exit before the grace period ends (30 seconds by default in Kubernetes). After that the process is killed, and the open requests become 502 errors.

```real
Where: An online pharmacy runs Node.js behind an AWS load balancer. By day it has 300 requests per second, at night two or three.
Problem: Monitoring shows about 20 errors with status 502 each night and almost none by day. The app log has no entry for them. The team suspects a nightly job.
Fix: In the balancer log, `target_status_code` is `-`, so the app sent no answer. The app closes idle connections after about 5 seconds and the balancer keeps them for 60. Set `keepAliveTimeout` to 65 seconds. By day connections are never idle that long, which is why the errors came only at night.
Problem: A report page returns 504 after exactly 60 seconds. Someone raises the limit to 300. Now a few users with this page occupy all workers, and the whole shop is slow.
Fix: Start the report as a background job, answer 202 with an address for the status, and set the limit back.
Story: Adam Crowder describes rare 502 errors from an AWS load balancer in front of Node.js and Express. Logging showed that their own code did not even run for these requests. Node closed idle connections after 5 seconds, and the balancer expected 60. | https://adamcrowder.net/posts/node-express-api-and-aws-alb-502/
```


@@lesson WebSocket and SSE at scale: frames, memory, slow clients and deployments
"Live updates over HTTP: polling, SSE and WebSocket" compared the four ways. This lesson looks at the bytes, and at what changes when a server holds 100,000 open connections. The main difference from normal HTTP: a request ends after 50 ms, but these connections stay for hours. Limits, memory and deployments must be planned for connections, not for requests.

## A WebSocket frame, bit by bit
```fields
FIN 1 bit:6, RSV 3 bits:10, Opcode 4 bits:12, Mask 1 bit:8, Length 7 bits:14, More length 0/16/64 bits:16, Masking key 32 bits:16, Payload:18
```

The browser sends `Hello` as 11 bytes, and the server sends it as 7:

```text
browser -> server:  81 85  37 fa 21 3d  7f 9f 4d 51 58
server -> browser:  81 05  48 65 6c 6c 6f

81   FIN=1 (last part of the message), opcode 1 = text
85   mask bit set (0x80) + length 5          05 = no mask, length 5
37 fa 21 3d   the masking key
7f            0x48 ('H') XOR 0x37
```

| Opcode | Meaning | What the receiver does |
|---|---|---|
| 0 | Continues a message in several frames | Adds it to the buffer |
| 1, 2 | Text (UTF-8), binary | Gives the complete message to the program |
| 8 | Close, with a code | Answers with close, then TCP ends |
| 9, 10 | Ping, pong | Answers a ping with a pong and the same content |

A length up to 125 fits in the 7 bits. 126 means "read 2 more bytes" and 127 means "read 8 more". So a small message costs 2 bytes from the server and 6 from the browser. The same message as an HTTP request costs hundreds of bytes of headers.

**Why does the browser mask?** Not for secrecy, because the key is in the frame. It protects old proxies. A bad website could send WebSocket data that looks exactly like an HTTP request, and a proxy that does not know WebSocket could store a false answer in its cache. With a random key for each frame, the page cannot choose which bytes appear on the wire. A server must close the connection if a frame from a client is not masked.

**Fragments and size.** A message may consist of many frames, and one frame can announce up to 2^63 bytes. Set a maximum message size. Without it one client can fill your memory. Libraries answer with close code 1009.

## The path through the proxies
```seq
Browser -> Proxy: GET /chat + Upgrade: websocket
Proxy -> App: the same headers, written again by the proxy
App --> Proxy: 101 Switching Protocols
Proxy --> Browser: 101
note: From here the proxy only copies bytes in both directions
```

`Upgrade` and `Connection` are valid only for **one hop**. A proxy does not pass them on by itself, so Nginx needs two explicit lines:

```text
location /chat/ {
    proxy_pass http://backend;
    proxy_http_version 1.1;                    # already the default since 1.29.7
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 75s;                    # default 60 s without any byte
}
```

If they are missing, the app sees a normal `GET` and answers 400 or 426. If the connection dies after exactly 60 quiet seconds, the read timeout is the reason. Send a ping every 20 to 30 seconds. That also keeps NAT tables and firewalls awake.

Over HTTP/2 there is no `Upgrade`. RFC 8441 uses a special request: `:method CONNECT` with `:protocol websocket`. Then the WebSocket is one stream among others. The server must allow it in its SETTINGS, otherwise the browser opens a separate HTTP/1.1 connection.

## What one idle connection costs
| Place | Cost |
|---|---|
| Linux kernel | About 4 KB for each end of an idle connection. I measured 7.7 KB for both ends together, on Linux 6.6 with 5,000 pairs |
| TLS library | Keys, state and buffers, often more than the kernel part |
| Your program | One object, a send queue, a user record |
| Compression (`permessage-deflate`) | A window of up to 32 KB for each direction, plus work memory |
| Proxy in front | **Two** sockets for each user, and file descriptors for both |

So 100,000 idle connections need only about 400 MB in the kernel. Compression is usually the largest part. Turn it off for small messages, or use a smaller window (`server_max_window_bits`).

Reaching the limit is rarely about memory. The usual order is: the file descriptor limit (a process needs one number for each open socket, and the system allows only so many), then about 28,000 ports from **one** proxy address to **one** backend address, then CPU for sending to everybody.

## One slow client
A phone in a tunnel still has an open connection, but reads nothing. Your messages pile up in several places:

```flow
publish() > send queue in your program > kernel send buffer > network > phone's receive buffer
```

First the phone's buffer fills, then the kernel's, and then `write()` cannot continue. Most libraries do **not** stop you. They keep the data in memory. With 1,000 slow clients and 5 MB each, the server needs 5 GB and is killed, and all healthy clients lose their connection too.

```graph
node Server 0.5 0 server
node Fast phone 0 1 smartphone
node Slow phone 1 1 smartphone
Server -> Fast phone
Server -> Slow phone
step Normal: each chat message goes to both phones at once. Nothing waits in the server. | Server -> Fast phone: message 41 | Server -> Slow phone: message 41 | Fast phone: 41 | Slow phone: 41
step The slow phone goes into a tunnel. Its connection is still open, but it reads nothing more. | ~Slow phone
step The fast phone gets the next message. For the slow one, the server keeps it in memory. | Server -> Fast phone: message 42 | Fast phone: 41, 42 | Server: *42 waits
step Messages pile up, and many phones are slow like this one. The memory of the server is full. | Server: !memory full
step The system kills the server. Now the healthy phone has lost its connection too. | !Server | Server: - | Fast phone: 41, 42, !no connection
step The same again, now with a limit for each client. At the limit, the server closes the slow connection and frees its memory. | +Server | Server: *slow one closed | Fast phone: 41, 42
step The fast phone does not notice anything. It gets the next message as always. | Server -> Fast phone: message 43 | Fast phone: 41, 42, 43
step The slow phone is back. It connects again and asks for everything after 41. | +Slow phone | Slow phone -> Server: after 41? | Server: 42 and 43 saved
step The server has saved the last messages and sends what was missed. | Server -> Slow phone: 42 and 43 | Slow phone: 41, 42, 43
```

You need a **limit for each client** and a rule for what happens when it is reached:

| Data | Rule at the limit |
|---|---|
| Prices, positions, scores | Throw away the old value and keep the newest |
| Chat, orders | Close the connection. The client returns and asks for "everything after 42" |
| Typing indicators | Drop them |

This Python hub sends Server-Sent Events with one bounded queue for each client. The important line is `put_nowait`: the publisher never waits.

```python
import asyncio

class Hub:
    """Sends every event to all clients, and never waits for a slow one."""
    def __init__(self, limit=100):
        self.limit = limit
        self.clients = set()

    def publish(self, event_id, data):
        line = f"id: {event_id}\ndata: {data}\n\n".encode()     # encode once, not once per client
        for client in list(self.clients):
            try:
                client.put_nowait(line)
            except asyncio.QueueFull:                           # too slow: let it go
                self.clients.discard(client)
                client.shutdown(immediate=True)                 # Python 3.13+

    async def serve(self, reader, writer):
        queue = asyncio.Queue(self.limit)
        try:
            await reader.readuntil(b"\r\n\r\n")
            writer.write(b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\n"
                         b"Cache-Control: no-cache\r\nX-Accel-Buffering: no\r\n\r\n")
            self.clients.add(queue)
            while True:
                try:
                    line = await asyncio.wait_for(queue.get(), timeout=15)
                except TimeoutError:
                    line = b": still here\n\n"                  # heartbeat, a comment line
                writer.write(line)
                await asyncio.wait_for(writer.drain(), timeout=15)   # buffers are full: wait, but not for ever
        except (asyncio.QueueShutDown, TimeoutError, ConnectionError, asyncio.IncompleteReadError):
            pass
        finally:
            self.clients.discard(queue)
            writer.transport.abort() if writer.transport.get_write_buffer_size() else writer.close()
```

I started one client that reads and one that never does, and published 3,000 events of 4 KB. The silent client was removed at event 145, when the buffers and its queue (limited to 50 in this test) were full. The healthy one received all 3,000.

Where to look in other languages:

- **JavaScript**: `ws.send()` never blocks. Look at `ws.bufferedAmount`, or at the return value of `res.write()` for SSE.
- **Java**: with virtual threads a blocking write is fine, but use one writer for each connection and a bounded queue. Two threads must not write at the same time.
- **Go**: one goroutine reads and one writes. Give the channel a size, and use `select` with `default` to notice that it is full.
- **C and C++**: non-blocking `send()` returns `EAGAIN`. Store the rest, and ask `epoll` for `EPOLLOUT` only while something is waiting.

## Heartbeats: is anybody there?
TCP does not tell you that a phone is gone. Without data the connection looks healthy for hours. Send a ping every 30 seconds and close after two missing pongs. Then a dead client is found within about 90 seconds.

Do the arithmetic for the fleet: 100,000 clients with a ping every 30 seconds are 3,333 pings each second. Spread them, and do not use one timer that wakes up for all clients in the same moment. JavaScript in a browser cannot send protocol pings. The server must ping, or you use small messages of your own. For SSE a comment line such as `: still here` does the same job.

## Deployment: 100,000 clients must move
An HTTP server is empty some seconds after you stop new requests. A WebSocket server is **never** empty by itself. If you stop it at once, all clients reconnect in the same second.

1. Mark the server as "not ready". New connections go elsewhere.
2. Close old connections **slowly**, for example 1,000 per second, with close code **1012** (service restart) or 1001 (going away).
3. Clients wait a random time before they reconnect, and continue with their last message number.
4. Plan the spare capacity. While one of ten servers is empty, the other nine carry 11% more.

At 1,000 per second, 100,000 connections need 100 seconds. The default grace period in Kubernetes is 30 seconds, so `terminationGracePeriodSeconds` must be larger.

There is a second effect. After a restart, the new server gets only **new** connections, so the old servers stay full and the new one stays almost empty for hours. Balancers count connections only when they are opened. A maximum connection age of some hours, with a random part, moves clients slowly to where there is space.

## Numbers for a design interview
One million users online, one message for each user every 10 seconds, 200 bytes each:

- Messages: 1,000,000 / 10 = 100,000 per second.
- Payload: 100,000 x 200 bytes = 20 MB/s, or 160 Mbit/s. TCP, IP and TLS overhead of about 80 bytes per packet makes it 224 Mbit/s.
- Servers: with 100,000 connections each, 10 are enough. With one failed server the rest need room for 111,000, so plan 12.
- Reconnect storm: if one server dies, 100,000 clients return. With a random wait of 0 to 60 seconds that is about 1,700 TLS handshakes per second.

The storm, not the normal day, often decides the size.

```real
Where: A trading app shows live prices to 80,000 users over WebSocket. Four servers each hold 20,000 connections.
Problem: On a busy day one server is killed because it has no memory left. Its 20,000 clients move to the other three, which are killed one after the other within two minutes. The cause was a few hundred phones with bad reception, whose unsent prices stayed in memory.
Fix: Limit the unsent data for each client and keep only the newest price for each share. Watch the largest send queue, not only the average. Refuse new connections above a fixed number, so that a server protects itself.
Problem: After each deployment the login service is overloaded, because every reconnecting client loads its profile again.
Fix: Close connections in small groups, add a random wait in the client, and send only what changed since the last message number.
Story: Slack used HAProxy in front of its WebSockets. Each reload started new processes, and the old ones had to live for many hours until their connections ended. This was one reason why Slack began to move to Envoy in 2019. | https://slack.engineering/migrating-millions-of-concurrent-websockets-to-envoy/
```

@@quiz
? What does Cache-Control: no-cache mean?
- Never store the response
+ Store it, but revalidate before each use
- Cache only on the CDN
- Cache for one day
! no-store is the directive that forbids storing.
? How many round trips does a full TLS 1.3 handshake need, not counting TCP?
- 0
+ 1
- 2
- 3
! TLS 1.2 needs two. 0-RTT applies only when resuming.
? What does forward secrecy protect?
- Future certificates from expiring
+ Recorded past traffic if the server's private key leaks later
- Cookies from XSS
- DNS queries
! Session keys come from temporary key shares, so the long-term key cannot recover them.
? A site works in Chrome but curl says it cannot verify the certificate. What is the likely cause?
- The site uses HTTP/2
- The cookie is not Secure
+ The server is not sending the intermediate certificate
- The TTL is too low
! Browsers can often fetch or reuse intermediates. Many other clients cannot.
? DELETE /users/5 returns 204, then 404 on a repeat. Is DELETE still idempotent?
- No, the responses differ
+ Yes, the server state is the same after both
- Only over HTTP/2
- Only if the client sends an ETag
! Idempotency is about the effect on the server, not the response code.
? Which cookie attribute stops JavaScript from reading it?
- Secure
- SameSite
+ HttpOnly
- Path
! HttpOnly hides it from document.cookie, which limits theft through XSS.
? A user is logged in but not permitted to view a page. Which code fits?
- 401
+ 403
- 407
- 409
! 401 means authentication is missing or invalid. 403 means known but not allowed.
? Does CORS stop an attacker calling your API from a script on their own server?
- Yes, always
- Only for POST
+ No, only browsers enforce it
- Only with HSTS on
! CORS is a browser rule. Servers need real authentication and authorisation.
? Which host does *.example.com cover?
- a.b.example.com
+ api.example.com
- example.com
- example.org
! A wildcard matches exactly one label. The bare domain must be listed separately.
? Why is 0-RTT data risky for payments?
- It is not encrypted
- It needs UDP
+ An attacker can replay it
- It exceeds the MTU
! Early data has no built-in protection against replay, so allow it only for safe requests.
? Which header lets a server return 304?
- If-Match
+ If-None-Match
- Retry-After
- Vary
! The client sends its ETag in If-None-Match. If it still matches, the server replies 304 without a body.
? Which part of https://site.com/a?b=1#top is not sent to the server?
- The path /a
- The query b=1
+ The fragment top
- The host name
! The browser keeps the fragment and uses it for scrolling or client-side routing.
? What marks the end of the headers in an HTTP/1.1 message?
- The Content-Length header
+ An empty line
- A chunk of size zero
- A closing brace
! Headers end with an empty line (CR LF). The body, if any, follows it.
? A server creates a long report and does not know its size in advance. What can it use in HTTP/1.1?
- Content-Encoding: gzip
- Range: bytes=0-
+ Transfer-Encoding: chunked
- Accept: text/plain
! Each chunk carries its own size, and a zero-size chunk ends the body.
? A client asks for bytes=0-499 of a large file and the server supports it. What comes back?
- 200 with 499 bytes
- 200 with 500 bytes
- 206 with 499 bytes
+ 206 with 500 bytes
! Both ends of a range are included, so 0 to 499 is 500 bytes, and partial content uses 206.
? What does the server need in order to check a JWT access token signed with RS256?
- The issuer's private key
+ The issuer's public key
- The user's password hash
- A shared session store
! RS256 signs with the private key and verifies with the public key, so many services can check the token safely.
? In Diffie-Hellman with p=23 and g=5, Asha picks a=6. Which value does she send?
- 2
- 6
+ 8
- 19
! 5^6 = 15625, and 15625 mod 23 = 8. The private number 6 is never sent.
? Which tool lets anyone verify a message while only one party could have created the proof?
- HMAC with a shared key
- A plain SHA-256 hash
- AES-GCM encryption
+ A digital signature
! Signing needs the private key and checking needs only the public key. With HMAC, both sides hold the same key.
? Why is SHA-256 alone a poor choice for storing passwords?
- Its output can be decrypted with the key
+ It is so fast that guessing is cheap
- Its output is too long for a database
- It gives a new result on each run
! Use a slow password hash such as Argon2id or bcrypt, with a random salt for each user.
? A self-signed certificate is used on a public website. What is missing?
- Encryption of the traffic
- A public key for the handshake
+ Proof of identity from a trusted party
- Support for TLS 1.3 connections
! Traffic can still be encrypted, but the browser cannot know that the key belongs to the real site.
? A logged-in user changes /invoices/101 to /invoices/102 and sees another customer's invoice. What fixes it?
- Moving the API to HTTPS
- Adding a CSRF token to the page
- Setting HttpOnly on the cookie
+ Checking the owner on the server
! This is broken access control (IDOR). Login proves who the user is, not which objects the user may read.
? What is the purpose of the state value in an OAuth login?
- It stores the user's password safely
+ It ties the callback to the browser that began the login
- It tells the provider which permissions the app wants to get
- It encrypts the access token in the URL
! The app checks that the returned value matches the one it created, which stops login CSRF.
? A session cookie is set by app.example.com without a Domain attribute. Who receives it?
+ Only app.example.com
- All subdomains of example.com
- app.example.com and its subdomains
- Only example.com
! Without Domain the cookie is host-only. Adding Domain=example.com would share it with all subdomains.
? Why are separate connections per file less useful with HTTP/2?
- HTTP/2 does not allow a second connection
- HTTP/2 removes the need for TCP
+ Many streams share one connection
- Every file is pushed before it is requested
! Requests are multiplexed as streams, so one warm connection can carry them in parallel.
? What does the cipher suite TLS_AES_128_GCM_SHA256 not tell you?
- The encryption algorithm
- The hash function
- The symmetric key size
+ The key exchange method
! In TLS 1.3 the key exchange group and the signature algorithm are negotiated separately.
? The console says that no Access-Control-Allow-Origin header is present, and the network tab shows status 500 for the same request. What do you fix first?
- The list of allowed origins
- The preflight cache time
+ The error inside the API
- The credentials option in fetch
! The error page has no CORS headers, so the browser reports CORS. The real problem is the crash. Then add the headers to error responses too.
? Your script reads a custom response header and gets null, but the network tab shows the header. What is missing?
- Access-Control-Allow-Headers with that name
+ Access-Control-Expose-Headers with that name
- Access-Control-Allow-Credentials: true
- A longer Access-Control-Max-Age
! Allow-Headers is about request headers. Expose-Headers lists the response headers that a script from another origin may read.
? What do you get from a cross-origin fetch with mode: 'no-cors'?
- The full response without any check
- A preflight, followed by the normal response
- An error message that names the missing header
+ An opaque response that the script cannot read
! The request is sent, but status is 0 and the body is empty for the script. It hides the error and does not solve it.
? Which Core Web Vital becomes worse when an image without width and height pushes the text down?
- LCP
- INP
+ CLS
- TTFB
! Cumulative Layout Shift measures unexpected movement. TTFB is useful, but it is not one of the three Core Web Vitals.
? The largest image is a CSS background and appears late. What helps most?
- Add loading="lazy" to it
+ Let the browser find it early, with preload or an img tag
- Move it to a different domain
- Send it with Cache-Control: no-store
! The browser finds a CSS background only after the CSS has arrived. Lazy loading would delay it even more.
? Why must a CSP nonce be new for each response?
- Browsers refuse a value that they have seen before
- It is used as the encryption key for the script
- It counts how often the page was opened
+ An attacker who knows the value could put it on an injected script
! The protection depends on an unpredictable value. A fixed nonce or a shared cached page makes it known.
? What does Content-Security-Policy-Report-Only do?
+ It reports violations but blocks nothing
- It blocks violations but does not report them
- It works only for administrators
- It reports the use of cookies
! It is the safe first step: collect real violations, repair the page, then switch on the blocking header.
? An app receives an ID token with a valid signature, but aud contains the client ID of another app. What should it do?
- Accept it, because the signature is valid
- Accept it if the email address is known
+ Reject it
- Ask the provider to sign the token again
! The token was made for someone else. Without the aud check, another app could use its users' tokens to log in to yours.
? Why does a passkey protect against a phishing site?
- The site must show a certificate from the bank
- The user's fingerprint is compared on the bank's server
- The password is encrypted before it is sent
+ The key works only for the domain where it was created
! The browser connects the passkey with the domain, so it is not offered on a similar name. Nothing the user types can be stolen.
? A gRPC stream between two regions reaches only 5 Mbit/s. The round trip is 100 ms, there is no packet loss, and the link has 1 Gbit/s. What is the likely limit?
- Header compression, because HPACK handles one header at a time
+ The HTTP/2 flow-control window of 65,535 bytes
- The limit of 100 parallel streams
- The 9-byte frame header, which is added to each message
! At most one window can be on the way in each round trip: 65,535 bytes x 8 / 0.1 s = 5.2 Mbit/s. A larger initial window or automatic tuning removes the limit.
? Why does HTTP/3 use QPACK and not HPACK?
- QPACK encrypts headers, and HPACK does not
- HPACK works only with text, and QUIC is binary
- The static table of HPACK is too small for modern headers
+ QUIC streams can arrive in a different order, and HPACK needs one common order
! Every HPACK block may change the table, so blocks must be processed in the order in which they were sent. TCP guarantees that. QUIC guarantees order only inside one stream.
? Four servers behind a load balancer each create their own random ticket key. What do returning visitors notice?
+ Slower connections in most cases, because the other servers cannot open the ticket
- A certificate warning on three of four visits
- Nothing at all, because tickets are stored in the browser
- Connection errors until the ticket expires
! A server that cannot open a ticket does a full handshake. It works, but costs more time and CPU. One shared key that changes regularly solves it.
? An attacker has a valid certificate and key for shop.test and uses it to sign a certificate for bank.test. Why do browsers reject it?
- The attacker's certificate has no public key
- The signature is mathematically wrong
+ The certificate for shop.test is not marked as a CA, so it may not sign others
- Browsers know the correct certificate of every bank
! The signature itself is correct. The field basicConstraints says that this certificate is not a CA, so the path is invalid.
? A proxy uses Content-Length and the backend uses Transfer-Encoding for the same request. Why can another user be affected?
- The backend stores both headers in the user's session
+ Requests of several users share one connection to the backend, so leftover bytes become the start of the next request
- The proxy sends the request to all users of the same server
- Chunked bodies are not encrypted by TLS
! The backend stops reading the body early. The remaining bytes stay in the connection and are joined with whatever the proxy sends next, which can be the request of another user.
? The edge accepts HTTP/2 and forwards HTTP/1.1. Which statement about smuggling is right?
- HTTP/2 at the edge makes smuggling impossible
- Smuggling is possible only without TLS
- Only responses are at risk, because requests are binary
+ The translation to HTTP/1.1 can carry a wrong length to the backend
! HTTP/2 frames have their own lengths. The attack appears when the edge writes an HTTP/1.1 request and trusts a length header that the client wrote.
? A balancer keeps idle backend connections for 60 seconds. The application closes them after 5 seconds. What is the result?
- The balancer closes first, so everything works
- Every request after 5 seconds returns 504
+ Now and then a request is sent on a connection that is being closed, and the user gets a 502
- The application runs out of ports
! The application must keep idle connections longer than the balancer. Then the side that sends requests is the one that closes.
? A proxy log shows status 504 and a duration of 60.0 seconds. The application log shows the same request finished with 200 after 75 seconds. What is true?
+ The proxy gave up first, and the application worked 15 seconds for nobody
- The application sent the 504 and then changed it to 200
- The network lost the answer of the application
- The browser closed the connection after 60 seconds
! 60 seconds is a configured limit of the proxy. Inner limits should be shorter than outer ones, so that work stops when nobody waits for it.
? Why must a browser mask each WebSocket frame that it sends?
- To keep the content secret on an open Wi-Fi
- To compress repeated bytes before sending
- To let the server check who the user is
+ To stop a website from choosing bytes that an old proxy could read as an HTTP request
! The key travels in the frame, so masking hides nothing. It makes the bytes on the wire unpredictable for the page, and this protects proxies that do not understand WebSocket.
? A server sends prices to 10,000 clients. A few read very slowly. The library accepts every send() at once. What is the danger?
- The slow clients receive the messages in the wrong order
+ Unsent data grows in the server's memory until the process is killed
- TCP closes slow connections after the first full window
- The fast clients must wait for the slow ones on the network
! A full window stops TCP from sending, but the library continues to collect data. Limit the unsent data for each client, and drop old values or close the connection at the limit.
@@qa
? {0-1*} How does HTTPS work?
! The client connects and sends a ClientHello with a key share. The server replies with its key share, certificate and a signature. The client validates the certificate chain, the name and the dates, and checks the signature. Both derive the same symmetric keys from the Diffie-Hellman exchange and encrypt all HTTP data with them. Result: confidentiality, integrity and server authentication.
? {1-2*} Why use both symmetric and asymmetric cryptography?
! Asymmetric solves key agreement and identity between strangers but is slow. Symmetric is fast but needs a shared key. TLS uses the first to set up the second.
? {1-2*} What are the main differences between HTTP/1.1, HTTP/2 and HTTP/3?
! HTTP/1.1 handles one request at a time per connection in practice. HTTP/2 multiplexes streams over one TCP connection with compressed headers, but a lost packet stalls all of them. HTTP/3 runs on QUIC over UDP: independent streams, a faster handshake with TLS 1.3 built in, and connections that survive a network change.
? {1-2} Where would you store a login token in a browser?
! An HttpOnly, Secure, SameSite cookie is the usual recommendation, because scripts cannot read it. Then handle CSRF. localStorage is simpler, but any XSS can steal the token. Keep access tokens short-lived either way.
? {1-2*} Explain CORS to a junior developer.
! Browsers block a page from reading responses from another origin unless that server allows it by header. For some requests the browser first asks with an OPTIONS preflight. It protects users, not your API: curl ignores it. The fix belongs on the server, by allowing the specific origins you need.
? {2-3} How would you prevent an outage caused by an expired certificate?
! Automate renewal with ACME, reload the server after renewal, and monitor the expiry date seen from outside, with alerts at 30, 14 and 7 days. Keep an inventory that includes internal certificates.
? {0-1*} What is the difference between HTTP and HTTPS?
! HTTPS is the same HTTP protocol sent through an encrypted TLS connection. The methods, headers and status codes do not change.

| | HTTP | HTTPS |
|---|---|---|
| Default port | 80 | 443 |
| Data on the network | Readable text | Encrypted |
| Changes on the way | Not detected | Detected |
| Server identity | Not checked | Checked with a certificate |

With plain HTTP, someone on the same Wi-Fi can read a password or change the page. HTTPS costs an extra round trip for a new TLS 1.3 connection, but encryption itself is cheap on modern CPUs. Browsers also need HTTPS for HTTP/2 and for many features. It does not protect against bugs in the application, such as SQL injection.
? {0-1*} HTTP is stateless. What does this mean, and how do sites keep you logged in?
! Stateless means that each request stands alone. The protocol itself does not link a request to earlier ones, so the request must carry everything needed to understand it.

After login the server gives the client a value to send each time. This is either a random session ID in a cookie, with the data stored on the server, or a signed token such as a JWT.

The benefit is scaling: any server behind the load balancer can handle any request, if session data is in a shared store such as Redis. If each server keeps sessions in its own memory, users are logged out when they reach another server.
? {0-1*} Describe the structure of an HTTP request and response.
! A request has a request line, headers, an empty line and an optional body:

```http
POST /login HTTP/1.1
Host: example.com
Content-Type: application/json

{"user":"asha"}
```

I left out `Content-Length` to keep it short. A real request with a body needs it, or chunked encoding.

A response has a status line such as `HTTP/1.1 200 OK`, then headers, an empty line and the body. The headers describe the message: its type, length, caching rules and cookies. HTTP/2 has the same parts, but they are sent as binary frames instead of text lines.
? {0-1*} What is the difference between GET and POST?
! GET reads data. POST sends data to create something or start an action.

| | GET | POST |
|---|---|---|
| Parameters | In the URL | Usually in the body |
| Safe and idempotent | Yes | No |
| Cached | Often | Rarely |
| Bookmark, browser history | Yes | No |
| Repeat on refresh | Silent | Browser asks first |

POST is not secure by itself. Without HTTPS both can be read. But secrets should not go in a URL, because URLs are saved in browser history and server logs. A search is a good GET. An order is a good POST, with an idempotency key so that a retry does not create two orders.
? {0-1*} What do the classes of HTTP status codes mean?
! The first digit gives the class:

- **1xx** information, for example 101 when switching to WebSocket.
- **2xx** success: 200 OK, 201 Created, 204 No Content.
- **3xx** go elsewhere or use your copy: 301, 302, 304.
- **4xx** the client should change something: 400, 401, 403, 404, 429.
- **5xx** the server failed: 500, 502, 503, 504.

This matters for retries. A 503 or 504 can often be retried after a delay, if the request is safe to repeat. A 400 will fail again in the same way. An API should not return 200 with an error text inside, because monitoring, caches and clients will treat it as success.
? {0-1*} What are HTTP headers for? Give examples.
! Headers are name and value pairs that describe the message or give instructions. They are separate from the body, and names are not case-sensitive.

- About the body: `Content-Type`, `Content-Length`, `Content-Encoding`.
- About the request: `Host`, `Accept`, `Authorization`, `Cookie`, `User-Agent`.
- About the response: `Set-Cookie`, `Location`, `Retry-After`.
- Caching: `Cache-Control`, `ETag`, `Vary`.
- Security: `Strict-Transport-Security`, `Content-Security-Policy`.

A common confusion is `Content-Type` against `Accept`. The first says what I am sending. The second says what I want back.
? {0-1*} What are cookies, and how do they work?
! A cookie is a small piece of text that a server asks the browser to keep. The server sends `Set-Cookie: sid=abc`. The browser then adds `Cookie: sid=abc` to later requests to that site.

They are used for login sessions, preferences and tracking. A cookie without an expiry ends with the browser session. With `Max-Age` it stays longer. The size limit is about 4 KB.

For a login cookie I set `HttpOnly` so scripts cannot read it, `Secure` so it is sent only over HTTPS, and `SameSite` to reduce CSRF. I store only a random ID in it. Because cookies go with every request, large ones slow the site down.
? {0-1*} What do safe and idempotent mean? Give an example of each.
! A **safe** method is not meant to change anything. GET and HEAD are safe. An **idempotent** method can be sent many times with the same final state as sending it once. All safe methods are idempotent. PUT and DELETE are idempotent but not safe.

`PUT /users/5 {"city":"Pune"}` twice still gives Pune. `POST /orders` twice may create two orders.

It matters when a timeout happens and the client does not know whether the request worked. An idempotent request can be repeated. For POST I add an idempotency key, and the server returns the first result if it sees the same key again. These are rules for the developer. A GET that deletes data breaks them.
? {0-1} What is the difference between 401 and 403?
! **401** means "I do not know who you are". The login is missing, expired or invalid. The client should log in or refresh its token. The response should include a `WWW-Authenticate` header.

**403** means "I know who you are, but you may not do this". Logging in again as the same user will not help.

So 401 is about authentication and 403 is about authorization. Some APIs return 404 instead of 403, so that a user cannot learn that a private object exists. GitHub does this for private repositories.
? {0-1} What is the difference between PUT and PATCH?
! PUT replaces the whole resource. PATCH changes only the fields that are sent.

If a user has a name, an email and a phone, and I send `PUT` with only the name, the correct meaning is that the email and phone are removed. With `PATCH` they stay.

PUT is idempotent. PATCH may or may not be: "set the city to Pune" can be repeated safely, but "add 1 to the counter" cannot. In practice many APIs treat PUT like a partial update, so I would check the documentation.
? {0-1} Compare the redirect codes 301, 302, 307 and 308.
! There are two questions: is it permanent, and is the method kept?

| | Method may change to GET | Method and body kept |
|---|---|---|
| Permanent | 301 | 308 |
| Temporary | 302 | 307 |

For historical reasons, browsers change a POST to a GET after 301 or 302. So for an API that moved, 307 or 308 is safer. There is also 303, which always means "now GET this other page". It is useful after a form is submitted.

Browsers can remember a 301 for a long time, so a wrong permanent redirect is hard to undo. I use a temporary one until I am sure.
? {0-1} Why does HTTP/1.1 require the Host header?
! One IP address can serve many websites. The TCP connection contains only the IP and port, so the server needs the `Host` header to know which site is wanted. This is called virtual hosting. If it is missing in HTTP/1.1, the server must reply 400.

With HTTPS there is a similar problem earlier. The server must choose a certificate **before** it sees any HTTP header. So the client sends the name in the TLS handshake too, in a field called SNI.

In HTTP/2 the name is carried in the `:authority` field. An application should not blindly trust this value, for example when it builds a password reset link.
? {1-2*} How would you add HTTP caching to an application?
! I start with the type of data.

- **Files with a hash in the name**: `Cache-Control: public, max-age=31536000, immutable`. A new version gets a new name.
- **HTML pages**: `no-cache` with an ETag. The browser asks each time and usually gets a small 304.
- **Public API data**: a short life, such as `public, max-age=60`, perhaps with `stale-while-revalidate`.
- **Personal data**: `private, no-cache`, or `no-store` for sensitive data.

Then I set `Vary` when the response depends on a header such as `Accept-Encoding`. The hard part is a wrong cache entry. I cannot delete it from the users' browsers, so I keep long lifetimes only for names that change. I check the result with `curl -I` and the `Age` header.
? {1-2} Server sessions or JWT: which would you choose for login?
! For one website I choose **server sessions**. The cookie holds a random ID, the data is in Redis, and I can log a user out at once by deleting the entry. The cost is one fast lookup for each request.

I choose **JWT** when several services must check the user without calling a central store, or for mobile and third-party API clients. The weak point is revocation: a signed token stays valid until it expires. So I use short access tokens, around 15 minutes, with a refresh token that is stored on the server and can be cancelled.

I would also correct a common idea: JWT is not more secure. It is a format. Its payload can be read by anyone who has it.
? {1-2} What is the difference between encoding, encryption and hashing?
! | | Purpose | Key | Can it be reversed? |
|---|---|---|---|
| Encoding (Base64, URL) | Fit data into a format | No | Yes, by anyone |
| Encryption (AES) | Keep data secret | Yes | Yes, with the key |
| Hashing (SHA-256) | Make a fingerprint | No | No |

I use encryption for data that I must read again, such as a card number. I use hashing when I only need to compare, such as a file checksum. For passwords I use a slow, salted password hash such as Argon2id or bcrypt.

A JWT payload is a good trick question. It is only Base64url-encoded, so it is not secret.
? {1-2*} What is a digital certificate, and what does a certificate authority do?
! A certificate is a signed document that says "this public key belongs to this domain". It contains the domain names, the public key, the issuer, the validity dates and the issuer's signature.

A certificate authority checks that the applicant controls the domain, then signs the certificate. Browsers and operating systems already have a list of trusted root CAs. A root normally signs an intermediate, and the intermediate signs the site certificate. The browser follows the signatures up to a root that it trusts.

The certificate itself is public. The server proves that it is the owner by making a signature with the private key, which never leaves the server. A copied certificate is useless without that key.
? {1-2*} What is the difference between SSL and TLS?
! TLS is the successor of SSL. SSL 3.0 came in 1996 and TLS 1.0 followed in 1999. All SSL versions are broken, for example SSL 3.0 by the POODLE attack, and must be disabled. TLS 1.0 and 1.1 were deprecated in 2021. Today servers should offer TLS 1.2 and 1.3.

People still say "SSL certificate" out of habit. The certificate is the same kind for every version. The version is chosen in the handshake, from what both sides support.

On a server I would allow only TLS 1.2 and 1.3, and check with `openssl s_client -tls1_1` that old versions fail. Note that a new local OpenSSL may refuse old versions itself, so I also use a scanner.
? {1-2*} How do self-signed and CA-issued certificates differ?
! Both can encrypt traffic equally well. The difference is trust. A CA-issued certificate is signed by an authority that the client already trusts, after a check of domain control. A self-signed one is signed with its own key, so it proves nothing to a stranger. An attacker could make one with the same name.

Self-signed certificates are fine for local development. For internal services, a private CA is better: install one root on all machines, then sign many certificates. For public sites, a free CA such as Let's Encrypt is the simple choice. Telling users to click through the warning is dangerous, because it teaches them to ignore a real attack.
? {1-2*} What is XSS, and how do you prevent it?
! Cross-site scripting means that an attacker's JavaScript runs in your page, with the rights of the user. **Reflected** XSS comes from the request, **stored** XSS comes from the database, and **DOM-based** XSS comes from unsafe page code.

The script can read page data, act as the user, and steal tokens from localStorage.

Prevention, in order:

1. Escape output for its place: HTML, attribute, URL or script. Frameworks such as React do the basic part.
2. Avoid `innerHTML` and `dangerouslySetInnerHTML`. If users may write HTML, clean it with a tested library such as DOMPurify.
3. Add a Content Security Policy.
4. Set `HttpOnly` on session cookies.

HttpOnly does not stop XSS. The script can still send requests as the user.
? {1-2*} How does a CSRF attack work, and how do you stop it?
! The user is logged in to a bank, and the browser holds a cookie. The user opens another site, which contains a hidden form that posts to the bank. If the browser attaches the cookie, the bank sees a valid user and does the transfer. The attacker cannot read the answer, but the action is done.

Defences are `SameSite=Lax` or `Strict` on the cookie, a random CSRF token in forms that the server checks, and a check of the `Origin` header. GET must never change data.

If the API uses a token in the `Authorization` header, classic CSRF does not apply, because browsers do not add it by themselves. CORS is not a CSRF defence: a simple form POST is sent anyway.
? {1-2*} What is SQL injection, and how do parameterised queries prevent it?
! It happens when user input is joined into the SQL text, so the input can change the meaning of the query.

```python
# vulnerable
cur.execute(f"SELECT * FROM users WHERE name = '{name}'")
# fixed (placeholder style depends on the driver)
cur.execute("SELECT * FROM users WHERE name = %s", (name,))
```

With parameters, the value is handled as data and can never become SQL. An input such as `' OR '1'='1` is only a strange name.

Parameters do not work for table or column names, so I use an allow-list there. An ORM helps, but its raw query functions can still be unsafe. As extra protection, the application's database user should have only the rights it needs.
? {1-2*} What is the same-origin policy, and how is it related to CORS?
! An origin is scheme, host and port together. `https://a.com` and `https://api.a.com` are different origins. The same-origin policy is a browser rule: a script from one origin cannot read responses or page content from another. Without it, any site you visit could read your email in another tab.

CORS is the controlled exception. The server answers with `Access-Control-Allow-Origin`, and the browser lets that origin read the response.

So the policy blocks and CORS allows. A frequent bug is copying any `Origin` value into the response and also allowing credentials. That gives every website access to logged-in data. Use a fixed list.
? {1-2} What is the difference between Transfer-Encoding and Content-Encoding?
! **Content-Encoding** describes the content. `gzip` or `br` means that the body is compressed, and the client must unpack it before use. The client offers this with `Accept-Encoding`.

**Transfer-Encoding: chunked** describes how the bytes are moved on this HTTP/1.1 connection. The body is sent in pieces, each with its size, so the server can start before it knows the total length.

They can be used together: a page is compressed, and the compressed bytes are sent in chunks. A proxy may remove the chunking, but it should leave the content encoding. HTTP/2 has no chunked encoding, because DATA frames do that job.
? {1-2} Can you explain Diffie-Hellman to a non-expert?
! Two people agree on a secret while everybody listens. The usual comparison is mixing paint. Both start with a public colour. Each adds a private colour and sends the mix. Each then adds the private colour to the mix received. Both now have the same final colour, but a listener cannot separate the mixes.

With numbers: public p = 23 and g = 5. I choose 6 and send 5^6 mod 23 = 8. You choose 15 and send 19. I compute 19^6 mod 23 = 2, and you compute 8^15 mod 23 = 2.

Real TLS uses very large values or elliptic curves. New private numbers are used for each connection, which gives forward secrecy. It does not prove identity, so the server also signs the exchange.
? {2-3*} What changed between TLS 1.2 and TLS 1.3?
! - **Faster**: a full handshake takes one round trip instead of two, because the client sends its key share in the first message.
- **Always forward secret**: RSA key exchange was removed. Only temporary Diffie-Hellman is used with certificates.
- **Safer choices**: CBC suites, RC4, SHA-1 signatures and renegotiation are gone. Only a few authenticated cipher suites remain.
- **More private**: the server certificate is encrypted. In 1.2 it was readable on the network.
- **0-RTT resumption**: a returning client can send data at once, but it can be replayed.

If the client guesses a key group that the server does not support, the server asks again, and that costs one more round trip. TLS 1.2 is still acceptable with ECDHE and AES-GCM or ChaCha20.
? {2-3*} An attacker records your HTTPS traffic today and steals the server's private key next year. Can they read the traffic?
! With TLS 1.3, no. Also not with TLS 1.2 using ECDHE. The session keys came from temporary Diffie-Hellman values that were deleted after use. The private key was used only for signing. This property is **forward secrecy**.

With the old RSA key exchange, yes. The client encrypted the secret with the server's public key, so the private key opens every recorded session.

Two limits are worth saying. First, with the stolen key the attacker can pretend to be the server from now on, so I must revoke and replace the certificate. Second, forward secrecy protects past sessions, not data that leaked from the server itself.
? {2-3} Users see 502, 503 or 504 errors. How do you tell them apart and debug them?
! All three normally come from a proxy or load balancer.

| Code | Meaning | First check |
|---|---|---|
| 502 | The backend gave a broken answer or closed the connection | Crashes, wrong port, keep-alive timeouts |
| 503 | No capacity or no healthy backend | Health checks, deploys, overload |
| 504 | The backend did not answer in time | Slow queries, slow dependency |

I look at the load balancer log to see whether it or the application created the error, and which backend was used. Then I match the time with deploys and metrics. For 504 I compare the proxy timeout with the application time. Raising the timeout may hide the problem, while the slow query stays. Clients should retry with backoff, and only requests that are safe to repeat.
? {2-3} Some users are logged out at random. What could cause it?
! I first look for a pattern: one server, one browser, or a fixed time.

- **Sessions in server memory**: the load balancer sends the user to another server, or a server restarts. The fix is a shared store.
- **Store evicting data**: Redis is full and removes keys.
- **Different signing secrets**: one instance has a different key, so its tokens fail elsewhere.
- **Refresh race**: two tabs refresh at the same time, and the second uses an old refresh token. Allow a short grace period, or refresh through one path.
- **Cookie problems**: `Domain`, `Path` or `SameSite` is wrong, or there are too many cookies.
- **Clock difference** between servers, so `exp` or `nbf` checks fail.

I would log the exact reason for each rejected session. A plain "401" is not enough to find it.
? {2-3} Sessions are being hijacked. How do you investigate and respond?
! First I limit the damage: end the affected sessions, make those users log in again, and keep the logs.

Then I look for the path:

- Can scripts read the session? Look for XSS, missing `HttpOnly`, or tokens in localStorage.
- Is it sent without encryption? Look for a missing `Secure` flag or no HSTS.
- Is it leaked in URLs, logs or error reports?
- Is the session ID created again after login? If not, session fixation is possible.
- Are IDs random enough?

After the fix I shorten session life, ask for the password again before sensitive actions, and alert on unusual use. Binding a session to an IP address sounds good, but it logs out mobile users, whose address changes often.
? {2-3} Explain "Log in with Google" step by step.
! It uses OpenID Connect on top of OAuth 2.0, with the authorization code flow.

1. My app creates a random `state` and a PKCE verifier. It redirects the browser to Google with `state` and the hash of the verifier.
2. The user logs in at Google. My app never sees the password.
3. Google redirects back with a short-lived `code` and the same `state`.
4. My app checks `state`. Then its server sends the code and the verifier to Google's token endpoint.
5. Google returns an ID token and an access token.
6. My app checks the ID token's signature, issuer, audience and expiry. It finds or creates the user and starts its **own** session.

I match users by Google's stable `sub` value, not by email alone. An access token is for calling APIs. It is not proof of login.
? {2-3} After moving to HTTP/2, some mobile users report slower pages. Why could that be?
! HTTP/2 puts all streams on one TCP connection. On a network with packet loss, one lost packet stops delivery for every stream. With HTTP/1.1 the browser had about six connections, so one loss stopped only one of them. One connection also has one congestion window, which shrinks for everything after a loss.

I would check that this is the cause: compare users by network type, loss and protocol version, and use real user measurements, not only an office test. Other causes are poor prioritisation by the server, or assets still spread over many domains, so that connections cannot be shared.

HTTP/3 is the direct fix, because loss affects only one stream. I would enable it at the CDN and keep HTTP/2 as the fallback.
? {2-3} Is a man-in-the-middle attack still possible with HTTPS?
! If everything is configured well, an attacker on the network cannot read or change the data. The attacker has no trusted certificate for the domain. But there are gaps:

- The **first visit** uses `http://`, and the attacker keeps the user on plain HTTP. HSTS and the preload list solve this.
- The client **ignores certificate errors**, for example `verify=False` in code.
- A **bad root certificate** is installed on the device. Company proxies do this on purpose to inspect traffic.
- A CA issues a wrong certificate. Certificate Transparency logs help to detect that, and CAA records limit which CAs may issue.
- The user opens a **phishing domain** with its own valid certificate.

So HTTPS protects the connection to the named domain. It does not say that the domain is honest.
? {2-3} A user opened the account page and saw another person's data. What do you suspect?
! I treat it as a security incident, because private data was shown. My first suspect is a **shared cache**. The CDN stored a personal page and gave it to the next user.

1. Stop it: disable caching for that path and purge the CDN.
2. Check the response headers. A cached copy shows `Age` or a cache "HIT" header. Look for `public` or `s-maxage` on a personal response, or a CDN rule that caches everything.
3. If it was not the cache, check the application: a missing ownership check, a global variable that holds the current user, or a cache key without the user ID.

The fix is `Cache-Control: private, no-store` for account data, and a test with two users. Then I find out who was affected and follow the company's incident process.
? {2-3} An API call is slow. How do you find out which part of the HTTPS request takes the time?
! I use curl's timing values:

```bash
curl -s -o /dev/null -w 'dns %{time_namelookup}
tcp %{time_connect}
tls %{time_appconnect}
first byte %{time_starttransfer}
total %{time_total}\n' https://example.com
```

The values are seconds **from the start**, so I subtract neighbours. For example, with dns 0.02, tcp 0.10, tls 0.18, first byte 0.90 and total 0.95:

- TCP connect: 0.08, so the round trip is about 80 ms.
- TLS: 0.08.
- Waiting for the server: 0.72. This is the problem.
- Download: 0.05.

Here I would look at the application and its database. If TCP and TLS were the large parts, I would reuse connections or move closer to the user with a CDN. If the download were large, I would use compression or pagination.
? {0-1} Can someone on the same Wi-Fi see which HTTPS page you open?
! They can see **which site**, but not **which page**. The destination IP is visible, and the host name is normally visible in the DNS query and in the SNI field of the TLS handshake. The path, the query, the headers, the cookies and the content are encrypted.

They can also see how much data is sent and when, and sometimes that allows a guess. Encrypted DNS and Encrypted Client Hello hide the host name, if both the browser and the site support them. The IP address stays visible in any case.
? {0-1} Is it safe to put a token or password in the query string if the site uses HTTPS?
! No. HTTPS protects it on the network, but a URL is stored in many places: the browser history, the access logs of servers and proxies, monitoring tools, and sometimes the `Referer` header that is sent to other sites. People also copy and share links.

Send secrets in the body or in the `Authorization` header. If a link must contain a secret, as in a password reset, make it random, valid for a short time and usable only once.
? {0-1} A form was submitted, and the user presses refresh. How do you avoid a second submission?
! With the **POST, redirect, GET** pattern. The server handles the POST and answers with `303 See Other` and a `Location`. The browser then loads the result page with GET. A refresh repeats only this GET.

This solves the refresh. It does not solve a double click or a network retry. For those, I put a unique value in the form and let the server ignore a second request with the same value.
? {1-2} Why does the browser send an OPTIONS request before my API call, and how can you reduce these requests?
! It is a CORS preflight. The page and the API have different origins, and my request is not "simple", for example because it sends JSON or an `Authorization` header. The browser asks for permission before it sends the real request.

It costs one extra round trip. To reduce it:

- Send `Access-Control-Max-Age`, so that the browser remembers the answer for this URL.
- Serve the API under the same origin, for example `/api` behind one reverse proxy. Then CORS is not needed at all.

I would not change the content type to `text/plain` only to avoid it. That is a trick that removes a protection.
? {1-2} `app.example.com` calls `api.example.com`. Is this cross-origin, cross-site, both or neither?
! It is **cross-origin**, because the host is different. It is **same-site**, because both belong to the registrable domain `example.com` and both use HTTPS.

So the API must send CORS headers, and `fetch` needs `credentials: 'include'` to send cookies. But a cookie with `SameSite=Lax` or `Strict` is sent, because SameSite looks at the site and not at the origin.

There is a security side too. `SameSite` does not protect me from a hacked or taken-over subdomain, because its requests count as same-site.
? {1-2} Would you choose WebSocket or Server-Sent Events for live notifications?
! I would choose **SSE**. Notifications go only from the server to the client. SSE is normal HTTP, so login, logging and load balancers work as usual, and the browser reconnects by itself and sends `Last-Event-ID`.

I would choose **WebSocket** when both sides send often, for example in a chat with typing signs or in a game, or when I need binary data.

In both cases I must plan for open connections: heartbeats, proxy timeouts, enough memory for each connection, and a pub/sub system so that a message reaches the server that holds the user's connection.
? {1-2} Your API returns 304, but the page is still slow. What did the ETag save, and what did it not save?
! A 304 saves the **download**. It does not save the **round trip**, and often it does not save the **server work** either. If the server runs the full query, builds the JSON and then hashes it to compare the ETag, only the bytes are saved.

To make it faster, I would use a cheap ETag, such as a version number or an update time of the row, and check it before the heavy work. If the data may be a little old, I add `max-age` or `stale-while-revalidate`, and then no request is needed at all for that time.
? {1-2} Why do TLS connections need the correct time on the client?
! A certificate is valid only between two dates. The client compares them with its **own** clock. If the clock is in the past, a new certificate looks "not yet valid". If it is in the future, a good one looks expired.

It happens with devices that have an empty clock battery, new virtual machines, and small devices without a network time service. The sign is that **all** HTTPS sites fail on **one** machine. The fix is NTP, not turning off the check. The same clock problem also breaks JWT checks of `exp` and `nbf`.
? {2-3} Your service sits behind a load balancer. Users see rare 502 errors, but the application log shows nothing. Why?
! I suspect a race on **idle connections**. The load balancer keeps connections to the application open and uses them again. If the application closes an idle connection at the same moment as the balancer sends a new request on it, the request gets a reset. The balancer reports 502. The application never read the request, so it logs nothing.

```timeline
unit s
App keeps idle: 0-5 open; 5-8! closed
Balancer thinks: 0-6 still open; 6-8! request fails, 502
```

The fix is to make the idle timeout of the application **longer** than that of the balancer. For example, many Node.js versions close after 5 seconds by default, while a balancer often waits 60. I would check this with a packet capture or the balancer's error reason. Other causes are restarts without draining, and crashes before the log is written.
? {2-3} A website redirects forever after you put it behind a CDN. What is happening?
! Probably the TLS ends at the CDN, and the CDN connects to my server with plain HTTP. My server sees HTTP and answers "301, go to HTTPS". The browser follows it to the CDN, which again uses HTTP to my server.

```seq
Browser -> CDN: GET https://example.com
CDN -> Server: GET http://example.com
Server --> CDN: 301 to https://example.com
CDN --> Browser: 301 to https://example.com
note: The browser asks for the same URL again
```

The best fix is HTTPS between the CDN and the server, with certificate checks on. If plain HTTP must stay inside a trusted network, the server should look at `X-Forwarded-Proto`, but accept it only from the proxy. I would test with `curl -IL`, which prints each redirect.
? {2-3} Should a service retry automatically when a request fails? How do you do it without making an outage worse?
! Only if three things are true: the error may be temporary (a timeout, 502, 503, 504 or 429), the request is safe to repeat, and there is still time before the caller gives up.

Retries can multiply. If three layers each try three times, one user request can become 27 requests to the last service, exactly when it is weak. So I would:

- retry in **one** layer only, with a small number of tries,
- wait longer each time, with a random part, and respect `Retry-After`,
- set a retry budget, for example at most 10% extra requests,
- stop for a while with a circuit breaker when most calls fail.

A 400 or 403 is never retried. For a POST, I use an idempotency key.
? {0-1} A web page is slow. How do you begin?
! I first ask: slow for whom, on which page, and since when? Then I open the network tab with a cold cache and a slower network setting.

- If the **first byte** of the HTML is late, the server, the database or the distance is the problem.
- If the HTML is fast but nothing is drawn, CSS or a script in the head blocks the page.
- If text appears but the main image is late, the image is too big or is found too late.
- If the page is visible but clicks do nothing, long JavaScript tasks are running.

I change the largest part first and measure again. For the final proof I use data from real users, not only from my laptop.
? {0-1} What is the difference between `defer` and `async` on a script tag?
! Both download the script while the browser continues to read the HTML. The difference is when the script runs.

- `defer`: after the whole HTML is read, and in the order of the tags. Good for application code.
- `async`: as soon as the download ends, in any order. Good for independent scripts, such as statistics.

Without either, the browser stops reading the HTML until the script is loaded and has run. Scripts with `type="module"` behave like `defer` by default.
? {0-1} What is single sign-on, and why do companies want it?
! With single sign-on, the user logs in once at an identity provider and can then open many apps. Each app redirects the browser to the provider, and the provider answers with a signed statement about the user.

Users have one password, or none, to remember. The company has one place for the second factor, for rules, and for closing an account. The risk is also in one place: if the provider is down, nobody can log in, and if one account is stolen, many apps are open. So the provider needs strong protection, for example passkeys.
? {1-2} What is a Content Security Policy, and how would you add one to an existing site?
! It is a response header that tells the browser which sources may be used for scripts, styles, connections, frames and more. Its main job is to stop injected scripts when escaping was forgotten somewhere.

I would use a nonce: a new random value for each response, in the header and on my own script tags. I add `object-src 'none'` and `base-uri 'none'`.

On an existing site I start with `Content-Security-Policy-Report-Only`, collect reports, move inline handlers such as `onclick` into files, and then switch on blocking step by step. I avoid `'unsafe-inline'`, because it allows the attack that I want to stop.
? {1-2} What are the Core Web Vitals, and how do you improve each one?
! They are three measurements of what a user feels, checked at the 75th percentile of real visits.

| | Good | How to improve |
|---|---|---|
| LCP, main content visible | 2.5 s or less | Faster first byte, preload the main image, smaller files |
| INP, reaction to input | 200 ms or less | Less JavaScript, split long tasks |
| CLS, page jumps | 0.1 or less | Give images and adverts a fixed space |

I would measure them in the browser with real users and split the data by phone and desktop. A lab tool then helps to find the cause.
? {1-2} Compare SAML and OpenID Connect.
! Both let an app trust a login at another system. SAML 2.0 is from 2005 and sends a signed XML document, usually through the browser with a form POST. OpenID Connect is from 2014, builds on OAuth 2.0 and uses JSON and a JWT called the ID token.

OIDC is easier for mobile apps, single-page apps and APIs. SAML is still common in large companies. For a new product I start with OIDC and add SAML when customers need it.

In both cases I check the signature, the issuer, the audience and the time limits, and I use a tested library.
? {1-2} How does a passkey login work, and why is it safer than a password with an SMS code?
! At registration, the device creates a key pair for this one domain and sends the public key to the server. At login, the server sends a random challenge. The user unlocks the device, and it signs the challenge. The browser adds the real origin. The server checks all three: signature, challenge and origin.

A password and an SMS code can both be typed into a fake site, which sends them on in seconds. A passkey is not offered on another domain, so there is nothing to type. Also, a stolen database contains only public keys. The weak point is account recovery, so I would plan that part carefully.
? {2-3} An employee was removed from the identity provider but can still use your app. Why, and how do you fix it?
! The app asked the provider only once, at login, and then created its own session. This session does not know that the account is closed. Access tokens can also live on until they expire.

I would combine several measures:

1. Shorter app sessions, with a silent check at the provider when they end.
2. Account removal through SCIM or back-channel logout, which deletes the sessions in our store.
3. Refresh tokens that the provider can cancel.
4. A list of API keys and personal tokens per user, because these are often forgotten.

I would then define a target, for example "no access after 15 minutes", and test it with a real account.
? {2-3} You enabled HSTS with includeSubDomains, and an old internal tool stopped working. What now?
! The tool has only HTTP, and browsers that saw the header now refuse HTTP for every subdomain. They remember it for the full `max-age`, so removing the header does not help them.

The best fix is to give the tool a certificate, for example at a reverse proxy in front of it. If this takes time, the main domain can send `max-age=0` over HTTPS, which tells each browser to forget the rule at its next visit. That also removes the protection for the main site for a while.

The lesson is the order: list all subdomains, start with a `max-age` of some minutes, and increase it slowly. A preload entry would be much worse, because it is built into the browser and removal takes long.
? {1-2} How does HTTP/2 make repeated headers so small?
! With HPACK. Both sides keep two tables: a fixed one with 61 common headers, and a dynamic one that is filled during the connection. The first time a cookie is sent in full and stored under a number. In later requests only the number is sent, which is one or two bytes.

The dynamic table has a size limit, 4 KB by default. If headers are larger than that, or change in every request, the saving disappears. It is one more reason to keep cookies small.
? {2-3} What does GOAWAY tell a client, and why does it matter for retries?
! GOAWAY says that the server will take no new streams on this connection. It also contains the highest stream ID that the server may have processed. Streams above that number were certainly not processed, so the client can send them again on a new connection, even if they are not idempotent.

In HTTP/1.1 a closed connection leaves a doubt: the server may or may not have done the work. This is why a graceful shutdown should send GOAWAY, finish the open streams, and only then close.
? {2-3} What is a TLS session ticket, and what can go wrong with it in a fleet of servers?
! After the handshake the server gives the client a ticket. It contains the session secret, encrypted with a key that only the server knows. Next time the client shows it and both sides continue without certificates and signatures.

In a fleet all servers need the same ticket key. If they do not have it, most returning clients do a full handshake. It is not an error, so it is visible only in CPU and connect time. The key must also be changed often, because a stolen key opens recorded tickets. I keep old keys for a short time for reading only.
? {2-3} A colleague wants to enable 0-RTT for the whole API. What do you answer?
! Early data can be replayed. An attacker who copies the first packets can send them again, perhaps to another region, and the server cannot see the difference. For `GET` requests without side effects that is acceptable. For payments or anything that changes data it is not.

I would allow it only at the edge for safe methods, pass `Early-Data: 1` to the backends, and let them answer 425 when they need certainty. I would also measure first: with warm connections most requests have no handshake at all, so the gain may be small.
? {1-2} A site works in the browser, but a Java client reports "unable to find valid certification path". What are the two usual causes?
! First: the server does not send the intermediate certificate. Browsers often have it stored, Java does not. I check with `openssl s_client -connect host:443 -servername host` and fix the server's chain file.

Second: the site uses a private company CA. Java has its own trust store, `cacerts`, and does not read the one of the operating system by default. I add the CA there or give the client its own trust store. I never switch the check off.
? {2-3} What is HTTP request smuggling, and how do you prevent it?
! It is a disagreement about where a request ends. A proxy and a backend share a connection that carries requests of many users. If one uses `Content-Length` and the other uses `Transfer-Encoding`, some bytes of the attacker's body are read as the beginning of the next request. The attacker can get around rules of the proxy, or affect another user's request.

I prevent it by using HTTP/2 up to the backend, by refusing requests with unclear length, and by keeping all layers updated. I also check permissions in the backend, so that passing the proxy is not enough. In logs, a different number of requests in proxy and backend is a warning.
? {2-3} You see 502 errors only at night, when traffic is low. What is your theory?
! At low traffic the connections between balancer and application become idle. If the application closes idle connections earlier than the balancer, a new request can meet a connection that is just closing. During the day the connections are never idle long enough.

I check that the balancer has no backend status for these requests and that the application has no log line. Then I set the idle timeout of the application above that of the balancer, for example 65 seconds against 60. If errors remain, I look at nightly jobs, restarts and memory limits.
? {1-2} How do you find out which layer produced a 502?
! I compare what each layer logged for the same request ID. A proxy usually logs two statuses: its own and that of the backend. If its own is 502 and the backend field is empty, the proxy created the error, because it got no valid answer. If the backend field is also 502, the error came from further inside.

I also look at the duration. A few milliseconds suggest a refused connection. A longer time suggests that the application died while it worked on the request.
? {2-3} How do you choose timeouts for a chain of services?
! I start with what the user accepts, for example 10 seconds, and make every inner limit smaller. Then the innermost service fails first, with a clear error, and the outer ones still have time to react. Retries must fit into the time of the caller.

Better than fixed numbers is a **deadline** that travels with the request, as in gRPC. Every service sees how much time is left and stops when it is used up. And a timeout should cancel the work, not only the waiting, so the database statement gets a limit too.
? {2-3} How do you deploy a new version of a server that holds 100,000 WebSocket connections?
! Such a server never becomes empty by itself, so I drain it on purpose. First it is marked as not ready, so it gets no new connections. Then it closes connections in small groups, for example 1,000 per second, with a close code that means "restart". The clients wait a random time, reconnect to other servers, and ask for the messages after their last number.

I check three things before: the grace period is longer than the drain, the other servers have room, and the login and profile services can handle the reconnects. Afterwards the new server is almost empty, so I use a maximum connection age to spread the clients again.
? {1-2} WebSocket works on your laptop, but in production it closes after 60 quiet seconds. Why?
! There is a proxy between browser and app. It closes connections on which no byte moves for some time, and 60 seconds is a usual default, for example in Nginx and in AWS load balancers.

I send a ping from the server every 20 to 30 seconds. That is better than only raising the timeout, because it also finds dead clients and keeps other devices on the path, such as NAT routers, from forgetting the connection.
@@sources
- HTTP interview questions, Indeed | https://in.indeed.com/career-advice/interviewing/http-interview-questions
- HTTP protocol interview questions, Javarevisited | https://javarevisited.blogspot.com/2023/08/http-protocol-interview-questions-for.html?m=1
- HTTP interview questions, Final Round AI | https://www.finalroundai.com/blog/http-interview-questions
- Web fundamentals interview questions, DEV Community | https://dev.to/lourdesyang1023/mastering-web-fundamentals-top-interview-questions-and-answers-http-tls-security-performance-30oo
- Web security interview questions, Devinterview.io on GitHub | https://github.com/devinterview-io/web-security-interview-questions
- SSL handshake interview questions, Climb the Ladder | https://climbtheladder.com/ssl-handshake-interview-questions/
- TLS handshake interview guide, TechInterview | https://www.techinterview.org/post/3233477262/tls-handshake-interview/
- Networking interview questions, TechInterview | https://www.techinterview.org/post/3233460383/networking-interview-questions/
- Networking interview questions, GeeksforGeeks | https://www.geeksforgeeks.org/computer-networks/networking-interview-questions/
- Set-Cookie reference, MDN | https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie
- RFC 9700, Best Current Practice for OAuth 2.0 Security, IETF | https://datatracker.ietf.org/doc/html/rfc9700
- Password Storage Cheat Sheet, OWASP | https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
- RFC 9113, HTTP/2, RFC Editor | https://www.rfc-editor.org/rfc/rfc9113.txt
- RFC 9114, HTTP/3, RFC Editor | https://www.rfc-editor.org/rfc/rfc9114.txt
- RFC 7541, HPACK, RFC Editor | https://www.rfc-editor.org/rfc/rfc7541.txt
- RFC 9204, QPACK, RFC Editor | https://www.rfc-editor.org/rfc/rfc9204.txt
- RFC 8446, TLS 1.3, RFC Editor | https://www.rfc-editor.org/rfc/rfc8446.txt
- RFC 8470, Using Early Data in HTTP, RFC Editor | https://www.rfc-editor.org/rfc/rfc8470.txt
- RFC 5280, X.509 Certificate and CRL Profile, RFC Editor | https://www.rfc-editor.org/rfc/rfc5280.txt
- Module ngx_http_ssl_module, Nginx | https://nginx.org/en/docs/http/ngx_http_ssl_module.html
- RFC 9112, HTTP/1.1, RFC Editor | https://www.rfc-editor.org/rfc/rfc9112.txt
- Troubleshoot your Application Load Balancers, AWS | https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-troubleshooting.html
- Module ngx_http_proxy_module, Nginx | https://nginx.org/en/docs/http/ngx_http_proxy_module.html
- Cloudflare 5xx errors, Cloudflare docs | https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/
- Node.js http module, server.keepAliveTimeout | https://nodejs.org/api/http.html
- Request distribution and timeouts, Google Cloud Load Balancing | https://cloud.google.com/load-balancing/docs/https/request-distribution
- RFC 6455, The WebSocket Protocol, RFC Editor | https://www.rfc-editor.org/rfc/rfc6455.txt
- RFC 8441, Bootstrapping WebSockets with HTTP/2, RFC Editor | https://www.rfc-editor.org/rfc/rfc8441.txt
- WebSocket proxying, Nginx | https://nginx.org/en/docs/http/websocket.html
- WebSocket close codes, IANA | https://www.iana.org/assignments/websocket/websocket.xhtml
