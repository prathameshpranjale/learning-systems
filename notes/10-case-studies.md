# System Design Case Studies
> Popular design questions worked through, large systems and class design, each with an architecture picture.
@@lesson URL shortener
**Try it yourself for 20 minutes before reading.** This applies to every case here.

## Requirements
Create a short link, redirect quickly, optional custom alias and expiry, click counts. Assume 100 million new links a month and 100 reads per write.

```
Writes: 100M / 2.6M s  = about 40 per second
Reads:  40 x 100       = about 4,000 per second
5 years: 6 billion links x 500 bytes = 3 TB
```

## API and data
```
POST /links {"url": "...", "alias": "..."}  -> 201 {"short": "https://sho.rt/aZ3kP9x"}
GET  /aZ3kP9x                               -> 302 Location: ...

links(code PK, url, user_id, created_at, expires_at)
```

## Design
```graph
node Client 0 0 user
node Load balancer 0 1
node App 1 1
node Redis 2 0 store
node Database 2 1 store
node Click queue 1 2 queue
node Click worker 2 2
node Analytics 3 2 store
Client -> Load balancer
Load balancer -> App
App -> Redis: 1. get
App -> Database: 2. miss
App --> Click queue: click
Click queue --> Click worker
Click worker --> Analytics: add up
```

One redirect that is not in the cache:

```seq
Browser -> App: GET /aZ3kP9x
App -> Redis: get aZ3kP9x
Redis --> App: nothing
App -> Database: find by code
Database --> App: long URL
App -> Redis: save for 24 hours
App --> Browser: 302 Location: long URL
```

**How much cache?** If 20% of a day's reads are different links, that is 0.2 x 4,000 x 86,400 = about 70 million links x 500 bytes = 35 GB. That fits in one large Redis server or a small cluster. The 20% is an assumption, so say it aloud.

## Generating the code
Base62 (a-z, A-Z, 0-9) with 7 characters gives 62^7, about 3.5 trillion codes.

| Method | For | Against |
|---|---|---|
| Hash the URL and cut it | Same URL gives the same code | Collisions must be checked |
| **Counter to Base62** | No collisions | Guessable; the counter needs scaling |
| Random + unique constraint | Simple, hard to guess | Occasional retry |

To scale the counter, each server reserves a **range** of 1,000 numbers. A crash wastes a few, which is harmless.

```cells
Server A: 1-1000, *4001-5000
Server B: 1001-2000
Server C: 2001-3000, 3001-4000
```

Server A used its first range and took the next free one. The database only has to answer "give me a range" once per 1,000 links.

**Base62 by hand**, with the digits 0-9, then a-z, then A-Z. Divide by 62 again and again, and read the remainders from last to first:

```
1,000,000 / 62 = 16129  remainder  2  -> 2
   16,129 / 62 =   260  remainder  9  -> 9
      260 / 62 =     4  remainder 12  -> c
        4 / 62 =     0  remainder  4  -> 4
code = 4c92
```

To get 7 characters from the first day, start the counter at 62^6, about 56.8 billion.

## Decisions to discuss
- **301 or 302?** 301 is cached by browsers: less load, but you lose click data and cannot change the target. Use **302** when analytics matter.
- **Counting clicks**: send events to a queue, never update a row during the redirect.
- **Database**: a simple key lookup, so key-value fits well. One SQL database with replicas also handles this load.
- **Abuse**: rate limit creation and check URLs against malware lists.

- **Expired links**: check `expires_at` on each read and answer `410 Gone`. Give the cache entry a lifetime that ends no later than the link does. A slow background job empties old rows but keeps the code, so that it is never given out again.
- **Unknown codes**: robots try random codes, and each one misses the cache. Cache "not found" for a minute too. Two traps: look in the primary database first, because a replica that is behind does not know a new link yet, and remove this cache entry when the code is created.

```real
Where: A parcel company sends an SMS with a short link such as `prc.example/7Kq2p`. An SMS has little space, and the company wants to know how many people opened the link.
Problem: Tests show thousands of clicks before any customer has read the message. Phones and chat apps open links by themselves to build a preview, so the click numbers are far too high.
Fix: Store the raw clicks with user agent and time, and filter known preview robots and `HEAD` requests when counting. Keep the raw events for some weeks, so that the numbers can be calculated again when the rules improve.
Problem: Old links live in printed letters and PDFs. If the service closes or reuses a code, people land on a dead page, or worse, on somebody else's page.
Fix: Never reuse a code. Decide the lifetime before launch, tell users about it, and answer expired links with a clear page and status 410, not with a redirect to the start page.
Story: Google closed goo.gl to new links years ago and planned to switch the old ones off on 25 August 2025. On 1 August 2025 it changed the plan: only links without recent activity stop, the others continue to work. | https://developers.googleblog.com/en/google-url-shortener-links-will-no-longer-be-available/
```

@@lesson Distributed rate limiter
## Requirements
Limit each API key, for example to 100 requests a minute. It must work across many servers, add only a few milliseconds, and give clear replies.

## Where?
In the API gateway, so all services benefit.

```graph
node Clients 0 0 user
node Load balancer 0 1
node Gateway 1 1 0
node Gateway 2 1 2
node Redis 2 1 store
node Services 3 0
node Rules DB 2 2 store
Clients -> Load balancer
Load balancer -> Gateway 1
Load balancer -> Gateway 2
Gateway 1 -> Redis: token?
Gateway 2 -> Redis: token?
Gateway 1 -> Services: allowed
Gateway 2 --> Rules DB: limits
```

Each gateway takes a token from Redis for every request. Both use the same counters, so the limit is right whichever one gets the request. Both also load the rules and forward allowed requests. The drawing shows each of these once.

## Token bucket
Each key has a bucket holding up to `capacity` tokens and refilled at `rate` per second. Each request takes one.

```
now     = current time
tokens  = min(capacity, tokens + (now - last) * rate)
if tokens >= 1:  tokens -= 1 ; allow
else:            reject with 429, Retry-After = (1 - tokens) / rate
save tokens, last = now ; expire idle keys
```

Read, calculate and save must be **one atomic step**, or two servers can spend the same token. Use a Redis Lua script.

Without the script, with one token left:

```timeline
unit ms
Gateway 1: 0-1 read: 1; 1-3 calculate; 3-4 write: 0
Gateway 2: 1-2! read: 1; 2-4 calculate; 4-5! write: 0
```

Both saw one token, so both allowed the request.

**What the interviewer may notice:** a full bucket of 100 with a refill of 100 per minute can let through almost 200 requests in the first minute: 100 at once and about 100 refilled. A smaller bucket, for example 20, lowers this to about 120. If the limit must be strict, use a sliding log.

```viz bucket
```


## Decisions to discuss
| Question | Answer |
|---|---|
| Redis is down? | **Fail open** for normal APIs, with a local limit as backup. **Fail closed** for login or OTP attempts. Open means that requests pass, closed means that they are refused. |
| Too much latency? | Count locally and sync to Redis in batches. Slightly inaccurate. |
| Very hot key? | Split its limit across several sub-keys |
| Different plans? | Rules stored in config and cached in the gateway |
| Different time on servers? | Use the Redis server's time |

## Client view
Return `429`, `Retry-After`, and the remaining quota in headers. Clients should back off with jitter.

Monitor how many requests are rejected per rule. A sudden jump may be an attack, or a limit that is set wrongly.

All algorithms with code in Python, Java and C++ are in "Rate limiting, every algorithm" in the topic Distributed Systems.

```real
Where: A weather API sells a free plan with 60 calls a minute and a paid plan with 3,000. The limiter in the gateway enforces the plans and protects the forecast servers from a customer's broken script.
Problem: A company calls support: "We are blocked, but we make few calls." Their 300 employees share one office IP address, and the limiter counts by IP.
Fix: Count by API key or user when there is one, and use the IP only for requests without a login, with a higher limit. Run every new rule in "log only" mode for some days, and look at who would have been blocked.
Story: In 2017 Stripe described four limiters working together: requests per second, requests at the same time, and two that drop less important traffic under load. They use token buckets in Redis, and an error in the limiter lets the request through. | https://stripe.com/blog/rate-limiters
```

@@lesson News feed
## Requirements
Users follow others, publish posts, and see recent posts from people they follow. Feed loads in under 300 ms. A few seconds of delay is fine.

10 million daily users, 10 feed loads each: about 1,200 reads per second, 5,000 at peak.

## The central choice: fan-out
| | On write (push) | On read (pull) |
|---|---|---|
| When posting | Add the post ID to every follower's feed | Save only the post |
| When reading | Read one ready list | Collect from everyone followed and merge |
| Good | Very fast reads | Cheap writes |
| Bad | 10 million followers = 10 million writes | Slow for users following many |

**Hybrid answer**: push for ordinary users, pull for celebrities. The reader merges the two. Skip pushing to inactive users.

The merge when Ben opens his feed. Higher ID means newer, and coloured boxes are posts from a celebrity:

```cells
Pushed to Ben: 98, 91, 85
Pulled (celebrity): *95, *90
Merged feed: 98, *95, 91, *90, 85
```

## Design
```graph
node Author 0 0 user
node Post API 1 0
node Posts DB 2 0 store
node Queue 1 1 queue
node Fan-out 2 1
node Follows DB 3 1 store
node Feed cache 2 2 store
node Feed API 1 2
node Reader 0 2 user
node Post cache 1 3 store
Author -> Post API: new post
Post API -> Posts DB: 1. save
Post API --> Queue: 2. ID
Queue --> Fan-out
Fan-out -> Follows DB: followers
Fan-out -> Feed cache: push
Reader -> Feed API: open feed
Feed API -> Feed cache: get IDs
Feed API -> Post cache: content
```

The tables behind it:

```
posts(id PK, author_id, body, media_key, created_at, deleted_at)   index (author_id, id)
follows(follower_id, followee_id)   PK (follower_id, followee_id), index (followee_id)
```

`follows` is read in both directions: "whom do I follow?" for pull, and "who follows me?" for push. So it needs two indexes.

- The feed cache keeps only **post IDs**, about 500 per user, in a sorted set. Content is loaded in one batch from the post cache. For 10 million users the IDs alone are 10M x 500 x 8 bytes = 40 GB. A sorted set needs several times more, so spread it over several Redis servers.
- An edited or deleted post then needs no change to feeds: filter it on read.
- Use a **cursor** for pagination, because new posts keep arriving.
- A crash between "save" and "queue" would leave a post that no follower sees. Write the event in the same transaction as the post (outbox). A repeat is harmless, because a sorted set keeps each ID once.
- Images go in object storage behind a CDN.

## Decisions to discuss
- **Like counts**: approximate, in Redis, saved to the DB in batches.
- **Cache lost?** Rebuild the feed with the pull method. The database stays the source of truth.
- **Seeing your own post**: add the author's own new post on read, so fan-out delay is not noticed.
- **Ranking**: collect a few hundred candidates, score them, return the top ones.

```real
Where: The start page of a photo app. A teacher who follows 200 friends and one football star sees one mixed list, although the friends' posts were pushed to her list and the star's posts were pulled when she opened the app.
Problem: A star with 20 million followers posts during a final. The fan-out queue fills with 20 million small writes, and normal users' posts, which stand behind them, reach their friends 15 minutes late.
Fix: Authors above a follower limit are not pushed at all. Large fan-outs that remain are cut into batches and go to a slower queue, so small ones overtake them. The team watches the time from "post" to "last feed written".
Story: Facebook's News Feed backend is a well-known example of building on read. Multifeed looks up a user's friends, finds their recent actions and ranks them. In 2015 the team put the CPU-heavy and memory-heavy parts on separate servers and reported 40% better efficiency. | https://engineering.fb.com/2015/03/10/production-engineering/serving-facebook-multifeed-efficiency-performance-gains-through-redesign/
```

@@lesson Chat application
## Requirements
One-to-one and small group chat, delivery within a second, history on several devices, offline delivery, sent/delivered/read marks. **Messages must not be lost.**

## Connection
WebSocket, because both sides send at any time. Connections are long-lived, so chat servers hold state: which user is on which server.

```graph
node Alice 0 0 user
node Server A 1 0
node Message DB 2 0 store
node Broker 1 1 queue
node Push service 2 1
node Phone 3 1 user
node Bob 0 2 user
node Server B 1 2
node Sessions 2 2 store
Alice -> Server A: socket
Server A -> Message DB: 1. save
Server A --> Broker: 2. send
Broker --> Server B: 3. route
Server B -> Bob: socket
Server B -> Sessions: register
Broker --> Push service: offline
Push service --> Phone
```

`Sessions` says which server holds each user. Bob's server registers him there when he connects, and the routing step reads it.

**Estimate:** assume 10 million users connected at once, and 100,000 connections per server. That needs 100 chat servers. The limit is usually memory per connection, not CPU. If each user sends 40 messages a day, 10M x 40 / 86,400 is about 4,600 messages per second.

A session store (Redis) maps user to server, with an expiry renewed by heartbeats.

## Sending one message
```seq
Alice -> Server A: message, client_id c1
note: Server A saves the message first
Server A --> Alice: ack: sent, seq 57
Server A -> Server B: route to Bob (through the broker)
Server B -> Bob: message, seq 57
Bob --> Server B: ack: delivered
```

**Save before acknowledging.** If the ack is lost, Alice's app resends with the same `client_id`. The server finds the saved message, does not store it again, and **sends the same ack again** (seq 57). If it only ignored the duplicate, Alice's app would try forever.

The marks the sender sees are a small state machine:

```graph
node Sending 0 0
node Sent 1 0
node Delivered 2 0
node Read 3 0
Sending -> Sent: saved
Sent -> Delivered: phone ack
Delivered -> Read: opened
```

## Data model
```
messages(conversation_id, seq, sender_id, client_id, body, created_at)
primary key (conversation_id, seq)
```

Add a unique rule on `(conversation_id, sender_id, client_id)`, so that a resend cannot create a second row. Cassandra has no such rule, so there the owner of the conversation must check it.

The key keeps a conversation together and ordered. That suits Cassandra, or SQL sharded by `conversation_id`. **Who gives out `seq`?** Two messages must not get the same number. In SQL, raise a counter in the conversation row in the same transaction. Cassandra has no cheap counter of this kind, so many designs let one server own each conversation and number its messages. If two servers believe for a moment that they are the owner, both can give number 58, and a normal Cassandra insert overwrites the first message silently. Insert with `IF NOT EXISTS` there. A refused insert means that the number is taken, so read the newest number again.

## Decisions to discuss
- **Order**: a sequence number per conversation, assigned by the server. Phone clocks cannot be trusted.
- **Sync**: each device remembers the last `seq` **without a gap before it** and asks for anything newer when it reconnects. This also repairs missed messages. The owner saves the messages of a conversation in order, so a number that is missing on the server too was never used, and the device skips it.

```cells
On the server: 54, 55, 56, 57, 58
On Bob's phone: 54, 55, *missing, *missing, 58
```

Bob's phone gets 58 but has only 55. The gap shows that something is missing, so it asks for 56 and 57. A number per conversation makes this check possible. A timestamp does not. The same design with a failure at every arrow and 100 million users is in "Two complete designs: failure at every arrow" in the topic Distributed Systems.
- **Large groups**: do not copy the message per member. Store once and let members read.
- **Presence**: update on heartbeat, and only tell people who have the chat open.
- **Server restart**: clients reconnect with random delay, to avoid a rush.
- **End-to-end encryption**: the server stores only encrypted text, so server-side search is not possible.

```real
Where: A class group with 60 pupils in a school chat app. When the teacher writes "No school tomorrow", all phones ask for the same message within seconds, and pupils who were offline get it when they connect again.
Problem: One very active group has far more traffic than others. All its messages sit in one database partition, so that server becomes slow, and other groups on the same server suffer too.
Fix: Put a time bucket into the partition key, such as `(conversation_id, week)`, so a busy group spreads over several partitions. Before the database, combine equal reads: 1,000 people who open the same page cause one query.
Story: Discord had trillions of messages on 177 Cassandra nodes and fought with hot partitions. It added a service that merges equal requests, and in May 2022 moved to 72 ScyllaDB nodes. The p99 for reading old messages went from 40 to 125 ms down to 15 ms. | https://discord.com/blog/how-discord-stores-trillions-of-messages
```

@@lesson Notification system
## Requirements
Send push, SMS and email for many internal services. Respect user preferences. Urgent messages (OTP) must not wait behind marketing. No duplicates, as far as possible.

## Design
```graph
node Services 0 0 user
node Notify API 0 1
node Prefs, status 0 2 store
node sms-high 1 0 queue
node push-high 1 1 queue
node email-low 1 2 queue
node SMS workers 2 0
node Push workers 2 1
node Email workers 2 2
node SMS gateway 3 0
node APNs + FCM 3 1
node Email service 3 2
Services -> Notify API: send
Notify API -> Prefs, status: check
Notify API --> sms-high
Notify API --> push-high
Notify API --> email-low
sms-high --> SMS workers
push-high --> Push workers
email-low --> Email workers
SMS workers -> SMS gateway
Push workers -> APNs + FCM
Email workers -> Email service
```

**Estimate:** assume 10 million users and 5 notifications each per day: 50M / 86,400 = about 600 per second. A campaign to 10 million users in one hour adds 2,800 per second. So the campaign, not the daily traffic, decides the size.

1. The API validates, checks the `idempotency_key`, stores the request and returns **202**. The caller sends the same key again when it repeats a request, so the API recognises the repeat and does not create a second message. A crash can come before step 3, so a loop sends stored requests that are not in a queue yet (outbox).
2. Preferences, quiet hours and limits per user are applied. A login code skips quiet hours and marketing settings, because the user has just asked for it.
3. Messages go to separate queues: `sms-high`, `email-low`, and so on.
4. Workers call the providers (APNs, FCM, an SMS gateway).
5. Provider callbacks update the status.

```graph
node QUEUED 0 0
node SENT 1 0
node DELIVERED 2 0
node FAILED 1 1 bad
node EXPIRED 0 1 bad
QUEUED -> SENT: provider accepted
SENT -> DELIVERED: callback
SENT -> FAILED: callback
QUEUED -> EXPIRED: too old
```

`SENT` means only that the provider took the message. It does not mean the phone got it. That is why the callback matters. It can arrive before the worker has saved `SENT`, so accept it from `QUEUED` too, and never go back from `DELIVERED` to `SENT`.

## Decisions to discuss
| Topic | Approach |
|---|---|
| Priority | Separate queues and workers. OTP never waits behind a campaign. |
| Provider down | Retry with growing waits (backoff). After many errors stop calling for a while (circuit breaker), and switch to a second provider |
| Duplicates | Unique key per (event, user, channel). A small risk remains if a worker crashes after sending. |
| OTP too late | Give messages an expiry and drop them when it passes |
| Campaign to 10M users | Split into batches and respect provider limits |
| Invalid device tokens | Remove them when the provider reports it |

Why priority needs its own queue:

```cells
One queue: promo, promo, promo, promo, promo, promo, *OTP waits
Queue low: promo, promo, promo, promo, promo, promo
Queue high: *OTP goes first
```

**An honest point that impresses**: exactly-once delivery to a phone is not possible, because you cannot commit your database and the provider's send together. Choose at-least-once for OTP, and at-most-once for marketing.

Track the delivery rate per provider and channel, and the queue age. **Age of the oldest message** is a better alert than queue length.

```real
Where: A pharmacy app sends "Your medicine is ready" by push, and by SMS if the push is not confirmed in ten minutes. The same system sends login codes and, once a month, a newsletter.
Problem: A customer says: "I never got the message." Five systems were involved, each with its own log format. Two engineers need a day to find out that the phone had an old device token.
Fix: Give each notification one ID and record every step with it: accepted, filtered by settings, sent, confirmed by the provider, opened. Support staff can then see the path of one notification on one page.
Story: Slack had this problem and made each notification its own **trace**, kept at 100% instead of the usual 1% sample. In 2023 it reported that support staff needed 30% less time to sort such tickets. | https://slack.engineering/tracing-notifications/
```

@@lesson Ticket booking
## Requirements
Browse shows, choose seats, hold them during payment, confirm. **Never sell a seat twice.** Handle a rush when a popular show opens.

## Data
```
shows(id, venue_id, starts_at)
show_seats(show_id, seat_no, status, hold_until, booking_id)   PK (show_id, seat_no)
bookings(id, user_id, show_id, status, amount, payment_ref, idempotency_key)   UNIQUE (user_id, idempotency_key)
```

**Estimate:** assume 1,000 cinemas, 5 halls, 5 shows a day, 200 seats: 5 million seats a day, so rows are not a problem. The hard moment is one show: 100,000 people want 200 seats in the same minute.

## Design
```graph
node Users 0 0 user
node Waiting room 0 1
node Browse API 1 0
node Booking API 1 1
node Cache 2 0 store
node Bookings DB 2 1 store
node Payment 1 2
node Outbox relay 2 2
node Ticket mail 3 2
Users -> Waiting room
Waiting room -> Browse API: look
Waiting room -> Booking API: hold
Browse API -> Cache: old ok
Booking API -> Bookings DB: exact
Payment --> Booking API: webhook
Outbox relay -> Bookings DB: read events
Outbox relay --> Ticket mail
```

## Holding a seat
```sql
UPDATE show_seats
SET status = 'HELD', booking_id = 881, hold_until = NOW() + INTERVAL '10 minutes'
WHERE show_id = 5 AND seat_no IN ('A1', 'A2')
  AND (status = 'FREE' OR (status = 'HELD' AND hold_until < NOW()));
-- If affected rows is not 2, roll back: someone else has a seat
```

One atomic statement decides the winner. Expired holds become available by themselves, and a cleanup job is only housekeeping.

```timeline
unit ms
Ravi: 0-5 UPDATE A1 (gets lock); 5-10 COMMIT, 1 row
Sara: 2-10! waits for the row lock; 10-13 0 rows, too late
```

When Sara's update continues, the database checks her `WHERE` again. The seat is now `HELD`, so nothing changes.

**Two seats, two buyers:** Ravi takes A1 then A2, and Sara takes A2 then A1. Each can wait for the other, which is a **deadlock**. The database stops one of them, and the app must try again or say "taken". To avoid it, lock the seats in a fixed order first, with `SELECT ... ORDER BY seat_no FOR UPDATE`. What the database does inside while Sara waits is in "Locks, deadlock detection and serializable, from the inside" in the topic Storage Engines.

## The life of a seat
```graph
node FREE 0 0
node HELD 1 0
node SOLD 2 0
FREE -> HELD: hold, 10 min
HELD -> FREE: expired, cancelled
HELD -> SOLD: payment confirmed
```

The last step needs the same care as the first:

```sql
UPDATE show_seats SET status = 'SOLD'
WHERE show_id = 5 AND booking_id = 881 AND status = 'HELD';
-- 2 rows: confirm. Fewer: the hold ended and a seat is free again or taken, so roll back
```

**Before this step**, look at the booking itself. A **webhook** is a call from the payment provider to our server that reports the result. The provider can send the same one twice, and the second one also finds 0 `HELD` seats. So first run `UPDATE bookings SET status = 'CONFIRMED', payment_ref = 'p1' WHERE id = 881 AND status = 'PENDING'` in the same transaction. If it changes 0 rows, read the booking. The same `payment_ref` means a repeat: answer 200 and stop. Without this check, a repeated webhook refunds a good booking. A different or empty `payment_ref` means that the booking was paid twice or cancelled, so refund this payment.

If the booking was `PENDING` but the seats are gone, roll back and try the hold and both updates once more. If that fails too, change the booking from `PENDING` to `REFUNDED`, with the `payment_ref`, and save the refund request in the same transaction (outbox), so that a crash cannot lose it. The payment reference is also the idempotency key of the refund, so a repeat cannot refund twice.

## Flow
```seq
User -> Booking: hold A1, A2
Booking --> User: held for 10 minutes
User -> Payment: pay, idempotency key
Payment -> Booking: webhook: paid
Booking --> User: confirmed, ticket sent
```

## Decisions to discuss
- **Payment arrives after the hold expired**: if the seats are still free, confirm. Otherwise refund automatically. Make the hold a little longer than the payment session.
- **Seat map**: serve from a cache that is a few seconds old. The hold step always checks the database.
- **Big rush**: a **virtual waiting room** lets in a controlled number of users. This protects the database better than adding servers.
- **Why not only a Redis lock?** It can expire or be lost on failover. Use it to reduce load if you like, but let the database be the final judge. The same danger exists in the database if its copy is asynchronous: after a failover the last bookings can be missing, and a seat can be sold again. Keep one synchronous copy.
- **Bots**: limits per account, verification, and a maximum number of tickets.
- **Search and browsing** can be eventually consistent. Only seats and payment need strong consistency. Saying this shows good judgement.

```real
Where: Tickets for a cricket final go on sale at 10:00. The page shows a queue number, then a seat map, then ten minutes to pay. All three exist because far more people come than there are seats.
Problem: At 10:03 the seat map shows green seats, but every click says "taken". The map is ten seconds old, and thousands of people try the same few good seats. Users think that the site is broken.
Fix: When a hold fails, answer with the current state of that block and offer the nearest free seats at once. Add "best available", where the server chooses. Let fewer people in from the waiting room when the failure rate rises.
Story: For Taylor Swift's Eras Tour in November 2022, about 1.5 million fans had codes, but bots and fans without codes came too. Ticketmaster counted 3.5 billion requests, four times its earlier peak, and slowed or moved some sales to stay stable. | https://business.ticketmaster.com/taylor-swift-the-eras-tour-onsale-explained/
```

@@lesson Parking lot (low-level design)
This is one of the most repeated low-level design questions. It tests classes and clear rules, not scale.

## Requirements to agree
- Spot sizes: bike, car, truck. A small vehicle may use a larger spot, but not the reverse.
- A ticket at entry, a fee at exit, charged per started hour.
- Say when the lot is full. Several gates may work at once.
- Out of scope: online booking, monthly passes.

**Estimate:** 1,000 spots, each used 5 times a day, gives 5,000 entries a day. At the busiest gate that is a few cars per minute. Speed is not the problem. Correctness is.

## Operations and data
```
enter(plate, type) -> ticket, or "full"
exit(ticketId)     -> fee

spots(id PK, size, plate NULL)
tickets(id PK, plate, spot_id, entered_at, exited_at, fee)   UNIQUE (plate) WHERE exited_at IS NULL
```

## Classes
| Class | One job |
|---|---|
| `Spot` | Knows its size and who is in it |
| `HourlyPricing` | Turns time into money |
| `ParkingLot` | Finds a spot, opens and closes tickets |

A ticket is only data here. Vehicles do not need a subclass each, because they differ only in size.

```graph
node Entry gate 0 0 user
node Exit gate 0 1 user
node ParkingLot 1 0.5
node Spot 2 0
node Ticket 2 1
node Pricing 1 1.5
node HourlyPricing 0 2.5
node WeekendPricing 2 2.5
Entry gate -> ParkingLot: enter()
Exit gate -> ParkingLot: exit()
ParkingLot -> Spot: has many
ParkingLot -> Ticket: opens, closes
ParkingLot -> Pricing: uses
HourlyPricing --> Pricing: is a
WeekendPricing --> Pricing: is a
```

`Pricing` is the interface: anything with a `fee(size, ms)` method. JavaScript needs no declaration for it. In Java you would write `interface Pricing`.

```js
const SIZE = { BIKE: 1, CAR: 2, TRUCK: 3 };

class Spot {
  constructor(id, size) { this.id = id; this.size = size; this.plate = null; }
  fits(size) { return this.plate === null && size <= this.size; }
}

class HourlyPricing {                            // strategy: replaceable
  constructor(rates) { this.rates = rates; }     // size -> paise per hour
  fee(size, ms) {
    return Math.max(1, Math.ceil(ms / 3600000)) * this.rates[size];
  }
}

class ParkingLot {
  constructor(spots, pricing, now = Date.now) {
    this.spots = [...spots].sort((a, b) => a.size - b.size);  // smallest first
    this.pricing = pricing;
    this.now = now;                      // passed in, so tests control time
    this.open = new Map();               // ticket id -> ticket
    this.nextId = 1;
  }
  enter(plate, type) {
    const size = SIZE[type];
    if (!size) throw new Error('unknown vehicle type');
    for (const t of this.open.values())
      if (t.plate === plate) throw new Error('already inside');
    const spot = this.spots.find(s => s.fits(size));
    if (!spot) return null;              // full for this size
    spot.plate = plate;
    const ticket = { id: this.nextId++, plate, size, spot, at: this.now() };
    this.open.set(ticket.id, ticket);
    return ticket;
  }
  exit(ticketId) {
    const t = this.open.get(ticketId);
    if (!t) throw new Error('unknown or used ticket');
    const fee = this.pricing.fee(t.size, this.now() - t.at);
    this.open.delete(ticketId);
    t.spot.plate = null;
    return fee;
  }
}
```

```python
import itertools, math, threading, time
from dataclasses import dataclass
from enum import IntEnum

class Size(IntEnum):
    BIKE = 1; CAR = 2; TRUCK = 3

@dataclass
class Spot:
    id: str
    size: Size
    plate: str | None = None

@dataclass(frozen=True)
class Ticket:
    id: int
    plate: str
    size: Size
    spot: Spot
    at: float

class HourlyPricing:                                   # strategy: replaceable
    def __init__(self, rates): self.rates = rates      # size -> paise per hour
    def fee(self, size, seconds):
        return max(1, math.ceil(seconds / 3600)) * self.rates[size]

class ParkingLot:
    def __init__(self, spots, pricing, clock=time.time):
        self._spots = sorted(spots, key=lambda s: s.size)      # smallest first
        self._pricing, self._clock = pricing, clock
        self._open, self._ids = {}, itertools.count(1)
        self._lock = threading.Lock()                  # find + assign is one step

    def enter(self, plate, size):
        with self._lock:
            if any(t.plate == plate for t in self._open.values()):
                raise ValueError("already inside")
            spot = next((s for s in self._spots if s.plate is None and size <= s.size), None)
            if spot is None:
                return None                            # full for this size
            spot.plate = plate
            ticket = Ticket(next(self._ids), plate, size, spot, self._clock())
            self._open[ticket.id] = ticket
            return ticket

    def exit(self, ticket_id):
        with self._lock:
            ticket = self._open.get(ticket_id)
            if ticket is None:
                raise KeyError("unknown or used ticket")
            fee = self._pricing.fee(ticket.size, self._clock() - ticket.at)   # may fail: before any change
            del self._open[ticket_id]
            ticket.spot.plate = None
            return fee
```

```java
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.LongSupplier;

enum Size { BIKE, CAR, TRUCK }                          // the order is the size

final class Spot {
    final String id; final Size size; String plate;     // plate == null: free
    Spot(String id, Size size) { this.id = id; this.size = size; }
    boolean fits(Size s) { return plate == null && s.compareTo(size) <= 0; }
}

record Ticket(long id, String plate, Size size, Spot spot, long at) {}

interface Pricing { long fee(Size size, long millis); }

record HourlyPricing(Map<Size, Long> rates) implements Pricing {        // paise per hour
    public long fee(Size size, long millis) {
        long hours = Math.max(1, Math.ceilDiv(millis, 3_600_000L));
        return hours * rates.get(size);
    }
}

final class ParkingLot {
    private final List<Spot> spots;
    private final Pricing pricing;
    private final LongSupplier clock;                   // passed in, so tests control time
    private final Map<Long, Ticket> open = new HashMap<>();
    private long nextId = 1;

    ParkingLot(List<Spot> spots, Pricing pricing, LongSupplier clock) {
        this.spots = spots.stream().sorted(Comparator.comparing((Spot s) -> s.size)).toList();
        this.pricing = pricing;
        this.clock = clock;
    }

    synchronized Optional<Ticket> enter(String plate, Size size) {      // find + assign is one step
        if (open.values().stream().anyMatch(t -> t.plate().equals(plate)))
            throw new IllegalStateException("already inside");
        for (Spot s : spots) {
            if (!s.fits(size)) continue;
            s.plate = plate;
            Ticket t = new Ticket(nextId++, plate, size, s, clock.getAsLong());
            open.put(t.id(), t);
            return Optional.of(t);
        }
        return Optional.empty();                        // full for this size
    }

    synchronized long exit(long ticketId) {
        Ticket t = open.get(ticketId);
        if (t == null) throw new IllegalArgumentException("unknown or used ticket");
        long fee = pricing.fee(t.size(), clock.getAsLong() - t.at());       // may fail: before any change
        open.remove(ticketId);
        t.spot().plate = null;
        return fee;
    }
}
```

The Python and Java versions already hold a lock in `enter` and `exit`, because there several gates can be several threads. JavaScript runs one call to the end before the next starts, so it needs none here. No lock helps when each gate has its own computer. That case is below.

## Try it
```js
let time = 0;
const lot = new ParkingLot(
  [new Spot('T1', 3), new Spot('C1', 2), new Spot('B1', 1)],
  new HourlyPricing({ 1: 1000, 2: 4000, 3: 9000 }), () => time);

const a = lot.enter('CAR-1', 'CAR');   // C1, the smallest that fits
const b = lot.enter('CAR-2', 'CAR');   // T1, a truck spot
lot.enter('CAR-3', 'CAR');             // null: B1 is too small
time = 61 * 60000;                     // 61 minutes later
lot.exit(a.id);                        // 8000 paise, two started hours
lot.exit(a.id);                        // Error: unknown or used ticket
```

```python
now = [0]
lot = ParkingLot([Spot("T1", Size.TRUCK), Spot("C1", Size.CAR), Spot("B1", Size.BIKE)],
                 HourlyPricing({Size.BIKE: 1000, Size.CAR: 4000, Size.TRUCK: 9000}), lambda: now[0])

a = lot.enter("CAR-1", Size.CAR)       # C1, the smallest that fits
b = lot.enter("CAR-2", Size.CAR)       # T1, a truck spot
c = lot.enter("CAR-3", Size.CAR)       # None: B1 is too small
print(a.spot.id, b.spot.id, c)         # C1 T1 None
now[0] = 61 * 60                       # 61 minutes later
print(lot.exit(a.id))                  # 8000 paise, two started hours
# lot.exit(a.id) now raises KeyError: unknown or used ticket
```

```java
public class ParkDemo {
    public static void main(String[] args) {
        long[] now = {0};
        var lot = new ParkingLot(
            List.of(new Spot("T1", Size.TRUCK), new Spot("C1", Size.CAR), new Spot("B1", Size.BIKE)),
            new HourlyPricing(Map.of(Size.BIKE, 1000L, Size.CAR, 4000L, Size.TRUCK, 9000L)), () -> now[0]);

        Ticket a = lot.enter("CAR-1", Size.CAR).orElseThrow();   // C1, the smallest that fits
        Ticket b = lot.enter("CAR-2", Size.CAR).orElseThrow();   // T1, a truck spot
        var c = lot.enter("CAR-3", Size.CAR);                    // empty: B1 is too small
        System.out.println(a.spot().id + " " + b.spot().id + " " + c);   // C1 T1 Optional.empty
        now[0] = 61 * 60_000;                                    // 61 minutes later
        System.out.println(lot.exit(a.id()));                    // 8000 paise, two started hours
        // lot.exit(a.id()) now throws: unknown or used ticket
    }
}
```

The spots after each step:

```cells
Start: B1 free, C1 free, T1 free
CAR-1 enters: B1 free, *C1 CAR-1, T1 free
CAR-2 enters: B1 free, C1 CAR-1, *T1 CAR-2
CAR-3 enters: B1 free, C1 CAR-1, T1 CAR-2, *no spot fits
CAR-1 leaves: B1 free, *C1 free, T1 CAR-2
```

## Deep dive: two gates, one last spot
```timeline
unit ms
Gate 1: 0-2 C1 is free; 2-4 write CAR-8
Gate 2: 1-3! C1 is free; 3-5! write CAR-9
```

Both gates read "free" before either one wrote. The second write wins, and two cars drive to one spot.

The search and the update must be one step. In one process with several threads, put a lock around `enter`. With several gate computers, let the database decide:

```sql
UPDATE spots SET plate = 'CAR-9'
WHERE id = 'C1' AND plate IS NULL;   -- 0 rows: taken, try the next spot
```

Insert the ticket in the same transaction, or a crash in between leaves a spot that is taken for ever. The unique rule on open tickets stops two gates from letting in the same plate twice.

## Failure cases
- **Lost ticket**: search by plate and apply a fixed rule.
- **Payment fails**: the ticket stays open. Close it only after payment, so split `exit` into `quote` and `close`.
- **The gate computer restarts**: open tickets must be in the database, not only in memory.

## Likely follow-ups
- **Find a spot faster**: keep a list of free spots per size, or a min-heap by distance from the gate, which gives O(log n).
- **Weekend prices or a free first 15 minutes**: a new pricing class. `ParkingLot` does not change.
- **Trucks find no space because cars took it**: make the spot choice a strategy too, or reserve some truck spots.
- **Electric charging**: add a feature list to the spot, instead of a new subclass for every combination.

> A common mistake is making `ParkingLot` a Singleton without a reason. A company may own two lots. Create one object and pass it in.

```real
Where: The parking garage of a shopping centre. A camera reads the plate at the gate, a sign shows "Level 2: 14 free", and a machine near the lift takes the money before the driver walks to the car.
Problem: The sign says 14 free, but the level is full. A sensor missed some cars, and the counter has been wrong since Monday. Each missed car makes the difference bigger, because the counter only adds and subtracts.
Fix: Treat the counter as an estimate. Calculate it again every night from the open tickets, compare it with the sensors, and let staff correct it. A hard rule at the gate uses the tickets, not the sign.
Problem: A driver pays at the machine, meets a friend, and reaches the exit gate an hour later. The gate opens without a further payment, because the ticket only says paid.
Fix: Store `paid_until`, for example 15 minutes after payment. The exit gate opens before that time, and otherwise asks for the difference. The rule needs one more column and no new class.
```

@@lesson LRU cache (low-level design)
Build a cache with a fixed capacity. When it is full, remove the item that was used **least recently**. Both `get` and `put` must take O(1) time on average.

## Requirements to agree
- `get(key)` returns the value, or -1 if missing. It counts as a use.
- `put(key, value)` adds or updates. It also counts as a use.
- What does a capacity of 0 mean? Here nothing is stored.
- Is it used by one thread or many? Does it need expiry?

**Estimate:** 1 million entries of 1 KB is 1 GB of values. Add the overhead for keys, two pointers per entry and the map.

## Choosing the structure
| Structure | Find by key | Know the oldest | Move to newest |
|---|---|---|---|
| Array | O(n) | O(1) | O(n) |
| Hash map alone | O(1) | O(n) | Needs timestamps |
| Linked list alone | O(n) | O(1) | O(1) once found |
| **Map + doubly linked list** | O(1) | O(1) | O(1) |

The map finds the node. The list keeps the order: newest at the front, oldest at the back.

```graph
node Map 1 0 store
node head 0 1
node c 1 1
node a 2 1
node tail 3 1
Map --> c: key c
Map --> a: key a
head -> c: next
c -> head: prev
c -> a: next
a -> c: prev
a -> tail: next
tail -> a: prev
```

`head` and `tail` are dummies. `c` is the newest and `a` is the oldest, so `a` is removed next.

The list is **double** because removing a node needs its previous node. The two dummy ends remove every special case for an empty list.

```js
class LRUCache {
  constructor(capacity) {
    this.capacity = capacity;
    this.map = new Map();                       // key -> node
    this.head = {}; this.tail = {};             // dummy ends
    this.head.next = this.tail; this.tail.prev = this.head;
  }
  unlink(n) { n.prev.next = n.next; n.next.prev = n.prev; }
  addFront(n) {
    n.next = this.head.next; n.prev = this.head;
    this.head.next.prev = n; this.head.next = n;
  }
  get(key) {
    const n = this.map.get(key);
    if (!n) return -1;
    this.unlink(n); this.addFront(n);           // now the most recent
    return n.value;
  }
  put(key, value) {
    if (this.capacity <= 0) return;
    let n = this.map.get(key);
    if (n) { n.value = value; this.unlink(n); this.addFront(n); return; }
    if (this.map.size === this.capacity) {
      const old = this.tail.prev;               // least recent
      this.unlink(old); this.map.delete(old.key);
    }
    n = { key, value };
    this.map.set(key, n); this.addFront(n);
  }
}
```

```python
class Node:
    __slots__ = ("key", "value", "prev", "next")       # no dict per node: less memory
    def __init__(self, key=None, value=None):
        self.key, self.value, self.prev, self.next = key, value, None, None

class LRUCache:
    def __init__(self, capacity):
        self.capacity, self.map = capacity, {}         # key -> node
        self.head, self.tail = Node(), Node()          # dummy ends
        self.head.next, self.tail.prev = self.tail, self.head

    def _unlink(self, n): n.prev.next, n.next.prev = n.next, n.prev

    def _add_front(self, n):
        n.prev, n.next = self.head, self.head.next
        self.head.next.prev = n
        self.head.next = n

    def get(self, key):
        n = self.map.get(key)
        if n is None: return -1
        self._unlink(n); self._add_front(n)            # now the most recent
        return n.value

    def put(self, key, value):
        if self.capacity <= 0: return
        n = self.map.get(key)
        if n is not None:
            n.value = value
            self._unlink(n)
        else:
            if len(self.map) == self.capacity:
                old = self.tail.prev                   # least recent
                self._unlink(old); del self.map[old.key]
            n = self.map[key] = Node(key, value)
        self._add_front(n)
```

```java
import java.util.HashMap;
import java.util.Map;

public class LRUCache {
    private static final class Node { int key, value; Node prev, next; }

    private final int capacity;
    private final Map<Integer, Node> map = new HashMap<>();
    private final Node head = new Node(), tail = new Node();       // dummy ends

    public LRUCache(int capacity) {
        this.capacity = capacity;
        head.next = tail; tail.prev = head;
    }
    private void unlink(Node n) { n.prev.next = n.next; n.next.prev = n.prev; }
    private void addFront(Node n) {
        n.next = head.next; n.prev = head;
        head.next.prev = n; head.next = n;
    }
    public int get(int key) {
        Node n = map.get(key);
        if (n == null) return -1;
        unlink(n); addFront(n);                                    // now the most recent
        return n.value;
    }
    public void put(int key, int value) {
        if (capacity <= 0) return;
        Node n = map.get(key);
        if (n != null) { n.value = value; unlink(n); addFront(n); return; }
        if (map.size() == capacity) {
            Node old = tail.prev;                                  // least recent
            unlink(old); map.remove(old.key);
        }
        n = new Node(); n.key = key; n.value = value;
        map.put(key, n); addFront(n);
    }
}
```

```cpp
#include <list>
#include <unordered_map>
#include <utility>

class LRUCache {
    std::size_t capacity;
    std::list<std::pair<int, int>> order;                          // key, value; newest in front
    std::unordered_map<int, std::list<std::pair<int, int>>::iterator> map;
public:
    explicit LRUCache(int c) : capacity(c > 0 ? c : 0) {}
    LRUCache(const LRUCache&) = delete;                            // a copy would point into the old list
    LRUCache& operator=(const LRUCache&) = delete;

    int get(int key) {
        auto it = map.find(key);
        if (it == map.end()) return -1;
        order.splice(order.begin(), order, it->second);            // moves the node, no copy, O(1)
        return it->second->second;
    }
    void put(int key, int value) {
        if (capacity == 0) return;
        auto it = map.find(key);
        if (it != map.end()) {
            it->second->second = value;
            order.splice(order.begin(), order, it->second);
            return;
        }
        if (map.size() == capacity) {                              // least recent is at the back
            map.erase(order.back().first);
            order.pop_back();
        }
        order.emplace_front(key, value);
        map[key] = order.begin();                                  // list iterators stay valid
    }
};
```

In C++ the standard `std::list` is already doubly linked, and `splice` moves a node to the front without copying it. In Python and Java you link the nodes yourself. In an interview, say why the key is in the node before you are asked.

## Trace with capacity 2
| Call | Returns | List, newest first |
|---|---|---|
| `put(a, 1)` | | a |
| `put(b, 2)` | | b, a |
| `get(a)` | 1 | a, b |
| `put(c, 3)` | | c, a (b removed) |
| `get(b)` | -1 | c, a |
| `put(a, 9)` | | a, c |

The important moment is `get(a)` followed by `put(c, 3)`. The marked cell is the next one to be removed:

```cells
After put(b): b, *a
After get(a): a, *b
After put(c): c, *a
```

The node stores its **key** as well as its value. Without it, you could not delete the map entry when you remove the oldest node.

```viz lru
```


## Shorter versions
Java has `LinkedHashMap` with access order and `removeEldestEntry`. Python has `OrderedDict` and `functools.lru_cache`. A JavaScript `Map` keeps insertion order, so delete and set again moves a key to the end. Mention these, then offer to build it by hand, because that is usually the point of the question.

## Deep dive: many threads
`get` changes the list, so it is a **write**. A read lock that lets many readers in is therefore wrong here. Options:

1. One mutex around both methods. Correct and simple.
2. Split the cache into 16 parts by key hash, each with its own lock. There is less waiting, but the order is only correct inside each part.
3. Record reads in a buffer and update the order in batches. Some libraries do this.

A version for many threads in three languages is in "Classic problems 2: print in order, rate limiter, LRU cache, once-only" in the topic Concurrency, and other rules than LRU are compared in "Eviction policies: what to throw away" in Caching in Systems.

## Failure cases
- **Many threads miss the same key**: let one load it and the others wait for the result.
- **A large scan** of rarely used keys pushes out the useful ones. LFU or a two-part LRU resists this better.
- **A restart** empties the cache, so the source must survive the first minutes.

## Likely follow-ups
- **Expiry**: store `expiresAt` in the node and check it in `get`. A small background job clears the rest.
- **Limit by memory, not count**: keep a total size and remove from the back until the new item fits. This may remove several items.
- **LFU**: a map from use count to a list of keys, plus the smallest count.
- **Shared by many servers**: use Redis. It uses an **approximate** LRU that samples keys, because a full list costs memory.

```real
Where: A phone's photo gallery keeps the last few hundred thumbnails in memory. Scrolling back is instant, and very old thumbnails are dropped and loaded again from the disk when needed.
Problem: Every night a report job reads all 2 million products once. In the morning the shop is slow, because the job has pushed the popular products out of the cache and filled it with things nobody will ask for again.
Fix: Let the job read past the cache, or give it its own small one. Another way is to admit an item to the main cache only after the second request, so a single pass cannot remove the popular entries.
Story: Cloudflare found that many files in its cache were "one-hit wonders", stored but never read again. When it saved a file only on the second request, disk writes fell by about half. It later kept new files in memory first and moved the popular ones to disk. | https://blog.cloudflare.com/why-we-started-putting-unpopular-assets-in-memory/
```

@@lesson File storage and sync (Dropbox)
## Requirements
Upload, download, sync between a user's devices, share with others, keep old versions. Files up to 10 GB. **Never lose a file.** A sync delay of a few seconds is fine.

## Estimate
Assume 10 million daily users, each changing 2 files a day, with 1 MB uploaded per change.

```
Changes:  20M / 100,000 s = 200 per second (peak about 1,000)
Data:     20M x 1 MB      = 20 TB per day, about 7 PB per year
```

Requests are easy. Bytes are the hard part, so they must not pass through the app servers.

## API
```
POST /files/{id}/versions {"base": 7, "chunks": ["h1", "h2"]}
   -> 200 {"missing": [{"hash": "h2", "upload_url": "..."}]}
PUT  <upload_url>                     (directly to object storage)
POST /files/{id}/versions/commit {"upload_id": "u5"} -> 201 {"version": 8}, or 409
GET  /changes?cursor=5512             -> what changed since then
```

## Data model
```
files(id PK, owner_id, parent_id, name, latest_version, deleted_at)
versions(file_id, version, upload_id, size, created_by, created_at)  PK (file_id, version), UNIQUE (file_id, upload_id)
version_chunks(file_id, version, position, chunk_hash)
chunks(hash PK, size, storage_key, ref_count)
changes(user_id, seq, file_id, version)                   PK (user_id, seq)
```

Metadata needs transactions, so SQL fits. Shard it by owner. The bytes go to object storage.

How the tables connect. Two versions can point to the same chunk, so an unchanged chunk is stored once:

```graph
node File 0 0.5
node Version 7 1 0
node Version 8 1 1
node Chunk h1 2 0 store
node Chunk h2 2 1 store
node Chunk h3 2 2 store
File -> Version 7
File -> Version 8: latest
Version 7 -> Chunk h1
Version 7 -> Chunk h2
Version 8 -> Chunk h1
Version 8 -> Chunk h3
```

## Design
```graph
node Laptop 0 1 user
node Metadata API 1 1
node Object storage 1 0 store
node SQL database 2 1 store
node Change queue 2 2 queue
node Notify service 1 2
node Phone 0 2 user
Laptop -> Object storage: chunks
Laptop -> Metadata API: file info
Metadata API -> SQL database: commit
SQL database --> Change queue: outbox
Change queue --> Notify service
Notify service --> Phone: look now
```

The large bytes and the small facts about them take different ways. The upload in order:

```seq
Laptop -> API: new version, chunk hashes
API --> Laptop: chunk h2 is missing, URL
Laptop -> Storage: PUT h2
Laptop -> API: commit
API --> Laptop: version 8
API -> Phone: something changed
Phone -> API: changes since cursor 5512
```

## Deep dive: chunks
Split a file into 4 MB chunks and name each by its SHA-256 hash.

- A 1 GB file has 256 chunks. Change a few bytes in place, and only one 4 MB chunk is sent.
- A broken upload continues from the last finished chunk.
- The receiver checks the hash, so damaged data is noticed.
- The same chunk is stored once. This is **deduplication**.

**The trap:** insert one byte at the start of the file, and every fixed chunk shifts, so every hash changes. **Content-defined chunking** cuts where the data itself matches a pattern, so the cuts move with the content.

A small example. The text gets an `X` in front. Fixed chunks have 4 letters. The other method cuts after each `e`:

```cells
Fixed, before: weli, kedo, gsan, dcat
Fixed, after: *Xwel, *iked, *ogsa, *ndca, *t
By content, before: we, like, dogsandcat
By content, after: *Xwe, like, dogsandcat
```

In a test on 4 MB of random data with chunks of about 4 KB, one byte was added at the start:

| Method | Chunks | New chunks after the edit |
|---|---|---|
| Fixed size | 1,025 | 1,025 |
| Content-defined | 942 | 1 |

The price is more CPU and more complex code.

## Conflicts
Two devices edit version 7 while offline. The first commit makes version 8. The second still says `base: 7`, so the server answers `409`. The app then saves the second file as "report (conflicted copy)". Never overwrite silently. One 409 is false: if the answer `201` was lost, the app sends the same commit again. Send an upload ID with it, and answer a repeat with the saved result, or the user gets a "conflicted copy" of their own edit. Automatic merging is only safe for formats you understand.

```seq
Laptop -> Server: commit, base 7
Server --> Laptop: 201, version 8
Tablet -> Server: commit, base 7
Server --> Tablet: 409, latest is 8
note: Tablet downloads 8 and keeps its own copy too
Tablet -> Server: new file: report (conflicted copy)
```

## Failure cases
- **The client stops between upload and commit**: the chunks exist but no version uses them. A clean-up job deletes unused chunks after, for example, a day. It must not delete one that a new upload has just started to use, so the commit raises `ref_count` of each chunk in its own transaction. If a row is missing, the client sends that chunk again. The job removes a row only `WHERE ref_count = 0`, and deletes the bytes after that. A new upload gets a new `storage_key`, so the job cannot delete its bytes.
- **Two commits for one user at the same moment**: number 5513 may be saved before 5512, and a device that has read 5513 never sees 5512. Take `seq` from a counter row of the user in the same transaction, so that the second commit waits.
- **A push notification is lost**: harmless. It only says "look now". The device also polls with its cursor.
- **Deleted by mistake**: `deleted_at` gives a recycle bin. Delete the bytes later.
- **A region is lost**: object storage copies data over zones. Copy to a second region if required.

## Likely follow-ups
- **Why not store files in the database?** Backups become huge, and database storage costs more than object storage.
- **Is sharing one chunk between users safe?** It can reveal that someone else already has a file, or even hand the file to a person who only knows its hashes. Safer: share chunks only within one account, or require the full upload.
- **How do permissions work?** Store shares per folder and check the parents. Give out short-lived download links only after the check.

```real
Where: An architect saves a 300 MB drawing on the office computer. At home the laptop already has the new version, and only a few megabytes travelled over the network, because most chunks did not change.
Problem: The user renames a folder with 40,000 files. A simple client sees 40,000 deleted files and 40,000 new ones. It uses the CPU for an hour, and a second device may show files missing in the middle of it.
Fix: Give each file and folder a permanent ID and store the parent as a reference. A rename or move is then one change of one row. The client looks for the same ID, or the same content, before it calls something new.
Story: Dropbox's first sync engine gave files no stable identifier that survived a move, among other limits. In 2020 the company described why it rewrote this engine, and why it does not recommend rewrites lightly. | https://dropbox.tech/infrastructure/rewriting-the-heart-of-our-sync-engine
```

@@lesson Video streaming
## Requirements
Creators upload videos. Viewers watch on any device, and the video starts quickly and does not stop on a weak network. Out of scope: live video and recommendations.

## Estimate
Assume 5 million daily viewers, 30 minutes each, at an average of 3 Mbit/s. There are 50,000 uploads a day, each 10 minutes and 500 MB.

```
Watching at once: 5M x 30 / 1,440 minutes = about 104,000
Traffic out:      104,000 x 3 Mbit/s      = about 312 Gbit/s on average
Uploads:          50,000 x 500 MB         = 25 TB per day
```

**Conclusion:** 312 Gbit/s cannot come from a few app servers. The CDN is the centre of this design.

This is a daily average. In the evening it can be two or three times higher, so plan for about 1 Tbit/s.

## API and data
```
POST /videos {"title": "..."}  -> 201 {"id": 91, "upload_url": "..."}
GET  /videos/91                -> title, status, manifest URL
POST /videos/91/progress {"second": 340}

videos(id PK, owner_id, title, status, duration, created_at)
renditions(video_id, height, codec, playlist_key)
   status: UPLOADING -> PROCESSING -> READY or FAILED
```

## Design
```graph
node Creator 0 0 user
node Raw storage 1 0 store
node Queue 2 0 queue
node Transcoders 3 0
node Segments 3 1 store
node CDN 2 1
node Viewer 0 1.5 user
node Video API 1 2
node Metadata DB 2 2 store
Creator -> Raw storage: upload
Raw storage --> Queue: event
Queue --> Transcoders
Transcoders -> Segments: write
CDN -> Segments: on a miss
Viewer -> CDN: playlist, segments
Viewer -> Video API: details
Video API -> Metadata DB
```

Upload and watching are two separate systems that share storage. Say this early.

## Deep dive 1: processing
1. The file arrives in object storage, and an event goes on the queue.
2. The file is split into pieces of a few seconds.
3. Workers convert the pieces **in parallel** to several sizes, such as 360p, 720p and 1080p.
4. Each size is cut into short **segments**, often 2 to 10 seconds.
5. A playlist, also called a manifest, lists them. The status becomes READY.

```tree
upload.mp4 | 10 minutes, split into pieces
  Piece 1
    360p | worker A
    720p | worker B
    1080p | worker C
  Piece 2
    360p | worker D
    720p | worker E
    1080p | worker F
  More pieces | all at the same time
```

A numbers check: if one worker needs 10 minutes to convert the whole file to one size, three sizes take 30 minutes one after another. With 60 pieces of 10 seconds there are 180 small jobs of about 10 seconds. With 60 workers that is about 30 seconds, plus some time to join the results.

A piece may be processed twice after a crash. So the output name is fixed by video, size and piece number, and the second run writes the same file again.

## Deep dive 2: adaptive playback
With HLS, the player first loads a master playlist:

```
#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360
360p/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1280x720
720p/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080
1080p/index.m3u8
```

The **player** measures its download speed and picks the size for each next segment. When the train enters a tunnel, it moves to 360p instead of stopping. This is **adaptive bitrate streaming**. The server needs no open connection: these are normal HTTP files, so any CDN can cache them.

```seq
Player -> API: GET /videos/91
API --> Player: title, manifest URL
Player -> CDN: master playlist
Player -> CDN: 720p playlist
Player -> CDN: 720p segment 1
note: The network becomes slow
Player -> CDN: 360p playlist, then segment 2
```

What the viewer sees over 30 seconds. The picture gets less sharp, but it does not stop:

```timeline
unit s
Network: 0-12 good; 12-22! tunnel; 22-30 good
Segments: 0-6 720p; 6-12 720p; 12-18 360p; 18-24 360p; 24-30 720p
```

The player also keeps a **buffer** of some seconds, already downloaded. That is why it can react before the video stops.

## Decisions to discuss
| Topic | Approach |
|---|---|
| Popular and rare videos | CDN for popular ones. Rare ones may come from storage, with fewer sizes kept |
| Quick start | Small first segments, begin at a low size, load the start early |
| View count | Send events to a queue and add them up in batches. A short delay is fine |
| Private videos | Signed URLs or cookies with a short life |
| Cost | Traffic out is usually the largest bill, so better compression pays back on popular videos |

## Failure cases
- **Upload stops at 90%**: use multipart upload, and send only the missing parts.
- **A damaged file breaks a worker**: retry a few times, then mark it FAILED, tell the creator, and keep the message in a dead letter queue, a separate queue for messages that failed too often.
- **A CDN fails**: the player tries a second CDN from the manifest or API.
- **A viral video**: a CDN with a middle cache layer combines many misses into one request to storage.

## Likely follow-ups
- **Resume on another device**: save the position every 10 to 30 seconds. Losing one save does not matter.
- **Copyright check**: one more step before READY, which compares fingerprints with known works.
- **Live streaming**: the same segments, made while recording. Shorter segments lower the delay but raise the number of requests.

```real
Where: A family watches a cartoon on the train with a phone. The picture gets softer in the tunnel, but the film does not stop. The player has some seconds in its buffer and asks for smaller segments.
Problem: A new series starts at 8 pm everywhere. The segments are not yet in the CDN caches, so thousands of edge servers ask the central storage for the same files at once. Viewers see the loading circle.
Fix: Copy popular videos to the edge **before** the start, in the quiet hours. Add a middle cache layer that merges equal requests. For a big premiere, start the pages at slightly different times and test the load first.
Story: Netflix places its own servers inside or near internet providers, in close to 1,000 locations by 2016. It uses popularity models to choose what to copy there. Close to 90% of its traffic reached the providers over direct connections. | https://about.netflix.com/en/news/how-netflix-works-with-isps-around-the-globe-to-deliver-a-great-viewing-experience
```

@@lesson Ride hailing (Uber-style)
## Requirements
A rider asks for a trip, nearby drivers get offers, one accepts, and both see the live position until the trip ends. **A driver must never have two trips, and a trip never two drivers.** Out of scope: pooling, tips.

## Estimate
Assume 300,000 drivers online, each sending a position every 4 seconds, and 1 million trips a day.

```
Positions: 300,000 / 4       = 75,000 writes per second
Data:      75,000 x 100 bytes = 7.5 MB per second
Trips:     1M / 100,000 s    = 10 per second (peak perhaps 100)
```

These two loads are very different. Positions are huge in number and quickly worthless. Trips are few and must be exact. **Store them separately.**

## API and data
```
POST /trips {"pickup": {...}, "drop": {...}}, Idempotency-Key  -> 201
POST /trips/{id}/accept                                        -> 200 or 409
Drivers send positions over a WebSocket.

trips(id PK, rider_id, driver_id, offered_to, offer_until, status, pickup, drop, fare, idem_key)   UNIQUE (rider_id, idem_key)
```

## Design
```graph
node Driver app 0 0 user
node Connections 1 0
node Location 2 0
node Geo index 3 0 store
node Matching 3 1
node Trip service 2 1
node Rider app 0 1 user
node Trips DB 2 2 store
node Events 3 2 queue
node Payment 3 3
Driver app -> Connections: GPS
Connections -> Location
Location -> Geo index: latest
Matching -> Geo index: who is near?
Trip service -> Matching: match
Rider app -> Trip service: ask for a trip
Trip service -> Trips DB: exact
Trips DB --> Events: outbox
Events --> Payment
```

The top row carries many small writes and may lose some. The rows below carry few writes and may lose none.

## Deep dive 1: who is near?
Checking the distance to 300,000 drivers for each request is wasteful. So divide the map into cells and look only at close ones.

**Geohash** turns a position into a short text. Points in the same cell share the beginning of the text. A 6 character cell is about 1.2 km by 0.6 km at the equator. Two points on either side of a border can be close but have different texts, so always search the **8 neighbouring cells** too.

```cells
Row 1: cell, cell, cell
Row 2: cell, *rider, driver 30 m away
Row 3: cell, cell, cell
```

**Choose the cell size to fit the radius.** The cell and its neighbours must cover the whole circle. For 3 km, 6 character cells are too small: the neighbours reach only about 0.6 km north and south. Use 5 characters, about 4.9 km by 4.9 km. Then remove drivers outside the circle by real distance.

Redis has this built in:

```
GEOADD drivers:pune 73.8567 18.5204 driver:31
GEOSEARCH drivers:pune FROMLONLAT 73.8570 18.5210 BYRADIUS 3 km ASC COUNT 10
```

Note the order: longitude first. `GEOSEARCH` needs Redis 6.2 or later.

**A trap:** members of a geo set have no expiry of their own. A driver whose phone died stays on the map. Keep a second sorted set with the last update time, and remove drivers who have been silent for, say, 30 seconds.

Use one key per city. This splits the load over servers, and a search rarely needs another city.

## Deep dive 2: matching
1. Take about 10 near and free drivers.
2. Rank them by **travel time**, not straight distance. A driver across a river is not near.
3. Offer to the best one with a 10 second limit. On no answer, go to the next.

```timeline
unit s
Matching: 1-11! driver 31, no answer; 11-15 driver 18
Trip status: 1-11 OFFERED to 31; 11-15 OFFERED to 18; 15-22 ACCEPTED
```

One silent driver costs the rider 10 seconds. An alternative is to offer the trip to three drivers at once and take the first answer. That is faster, but two drivers will often hear "too late".

The accept is one conditional update:

```sql
UPDATE trips SET status = 'ACCEPTED', driver_id = 31
WHERE id = 7 AND status = 'OFFERED' AND offered_to = 31;

CREATE UNIQUE INDEX one_active ON trips(driver_id)
WHERE status IN ('ACCEPTED', 'STARTED');
```

If 0 rows change, read the trip: if it is `ACCEPTED` by this driver, the first answer was lost, so say "yes" again. Otherwise the offer has ended. If the update fails with a unique error, this driver already has a trip. The partial index (PostgreSQL and SQLite have them) stops a driver from holding two active trips, even if the code has a bug.

## Trip states
```graph
node REQUESTED 0 0
node OFFERED 1 0
node ACCEPTED 2 0
node STARTED 3 0
node COMPLETED 3 1
node PAID 3 2
node CANCELLED 1 1 bad
REQUESTED -> OFFERED: driver found
OFFERED -> REQUESTED: no answer
OFFERED -> ACCEPTED: accept
ACCEPTED -> STARTED: pickup
STARTED -> COMPLETED: arrived
COMPLETED -> PAID
REQUESTED -> CANCELLED
OFFERED -> CANCELLED
ACCEPTED -> CANCELLED
```

CANCELLED is possible only before STARTED. One change is not drawn: a driver who cancels after accepting puts the trip from `ACCEPTED` back to `REQUESTED` (`WHERE id = 7 AND driver_id = 31 AND status = 'ACCEPTED'`). `driver_id` becomes empty, and matching looks for another driver and leaves this one out. Reject every other change on the server.

## Failure cases
- **The driver's app loses signal in a trip**: the trip continues. The phone stores positions and sends them later, so the fare is still right.
- **Redis is lost**: start empty. Drivers send again within 4 seconds, so the map refills. No backup is needed, which is a good reason to keep positions out of SQL.
- **The rider taps twice**: the idempotency key returns the same trip.
- **The matching server dies during an offer**: the trip would stay `OFFERED` for ever. A job takes trips whose `offer_until` has passed back to `REQUESTED`, and starts matching again for trips that wait there too long.
- **No driver accepts**: widen the radius, then tell the rider clearly.

## Likely follow-ups
- **How does the rider see the car move?** The location service publishes positions of drivers in active trips, and the rider's connection server passes them on. The app draws a smooth line between points.
- **Higher prices at busy times?** Count requests and free drivers per cell every minute, and set a limited multiplier. Show the price before booking and store it with the trip.
- **Position history?** Write to a log and then cheap storage, not to the trips table.

```real
Where: It is raining, and a concert ends. In one small area 900 people open the taxi app, while the free cars are three kilometres away. The app must find cars, show a fair waiting time and adjust the price for that area.
Problem: The map shows a car 200 metres away, but the driver needs 12 minutes. He is on the other side of a river, or his last position is a minute old and he is already far away.
Fix: Use the grid only to choose candidates. Rank them by driving time from a routing service, and ignore positions older than some seconds. Measure the promised time against the real one and correct the model.
Story: Uber built the open source grid **H3**, which divides the world into hexagons, and measures supply and demand per hexagon for its prices. All neighbours of a hexagon have the same distance to its centre. With squares, corner neighbours are further away. | https://www.uber.com/blog/h3/
```

@@lesson E-commerce checkout
## Requirements
Browse, add to a cart, place an order, pay. **Do not sell more than the stock, and do not charge twice.** Survive a sale with many times the normal load. Out of scope: search, returns.

## Estimate
Assume 1 million orders a day, and 100 product views per order.

```
Orders: 1M / 100,000 s   = 10 per second (sale peak x 50 = 500)
Views:  10 x 100         = 1,000 per second (sale peak 50,000)
```

Views need a cache and a CDN. Orders need correctness.

## API and data
```
PUT  /cart/items/{sku} {"qty": 2}
POST /orders {"cart_id": 5}, Idempotency-Key: k1  -> 201 {"id": 881, "status": "PENDING"}
POST /payments/webhook                             (from the provider)

stock(sku PK, available, reserved)
orders(id PK, user_id, status, total, idempotency_key, created_at)   UNIQUE (user_id, idempotency_key)
order_items(order_id, sku, qty, unit_price)
payments(id PK, order_id, provider_ref UNIQUE, status, amount)
```

`unit_price` is **copied** into the order. If the shop changes the price tomorrow, old orders must not change. Never trust a price sent by the browser. The idempotency key is unique **per user**. The client chooses the key, so with one rule for all users, somebody who sends your key could get your order as the "saved answer". A guest has no user ID, and a unique rule does not compare `NULL` values, so use the ID of the session there.

## Design
```graph
node User 0 1 user
node CDN 0 0
node Shop API 1 1
node Cache 1 0 store
node Orders DB 2 1 store
node Provider 0 2
node Outbox relay 2 2
node Queue 3 2 queue
node Mail 3 3
User -> CDN: pages
User -> Shop API: order
User -> Provider: pay
Provider --> Shop API: webhook
Shop API -> Cache: views
Shop API -> Orders DB: reserve
Outbox relay -> Orders DB: read
Outbox relay --> Queue
Queue --> Mail
```

One database holds the stock, orders and outbox, so one transaction covers all three. The warehouse and other systems read from the same queue as the mail service.

## Flow
```seq
User -> Order: place order, key k1
note: One transaction: reserve stock, save order
Order --> User: order 881, payment link
User -> Payment: pays on the provider page
Payment -> Order: webhook: paid, order 881
Order --> User: confirmed
```

Notice that the call to the payment provider is **outside** the database transaction. A slow provider would otherwise hold row locks for seconds.

## Deep dive 1: stock
```sql
UPDATE stock
SET available = available - 2, reserved = reserved + 2
WHERE sku = 'P1' AND available >= 2;
```

With 3 in stock, two orders of 2 items gave this in a test:

| Order | Rows changed | available, reserved |
|---|---|---|
| First, 2 items | 1 | 1, 2 |
| Second, 2 items | **0**, so reject | 1, 2 |

Where the 3 items are at each moment. `A` is available, `R` is reserved:

```cells
Start: A, A, A
Order placed: A, *R, *R
Paid: A, *left the shop, *left the shop
Or expired: A, A, A
```

When the payment arrives: `reserved = reserved - 2`. When the order expires: `reserved = reserved - 2, available = available + 2`. Do each in the same transaction as the order status, or the numbers will slowly become wrong.

For a cart with several products, update them in order of `sku`. Otherwise two carts with the same products can deadlock.

**When to reserve?** At "add to cart", people hold stock and never buy. After payment, you may have to refund. Reserving when the order is placed, for about 15 minutes, is a good middle.

## Deep dive 2: order states
```graph
node PENDING 0 0
node PAID 1 0
node PACKED 2 0
node SHIPPED 3 0
node DELIVERED 3 1
node EXPIRED 0 1 bad
node REFUNDED 1 1 bad
PENDING -> PAID: webhook
PAID -> PACKED
PACKED -> SHIPPED
SHIPPED -> DELIVERED
PENDING -> EXPIRED: 15 minutes
PAID -> REFUNDED: cancelled
```

Each change is conditional: `UPDATE orders SET status = 'PAID' WHERE id = 881 AND status = 'PENDING'`. A webhook that arrives twice changes 0 rows the second time, so the stock and the mail are not touched twice. But compare `provider_ref` too. A **different** reference for an order that is already paid is not a repeat: the customer paid in two tabs, and the second payment must be refunded.

## Failure cases
| What happens | Answer |
|---|---|
| The user clicks "Pay" twice | The same idempotency key returns the same order |
| Payment call times out | The result is **unknown**. Ask the provider for the status before trying again |
| Webhook never arrives | A job checks old PENDING orders with the provider |
| Paid after the order expired | Reserve again if possible, otherwise refund automatically (not drawn above) |
| Failover to a copy that is behind | The last orders can be missing. Keep one synchronous copy, and compare with the provider's report |
| Crash after saving, before the mail | Save the event in the same transaction (outbox) and send it later |

## Deep dive 3: the sale
All buyers want one product, so all updates wait for **one row**. If each transaction holds the lock for 5 ms, that row allows about 200 orders per second, however many app servers you add.

```timeline
unit ms
Order 1: 0-5 holds the row
Order 2: 0-5! waits; 5-10 holds the row
Order 3: 0-10! waits; 10-15 holds the row
Order 4: 0-15! waits; 15-20 holds the row
```

- Keep the transaction short, and update the stock row last.
- Split the stock into 10 rows of 100 instead of one row of 1,000. This allows up to 10 times more, but the last items are harder to find.
- Let in a limited number of users with a waiting room.
- Serve the product page from the CDN. Show "few left" from a cache and check the truth at checkout.

## Likely follow-ups
- **Where is the cart stored?** In the browser for guests, on the server for logged-in users. Join them at login. A cart does not reserve anything.
- **One database or microservices?** One database makes order plus stock one simple transaction. With separate services you need a saga, with a step that gives the stock back. Start with one unless team size requires more.
- **Coupons used only once?** First ask what "once" means. Once per user: a unique constraint on (coupon, user). Once in total, such as a gift code: a unique constraint on the coupon alone. Write the row in the order transaction.

```real
Where: A shoe shop releases 500 pairs of a limited model at noon. The product page, the cart and the payment are the same as on any other day, but one row in the stock table gets all the traffic.
Problem: The checkout takes 12 seconds, and the database shows low CPU use. All orders wait for the lock on the same row. More app servers only make the line in front of that row longer.
Fix: Keep the payment call outside the transaction. Spread the stock over many rows, so that buyers lock different ones. If demand is still higher, let people in through a waiting room, and say "sold out" early.
Story: Shopify moved its inventory reservations from Redis to MySQL, so that the hold and the stock change can share one transaction. It uses one row per unit, at most 1,000 per item and location, and `SKIP LOCKED` lets a checkout take rows that nobody else holds. | https://shopify.engineering/scaling-inventory-reservations
```

@@lesson Search autocomplete
## Requirements
While the user types, show up to 10 popular completions. The answer must feel instant: under 100 ms at the 99th percentile. Suggestions may be a few hours old. Out of scope: the search results themselves and spelling correction.

## Estimate
Assume 10 million daily users, 10 searches each, and 4 requests per search.

```
Requests: 10M x 10 x 4 = 400M / 100,000 s = 4,000 per second (peak about 10,000)
Data:     100M prefixes x 300 bytes       = 30 GB
```

It is almost only reading. So do the work in advance and make each read one lookup.

## API and data
```
GET /suggest?q=ca   -> 200 ["cat videos", "car insurance"]
Cache-Control: public, max-age=600

prefix:ca  -> the 10 best completions, already sorted
```

## Deep dive 1: the trie
A **trie** is a tree of letters. All words with the same beginning share a path:

```tree
c
  ca
    cat | searched 90 times
    car | searched 70 times
      card | searched 40 times
  co
    cow | searched 20 times
```

A simple search for `ca` walks to that node, visits everything below, and sorts. For a short prefix such as `c`, that can be millions of words. So each node stores its best results:

```cells
c: *cat 90, car 70, card 40
ca: *cat 90, car 70, card 40
car: *car 70, card 40
co: *cow 20
```

Now a read is one step. The price is more memory and a slower update: when the count of `card` changes, the lists of `c`, `ca`, `car` and `card` may change too. That is why we rebuild in batches and do not update on every search.

Once each prefix has its list, a plain key-value store does the same job as the trie: the key is the prefix. It is easier to spread over servers. Say both, then choose.

## Design
```graph
node Browser 0 0 user
node CDN 1 0
node Suggest API 2 0
node Prefix store 3 0 store
node Search logs 0 1.5 queue
node Count job 1 1.5
node Build top 10 2 1.5
Browser -> CDN: q=ca
CDN -> Suggest API: miss
Suggest API -> Prefix store: lookup
Browser --> Search logs: searches
Search logs --> Count job: hourly
Count job --> Build top 10
Build top 10 --> Prefix store: replace
```

The top row serves users. The lower row prepares data and can fail for some hours without anyone noticing.

## Deep dive 2: sending fewer requests
Typing `cat` quickly should not send three requests. The browser waits until there is no key for about 150 ms (**debounce**):

```timeline
unit ms
Keys: 0-20 c; 100-120 a; 200-220 t
Waiting: 0-100 reset; 100-200 reset; 200-350 150 ms quiet
Request: 350-400 cat
```

Answers can arrive in the wrong order. If the answer for `ca` comes after the answer for `cat`, the list jumps back. So cancel the old request, or ignore an answer that does not fit the current text.

## Decisions to discuss
- **Which searches count?** Newer ones should count more. For example, multiply old counts by 0.9 each day.
- **Trending topics**: a second small list, built every few minutes from recent searches, merged on read.
- **Bad suggestions**: filter against a block list when building, and once more when reading, so that a term can be removed quickly. The CDN and browsers still keep old answers for up to 10 minutes (`max-age=600`), so clear the CDN too.
- **Privacy**: show only terms that many different people searched. Otherwise somebody's name and address could appear.
- **Splitting the data**: by the hash of the prefix. Splitting by first letter gives uneven servers, because many more words start with `s` than with `x`.

## Failure cases
- **The build job fails**: keep serving the old data. Build the new set next to it and switch only when it is complete.
- **The service is slow**: the search box must still work. Suggestions are an extra, so use a short timeout and show nothing.

> Follow-up: "Why not `SELECT ... WHERE term LIKE 'ca%' ORDER BY count DESC LIMIT 10`?" For a small shop this is fine. An index finds the prefix range quickly, but the database must still sort all matches by count. For short prefixes that is a lot of rows.

```real
Where: The search box of a train booking site. After "mum" it offers "Mumbai Central" and "Mumbai CST". Most people never type the full name, so spelling mistakes hardly reach the search itself.
Problem: The list shows old favourites. A new station opened last week and nobody can find it, because it has almost no searches yet and never enters the top ten.
Fix: Do not rank by count alone. Mix in a value for new entries for some weeks, and always include exact matches from the station table. Look every week at searches that ended without a click, because they show what is missing.
Story: LinkedIn published Cleo, the library behind its typeahead. Its search over a member's connections answered in about 20 ms on average, with more than 150 million members. A small Bloom filter for each document quickly drops most entries that cannot match. | https://www.linkedin.com/blog/engineering/open-source/cleo-open-source-technology-behind-linkedins-typeahead-search
```

@@lesson Splitwise (low-level design)
Friends share costs, and the app says who owes whom. It is popular because it is small, but has two real traps: rounding and simplifying debts.

## Requirements to agree
- Groups with members. An expense has one payer and several people who share it.
- Splits: equal, exact amounts, or percentages.
- Show the balance of each person, and suggest payments to settle.
- Out of scope: real payments and several currencies.

## Data and classes
```graph
node Group 0 0
node Expense 1 0
node Share 2 0
node Settlement 0 1
node Split rule 1 1
node User 2 1 user
Group -> Expense: has many
Expense -> Share: has many
Share -> User: who owes
Group -> Settlement: has many
Expense -> Split rule: created with
```

```
expenses(id PK, group_id, paid_by, amount, note, created_at, idempotency_key)   UNIQUE (group_id, idempotency_key)
shares(expense_id, user_id, amount)          PK (expense_id, user_id)
settlements(id PK, group_id, from_user, to_user, amount, created_at, idempotency_key)   UNIQUE (group_id, idempotency_key)
```

`Split rule` is a strategy: equal, exact and percentage each turn a total into shares. A new rule does not change `Expense`.

## Trap 1: 1,000 paise for three people
1,000 / 3 = 333.33. If each share is 333, one paisa is missing. Use whole numbers in the smallest unit, and give the rest to the first people:

```js
function splitEqual(total, people) {
  const base = Math.floor(total / people.length);
  const extra = total % people.length;          // paise left over
  return people.map((p, i) => ({ p, amount: base + (i < extra ? 1 : 0) }));
}
// splitEqual(1000, ['A', 'B', 'C']) gives 334, 333, 333. The sum is 1000.
```

```python
def split_equal(total, people):
    base, extra = divmod(total, len(people))           # extra: paise left over
    return {p: base + (i < extra) for i, p in enumerate(people)}

print(split_equal(1000, ["A", "B", "C"]))              # {'A': 334, 'B': 333, 'C': 333}
```

```java
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public class SplitEqual {
    static Map<String, Long> splitEqual(long total, List<String> people) {
        long base = total / people.size(), extra = total % people.size();   // paise left over
        Map<String, Long> shares = new LinkedHashMap<>();
        for (int i = 0; i < people.size(); i++) shares.put(people.get(i), base + (i < extra ? 1 : 0));
        return shares;
    }
    public static void main(String[] args) {
        System.out.println(splitEqual(1000, List.of("A", "B", "C")));       // {A=334, B=333, C=333}
    }
}
```

**The rule to say aloud:** the shares must always add up to the total. Check this for every split type before saving. Refuse an empty list, a person named twice, and a total of 0 or less: the three versions above treat these differently.

## Trap 2: balances and payments
The net balance of a person is what they paid minus their shares. Settlements change it too: add what the person paid to others, and subtract what they received. Two expenses:

1. Asha pays 900 for Asha, Ben and Chen: 300 each.
2. Ben pays 300 for Ben and Chen: 150 each.

| Person | Paid | Shares | Net |
|---|---|---|---|
| Asha | 900 | 300 | +600 |
| Ben | 300 | 300 + 150 = 450 | -150 |
| Chen | 0 | 300 + 150 = 450 | -450 |

The net values always add up to 0. That is a good test. Now simplify: match the person who owes most with the person who gets most.

```js
function settle(net) {
  const owes = [], gets = [], pay = [];
  for (const [p, v] of Object.entries(net)) {
    if (v < 0) owes.push({ p, v: -v });
    if (v > 0) gets.push({ p, v });
  }
  owes.sort((a, b) => b.v - a.v);
  gets.sort((a, b) => b.v - a.v);
  let i = 0, j = 0;
  while (i < owes.length && j < gets.length) {
    const amount = Math.min(owes[i].v, gets[j].v);
    pay.push(`${owes[i].p} pays ${gets[j].p} ${amount}`);
    owes[i].v -= amount; gets[j].v -= amount;
    if (owes[i].v === 0) i++;
    if (gets[j].v === 0) j++;
  }
  return pay;
}
// settle({ Asha: 600, Ben: -150, Chen: -450 })
// ['Chen pays Asha 450', 'Ben pays Asha 150']
```

```python
def settle(net):
    owes = sorted(([-v, p] for p, v in net.items() if v < 0), reverse=True)
    gets = sorted(([v, p] for p, v in net.items() if v > 0), reverse=True)
    pay, i, j = [], 0, 0
    while i < len(owes) and j < len(gets):
        amount = min(owes[i][0], gets[j][0])
        pay.append((owes[i][1], gets[j][1], amount))
        owes[i][0] -= amount
        gets[j][0] -= amount
        if owes[i][0] == 0: i += 1
        if gets[j][0] == 0: j += 1
    return pay

print(settle({"Asha": 600, "Ben": -150, "Chen": -450}))
# [('Chen', 'Asha', 450), ('Ben', 'Asha', 150)]
```

```java
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.PriorityQueue;

public class Settle {
    record Person(String name, long amount) {}
    record Payment(String from, String to, long amount) {}

    static List<Payment> settle(Map<String, Long> net) {
        var most = Comparator.comparingLong(Person::amount).reversed();
        var owes = new PriorityQueue<Person>(most);
        var gets = new PriorityQueue<Person>(most);
        net.forEach((p, v) -> {
            if (v < 0) owes.add(new Person(p, -v));
            if (v > 0) gets.add(new Person(p, v));
        });
        List<Payment> pay = new ArrayList<>();
        while (!owes.isEmpty() && !gets.isEmpty()) {
            Person from = owes.poll(), to = gets.poll();
            long amount = Math.min(from.amount(), to.amount());
            pay.add(new Payment(from.name(), to.name(), amount));
            if (from.amount() > amount) owes.add(new Person(from.name(), from.amount() - amount));
            if (to.amount() > amount) gets.add(new Person(to.name(), to.amount() - amount));
        }
        return pay;
    }
    public static void main(String[] args) {
        settle(Map.of("Asha", 600L, "Ben", -150L, "Chen", -450L)).forEach(System.out::println);
        // Payment[from=Chen, to=Asha, amount=450]
        // Payment[from=Ben, to=Asha, amount=150]
    }
}
```

The Java version uses two heaps, so it always takes the person with the largest **remaining** amount. The other two sort once and walk along the lists. Both need at most n - 1 payments.

Three debts became two payments, because Chen no longer pays Ben:

```graph
node Ben 0 0 user
node Asha 1 0 user
node Chen 0 1 user
Ben -> Asha: 300
Chen -> Asha: 300
Chen -> Ben: 150
```

```graph
node Ben 0 0 user
node Asha 1 0 user
node Chen 0 1 user
Ben -> Asha: 150
Chen -> Asha: 450
```

Each payment brings at least one person to 0, and the last one brings two. So n people need at most n - 1 payments. The greedy method does not always find the true minimum. Finding it is NP-hard.

## Failure cases
- **The user taps "Add" twice**: an idempotency key per expense.
- **Someone edits an old expense**: replace its shares in one transaction and keep a history, so that the group can see who changed what.
- **Two people settle at the same time**: a settlement is a new row, never a changed balance, so nothing is overwritten. If both record the **same** payment, it counts twice, so show the newest settlements before saving.
- **A member leaves the group** with a balance that is not 0: refuse, and show the amount.

## Likely follow-ups
- **Store the balance or calculate it?** Calculate it from expenses and settlements first. When groups get large, store a balance too and update it in the same transaction. The rows stay the truth.
- **Is simplifying always welcome?** No. Chen now pays Asha, although part of the money was owed to Ben. Make it an option of the group.
- **Several currencies?** Keep one balance per currency. Convert only when settling, and save the rate that was used.

```real
Where: Four students share a flat. One pays the rent, another the electricity, and a third buys food for only two of them. At the end of the month the app says: two payments, and everybody is even.
Problem: A member changes an old expense from 900 to 600 after two friends have already settled. Suddenly each of them has paid 100 too much, and the group argues about whose number is right.
Fix: Do not touch the settlements. Calculate the new balance, show "Asha now owes Ben 100" as a normal open debt, and tell everybody in the expense who changed what. Offer an undo for the change.
Problem: The shares of a percentage split, 33.33% three times, add up to 99.99%, and the total of the expense is wrong by one or two paise.
Fix: Round each share down, give the rest by a fixed rule, and refuse to save if the sum of the shares differs from the total.
```

@@lesson Mock interview: case studies
Real interviews move from the big picture into one detail. Say your answer aloud before you read on.

## Chain 1. URL shortener
**"Design a link shortener. What is your first question?"**

How many links and redirects per day, and do you need click statistics? The second question decides between 301 and 302.

**"40 new links and 4,000 redirects per second. Do you need sharding?"**

No. Three terabytes in five years and 40 writes per second fit on one database server with replicas. A cache takes most of the reads. I would shard only when a number forces me to.

**"The cache restarts empty at peak time. What happens?"**

All 4,000 reads per second go to the database for a while. They are primary key lookups, so with replicas it should survive, but I would test it. To reduce the risk I use several cache nodes, so that only a part is lost at once, and let one request per key load the value.

**"One link is on television. 50,000 requests per second for one code."**

One key lives on one cache server, so more servers do not help. I keep very popular codes in the memory of each app server for a few seconds. With a short cache time, a CDN can also answer, but then I count clicks from the CDN logs.

*A weak answer sounds like:* "I would use Cassandra, Kafka and 20 microservices", before any number was calculated.

## Chain 2. Ticket booking
**"Two people click the same seat. Who gets it?"**

The one whose conditional update is first. It changes the seat only where it is free. The other update changes 0 rows, and that user sees "just taken".

**"Why not lock the seat row while the user pays?"**

Paying takes minutes. A database lock would hold a connection and a transaction all that time. I save a hold with an end time and commit at once.

**"The payment arrives 11 minutes later, and the hold was 10 minutes."**

I try to confirm with a condition: only if the seats are still held by this booking. If that fails, I try to hold them once more. If somebody else has them, I refund automatically and tell the user. A payment session shorter than the hold makes this rare.

**"A celebrity concert opens at 10:00 and a million people come."**

I protect the booking system with a waiting room that lets in, for example, 2,000 users per minute. Static pages come from the CDN. I do not try to make the seat database a thousand times bigger for one minute.

*A weak answer sounds like:* "I check whether the seat is free, and then I update it." That is the race itself.

## Chain 3. Chat
**"How does a message get from Alice to Bob?"**

Alice's app sends it over a WebSocket to her chat server. The server saves it, confirms it to Alice, and publishes it. Bob's chat server gets it and pushes it to his phone.

**"The server crashes after saving, but before publishing. Is the message lost?"**

No, it is in the database, but Bob does not hear about it at once. He gets it when his app syncs from its last sequence number, or when the next message shows a gap. To make this faster, I can publish through an outbox.

**"Alice has a phone and a laptop. How do both show the same chat?"**

Each device keeps its own last sequence number and asks for everything newer. The read position belongs to the user, not to the device, so reading on the laptop also clears the badge on the phone.

**"A chat server with 100,000 connections restarts. What then?"**

All clients want to connect again at the same second. They wait for a random time that grows with each try. In a planned restart, the server asks its clients to move away in small groups first.

*A weak answer sounds like:* "The client asks the server every second for new messages." With 10 million users, that is 10 million requests per second, and most of them return nothing.

## Chain 4. News feed
**"Push or pull?"**

Push for normal authors, because reading is far more common than posting. Pull for authors with millions of followers.

**"Where is the border?"**

I would not guess one number for ever. I start with something like 10,000 followers and make it a setting. Then I measure how long the fan-out takes. If the queue gets late, I lower the limit.

**"I unfollow someone. Their posts are still in my feed."**

The feed is a prepared list, so it still holds the old IDs. I filter when reading: load the follow list and drop posts from people I no longer follow. A background job can clean the list later.

**"Two posts are added while I scroll. Do I see something twice?"**

With page numbers, yes, because everything moves down by two. With a cursor, "give me posts older than ID 91", new posts at the top do not matter.

*A weak answer sounds like:* "I join posts and follows on every request", without saying at which size this stops working.

## Chain 5. Parking lot
**"Show me the classes."**

`ParkingLot`, `Spot`, `Ticket` and `Pricing`. The lot finds a spot and opens a ticket. Pricing turns time into money.

**"Why no `Car` and `Truck` classes?"**

They differ only in size, which is one value. I would add classes if they behaved differently, for example if a truck needed two spots in a row.

**"A truck needs three car spots next to each other. Does your design survive?"**

A ticket must then point to a list of spots, not to one. The search looks for three free neighbours in a row. The rest, such as pricing and gates, does not change. I would move the search into its own class now.

**"There are 5 gates and 10,000 spots. Your loop checks every spot."**

10,000 checks in memory take far less than a millisecond, and cars arrive every few seconds. So it is not a real problem. If you want it faster, I keep a list of free spots per size, and entering becomes O(1).

*A weak answer sounds like:* a class diagram with 15 classes and no method that parks a car.

## Chain 6. Checkout
**"The user pays, and your server crashes before it saves that. What does the user see?"**

"We are confirming your payment." The provider sends its webhook again until we answer with 2xx. A job also asks the provider about old pending orders.

**"The webhook comes twice. Do you ship twice?"**

No. The first one changes the order from `PENDING` to `PAID`. The second finds no pending order, changes 0 rows, and I still answer 200. I only check that it is the same payment reference. A second, different payment for the same order is refunded. If I answered with an error, the provider would send it again.

**"How do you know the webhook is really from the provider?"**

I check the signature with our shared secret, over the raw body, and refuse old timestamps. I also compare amount and currency with the order.

**"The expiry job and the webhook run in the same millisecond."**

Both use `WHERE status = 'PENDING'`. The database runs them one after the other, so only one changes the row. If the expiry wins, the webhook handler sees `EXPIRED` and starts a refund or tries to reserve the stock again.

*A weak answer sounds like:* "That will almost never happen." With a million orders a day, rare things happen daily.

@@lesson Payment system and wallet with a ledger
## Requirements
Users top up a wallet with a card, send money to each other, and pay shops. **Money must never appear, disappear or move twice.** Every balance must be explainable. Out of scope: loans, several currencies.

## Estimate
Assume 5 million transfers a day.

```
Transfers: 5M / 86,400 s        = about 58 per second (peak perhaps 600)
Entries:   2 per transfer       = 10M rows per day
Storage:   10M x 200 bytes      = 2 GB per day, about 730 GB per year
```

**Conclusion:** one strong SQL database can do this. The difficult part is correctness, not volume.

## API and data
```
POST /transfers {"to": "ben", "amount": 20000}, Idempotency-Key: k7   -> 201
POST /topups    {"amount": 50000}, Idempotency-Key: k8                 -> 202 PENDING
GET  /wallet    -> balance and latest entries

accounts(id PK, kind, balance)                  a user, a shop, or a system account
transfers(id PK, sender_id, idem_key, status, created_at)      UNIQUE (sender_id, idem_key)
entries(id PK, transfer_id, account_id, amount) never updated, never deleted
```

Amounts are whole paise. A float cannot store 0.1 exactly.

**Double-entry** means that each transfer writes at least two entries, and their sum is 0. Asha sends Ben 200 rupees:

| Entry | Account | Amount |
|---|---|---|
| 1 | asha | -20,000 |
| 2 | ben | +20,000 |

A mistake is never edited. You write a new transfer in the other direction, so the history shows both.

## Design
```graph
node App 0 0 user
node Wallet API 1 0
node Ledger DB 2 0 store
node Card provider 1 1
node Reconcile job 2 1
node Outbox relay 3 0
node Queue 3 1 queue
App -> Wallet API: transfer
Wallet API -> Ledger DB: one transaction
Wallet API -> Card provider: charge
Card provider --> Wallet API: webhook
Outbox relay -> Ledger DB: read
Outbox relay --> Queue: events
Reconcile job -> Ledger DB: compare
Reconcile job -> Card provider: daily report
```

## Deep dive 1: a transfer
```sql
BEGIN;
INSERT INTO transfers (sender_id, idem_key, status) VALUES ('asha', 'k7', 'DONE');   -- suppose it gets id 2
UPDATE accounts SET balance = balance - 20000
  WHERE id = 'asha' AND balance >= 20000;      -- 0 rows: not enough money, roll back
UPDATE accounts SET balance = balance + 20000 WHERE id = 'ben';   -- 0 rows: no such account, roll back
INSERT INTO entries (transfer_id, account_id, amount)
  VALUES (2, 'asha', -20000), (2, 'ben', 20000);
COMMIT;
```

- **Amount below 1?** Refuse it first. With -20,000 both updates succeed and take money from Ben.
- **Sent twice?** The second insert of `k7` breaks the unique rule. The API rolls back and returns the first result. If the same key comes with another amount or receiver, it answers with an error.
- **Two payments at the same moment, money for one?** The second update waits for the lock, checks the balance again, and changes 0 rows.
- **Asha pays Ben while Ben pays Asha?** Each could wait for the other. Always update the account with the smaller ID first.

The `balance` column is only a fast copy. The entries are the truth, and two queries check it. Both must return nothing:

```sql
SELECT transfer_id FROM entries GROUP BY transfer_id HAVING SUM(amount) <> 0;

SELECT a.id FROM accounts a LEFT JOIN entries e ON e.account_id = a.id
GROUP BY a.id, a.balance HAVING a.balance <> COALESCE(SUM(e.amount), 0);
```

## Deep dive 2: a top-up with an outside provider
Our transaction cannot include the card provider, so the top-up is a state machine:

```graph
node CREATED 0 1
node SENT 1 1
node SUCCEEDED 2 0
node UNKNOWN 2 1 bad
node FAILED 2 2 bad
CREATED -> SENT: saved, then call
SENT -> SUCCEEDED: webhook
SENT -> FAILED: declined
SENT -> UNKNOWN: timeout
UNKNOWN -> SUCCEEDED: ask again
UNKNOWN -> FAILED: ask again
```

The user's balance grows only at `SUCCEEDED`, together with the entries: `asha +50,000` and `provider account -50,000`. The provider account shows how much the provider still owes us. When their bank transfer arrives, it goes back towards 0.

## Deep dive 3: one very busy account
Suppose the system grows, and one big shop receives 2,000 payments per second. All of them update one row, and each waits for the lock. Options:

- Write only the entry at once, and add up the shop's balance every few seconds. This is safe for money coming **in**, because it cannot make the balance negative. **Trap:** do not remember only the last entry ID. A payment with a smaller ID can commit later, and the job would skip it for ever. Write the ID of each new entry to a small table of open entries, and delete it there in the same transaction that raises the balance. Add up exactly the rows that the `DELETE` returns, because a new one can arrive in the middle. The second check above must then leave out the open entries.
- Split the shop into 20 sub-accounts and choose one at random. The balance is their sum.

## Reconciliation
Each day a job compares our entries with the provider's report, line by line. Three results are possible: equal, only on our side, only on their side. The last two go to a list that people work through. Say this without being asked. It shows that you do not trust your own code with money. "Two complete designs: failure at every arrow" in the topic Distributed Systems takes the outside provider apart, arrow by arrow.

## Failure cases
- **Crash after the charge, before saving**: the row is still `SENT` after some minutes. A job asks the provider with our ID.
- **Webhook arrives twice**: the update to `SUCCEEDED` works only from `SENT` or `UNKNOWN`, so the second one changes 0 rows.
- **Success arrives after `FAILED`**: 0 rows change here too, but this is not a repeat, because the money was taken. Read the row. If it says `FAILED`, ask the provider. If the charge is real, change `FAILED` to `SUCCEEDED` with a condition, together with the entries. If the user has paid again in the meantime, offer a refund.
- **Failover to a copy that is behind**: confirmed transfers can be missing. Keep one synchronous copy, and compare with the provider after each failover.
- **Refund after the money was spent**: decide with the business. Often the balance may become negative for this one case.

> Follow-up: "Why not only store the balance?" When a customer says "100 rupees are missing", a single number cannot answer. The entries show every movement.

```real
Where: A UPI-style payment app at a tea stall. The customer pays 20 rupees, the phone shows a green tick, and the small speaker at the stall says the amount. Behind it are two entries, a bank message and a daily comparison.
Problem: The network breaks after "Pay". The app shows an error, the customer pays again, and the money leaves the account twice. The tea seller sees two payments.
Fix: The app creates the idempotency key when the payment **screen** opens, not at each tap. After an error it first asks for the status of that key. The screen says "checking", never "failed", as long as the result is unknown.
Problem: The totals are wrong by 312 rupees at the end of the month, and nobody can find out on which day or in which transfer the mistake began.
Fix: Check every day that each transfer adds up to 0 and that balances equal their entries. The difference is then at most one day old, and one query shows the wrong transfer.
Story: Stripe calls its Ledger "an immutable log of events", based on double-entry bookkeeping. In 2024 it saw five billion events per day, and 99.99% of the money volume was fully recorded and verified within four days. | https://stripe.dev/blog/ledger-stripe-system-for-tracking-and-validating-money-movement
```

@@lesson Distributed key-value store
## Requirements
`put(key, value)`, `get(key)` and `delete(key)` for small values. It must grow by adding machines, and survive the loss of one machine without downtime. First question to ask: **may a read return an old value?** Here we say yes, for a short time.

## Estimate
Assume 1 billion keys of 1 KB, 80,000 reads and 20,000 writes per second.

```
Data:   1B x 1 KB = 1 TB, with 3 copies            = 3 TB
Work:   20,000 x 3 copies + 80,000 x 2 nodes read  = 220,000 operations per second
Nodes:  at 20,000 operations per node              = 11, take 15 for failures and growth
```

The load decides the number of machines here, not the disk space.

## Design
```graph
node Client 0 1 user
node Coordinator 1 1
node Node B 2 0 store
node Node A 2 1 store
node Node D 2 2 store
Client -> Coordinator: put k, v
Coordinator -> Node B: copy 1
Coordinator -> Node A: copy 2
Coordinator --> Node D: copy 3, slow
```

Any node can be the coordinator. It answers the client after two of three copies are saved. The third one arrives a little later.

## Deep dive 1: which node has the key?
`hash(key) % 4` works until you add a fifth node. Then almost every key moves. **Consistent hashing** puts nodes and keys on a ring. A key belongs to the next node on the ring. A new node takes only the part before it.

```js
class Ring {
  constructor(nodes, points = 100) {
    this.ring = nodes.flatMap(n =>
      Array.from({ length: points }, (_, i) => ({ at: h(`${n}#${i}`), n })))
      .sort((a, b) => a.at - b.at);
  }
  owners(key, copies = 3) {
    let i = this.ring.findIndex(p => p.at >= h(key));
    if (i < 0) i = 0;                           // past the end: start again
    const out = [];
    for (let k = 0; k < this.ring.length && out.length < copies; k++) {
      const n = this.ring[(i + k) % this.ring.length].n;
      if (!out.includes(n)) out.push(n);        // different machines only
    }
    return out;
  }
}
```

`h` is any good hash function that returns a number. I ran this with 20,000 keys, going from 4 to 5 nodes:

```bars
max 100
hash % n: 79.7 % of keys moved
Ring, 100 points per node: 19.1 % moved
Best possible: 20 % moved
```

(The ring is slightly below 20% by chance: the new node got a little less than its share.)

Each node appears at 100 places, called **virtual nodes**. With only one place each, the four nodes got 272, 640, 8,034 and 11,054 keys. With 100 places, each got between 4,796 and 5,202.

## Deep dive 2: N, W and R
N is the number of copies, W how many must confirm a write, R how many are asked on a read. If **W + R > N**, the two groups share at least one node, so a read meets the newest confirmed write:

```cells
Written (W=2): *B, *A, D
Read (R=2): B, *A, *D
```

| Setting, N=3 | Good for | Price |
|---|---|---|
| W=2, R=2 | A balanced default, one node may be down | Two dead nodes stop reads and writes |
| W=3, R=1 | Fast reads | One dead node stops all writes |
| W=1, R=1 | Lowest delay | Old values, and a write can be lost |

## Deep dive 3: two writes at once
Two clients change the same key on different nodes while the network is split. Which one counts?

- **Last write wins**: compare timestamps. Simple, but one change is lost silently, and clocks are never quite equal.
- **Version vectors**: each value carries a counter per node, such as `{A: 2, B: 1}`. If neither version contains the other, for example `{A: 2, B: 1}` and `{A: 1, B: 2}`, it is a real conflict. The store returns both, and the application joins them. For a shopping cart, joining means keeping all items.

## Deep dive 4: inside one node
```flow
Write > Log on disk > Table in memory > Sorted file > Merge files
```

A write is saved after the log and the memory table. Full tables become sorted files, and a background job merges them. This is an **LSM tree**. A read checks the memory first, then the files from new to old. A **Bloom filter** per file says "surely not here" and avoids most useless disk reads. Each part is opened in "The LSM tree: memtable, SSTable, Bloom filter, tombstone" in the topic Storage Engines.

A delete writes a marker, a **tombstone**. Without it, a node that was offline would bring the deleted value back.

## Failure cases
- **A node is down for ten minutes**: another node keeps its writes and hands them over later (**hinted handoff**).
- **A node has old data**: a read that sees different versions repairs the old one. A background job compares the rest.
- **One key gets 30% of the traffic**: a ring does not help, because one key has one place. Cache it in the clients.
- **A disk dies**: the other copies fill a new node. With virtual nodes, many machines send a small part each.

> Follow-up: "When would you not build or use this?" When you need transactions over several keys or searches by other fields. For most products, PostgreSQL or a managed store is the right answer. The interviewer wants to see that you know the inside.

```real
Where: The shopping cart of a large online shop. The key is the user ID, the value is the cart. It must accept "add to cart" even when a data centre has problems, and it never needs a join.
Problem: A node returns after three hours offline and serves old values. Customers see products in the cart that they had removed, and some of them order these by mistake.
Fix: Read from two of three copies, so that a newer version wins and the old one is repaired. If a node was away longer than tombstones are kept, wipe it and fill it from the others.
Story: On 29 July 2019 the bank Monzo added six servers to its Cassandra cluster. Because of one setting, they took over keys before they had the data. Transactions seemed to be missing and balances looked wrong. The servers were removed about two hours later. | https://monzo.com/blog/2019/09/08/why-monzo-wasnt-working-on-july-29th
```

@@lesson Web crawler
## Requirements
Start from some known pages, follow links, and store pages for a search engine. **Never overload a website.** Continue after a crash. Out of scope: ranking, and pages that need a login.

## Estimate
Assume 1 billion pages a month, 100 KB each.

```
Pages:   1B / 2.6M s          = about 385 per second
Traffic: 385 x 100 KB         = 38.5 MB per second (about 310 Mbit/s)
Storage: 1B x 100 KB          = 100 TB per month, before compression
```

If a page takes 2 seconds, 385 x 2 = 770 connections are open at once. One machine could nearly do it. The real limit is **politeness**: with one request per second and host, you need at least 385 different hosts at any moment.

## Design
```graph
node robots + DNS 1 0 store
node Frontier 0 1 queue
node Fetchers 1 1
node Page store 2 1 store
node Parser 2 2
node URL filter 1 2
node Seen URLs 1 3 store
Frontier -> Fetchers: next URL
Fetchers -> robots + DNS: allowed?
Fetchers -> Page store: save
Page store --> Parser: event
Parser -> URL filter: links
URL filter -> Seen URLs: new?
URL filter -> Frontier: add
```

It is a loop. Each part can crash alone, because the frontier and the page store are on disk.

```
urls(url_hash PK, url, host, next_fetch_at, last_status, etag, content_hash)
```

## Deep dive 1: the frontier
A simple queue is wrong. A page has many links to its own site, so the queue would send 200 requests in a row to the same small server. Keep **one queue per host**, and remember when the host may be asked again:

```js
class Frontier {
  constructor(delayMs) { this.delay = delayMs; this.hosts = new Map(); }
  add(url) {
    const host = new URL(url).host;
    if (!this.hosts.has(host)) this.hosts.set(host, { queue: [], nextAt: 0 });
    this.hosts.get(host).queue.push(url);
  }
  next(now) {
    let best = null;
    for (const h of this.hosts.values())
      if (h.queue.length && h.nextAt <= now && (!best || h.nextAt < best.nextAt)) best = h;
    if (!best) return null;                 // every host with work must still rest
    best.nextAt = now + this.delay;
    return best.queue.shift();
  }
}
```

With a delay of one second, two URLs of `a.com` and one of `b.org` give:

| Time in ms | `next()` returns |
|---|---|
| 0 | `https://a.com/1` |
| 10 | `https://b.org/1` |
| 20 | `null`, both hosts rest |
| 1000 | `https://a.com/2` |

For millions of hosts, replace the loop with a heap sorted by `nextAt`. With many machines, give each host to **one** machine by hash. Then no lock is needed to be polite.

**Priority**: important pages go to a faster queue, for example start pages, pages with many links to them, and pages that change often.

## Deep dive 2: have we seen this URL?
First make equal URLs equal: lower-case host, no `#part`, no tracking parameters such as `utm_source`.

For 10 billion URLs, a set of 8 byte hashes needs 80 GB. A **Bloom filter** with 10 bits per URL needs 12.5 GB and is wrong in about 1% of cases, always in one direction: it may say "seen" for a new URL. Then we miss a page. If this is not acceptable, check these cases in the database.

Different URLs can have the same content. Compare a hash of the text, and store it once.

## Deep dive 3: manners
- Read `robots.txt` before the first request to a host, and keep it for up to a day.
- Send a clear `User-Agent` with a contact page.
- On `429` or `503`, wait longer. If a host answers more slowly than usual, ask less often.
- Send `If-None-Match` with the saved ETag. An unchanged page costs a small `304` and not 100 KB.

## Failure cases
| Problem | Answer |
|---|---|
| A calendar with a "next month" link for ever | Limit depth and pages per host, stop when new pages have nothing new |
| A 10 GB file behind a link | Check the type, stop reading after a few MB |
| A page that never finishes | Timeout for the whole request |
| A redirect loop | Follow at most 5 or so |
| A link to `http://10.0.0.5/` | Block private addresses after the DNS lookup and after each redirect, and connect to the checked address (SSRF) |
| A fetcher dies | Its URLs have a lease and return to the frontier |
| Crash after "seen", before "add" | The URL would be lost. Add it to the frontier first, or save both in one step |

> Follow-up: "How often do you visit a page again?" Start with one week. If the page changed, halve the time. If not, double it, between one hour and some months. The changes themselves tell you the right speed.

```real
Where: A price comparison site reads the product pages of 300 shops every night. It needs fresh prices by 7 am, and the shops must not notice it in their response times.
Problem: One shop shows 2 million "new" pages. Its filters for colour, size and price can be combined freely, and every combination has its own URL with nearly the same products.
Fix: Learn which parameters change the content, and drop the others. Set a budget per host. Prefer the shop's sitemap or a product feed, which lists the real pages.
Story: In May 2024 one crawler downloaded 73 TB of files from the documentation host Read the Docs, because a bug made it fetch the same files again and again. The traffic cost over 5,000 dollars. It had no bandwidth limit and ignored ETag and Last-Modified. | https://about.readthedocs.com/blog/2024/07/ai-crawlers-abuse/
```

@@lesson Hotel booking
## Requirements
Search hotels by city and dates, see prices, book, cancel. **Do not sell more rooms than the hotel allows.** The difference from ticket booking: a guest books a **type** of room for **several nights**, not one exact seat.

## Estimate
Assume 20,000 hotels with 5 room types, bookable one year ahead, and 200,000 bookings a day.

```
Inventory rows: 20,000 x 5 x 365 = 36.5 million
Bookings:       200,000 / 86,400 = about 2 per second
Searches:       200 per booking  = about 460 per second (peak several thousand)
```

Few writes and many searches. So search and booking become separate paths.

## API and data
```
GET  /hotels?city=pune&from=2027-01-10&to=2027-01-13&guests=2
POST /bookings {"hotel": 7, "type": "DLX", "from": "...", "to": "..."}, Idempotency-Key

room_nights(hotel_id, room_type, night, total, booked)   PK (hotel_id, room_type, night)
bookings(id PK, user_id, hotel_id, room_type, check_in, check_out, status, price, idem_key)
                                              UNIQUE (user_id, idem_key)
```

One row stands for one room type in one night. A stay from 10 to 13 January uses **three** nights: 10, 11 and 12. The day of departure is not a night.

```cells
Night: 10 Jan, 11 Jan, 12 Jan, 13 Jan
Stay 10 to 13: *used, *used, *used, free
Stay 13 to 14: free, free, free, *used
```

## Design
```graph
node Guest 0 0.5 user
node Search API 1 0
node Search index 2 0 store
node Booking API 1 1
node Inventory DB 2 1 store
node Payment 1 2
node Relay 3 1
node Partner sites 3 2
Guest -> Search API: dates, city
Search API -> Search index: may be old
Guest -> Booking API: book
Booking API -> Inventory DB: exact
Booking API -> Payment
Relay -> Inventory DB: read changes
Relay --> Search index: update
Relay --> Partner sites: free rooms
```

## Deep dive 1: booking several nights
```sql
BEGIN;
UPDATE room_nights SET booked = booked + 1
WHERE hotel_id = 7 AND room_type = 'DLX'
  AND night >= '2027-01-10' AND night < '2027-01-13'
  AND booked < total;
-- the stay has 3 nights: 3 rows changed means success, fewer means ROLLBACK
INSERT INTO bookings (...) VALUES (...);
COMMIT;
```

A test with 5 rooms of this type:

| Night | Booked before | Result |
|---|---|---|
| 10 Jan | 4 | Changed to 5 |
| 11 Jan | **5** | Full, not changed |
| 12 Jan | 2 | Changed to 3 |

Two rows changed, but the stay needs three. So the whole transaction is rolled back, and nights 10 and 12 return to 4 and 2. Also refuse a stay with 0 nights before you start, because 0 changed rows would look like success. **Forgetting this count is the classic bug**: the guest gets a room for two of three nights.

Two bookings with overlapping dates can lock nights in a different order and cause a deadlock. Lock them first with `SELECT ... ORDER BY night FOR UPDATE`, or repeat the transaction after a deadlock error.

**Why not one row per real room?** A guest who stays 10 to 12 and another who stays 12 to 14 can share one room. If you assign rooms too early, small gaps appear that nobody can book. The hotel chooses the room number at check-in.

If guests do choose an exact unit, such as a holiday flat, use a unique constraint on `(room_id, night)`, or an exclusion constraint on the date range in PostgreSQL.

## Deep dive 2: search
"Free on **all** nights" needs a count per type:

```sql
SELECT hotel_id, room_type FROM room_nights
WHERE night >= '2027-01-12' AND night < '2027-01-14' AND booked < total
GROUP BY hotel_id, room_type
HAVING COUNT(*) = 2;                 -- the stay has 2 nights
```

For a whole city at peak time, this is too slow on the booking database. A search index holds the free nights for each hotel and is updated by events. It may be some seconds old. The booking step checks the truth.

## Deep dive 3: the life of a booking
```graph
node PENDING 0 0
node CONFIRMED 1 0
node STAYED 2 0
node EXPIRED 0 1 bad
node CANCELLED 1 1 bad
node NO-SHOW 2 1 bad
PENDING -> CONFIRMED: paid
CONFIRMED -> STAYED: check-in
PENDING -> EXPIRED: 15 min
CONFIRMED -> CANCELLED: guest
CONFIRMED -> NO-SHOW: did not come
```

`EXPIRED` and `CANCELLED` give the nights back: `booked = booked - 1` for each night, in the same transaction as the status change. The change is conditional on the old status, so that a double click cannot give back two rooms. A payment that arrives after `EXPIRED` books the nights again if they are free, or is refunded.

## Decisions to discuss
- **Overbooking on purpose**: some guests cancel or do not come. The hotel may set `total` to 103 for 100 rooms. This is a business setting, not a bug in the code.
- **Price**: copy it into the booking. If it changes between search and booking, show the new price and ask again.
- **Dates**: a night is a **date in the hotel's city**, not a timestamp. Saving it in UTC can move a stay by one day.
- **Opening new dates**: a daily job creates the rows for one more day.

> Follow-up: "Two guests want the last room." Both transactions update the same rows. The second waits for the first, checks `booked < total` again, changes fewer rows and rolls back. That guest sees similar rooms.

```real
Where: A small hotel with 12 rooms sells on its own website and on three travel sites. A channel manager keeps the number of free rooms equal everywhere.
Problem: The last room is sold on two sites within the same minute. Each site was right by its own number, because the update had not arrived yet. Two families stand at the desk in the evening.
Fix: Keep one central inventory and confirm against it. Where a partner sells from its own copy, stop sales there when only one or two rooms are left. Have a written plan for the rest: a partner hotel nearby and who pays.
Story: Booking.com's guide for software partners explains this gap with a timeline: a room is booked at 09:20:00, the hotel's system closes the date at 09:20:25, and only at 09:20:45 it collects the booking. It looks like an overbooking, but the room was open. | https://developers.booking.com/connectivity/docs/con-faq-reservations-troubleshooting-overbookings
```

@@lesson Vending machine (low-level design)
A small machine with a big trap: giving change. It also tests whether you use the **state** idea only where it helps.

## Requirements to agree
- Accept coins of 50, 20 and 10. Show the credit.
- Choose a product by code, such as `A1`. Give the product and the change.
- Cancel returns the money.
- If the product is stuck, return the money.
- Out of scope: cards, notes, remote prices.

**Estimate:** 40 slots and one customer at a time. There is no scaling problem. The interviewer looks at rules, states and errors.

## States
```graph
node IDLE 0 0
node HAS_MONEY 1 0
node DISPENSING 2 0
IDLE -> HAS_MONEY: coin
HAS_MONEY -> IDLE: cancel, coins back
HAS_MONEY -> DISPENSING: valid choice
DISPENSING -> HAS_MONEY: item is stuck
```

After a successful sale, `DISPENSING` goes back to `IDLE` (not drawn). Another coin in `HAS_MONEY` only raises the credit.

## Classes
```graph
node Customer 0 0.5 user
node Machine 1 0.5
node Slot 2 0
node Coin box 2 1
node Motor 1 1.5
Customer -> Machine: insert, select
Machine -> Slot: price, count
Machine -> Coin box: change
Machine -> Motor: push item
```

The motor is passed in as a function that returns `true` or `false`. So a test can play "stuck" without a real machine.

## The trap: change with a limited number of coins
The usual method takes the largest coin first. Give back 60 when the box holds one 50 and three 20s:

```cells
Largest first: *50, then 10 is missing
Correct: *20, *20, *20
```

Largest-first fails here, although a solution exists. So try fewer large coins when the rest does not work:

```js
function makeChange(amount, box) {               // box: { 50: 1, 20: 3 }
  const coins = Object.keys(box).map(Number).sort((a, b) => b - a);
  function pick(rest, i) {
    if (rest === 0) return {};
    if (i === coins.length) return null;
    const c = coins[i];
    for (let n = Math.min(box[c], Math.floor(rest / c)); n >= 0; n--) {
      const more = pick(rest - n * c, i + 1);
      if (more) return n ? { [c]: n, ...more } : more;
    }
    return null;                                 // no combination works
  }
  return pick(amount, 0);
}
// makeChange(60, { 50: 1, 20: 3 })  gives { 20: 3 }
// makeChange(30, { 50: 1, 20: 3 })  gives null
```

```python
def make_change(amount, box):                          # box: {50: 1, 20: 3}
    coins = sorted(box, reverse=True)
    def pick(rest, i):
        if rest == 0: return {}
        if i == len(coins): return None
        coin = coins[i]
        for n in range(min(box[coin], rest // coin), -1, -1):
            more = pick(rest - n * coin, i + 1)
            if more is not None:                       # {} is a valid answer, so do not write "if more"
                return {coin: n, **more} if n else more
        return None                                    # no combination works
    return pick(amount, 0)

print(make_change(60, {50: 1, 20: 3}))                 # {20: 3}
print(make_change(30, {50: 1, 20: 3}))                 # None
```

```java
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;

public class Change {
    static Optional<Map<Integer, Integer>> makeChange(int amount, Map<Integer, Integer> box) {
        List<Integer> coins = box.keySet().stream().sorted(Comparator.reverseOrder()).toList();
        return pick(amount, 0, coins, box);
    }
    private static Optional<Map<Integer, Integer>> pick(int rest, int i, List<Integer> coins, Map<Integer, Integer> box) {
        if (rest == 0) return Optional.of(new TreeMap<>());
        if (i == coins.size()) return Optional.empty();
        int coin = coins.get(i);
        for (int n = Math.min(box.get(coin), rest / coin); n >= 0; n--) {
            var more = pick(rest - n * coin, i + 1, coins, box);
            if (more.isPresent()) {
                if (n > 0) more.get().put(coin, n);
                return more;
            }
        }
        return Optional.empty();                                   // no combination works
    }
    public static void main(String[] args) {
        System.out.println(makeChange(60, Map.of(50, 1, 20, 3)));   // Optional[{20=3}]
        System.out.println(makeChange(30, Map.of(50, 1, 20, 3)));   // Optional.empty
    }
}
```

With three kinds of coins this is instant. For many coin types and large amounts, use dynamic programming.

## The machine
```js
class VendingMachine {
  constructor(slots, box) {
    this.slots = slots; this.box = box;          // slots: code -> { price, qty }
    this.inserted = []; this.state = 'IDLE';
  }
  get credit() { return this.inserted.reduce((a, b) => a + b, 0); }
  insert(coin) {
    if (this.state === 'DISPENSING') throw new Error('please wait');
    if (!(coin in this.box)) throw new Error('coin not accepted');
    this.inserted.push(coin); this.box[coin]++;
    this.state = 'HAS_MONEY';
  }
  select(code, motor) {
    if (this.state !== 'HAS_MONEY') throw new Error('insert money first');
    const slot = this.slots[code];
    if (!slot || slot.qty === 0) throw new Error('sold out');
    if (this.credit < slot.price) throw new Error('not enough money');
    const change = makeChange(this.credit - slot.price, this.box);
    if (!change) throw new Error('no change, use exact money');
    this.state = 'DISPENSING';
    if (!motor(code)) {                          // item is stuck
      slot.qty = 0;                              // take the slot out of service
      this.state = 'HAS_MONEY';
      return { item: null, coins: this.cancel() };
    }
    slot.qty--;
    for (const [c, n] of Object.entries(change)) this.box[c] -= n;
    this.inserted = []; this.state = 'IDLE';
    return { item: code, coins: change };
  }
  cancel() {
    if (this.state === 'DISPENSING') throw new Error('please wait');
    const back = this.inserted;
    for (const c of back) this.box[c]--;
    this.inserted = []; this.state = 'IDLE';
    return back;
  }
}
```

```python
class VendingMachine:
    def __init__(self, slots, box):
        self.slots, self.box = slots, box              # slots: code -> {"price": 40, "qty": 2}
        self.inserted, self.state = [], "IDLE"

    @property
    def credit(self): return sum(self.inserted)

    def insert(self, coin):
        if self.state == "DISPENSING": raise RuntimeError("please wait")
        if coin not in self.box: raise ValueError("coin not accepted")
        self.inserted.append(coin)
        self.box[coin] += 1
        self.state = "HAS_MONEY"

    def select(self, code, motor):
        if self.state != "HAS_MONEY": raise RuntimeError("insert money first")
        slot = self.slots.get(code)
        if not slot or slot["qty"] == 0: raise LookupError("sold out")
        if self.credit < slot["price"]: raise ValueError("not enough money")
        change = make_change(self.credit - slot["price"], self.box)
        if change is None: raise ValueError("no change, use exact money")
        self.state = "DISPENSING"
        if not motor(code):                            # item is stuck
            slot["qty"] = 0                            # take the slot out of service
            self.state = "HAS_MONEY"
            return None, self.cancel()
        slot["qty"] -= 1
        for coin, n in change.items(): self.box[coin] -= n
        self.inserted, self.state = [], "IDLE"
        return code, change

    def cancel(self):
        if self.state == "DISPENSING": raise RuntimeError("please wait")
        back = self.inserted
        for coin in back: self.box[coin] -= 1
        self.inserted, self.state = [], "IDLE"
        return back
```

```java
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Predicate;

public class VendingMachine {
    enum State { IDLE, HAS_MONEY, DISPENSING }
    record Sale(String item, Map<Integer, Integer> change, List<Integer> refund) {}
    static final class Slot {
        final int price; int qty;
        Slot(int price, int qty) { this.price = price; this.qty = qty; }
    }

    private final Map<String, Slot> slots;
    private final Map<Integer, Integer> box;                       // coin -> number of coins
    private List<Integer> inserted = new ArrayList<>();
    private State state = State.IDLE;

    VendingMachine(Map<String, Slot> slots, Map<Integer, Integer> box) {
        this.slots = slots; this.box = new HashMap<>(box);
    }
    int credit() { return inserted.stream().mapToInt(Integer::intValue).sum(); }

    void insert(int coin) {
        if (state == State.DISPENSING) throw new IllegalStateException("please wait");
        if (!box.containsKey(coin)) throw new IllegalArgumentException("coin not accepted");
        inserted.add(coin);
        box.merge(coin, 1, Integer::sum);
        state = State.HAS_MONEY;
    }

    Sale select(String code, Predicate<String> motor) {
        if (state != State.HAS_MONEY) throw new IllegalStateException("insert money first");
        Slot slot = slots.get(code);
        if (slot == null || slot.qty == 0) throw new IllegalStateException("sold out");
        if (credit() < slot.price) throw new IllegalStateException("not enough money");
        Map<Integer, Integer> change = Change.makeChange(credit() - slot.price, box)
            .orElseThrow(() -> new IllegalStateException("no change, use exact money"));
        state = State.DISPENSING;
        if (!motor.test(code)) {                                   // item is stuck
            slot.qty = 0;                                          // take the slot out of service
            state = State.HAS_MONEY;
            return new Sale(null, Map.of(), cancel());
        }
        slot.qty--;
        change.forEach((coin, n) -> box.merge(coin, -n, Integer::sum));
        inserted = new ArrayList<>();
        state = State.IDLE;
        return new Sale(code, change, List.of());
    }

    List<Integer> cancel() {
        if (state == State.DISPENSING) throw new IllegalStateException("please wait");
        List<Integer> back = inserted;
        back.forEach(coin -> box.merge(coin, -1, Integer::sum));
        inserted = new ArrayList<>();
        state = State.IDLE;
        return back;
    }
    Map<Integer, Integer> coins() { return Map.copyOf(box); }
}
```

**The order of the checks is the design.** Everything that can fail without the motor is checked before it turns. After the product has fallen, there is no way back.

## A run
The box starts with one 50, three 20s and no 10s. `A1` costs 40, and there are two:

| Step | Result | Box after (50, 20, 10) |
|---|---|---|
| Insert 50, 50, choose A1 | Item, change 20 + 20 + 20 | 3, 0, 0 |
| Insert 50, choose A1 | Error: no change. Credit stays 50 | 4, 0, 0 |
| Cancel | The 50 comes back | 3, 0, 0 |
| Insert 20, 20, choose A1, item stuck | 20 + 20 come back, slot closed | 3, 0, 0 |

## Failure cases
- **Power fails between product and change**: save the state before and after each step. After the restart the machine knows what it still owes.
- **The motor call itself ends with an error**: nobody knows whether the product fell. The state stays `DISPENSING` on purpose, and staff must look.
- **A stuck product**: never try the motor again and again. The customer gets the money, and the machine reports the slot.
- **No small coins left**: show "exact money only" **before** somebody inserts a large coin.

## Likely follow-ups
- **Cards**: a `PaymentMethod` interface with `authorize`, `capture` and `cancel`. Reserve the amount, drop the product, then take the money. If the product is stuck, cancel the reservation.
- **State classes or one `state` field?** Three states and few rules: one field is easier to read. When each state gets its own behaviour, such as a service mode with a key, move to one class per state.
- **1,000 machines**: each sends its sales and stock to a server when it has a connection, with a sale ID, so that nothing counts twice.

```real
Where: A snack machine on a railway platform. People have one minute until the train, wear gloves, press twice, and leave when something looks strange. The connection to the server works only sometimes.
Problem: The motor turns, but the packet hangs on the spiral. A simple program has already counted the sale, keeps the money, and says "Thank you".
Fix: A light sensor at the bottom confirms that something fell. Without this signal the sale is not finished, the money goes back, and the slot is closed until a person has looked at it.
Problem: By noon the machine has no small coins, because every customer paid with a large one. Nobody can buy anything, although all slots are full.
Fix: Warn the operator when the coins fall below a limit. Accept large coins only while change for the cheapest product exists, and offer card payment.
```

@@lesson Distributed job scheduler
"Run this at 09:00", "run this every night", "try this again in ten minutes". Every company has such work, and it starts as one line in `cron` on one server. The interview question is what happens when there are a million jobs and the server dies at 08:59.

## Requirements
**Must do:** create a job that runs once at a time, or again and again. Cancel it. See its past runs. Repeat a failed run.

**Quality:** a due job starts within 5 seconds. No job is lost when a machine dies. One slow customer does not delay the others.

**Ask this:** "May a job run twice in a rare case?" The honest answer is that it must be allowed. A worker can do the work and die before it reports. So the promise is **at least once**, and the jobs must be **idempotent**: a second run changes nothing.

## Estimate
Assume 10 million jobs, and each runs about once a day.

```
Average:       10,000,000 / 86,400            = about 116 runs per second
Peak:          people choose 09:00. If 10% do: 1,000,000 runs due in one second
Started in 5 s: 1,000,000 / 5                 = 200,000 per second
Running now:   116 x 30 s per run             = about 3,500 at the same time on average
History:       10M runs x 200 bytes           = 2 GB per day, keep 30 days = 60 GB
```

The average is easy. **The full hour is the problem.** Say so, and offer the cheap answer first: ask the customer for a time window ("between 09:00 and 09:10"), or add a small fixed delay for each job. One million runs over 10 minutes are only 1,700 per second.

## API and data
```
POST   /jobs            {"task": "send_report", "args": {...}, "cron": "0 9 * * *", "zone": "Europe/Berlin"}
DELETE /jobs/42
GET    /jobs/42/runs    -> [{"run_at": "...", "state": "DONE", "attempt": 1}]
```

```sql
jobs(id PK, owner_id, task, args, cron, zone, next_run_at, enabled)     INDEX (next_run_at) WHERE enabled
runs(job_id, run_at, state, attempt, lease_until, error)                PRIMARY KEY (job_id, run_at)
```

The two tables answer two questions. `jobs` says **when is it due next**. `runs` says **what happened to one planned run**. The key `(job_id, run_at)` is the most important line of the design: one planned time can exist only once, even if two schedulers try to create it.

## Architecture
```graph
node Client 0 0 user
node Job API 1 0
node Jobs DB 2 0 store
node Scheduler 3 0
node Queue 3 1 queue
node Worker 2 1
node Dead letters 3 2 queue
node Outside service 1 1
Client -> Job API: create
Job API -> Jobs DB: save
Scheduler -> Jobs DB: what is due?
Scheduler -> Queue: job and time
Queue -> Worker
Worker -> Jobs DB: claim, renew, finish
Worker -> Outside service: do the work
Queue --> Dead letters: after 5 tries
```

Scheduler and workers are separate on purpose. The scheduler only decides that something is due, which takes a millisecond. The work can take an hour. If one program did both, one long job would make all others late.

## The critical path, step by step
**Step 1. Find what is due.** Several schedulers run at the same time. Each one runs this transaction once per second. If it got a full batch of 500, there is probably more, so it runs again at once and sleeps only after a smaller batch:

```sql
BEGIN;
WITH due AS (
  SELECT id, next_run_at, every FROM jobs
  WHERE enabled AND next_run_at <= now()
  ORDER BY next_run_at LIMIT 500
  FOR UPDATE SKIP LOCKED),              -- another scheduler has these rows: take different ones
new_runs AS (
  INSERT INTO runs (job_id, run_at) SELECT id, next_run_at FROM due
  ON CONFLICT DO NOTHING)
UPDATE jobs SET next_run_at = due.next_run_at + due.every    -- NULL for a job that runs once
FROM due WHERE jobs.id = due.id;
COMMIT;
```

`every` stands for a simple interval here. With a cron rule, the program calculates the next time. The new run and the new `next_run_at` are saved together. A crash in the middle leaves both undone, and another scheduler takes the job.

**Step 2. Put the runs in the queue.** This happens after the commit, so a crash can come between the two. That is why the run is saved with the state `DUE`: a second loop looks for runs that are `DUE` for more than some seconds, or `RUNNING` with an ended lease, and sends them again. This is the **outbox** idea. If `attempt` is already 5, the loop marks the run `FAILED` and puts it in the dead letters instead. The queue cannot count this, because each time it is a new message.

**Step 3. Claim the run.** The queue can deliver a message twice. So the worker asks the database for permission:

```sql
UPDATE runs SET state = 'RUNNING', attempt = attempt + 1, lease_until = now() + interval '60 seconds'
WHERE job_id = 1 AND run_at = $1
  AND (state = 'DUE' OR (state = 'RUNNING' AND lease_until < now()))
RETURNING attempt;                      -- no row: somebody else has it, throw the message away
```

**Step 4. Work and renew.** A **lease** is a lock that ends by itself. The worker extends it every 20 seconds while it works, with the same check on `attempt` as in step 5. If it cannot extend it, it must stop.

**Step 5. Finish, but only if the run is still yours.**

```sql
UPDATE runs SET state = 'DONE' WHERE job_id = 1 AND run_at = $1 AND state = 'RUNNING' AND attempt = 1;
```

```timeline
unit s
Worker A: 0-20 attempt 1; 20-75! frozen (long pause); 75-85! wants to finish
Lease: 0-60 belongs to A; 60-61! ended; 61-90 belongs to B
Worker B: 61-90 attempt 2
```

Worker A wakes up at second 75 and believes that it still owns the run. Its last `UPDATE` asks for `attempt = 1`, but the row says 2, so zero rows change. In a test on PostgreSQL the second claim, the claim after the lease ended and the late finish gave exactly this: no row, attempt 2, no row. The growing number is called a **fencing token**.

It protects your own table only. If the job calls an outside service, send `job_id` plus `run_at` as the idempotency key.

## Time zones: 02:30 does not always exist
"Every day at 02:30 in Berlin" is a rule on the wall clock. Store the rule and the zone name, calculate the next time in that zone, and store the result in UTC.

```python
from datetime import date, datetime, time, timezone
from zoneinfo import ZoneInfo

def run(day, at, zone):                       # calculate in the user's zone, store UTC
    return datetime.combine(day, at, ZoneInfo(zone)).astimezone(timezone.utc)

for day in (date(2027, 3, 27), date(2027, 3, 28), date(2027, 10, 31)):
    utc = run(day, time(2, 30), "Europe/Berlin")
    print(utc.astimezone(ZoneInfo("Europe/Berlin")).strftime("%Y-%m-%d %H:%M"), utc.strftime("%H:%M UTC"))
# 2027-03-27 02:30 01:30 UTC
# 2027-03-28 03:30 01:30 UTC    02:30 does not exist on this day
# 2027-10-31 02:30 00:30 UTC    02:30 exists twice, Python takes the first (fold=0)
```

```java
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;

public class DailyAt {
    static ZonedDateTime run(LocalDate day, LocalTime at, String zone) {
        return ZonedDateTime.of(day, at, ZoneId.of(zone));       // calculate in the user's zone, store the instant
    }
    public static void main(String[] args) {
        LocalTime at = LocalTime.of(2, 30);
        for (String d : new String[] {"2027-03-27", "2027-03-28", "2027-10-31"}) {
            ZonedDateTime t = run(LocalDate.parse(d), at, "Europe/Berlin");
            System.out.println(t.toLocalDateTime() + "  " + t.toInstant());
        }
        // 2027-03-27T02:30  2027-03-27T01:30:00Z
        // 2027-03-28T03:30  2027-03-28T01:30:00Z   02:30 does not exist on this day
        // 2027-10-31T02:30  2027-10-31T00:30:00Z   02:30 exists twice, Java takes the first
    }
}
```

Adding 24 hours to the last run is the usual bug. After the clock change the report comes one hour early or late for half a year.

## Failures at each arrow
| Arrow | What fails | What the design does |
|---|---|---|
| Client to API | Timeout, client sends again | Idempotency key, so one job is created |
| Scheduler to DB | Scheduler dies in the transaction | Rollback, the locks are free, another one continues |
| Scheduler to queue | Dies after commit, before sending | The loop finds old `DUE` runs and sends them |
| Queue to worker | Message arrives twice | The claim changes a row only once |
| Worker | Dies in the middle | The lease ends, the loop sends the run again, the next claim is attempt 2 |
| Worker to service | Always an error | Keep the run `RUNNING` and set `lease_until` to the time of the next try, with the check on `attempt`. Wait longer each time. After 5 attempts, **dead letters** and an alert |
| Whole system | Was down from 08:00 to 12:00 | A rule per job: run all missed times, only the last one, or none |

The last row is the one that candidates forget. An hourly cleanup needs one run after the pause. An hourly invoice needs all four.

## Scaling steps
1. **One database, two schedulers.** Enough for some thousand runs per second.
2. **Shard by job ID.** Each shard has its own table and schedulers. Every query already contains the job ID or works per shard.
3. **Prepare the peak.** Create the runs for 09:00 a few minutes early, and load them in the queue with a delay. At 09:00 only the workers are busy.
4. **Queues per class.** Short jobs, long jobs and big customers get their own queue and workers, so a customer with 100,000 jobs waits for itself only.

## Follow-up questions
**"Why not one leader that keeps all timers in memory?"** It works and is fast. But a new leader must load all timers first, and you need a safe election. `SKIP LOCKED` lets all schedulers work and needs no leader. For delays below a second, a leader per shard with a timer in memory is better.

**"Can you give me exactly once?"** Not for the work itself. You can have one row per planned time and one accepted result. The effect outside needs an idempotent receiver.

**"Job B must run after job A."** Then it is a workflow. Keep a table of dependencies, and make B due when the last one it waits for is `DONE`. Tools such as Airflow and Temporal do this.

**"How do you know that it is healthy?"** Measure the **delay**: start time minus planned time. The queue length alone does not say whether anybody is late. A nightly job that did not run makes no error, so alert when an expected run is missing.

A scheduler inside **one process**, with threads and a heap, is a different question. It is solved in "Coding round, a job scheduler in modern Java, and when to choose Java" in the topic Java and the JVM.

```real
Where: A clinic system sends reminders the day before an appointment, creates invoices at night and deletes old files every hour. All of it began as cron lines on one server.
Problem: The server was replaced, and nobody copied the cron lines. No program failed, so no alert came. After nine days a doctor asks why so many patients do not appear.
Fix: Keep the jobs in a database, not on a machine. Alert on a missing run: "reminders: no DONE since 24 hours".
Problem: A second server was added for safety, with the same cron lines. Every patient now gets two reminders.
Fix: One row per job and planned time with a unique key, and a claim before the work.
Story: Dropbox described its scheduler for asynchronous tasks: 9,000 tasks scheduled per second for 28 teams, a promise that 95% start within five seconds of their time, and execution at least once. A worker stops itself after three failed heartbeats in a row, so that the same task does not run twice at once. | https://dropbox.tech/infrastructure/asynchronous-task-scheduling-at-dropbox
```

@@lesson Collaborative document editor
Several people type in one document at the same moment, and all of them must end with the same text. "Design Google Docs" sounds like a storage question. The real question is what happens to two edits that were made without knowing each other.

## Requirements
**Must do:** open a document, type together, see the cursors of others, work through a short loss of connection, and look at old versions.

**Quality:** your own key appears at once. Others see it in less than half a second. All copies become equal (**convergence**). A confirmed edit is not lost.

**Leave out, and say so:** comments, printing, spreadsheets.

**Ask this:** "How many people edit one document at the same time?" The answer decides the design. Assume up to 100 editors, and any number of readers.

## Estimate
Assume 5 million documents open at the peak, with 2 active editors each.

```
Connections:    5M x 2                        = 10 million open WebSockets
                100,000 per server            = 100 servers
Edits:          keys are collected for 200 ms, an active editor sends about 1 message per second
                10M messages per second in, and about the same out (one other person)
Per document:   100 editors x 1 per second    = 100 edits per second, each sent to 99 others
                                              = about 10,000 messages per second
Log:            100 bytes per edit, 10M per s = 1 GB per second at the peak
```

Two results. The total is large, but **one document is small**: 100 edits per second fit on one CPU core. So one process can own one document. And the log of single edits is too big to keep for ever, so it must be packed into snapshots.

## Why saving the whole text fails
Asha and Ben both see `cat`. Asha writes `s` at the front. At the same moment Ben deletes the `t` at position 2.

```cells
Both see: c, a, t
Asha adds s at 0: *s, c, a, t
Ben means: c, a, *t
Ben's "delete 2" on Asha's text: s, c, *a, t
```

If each one saved the whole text, the last save would erase the other person's work. If each one sends only the change, positions are wrong: "delete 2" now removes the `a`. There are two families of answers.

| | Operational transformation (OT) | CRDT |
|---|---|---|
| Idea | Correct the position of an edit for edits that came before it | Give every letter a permanent ID, never use positions |
| Needs a central server | In the common form yes, it decides the order | No, copies can merge in any order |
| Cost | Difficult rules, more for each new kind of edit | Extra data per letter, marks for deleted letters |
| Good for | An online editor with a server | Offline first, peer to peer |

CRDTs are explained in "Many writers: conflicts, quorums and CRDTs" in the topic Distributed Systems. Here is OT for single letters:

```python
from dataclasses import dataclass, replace

@dataclass(frozen=True)
class Op:
    kind: str                # "ins", "del" or "none"
    pos: int
    ch: str = ""
    user: int = 0            # breaks a tie: same position, same moment

def apply(text, op):
    if op.kind == "ins": return text[:op.pos] + op.ch + text[op.pos:]
    if op.kind == "del": return text[:op.pos] + text[op.pos + 1:]
    return text

def transform(op, done):     # change op so that it is right after done was applied
    if op.kind == "none" or done.kind == "none": return op
    if done.kind == "ins":
        before = done.pos < op.pos or (done.pos == op.pos and (op.kind == "del" or done.user < op.user))
        return replace(op, pos=op.pos + 1) if before else op
    if done.pos < op.pos: return replace(op, pos=op.pos - 1)
    if done.pos == op.pos and op.kind == "del": return replace(op, kind="none")   # already deleted
    return op

text = "cat"
asha, ben = Op("ins", 0, "s", user=1), Op("del", 2, user=2)      # both saw "cat"
print(apply(apply(text, asha), ben))                             # sct   wrong: Ben wanted to delete "t"
print(apply(apply(text, asha), transform(ben, asha)))            # sca
print(apply(apply(text, ben), transform(asha, ben)))             # sca   the other order, same text
```

```java
public class Ot {
    enum Kind { INS, DEL, NONE }
    record Op(Kind kind, int pos, char ch, int user) {             // user breaks a tie
        Op at(int p) { return new Op(kind, p, ch, user); }
    }

    static String apply(String s, Op op) {
        return switch (op.kind()) {
            case INS -> s.substring(0, op.pos()) + op.ch() + s.substring(op.pos());
            case DEL -> s.substring(0, op.pos()) + s.substring(op.pos() + 1);
            case NONE -> s;
        };
    }

    static Op transform(Op op, Op done) {                          // op, corrected for done
        if (op.kind() == Kind.NONE || done.kind() == Kind.NONE) return op;
        if (done.kind() == Kind.INS) {
            boolean before = done.pos() < op.pos() || (done.pos() == op.pos()
                && (op.kind() == Kind.DEL || done.user() < op.user()));
            return before ? op.at(op.pos() + 1) : op;
        }
        if (done.pos() < op.pos()) return op.at(op.pos() - 1);
        if (done.pos() == op.pos() && op.kind() == Kind.DEL)
            return new Op(Kind.NONE, 0, ' ', op.user());           // already deleted
        return op;
    }

    public static void main(String[] args) {
        Op asha = new Op(Kind.INS, 0, 's', 1), ben = new Op(Kind.DEL, 2, ' ', 2);     // both saw "cat"
        System.out.println(apply(apply("cat", asha), ben));                    // sct, wrong
        System.out.println(apply(apply("cat", asha), transform(ben, asha)));   // sca
        System.out.println(apply(apply("cat", ben), transform(asha, ben)));    // sca
    }
}
```

Read `transform` slowly. It has four ideas: an insert before me moves me right, a delete before me moves me left, two deletes of the same letter count once, and two inserts at the same place need a fixed rule for who comes first. The test tried all 59 pairs of single edits on three short texts, and both orders always gave the same result.

In a real project you use a library, such as Yjs or Automerge for CRDTs, or ShareDB for OT. In the interview, show the idea for insert and delete, and say that bold text, tables and undo make it much harder.

## API and data
```
WebSocket  /docs/42?from=1180        "I have everything up to revision 1180"
  client -> {"base": 1180, "id": "asha-77", "ops": [{"ins": 0, "text": "s"}]}
  server -> {"ack": "asha-77", "rev": 1182}          to Asha
  server -> {"rev": 1182, "ops": [...], "by": 1, "id": "asha-77"}     to all others

operations(doc_id, rev, user_id, op_id, ops, at)     PK (doc_id, rev), UNIQUE (doc_id, op_id)
snapshots(doc_id, rev, storage_key)                  PK (doc_id, rev)
documents(id PK, owner_id, title)      permissions(doc_id, user_id, role)
```

The **revision** is a counter per document. The primary key `(doc_id, rev)` means that two servers cannot both write revision 1182.

## Architecture
```graph
node Asha 0 0 user
node Ben 0 1 user
node Gateway 1 0
node Document server 2 0
node Op log 3 0 store
node Lease store 2 1 store
node Snapshots 3 1 store
Asha -> Gateway: WebSocket
Ben -> Gateway
Gateway -> Document server: by doc ID
Document server -> Op log: append, then ack
Document server -> Lease store: I own doc 42
Document server --> Snapshots: every 500 edits
```

All people of one document must reach the **same** document server, because it decides the order. The gateway finds it by document ID.

## The critical path: one letter
```seq
Asha -> Asha: show the letter at once
Asha -> Server: edit, based on revision 1180
Server -> Server: 1181 came from Ben: transform
Server -> Log: append as revision 1182
Log -> Server: stored
Server -> Asha: ack 1182
Server -> Ben: edit 1182
Ben -> Ben: transform against own unsent keys
```

1. Asha's screen changes before any network call. That is **optimistic**: it may need a correction later.
2. The client has at most **one** message on the way. New keys wait and are sent together after the ack. This keeps the calculation simple, and it also makes fewer messages.
3. The server transforms the edit against everything after revision 1180, gives it the next number and stores it.
4. Only then come the ack and the messages to the others. If the server sent first and stored later, Ben could see a letter that a crash removes again.

Cursors go the same way but are **never stored**. A lost cursor position repairs itself with the next one.

## Failures at each arrow
| Arrow | What fails | What the design does |
|---|---|---|
| Client to server | Connection lost before the ack | Client connects with its last revision, gets the missing edits, and sends its edit again with the same `op_id`. If its own ID is among the missing edits, it was already stored, so it must not apply it twice |
| Same edit arrives twice | The first one was stored | The unique `op_id` finds it, the server answers with the old revision |
| Document server | It dies | The lease ends, another server loads the snapshot and the edits after it |
| Two servers own one document | The old one had a long pause | Its append for a used `rev` fails, so it stops and gives the document up |
| Server to log | Log is slow or down | No ack. The client shows "saving...", keeps the edits, and typing continues |
| Client was offline for a day | Hundreds of old edits | Merge them, and show the user what changed. The text is equal everywhere, but it may not make sense |

The last sentence is important. OT and CRDTs promise the **same** text for all, not a **good** text. If two people rewrite one sentence offline, the result has parts of both.

## Snapshots and history
To open a document, load the newest snapshot and apply the edits after it. With a snapshot every 500 edits, this is one file and at most 499 small rows. Old edits can be packed: keep every edit for some days, then one version per hour.

## Scaling steps
1. **One server, one database.** Works for a company tool.
2. **Many document servers.** Split by document ID. Documents share nothing, so this grows easily.
3. **A very popular document.** Editors stay on the document server. Thousands of readers get the changes from separate fan-out servers, collected once per second.
4. **Several regions.** A document lives in one region. Far editors have a slower ack, but their own keys still appear at once.

## Follow-up questions
**"Why not lock a paragraph?"** It is simple and correct, and some tools do it. But a person who opens a paragraph and goes to lunch blocks the others.

**"OT or CRDT?"** With a server that everybody reaches, OT or a simpler server order is enough. If people work offline for long or without a server, take a CRDT library.

**"How does undo work?"** It undoes **your** last edit, not the last edit of the document. So the client creates the opposite edit and transforms it like any other.

**"Somebody loses access while the document is open."** The document server checks the role for each edit, and closes the connection when a permission change arrives.

```real
Where: A company builds a wiki with a shared editor for its support team. The first version saves the whole page every three seconds.
Problem: Two people edit different paragraphs. Every three seconds one of them loses a sentence, because the last save wins.
Fix: As a first step, send the version with each save and refuse an old one. For real common typing, use an editor library with OT or a CRDT and send changes only.
Problem: A deploy restarts the document servers. All clients connect again in the same second, and each one loads the full document.
Fix: Let clients wait a random time before they connect again, send only the edits since their revision, and restart the servers in small groups.
Story: Figma has one process per document and does not use OT. For two changes of the same property, the last value that reaches the server wins. The state was in memory with a checkpoint every 30 to 60 seconds, so a crash could lose up to a minute. A log written every 0.5 seconds changed that: 95% of edits are saved within 600 ms. | https://www.figma.com/blog/making-multiplayer-more-reliable/
```

@@lesson Ad click counting: streaming numbers that people pay for
An advertiser pays for each click. The system counts clicks per ad and per minute, shows them on a dashboard, and later makes an invoice from them. The question is popular because it contains one conflict: the dashboard must be **fast**, the invoice must be **right**.

## Requirements
**Must do:** record a click and send the user on to the advertiser's page. Show clicks per ad for any time range, per minute. Give the billing system a final count per day.

**Quality:** the redirect takes less than 100 ms. The dashboard is at most about one minute behind. A click is never counted twice in the invoice, and a lost click is lost money.

**Ask this:** "Do we also detect fraud?" Usually the answer is no, but the raw clicks must be kept so that another team can.

## Estimate
```
Clicks:        1 billion per day / 86,400      = about 11,600 per second
Peak:          x 5                             = about 58,000 per second
Raw size:      1 billion x 200 bytes           = 200 GB per day, about 6 TB for 30 days
Rows:          2M ads, about 100 different minutes with a click per ad and day
                                               = 200 million rows per day
Hot ad:        a big sports final, one ad gets 20% of the peak = 11,600 per second on one key
```

58,000 writes per second is work for a log such as Kafka, not for `UPDATE ads SET clicks = clicks + 1`. And one row that gets 11,600 updates per second would be impossible, because all of them wait for the same lock.

## API and data
```
GET /click?ad=7&imp=9f3c&sig=...&at=1799571658   -> 302 to the advertiser's page
GET /ads/7/clicks?from=...&to=...&per=minute

Event in the log:  {click_id, ad_id, user_hash, clicked_at, country}
clicks_per_minute(ad_id, minute, shard, clicks)      PK (ad_id, minute, shard)
```

`imp` is the **impression ID**: one number for one showing of the ad. The server that shows the ad creates it and signs it. It is the `click_id` too. If the user clicks three times, or the browser repeats the request, the invoice contains one click. And nobody can invent clicks without a valid signature. `at` is the time of the click on the phone's clock. The page adds it when the user clicks, so the signature does not cover it.

> Do not send a `301`. It is a permanent redirect that a browser may keep, and then the next click never reaches you. `302` is asked again each time.

## Architecture
```graph
node Browser 0 0 user
node Click service 1 0
node Click log 2 0 queue
node Stream job 3 0
node Raw files 2 1 store
node Nightly job 3 1
node Counts DB 4 0 store
node Billing 4 1
node Dashboard 5 0 user
Browser -> Click service: click
Click service -> Click log: event
Click log -> Stream job
Stream job -> Counts DB: per minute
Click log -> Raw files: copy
Raw files -> Nightly job: exact count
Nightly job -> Billing: final
Nightly job -> Counts DB: correct
Dashboard -> Counts DB: read
```

There are two paths. The upper path is quick and nearly right. The lower one reads **all** raw clicks of the day again and is right. The invoice uses only the lower one. If the two differ by more than, say, 0.1%, somebody gets an alert.

## The critical path: from click to number
1. The click service checks the signature. This needs no database.
2. It writes the event to the log and waits until several copies exist. This takes some milliseconds.
3. It answers with the redirect.
4. The stream job reads the event, removes repeats, and adds one to the window of that minute.
5. When the window is complete, the job writes one row per ad and minute.

**What if step 2 fails?** The user must still reach the advertiser. So write the event to a file on the local disk, redirect, and send the file later. Say what this costs: a machine whose disk dies loses these few clicks.

## Windows, late events and the watermark
A phone clicks at 09:00:58 and has no network for ten seconds. The event arrives in the next minute. Counting by arrival time puts it in the wrong minute, so count by **event time**: when it happened. This time comes from the phone, and its clock can be wrong. One click "from next year" would push the watermark (explained next) far ahead and close every window. So if `at` is later than the clock of the click service, or before the ad was shown (the signed link says when), the service uses its own time.

But when is the minute 09:00 finished? Nobody knows for sure. A **watermark** is a guess: "I believe that everything up to time T has arrived." Here T is the newest event time minus 30 seconds.

```timeline
unit s
Window 1: 0-60 open; 60-90 waits for late clicks; 90-92! closed
Window 2: 60-120 open; 120-150 waits
Clicks: 10-12 a; 50-52 b; 65-67 c; 95-97 e
Late: 58-68 d, counted; 30-100! f, too late
```

```python
from collections import defaultdict

class ClickCounter:
    def __init__(self, size=60, late=30):
        self.size, self.late = size, late          # window length, extra waiting time, in seconds
        self.counts, self.seen = defaultdict(int), defaultdict(set)   # both per window
        self.watermark, self.closed, self.too_late = 0, {}, 0

    def add(self, click_id, ad, at):               # at: when the user clicked, not when it arrived
        start = at - at % self.size
        if start + self.size <= self.watermark:    # this window is already closed
            self.too_late += 1                     # keep it for the nightly recount
            return
        if click_id in self.seen[start]: return    # the same click again
        self.seen[start].add(click_id)
        self.counts[start, ad] += 1
        self.watermark = max(self.watermark, at - self.late)
        for w in sorted(w for w in self.seen if w + self.size <= self.watermark):
            del self.seen[w]                       # memory is free again
            for key in [k for k in self.counts if k[0] == w]:
                self.closed[key] = self.counts.pop(key)

c = ClickCounter()
for click in [("a", 7, 10), ("b", 7, 50), ("a", 7, 10), ("c", 7, 65), ("d", 7, 58), ("e", 7, 95), ("f", 7, 30)]:
    c.add(*click)
print(c.closed, dict(c.counts), c.too_late)        # {(0, 7): 3} {(60, 7): 2} 1
```

```java
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

public class ClickCounter {
    record Click(String id, int ad, long at) {}            // at: when the user clicked
    private static final class Window {
        final Set<String> seen = new HashSet<>();
        final Map<Integer, Long> counts = new HashMap<>();
    }

    private final long size, late;                         // window length, extra waiting time, in seconds
    private final TreeMap<Long, Window> open = new TreeMap<>();
    final Map<Long, Map<Integer, Long>> closed = new TreeMap<>();
    long watermark = 0, tooLate = 0;

    ClickCounter(long size, long late) { this.size = size; this.late = late; }

    void add(Click c) {
        long start = c.at() - c.at() % size;
        if (start + size <= watermark) { tooLate++; return; }          // closed: keep it for the nightly recount
        Window w = open.computeIfAbsent(start, k -> new Window());
        if (!w.seen.add(c.id())) return;                               // the same click again
        w.counts.merge(c.ad(), 1L, Long::sum);
        watermark = Math.max(watermark, c.at() - late);
        while (!open.isEmpty() && open.firstKey() + size <= watermark) {
            var done = open.pollFirstEntry();                          // memory is free again
            closed.put(done.getKey(), done.getValue().counts);
        }
    }

    public static void main(String[] args) {
        var c = new ClickCounter(60, 30);
        List.of(new Click("a", 7, 10), new Click("b", 7, 50), new Click("a", 7, 10), new Click("c", 7, 65),
                new Click("d", 7, 58), new Click("e", 7, 95), new Click("f", 7, 30)).forEach(c::add);
        System.out.println(c.closed + " " + c.open.get(60L).counts + " " + c.tooLate);   // {0={7=3}} {7=2} 1
    }
}
```

Follow the output. Click `a` came twice and counts once. Click `d` arrived after `c` but belongs to the first minute and is still accepted. Click `e` at second 95 moves the watermark to 65, so the first window closes with 3. Click `f` comes after that. It is not in the fast number, but it is in the raw files, so the nightly job counts it.

A longer wait gives a more complete number and a later one. In real systems a stream processor such as Flink does this work. You should still be able to explain it.

**What this version does not catch.** It forgets the seen IDs when their window closes. An event that is **read again** from the log has the same `clicked_at`, so it falls into the same window or is too late. But a user who clicks the same ad again three minutes later makes a new event with a new time and the old click ID. The quick path counts it a second time. There are two answers, and you can use both:

- Keep the seen IDs for longer than the window, for example one hour. That needs memory: 11,600 per second x 3,600 x 50 bytes = about 2 GB, split over the workers.
- Let the nightly job remove the rest, because it sees each click ID of the whole day. It must also load the IDs of the day before, or a repeat after midnight is on two invoices. The invoice is right, and the dashboard is a little too high until then.

The signed link also carries the time of the impression. The click service does not count a link that is older than, say, one day, so a repeat cannot come weeks later.

## Do not count twice after a crash
The stream job keeps counts in memory. If it dies, a new one must continue without a gap and without repeats.

- The job saves its state and its position in the log **together**, for example every minute. This is a **checkpoint**.
- After a crash it loads the checkpoint and reads the log again from that position. The same events give the same counts.
- The write to the database must survive a repeat. So write the **total**, never "plus 120":

```sql
INSERT INTO clicks_per_minute (ad_id, minute, shard, clicks) VALUES (7, '2027-01-10 09:00+00', 0, 120)
ON CONFLICT (ad_id, minute, shard) DO UPDATE SET clicks = EXCLUDED.clicks;     -- a repeat changes nothing
```

More about this is in "Idempotency and the truth about "exactly once"" in the topic Distributed Systems.

## The hot ad
The log is split by ad ID, so that one worker sees all clicks of one ad. With the sports final, one partition gets 11,600 events per second extra and falls behind, while others have nothing to do.

**Answer:** split the hot key. Send its clicks to partition `ad 7, part 0` to `ad 7, part 9`, chosen by a hash of the click ID. Then the same click always reaches the same worker, so removing repeats still works. Each part writes its own row, and the reader adds them. That is why the table has the column `shard`.

## Failures at each arrow
| Arrow | What fails | What the design does |
|---|---|---|
| Browser to service | User clicks twice, request repeated | Same impression ID. In the same minute the stream job drops it, later ones are removed by the nightly job |
| Service to log | Log not reachable | Local file, redirect anyway, send later |
| Log to stream job | Job dies | Checkpoint, read again |
| Stream job to DB | Timeout, unknown result | Write the same total again |
| Stream job is slow | Dashboard is behind | Show "data until 09:41" on the page, add workers |
| Bug in the counting | Wrong numbers for two days | Fix it, read the raw files again, replace **all** rows of the minute, every `shard` |

## Scaling steps
1. **Small:** insert each click into one table, and count with a query every minute. Enough for some hundred clicks per second.
2. **A log plus one stream job.** The service no longer waits for the database.
3. **More partitions**, and a column database for the counts, because the dashboard adds up many rows of few columns.
4. **Smaller old data:** minutes for 30 days, then hours, then days.

## Follow-up questions
**"Why keep raw clicks if you have the counts?"** To repair mistakes, to answer new questions and to prove an invoice. Counts cannot be turned back into clicks.

**"Can the stream job alone be exact?"** Inside the job yes, with checkpoints and safe writes. Clicks that come after the window closed are still missing, so the second count stays useful.

**"How many different users clicked?"** You cannot add up unique users of minutes, because one person can be in several. Store a small sketch such as HyperLogLog per minute. Sketches can be merged.

```real
Where: A price comparison site is paid by shops for each click. A small stream job counts them, and invoices go out once a month.
Problem: The job crashed and started again. It read 20 minutes of events twice and did "clicks = clicks + n". One shop counts its own visitors and refuses to pay.
Fix: Write totals per minute with a key, not additions. Make the invoice from the raw events, with each click ID once.
Problem: Every night at midnight, a few hundred clicks land on the wrong day, because the job used the time of arrival.
Fix: Use the time of the click, with one time zone fixed in the contract. Wait some hours before the day is closed.
Story: Uber described its system for ad events: windows of one minute, a checkpoint every two minutes, and a unique ID on each result, which the stores behind it use to remove repeats. It processes hundreds of millions of ad events per week. | https://www.uber.com/blog/real-time-exactly-once-ad-event-processing/
```

@@lesson Online judge: running code from strangers
A user writes a program in the browser, presses "Submit", and gets "Accepted" or "Wrong answer". The database part is small. The interesting part is that you invite thousands of strangers to run programs on **your** machines. Some of them will try to break out.

## Requirements
**Must do:** show a problem, submit code in Python, Java or C++, run it against 20 to 100 hidden tests, show the verdict. Run contests with a ranking.

**Quality:** a verdict within about 5 seconds. A result is fair: the same program gets the same verdict on Monday and in a busy contest. No submission can read the hidden tests, other users' code or our network.

**Leave out, and say so:** the editor, comments, cheating by copying.

## Estimate
Assume a contest with 50,000 people, 4 problems, 90 minutes.

```
Submissions:      50,000 x 10                    = 500,000 in 5,400 s = about 93 per second
Peak:             x 5 in the last minutes        = about 460 per second
Work for one:     compile 1 s + 30 tests x 0.1 s = about 4 CPU seconds
Cores at peak:    460 x 4                        = 1,840 cores, one program per core
On a normal day:  5 per second x 4               = 20 cores
```

The difference between 1,840 and 20 is the design problem. You cannot hold 1,840 cores all year. So put submissions in a **queue**, start machines before a known contest, and accept that the queue grows for some minutes.

## API and data
```
POST /submissions   {"problem": 12, "lang": "cpp", "code": "..."}, Idempotency-Key   -> 202 {"id": 991}
GET  /submissions/991                      -> {"state": "RUNNING", "passed": 14, "of": 30}

submissions(id PK, user_id, problem_id, contest_id, lang, code_key, state, attempt, lease_until, verdict, cpu_ms, memory_kb, tests_version, created_at)
problems(id PK, title, cpu_limit_ms, memory_limit_mb, tests_version)
test files:  object storage, tests/12/v3/01.in and 01.out
```

`202` means "accepted, not finished". The page asks again every second, or gets the result over a WebSocket. `tests_version` matters: when a wrong test is repaired, you know which submissions must run again.

## Architecture
```graph
node User 0 0 user
node API 1 0
node Submissions DB 1 1 store
node Queue 2 0 queue
node Judge worker 3 0
node Sandbox 4 0 bad
node Test files 3 1 store
node Ranking 2 1
User -> API: code
API -> Submissions DB: save
API -> Queue: submission ID
Queue -> Judge worker
Judge worker -> Test files: read, cached
Judge worker -> Sandbox: code and one input
Ranking -> Submissions DB: accepted ones
```

The red box is the only place where foreign code runs. It has **no network, no passwords and no expected answers**. It gets one input and gives back one output. The comparison happens outside, in the worker.

## The critical path, step by step
1. The API saves the submission as `QUEUED` and answers at once. A background loop sends rows that are saved but not in the queue, and `RUNNING` rows with an ended lease.
2. A worker takes the message and marks the submission as `RUNNING` with a lease, as in the lesson on the job scheduler.
3. It compiles the code **inside** a sandbox. A compiler is attacked too: a few lines of C++ templates can use all the memory.
4. For each test it starts a clean sandbox, gives the input, and watches time, memory and output size.
5. It compares the output, stops at the first failure, and writes the verdict.
6. The sandbox is thrown away. The next submission never sees files of the last one.

## Limits: one small judge
Linux can limit a process before it starts. This program does the core of the work, and it was run on Linux:

```python
import resource, signal, subprocess, tempfile       # Linux only

MB = 1024 * 1024

def limits():                                       # runs in the child, just before the program starts
    resource.setrlimit(resource.RLIMIT_CPU, (2, 3))             # seconds of CPU time
    resource.setrlimit(resource.RLIMIT_AS, (256 * MB,) * 2)     # memory addresses
    resource.setrlimit(resource.RLIMIT_FSIZE, (1 * MB,) * 2)    # size of a written file, also of the output

def run(cmd, given, expected):
    with tempfile.TemporaryFile() as out:
        try:
            p = subprocess.run(cmd, input=given.encode(), stdout=out, stderr=subprocess.DEVNULL,
                               timeout=5, preexec_fn=limits)    # 5 s on the wall clock
        except subprocess.TimeoutExpired:
            return "TIME LIMIT (sleeping)"
        if p.returncode == -signal.SIGXCPU: return "TIME LIMIT"
        if p.returncode == -signal.SIGXFSZ: return "OUTPUT LIMIT"
        if p.returncode != 0: return "RUNTIME ERROR"
        out.seek(0)
        ok = out.read().decode(errors="replace").split() == expected.split()
        return "ACCEPTED" if ok else "WRONG ANSWER"

for code in ("print(int(input()) * 2)", "print(5)", "while True: pass", "import time; time.sleep(9)",
             "x = 'a' * 10**9", "import os\nwhile True: os.write(1, b'x' * 9999)"):
    print(run(["python3", "-I", "-c", code], "21", "42"), "|", code.splitlines()[-1])
```

```cpp
#include <csignal>
#include <cstdio>
#include <sys/resource.h>
#include <sys/wait.h>
#include <unistd.h>

static void limit(int what, rlim_t soft, rlim_t hard) {
    rlimit r{soft, hard};
    if (setrlimit(what, &r) != 0) _exit(126);
}

// Starts argv in a limited child and returns a verdict. Linux only.
const char* run(char* const argv[]) {
    pid_t pid = fork();
    if (pid < 0) return "JUDGE ERROR";
    if (pid == 0) {                                     // the child
        limit(RLIMIT_CPU, 2, 3);                        // seconds of CPU time
        limit(RLIMIT_AS, 256u << 20, 256u << 20);       // memory addresses
        limit(RLIMIT_FSIZE, 1u << 20, 1u << 20);        // size of a written file
        execvp(argv[0], argv);
        _exit(127);                                     // the program was not found
    }
    int status = 0;
    pid_t done;
    for (int ms = 0; (done = waitpid(pid, &status, WNOHANG)) == 0; ms += 10) {
        if (ms >= 5000) {                               // wall clock, kept by the parent: the child cannot change it
            kill(pid, SIGKILL);
            waitpid(pid, &status, 0);
            return "TIME LIMIT (sleeping)";
        }
        usleep(10000);
    }
    if (done < 0) return "JUDGE ERROR";
    if (WIFSIGNALED(status)) {
        int s = WTERMSIG(status);
        if (s == SIGXCPU) return "TIME LIMIT";
        if (s == SIGXFSZ) return "OUTPUT LIMIT";
        return "RUNTIME ERROR";
    }
    return WEXITSTATUS(status) == 0 ? "FINISHED" : "RUNTIME ERROR";
}

int main(int argc, char* argv[]) {
    if (argc < 2) return 1;
    std::puts(run(argv + 1));                           // ./judge ./solution < in.txt
}
```

The Python version prints:

```
ACCEPTED | print(int(input()) * 2)
WRONG ANSWER | print(5)
TIME LIMIT | while True: pass
TIME LIMIT (sleeping) | import time; time.sleep(9)
RUNTIME ERROR | x = 'a' * 10**9
RUNTIME ERROR | while True: os.write(1, b'x' * 9999)
```

- **Two clocks are needed.** The CPU limit does not count sleep, so a sleeping program would block the worker for ever. The second limit is on the normal clock, and the judge must keep it, not the program. A timer inside the child, such as `alarm`, can be switched off by the submitted code.
- **Too much memory** looks like a normal crash here. A real judge reads the highest memory use, to say "memory limit" instead.
- **Too much output** is a runtime error in the last line, because Python ignores the signal and raises an exception. A C++ program would be stopped by the signal.
- **These limits are not a sandbox.** The program can still read files, open the network and start other processes, which are not killed with it.

## The sandbox: several walls
| Wall | Stops |
|---|---|
| Own user without rights, read-only files | Reading keys, changing the system |
| Namespaces: own process list, own network without any device | Seeing others, sending data out |
| cgroup: memory, CPU, number of processes | Memory use of all child processes, and `fork` again and again |
| seccomp: short list of allowed system calls | Many attacks on the kernel |
| A small virtual machine, or gVisor | A bug in the shared Linux kernel |
| Separate machines, separate network and account | Damage after everything else failed |

A normal container shares the kernel of the host. For code from strangers, add one of the last two walls, better both. The details are in "Security: what stands between a container and the host" in the topic Docker and Containers.

## Fair times in three languages
- **C++** is compiled once and starts in about a millisecond. Compile with fixed flags, such as `-O2 -std=c++20`, and show them to the users.
- **Java** needs time to start the JVM, and it reserves far more memory addresses than it uses. So the limit `RLIMIT_AS` from above does not fit. Use a cgroup limit and set the heap with `-Xmx`.
- **Python** is often many times slower for loops. Give it a longer limit, and check that a correct Python solution exists for each problem.

Run one program per core. Two programs on one core steal cache and time from each other, and a program at 0.95 of the limit gets a different verdict each time. If a program is just above the limit, run it once more before you say no.

## Failures at each arrow
| Arrow | What fails | What the design does |
|---|---|---|
| User to API | Sends twice | Idempotency key, one submission |
| API to queue | Crash between save and send | Loop finds old `QUEUED` rows |
| Queue to worker | Worker dies while judging | Lease ends, the loop sends it again, another worker starts. Judging twice is harmless |
| Worker to test files | File missing | State "judge error", never "wrong answer". Alert, run again later |
| Sandbox | Does not stop | The worker kills the whole cgroup, then replaces the machine if needed |
| Same code breaks each worker | Poison message | When `attempt` in the row reaches 3, to a separate queue |

"Judge error" as an own state is a good point to mention. The fault of the system must never look like the fault of the user.

## The ranking
The database holds the truth: who solved what and when. For the live list, keep a sorted set in Redis with one number per user made of solved problems and penalty time. If Redis is lost, calculate it again from the submissions. Many contests freeze the public list for the last minutes, which also removes load at the worst time.

## Scaling steps
1. **One machine:** API, database and two workers in small virtual machines.
2. **A queue and a pool of workers,** with one pool per language, because the images differ.
3. **Contest and practice in separate queues,** so that practice waits and the contest does not.
4. **Start workers by the calendar,** 15 minutes before a contest. Growing by queue length is too late for the first wave.
5. **Fast answer first:** run 3 tests at once and show the result, and the rest after that.

## Follow-up questions
**"Why not run the code in the user's browser?"** Good for a "try it" button and free for you. But the user controls the browser, so the verdict cannot be trusted.

**"How do you check answers when several are correct?"** Use a **checker**: a small program per problem that reads input and output and decides. For decimal numbers, compare with a tolerance.

**"Can somebody find the hidden tests?"** Slowly, yes: a program can crash on purpose if the input has a certain form, and the verdict tells one bit. Limit submissions per minute and do not show details of hidden tests.

```real
Where: A company builds its own coding test for applicants. Submissions run in Docker containers on the same server as the web application.
Problem: One applicant's program starts copies of itself without end. The server has no free process numbers, and the site is down for all applicants.
Fix: Set a limit on processes, memory and CPU per container, and move the workers to their own machines.
Problem: A container was started with "--privileged", because a tool inside needed it. With this flag a program can reach the disks of the host.
Fix: Never use this flag for foreign code. Drop all rights, use no network, and put a virtual machine around it.
Story: Judge0, an open-source system for running submitted code, had a flaw rated 10.0 of 10 in 2024. It wrote a file into the sandbox folder without checking for a symbolic link there, so a submission could write to files outside. Because the container ran as privileged, the attacker could go on to the host. Version 1.13.1 repaired it. | https://github.com/judge0/judge0/security/advisories/GHSA-h9g2-45c8-89cf
```

@@quiz
? A URL shortener must record every click. Which redirect fits best?
- 301
+ 302
- 304
- 308
! Browsers may cache permanent redirects and skip your server on later clicks.
? How many codes do 7 Base62 characters give?
- About 78 billion
+ About 3.5 trillion
- About 62 million
- About 420
! 62^7 is about 3.52 × 10^12.
? How should a feed handle an author with 10 million followers?
- Push to all followers during the request
+ Do not push; merge their posts when followers read
- Block new posts
- Email the post
! The hybrid approach avoids millions of writes for one post.
? In a chat system, when should the server acknowledge a message as sent?
- As soon as it arrives
- When the receiver reads it
+ After it is stored durably
- After one minute
! If it acknowledged first and crashed, the message would be lost while the sender believes it was sent.
? Why not order chat messages by the phone's timestamp?
- Timestamps are too large
+ Device clocks can be wrong
- Databases cannot sort times
- WebSocket removes them
! Use a sequence number per conversation assigned by the server.
? What finally prevents two users from buying the same seat?
- A cached seat map
- A longer payment timeout
+ An atomic conditional update in the database
- A CDN
! The condition and change happen together, so only one request succeeds.
? Why use separate queues for OTP and marketing messages?
- Different fonts
+ A large campaign must not delay urgent messages
- Queues hold one message type only
- To avoid storing status
! Priority isolation keeps OTP latency low during bulk sends.
? Why use a Lua script in a Redis rate limiter?
- It is easier to read
- Redis needs it for expiry
+ It makes read, calculate and write one atomic step
- It encrypts the counters
! Otherwise two servers can read the same count and both allow the request.
? Redis fails. How should the limiter on OTP attempts behave?
- Allow everything
+ Fail closed or use a strict local limit
- Switch to polling
- Return 200 with no body
! Failing open would allow brute force guessing. Ordinary endpoints may fail open.
? What does a virtual waiting room protect?
- User passwords
- The CDN cache
+ Booking systems from a sudden rush
- Email reputation
! It admits users at a rate the system can handle.
? In a parking lot design, where should weekend pricing go?
+ In a new pricing class passed to the lot
- In an if statement inside the Spot class, next to fits()
- In a subclass of each vehicle type
- In the ticket's constructor
! Pricing is the part that changes, so it is a strategy. The lot and spots stay the same.
? Two gates try to give away the last free spot. What prevents a double assignment?
- Sorting the spots by size and distance before each search
- Reading the free count again after the update
+ An update that succeeds only if the spot is still free
- Making the ParkingLot class a Singleton
! The check and the change must be one step. A Singleton exists only inside one process.
? Why does an LRU cache use a doubly linked list instead of a singly linked one?
- It uses less memory for each entry in the cache
- It lets the map store fewer keys
+ A node can be removed in O(1) once found
- It keeps the keys in sorted order
! Removing needs the previous node. A double list has that pointer.
? LRU capacity is 2. After put(a), put(b), get(a), put(c), which keys remain?
- a and b
- b and c
+ a and c
- Only c
! get(a) made b the least recently used, so put(c) removed b.
? Why is a shared read lock wrong for get() in a classic LRU cache?
- Reading a hash map is never safe
+ get() changes the order of the list
- Read locks are always slower than write locks
- get() may return a missing key
! Moving the node to the front is a write, so two calls at once could break the list.
? One byte is inserted at the start of a file that uses fixed-size chunks. What happens?
- Only the first chunk changes
- Only the last chunk changes
+ Almost every chunk changes
- No chunk hash changes
! All data shifts by one byte. Content-defined chunking avoids this.
? Two devices edited the same file version offline. What should the server do with the second commit?
+ Reject it as a conflict so the app keeps both copies
- Overwrite the first one, because the second is newer
- Merge the bytes of both files into one new version
- Delete both and ask the user to upload the file again
! The base version no longer matches. Keeping both copies loses no work.
? In HLS adaptive streaming, who normally chooses the quality of the next segment?
- The transcoding worker that made the segments
+ The player on the viewer's device
- The metadata database
- The creator during upload
! The player knows its own download speed and buffer, so it picks the next segment's size.
? 100,000 viewers watch at 3 Mbit/s at the same time. How much traffic is that?
- 30 Gbit/s
+ 300 Gbit/s
- 3 Tbit/s
- 300 Mbit/s
! 100,000 × 3 Mbit/s = 300,000 Mbit/s = 300 Gbit/s.
? 200,000 drivers send a position every 5 seconds. How many writes per second?
- 4,000
+ 40,000
- 200,000
- 1,000,000
! 200,000 / 5 = 40,000.
? Why search the neighbouring geohash cells as well?
- They hold a backup copy of the same drivers
- The Earth's radius is not constant
+ A close driver may be just over the cell border
- Redis cannot read a single cell
! Two points can be a few metres apart and still be in different cells.
? The live driver map in Redis is lost. What is the best plan?
- Restore last night's backup and replay the trips table
- Stop all trips until it is rebuilt
- Read positions from the trips table
+ Start empty and let new position updates refill it
! Positions arrive every few seconds, and an old backup would be wrong anyway.
? A call to the payment provider times out. What does the shop know?
- The payment failed
- The payment succeeded
+ The result is unknown
- The card was rejected
! Ask for the status, or retry with the same idempotency key. A blind retry can charge twice.
? Why copy the product price into the order line?
- To avoid needing a primary key on the order line
+ Later price changes must not alter old orders
- Joins between tables are not possible
- The browser needs it to calculate tax
! An order is a record of what was agreed at that time.
? In a double-entry ledger, what must be true for every transfer?
- It has exactly one entry with a positive amount
+ The amounts of its entries add up to 0
- Its entries belong to accounts of the same type
- Its entries are updated when the balance changes
! Money that leaves one account arrives in another. A sum other than 0 means a bug.
? How do you correct a wrong entry in a ledger?
- Update the amount and note the date
- Delete the entry and write it again
+ Add a new transfer that reverses it
- Change the balance and leave the entry
! Entries are never changed. The history then shows both the mistake and the correction.
? A key-value store with hash(key) % 4 gets a fifth node. Roughly how many keys move?
- 20%
- 25%
- 50%
+ 80%
! A key stays only if both remainders are equal, which is true for about one in five keys. Consistent hashing moves about 20%.
? With N=3 copies, which setting makes reads and writes always share a node?
+ W=2 and R=2
- W=1 and R=2
- W=2 and R=1
- W=1 and R=1
! The rule is W + R > N. Here 2 + 2 = 4, which is more than 3.
? Why does a distributed store write a tombstone when a key is deleted?
- To free the disk space of the key faster
+ So that a copy with old data cannot bring the key back
- To let users undo the delete at any time
- To keep the hash ring balanced after deletes
! A node that was offline still has the old value. The marker is newer, so the delete wins.
? Why does a web crawler keep a separate queue for each host?
- Hosts use different HTML versions
- It makes the Bloom filter smaller
- URLs of one host must be fetched in alphabetical order
+ To limit how often it asks any single website
! One page has many links to its own site. A single queue would flood that site.
? A Bloom filter says that a URL was seen before. What is certain?
- The URL was fetched successfully
- The URL was added earlier
+ Nothing, because it can be a false alarm
- The page has not changed since then
! Only the answer "not seen" is certain. "Seen" is wrong in a small share of cases.
? A guest books from 10 to 13 January. An atomic update on the nights changes 2 rows. What now?
- Confirm, because at least one night was free
- Confirm two nights and refund the third
+ Roll back, because three nights are needed
- Run the update again until 3 rows change
! The nights are 10, 11 and 12. Two changed rows mean that one night is full.
? A machine must give 60 as change and has one 50 and three 20s. What does "largest coin first" do?
- It gives 20 + 20 + 20
+ It takes the 50 and then cannot give the last 10
- It gives 50 + 20 and loses 10
- It finds the answer with the fewest coins
! Greedy fails with a limited box. The program must go back and try fewer large coins.
? Two schedulers find the same due job at the same moment. What makes sure that only one run is created?
- The queue removes repeated messages
- The scheduler with the lower ID wins
+ A unique key on job ID and planned time
- Both runs are created, and the worker chooses one
! The key `(job_id, run_at)` allows one row per planned time. `SKIP LOCKED` also keeps them from taking the same row, but the key is the guarantee that holds even when the code has a bug. Many queues deliver a message more than once.

? A worker holds a lease of 60 seconds and is frozen for 75 seconds. Another worker has started attempt 2. The first one wakes up and wants to write "DONE". What should happen?
+ Its update asks for attempt 1 and changes no row
- It is accepted, because it started first
- The second worker is stopped
- Both results are saved
! The attempt number works as a fencing token. The row says 2, so an update with attempt 1 finds nothing. The old worker cannot know that it was frozen, so the check must be in the database.

? Two people see the text "cat". One inserts "s" at position 0, the other deletes position 2. The server applied the insert first. Which delete is right now?
- Delete position 2
- Delete position 1
- No delete, because of the conflict
+ Delete position 3
! The insert before the letter moved everything one place to the right: "scat". The "t" is now at position 3. This correction is the idea of operational transformation.

? Why does a collaborative editor send all connections of one document to the same server?
- WebSockets work only on one server
+ One place must give the edits their order
- The document would not fit in the memory of two servers
- Browsers allow only one address
! One process per document can number the edits 1, 2, 3 and transform late ones. Different documents share nothing, so they can be on different servers.

? A phone clicks an ad at 09:00:58, and the event arrives at 09:01:08. In which minute should it be counted?
- In 09:01, because the server clock is more reliable
- In both
+ In 09:00, by the time of the event
- In none, it is too late
! Counting by arrival moves clicks to wrong minutes whenever a network is slow. The window waits some seconds for late events before it closes. What comes even later is found by the recount from the raw events.

? A stream job writes counts to a database and may repeat a write after a crash. Which write is safe?
- `clicks = clicks + 120`
- Insert a new row each time and add them up
- Write only if the job did not crash
+ Set the total for this ad and minute to 120
! Setting a total twice gives the same result. Adding twice counts the clicks double, and new rows do the same when they are added up. A job cannot know for sure whether its last write arrived before the crash.

? A submitted program calls `sleep` for one hour. The judge has only a limit of 2 seconds of CPU time. What happens?
+ It blocks the worker, because sleeping uses no CPU time
- It is stopped after 2 seconds
- The operating system reports an error
- It gets "wrong answer" after 2 seconds
! CPU time counts only while the program calculates. So a judge needs a second limit on the normal clock.

? Where should the output of a submitted program be compared with the expected answer?
- In the sandbox, because it is faster
- In the browser of the user
+ In the worker, outside the sandbox
- In the database with a trigger
! If the expected answer is inside the sandbox, the submitted program can read it and print it. The sandbox gets only the input of one test.
@@qa
? {1-2*} Design a URL shortener in two minutes.
! `POST /links` creates a code from a pre-allocated counter range in Base62 and stores it by code. `GET /{code}` checks Redis, then the database, and returns 302. Reads are about 100 times writes, so cache well. Clicks go through a queue to analytics. The app is stateless behind a load balancer. Trade-offs: counters are guessable, and 302 costs more traffic but keeps analytics.
? {1-2} How do you design Instagram-style photo upload?
! The client asks for a pre-signed URL and uploads directly to object storage. An event starts workers that create several sizes and run checks. The metadata row moves from processing to ready. Photos are served through a CDN, then the post enters the feed fan-out.
? {1-2} How would you design a leaderboard?
! A Redis sorted set: ZINCRBY to update, `ZRANGE board 0 9 REV WITHSCORES` for the top 10 (the older `ZREVRANGE` is deprecated since Redis 6.2), and ZREVRANK for a user's place, which starts at 0. Keep scores in the database as the truth and rebuild if needed. Use one key per day or week with an expiry. At very large scale, split by score range and show approximate ranks.
? {2-3*} How would you design a job scheduler?
! Store jobs with next_run_at and an index on it. Workers claim due jobs in small batches with `FOR UPDATE SKIP LOCKED`, set a lease, run them and save the result. An expired lease lets another worker retry. Jobs must be idempotent. Add backoff, a maximum number of attempts and alerts on late jobs.
? {2-3*} Design a payment service. What matters most?
! Correctness before speed. Idempotency keys on every request, a state machine for each payment, an append-only double-entry ledger, and amounts in minor units. A timeout from the bank means unknown, not failed, so query the status. Verify webhooks, handle duplicates, and reconcile with the provider daily.
? {2-3*} How would you design file storage such as Dropbox?
! Split files into chunks identified by their hash, so only changed chunks upload and identical ones are stored once. Chunks go to object storage, and metadata (files, versions, chunk lists) to a SQL database. Devices receive change notifications and sync from their last cursor. For conflicting edits, keep both copies.
? {0-1*} Which classes would you create for a parking lot?
! I first ask about vehicle types, pricing and the number of gates. Then:

- `Spot`: ID, size and the current plate. It answers "does this vehicle fit?"
- `Ticket`: plate, spot and entry time.
- `Pricing`: turns the size and time into a fee. It is replaceable.
- `ParkingLot`: `enter()` finds the smallest free spot that fits and opens a ticket. `exit()` calculates the fee and frees the spot.

I would not create a subclass for each vehicle if they differ only in size. The two points I raise myself are the race for the last spot and closing a ticket only after payment. Then I offer to add floors or charging spots.
? {0-1*} How do you build an LRU cache with O(1) operations?
! I combine a hash map and a doubly linked list. The map goes from key to list node, so finding is O(1). The list keeps the order of use, with the newest at the front.

- `get`: find the node, move it to the front, return the value.
- `put`: if the key exists, update and move it. If the cache is full, remove the node before the tail and delete its key from the map. Then add the new node at the front.

The node stores the key too, so that I can delete the map entry. Dummy head and tail nodes avoid null checks. Memory is O(capacity).
? {0-1} Why not store a timestamp for each entry and remove the oldest?
! It works, but finding the oldest means checking every entry, which is O(n) for each removal. With a min-heap, removal becomes O(log n), but each `get` must also change a position inside the heap.

The linked list needs no timestamps, because the position **is** the order. Moving a node changes a few pointers.

There is a real use of the timestamp idea. Redis samples a few keys and removes the oldest of those. That is not exact, but it saves memory and is close enough in practice.
? {0-1*} Design a library management system.
! The key idea is to separate a **book** (title, author, ISBN) from a **copy** (one physical item with a barcode). A library may own five copies of one book.

```
books(id, isbn, title, author)
copies(id, book_id, status)
members(id, name, active)
loans(id, copy_id, member_id, due_at, returned_at)
```

`borrow()` checks the member's limit and unpaid fines, claims a free copy with a conditional update, and creates a loan with a due date. `giveBack()` closes the loan and calculates the fine through a replaceable rule. A unique index on `copy_id` where `returned_at` is null stops two open loans for one copy. The next step is a waiting list for popular books.
? {0-1*} How would you design a Snake and Ladder game?
! Snakes and ladders are the same thing: a jump from one square to another. So I need no two classes.

- `Board`: the size and a map of jumps, such as `{16: 6, 4: 14}`.
- `Dice`: `roll()`, passed in, so tests can use fixed numbers.
- `Player`: name and position.
- `Game`: a queue of players, the turn loop and the winner check.

A turn: take the first player, roll, and ignore the move if it goes past the last square. Otherwise move, apply a jump, check for a win, and put the player at the back. I ask about house rules, such as an extra turn after a six, and keep them in one method.
? {0-1*} Design a shopping cart.
! `Cart` holds lines of product ID and quantity. The methods are `add`, `setQuantity`, `remove` and `total`. Adding the same product twice raises the quantity and does not create a second line.

I do not trust a price stored in the cart. The total is calculated from current prices, and the user is told if one changed. Discounts are separate rule classes with a clear order. Money is an integer in the smallest unit.

Guests keep the cart in the browser, and it is joined with the server cart at login. A cart does not reserve stock. That happens when the order is placed.
? {0-1} How would you design Pastebin?
! Users save text and get a link. Suppose 1 million pastes a day at 10 KB. That is about 12 writes per second and 10 GB per day.

`POST /pastes` creates a random code, stores the text in object storage, and saves a row: code, owner, storage key, `expires_at` and visibility. Small texts could stay in the database. `GET /{code}` checks the expiry, then reads from a cache or storage.

It is close to a URL shortener, but the content is larger and must be shown safely. I escape the text so that HTML in a paste never runs. I also add a size limit, rate limits and a job that deletes expired pastes.
? {0-1} How would you store votes in a polling app so nobody votes twice?
! I use `votes(poll_id, user_id, option_id)` with a primary key on `(poll_id, user_id)`. The database then refuses a second vote, even if two requests arrive together. A check in code alone has a gap between reading and writing.

To change a vote, I update that row. Counting with `GROUP BY option_id` is fine for small polls. For a large poll I keep a counter per option, update it in batches, and can rebuild it from the votes.

Without login I can only make cheating harder, with cookies and IP limits. I would say that openly.
? {1-2*} How would you model a vending machine?
! I use states, because the same button does different things at different times.

| State | Allowed action |
|---|---|
| Idle | Insert money |
| HasMoney | Add more, select, cancel |
| Dispensing | None, wait |

Each state is a class with `insert`, `select` and `cancel`, or a simple table of allowed changes if there are few. On `select`, I check the stock, the amount, **and** whether the machine can give correct change. Then I release the item and return the change.

The failure to discuss is a stuck item: refund and mark that slot as out of service. Inventory and the coin box are separate classes.
? {1-2*} Design Splitwise. How do you simplify debts?
! Entities: users, groups, expenses and shares. An expense stores who paid and how much each person owes. Equal, exact and percentage splits are strategies. After rounding, the shares must add up to the total, so I give the spare paise to someone by a fixed rule.

To settle, I calculate one net balance per person. If Asha is owed 500, Ben owes 200 and Chen owes 300, then Ben pays Asha 200 and Chen pays Asha 300.

```graph
node Ben 0 0 user
node Asha 1 0 user
node Chen 2 0 user
Ben -> Asha: pays 200
Chen -> Asha: pays 300
```

In general, I match a person who owes with a person who is owed, pay the smaller amount, and repeat. This needs at most n - 1 payments. The true minimum number is a hard problem (NP-hard), so this greedy way is a normal choice.
? {1-2*} How would you design an elevator system?
! Classes: `Elevator` (floor, direction, stops), `Controller` (chooses an elevator) and `Request` (floor, direction). A hall call has a direction. A button inside gives only a floor.

For movement I use the **LOOK** idea: continue in one direction while stops remain, then turn. First come, first served would make the lift travel up and down without need.

For choosing, I prefer an elevator that is already moving towards the caller in the same direction, then the nearest idle one. This rule is a strategy, so it can change for the morning rush. I also mention door sensors, overload, and a fire mode that ignores normal calls.
? {1-2*} How would you design an ATM withdrawal?
! States: idle, card inserted, PIN checked, transaction, and card returned. The bank server checks the PIN and the balance, never the machine alone.

The hard part is that money leaves the account and paper leaves the machine, and one can fail:

1. The bank places a hold with a unique transaction ID.
2. The machine dispenses the cash.
3. It confirms, and the hold becomes a final debit.
4. If dispensing fails, it sends a reversal.

If the network fails after step 2, the machine stores the result and sends it later with the same ID, so it counts once. Daily comparison of cash and records finds the rest. The notes are chosen by a separate class, which must handle missing note types.
? {1-2*} How would you structure the classes for chess?
! `Board` holds the 8 by 8 squares. `Piece` is a base class with `moves(board, from)`, and each piece type has its own version. This is a fair use of inheritance, because every piece really is a piece with different moves. `Game` holds the turn, the move history and the result.

Validation has two steps. First, can the piece move this way? Second, does it leave my own king in check? For the second I make the move, test for an attack on the king, and undo it if needed.

Castling, en passant and promotion need history or extra input, so I ask if they are in scope. The history of `Move` objects also gives undo.
? {1-2*} How would you design a food delivery system?
! Main parts: restaurant and menu, cart and order, payment, and delivery matching. I ask which one to go into.

The order is a state machine: PLACED, ACCEPTED, PREPARING, READY, PICKED_UP, DELIVERED, plus CANCELLED. The server checks who may make each change. For example, only the assigned driver can mark PICKED_UP.

Menus are read very often, so I cache them. Item prices are copied into the order. Driver search uses a geo index as in ride hailing, but with one difference: I assign a driver so that they arrive when the food is ready, not at once.

If the restaurant does not answer in a few minutes, I cancel and refund automatically.
? {1-2*} How do you prevent double booking in a hotel system?
! Two stays overlap when each one starts before the other ends: `a.start < b.end AND b.start < a.end`. The checkout day is not included, so one guest can leave and another can arrive on the same day.

A simple check and then an insert has a race. Options:

- One row per room type and night with a count of free rooms. I decrease it for each night in one transaction, only where the count is above zero.
- For a specific room, PostgreSQL can enforce no overlap with an exclusion constraint on a date range.

Hotels usually sell a **room type** and choose the room at check-in, so I prefer the first. I update nights in date order to avoid deadlocks.
? {1-2*} How would you design search autocomplete?
! The goal is 5 to 10 suggestions in under about 100 ms while the user types.

I count past searches in batches, remove unsafe terms, and calculate the top results **for each prefix** in advance. The result is stored as `prefix -> top 10` in memory, or as a trie where each node keeps its top list. A read is then one lookup, not a search through the tree.

The browser waits about 150 ms after the last key, cancels old requests, and caches answers. Very short prefixes are the same for all, so a CDN can cache them.

The list can be rebuilt every hour or day. For news, I add a small list of trending terms and merge it. Personal results come from the user's own recent searches.
? {1-2*} Compare rate limiter algorithms. Which one would you build?
! | Algorithm | Good | Bad |
|---|---|---|
| Fixed window | One counter, very simple | Up to twice the limit around the border of two windows |
| Sliding log | Exact | Stores a time for each request |
| Sliding counter | Small and smooth | An estimate |
| Token bucket | Allows short bursts | Two values to tune |

For a public API I choose the token bucket, because real clients send in bursts. On one server I keep it in memory with a lock per key. With many servers, the state is in Redis and the update is a script, so that it is atomic. Rejected calls get `429` with `Retry-After`.
? {1-2} What happens when two gates give away the last parking spot at the same time?
! Without protection, both read "C1 is free", both write their plate, and two cars get one spot. The second write wins, and the first ticket is wrong.

In one process, I hold a lock during find and assign. With a computer at each gate, a lock in memory does not help, so the shared database decides: `UPDATE spots SET plate = ? WHERE id = ? AND plate IS NULL`. If 0 rows change, that gate tries the next spot.

If many gates compete for the same first spot, retries increase. Then I let each gate start its search from its own area, or use `FOR UPDATE SKIP LOCKED`.
? {1-2} Two users choose the same custom alias for a short link. What happens?
! The alias is the primary key, so the database accepts one insert and refuses the other. The second user gets `409 Conflict` and some free suggestions. I do not check first and insert later, because both could pass the check.

Two more cases matter. A custom alias must not be equal to a generated code, so I keep both in the same column, or give generated codes a fixed length that aliases may not use. And words such as `login` or `api` must be blocked, because they are real paths of the site.

If the same user retries after a timeout, an idempotency key returns the link already created.
? {1-2} How would you count unique daily visitors?
! First I ask how exact it must be. For a small site, a table with a unique key on `(day, visitor_id)` is exact and simple.

For many millions, storing every ID costs memory. A Redis **HyperLogLog** estimates the number of different items in at most 12 KB per key, with a standard error of 0.81%. I use `PFADD visits:2026-01-15 <id>` and `PFCOUNT`. It can also merge days for a weekly number, which adding daily counts cannot do correctly.

I define "visitor" too. A cookie counts devices, not people, and bots should be filtered. If billing depends on the number, I use the exact method in a data warehouse.
? {1-2} A 2 GB upload fails at 90%. How do you avoid starting again?
! I use a multipart upload to object storage. The client splits the file into parts, for example 10 MB each, and sends them separately with pre-signed URLs. For each finished part it saves the number and the tag returned by the storage.

After a failure, the client asks which parts exist and sends only the missing ones. Several parts can also go in parallel. At the end it calls "complete", and the storage joins them. A checksum per part detects damage.

Old unfinished uploads still cost money, so I set a rule that removes them after some days. The video stays in UPLOADING until the complete event arrives.
? {1-2} Two drivers tap "accept" for the same trip. How do you make sure only one gets it?
! The accept is one conditional update: set the driver and status only where the status is still `OFFERED`. The database runs the two updates one after the other. The first changes 1 row, and the second changes 0 rows and receives "trip already taken".

I also need the opposite rule: one driver must not hold two trips. A partial unique index on `driver_id` for active trips enforces it.

If I offer a trip to one driver at a time, the clash is rare, but it can still happen when an offer expires just as the driver accepts. So the check stays in the database in both cases.
? {1-2} A user is offline when a chat message arrives. What happens?
! The message was saved before the sender got "sent", so nothing depends on the receiver being online. The server looks for the receiver's connection in the session store. If there is none, it sends a push notification through APNs or FCM.

When the phone comes back, it tells the server its last sequence number per conversation, and the server sends everything newer. The app then confirms, and the sender sees "delivered".

The push is only a hint. It can be late or lost, so the sync is what guarantees delivery. For a user away for months, I send recent messages first and load the older ones when they scroll.
? {2-3*} How would you design a web crawler?
! Assume 1 billion pages a month at 100 KB: about 400 pages per second and 100 TB.

The loop is: take a URL from the **frontier**, fetch it, store the page, extract links, remove known URLs, and add the new ones.

```graph
node Frontier 0 0 queue
node Fetchers 1 0
node Page store 2 0 store
node Parser 2 1
node Seen filter 0 1 store
Frontier -> Fetchers: next URL
Fetchers -> Page store: save page
Page store -> Parser: read page
Parser -> Seen filter: links found
Seen filter -> Frontier: only new URLs
```

- **Politeness**: read `robots.txt`, and keep one queue per host with a delay.
- **Duplicates**: normalise URLs and use a Bloom filter, with a store for exact checks. Compare content hashes for equal pages.
- **Traps**: limit depth and pages per site, because a calendar can create endless links.
- **Freshness**: visit pages that change often more frequently.

The frontier must be on disk, so that a crash does not lose the work. DNS answers are cached.
? {2-3*} Design a distributed key-value store.
! The API is `put`, `get` and `delete`. I ask whether it should favour consistency or availability.

- **Placement**: consistent hashing with virtual nodes.
- **Copies**: the next 3 different nodes on the ring, in different zones.
- **Quorum**: N=3, W=2, R=2, so one node can be down.
- **Conflicts**: last write wins is simple but can lose data. Version vectors detect conflicts, and the client must join them.
- **Failure**: nodes share health by gossip. Another node keeps writes for a dead one for a short time, and a background comparison repairs differences.

On each node, a write goes to a log and to memory, and is later saved as a sorted file. Files are merged in the background. A Bloom filter per file avoids useless disk reads.
? {2-3*} How would you design a video platform? Give the short version.
! I split it into upload and watching.

**Upload**: the client sends the file directly to object storage with a pre-signed URL. An event starts workers that convert it to several sizes, cut it into segments of a few seconds and write a playlist. The status goes from PROCESSING to READY.

**Watching**: the API returns details and the playlist URL. The player loads segments from a CDN and changes size as the network changes.

The numbers explain the choice: 100,000 viewers at 3 Mbit/s need 300 Gbit/s, which only a CDN can deliver. View counts go through a queue. The main failures are a damaged file, which ends as FAILED after a few tries, and a CDN problem, where the player uses a second one.
? {2-3*} How does a ride app find nearby drivers quickly?
! The map is divided into cells, for example by geohash or H3. Each driver belongs to one cell. A search reads the rider's cell and its neighbours, so it checks some dozens of drivers instead of hundreds of thousands.

Positions change every few seconds, so I keep them in memory. In Redis, `GEOADD` stores them and `GEOSEARCH ... BYRADIUS 3 km ASC COUNT 10` returns the nearest. I use one key per city, and remove drivers whose last update is old, because geo members do not expire by themselves.

The nearest in a straight line may be across a river. So I ask a routing service for the travel time of the best 10 and rank by that.
? {2-3*} How would you build a simple recommendation system?
! I start with a simple base: popular items in the user's category. It needs no model, works for new users and gives something to compare with.

Then I use two stages:

1. **Candidates**: a few hundred items from "users who bought this also bought", similar items by embedding, and popular items.
2. **Ranking**: a model scores them by the chance of a click or a purchase. Then I remove items that are bought or out of stock, and mix categories.

Item similarity is calculated each night and stored by item, so serving is a fast lookup. Recent clicks are added at request time. If the service is slow, the page shows the popular list. I judge it with an A/B test on sales, not only on clicks.
? {2-3*} How does collaborative editing like Google Docs work?
! Every user has a local copy, so typing feels instant. Each change is sent as a small operation, such as "insert x at position 5", over a WebSocket.

The problem is that positions move. If Asha inserts at 2 while Ben deletes at 5, Ben's position is now wrong. **Operational transformation** has a server put operations in order and adjust them. **CRDTs** give every character a stable ID, so that all copies reach the same result in any order. They need more data per character.

All editors of one document connect to the same server, which gives the order. I save an operation log plus regular snapshots. Cursors are sent but not stored. For a simple notes app, a version check with a conflict message may be enough.
? {2-3*} Design a system that collects logs from many services.
! Assume 1,000 servers with 100 lines per second, 500 bytes each: 100,000 lines and 50 MB per second, about 4.3 TB per day. This rules out direct writes to one database.

```graph
node App 0 0
node Local agent 1 0
node Kafka 2 0 queue
node Indexer 2 1
node 7 days search 3 1 store
node 1 year store 3 0 store
App -> Local agent: write
Local agent -> Kafka: batches
Kafka -> Indexer
Indexer -> 7 days search
Kafka -> 1 year store: copy
```

The app writes to a file or standard output. An agent sends batches, so a slow log system does not slow the app. Kafka holds the data during peaks. Recent logs are searchable, and old ones are kept cheaply.

I use JSON with a time, service, level and request ID, and remove personal data. If the agent's buffer is full, I drop debug lines first and count what was dropped.
? {2-3} Payment succeeded, but the shop crashed before it saved this. What now?
! The customer has paid and the order still says PENDING. I never assume that a missing record means a failed payment.

There are several safety nets. The provider sends its webhook again until it gets a 2xx answer, so after the restart the event comes back. A job also takes PENDING orders older than a few minutes and asks the provider using our order ID, which we sent with the payment. Then the order moves to PAID with a conditional update, so the two paths cannot both act.

Finally, a daily comparison between our records and the provider's report finds the rest. While it is unknown, the user sees "we are confirming your payment", not "failed".
? {2-3} 50,000 users try to buy 100 units at the same second. What does your design do?
! Only 100 can succeed, so the goal is to refuse the other 49,900 cheaply and fairly.

1. The product page comes from the CDN.
2. A waiting room lets in a small group at a time, with a limit per account.
3. A counter in Redis, set to a little more than 100, is decreased atomically. When it is empty, users see "sold out" without touching the database.
4. The few that pass reach the database, where `UPDATE ... WHERE available >= 1` makes the final decision.
5. Unpaid reservations expire after some minutes and return to sale. The job must raise the counter in Redis too, or these units are never sold.

If Redis loses its counter, I still do not oversell, because the database is the judge. I would load test this path before the sale.
? {2-3} The SMS provider is down for ten minutes. What does your notification system do?
! Workers see timeouts and errors. After several failures the circuit breaker opens, so they stop wasting time on each call.

Then it depends on the message. An **OTP** is worthless later, so it goes to a second provider at once, and an expired one is dropped. A **delivery update** can wait in the queue with retries and growing delays. **Marketing** is paused.

A timeout is a special case: the SMS may have been sent. For OTP I accept a possible duplicate. For marketing I do not send again.

When the provider returns, I increase the speed slowly, because a full-speed backlog can hit its rate limit. I alert on the age of the oldest message and on the delivery rate per provider.
? {2-3} In a file sync app, the clean-up job deleted a chunk that a new file needed. How could that happen, and how do you prevent it?
! Chunks are shared by hash. The job saw a reference count of 0 and decided to delete. At the same moment, a new upload asked "do you have this chunk?" and heard "yes", so the client did not send it. Then the chunk was deleted, and the new file is broken.

Prevention:

- Delete in two steps. Mark the chunk with a time, wait a day, and check the count again in the same transaction that removes the row.
- Asking for a chunk removes the mark, or creates a short lease on it.
- At commit, raise the count of each chunk in the same transaction, and check that every row was there. If one is missing, answer with a list so that the client sends it.

I would also keep deleted objects recoverable for some days with storage versioning.
? {0-1} In a design interview, how do you decide between SQL and NoSQL for a case?
! I look at the questions the system asks the data, not at the size first.

- **Relations and transactions**: checkout, booking, payments. SQL, because several rows must change together.
- **One key, one value**: short links, sessions. Both work. A key-value store scales writes more easily.
- **Very many writes, read by one key in time order**: chat messages, driver history. A wide-column store such as Cassandra fits.
- **Large files**: object storage, not a database.

Then I check the numbers. 40 writes per second do not need a special database. If I am unsure, I start with PostgreSQL and say which number would change my mind.
? {0-1} The parking lot gets three floors and a board that shows free spots. What changes?
! The spot gets a `floor` value, or a `Floor` class holds a list of spots. I add the class only if a floor has its own behaviour, such as being closed for cleaning.

For the board, counting all spots on each request is not needed. I keep a counter per floor and size: minus one on entry, plus one on exit. The lot informs its listeners after each change, and the board is one of them. This is the **observer** pattern.

The board can be a second behind. So a driver may see "1 free" and find it taken. The gate decides, not the board. After a restart, I calculate the counters again from the spots table.
? {1-2} Your limit is 100 requests per minute, but a client got 180 through in one minute. Is that a bug?
! Not necessarily. With a token bucket of size 100 and a refill of 100 per minute, a client can use the full bucket at once and then the tokens that come back: up to about 200 in the first minute. After that, the average is 100.

With a fixed window it can also happen: 90 requests at the end of one minute and 90 at the start of the next.

```cells
Minute 1: quiet, quiet, quiet, *90
Minute 2: *90, quiet, quiet, quiet
```

If the limit protects a weak system, I use a smaller bucket or a sliding window. If it is a fair-use limit for a public API, short bursts are fine, but the documentation should explain them.
? {1-2} Why WebSocket for chat and not simple polling? Show it with numbers.
! Suppose 10 million users have the app open. Polling every 5 seconds gives 2 million requests per second, and almost all answers are "nothing new". The average delay is still 2.5 seconds.

With WebSockets there are 10 million open connections, but traffic only when there is a message, plus a small heartbeat. The delay is one trip over the network.

The price: servers now have state. A load balancer cannot simply move a user, a restart breaks many connections, and I need a map from user to server.

For a page that changes once a minute, polling is simpler and good enough. **Server-Sent Events** are a middle way when only the server sends.
? {1-2} A client gets a pre-signed upload URL. How do you stop people from misusing it?
! The URL is a permission for one action, so I make it narrow. It is valid for a few minutes, for one object name that the server chose, and for one method.

I also limit the size and content type in the signature, if the storage supports this. Before I create the URL, I check the user's login and quota.

After the upload I trust nothing. The file goes to a private area first. A worker checks the real type and size and scans it. Only then does it move to the public area. Files that are never confirmed are deleted by a rule after a day. User content is served from a separate domain, so that a harmful HTML file cannot read our cookies.
? {1-2} Traffic grows ten times. How do you find what breaks first?
! I follow one request and compare each part with its limit. For the shop: 1,000 product views per second become 10,000. The app servers have no state, so I add more. The cache can serve this. The database would break first if the hit rate is bad: at 95% hits it gets 500 reads per second, but at 50% it gets 5,000.

```bars
95% cache hits: 500 DB reads/s
90% cache hits: 1,000 DB reads/s
50% cache hits: 5,000 DB reads/s
```

Then I look at things that cannot simply be multiplied: the number of database connections, one hot row, and the limits of outside providers. I prove it with a load test, because a guess is often wrong.
? {2-3} The user books a seat and the next page says "free". What happened?
! The booking was written to the primary database, but the next page was read from a **replica** that was some milliseconds behind, or from a cache.

```seq
User -> Primary: book seat A1
Primary --> User: booked
User -> Replica: show my seats
Replica --> User: A1 is free (old)
Primary -> Replica: change arrives
```

The seat is safe, but the user is frightened and may book again. Solutions: read a user's own bookings from the primary for a short time after a write, or show the result from the answer of the booking call. Another way is to remember the position of the write and read from a replica only when it has reached that position.

The general seat map may stay a few seconds old, because the hold step checks the truth.
? {2-3} How do you move 6 billion short links to a new database without downtime?
! In small steps that can each be undone:

1. Write new links to both databases. The old one is still the truth.
2. Copy old links in the background, in key order, and save the position. Do not overwrite newer rows.
3. Compare: count per range, check random samples, and read from both for a small share of requests.
4. Move reads to the new one, 1% first, then more. The old one stays as a backup path.
5. Make the new one the truth. Keep writing to the old one for some days, then stop.

The weak point is step 1. A write to two databases can fail in between, so I repair differences with a compare job, or feed the new database from the change log of the old one. At 20,000 links per second, the copy takes 300,000 seconds, about 3.5 days.
? {2-3} A very popular item expires from the cache, and 5,000 requests hit the database at once. How do you prevent this?
! This is a **cache stampede**. All requests miss at the same moment and all do the same expensive work.

- **One loads, the others wait**: a short lock per key, or joining equal requests in the app. The database gets 1 query, not 5,000.
- **Serve old data**: keep the value a little longer than its lifetime, return it, and refresh it in the background.
- **Refresh early** for popular keys, before they expire.
- **Random lifetimes**: 10 minutes plus or minus 1, so that many keys do not expire together.

For a product page I would serve the old data for a few seconds. For stock at checkout I would not, because there the database decides anyway.
? {2-3} In a chat group with 500 members, how do you store "read" marks?
! One row per message and member gives 500 rows for each message. With 1,000 messages a day, that is 500,000 rows a day for one group.

Better: one row per member with the last sequence number they have read. `read_state(conversation_id, user_id, last_read_seq)` has 500 rows, and each is updated in place. "Who has read message 57?" means everyone with `last_read_seq >= 57`. The unread count is roughly the newest number minus the last read number.

It works because people read a chat in order. The update changes only upwards, `WHERE last_read_seq < 57`, so a late message from a second device cannot move it back. I also send these updates to others in groups, about once per second, not for each message.
? {1-2} Why does a wallet need a ledger, and not only a balance column?
! A balance tells me **how much**, but not **why**. If a customer says that 100 rupees are missing, I need every movement with time, reason and counterpart.

A ledger is a list of entries that are only added, never changed. Each transfer has entries that add up to 0. The balance is the sum of the entries, and I keep a copy of it in a column so that reading is fast. Both change in one transaction.

It also finds bugs. A daily query checks that every transfer adds up to 0 and that every balance equals its entries. With only a balance column, a wrong update would stay hidden.
? {2-3} A shop's account receives 2,000 payments per second, and all of them lock the same row. What do you do?
! The lock is on the shop's balance. Money that comes **in** can never make the balance negative, so I do not need to check it for each payment.

I write only the entry in the payment transaction, and a job adds new entries to the balance every few seconds. The payment writes the entry ID to a table of open entries, and the job deletes it there together with the new balance. Remembering only the last ID would skip a payment that has a smaller ID but commits later. The shop sees a balance that is a few seconds old. For a payout, I first add up all open entries under a lock.

The alternative is to split the account into, for example, 20 sub-accounts, and to choose one at random. Reading the balance then means adding 20 rows. The payer's side needs no change, because one person does not pay 2,000 times per second.
? {1-2} What is consistent hashing, and which problem do virtual nodes solve?
! With `hash(key) % n`, nearly all keys move when `n` changes. For a cache that means an empty cache, and for a store it means copying nearly everything.

Consistent hashing places nodes and keys on a ring, and a key belongs to the next node. If I go from 4 to 5 nodes, only about one fifth of the keys move, all of them to the new node.

With one point per node, the pieces of the ring have very different sizes, so one node may get most of the data. **Virtual nodes** give each machine many points, for example 100, and the shares become similar. If a machine dies, its load also spreads over many others, not only over its neighbour.
? {2-3} What do W=2 and R=2 with three copies guarantee, and what do they not guarantee?
! The two nodes that confirmed the write and the two that are read share at least one node. So a read normally sees the latest confirmed write, and one node can be down.

It is not the same as one database with transactions. If a write reaches only one node and then fails, the client gets an error, but a later read may still show that value. Two writes at the same moment need a rule, such as last write wins, which can lose one. And if other nodes accept writes for the missing ones during a failure, the groups may not overlap for a time.

For "sell the last item", I would use a conditional write or a SQL transaction.
? {1-2} How does a crawler avoid visiting the same page for ever?
! There are three cases.

**The same URL again**: I normalise it, for example lower-case host and no fragment, and check a set of known URLs. For billions, a Bloom filter in memory comes first.

**Different URLs, same page**: session IDs and filters create them. I compare a hash of the content, and learn which parameters can be dropped.

**Endless new URLs**: a calendar has a next month for ever. No set can detect this, because each URL really is new. So I limit the depth and the number of pages per host, and lower the priority of a host whose new pages bring nothing new.
? {1-2} How do you check that a hotel room is free for a whole stay, and book it safely?
! I keep one row per hotel, room type and night, with `total` and `booked`. For a stay from the 10th to the 13th, I need the nights 10, 11 and 12, not the 13th.

In one transaction I run one update for these nights with the condition `booked < total`. Then I compare the number of changed rows with the number of nights. If it is 3, I save the booking and commit. If it is less, one night is full, so I roll back everything.

Checking first and updating later would have a race. The search page may use older data from an index, because this step decides.
? {2-3} A hotel sells the same rooms on its website and on three travel sites. How do you avoid selling a room twice?
! With one central inventory, each site asks it before confirming, and the conditional update decides. This is the clean answer, but partners often sell from their **own** copy of the numbers.

Then there is always a gap between a sale and the update on the other sites. I make it small: send each change at once as an event, send only the new number and not the difference, and compare all numbers fully every night. When only one or two rooms are left, I close the slower channels.

I cannot make the risk zero. So there must be a process: detect the conflict within seconds, inform the guest early, and offer another room. Some hotels also overbook on purpose, so I ask what the business wants.
? {0-1} Would you use the state pattern for a vending machine?
! The machine clearly has states: idle, has money, dispensing. The same button does something different in each, so I must model them.

But a state can be a simple field with a check at the start of each method. For three states, that is short and easy to read. The full pattern has one class per state, each with `insert`, `select` and `cancel`. It helps when there are many states, or when each has much behaviour of its own.

I would say both, start with the field, and explain when I would change. The part I would test most is not the states but the change: with a limited number of coins, "largest first" can fail although a solution exists.
? {2-3*} Design an ad click aggregator. How do you get a fast dashboard and a correct invoice?
! Use two paths from one log. A click service checks a signed impression ID, writes the event to a log such as Kafka and redirects the user. A stream job counts per ad and minute, by the time of the click, and writes totals with a key, so that a repeat after a crash changes nothing. All raw events also go to cheap storage. A nightly job counts them again with each click ID once, and only this number goes to billing. Compare the two numbers and alert on a difference.

? {2-3} One ad gets 20% of all clicks. What breaks in your stream job, and what do you do?
! The log is split by ad ID, so one partition and one worker get all clicks of this ad and fall behind. Split the hot key into parts, for example ten, chosen by a hash of the click ID. The same click always goes to the same part, so repeats are still found. Each part writes its own row, and the reader adds the ten rows.

? {1-2} What is a watermark in stream processing?
! It is the job's guess about how complete the input is: "I have probably seen everything up to time T." Often T is the newest event time minus a fixed wait, such as 30 seconds. When the watermark passes the end of a window, the window closes and its result is written. A longer wait counts more late events but makes the result later. Events after that need another way, such as a recount.

? {2-3*} Design an online judge such as LeetCode.
! The API saves the submission and puts its ID into a queue, then answers 202. Workers take it, compile and run the code in a sandbox, test by test, and compare the output outside the sandbox. The sandbox has no network, no secrets, an own user without rights, limits for CPU time, normal time, memory, processes and output, and best a small virtual machine around it. Workers are on separate machines. Before a contest, start more workers by the calendar, and keep practice in another queue.

? {1-2} Why is a Docker container alone not enough to run code from strangers?
! All containers use the kernel of the host. A bug in the kernel or a wrong setting, such as `--privileged`, lets the program out. Add walls: no rights, no network, a short list of system calls, and a separate kernel through a small virtual machine or gVisor. Then put the workers in their own network, so that a break-out finds nothing of value.

? {1-2} A job should run every day at 02:30 in the user's city. How do you store that?
! Store the rule and the name of the time zone, such as `30 2 * * *` and `Europe/Berlin`. Calculate the next time in that zone and store it in UTC as `next_run_at`. Do not add 24 hours, because two days in the year have 23 or 25 hours. Decide what happens when 02:30 does not exist or exists twice: usually run once.

? {2-3} Your scheduler was down for four hours. What happens to the missed jobs?
! It depends on the job, so make it a setting: run all missed times, run only the last one, or skip. A cleanup needs one run, an invoice per hour needs all. When you start all of them, limit the speed, or the restart becomes an overload. Because each planned time is one row, you can see exactly which ones are missing.

? {2-3} In a shared editor, the server dies one second after I typed a word. Is the word lost?
! No, if the server confirms only after the edit is in a durable log. The client keeps every edit without an ack. It connects again with its last revision, another server loads the snapshot and the later edits, and the client sends its edit once more with the same ID. If the edit was already stored, the ID finds it and nothing is added twice.

? {1-2} Why should an idempotency key be unique per user and not for the whole table?
! The client chooses the key. If two users send the same key, by a bug or on purpose, a rule for the whole table treats the second request as a repeat. It is then blocked, or it gets the saved answer of another person. So the unique constraint is on `(user_id, idempotency_key)`.
@@sources
- Top 30 system design interview questions, roadmap.sh | https://roadmap.sh/questions/system-design
- System design interview questions, DataCamp | https://www.datacamp.com/blog/system-design-interview-questions
- System design interview questions, WeCreateProblems | https://wecreateproblems.com/interview-questions/system-design-interview-questions
- System design interview questions for each level, Adaface | https://www.adaface.com/blog/system-design-interview-questions
- System design interview questions, KnowledgeHut | https://knowledgehut.com/interview-questions/system-design-interview-questions
- System design interview questions, Javarevisited | https://javarevisited.blogspot.com/2022/06/system-design-interview-question-answer.html?m=0
- System design interview: junior and senior engineers, DEV Community | https://dev.to/fahimulhaq/guide-to-ace-the-system-design-interview-junior-vs-senior-engineers-1den
- Frequently asked low-level design questions, DEV Community | https://dev.to/the_lazy_coder/most-frequently-asked-low-level-design-interview-questions-for-software-engineers-3p40
- Low-level design interview questions, Intellipaat | https://intellipaat.com/blog/interview-question/low-level-design-pattern-interview-questions
- Low-level design problem list, Nishchal Nishant (GitBook) | https://nishchalnishant.gitbook.io/system-design/lld-problems/problems
- Object-oriented design interview patterns, techinterview.org | https://techinterview.org/object-oriented-design-interview-patterns/
- The System Design Primer, Donne Martin (GitHub) | https://raw.githubusercontent.com/donnemartin/system-design-primer/master/README.md
- GEOSEARCH command, Redis documentation | https://redis.io/docs/latest/commands/geosearch/
- ZREVRANGE command, Redis documentation | https://redis.io/docs/latest/commands/zrevrange/
- Amazon's Dynamo, All Things Distributed | https://www.allthingsdistributed.com/2007/10/amazons_dynamo.html
- robots.txt specification, Google Search documentation | https://developers.google.com/crawling/docs/robots-txt/robots-txt-spec
- Faceted navigation and crawling, Google Search documentation | https://developers.google.com/crawling/docs/faceted-navigation
- Hello Interview: list of problem breakdowns | https://www.hellointerview.com/learn/system-design/problem-breakdowns/overview
- Design Gurus: 30 system design interview questions | https://designgurus.substack.com/p/30-system-design-interview-questions
- Dropbox: asynchronous task scheduling (ATF) | https://dropbox.tech/infrastructure/asynchronous-task-scheduling-at-dropbox
- Figma: how multiplayer technology works | https://www.figma.com/blog/how-figmas-multiplayer-technology-works/
- Figma: making multiplayer more reliable | https://www.figma.com/blog/making-multiplayer-more-reliable/
- Uber: real-time exactly-once ad event processing | https://www.uber.com/blog/real-time-exactly-once-ad-event-processing/
- Judge0: security advisory on the sandbox escape | https://github.com/judge0/judge0/security/advisories/GHSA-h9g2-45c8-89cf
