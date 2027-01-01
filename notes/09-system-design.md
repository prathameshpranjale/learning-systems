# System Design Fundamentals
> An interview framework, estimation, caching, consistency, sharding and the building blocks.
@@lesson A framework for the 45 minutes
| Time | Step | What to do |
|---|---|---|
| 0 to 5 | Requirements | Features, scale, latency, consistency. State what is out of scope. |
| 5 to 8 | Estimate | Requests per second, storage, read/write ratio |
| 8 to 13 | API and data model | Main endpoints, entities, access patterns |
| 13 to 25 | High-level design | Draw the simplest design that works; walk one request through it |
| 25 to 40 | Deep dive | The hardest one or two parts |
| 40 to 45 | Wrap up | Bottlenecks, failures, monitoring, next steps |

Three words in this table come back all the time. **Scale** is how many users and how much data. **Latency** is how long one answer takes. **Consistency** is the question whether everybody sees the newest data.

## Questions to ask first
- Who uses it, and what are the top three features?
- How many daily users? Read-heavy or write-heavy?
- What response time is expected?
- Is slightly stale data acceptable? **Ask per feature**: likes yes, account balance no.
- What must never happen? (losing a message, charging twice)

## What is expected at 3 years
You are not expected to have run a global platform. You are expected to produce a working design, explain **why** for each choice, know the usual failure cases, and take hints well.

How each block of minutes sounds and what is on the board at that moment is shown in the lesson "The interview minute by minute: one task, spoken aloud", later in this topic. The borders there differ from this table by two or three minutes. Both are fine: they are a guide, not a rule.

## What a good first drawing looks like
At minute 25 the board should show something this small, with one request walked through it. Here the task is a link shortener:

```graph
node User 0 0 user
node App servers 1 0
node Cache 2 0 store
node Database 2 1 store
node Click queue 1 1 queue
node Counter job 0 1
User -> App servers: 1. GET /x7Kq
App servers -> Cache: 2. look up
App servers -> Database: 3. on a miss
App servers -> Click queue: 4. event
Click queue -> Counter job: 5. later
```

Number the arrows as you talk. Then the interviewer can point at an arrow and ask "what if this one fails?", which is the conversation you want.

> For each component say: "I choose X because of requirement Y. The downside is Z." Trade-offs score more than product names.

## Common mistakes
- Drawing before asking.
- Starting with Kafka, sharding and 12 services for 100 requests per second.
- Ignoring what happens when a component fails.
- Going silent. Think aloud.

```real
Where: A real design meeting for a "group gift" feature in a shop app. The same steps apply as in the interview: who pays, what if one friend never pays, how many groups a day, and only then the boxes.
Problem: The team started with the drawing. After three weeks somebody asked what happens to the money when a group does not reach its goal. The answer changed the data model, and most of the code was thrown away.
Fix: Write one page before any drawing: features, numbers, what is out of scope, and a list called "what must never happen". Ask the business to answer that last list. It decides more of the design than the traffic does.
Problem: The design covered the happy path only. In the first week, a payment confirmation arrived twice, and one gift was paid out to the winner twice.
Fix: Walk one request through the drawing and stop at each arrow: what if it is slow, fails, or happens twice? In an interview, do this aloud without being asked.
Story: On 1 August 2012, Knight Capital's router sent over 4 million orders while trying to fill 212 customer orders. Before the market opened, 97 automated emails had pointed to an error, and nobody acted. It lost over 460 million dollars. | https://www.sec.gov/newsroom/press-releases/2013-222
```

@@lesson Back-of-envelope estimation
The goal is a decision ("one database is enough"), not precision. Round hard.

## Useful numbers
- One day is 86,400 s. Round to **100,000**.
- 1 million requests per day is about **12 per second**.
- Peak is often 2 to 5 times the average.
- 1 KB × 1 million = 1 GB. 1 KB × 1 billion = 1 TB.

Very rough capacity (it depends heavily on the work):

| Component | Order of magnitude |
|---|---|
| One app server | Hundreds to thousands of requests/s |
| One relational database | Thousands to tens of thousands of simple queries/s |
| One Redis node | About 100,000 operations/s |

## Worked example: a short text post service
Given 10 million daily users, each writing 1 post and reading 50 a day:

```
Writes:  10M / 100,000 s       = 100 per second   (peak about 300)
Reads:   10M x 50 / 100,000 s  = 5,000 per second (peak about 15,000)
Ratio:   50 reads per write    -> cache and replicas help a lot
Storage: 10M x 1 KB            = 10 GB per day, about 3.6 TB per year
Cache:   hot 20% of one day    = 2 GB, fits in one node
```

**Conclusion to say aloud:** "Writes are easy for one primary. Reads need a cache. Storage needs partitioning by time within a year or two." (The **primary** is the database server that takes all writes. **Replicas** are copies of it that answer reads. **Partitioning** cuts one large table into smaller parts.)

Put the need next to the rough capacity, and the decision is easy to see:

```bars
log
Peak writes needed: 300 per s
One database: 10,000 per s
Peak reads needed: 15,000 per s
One Redis node: 100,000 per s
```

Reads are above what we want to send to one database. Writes are far below it.

## Little's law
Concurrent requests = arrival rate × time per request. At 1,000 requests/s and 200 ms each, 200 are in progress at once. Use it to size threads and connection pools. The lesson "Capacity planning: from a business number to machines and a date" continues from here, and "Sizing a server: connections, requests and the language you use" in the topic Concurrency applies the law to Python, Java, C++ and Go.

The same traffic needs very different numbers of workers when the calls get slower:

```bars
50 ms per request: 50 in progress
200 ms per request: 200 in progress
1 s per request: 1,000 in progress
```

This is how one slow dependency fills every thread, although the traffic did not change.

```real
Where: A school app wants to send exam results to 2 million parents at 10:00. The daily average is tiny, about 20 requests per second. The design depends on the five minutes after the message, not on the average.
Problem: The team planned with the daily average and a factor of 3. At 10:00, half the parents opened the app within five minutes, which is over 3,000 per second. The login page timed out, and people tried again and again.
Fix: Estimate the worst minute by asking what makes people come together: a push message, a sale, a match. Send the push in groups over 20 minutes, prepare each result page in advance, and test at the calculated peak.
Problem: Storage was estimated from the text only. Photos of answer sheets, three copies and the indexes made the real size and the real bill many times higher.
Fix: Write each kind of data on its own line, with size, number, copies and how long it is kept. The largest line gets your attention. The others can stay rough.
```

@@lesson Caching in depth
## Where
```flow
Browser > CDN > App memory > Redis > Database buffer cache
```

A **cache** is a small, fast store with copies of data. If the copy is there, this is a **hit**. If not, it is a **miss**, and the slower original must be asked. Five places can hold a copy, and the nearer to the user it is, the more work a hit saves. (A **CDN** is a set of servers in many cities, near the users.)

This lesson is the overview. The topic Caching in Systems opens every part of it. Start there with "One request through every cache layer" and "Races between cache and database".

## Strategies
A strategy says who fills the cache, and what happens to it when the data changes.

| Strategy | How | Trade-off |
|---|---|---|
| **Cache-aside** | App reads cache; on a miss reads the DB and fills it | Most common. First read is slow. |
| Read-through | The cache loads from the DB itself | Simple app code |
| Write-through | Write cache and DB together | Fresh, but slower writes |
| Write-behind | Write cache now, DB later | Fast, but **can lose data** |

Cache-aside, one read that misses and then one write:

```seq
App -> Cache: GET product:9
Cache --> App: miss
App -> Database: SELECT product 9
Database --> App: price 100
App -> Cache: SET product:9, TTL 60 s
note: Later the price changes
App -> Database: UPDATE price = 120
App -> Cache: DELETE product:9
```

After a DB write, **delete** the key instead of updating it. Two concurrent updates could otherwise leave the older value in the cache. A small race remains, so always set a **TTL** too (time to live: after this time the key disappears by itself):

```seq
Reader -> Cache: GET product:9, a miss
Reader -> Database: SELECT, gets the old price 100
Writer -> Database: UPDATE price = 120
Writer -> Cache: DELETE product:9
Reader -> Cache: SET product:9 = 100 (old)
note: Wrong until the TTL ends
```

## Failure modes
Four ways in which a cache stops protecting the database, or is overloaded itself:

| Problem | What happens | Fix |
|---|---|---|
| **Stampede** | A hot key expires and thousands of requests hit the DB | Lock so one request rebuilds; refresh early; serve stale |
| **Penetration** | Requests for keys that do not exist skip the cache | Cache the "not found" briefly; Bloom filter |
| **Avalanche** | Many keys expire together, or the cache dies | Random TTLs, replicas, limit DB traffic |
| **Hot key** | One key overloads one node | Local cache, copies of the key |

A **Bloom filter** is a compact structure that remembers which keys exist. It answers "definitely not present" or "maybe present". It has false positives but no false negatives, so a "no" can be trusted, and the request ends there without a query.

A stampede on a key whose rebuild takes 300 ms, first without and then with a lock:

```timeline
unit ms
No lock: 0-100 cache hits; 100-400! 1,000 requests all query the DB; 400-600 hits
Lock, 1 request: 100-400 rebuilds the value
Lock, others: 0-100 cache hits; 100-400 get the old value; 400-600 hits
```

To serve the old value, it must still exist. So store a "fresh until" time inside the value, and give the key itself a longer TTL. Four defences are compared with numbers in "The stampede, and four ways to stop it" in the topic Caching in Systems.

## Eviction
**LRU** removes the least recently used, and is a good default. **LFU** removes the least often used, better when popularity is stable.

## When not to cache
Data that changes as often as it is read, data that must be exact (check the balance in the database when paying), and results that are already fast. A cache adds a consistency problem, so it must earn its place.

```real
Where: The home page of a news site on election night. One article gets most of the traffic. A cache in front of the database means that thousands of readers per second cause only a handful of queries.
Problem: The key of the top article expired every 60 seconds. At that moment, hundreds of requests missed together and all ran the same heavy query. The graph showed a sharp database peak once a minute, like a heartbeat.
Fix: Let one request rebuild the value while the others get the old copy. Add a small random part to each TTL. For the very top items, a job refreshes them before they expire, so readers never see a miss.
Problem: An editor corrected a wrong number, but some readers saw the old text for ten minutes, because there was also a copy in the CDN and one in each server's memory.
Fix: List all layers that hold a copy. After saving, delete the Redis key and purge the CDN path, and keep in-memory copies to a few seconds.
Story: On 23 September 2010 Facebook was down for about 2.5 hours. A bad configuration value looked like a broken cache entry, so all clients tried to repair it from one database cluster, with hundreds of thousands of queries a second. | https://engineering.fb.com/2010/09/23/uncategorized/more-details-on-today-s-outage/
```

@@lesson Consistency, replication and sharding
## CAP
The three letters stand for **c**onsistency (every read sees the newest write), **a**vailability (every request gets an answer) and **p**artition (the network between the copies is cut). When the network splits, a distributed store must choose for the affected requests:

- **CP**: refuse some requests to stay correct. Bank balances, inventory, locks.
- **AP**: keep answering, possibly with old data. Likes, feeds, carts.

Two nodes hold a copy of `x`, and the link between them breaks:

```graph
node Asha 0 0 user
node Node A 0 1 store
node Ben 1 0 user
node Node B 1 1 store
Asha -> Node A
Ben -> Node B
Node A -> Node B
start Node A: x = 1
start Node B: x = 1
step Normal start. Both copies are equal, so Ben gets the right answer from Node B. | Node B -> Ben: 1 | Ben: x = 1
step Now the link between the nodes is cut. Asha writes x = 2 on Node A. | Asha -> Node A: x = 2 | Node A: *x = 2 | Ben: -
step Node A tries to copy the change, but it gets lost. Node B does not know that it is behind. | Node A -x Node B: x = 2
step Ben asks Node B. It cannot reach Node A, so it cannot find out if its 1 is still right. | Ben -> Node B: read x
step The choice CP: Node B refuses. Ben gets an error, but never a wrong value. | Node B -> Ben: error | Ben: !error
step The other choice, AP: Node B sends what it has. Ben gets an answer, but it is old. | Node B -> Ben: 1 | Ben: !x = 1 (old)
step The link works again. Node B receives the missing change, and both copies agree. | Node A -> Node B: x = 2 | Node B: *x = 2 | Ben: -
```

While the link is cut, there is no third choice.

Partitions are not optional, because every network fails at some time. So "CA" is not a real choice for a distributed system. **PACELC** adds: else, when there is no partition, you still trade **latency** against consistency.

## Consistency levels
- **Strong (linearizable)**: every read sees the latest write.
- **Read your own writes**: you see your changes at once, others may see them later.
- **Eventual**: copies agree at some point if writes stop.

## Replication
**Replication** keeps the same data on several nodes, so that one can fail and more can answer reads. A **leader** (or primary) accepts writes, and the **followers** (or replicas) copy them.

| | Single leader | Multi-leader | Leaderless |
|---|---|---|---|
| Writes | One node | Several nodes | Any replica |
| Conflicts | None | Must be resolved | Must be resolved |
| Example | PostgreSQL, MySQL | Multi-region setups | Cassandra |

What a follower does with each log record, how failover works and how two writers are merged is explained in "One leader: replication, lag and failover" and "Many writers: conflicts, quorums and CRDTs" in the topic Distributed Systems.

**Synchronous** replication loses no data on failover but slows writes. **Asynchronous** is fast but can lose the last writes.

```seq
Client -> Primary: write, synchronous
Primary -> Replica: change
Replica --> Primary: stored
Primary --> Client: OK, two copies exist
Client -> Primary: write, asynchronous
Primary --> Client: OK, one copy exists
Primary -> Replica: change, a moment later
```

In the second case, a crash between the last two arrows loses a write that the client believes is safe.

A leaderless store asks several nodes, and the **quorum** says how many. Of N copies, W must confirm a write, and a read asks R. If `W + R > N`, each read meets at least one copy with the newest confirmed write. Common choice: N=3, W=2, R=2, which survives one node down.

```cells
Write reaches 2 of 3: *R1 = v2, *R2 = v2, R3 = v1
Read asks 2 of 3: R1 = v2, *R2 = v2, *R3 = v1
```

The read sees v1 and v2 and returns the newer one. Overlap is not a full guarantee of strong consistency. A failed write may have reached one copy, two writes can happen at the same time, and "newer" depends on how versions are compared. "Consistency models, CAP and PACELC" in the topic Distributed Systems shows such a wrong read step by step.

## Sharding
**Sharding** cuts the data into parts, one for each server (a **shard**), when one server cannot hold all data or take all writes. A rule decides which row goes where:

- **Range**: good for range queries, risk of hot spots.
- **Hash**: even spread, range queries touch all shards.
- **Consistent hashing**: nodes sit on a ring. Adding one moves only about 1/N of the keys, whereas `hash % N` moves nearly all. Virtual nodes even out the load.

900 new orders per second arrive. Where do they go?

```cells
Range by date, writes per s: 0, 0, *900
Hash of customer, writes per s: 300, 300, 300
```

All new dates belong to the last range, so two of three servers are idle.

**A hot shard** (a celebrity user): split that key further, cache it, or treat it separately.

## Unique IDs across servers
Two servers must never give the same ID to different rows. And an index is fastest when new IDs are added at its end, not at random places.

| Method | Notes |
|---|---|
| Auto increment | One database, reveals counts |
| UUID v4 | No coordination, but random order hurts index locality |
| UUID v7, ULID | Time ordered, good default |
| Snowflake | 64 bits: time + machine + sequence. Needs machine IDs and sane clocks. |

The time comes first in both layouts, so newer IDs sort after older ones.

Snowflake, 64 bits:

```fields
0:1, time in ms:41, machine:10, sequence:12
```

The 41 bits last about 69 years from a start date you choose. The 12 bits allow 4,096 IDs per machine in each millisecond.

UUID v7, 128 bits in two rows of 64:

```fields
Unix time in ms:48, version:4, random:12
var:2, random:62
```

```real
Where: A wallet app with a primary database and two replicas. The balance on the payment screen must be exact. The list of last month's payments may be a few seconds old, so it can come from a replica.
Problem: A user topped up 500, went back to the home screen and saw the old balance. Many topped up a second time and asked for a refund. The home screen read from a replica that was three seconds behind.
Fix: Read the balance from the primary for a short time after the user's own write, or show the balance returned by the top-up call. Alert when replica lag passes a limit, before customers find it.
Problem: The primary failed and a replica took over. The last seconds of writes had not been copied, so a few payments existed at the bank but not in the app.
Fix: Require one synchronous copy for the payments table. After any failover, compare your records with the bank's list. Practise this comparison, because it is the step people forget.
Story: In October 2018 a 43 second network break made GitHub promote databases on the other coast. Both sides then held writes that the other lacked. GitHub chose data integrity over speed, and service was degraded for 24 hours and 11 minutes. | https://blog.github.com/2018-10-30-oct21-post-incident-analysis/
```

@@lesson Building blocks and reliability
| Need | Component | Watch out for |
|---|---|---|
| Spread traffic | Load balancer | Must be redundant itself |
| Fast repeated reads | Redis | Invalidation, memory |
| Files and images | Object storage + CDN | Upload directly with **pre-signed URLs** |
| Work after the response | Queue + workers | Duplicates, dead letters |
| Text search | Elasticsearch | Slightly stale, fed from the DB |
| Analytics | Data warehouse | Never on the production DB |
| Scheduled jobs | Scheduler + lock | Running twice, or never |

## Stateless services
A **stateless** service remembers nothing between two requests. Keep sessions and files out of the app server. Then any instance can serve any request, and you can add, remove or replace instances freely.

## Remove single points of failure
Go through your diagram and ask "what if this box dies?" for each.

- At least two instances in different zones, behind a balancer.
- Database standby with automatic failover, and **tested** backups.
- **RPO** (recovery point objective): how much data you may lose. **RTO** (recovery time objective): how long recovery may take.

A copy is made every 30 minutes, and the database dies at minute 50:

```timeline
unit min
Service: 0-50 running; 50-80! down, RTO 30 min; 80-100 running again
Data: 0-30 in the last copy; 30-50! lost; 80-100 new data
```

Here 20 minutes of data are lost. In the worst case it would be 30, so this plan meets an RPO of 30 minutes, not 15.

In this design, no single box can stop the service for long. Watch what happens when a whole zone (one or more data centres with their own power) fails:

```graph
node Users 0.5 0 user
node Balancer pair 0.5 1 split
node App zone 1 0 2 server
node App zone 2 1 2 server
node DB zone 1 0 3 store
node DB zone 2 1 3 store
Users -> Balancer pair
Balancer pair -> App zone 1
Balancer pair -> App zone 2
App zone 1 -> DB zone 1
App zone 2 -> DB zone 1
App zone 2 -> DB zone 2
DB zone 1 -> DB zone 2
start DB zone 1: primary
start DB zone 2: standby
step Normal. The balancer spreads the requests over both zones. | Balancer pair -> App zone 1: requests | Balancer pair -> App zone 2: requests
step All writes go to the primary in zone 1. It copies each change to the standby in zone 2. | App zone 1 -> DB zone 1: write | App zone 2 -> DB zone 1: write | DB zone 1 -> DB zone 2: changes
step Zone 1 loses its power. One app server and the primary are gone at the same moment. | !App zone 1 | !DB zone 1
step The health check notices that the app in zone 1 is silent. Now all requests go to zone 2. | Balancer pair -> App zone 2: all requests | App zone 2: *all traffic
step Writes fail until the standby is promoted. Then it is the new primary. | DB zone 2: *primary
step The service goes on, but without a spare. A second failure now would stop it. | App zone 2 -> DB zone 2: write
step Zone 1 comes back. Its database must not act as primary again. It becomes the standby. | +App zone 1 | +DB zone 1 | DB zone 2 -> DB zone 1: changes | DB zone 1: *standby | App zone 2: -
```

## Availability
| Target | Downtime per year |
|---|---|
| 99% | 3.7 days |
| 99.9% | 8.8 hours |
| 99.99% | 53 minutes |

If a request needs several services one after the other (in series), all of them must work. So the availabilities multiply, and the result gets worse. With independent copies it improves, because one working copy is enough: two 99% nodes give 99.99% in theory. Shared causes such as a bad deploy lower that.

```bars
1 service at 99.9%: 8.8 hours down per year
3 in a row at 99.9%: 26 hours down per year
2 copies of one service: 0.01 hours down per year
```

The last line assumes that the two copies fail independently and that the switch is instant. Real systems do not reach it, but the direction is right: chains hurt, copies help.

## Distributed locks
A **distributed lock** lets only one of many servers do a job. It needs an expiry, or a server that crashes would block the job for ever. But with the expiry, a Redis lock can fail in another way: the holder pauses, the lock expires, and someone else takes it. For correctness use a **fencing token**, a rising number the storage checks. Often a unique constraint in the database is simpler and safer.

```timeline
unit s
Worker A: 0-10 works, token 33; 10-45! long pause; 45-55! rejected
Lock: 0-30 held by A; 30-60 held by B, token 34
Worker B: 30-45 writes, token 34
step 5 Worker A holds the lock and has token 33. Nobody else may work.
step 20 Worker A stands still, for example because its virtual machine is moved. It does not notice this.
step 30 The lock expires after 30 s. Worker B gets it, with the higher token 34, and writes.
step 45 Worker A wakes up. It believes that it still holds the lock, and sends its write with token 33.
step 50 The storage has already seen 34, so it refuses 33. The work of worker B is not overwritten.
```

Worker A does not know that it was paused. Only the storage can notice, because it has already seen token 34. "Locks, leases and coordination services" in the topic Distributed Systems shows how to build and check such tokens.

## Finishing strong
Mention monitoring, deployment, security and cost in one minute, then name the first bottleneck at 10 times the traffic.

```real
Where: A ticket site with two app servers, a standby database and a CDN. On the drawing, no single box can stop it. In practice, both servers read their settings from one small configuration service that nobody drew.
Problem: The configuration service restarted at the same time as a new release. The new servers could not start without it, and the old ones were already gone. The site was down although every box in the diagram was healthy.
Fix: Draw what is needed to **start**, not only to run. Keep the last good configuration on disk, stop a release when new servers do not become healthy, and include DNS, certificates and the login provider in the list of dependencies.
Problem: The failover to the standby database had never been tried. When it was needed, the app kept its connections to the old address for eleven minutes.
Fix: Practise a failover each quarter, first in staging and then at a quiet hour in production. Measure the time and write it down as your real recovery time.
Story: On 28 February 2017 an engineer at Amazon S3 entered one command input wrongly, and far more servers were removed than planned. Two subsystems needed a full restart, for hours. The status dashboard could not be updated, because it depended on S3. | https://aws.amazon.com/message/41926/
```

@@lesson From one server to many, step by step
Interviewers often ask "how does this grow?" Add one part at a time, and name the problem each part solves.

## The two ways to scale
| | Vertical (scale up) | Horizontal (scale out) |
|---|---|---|
| Meaning | A bigger machine | More machines |
| Good | No code change | Survives a machine failure, grows further |
| Bad | A hardware limit, still one point of failure | Needs a load balancer and shared state |
| Typical use | Databases, first step | Web and app servers |

Vertical is not a wrong answer. For a small product it is often the cheapest fix.

## The steps
1. **One server** runs the app and the database. Problem: they compete for CPU and memory, and one crash stops everything.
2. **Move the database** to its own machine. Each can now be sized separately.
3. **Add a second app server and a load balancer.** Move sessions to Redis or use signed tokens, and move uploaded files to object storage.
4. **Fix slow queries, then add a cache.** An index is cheaper than a new server.
5. **Add read replicas** when reads still overload the primary.
6. **Add a CDN** for images, scripts and video.
7. **Move slow work to a queue**, such as emails and reports.
8. **Partition or shard** when one primary cannot hold the data or the writes.

Step 3 also says "move sessions". A **session** is what the server remembers about a logged-in user. This is what goes wrong with two servers if each keeps its own sessions:

```graph
node Balancer 0.5 0 split
node App 1 0 1 server
node App 2 1 1 server
node Session store 0.5 2 store
Balancer -> App 1
Balancer -> App 2
App 1 -> Session store
App 2 -> Session store
step Asha logs in. The balancer picks App 1, which keeps her session in its own memory. | Balancer -> App 1: login | App 1: *session Asha
step Her next request goes to App 2. It has never heard of her, so she must log in again. | Balancer -> App 2: my orders | App 2: !unknown user
step Now the fix. App 1 saves the session in a store that all servers share. | App 1 -> Session store: session Asha | App 1: - | App 2: - | Session store: *session Asha
step The next request goes to App 2 again. It finds the session in the store and can answer. | Session store -> App 2: session Asha | App 2: Asha is known
step App 1 crashes. Asha notices nothing, because App 1 held nothing that others need. | !App 1 | Balancer -> App 2: my orders
```

A **signed token** is the other way: the client itself carries the proof of its login, and every server can check the signature without a store.

The whole system after all eight steps:

```graph
node Client 0 0 user
node CDN 0 1
node Load balancer 1 0
node App servers 1 1
node Redis 2 0 store
node Queue 1 2 queue
node Workers 0 2
node Primary DB 2 1 store
node Replicas 2 2 store
Client -> CDN: images, scripts
Client -> Load balancer: API calls
Load balancer -> App servers
App servers -> Redis: hot reads
App servers -> Queue: slow work
Queue -> Workers
App servers -> Primary DB: writes
Primary DB -> Replicas: change log
```

Reads that miss the cache go to the primary or to a replica. That arrow is left out to keep the picture clear.

## How a load balancer picks a server
| Algorithm | Rule | Fits |
|---|---|---|
| Round robin | Next server in turn | Similar servers, similar requests |
| Weighted round robin | Bigger servers get more turns | Mixed machine sizes |
| Least connections | Fewest active requests | Requests of very different length |
| IP or key hash | Same client, same server | Local caches, sticky sessions |

Round robin is the default in nginx. What happens inside a balancer, on layer 4 and on layer 7, is in "Load balancing and discovery from the inside" in the topic Distributed Systems.

## Worked trace
Two servers, A and B. One request arrives each second. Odd requests take 10 seconds, even requests take 1 second. On a tie, choose A.

| Request | Round robin | Active A, B | Least connections | Active A, B |
|---|---|---|---|---|
| R1 (10 s) | A | 1, 0 | A | 1, 0 |
| R2 (1 s) | B | 1, 1 | B | 1, 1 |
| R3 (10 s) | A | 2, 0 | B | 1, 1 |
| R4 (1 s) | B | 2, 1 | A | 2, 1 |
| R5 (10 s) | A | 3, 0 | A | 2, 1 |
| R6 (1 s) | B | 3, 1 | B | 2, 2 |

Round robin gave every slow request to A. Least connections noticed that B was free. The number of requests was equal in both cases, but the **work** was not.

## Health checks
An **active** check calls a URL such as `/health` every few seconds. A **passive** check watches real requests fail. After several failures the server leaves the pool, and it returns after it passes again.

Keep the check light. If `/health` fails whenever the shared database is slow, the balancer may remove **every** server at once. Many teams use a simple liveness check and a separate readiness check.

## Common mistakes
- Adding app servers when the database is the bottleneck. This sends it even more connections.
- Forgetting the connection limit: 20 app servers with a pool of 50 can open 1,000 connections.
- Keeping sessions in memory, so users are logged out when a server is replaced.

> Likely next question: "What if the load balancer itself dies?" Run at least two. They share a virtual IP that moves on failure, or DNS returns several addresses. Managed cloud balancers do this for you.

```real
Where: A small online pharmacy that grew from one rented server to six app servers behind a load balancer over two years. Each step was taken because one measured limit was reached, not because of a plan for millions of users.
Problem: After the second server was added, uploaded prescriptions "disappeared" for half the page loads. Files were saved on the disk of whichever server got the upload, and the next request often went to the other one.
Fix: Move files to object storage and sessions to a shared store **before** adding the second server. A simple test finds most of this: run two copies in staging and switch between them on every request.
Problem: A reminder email went out six times. The daily job was started by a timer inside the app, and now six copies of the app were running.
Fix: Let each run insert a row with the job name and date under a unique constraint. Only the server that succeeds does the work. Save "started" and "finished" in this row too, because a server that crashes after the insert would leave the job undone, and nobody would repeat it. Look for all timers and in-memory counters when you add a server.
```

@@lesson Choosing and growing the database
## Start from the access pattern
An **access pattern** is a way in which your app asks for data, for example "the last 20 orders of one customer". Write down the three most common queries before naming a product.

| Type | Good at | Weak at |
|---|---|---|
| Relational (PostgreSQL, MySQL) | Relations, transactions, new kinds of query | Very high write volume on one primary |
| Key-value (Redis, DynamoDB) | Reading by exact key, very fast | Filters on other fields |
| Document (MongoDB) | Nested data read as one unit | Many cross-document relations |
| Wide-column (Cassandra) | Huge write volume, known queries | Joins, ad hoc queries |
| Search (Elasticsearch) | Text search and ranking | Being the source of truth |
| Time series | Metrics by time range | General updates |
| Graph | Many hops between items | Simple lookups |

The lines are not strict. PostgreSQL stores JSON, and MongoDB supports multi-document transactions. Say "I start with PostgreSQL because orders need transactions. If one access pattern outgrows it, I move that part." Why each type behaves like this follows from how it writes to the disk. See "Choosing storage in a system design interview" in the topic Storage Engines.

## Worked example: an orders table
Assume 2 million orders a day, 500 bytes each.

```
Per day:   2M x 500 bytes  = 1 GB
Per year:  365 GB, 730 million rows (indexes are extra)
Writes:    2M / 100,000 s  = 20 per second on average
```

The write rate is easy. The table size is the real problem. The main query is "the last 20 orders of this customer".

## Step 1: the right index
This test used SQLite (the JavaScript build) with 200,000 orders and 5,000 customers. Your numbers will differ, but the pattern holds. (Native SQLite, called from Python on a laptop, was far faster: about 5.5, 0.05 and 0.02 ms.)

```sql
SELECT id, total FROM orders
WHERE customer_id = 42 ORDER BY created_at DESC LIMIT 20;
```

| Index | Query plan | Time |
|---|---|---|
| None | Scan the table, then sort | about 355 ms |
| `(customer_id)` | Search the index, then sort | about 1.3 ms |
| `(customer_id, created_at)` | Search the index, **no sort** | about 0.6 ms |

Why three or four page reads are enough for any row is drawn in "The B+ tree at page level: searches, splits and bloat" in the topic Storage Engines.

The second column is already in order inside each customer, so the database reads 20 entries and stops. The order of columns matters: this index does not help much for `WHERE created_at > ...` alone, because the entries are grouped by customer first.

```cells
Index (customer, date): 41 / 3 Dec, 41 / 9 Dec, *42 / 1 Dec, *42 / 5 Dec, *42 / 8 Dec, 43 / 2 Dec
Table order: 42 / 1 Dec, 41 / 3 Dec, 43 / 2 Dec, 42 / 5 Dec, 42 / 8 Dec, 41 / 9 Dec
```

In the index, the rows of customer 42 are neighbours and sorted by date. For "the latest first", the database reads this group backwards. In the table they are spread out.

Every index also slows writes and uses space. Add one for a real query, not for every column.

## Step 2: partition inside one database
Split `orders` by month. Each partition holds about 60 million rows (30 GB).

- Dropping an old month is quick. Deleting 60 million rows is slow.
- A query with a date filter reads only the matching partitions. This is called **pruning**.
- A query without a date must check every partition. So the customer page should ask for "last 3 months" first.

```cells
WHERE created_at >= '2026-11-10': Aug, Sep, Oct, *Nov, *Dec
WHERE customer_id = 42 only: *Aug, *Sep, *Oct, *Nov, *Dec
```

One limit to know in PostgreSQL: a primary key or unique constraint on a partitioned table must include the partition column. So `id` alone cannot be declared unique over all months.

Partitioning alone does not add write capacity. It is still one server.

## Step 3: read replicas
The primary takes writes and sends its change log to the replicas. Reads are spread over them. Replicas can be behind, so a user may save a change and then read old data. Send a user's reads to the primary for a few seconds after their own write.

```seq
User -> Primary: save name = "Asha K"
Primary --> User: OK
User -> Replica: load profile
Replica --> User: "Asha", the old name
Primary -> Replica: change arrives 2 s later
```

Replicas do not help with write load. Every replica must apply every write.

## Step 4: shard over several servers
Choose `customer_id` as the shard key. One customer's orders are then on one shard, so the main query touches one server.

```graph
node App 0 1 user
node Router 1 1
node Shard 1 2 0 store
node Shard 2 2 1 store
node Shard 3 2 2 store
App -> Router: customer 42
Router --> Shard 1
Router -> Shard 2: hash(42) is here
Router --> Shard 3
```

What becomes harder:

- "All orders for seller 9" must ask every shard. A common fix is a second copy of the data, arranged by seller and filled from events.
- A transaction across two shards needs a **saga** (one local step after the other, and a step that undoes the work if a later one fails) or **two-phase commit** (all shards first promise that they can commit, then all commit).
- A unique rule on email cannot be checked by one shard, unless email is the shard key.

> Good shard key: many different values, even traffic, and present in the most common query. `country` fails the first two. `created_at` by range sends all new writes to one shard.

```real
Where: A delivery company's `events` table, with one row for every scan of every parcel. It grows by millions of rows a day, while the `customers` table hardly changes. One database, but two very different growth problems.
Problem: Deleting scans older than a year took all night and slowed the morning. The rows were gone, but the table did not become smaller on disk, and backups kept growing.
Fix: Partition by month and drop whole partitions. Copy old months to cheap files first, if the law or the business needs them. The rule for how long to keep data belongs in the design, not in a later emergency.
Problem: The team chose a document database "for scale". Six months later finance wanted totals by shop, week and product, and each new question needed a new copy of the data.
Fix: Start with a relational database while questions are still changing. Move one table with a known, simple access pattern when measurements demand it, and keep the rest where it is.
Story: Figma wrote that its database stack had grown almost 100 times since 2020. The team first moved groups of tables to separate databases, about a dozen by the end of 2022. It released its first sharded table in September 2023. | https://www.figma.com/blog/how-figmas-databases-team-lived-to-tell-the-scale/
```

@@lesson Message queues and pub/sub
A queue lets one part of the system hand over work without waiting. The user gets a quick reply, and a short failure of the worker does not become a failure for the user.

## Three models that get confused
| | Work queue | Pub/sub | Log (stream) |
|---|---|---|---|
| Who gets a message | One worker | Every subscriber | Every consumer group |
| After reading | Removed once acknowledged | Removed per subscription | Kept for a set time |
| Read again later | Usually no | Usually no | Yes, move the offset back |
| Example | RabbitMQ queue, SQS | SNS, Redis Pub/Sub | Kafka |

The **offset** is the position up to which a reader has read. A **consumer group** is a team of workers that share the work, so each message goes to one of them. Products overlap, and RabbitMQ can do pub/sub too. Redis Pub/Sub stores nothing: a subscriber that is offline misses the message. How a broker stores a message, and when it can still lose one, is in "Logs and queues inside: Kafka, RabbitMQ, SQS" in the topic Distributed Systems.

## One order, three reactions
```graph
node Order service 0 1
node order.placed 1 1 queue
node Email service 2 0
node Stock service 2 1
node Analytics 2 2
Order service -> order.placed: publish once
order.placed -> Email service: copy
order.placed -> Stock service: copy
order.placed -> Analytics: copy
```

The order service does not know its readers. Adding a fourth reader needs no change to it.

## What happens to one message
```seq
Order -> Broker: publish order 881
Broker --> Order: stored
Broker -> Worker: deliver order 881
note: Worker sends the email, then crashes
note: No ack arrives, so the message is released
Broker -> Worker: deliver order 881 again
Worker --> Broker: ack
```

An **ack** (acknowledgement) tells the broker that the work is done. Here it was missing, so the email was sent twice. This is **at-least-once** delivery. If the worker acknowledges *before* the work, a crash loses the message instead: **at-most-once**.

You cannot remove this choice with configuration alone when the work touches an outside system. So use at-least-once and make the consumer **idempotent**: handling the same message twice has the same result as handling it once. For this, it remembers the IDs of the messages it has done:

```sql
BEGIN;
INSERT INTO processed(message_id) VALUES ('m-881')   -- unique key
ON CONFLICT DO NOTHING;                              -- PostgreSQL, SQLite
-- 0 rows inserted: a duplicate. COMMIT, acknowledge, stop.
-- 1 row inserted: make the business change here.
COMMIT;                                              -- then acknowledge
```

For an email provider, pass the message ID as an idempotency key if the provider supports one.

The table `processed` grows for ever unless you clean it. Delete rows that are older than the longest time after which a message can still come back: the retention time of the queue, plus the time you allow for replays from the dead letter queue.

## Sizing a backlog
Producers send 500 messages per second for a 10 minute peak. There are 10 workers, and each handles 40 per second.

```
Capacity:       10 x 40             = 400 per second
Growth:         500 - 400           = 100 per second
After 10 min:   100 x 600 s         = 60,000 waiting
After the peak, 200 per second arrive:
Drain rate:     400 - 200           = 200 per second
Time to empty:  60,000 / 200        = 300 s = 5 minutes
```

**Say aloud:** "A 5 minute delay is fine for receipts. It is not fine for OTP codes, so those get their own queue."

```bars
Waiting at minute 5: 30,000
Waiting at minute 10: 60,000
Waiting at minute 12.5: 30,000
Waiting at minute 15: 0
```

## Ordering
With several workers, message 2 can finish before message 1. Kafka keeps order only **inside one partition**. Use `order_id` as the message key, so all events of one order go to one partition. The limit is that, in a normal consumer group, one partition is read by at most one consumer, so 12 partitions means at most 12 useful consumers.

```cells
Partition 0 (Consumer 1): #7 placed, #9 placed, #7 paid, #7 shipped
Partition 1 (Consumer 2): #8 placed, #5 paid, #8 paid
```

All events of order 7 are in one partition, in the right order. Nothing is promised about order 7 compared with order 8.

**A retry can break this order.** If "#7 paid" fails and goes to a retry queue, "#7 shipped" is handled first. You have three choices: stop the partition until the message succeeds (safe, but everyone behind it waits), set aside all later messages of the same key, or give each event a version number and let the consumer refuse or park one that comes too early.

## Messages that always fail
A message with bad data fails again and again. Retry a few times with growing delays, then move it to a **dead letter queue**. Alert on it, fix the cause, and replay the messages.

```graph
node Queue 0 0 queue
node Worker 1 0 server
node Dead letters 1 1 archive
node Engineer 0 1 user
Queue -> Worker
Worker -> Dead letters
Dead letters -> Engineer
Engineer -> Queue
start Queue: m1, m2, m3
step The worker takes m1. Until the ack arrives, the queue keeps m1 but shows it to nobody else. | Queue -> Worker: m1 | Queue: ~m1, m2, m3 | Worker: m1
step The work is done. The worker sends the ack, and the queue deletes m1. | Worker -> Queue: ack m1 | Queue: m2, m3 | Worker: -
step Message m2 contains bad data. The worker cannot handle it. | Queue -> Worker: m2 | Queue: ~m2, m3 | Worker: !m2
step m2 must wait before its next try. So m3 can go first, and one bad message does not stop the others. | Worker -> Queue: m2 failed | Queue: m3, !m2 later | Worker: -
step m3 is done. Tries 2 to 5 of m2 fail too. Waiting does not repair bad data. | Queue -> Worker: m2 for try 5 | Queue: ~m2 | Worker: !m2
step After the fifth failure, m2 is moved to the dead letters. The queue is free for good messages. | Worker -> Dead letters: m2 | Queue: - | Worker: - | Dead letters: *m2
step An alert goes to an engineer, who finds the cause and fixes it. | Dead letters -> Engineer: alert | Engineer: *fixes the cause
step Then m2 is sent back to the queue. The next try can succeed. | Engineer -> Queue: replay m2 | Dead letters: - | Queue: *m2 | Engineer: -
```

## Common mistakes
- Using a queue when the user needs the answer now, such as checking a password.
- Saving to the database and then publishing as two separate steps. A crash between them loses the event. The **outbox pattern** saves the event in the same transaction.
- Putting a 20 MB file in a message. Store the file and send its ID.
- Watching only queue length. Also watch the age of the oldest message.

The outbox pattern, with a crash at the two worst moments:

```graph
node Order service 0 0 server
node Database 1 0 store
node Relay job 1 1 repeat
node Broker 0 1 queue
Order service -> Database
Relay job -> Database
Relay job -> Broker
step One transaction saves the order and an event row. Either both exist or neither. | Order service -> Database: order + event | Database: *order 881, *event 881
step The order service crashes now. The event is not lost, because it is already in the database. | !Order service | Database: order 881, event 881
step The relay job looks for new events and finds this one. | Database -> Relay job: event 881 | Relay job: event 881
step It publishes the event, but crashes before it can mark the event as sent. | Relay job -> Broker: event 881 | Broker: *event 881 | !Relay job | Relay job: -
step After the restart, the event still looks new, so the relay reads it again. | +Relay job | Database -> Relay job: event 881 | Relay job: event 881
step It publishes the event a second time. A duplicate is the price for never losing an event. | Relay job -> Broker: event 881 | Broker: event 881, !event 881 again | Relay job: -
step This time the relay marks the event as sent, and it stays quiet from now on. | Relay job -> Database: mark as sent | Database: order 881, ~event 881 sent
```

Because of such duplicates, consumers must still be idempotent.

> Likely next question: "What if the queue fills up?" Slow the producers down, reject low-value work, or add consumers. Accepting everything only moves the crash to a later time.

```real
Where: A photo printing shop. The upload replies at once, and a queue feeds the workers that resize images, check quality and send the order to the printer. Before holidays, the queue simply gets longer, and nobody sees an error.
Problem: One damaged photo crashed the worker. The message came back, crashed the next worker, and so on. The queue stood still for everyone because of one file, while CPU and memory looked normal.
Fix: Count the attempts per message and move it to a dead letter queue after five. Alert on that queue, keep the file for study, and make sure the worker catches the error instead of dying.
Problem: The database became slow for ten minutes. Producers kept sending, the broker's memory filled up, and even after the database recovered, the queue did not.
Fix: Set a maximum length and decide what happens at the limit: refuse low-value jobs or store them elsewhere. Alert on the **age** of the oldest message, and test how the broker behaves when it is full.
Story: Slack described an outage of its Redis job queue. Slow databases let jobs pile up until Redis reached its memory limit, and taking a job out also needed free memory. The team then put Kafka in front of Redis. | https://slack.engineering/scaling-slacks-job-queue/
```

@@lesson Consistent hashing, leader election and consensus
## The problem with hash % N
Four cache servers store keys by `hash(key) % 4`. (The ring example below uses three servers, to stay small.) You add a fifth. Now the rule is `% 5`, and most keys point to a different server. The cache is almost empty for a while, and the database takes the traffic.

## The ring
1. Imagine the hash values as a circle.
2. Place each server on the circle by hashing its name.
3. Hash the key. Walk clockwise to the first server. That server owns the key.

Example with a circle from 0 to 99: A is at 10, B at 40, C at 75.

| Key hash | Owner | After adding D at 60 |
|---|---|---|
| 25 | B | B |
| 50 | C | **D** |
| 70 | C | C |
| 90 | A (wraps round) | A |

Only the keys between 40 and 60 move, and they all come from C.

The same circle, cut open at 0 and drawn as a line:

```timeline
Before: 0-10 A; 10-40 B; 40-75 C; 75-100 A
After adding D: 0-10 A; 10-40 B; 40-60 D; 60-75 C; 75-100 A
```

## Virtual nodes
With one point per server, the gaps are uneven. So each server gets many points, called virtual nodes.

A small test script placed 100,000 keys, going from 4 servers to 5:

| Method | Keys moved | Smallest and largest share with 4 servers |
|---|---|---|
| `hash % N` | 79.7% | about even |
| Ring, 1 point each | 17.3% | 1.3% and 55.4% |
| Ring, 100 points each | 19.6% | 24.3% and 25.7% |

The ideal is 1/5, or 20%. The lookup is a binary search:

```js
function lookup(ring, key) {            // ring is sorted by pos
  const h = hash(key);
  let lo = 0, hi = ring.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (ring[m].pos < h) lo = m + 1; else hi = m;
  }
  return ring[lo % ring.length].node;   // past the end: go to the start
}
```

```python
from bisect import bisect_left

def lookup(ring, h):                    # ring: list of (position, node), sorted
    i = bisect_left(ring, (h,))         # first entry with position >= h
    return ring[i % len(ring)][1]       # past the end: go to the start

ring = [(10, "A"), (40, "B"), (75, "C")]
print([lookup(ring, h) for h in (25, 50, 70, 90)])      # ['B', 'C', 'C', 'A']
```

```java
import java.util.List;
import java.util.TreeMap;

public class Ring {
    static String lookup(TreeMap<Integer, String> ring, int h) {
        var e = ring.ceilingEntry(h);                       // first position >= h
        return (e != null ? e : ring.firstEntry()).getValue();   // past the end: the start
    }
    public static void main(String[] args) {
        var ring = new TreeMap<Integer, String>();
        ring.put(10, "A"); ring.put(40, "B"); ring.put(75, "C");
        for (int h : List.of(25, 50, 70, 90)) System.out.print(lookup(ring, h) + " ");   // B C C A
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <string>

std::string lookup(const std::map<int, std::string>& ring, int h) {
    auto it = ring.lower_bound(h);                          // first position >= h
    return (it != ring.end() ? it : ring.begin())->second;  // past the end: the start
}

int main() {
    std::map<int, std::string> ring{{10, "A"}, {40, "B"}, {75, "C"}};
    for (int h : {25, 50, 70, 90}) std::cout << lookup(ring, h) << ' ';     // B C C A
}
```

Each language has the sorted structure ready: `bisect` on a list in Python, `TreeMap` in Java, `std::map` in C++. Do not use the built-in string hash of Python for the positions. It changes with every start of the process, so two servers would build two different rings.

For replicas, continue clockwise and take the next two **different** servers. Consistent hashing does not solve a hot key: one popular key still lives on one server.

```viz ring
```


## Why elect a leader?
Some work must be done by one node at a time: accepting writes, or running a schedule. A fixed leader is a single point of failure, so the nodes choose one and replace it when it dies.

## How Raft elects, in outline
1. The leader sends regular **heartbeats**.
2. A follower that hears nothing for a random timeout becomes a **candidate**. It raises the **term** number and asks for votes.
3. Each node keeps a **log**, the ordered list of all writes. It gives one vote per term, and only to a candidate whose log is at least as up to date as its own. So a node that misses confirmed writes cannot win.
4. A **majority** of votes makes it leader. The random timeouts make a tied vote unlikely.
5. An old leader that comes back sees a higher term and steps down.

```graph
node Follower 0 0
node Candidate 2 0
node Leader 1 1
Follower -> Candidate: no heartbeat
Candidate -> Follower: other leader found
Candidate -> Leader: majority of votes
Leader -> Follower: sees a higher term
```

```seq
Node B -> Node A: vote for me, term 5
Node B -> Node C: vote for me, term 5
Node C --> Node B: yes
note: B has 2 of 3 votes, its own and C's
Node B -> Node C: heartbeat, term 5
```

In this picture Node A was the leader and is down, so it does not answer.

## Why a majority?
Two majorities always share at least one node, and each node votes only once per term. So two leaders cannot be elected in the same term.

| Nodes | Majority | Failures survived |
|---|---|---|
| 3 | 2 | 1 |
| 4 | 3 | 1 |
| 5 | 3 | 2 |

Four nodes survive no more failures than three. That is why clusters usually have an odd number.

**Consensus** means the nodes agree on one value, or one ordered log, even when some fail. A write is committed when a majority has stored it. (Raft adds one condition: a leader counts copies only for entries of its **own** term. Older entries are committed together with the first new one. "Consensus: Raft from election to snapshot" in the topic Distributed Systems shows the case that needs this rule.) You rarely write this yourself. Use etcd, ZooKeeper or Consul, or a database that has it built in.

A network cut through five nodes. A and B are on the smaller side:

```graph
node Node A 0 0.5 server
node Node B 0 1.5 server
node Node D 1 0 server
node Node C 1 1 server
node Node E 1 2 server
Node A -> Node B
Node A -> Node C
Node A -> Node D
Node A -> Node E
Node B -> Node C
Node C -> Node D
Node C -> Node E
start Node A: leader term 4
start Node B: term 4
start Node C: term 4
start Node D: term 4
start Node E: term 4
step Normal. Node A is the leader of term 4. Its heartbeats tell the others that it is alive. | Node A -> Node B: heartbeat | Node A -> Node C: heartbeat | Node A -> Node D: heartbeat | Node A -> Node E: heartbeat
step The network is cut. Node A still reaches B, but its heartbeats to C, D and E get lost. | Node A -> Node B: heartbeat | Node A -x Node C: heartbeat | Node A -x Node D: heartbeat | Node A -x Node E: heartbeat
step Node C hears nothing until its timeout ends. It raises the term to 5 and asks for votes. | Node C: *candidate term 5 | Node C -> Node D: vote for me | Node C -> Node E: vote for me
step D and E say yes. With its own vote, C has 3 of 5. That is a majority, so C is the new leader. | Node D -> Node C: yes | Node E -> Node C: yes | Node C: *leader term 5 | Node D: term 5 | Node E: term 5
step Node A does not know this. It accepts write x, but finds only 2 of 5 nodes, so it never confirms x. | Node A -> Node B: write x | Node A: leader term 4, !x | Node B: term 4, !x
step Node C accepts write y. 3 of 5 nodes store it, so y is confirmed. | Node C -> Node D: write y | Node C -> Node E: write y | Node C: leader term 5, *y | Node D: term 5, *y | Node E: term 5, *y
step The cut is repaired. A sees the higher term and steps down. The unconfirmed x is removed, and y is copied. | Node C -> Node A: term 5 and y | Node C -> Node B: term 5 and y | Node A: term 5, *y | Node B: term 5, *y
```

At one moment there were two leaders, but only one of them could confirm a write.

> Likely next question: "What is split brain?" Two nodes both act as leader after a network cut. Majority voting stops the smaller side from committing. An old leader may still *believe* it leads for a moment, so outside systems should check a fencing token, a number that grows with each new leader. Raft's term can serve as this number.

```real
Where: A group of five cache servers for a travel search, and a small three-node cluster that decides which server runs the nightly price import. The first uses a hash ring, the second uses majority votes.
Problem: One cache server was replaced and got a new name. On the ring, names decide the positions. So the fifth of the old server was gone, and the new positions also took keys from the other four. About a third of all keys had no cached value, and the price database had its busiest hour of the year.
Fix: Give each place on the ring a fixed logical name and let a new machine take over the name. Warm the cache by copying keys before the switch, and limit how many misses may reach the database at once.
Problem: The leader paused for 40 seconds, and a second node started the same import. Both wrote prices, and some hotels got yesterday's price at the end.
Fix: Save the leadership number, the term, with each import, and let the database refuse a lower one. The election gives you *usually* one leader. The check in the database makes a second one harmless.
Story: On 2 November 2020 a network switch at Cloudflare failed only partly. In an etcd cluster, one node kept calling elections and the cluster could not accept writes. API and dashboard were affected for 6 hours and 33 minutes. | https://blog.cloudflare.com/a-byzantine-failure-in-the-real-world/
```

@@lesson Low-level design: SOLID and patterns
## HLD and LLD
| | High-level design | Low-level design |
|---|---|---|
| Question | Which parts, and how do they talk? | How is one part built inside? |
| Output | Boxes, data flow, storage choice | Classes, methods, tables |
| Example | "Booking service, Redis, PostgreSQL" | `Seat`, `Booking`, `hold()` |
| Judged on | Scale, failure, trade-offs | Clean code, easy change, correct state |

At 0 to 3 years, LLD rounds are common because they are close to daily work. This lesson is the short version. The topic Low-Level Design: SOLID and Patterns has every principle and pattern with code in Python and Java.

## A method for the LLD round
1. Ask for the rules. What types exist? What may change later?
2. List the nouns (classes) and verbs (methods).
3. Give each class one job. Decide who owns which data.
4. Write the main flow first, then the errors.
5. Ask "what is likely to change?" and put only that behind an interface.
6. Say what happens when two threads call it at once.

## SOLID in plain words
| Letter | Rule | Sign that it is broken |
|---|---|---|
| **S** Single responsibility | One reason to change | `Order` also builds the PDF and sends mail |
| **O** Open/closed | Add behaviour without editing old code | A growing `if type == ...` chain |
| **L** Liskov substitution | A subclass works wherever the parent does | `Penguin.fly()` throws an error |
| **I** Interface segregation | Small interfaces | Empty methods written only to satisfy one |
| **D** Dependency inversion | Depend on an abstraction, not a detail | `new SmtpClient()` inside business logic |

## Before and after
```js
// Before: hard to test, and every new channel edits this class
class OrderService {
  confirm(order) {
    if (order.channel === 'email') new SmtpClient().send(order.contact);
    else if (order.channel === 'sms') new SmsGateway().text(order.contact);
  }
}
```

```js
class EmailSender { send(to, text) { return `email to ${to}: ${text}`; } }
class SmsSender   { send(to, text) { return `sms to ${to}: ${text}`; } }

class OrderService {
  constructor(sender) { this.sender = sender; }
  confirm(order) {
    return this.sender.send(order.contact, `order ${order.id} confirmed`);
  }
}

const senders = { email: new EmailSender(), sms: new SmsSender() };
new OrderService(senders.sms).confirm({ id: 7, contact: '555-0100' });
// sms to 555-0100: order 7 confirmed
```

A new channel is a new class and one new entry in `senders`. `OrderService` does not change, and a test can pass a fake sender. This shows S, O and D together.

```graph
node OrderService 1 0
node Sender 1 1
node EmailSender 0 2
node SmsSender 1 2
node FakeSender 2 2
OrderService -> Sender: calls send()
EmailSender --> Sender: implements
SmsSender --> Sender
FakeSender --> Sender: for tests
```

`Sender` is the idea all classes share. JavaScript has no `interface` keyword. In Java or TypeScript you would write it as an interface. Notice that no arrow goes from `OrderService` to a concrete class. That is dependency inversion.

## Patterns worth knowing
| Pattern | Problem it solves | Everyday example |
|---|---|---|
| **Strategy** | Swap one algorithm | Pricing rules, senders above |
| **Factory** | Choose which class to create | Vehicle from a type string |
| **Observer** | Tell others that something happened | Order placed, so update stock and mail |
| **Decorator** | Add behaviour around an object | Logging or retry around a client |
| **Adapter** | Fit an outside API to yours | One wrapper per payment provider |
| **State** | Behaviour depends on status | Vending machine, order status |
| **Singleton** | Only one instance | Configuration, connection pool |

They fall into three groups: creational (Factory, Singleton), structural (Decorator, Adapter) and behavioural (Strategy, Observer, State).

**Singleton** needs care. It is hidden global state, it makes tests affect each other, and it is one per *process*, not one per system. Creating one object at startup and passing it in is usually cleaner.

## Common mistakes
- Using a pattern first and looking for a problem later. For two fixed cases, an `if` is fine.
- Deep inheritance. Prefer **composition**: a `Car` *has an* engine. Use inheritance only for a true "is a" relation.
- Classes with only getters and setters, and one huge "Manager" with all the logic.
- Using floating point for money. Store the smallest unit as an integer.

> Likely next question: "Now add a new vehicle type or a weekend price." If you must edit many classes, the boundary is in the wrong place.

```real
Where: The discount code of a clothing shop. It started as one `if` for "10% off". After a year it knew about members, seasons, coupons and staff, and it was one method with 400 lines that everyone was afraid to edit.
Problem: The rule "buy two, get one free" was added and broke the staff discount. No test failed, because the method also read the date and the database, and nobody could test one rule alone.
Fix: Make each rule a small class with one method, `apply(cart)`, and give the date in from outside. A list decides the order of the rules. Each rule has its own tests, and a few more tests cover combinations.
Problem: The next developer liked patterns too much. A form with two fixed export types got a factory, an abstract base class and seven files. New colleagues needed an hour to find the line that writes the file.
Fix: Add an interface when the second or third real case arrives, not before. In a review, ask "which change does this make easier?" If nobody can name one, take the simpler version.
```

@@lesson Concurrency, monitoring, security, and better answers
These four points turn a drawing into a design that could really run.

## Concurrency: the lost update
This program has one item in stock and two buyers.

```js
let stock = 1;
const pause = () => new Promise(r => setTimeout(r, 10));  // a database call

async function buy(user) {
  const seen = stock;            // read
  await pause();                 // the other request runs here
  if (seen > 0) { stock = seen - 1; return user + ' bought it'; }
  return user + ' sold out';
}
Promise.all([buy('Asha'), buy('Ben')])
  .then(r => console.log(r, 'stock =', stock));
// [ 'Asha bought it', 'Ben bought it' ] stock = 0
```

```python
import asyncio

stock = 1

async def buy(user):
    global stock
    seen = stock                    # read
    await asyncio.sleep(0.01)       # a database call: the other request runs here
    if seen > 0:
        stock = seen - 1            # write, based on an old value
        return user + " bought it"
    return user + " sold out"

async def main():
    print(await asyncio.gather(buy("Asha"), buy("Ben")), "stock =", stock)

asyncio.run(main())
# ['Asha bought it', 'Ben bought it'] stock = 0
```

```java
import java.util.concurrent.CompletableFuture;

public class LostUpdate {
    static volatile int stock = 1;            // volatile does not help: read and write are two steps

    static String buy(String user) {
        int seen = stock;                     // read
        try { Thread.sleep(10); }             // a database call: the other thread runs here
        catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        if (seen > 0) { stock = seen - 1; return user + " bought it"; }
        return user + " sold out";
    }

    public static void main(String[] args) {
        var a = CompletableFuture.supplyAsync(() -> buy("Asha"));
        var b = CompletableFuture.supplyAsync(() -> buy("Ben"));
        System.out.println(a.join() + ", " + b.join() + ", stock = " + stock);
        // Asha bought it, Ben bought it, stock = 0
    }
}
```

```cpp
#include <atomic>
#include <chrono>
#include <iostream>
#include <string>
#include <thread>

std::atomic<int> stock{1};                    // atomic, and still wrong: check and write are two steps

std::string buy(const std::string& user) {
    int seen = stock.load();                  // read
    std::this_thread::sleep_for(std::chrono::milliseconds(10));   // a database call
    if (seen > 0) { stock.store(seen - 1); return user + " bought it"; }
    return user + " sold out";
}

int main() {
    std::string a, b;
    std::thread t1([&] { a = buy("Asha"); }), t2([&] { b = buy("Ben"); });
    t1.join(); t2.join();
    std::cout << a << ", " << b << ", stock = " << stock << "\n";
    // Asha bought it, Ben bought it, stock = 0
}
```

Both read 1 before either wrote 0. This is a **race condition**: the result depends on timing. It happened here in one thread, so "JavaScript is single threaded" is not protection. Neither is the GIL in Python: the other request runs at the `await`. In Java and C++ the single steps are safe here (`volatile`, `std::atomic`), and the result is still wrong, because the check and the write are **two** steps. In C++, a plain `int` changed by two threads would be even worse: undefined behaviour.

```timeline
unit ms
Asha: 0-3 read 1; 3-10 wait; 10-13 write 0
Ben: 1-4 read 1; 4-11 wait; 11-14! write 0
```

Either nobody can come between the check and the write, or the write notices that somebody did:

| Fix | How | When |
|---|---|---|
| Atomic update | `UPDATE ... SET n = n - 1 WHERE n > 0` | Best default for counters |
| Pessimistic lock | `SELECT ... FOR UPDATE` | Conflicts are common |
| Optimistic lock | `UPDATE ... WHERE version = 7`, retry if 0 rows | Conflicts are rare |
| In-process lock | `synchronized`, mutex | Only one server owns the data |

The **atomic update** puts check and write into one statement, so the database does both in one step. The **pessimistic lock** makes everybody else who wants to change the row wait until you are done. The **optimistic lock** lets everybody read, and saves only if the row still has the version that was read.

An in-process lock does nothing once you run two servers. "Race conditions: how two correct threads give a wrong result" and "Beyond one process: why your lock does not protect two servers" in the topic Concurrency go through each fix from the inside.

A **deadlock** is two holders each waiting for the other. Take locks in the same order everywhere, for example by account ID from low to high, and keep transactions short.

```graph
node Transfer 1 0 0 arrow-left-right
node Account A 0 1 store
node Account B 1 0 store
node Transfer 2 1 1 arrow-left-right
Transfer 1 -> Account A
Transfer 1 -> Account B
Transfer 2 -> Account B
Transfer 2 -> Account A
step Transfer 1 locks account A. Nobody else may change this row now. | Transfer 1 -> Account A: lock | Account A: *locked by 1
step At the same time, Transfer 2 locks account B. | Transfer 2 -> Account B: lock | Account B: *locked by 2
step Transfer 1 also needs account B. Transfer 2 holds it, so Transfer 1 waits. | Transfer 1 -> Account B: lock | Transfer 1: !waits for B
step Transfer 2 also needs account A, and waits too. Each one holds what the other needs. | Transfer 2 -> Account A: lock | Transfer 2: !waits for A
step The database finds the circle and cancels Transfer 2. So account B is free again. | !Transfer 2 | Transfer 2: cancelled | Account B: -
step Transfer 1 gets the lock on account B and can finish. | Transfer 1 -> Account B: lock | Account B: *locked by 1 | Transfer 1: done
step Both accounts are free. The app runs Transfer 2 once more, and now it succeeds. | Account A: - | Account B: - | +Transfer 2 | Transfer 2: done
```

If both transfers lock account A first, one waits for the other at the start, and the circle cannot appear. Databases detect a deadlock and cancel one transaction, so your code should be ready to run it again.

## Monitoring
Watch four signals for each service: **latency** (how long answers take), **traffic** (how many requests come), **errors**, and **saturation** (how full the service is, for example its queue or its memory). Use percentiles, not only the average. If 98 requests take 50 ms and 2 take 5 seconds, the average is 149 ms and the median is 50 ms. Only **p99** shows the 5 second users. Sort all times: 99% of them are at or below p99, and the median (p50) is the one in the middle.

- **Metrics** tell you that something is wrong.
- **Traces** tell you where the time went.
- **Logs** tell you why. Put a request ID in every line.

What these three cost, and how they work inside, is in the lesson "Observability from the inside: metrics, logs, traces" later in this topic.

A trace shows at once which part to look at:

```timeline
unit ms
Gateway: 0-420 whole request
Order service: 10-410 POST /orders
Database: 20-50 read
Payment call: 60-390! 330 of 420 ms
```

Alert on what users feel, such as the error rate at checkout. Add one business number, such as orders per minute. It catches faults that technical graphs miss.

## Security in the design
```flow
Client > TLS > Gateway: auth + rate limit > Service: may this user? > Database: least rights
```

1. **Authentication** asks who you are. **Authorisation** asks what you may do. Check ownership on the server: `GET /orders/881` must confirm that order 881 belongs to this user.
2. Validate input, and use parameterised queries.
3. Hash passwords with Argon2id or bcrypt. Encryption is the wrong tool, because it can be reversed.
4. Keep secrets in a secret manager, not in code. Keep the database on a private network.
5. Do not log tokens, passwords or card numbers.

## Weak answers, improved
| Weak | Better |
|---|---|
| "I will use Kafka." | "Emails can wait, so I put them on a queue. Any durable queue works at 50 per second." |
| "NoSQL, because it scales." | "Every read is by code, and there are no joins. A key-value store fits. SQL would also manage 4,000 reads per second with a cache." |
| "We add a cache." | "I cache the product page for 60 seconds. Price is read again from the database at checkout." |
| "The database is replicated, so it is safe." | "Replication covers a dead server. It also copies a wrong `DELETE`, so I need backups too." |
| "Microservices." | "One service with clear modules. I would split out video processing first, because it needs different machines." |
| "It never fails." | "If Redis is down, reads go to the database. I limit that traffic so the database survives." |

The better answers share one form: **requirement, choice, cost, failure**.

## A last check before you say "done"
- Did every requirement from the first five minutes get an answer?
- What happens if each box is slow, not only if it is dead?
- What happens if the same request arrives twice?
- What breaks first at 10 times the load?

> If you do not know a product, say what property you need: "a durable queue with retries and a dead letter queue". This is a fully acceptable answer.

```real
Where: The coupon page of a pizza shop. "First 100 customers get one free." For most of the year nothing happens at the same moment. On the campaign day, 500 people press the button within one second.
Problem: The shop gave away 137 pizzas. The code read the counter, compared it with 100 and then wrote the new value. Between the read and the write, other requests read the same old number.
Fix: Use one conditional statement, `UPDATE coupons SET used = used + 1 WHERE id = 5 AND used < 100`, and check that one row changed. Repeat the test with 200 parallel requests, because one click at a time never shows this fault.
Problem: The error rate looked fine during the campaign, but orders fell to zero. The button did nothing on one phone model, so no request and no error reached the server.
Fix: Alert on a business number too, such as orders per minute compared with last week. It notices problems that happen before the first request arrives.
Story: In 2015 a security researcher sent the same Starbucks gift card transfer from two browser sessions at once. After several tries, a card with 5 dollars produced two transfers of 5 dollars. He recommends a row lock with `FOR UPDATE`. | https://sakurity.com/blog/2015/05/21/starbucks.html
```

@@lesson Overload: queues, backpressure and autoscaling
A strong follow-up is: "You planned for 1,000 requests per second. What happens at 1,500?" Many candidates answer "it autoscales". That is only part of the answer.

## Why it breaks suddenly
Requests do not arrive evenly. When a server is nearly full, each small burst has to wait for the one before. A simple model of one worker with random arrivals gives this response time, compared with an idle system:

```bars
50% busy: 2 times
80% busy: 5 times
90% busy: 10 times
95% busy: 20 times
```

The formula is `1 / (1 - utilisation)`, and **utilisation** is the busy share of the time. At 90% it gives 1 / 0.1 = 10. Real servers have many workers and bend later, but the shape is the same: slow, slow, then a wall. So plan for about 60% at the peak, and count this with one machine or one zone already missing. Not 95%.

## The vicious circle
```graph
node Clients 0 0 users
node Queue 1 1 queue
node Server 2 0 server
Clients -> Queue
Queue -> Server
Server --> Clients
step Normal load. Requests arrive, wait for a moment and are answered. | Queue: A | Server: B
step A burst arrives, faster than the server can work. The queue grows. | Clients -> Queue: C, D, E | Queue: A, *C, *D, *E
step Client A has waited too long. It gives up, but its request stays in the queue. | Queue: !A, C, D, E | *Clients
step Client A tries again. The queue now holds A twice: more load, but no new customer. | Clients -> Queue: A again | Queue: !A, C, D, E, *A again
step The server works on the old A. Nobody is waiting for that answer any more. | Queue -> Server: A | Server: !A | Queue: C, D, E, A again
step The answer arrives too late and is thrown away. Meanwhile C has given up too. | Server -x Clients: answer A | Queue: !C, D, E, A again
step The server is 100% busy, but hardly any work is useful. More load now means fewer good answers. | !Server | Queue: !C, !D, !E, !A again
```

The server still works on requests whose clients have left. So the useful output *falls* while the load rises. Retries also multiply along a chain. If three layers each try 3 times, one click can become 27 calls to the database. **Retry in one layer only**, with **backoff** (each pause is longer than the last) and **jitter** (a random part in each pause, so that not all clients return at the same moment). "Overload and resilience: retries, breakers, shedding, cells" in the topic Distributed Systems calculates when such a circle no longer ends by itself.

## Five defences, from the outside in
1. **Rate limit** per client at the gateway. A client that sends too much gets the status 429, "too many requests".
2. **Limit every queue and pool.** An endless queue only turns errors into very long waits.
3. **Load shedding**: when full, reject at once with 503, "service unavailable". A fast "no" is better than a slow timeout.
4. **Reduced service**: switch off recommendations, serve older cached data, keep checkout alive.
5. **Autoscaling** adds capacity, if the app servers are the limit.

**Backpressure** is the general idea: a slow part tells the part before it to slow down, instead of silently collecting work.

## Autoscaling is not instant
```timeline
unit min
Traffic: 0-4 normal; 4-20 double
New servers: 4-9! start and warm up; 9-20 help
Shedding: 4-9 reject the extra requests; 9-20 off
step 2 Normal traffic. The servers that run are enough.
step 4 The traffic doubles within a moment. New servers are ordered, but they are not ready.
step 7 The dangerous gap: double load, old capacity. Only rejecting the extra requests keeps the service alive.
step 9 The new servers are warm and take their share. Nothing has to be rejected any more.
```

The times are an example. Measure your own. The point is the gap: other defences must carry the first minutes.

- Pick a metric that follows the load: CPU for calculation, queue age for workers, requests in progress for services that wait a lot.
- Scale out quickly and scale in slowly, so the number of servers does not swing.
- For known events, such as a sale at 10:00, scale **before** it.
- Check the limit behind it. Twice as many app servers open twice as many database connections.

## Test it
A **load test** checks the expected peak. A **stress test** goes on until something breaks, so you know which part breaks first and how. A **soak test** runs for hours and finds memory leaks. Use realistic data: a test that reads one product measures only the cache.

> Likely next question: "Which requests do you reject first?" The ones that cost the business least: background refreshes, crawlers, free plans. Keep login, payment and health checks. Decide this before the incident, not during it.

```real
Where: The website of a railway company at the minute when holiday tickets go on sale. Load does not rise slowly. It jumps from normal to twenty times normal, and stays there because people keep pressing reload.
Problem: The servers accepted all requests, so each one waited 40 seconds, longer than the browser's patience. Users reloaded, and the servers finished work for people who had already left. Hardly anybody got a ticket.
Fix: Let in only as many users as the system can serve, and show the others a simple waiting page from the CDN. A position number that moves stops the reloading. Inside, short queues reject at once.
Problem: Autoscaling did not react. The threads were all waiting for the database, so CPU stood at 15%, and the scaling rule even removed two servers.
Fix: Scale on busy threads or requests in progress, not only on CPU. Set a minimum before a known event, and never scale in while the error rate is high.
Story: On 4 January 2021 Slack's cloud network links were overloaded. Threads waited, CPU fell, and autoscaling first **removed** servers. Then it tried to add 1,200 in 14 minutes, and the service that prepares new servers hit its own limits. | https://slack.engineering/slacks-outage-on-january-4th-2021/
```

@@lesson Where data lives: files, copies and regions
## Three kinds of storage
A server can use a disk in three ways. **Block** storage is a raw disk that the server formats itself. **File** storage is a shared folder on the network. **Object** storage is a service that keeps whole files under a name, the key, and is used over HTTP.

| | Block | File | Object |
|---|---|---|---|
| Looks like | A raw disk | Folders over the network | Key, content and metadata over HTTP |
| Change a part | Yes | Yes | Normally the whole object is replaced |
| Shared by servers | Usually one | Yes | Yes |
| Example | Disk of a database server | NFS share | Amazon S3 |
| Use | Databases | Older apps that need shared folders | Images, video, backups |

Do not put large images in the main database. They make backups slow and push useful rows out of memory. Store the file in object storage and keep its **key** in the row. If the upload and the row are separate steps, one can fail, so a job deletes files that no row uses. It must skip files younger than a day, or it deletes an upload whose row is not written yet. A photo upload from start to end:

```seq
Phone -> API: I want to upload a JPEG, 4 MB
API -> Database: row 77, status "waiting"
API --> Phone: pre-signed URL, valid 10 min
Phone -> Storage: PUT the file
Storage -> Worker: event, new file
Worker -> Storage: read, check, save sizes
Worker -> Database: row 77, status "ready"
```

The bytes never pass through your API. The API checks the user and chooses the key, so nobody can overwrite the file of another person. The worker checks the real type and size again, because the phone can lie. If the event comes twice, the worker writes the same result. If the phone gives up, the row stays "waiting" and the clean-up job removes it.

How an object store keeps the parts of a file safe is in "Object storage from the inside: parts, erasure coding, consistency" in the topic Storage Engines.

## One source of truth, many copies
A search index, a cache and a report table are all copies. Name the original aloud: "PostgreSQL is the truth. Everything else can be rebuilt from it."

```graph
node App 0 0
node Orders DB 1 0 store
node Change stream 1 1 queue
node Search index 0 1 store
node Cache 1 2 store
node Warehouse 2 1 store
App -> Orders DB: writes only here
Orders DB -> Change stream: committed rows
Change stream -> Search index
Change stream -> Cache: delete keys
Change stream -> Warehouse: for reports
```

Do not write to the database and the search index one after the other from the app. If the second write fails, they differ for ever and nobody notices. This is the **dual write** problem. **Change data capture** (CDC) reads the database log instead, so every committed change reaches the copies in the end. An outbox table gives the same safety with your own event format.

The danger is a reader that stops. PostgreSQL then keeps the log for it, and the disk of the main database fills up. Alert on the size of the kept log and set a limit with `max_slot_wal_keep_size`. A reader that falls behind the limit must be rebuilt, but the shop stays open.

The copies are a little late. So search may show a product that is sold out, and the checkout must ask the database.

## Backup is not replication
| Accident | Replica helps | Backup helps |
|---|---|---|
| Disk or server dies | Yes, in seconds | Yes, but slowly |
| Someone runs a wrong `DELETE` | No, it is copied at once | Yes |
| Bug writes bad data for a week | No | Yes, if you keep old ones |
| Whole region is lost | Only in another region | Only in another region |

The second line is the important one. Watch a wrong `DELETE` and the way back:

```graph
node Primary 0 0 store
node Replica 1 0 store
node Backup 0 1 archive
node New server 1 1 server
Primary -> Replica
Primary -> Backup
Backup -> New server
New server -> Primary
start Primary: orders 1-100
start Replica: orders 1-100
step Each night a full copy goes to the backup. During the day, the log of all changes is saved there too. | Primary -> Backup: copy and log | Backup: full copy, log of changes
step Someone runs a wrong DELETE. The orders are gone on the primary. | Primary: !1-100 deleted
step The replica repeats every change at once, also this one. It cannot know that it was a mistake. | Primary -> Replica: DELETE | Replica: !1-100 deleted
step The backup still has the full copy, and its log says what happened at which time. | *Backup
step On a new server, the copy is restored and the log is replayed up to one minute before the DELETE. | Backup -> New server: copy and log | New server: *orders 1-100
step Meanwhile the shop went on. The new server does not have the new orders, so it must not replace the primary. | Primary -> Replica: 101-105 | Primary: !1-100 deleted, orders 101-105 | Replica: !1-100 deleted, orders 101-105
step Only the lost rows are copied back. The new orders are still there. | New server -> Primary: orders 1-100 | Primary: *orders 1-100, orders 101-105
step The replica receives the rows like any other change. | Primary -> Replica: orders 1-100 | Replica: *orders 1-100, orders 101-105
```

Restoring the last full copy and replaying the log up to a chosen moment is called **point-in-time recovery**. Do it on a **new** server. If you replace the whole database instead, all good writes after the mistake are gone too. A backup that was never restored is only a hope. Test it on a schedule and write down how long it takes: that is your real RTO. The steps and the time of a restore are calculated in "Backups, silent corruption and schema changes on a live table" in the topic Storage Engines.

## More than one region
Reasons: users far away wait for the distance, or the business must survive the loss of a region.

| Setup | How | Cost |
|---|---|---|
| CDN only | One region, public files near users | Cheapest, try it first |
| Active-passive | Second region has a copy and waits | Failover must be practised |
| Read local, write home | Replicas near users, one write region | Reads can be old, writes travel |
| Active-active | Both regions accept writes | Conflicts must be solved |

```graph
node Users EU 0 0 user
node Users IN 0 1 user
node Region EU 1 0
node Region IN 1 1
node EU copy 2 0 store
node IN primary 2 1 store
Users EU -> Region EU
Users IN -> Region IN
Region EU -> EU copy: reads
Region EU -> IN primary: writes
Region IN -> IN primary: all
IN primary --> EU copy: async
```

One way to get active-active without most conflicts is to give each user a **home region**. All writes for that user go there. Laws about where personal data may be stored can also force this choice, so ask about them. The failover with all its traps is in "More than one region, and how to test all this" in the topic Distributed Systems.

> Likely next question: "Do we need a second region?" Usually not at the start. Several zones in one region cover most hardware failures at a much lower price. Ask what one hour of downtime costs, and compare.

```real
Where: An online course platform. Videos are in object storage, course data is in PostgreSQL, search uses its own index, and reports run in a warehouse. The same course title exists in four places, and only one is the original.
Problem: A deleted course still appeared in search and led to an error page. The app had deleted the row, then failed to call the search service, and nobody noticed the difference for weeks.
Fix: Update copies from the database's change log or an outbox, not from the app. Add a nightly job that compares counts and a sample of rows, and be able to rebuild the whole index from the database.
Problem: Someone ran a cleanup script on production instead of staging. The replica repeated the delete within a second. The last backup file was 0 bytes, because the job had failed silently.
Fix: Restore a backup automatically every week on a spare machine and run a few checks on it. Alert when a backup is **missing** or too small, not only when a job reports an error.
Story: On 31 January 2017 data was removed from GitLab.com's primary database by accident. The `pg_dump` backups were missing, because the job had been failing unnoticed. GitLab restored a 6 hour old snapshot, and data from about six hours was lost. | https://about.gitlab.com/blog/postmortem-of-database-outage-of-january-31/
```

@@lesson Mock interview: system design basics
Answer aloud before you read. Notice how the interviewer takes one sentence of your answer and pulls on it.

## Chain 1: grow a small shop
**Our shop runs on one server and is slow in the evening. What do you do?**
I measure first. Is it CPU, memory, disk or the database? If the app and the database share the machine, I look at the slow query log, because one missing index is a common cause and costs nothing to fix.

**Queries are fine. CPU is at 95%, used by the app.**
A bigger machine helps today. For the longer term I want two app servers behind a load balancer, with the database on its own machine.

**After that change, users are logged out at random. Why?**
Sessions are in the memory of one server. The next request goes to the other one. I move sessions to a shared store. Sticky sessions would hide the problem until a server restarts.

**We now have six app servers and it is slow again. CPU is low everywhere.**
Low CPU means they wait. I check the time spent waiting for a database connection and for other services. More app servers would add more connections and make a full database worse.

A weak answer: "I add Kubernetes and autoscaling," before asking what is slow.

## Chain 2: the cache
**You put product pages in Redis. What do you gain, exactly?**
Fewer reads on the database and faster pages. With a 90% hit rate, the database gets one tenth of those reads.

**Redis goes down. What happens?**
All reads go to the database, ten times the normal amount. It may fall over too. So I use a short timeout on Redis, limit how many requests may rebuild at once, keep a small in-memory cache, and run a replica.

**The hit rate falls from 90% to 80%. Is that serious?**
Yes. Misses go from 10% to 20%, so the database load **doubles**. I look for a new key format in the last release, memory that is full and evicts keys, or a crawler reading rare products.

**A customer pays the old price. Whose fault is it?**
Mine, if checkout trusted the cache. The page may be 60 seconds old. The checkout must read the price from the database, and show the customer a message if it changed.

A weak answer: "Redis is in memory, so it is fast," with no plan for a failure.

## Chain 3: a big table
**The orders table has 700 million rows. Is that a problem?**
Not by itself. A lookup through a B-tree index reads only a few levels more than in a small table. Problems appear with full scans, backups, index builds and deletes.

**Then why partition it?**
Mostly for old data. Dropping a month is quick, while deleting 60 million rows is slow and creates a lot of log. Queries with a date also read less.

**When would you shard?**
When one primary cannot take the writes or hold the data, after a bigger machine and moving other data away. At 20 writes per second we are very far from that.

**You sharded by customer. One customer has 30% of all orders.**
That shard is hot. I can give this customer an own shard, with a lookup table in front of the hash. Or I add a second part to the key for this customer only, and accept that their queries read several shards.

A weak answer: "Over 100 million rows you need NoSQL."

## Chain 4: the queue
**Why is the email behind a queue?**
The user does not need to wait for it, and a problem at the email provider should not stop orders.

**Can a customer get the email twice?**
Yes. If the worker crashes after sending and before the ack, the message comes again. I store the message ID and pass it to the provider as a key. A rare double email is acceptable. A double charge is not, so there I would do more.

**Could you mark it as done before sending?**
Then a crash loses the email. I must choose which mistake is cheaper. For a receipt, twice is better than never.

**The marketing team queues 2 million emails, and password resets arrive an hour late.**
They share a queue. I separate urgent from bulk messages, with their own workers. I also set an alert on the age of the oldest urgent message.

A weak answer: "Kafka guarantees exactly once, so it cannot happen." That promise does not cover an outside email provider.

## Chain 5: the last seat
**Two people click the last seat at the same time. What happens?**
The database decides. `UPDATE seats SET user_id = 7 WHERE id = 12 AND user_id IS NULL`. One statement changes a row, the other changes none, and that user sees "just taken".

**The user needs five minutes to pay. Do you keep the row locked?**
No. An open transaction for minutes blocks others and holds a connection. I store `held_by` and `held_until` in the row and commit at once.

**The hold ends while the payment is running.**
On success I try to confirm with a condition: still held by this user. If the seat is gone, I refund. To make it rare, I extend the hold when payment starts.

**Why not a Redis lock?**
It adds a second system that can disagree with the database. The seat is already a row, and the row can protect itself. I would use Redis to take pressure off the database at a very large sale, but the final check stays in the database.

A weak answer: "I put `synchronized` on the method." It covers only one process.

## Chain 6: availability
**The business asks for 99.99%. What do you say?**
That is about 53 minutes of downtime a year, including deployments and mistakes. I ask which part needs it. Checkout may, the report page does not.

**You have two servers in two zones. Is that enough?**
For the app, it is a start. The database, the balancer and outside providers also count. If login depends on a provider with 99.9%, we cannot promise more than that, unless we can work without it for a while.

**What causes most outages in your experience?**
In my work it was changes: a release or a setting. So I want small releases, a first release to a few users, quick rollback and good alerts. (Give your own true example here.)

**The primary database dies now. Walk me through the next minute.**
Health checks fail several times, a standby is promoted, and the app reconnects to the new address. For that time writes fail, and I show a clear message. With asynchronous copies, the last moments of writes can be lost. I must also be sure the old primary cannot come back and accept writes.

A weak answer: "The cloud provider handles that."

@@lesson SLOs, error budgets and being on call
"How do you know your service is healthy?" A good answer has a number, and a rule for what happens when the number is missed.

## Three short words
| Word | Meaning | Example for checkout |
|---|---|---|
| **SLI**, indicator | What you measure | Share of checkout calls without a 5xx, answered in under 1 s |
| **SLO**, objective | Your internal target | 99.9% over 30 days |
| **SLA**, agreement | A contract with a penalty | 99.5% per month, or money back |

The SLA is weaker than the SLO, so you notice trouble before you owe money. Measure close to the user, for example at the load balancer. A server that is down cannot count its own failures.

Why not 100%? Each extra nine costs much more, slows down releases, and users cannot see it, because their own network fails more often.

## The error budget, worked
The **error budget** is what the SLO allows to go wrong: `1 - SLO`.

```
SLO 99.9% over 30 days, 2,000,000 checkout calls
Budget in calls:   2,000,000 x 0.001        = 2,000 failed calls
Budget in time:    30 x 24 x 60 min x 0.001 = 43.2 min fully down
```

The team can spend this budget on risk: releases, experiments, maintenance. When it is gone, the agreed rule applies, for example "only fixes until the number recovers". So product and engineering do not argue anew each time.

```timeline
unit days
Budget left: 0-8 100%; 8-13! bad release; 13-20 40% left; 20-25! database fault; 25-30 0% left
Releases: 0-25 as normal; 25-30 fixes only
```

## Burn rate: which alert wakes a person?
**Burn rate** says how fast the budget is used compared with the plan. At rate 1, it lasts exactly 30 days.

```
Burn rate = error rate / allowed error rate
2% errors with a 99.9% SLO:  0.02 / 0.001 = 20
Budget is gone after:        30 days / 20 = 1.5 days
```

How long does a full budget last?

```bars
Burn rate 1: 720 hours
Burn rate 6: 120 hours
Burn rate 20: 36 hours
```

Google's SRE workbook suggests these limits for a 99.9% target over 30 days:

| Burn rate | Measured over | Budget used by then | Action |
|---|---|---|---|
| 14.4 | 1 hour | 2% | Wake someone |
| 6 | 6 hours | 5% | Wake someone |
| 1 | 3 days | 10% | A ticket for working hours |

A second, short window (5 minutes for the first row) must also be bad. Then the alert ends soon after the problem ends.

Compare this with "CPU above 80%". High CPU with happy users needs no phone call at night. An alert should be **urgent, real, and something a person can act on**.

With very little traffic, one failed call can look like a disaster. Then use a longer window or send artificial test calls.

## Your first hour on call
1. **Confirm and say it.** Acknowledge the alert, open a channel, write what users see.
2. **Size.** All users or some? Which region, version, customer?
3. **What changed?** Look at releases, settings and flags of the last hour.
4. **Stop the damage first.** Roll back, switch the feature off, or move traffic. The cause can wait.
5. **Update** others at fixed times, also when there is nothing new.
6. **Hand over** when you are tired or stuck. Asking for help early is a strength.

```graph
node Alert 0 0 bad
node Assess 1 0
node Reduce harm 2 0
node Verify 2 1
node Find cause 1 1
node Postmortem 0 1
Alert -> Assess
Assess -> Reduce harm: roll back
Reduce harm -> Verify: users fine?
Verify -> Find cause: calm now
Find cause -> Postmortem
```

## The postmortem
Write a timeline, the effect in numbers, the causes, what helped, and a few actions with an owner and a date. Keep it **blameless**: "the script allowed a deletion without a question", not "Ravi deleted it". People who fear blame hide details, and then nobody learns.

> Likely next question: "Your service promises 99.9% but calls three others with 99.9% each. Is that honest?" Not if all three must work for each call. Together they allow about 99.7%. Either make some of them optional, with a cached or simpler answer, or promise less.

```real
Where: The login service of a learning platform. All other parts depend on it. The team has one main number on the wall: successful logins under one second, 99.9% over 30 days, measured at the load balancer.
Problem: The team had 140 alerts, most of them about CPU, disk and restarts. The person on call received 30 messages a night and learned to ignore them. A real login fault was hidden among them for 50 minutes.
Fix: Keep two alerts that wake people, both based on the error budget. Turn the rest into tickets or delete them. After each night, ask of every call: could I do something useful? If not, change the alert.
Problem: After a release, 1.5% of logins failed. Nobody noticed, because the average looked good and the limit was "5% errors".
Fix: With a 99.9% target, 1.5% errors is a burn rate of 15, which would use the whole budget in two days. The fast alert catches it within an hour and the release is rolled back.
Story: Google's internal lock service Chubby was so reliable that teams assumed it could never fail. If it clearly beats its target in a quarter, Google takes it down on purpose, so that unreasonable dependencies are found early. | https://sre.google/sre-book/service-level-objectives/
```

@@lesson Low-level design round in full: a logger
"Design a logging library" is a good practice task. It is small, everybody knows the use, and the follow-ups reach patterns, threads and failures. Try 15 minutes alone before you read.

## Minutes 0 to 5: ask
- Which levels? `DEBUG, INFO, WARN, ERROR`, with a minimum that can be set.
- Where do lines go? Console now, a remote service soon, maybe a file.
- May logging slow down or crash the program? **No.** This rule decides most of the design.
- May lines be lost? A few under extreme load, but then we must know it.
- Out of scope: search and storage of the logs.

## Minutes 5 to 10: nouns, jobs, patterns
| Class | One job | Pattern |
|---|---|---|
| `Logger` | Check the level, build the entry, pass it on | |
| `Sink` (interface: `write(entry)`) | Send an entry somewhere | Observer: many sinks, one event |
| `format(entry)` | Entry to text or JSON | Strategy |
| `LevelFilter` | Let only important entries through | Decorator |
| `BufferedSink` | Collect entries, send them in groups | Producer and consumer |

```graph
node Logger 0 0
node ConsoleSink 1 0
node format 2 0
node LevelFilter 1 1
node BufferedSink 2 1 queue
node Log service 2 2
Logger -> ConsoleSink: write
ConsoleSink -> format: uses
Logger -> LevelFilter: write
LevelFilter -> BufferedSink: WARN, ERROR
BufferedSink -> Log service: batches
```

## Minutes 10 to 25: the main code
```js
const LEVELS = { DEBUG: 10, INFO: 20, WARN: 30, ERROR: 40 };

class Logger {
  constructor({ level = 'INFO', sinks, context = {}, clock = () => new Date() }) {
    Object.assign(this, { level, sinks, context, clock });
  }
  log(level, message, fields = {}) {
    if (LEVELS[level] < LEVELS[this.level]) return;          // cheap exit first
    const entry = { ...this.context, ...fields,
                    time: this.clock().toISOString(), level, message };
    for (const sink of this.sinks) {
      try { sink.write(entry); } catch { /* logging must not break the app */ }
    }
  }
  child(context) {                                           // adds a request ID
    return new Logger({ ...this, context: { ...this.context, ...context } });
  }
}

class ConsoleSink {
  constructor(format) { this.format = format; }              // Strategy
  write(entry) { console.log(this.format(entry)); }
}

class LevelFilter {                                          // Decorator
  constructor(level, next) { Object.assign(this, { level, next }); }
  write(entry) { if (LEVELS[entry.level] >= LEVELS[this.level]) this.next.write(entry); }
}

class BufferedSink {
  constructor(sendBatch, limit = 1000) {
    Object.assign(this, { sendBatch, limit, queue: [], dropped: 0 });
  }
  write(entry) {
    if (this.queue.length >= this.limit) { this.dropped++; return; }
    this.queue.push(entry);
  }
  async flush() {                                            // called by a timer
    const batch = this.queue, lost = this.dropped;
    this.queue = []; this.dropped = 0;
    if (lost) batch.push({ level: 'WARN', message: `${lost} log lines dropped` });
    if (batch.length) await this.sendBatch(batch);
  }
}
```

```python
import threading
from datetime import datetime, timezone

LEVELS = {"DEBUG": 10, "INFO": 20, "WARN": 30, "ERROR": 40}

class Logger:
    def __init__(self, sinks, level="INFO", context=None,
                 clock=lambda: datetime.now(timezone.utc)):
        self.sinks, self.level, self.context, self.clock = sinks, level, context or {}, clock

    def log(self, level, message, **fields):
        if LEVELS[level] < LEVELS[self.level]:              # cheap exit first
            return
        entry = {**self.context, **fields,
                 "time": self.clock().isoformat(), "level": level, "message": message}
        for sink in self.sinks:
            try:
                sink.write(entry)
            except Exception:                               # logging must not break the app
                pass

    def child(self, **context):                             # adds a request ID
        return Logger(self.sinks, self.level, {**self.context, **context}, self.clock)

class ConsoleSink:
    def __init__(self, fmt): self.fmt = fmt                 # Strategy: any function
    def write(self, entry): print(self.fmt(entry))

class LevelFilter:                                          # Decorator
    def __init__(self, level, nxt): self.level, self.nxt = level, nxt
    def write(self, entry):
        if LEVELS[entry["level"]] >= LEVELS[self.level]:
            self.nxt.write(entry)

class BufferedSink:
    def __init__(self, send_batch, limit=1000):
        self.send_batch, self.limit = send_batch, limit
        self.queue, self.dropped, self.lock = [], 0, threading.Lock()

    def write(self, entry):
        with self.lock:                                     # many request threads
            if len(self.queue) >= self.limit:
                self.dropped += 1
            else:
                self.queue.append(entry)

    def flush(self):                                        # called by one background thread
        with self.lock:                                     # swap fast, send outside the lock
            batch, self.queue = self.queue, []
            lost, self.dropped = self.dropped, 0
        if lost:
            batch.append({"level": "WARN", "message": f"{lost} log lines dropped"})
        if batch:
            self.send_batch(batch)
```

```java
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.HashMap;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.atomic.LongAdder;
import java.util.function.Consumer;
import java.util.function.Function;

enum Level { DEBUG, INFO, WARN, ERROR }

record Entry(Instant time, Level level, String message, Map<String, String> context) {}

interface Sink { void write(Entry e); }

final class Logger {
    private final Level min; private final List<Sink> sinks;
    private final Map<String, String> context; private final Clock clock;

    Logger(Level min, List<Sink> sinks, Map<String, String> context, Clock clock) {
        this.min = min; this.sinks = List.copyOf(sinks);
        this.context = Map.copyOf(context); this.clock = clock;
    }
    void log(Level level, String message) {
        if (level.compareTo(min) < 0) return;                      // cheap exit first
        Entry e = new Entry(clock.instant(), level, message, context);
        for (Sink s : sinks) {
            try { s.write(e); } catch (RuntimeException ignored) { /* logging must not break the app */ }
        }
    }
    Logger child(String key, String value) {                       // adds a request ID
        Map<String, String> c = new HashMap<>(context);
        c.put(key, value);
        return new Logger(min, sinks, c, clock);
    }
}

record ConsoleSink(Function<Entry, String> format) implements Sink {      // Strategy
    public void write(Entry e) { System.out.println(format.apply(e)); }
}

record LevelFilter(Level level, Sink next) implements Sink {              // Decorator
    public void write(Entry e) { if (e.level().compareTo(level) >= 0) next.write(e); }
}

final class BufferedSink implements Sink {
    private final BlockingQueue<Entry> queue; private final LongAdder dropped = new LongAdder();
    private final Consumer<List<Entry>> sendBatch;

    BufferedSink(Consumer<List<Entry>> sendBatch, int limit) {
        this.sendBatch = sendBatch; this.queue = new ArrayBlockingQueue<>(limit);
    }
    public void write(Entry e) { if (!queue.offer(e)) dropped.increment(); }   // never blocks

    void flush() {                                                 // called by one background thread
        List<Entry> batch = new ArrayList<>();
        queue.drainTo(batch);
        long lost = dropped.sumThenReset();
        if (lost > 0) batch.add(new Entry(Instant.now(), Level.WARN, lost + " log lines dropped", Map.of()));
        if (!batch.isEmpty()) sendBatch.accept(batch);
    }
}
```

The three versions differ in one place, the buffer. JavaScript runs one piece of code at a time, so `write()` needs no lock. Python and Java have several request threads. Python holds a lock only while it adds a line or swaps the list, and sends **outside** the lock, so a slow network never stops a request. Java uses a bounded queue whose `offer()` returns `false` at once when it is full.

Three small choices are worth saying aloud. The **clock** comes from outside, so tests can use a fixed time. `child()` returns a new logger, so two requests never mix their IDs. The fixed fields come last (in Java they are separate parts of the record), so a caller cannot overwrite `level` by accident.

## Show that it works
```js
const text = e => `${e.time} ${e.level} ${e.message} ${e.requestId ?? ''}`;
const sent = [];
const remote = new BufferedSink(async batch => { sent.push(...batch); }, 2);
const log = new Logger({ sinks: [new ConsoleSink(text), new LevelFilter('WARN', remote)] });

const reqLog = log.child({ requestId: 'req_7' });
reqLog.log('INFO', 'order placed');                 // console only
for (let i = 1; i <= 4; i++) reqLog.log('ERROR', `payment failed ${i}`);
await remote.flush();
// messages in sent: payment failed 1, payment failed 2, 2 log lines dropped
```

```python
text = lambda e: f'{e["time"]} {e["level"]} {e["message"]} {e.get("request_id", "")}'
sent = []
remote = BufferedSink(sent.extend, limit=2)
log = Logger([ConsoleSink(text), LevelFilter("WARN", remote)])

req_log = log.child(request_id="req_7")
req_log.log("INFO", "order placed")                         # console only
for i in range(1, 5):
    req_log.log("ERROR", f"payment failed {i}")
remote.flush()
print([e["message"] for e in sent])
# ['payment failed 1', 'payment failed 2', '2 log lines dropped']
```

```java
public class LogDemo {
    public static void main(String[] args) {
        List<Entry> sent = new ArrayList<>();
        BufferedSink remote = new BufferedSink(sent::addAll, 2);
        Sink console = new ConsoleSink(e -> e.time() + " " + e.level() + " " + e.message() + " "
                + e.context().getOrDefault("requestId", ""));
        Logger log = new Logger(Level.INFO, List.of(console, new LevelFilter(Level.WARN, remote)),
                Map.of(), Clock.systemUTC());

        Logger reqLog = log.child("requestId", "req_7");
        reqLog.log(Level.INFO, "order placed");                    // console only
        for (int i = 1; i <= 4; i++) reqLog.log(Level.ERROR, "payment failed " + i);
        remote.flush();
        System.out.println(sent.stream().map(Entry::message).toList());
        // [payment failed 1, payment failed 2, 2 log lines dropped]
    }
}
```

The limit was 2, four errors came, and the loss is visible. All five lines were on the console.

## Minutes 25 to 40: the follow-ups
**The log service is slow. What happens?** `write()` only adds to memory, so requests stay fast. The buffer has a limit, so memory stays safe.

```cells
Buffer, limit 6, next out on the left: e1, e2, e3, e4, e5, e6
Dropped and counted: *e7, *e8
```

**And if `sendBatch` fails?** This version loses the batch. I would try again a few times, then write to a local file. I would not put lines back without a limit.

**Java with many threads?** Use a bounded blocking queue: request threads call `offer()`, which returns false when it is full, and one background thread takes the entries.

**The program stops. Are lines lost?** Call `flush()` in the shutdown handler, with a time limit. A hard crash still loses what is in memory. For lines that must never be lost, such as an audit record, use a database transaction, not a logger.

**Should the logger be a singleton?** One shared configuration is useful. But pass the logger in rather than reaching for a global, so that a test can give its own sink.

**Passwords appear in the logs. Where do you stop this?** In one place, before any sink: a step that replaces fields such as `password` and `token`. An allow-list of fields is safer than a list of forbidden names.

## How it is judged
Clear jobs, a working main path, errors handled on purpose, and an easy way to add a sink. Naming five patterns gives nothing if the code does not run.

> Likely next question: "Real projects already have loggers. Would you write one?" No. I would use the known library of the language and add only our format and our rule for secrets.

```real
Where: The backend of a cinema booking app. Each request writes about ten lines. In a sale that is 20,000 lines per second, sent to a remote log service in another building.
Problem: The log service became slow, and the app wrote its lines synchronously. Booking calls went from 80 ms to 6 seconds. The thing that should help to find problems was the problem.
Fix: Put a bounded buffer and one background sender between the app and the network. Drop `DEBUG` and `INFO` first, count what was dropped, and show this count as a metric.
Problem: To find a fault, somebody logged whole request bodies. For two weeks, names, phone numbers and tokens were readable for every person with access to the logs.
Fix: Log chosen fields, never whole objects. Hide sensitive fields in the logger itself, and scan the stored logs for patterns such as card numbers and tokens.
Story: The Log4j fault of 2021 (CVE-2021-44228) sat in a logger that did too much. A lookup feature acted on text inside log messages, so an attacker who controlled a logged value could make the server load and run code. | https://logging.apache.org/security.html
```

@@lesson Security and privacy in the design
Security is often added in the last minute of an interview: "and we use HTTPS". A better way is to follow the data. This lesson uses a clinic app: patients book visits, doctors write notes.

## Step 1. List the data before the boxes
| Data | Class | If it leaks | Rule |
|---|---|---|---|
| Opening hours | Public | Nothing | Cache anywhere |
| Name, phone | Personal (PII) | Fraud, unwanted calls | Encrypted disk, limited access |
| Doctor's notes | Sensitive | Serious harm to a person | Extra encryption, every read recorded |
| Password | Secret | Account theft | Slow hash, never readable |
| Card number | Regulated | Fraud, penalties | Do not store it, the payment provider does |

**The safest data is data you do not have.** Ask for each field: do we need it, and for how long? A birth **year** may be enough where the form asks for the full date.

## Step 2. Draw the borders of trust
```graph
node Patient app 0 0 user
node API 1 0
node Clinic DB 2 0 store
node Doctor app 0 1 user
node KMS 1 1 store
node Audit log 2 1 store
Patient app -> API: TLS, own data
Doctor app -> API
API -> Clinic DB: private network
API -> KMS: keys
API -> Audit log: who read what
```

**KMS** is a key management service, a separate system that keeps encryption keys. Step 4 explains it. At each arrow ask four questions. Who is calling? May they do this? Can somebody read or change it on the way? Will we see it later if something was wrong?

## Step 3. Encryption: say what it protects against
| Layer | Protects against | Does not help against |
|---|---|---|
| TLS, in transit | Listening on the network | A hacked server |
| Disk encryption, at rest | A stolen disk. Backup files only if they are encrypted too | Anyone who can run SQL |
| Field encryption in the app | A leaked database or a curious administrator | A hacked app that holds the keys |

Good encryption mixes a new random value, the **IV**, into each field. So the same phone number looks different in every row, and the column cannot be searched or sorted. To find a patient by phone, store an extra column with a **keyed hash** (HMAC) of the number and compare that.

```js
function encrypt(plain, key) {
  const iv = crypto.randomBytes(12);                  // new for every value
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return { iv, data, tag: c.getAuthTag() };
}
function decrypt({ iv, data, tag }, key) {
  const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
  d.setAuthTag(tag);                                  // detects any change
  return Buffer.concat([d.update(data), d.final()]).toString('utf8');
}
```

```java
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

public class FieldCrypto {
    record Sealed(byte[] iv, byte[] data) {}                 // in Java, data ends with the 16-byte tag

    static Sealed encrypt(String plain, SecretKey key) throws GeneralSecurityException {
        byte[] iv = new byte[12];
        new SecureRandom().nextBytes(iv);                    // new for every value
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(128, iv));
        return new Sealed(iv, c.doFinal(plain.getBytes(StandardCharsets.UTF_8)));
    }

    static String decrypt(Sealed s, SecretKey key) throws GeneralSecurityException {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, s.iv()));
        return new String(c.doFinal(s.data()), StandardCharsets.UTF_8);   // AEADBadTagException on any change
    }
}
```

In Python, the package `cryptography` offers the same with `AESGCM(key).encrypt(nonce, data, None)`. In C++ you call OpenSSL or libsodium. In every language the rule is the same: use the finished "authenticated encryption" of a library, and never use an IV twice with one key.

When one bit of `data` was flipped in a test, `decrypt` threw an error instead of returning wrong text. That is the "authenticated" part of GCM.

## Step 4. Where does the key live?
Not in the code, and not beside the data. With **envelope encryption** there are two levels of keys:

```seq
API -> KMS: new data key for patient 7
KMS --> API: plain key + locked copy
note: Encrypt the note, forget the plain key
API -> Database: encrypted note + locked copy
API -> KMS: later: unlock this copy
KMS --> API: plain key, use was logged
```

The main key never leaves the key service (KMS). A stolen database holds only locked keys. Changing the main key means locking the small data keys again, not rewriting all notes.

Other secrets, such as the database password, come from a secret manager at start. Better are short-lived credentials that the platform gives to the service, because nobody can copy them into a chat.

## Step 5. Least rights and a trail
- Each service has its own database user. The report service may read two views and nothing else.
- Support staff see `98xxxxxx10` and need a reason to see more.
- The **audit log** answers: who read or changed which record, when, from where. The app can add lines but not change them. It holds record IDs, not the medical text.

## Step 6. "Please delete my data"
The row in the main table is the easy part. Copies are in replicas, caches, search, the warehouse, logs, exports and backups.

| Place | How it goes | Gone after, for example |
|---|---|---|
| Main tables | Deleted by the job | 1 day |
| Search, caches, warehouse | An event "user deleted" | 2 days |
| Logs | Expire | 30 days |
| Backups | Expire | 35 days |

Keep a list of all places, delete by event, and give logs and backups an expiry date. Save the ID of deleted users, so a restored backup can be cleaned again. If each patient has their own data key, destroying this key makes even old copies unreadable. This works only if the locked keys are **not** in the same backups as the notes. In the picture of step 4 they are, and the main key could open the old copy again. So for this purpose, keep the locked keys in a separate store with short-lived backups. Some records must be kept by law, so ask the legal side and do not guess.

## Step 7. Attack your own drawing
Go along the arrows once more, as the attacker. Six questions, known as **STRIDE**, cover most of it:

| Question | In the clinic | Defence in the design |
|---|---|---|
| Can I pretend to be someone else? (spoofing) | Stolen login of a doctor | Second factor, short sessions |
| Can I change something? (tampering) | Change the price in the request | The server calculates it, never the client |
| Can I deny it later? (repudiation) | "I never opened that record" | Audit log that the app cannot edit |
| Can I read too much? (information disclosure) | `GET /patients/8` after `/patients/7` | Check the owner on **every** read |
| Can I stop the service? (denial of service) | One upload of 10 GB, one search over everything | Limits on size, time and rate, before the expensive work |
| Can I get more rights? (elevation of privilege) | A field `"role": "admin"` in the profile update | List of allowed fields, own admin service |

In most reviews, the fourth line finds the most. It is also the one that no firewall can see, because the request looks perfectly normal.

**What the language adds.** In **Python**, never load `pickle` data from outside: loading can run code. Java has the same problem with its built-in **deserialisation** (`ObjectInputStream`), so use JSON with fixed classes. In **C and C++**, a length field that nobody checks lets an attacker read or write foreign memory, so parse data from strangers in a separate process with few rights, or in a memory-safe language. All three load libraries of other people: fix the versions, and scan them.

> Likely next question: "We use a private network. Do services still need to authenticate?" Yes. One hacked service or laptop inside would otherwise reach everything. Internal calls carry an identity too, for example mutual TLS or a signed token.

```real
Where: A pharmacy app that stores prescriptions. It has a mobile API, a support tool, a warehouse for reports and a partner who prints labels. Four systems hold the patient's name, and only one of them is well protected.
Problem: Analysts received a full copy of production each night, because it was easy. The copy had real names, was open to 60 people, and nobody remembered it during the security review.
Fix: Remove or replace names and phone numbers **before** data enters the warehouse. Give each data set an owner and an expiry date. In a design review, follow one phone number through all systems.
Problem: A database password was committed to the repository. The team deleted the file, but the password stayed in the history and was still valid a year later.
Fix: Change the secret first, then clean the history. Scan each commit for secrets, and move to short-lived credentials so that a leaked one is useless after an hour.
Story: In March 2019 Facebook said that a routine review had found some user passwords stored in readable form in its internal systems. It expected to notify hundreds of millions of Facebook Lite users, and said it found no sign of misuse. | https://about.fb.com/news/2019/03/keeping-passwords-secure/
```

@@lesson Analytics pipelines, and what a design costs
Two questions often come at the end: "How do you show the shop owner live numbers?" and "What does this cost?" Both are about large amounts of simple data.

## Why not query the main database?
The main database handles many small transactions (**OLTP**, online transaction processing). A report reads huge amounts to answer one question (**OLAP**, online analytical processing). These are different kinds of work:

| | Main database (OLTP) | Analytics store (OLAP) |
|---|---|---|
| Typical query | One order by ID | Clicks per product for a month |
| Rows touched | A few | Millions |
| Stored by | Row | **Column** |
| Changes | Constant small updates | Large appended blocks |

A heavy report on the main database takes memory and disk from the checkout. And a column store is better at it. If a row has 20 columns of similar size and the report needs 2, it reads about a tenth of the data. Similar values also lie together, so they compress well. How the values are encoded is in "Row against column storage: encodings and Parquet" in the topic Storage Engines.

```cells
By row: *id1, time1, user1, *price1, *id2, time2, user2, *price2
By column: *id1, *id2, *id3, *price1, *price2, *price3, time1, time2
```

## The pipeline
```graph
node App 0 0 user
node Collector 1 0
node Event log 2 0 queue
node Raw files 2 1 store
node Aggregator 1 1
node Rollups 1 2 store
node Dashboard 0 2
App -> Collector: events in groups
Collector -> Event log: with event ID
Event log -> Raw files: keep all
Event log -> Aggregator
Aggregator -> Rollups: per minute
Dashboard -> Rollups: small query
```

- The **collector** checks and accepts events quickly. The app must work without it.
- **Raw files** are cheap and complete. If the counting has a fault, you calculate again from them.
- **Rollups** are small tables with finished sums. The dashboard reads only these.

## Three traps
**1. Late events.** A phone in a tunnel sends its click two minutes later. Count by **event time** (when it happened), not by arrival time.

| Event | Happened | Arrived | Belongs to minute |
|---|---|---|---|
| e1 | 10:00:05 | 10:00:06 | 10:00 |
| e4 | 10:00:50 | 10:02:55 | 10:00, already shown |

Decide how long you wait, for example five minutes, and correct the numbers when late events come. Phone clocks can be wrong, so also save the arrival time.

**2. Duplicates.** Events come at least once. Give each an ID and count it once.

**3. Sums you may not add.** Clicks per minute can be added up to a day. **Unique users** cannot: Asha at 10:00 and at 10:01 is one user, not two. Count again from the raw data, or store a mergeable sketch such as **HyperLogLog**, which is small and slightly inexact.

## A job that can run twice
```sql
INSERT INTO clicks_per_minute (minute, product_id, clicks)
SELECT substr(event_time, 1, 5), product_id, COUNT(*)
FROM clicks
WHERE event_time >= '10:00' AND event_time < '10:05'
GROUP BY 1, 2
ON CONFLICT (minute, product_id) DO UPDATE SET clicks = excluded.clicks;
```

It **replaces** the number and does not add to it. This was tested with SQLite. The boxes show the raw events of minute 10:00 for product 9, and then the saved sum:

```cells
First run: e1, e2, *sum 2
Same job again: e1, e2, *sum 2
e4 arrives late: e1, e2, *e4, sum 2
Next run: e1, e2, e4, *sum 3
step The job counts minute 10:00 for the first time. It finds two clicks and saves the sum 2.
step The job runs again, for example after a crash. It writes 2 over the 2. Adding would have given 4.
step The phone leaves the tunnel, and e4 arrives. It belongs to 10:00, but the saved sum is still 2.
step The next run counts again and saves 3. The late click is included, and no click counts twice.
```

The raw table has `event_id` as primary key, so a repeated event was ignored.

## Batch or stream?
Ask how old the number may be. "Yesterday" is a nightly job, and that is the simplest system. "Five minutes" can be this small job on a timer. Only "a few seconds" needs stream processing, with its extra work.

## Now the cost
The prices here are **invented round numbers** for practice. Look up real ones for your provider.

```
50 M events per day x 200 bytes      = 10 GB per day
One year, raw                        = 3,650 GB
At 0.02 per GB and month             = 73 per month

Product images: 1 M page views per day x 2 MB = 2 TB per day
One month out to users               = 60,000 GB
At 0.05 per GB                       = 3,000 per month
```

```bars
log
Images sent to users: 3000 per month
A year of raw events: 73 per month
```

People worry about the events, but the images cost 40 times more. Halving the image size saves 1,500 a month. This is the use of a cost estimate: it shows **where** to work.

## Find the money in a drawing
Costs sit on arrows as often as in boxes, because clouds usually charge for traffic between zones. With three zones, a partner stands in another zone in 2 of 3 cases, if nobody takes care of it. Go through the drawing once with this list:

```
An order event of 2 KB, 20 M per day, seen from the bill:
Producer, leader often elsewhere     2 of 3 in another zone   20M x 2 KB x 2/3    = 27 GB per day
Event log, 3 copies in 3 zones       2 copies cross a zone:   20M x 2 KB x 2      = 80 GB per day
4 readers, 2 of 3 in another zone    20M x 2 KB x 4 x 2/3                         = 107 GB per day
Together per month                   213 x 30                                     = 6,400 GB between zones
```

The events themselves are 40 GB per day. The traffic over zone borders is more than **five times** that much. Compression (often 4 to 1 for JSON), readers that prefer the copy in their own zone, and events that carry only what is needed bring this down without a change to the design.

Then calculate the cost **per order**, not per month. "0.4 cents per order, and half of it is logs" is a sentence that a product manager understands. If the value per order is known, it also shows how much reliability is worth: a second region that doubles 0.4 cents is cheap for a shop, and too much for a free game.

| Usual cost | What helps |
|---|---|
| Servers that run empty at night | Scale in, smaller machines |
| Data sent out, or between zones and regions | CDN, compression, keep talkative parts together |
| Logs and metrics kept for ever | Shorter storage, sampling, fewer labels |
| Old files | A rule that moves them to cheaper storage or deletes them |
| Test systems left on | Switch off at night |

> Likely next question: "Can we do it for half the price?" Name what gets worse: fewer copies, older numbers, slower recovery. A cheaper design is a trade, and the business should choose it with open eyes.

```real
Where: The seller page of a marketplace. Each seller sees views, clicks and sales of today and of the last 90 days. There are 20,000 sellers, and most of them open the page at nine in the morning.
Problem: The first version counted rows in the orders database for each page view. At nine, checkout became slow for all customers, because sellers were looking at charts.
Fix: Save sums per seller, product and hour in a separate store and let the page read only those. Show "updated at 08:55" on the page, so nobody takes the numbers for exact to the second.
Problem: The dashboard showed 1,040 sales and the invoice 1,000. A restart had sent some events twice, and refunds were missing in the live numbers. Sellers no longer trusted either.
Fix: Remove duplicates by event ID, and compare the sums with the orders database every night. Define each number in one sentence on the page. Money on an invoice always comes from the main database.
Story: In 2018 Cloudflare described analytics for 6 million requests per second. In the old pipeline, one PostgreSQL instance was a single point of failure. The new one uses ClickHouse and stores sums, because keeping every request in full for a year was too costly. | https://blog.cloudflare.com/http-analytics-for-6m-requests-per-second-using-clickhouse/
```

@@lesson The interview minute by minute: one task, spoken aloud
The first lesson of this topic has the table with the steps. This lesson plays one full round, with the sentences you say and the state of the board at four moments. The task is not in Case Studies, so you can try it first: **"Viewers of a live TV show vote for a singer in the app. Design it."**

## The clock
| Minute | You do | On the board at the end | Sentence that moves you on |
|---|---|---|---|
| 0 to 5 | Ask, then repeat the scope | 3 features, 3 limits, 1 "must never happen" | "I will leave out login and payments. Is that fine?" |
| 5 to 9 | Calculate 4 numbers | The numbers, and what each one decides | "So the size is easy, and the peak is the problem." |
| 9 to 13 | API and data | 2 or 3 calls, 1 or 2 tables | "The key of a vote is poll plus user." |
| 13 to 22 | Smallest design that works | 5 to 7 boxes with numbered arrows | "Let me walk one vote through it." |
| 22 to 38 | One or two hard parts | A detail drawing or a query | "Two parts are risky. Which one do you want to see?" |
| 38 to 45 | Failures, measuring, limits | 3 weak points with an answer | "At ten times the load, this breaks first." |

Look at the clock at minute 13 and at minute 22. If there is no complete drawing at minute 22, finish it in a simple form before you go deeper. A complete simple design with one good detail is better than half of a perfect one.

## Minutes 0 to 5: questions that change the design
Ask only what would change the drawing. "Which cloud?" changes nothing here. These do:

- **You**: "How many people vote, and in what time?" **Interviewer**: "Twenty million watch, about 40% vote. The vote is open for two minutes."
- **You**: "One vote per person, or many? May they change it?" "One. No change."
- **You**: "How exact is the number on the screen while the vote runs?" "Roughly. The final result must be exact, 60 seconds after the end."
- **You**: "What must never happen?" "A vote that the app confirmed is not counted, or somebody is counted twice."

Then say it back in one breath: "One vote per user, two minutes, 8 million votes, live numbers rough, final result exact within a minute. A confirmed vote is never lost."

## Minutes 5 to 9: numbers that decide something
```
Votes:           20M x 40%                 = 8M in 120 s = 67,000 per second on average
Peak:            half of them in the first 20 s
                 4M / 20 s                 = 200,000 per second
Size:            8M x 100 bytes            = 0.8 GB per show
Live numbers:    8M phones ask every 2 s   = 4M requests per second
```

Say what follows, each time: "0.8 GB is nothing, so **no sharding for size**. 200,000 writes per second is far above one database, so I must collect votes before I store them. 4 million reads per second of the **same** small answer is work for a CDN."

> The peak was not given, so it is an assumption. Say so: "I assume half of the votes come in the first 20 seconds, because the host says 'vote now'. If you have a better number, I use yours."

## Minutes 9 to 13: API and data
```
POST /polls/77/votes   { "choice": 3 }      -> 202 accepted, also for a repeated call
GET  /polls/77/result                       -> { "counts": [..], "final": false, "at": "20:15:07" }
```

```sql
CREATE TABLE votes (
  poll_id bigint, user_id bigint, choice smallint NOT NULL, received_at timestamptz NOT NULL,
  PRIMARY KEY (poll_id, user_id));          -- the rule "one vote per person" is this key
```

The user ID comes from the signed token, not from the body. Otherwise anybody could vote for others.

## Minutes 13 to 22: the board
```graph
node Phone 0 0 user
node CDN 0 1
node Vote API 1 0
node Vote log 2 0 queue
node Counter 3 0
node Votes DB 3 1 store
node Publisher 2 1
node Result file 1 1 store
Phone -> Vote API: 1 vote
Vote API -> Vote log: 2 append
Vote log -> Counter: 3 batch
Counter -> Votes DB: 4 insert, count
Publisher -> Votes DB: 5 sums
Publisher -> Result file: 6 each second
CDN -> Result file: 7 on a miss
Phone -> CDN: 8 result
```

Now walk one vote. "The API checks the token's signature, without a database. It takes the time from its own clock, because phone clocks can be wrong. It appends the vote to a durable log, partitioned by user, and answers 202 only when the log has stored it on several machines. Then the promise is safe, although nothing is counted yet. A counter reads 1,000 votes at a time and inserts them in one transaction."

The insert and the count belong together:

```sql
BEGIN;
WITH fresh AS (
  INSERT INTO votes (poll_id, user_id, choice, received_at)
  SELECT * FROM unnest(:polls::bigint[], :users::bigint[], :choices::smallint[], :times::timestamptz[])
  ON CONFLICT DO NOTHING                    -- a second vote, or a batch that is repeated after a crash
  RETURNING poll_id, choice)
INSERT INTO counts (poll_id, choice, n)
SELECT poll_id, choice, count(*) FROM fresh GROUP BY 1, 2 ORDER BY 1, 2   -- fixed order: no deadlock
ON CONFLICT (poll_id, choice) DO UPDATE SET n = counts.n + excluded.n;
UPDATE progress SET position = :last WHERE log_partition = :p;   -- how far this counter has read
COMMIT;
```

The **position** says how far the counter has read in the log. If the counter dies before COMMIT, nothing happened. If it dies after COMMIT, the next one reads the position from this table and goes on there. If a batch still comes twice, every row is a conflict, and nothing is added.

Why is the position in the same transaction, and not only in the log system? Because the **database** can fail over to a copy that is a little behind. Then the last votes are gone. Here the position goes back together with them, and the counter reads the missing votes again from the log. A position kept elsewhere would say "done", and confirmed votes would be lost. Step by step:

```graph
node Vote log 0 0 queue
node Counter 1 0 calculator
node Standby DB 0 1 store
node Votes DB 1 1 store
Vote log -> Counter
Counter -> Votes DB
Votes DB -> Standby DB
Counter -> Standby DB
start Vote log: votes 1-1000, votes 1001-2000
start Votes DB: position 0
start Standby DB: position 0
step The counter reads the first 1,000 votes from the log. | Vote log -> Counter: votes 1-1000 | Counter: votes 1-1000
step One transaction saves these votes together with the position. | Counter -> Votes DB: votes + position | Votes DB: *1000 votes, *position 1000 | Counter: -
step A moment later, the standby has the same votes and the same position. | Votes DB -> Standby DB: copy | Standby DB: 1000 votes, position 1000
step The next 1,000 votes are saved. The standby has not received this change yet. | Counter -> Votes DB: votes + position | Votes DB: *2000 votes, *position 2000
step The database dies. The standby takes over, and there the last 1,000 votes are missing. | !Votes DB | *Standby DB
step The counter asks the new database for the position. The answer 1000 is old too, and that is good. | Standby DB -> Counter: position 1000 | Counter: go on from 1001
step So the counter reads the missing votes again. The log still has them. | Vote log -> Counter: votes 1001-2000 | Counter: votes 1001-2000
step Now they are saved again. No vote is lost, and none is counted twice. | Counter -> Standby DB: votes + position | Standby DB: *2000 votes, *position 2000 | Counter: -
```

And if a user sends a second vote with another choice, the API still answers 202, but only the first one counts. The app must say so on the screen.

## Minutes 22 to 38: the hard part, with numbers
"**Is the final result ready 60 seconds after the end?**" This is the question where the numbers from minute 7 pay off. Assume that one database takes 50,000 votes per second in batches. (A guess that I would test first. On a normal laptop, PostgreSQL 18 took about 140,000 per second with the statement above, from one connection, with rows made inside the server and therefore no network. So 50,000 is careful.)

| | 1 database | 2 databases, split by user |
|---|---|---|
| Takes in | 50,000 per s | 100,000 per s |
| Waiting after 20 s | 4M − 1M = 3M | 4M − 2M = 2M |
| Arrive in the next 100 s | 40,000 per s | 40,000 per s |
| Backlog shrinks by | 10,000 per s | 60,000 per s |
| Waiting at the end, second 120 | 3M − 1M = 2M | 0, empty at second 53 |
| Final result ready | 40 s after the end | At once |

```timeline
unit s
Voting: 0-20 200,000 per s; 20-120 40,000 per s
1 database: 0-160! backlog, empty at 160
2 databases: 0-53 backlog; 53-120 follows live
step 10 Votes arrive four times as fast as one database can count. The rest waits safely in the log.
step 20 The rush is over. 3 million votes wait for one database, or 2 million for two.
step 53 Two databases have counted everything that came so far. One still has about 2.7 million waiting.
step 120 The vote ends. Two databases are ready at once. One still has 2 million to count.
step 160 One database is ready too, 40 s after the end. The limit is 60 s, so nothing may go wrong.
```

"One database makes it with only 20 seconds to spare. If it fails over once, we miss the limit. So I take two, or four to have room, and add up the sums of all parts. The split by user keeps both votes of one person in the same place, so the key still finds the duplicate."

**The first follow-up is nearly always "what if": prepare three.**

- **The log refuses writes.** The API answers 503. The phone tries again with a random wait, and shows "sending", not "done". We never confirm what is not stored.
- **A vote arrives one second late.** It was sent in time and waited on a bad mobile network. We decide with the show: the API accepts until 3 seconds after the end, by the server's clock.
- **A bot sends a million votes.** One vote per account is already safe. False accounts are the real problem, so limit new accounts per device and address before the show, and mark suspicious votes in the log so they can be removed before the final count.

## Minutes 38 to 45: close it yourself
"To measure: accepted votes per second, the age of the oldest vote that is not counted, and how many votes in the log come after the saved position. That number must be zero at the end, and I would block the final result until it is. (I do not compare votes with rows: a repeated vote is twice in the log and once in the table.) The next limit is the log, not the database. And before the show, we test at 400,000 votes per second, because that peak was a guess."

## How the same drawing sounds at different levels
| | 0 to 1 year | 1 to 2 years | 2 to 3 years |
|---|---|---|---|
| Expected | Asks, draws a working path, knows why the key stops duplicates | Finds the peak without help, chooses the log for a reason | Calculates the backlog, decides about late votes, names the test |
| A good "I do not know" | "I have not used such a log. I need something that stores appends safely and lets me read again." | "I would measure how many rows one batch insert can do." | "I do not know the limit of the CDN for this. I would ask them for a 1 second TTL at 4 million per second." |

## If something goes wrong in the round
| Situation | Say |
|---|---|
| You are lost | "Let me go back to the requirement: the final result must be exact. So the question is where duplicates are removed." |
| You see your own mistake | "This is wrong: if I answer before the log has the vote, a crash loses it. I move the answer behind arrow 2." Correcting yourself scores well. |
| The interviewer is silent | "I have two ways to go on: the counting, or cheating. I take counting unless you prefer the other." |
| They push back twice on the same point | It is a hint. Stop defending. "What load do you have in mind that breaks this?" |
| Only 10 minutes left and no drawing | "I draw the complete path now with simple parts, and mark where I would go deeper." |

**What if the round has 30 minutes?** Halve the questions and the numbers, and keep the drawing: 3, 3, 3, 10, 9, 2. With 60 minutes, use the extra time for a second hard part, not for more boxes.

**A word on languages.** If you are asked how the vote API is built, count CPU. At 0.2 ms of CPU for each vote, 200,000 per second are 40 busy cores. That is realistic for Java or C++. At 1.5 ms, which is not unusual for a Python web framework, it is 300 cores. For two minutes a month, that can still be the right choice, because the machines are rented for an hour. The numbers of milliseconds are assumptions until you measure your own code.

```real
Where: Any design round of 45 minutes, and also the first meeting about a new feature at work, where the same order of steps saves the same time.
Problem: A candidate knew Kafka very well and spoke about partitions from minute 6 to minute 30. At the end there was no API, no data model and no word about duplicate votes. The feedback was "deep, but no design".
Fix: Write the six times on the edge of the board at the start. At each border, say the sentence that moves you on, even if the part before is not perfect.
Problem: Another candidate asked 20 questions and waited after each one. At minute 15 the board was empty, and the interviewer had given most of the design away.
Fix: Ask at most five questions, and turn the rest into statements that can be corrected: "I assume that nobody may change a vote."
```

@@lesson Estimation worked out: traffic, bytes, bandwidth and memory
"Back-of-envelope estimation" has the rules and one small example. Here is the complete method for a system where the **bytes** decide: a photo sharing site. After it, you can do the same for any task with six lines.

## The six lines
| Line | Formula | Decides |
|---|---|---|
| 1. Writes per second | Actions per day / 86,400, times the peak factor | One database, a queue, or shards |
| 2. Reads per second | The same for views | Cache, replicas, CDN |
| 3. Bytes in and out | Requests per second × size × 8 = bits per second | Network, CDN, the bill |
| 4. Storage per year | New bytes per day × 365, plus copies and indexes | Type of store, partitions |
| 5. Hot data in memory | The part that is read often | Size of the cache |
| 6. In progress at once | Requests per second × seconds for each | Threads, connections |

Write the **unit** behind every number. Most wrong estimates are a mixture of units and not a wrong multiplication.

## Units that go wrong
| Trap | Rule |
|---|---|
| Bits and bytes | Networks are sold in **bits**: 1 Gbit/s = 125 MB/s |
| Per day and per second | 1 million per day = 12 per second. 1 billion per day = 12,000 |
| Per month | A month has 2.6 million seconds |
| KB and KiB | 1,000 or 1,024. The difference is 10% at a terabyte. Ignore it in an interview |
| Milli, micro, nano | 1 s = 1,000 ms = 1,000,000 µs = 1,000,000,000 ns |

## Where does the peak factor come from?
"Peak is 2 to 5 times the average" is easier to defend if you can derive it. Say that 80% of the traffic comes in 4 hours of the evening:

```
Without a peak, 4 hours would carry   4 / 24       = 16.7% of the day
They carry 80%                        80 / 16.7    = 4.8 times the average
```

For a site with users all over the world, the factor is nearer to 2. For an exam result or a sale, derive the worst **minute** in the same way, from what makes people come together.

## The photo site
Given: 5 million daily users and 1 million uploads per day. Each user looks at 100 small pictures and 10 large ones. A photo is stored in three sizes: 3 MB, 300 KB and 30 KB. The peak factor is 4.

```
1. Uploads:      1M / 86,400                    = 12 per s, peak 46
2. Views:        5M x 110 / 86,400              = 6,400 per s, peak 25,000
3a. Bytes in:    46 x 3 MB x 8                  = 1.1 Gbit/s at the peak
3b. Bytes out:   500M x 30 KB + 50M x 300 KB    = 15 TB + 15 TB = 30 TB per day
                 30 TB / 86,400 x 8 x 4         = 11 Gbit/s at the peak
4a. Photos:      1M x 3.33 MB                   = 3.3 TB per day, 1.2 PB per year
4b. Rows:        1M x 500 bytes                 = 0.5 GB per day, 180 GB per year
5. Hot rows:     30 days x 1M x 20% x 500 bytes = 3 GB
6. In progress:  46 uploads x 20 s (slow phones) = 920 open uploads
```

```bars
log
Rows per year: 180 GB
Photos per year: 1200000 GB
```

What each line says:

- **1 and 4b**: one PostgreSQL holds the rows for years. No sharding.
- **3b**: 11 Gbit/s must not leave from our servers. With a CDN that answers 95% of the views, the origin sends 0.56 Gbit/s.
- **4a**: object storage, and 90% of the bytes are the **originals** (3 MB of 3.33 MB), which hardly anyone opens. Move them to a cheaper storage class after 30 days. This one sentence saves more than any other choice in the design.
- **6**: 920 open uploads would hold 920 threads for nothing. So phones upload straight to object storage with a pre-signed URL.

> The surprise is usually in one line. Here it is the originals. Say it: "Everything else is small compared with this."

## From payload to disk: the factors people forget
A row of 500 bytes does not cost 500 bytes:

```
Rows per year                                   180 GB
+ indexes, about as large again      x 2      = 360 GB
+ free space in pages, bloat         x 1.3    = 470 GB
+ 2 replicas                         x 3      = 1.4 TB
+ room to grow, disk at most 70% full / 0.7   = 2.0 TB
```

So the disks need about **11 times** the payload. The factors are typical, not laws. For object storage you pay for the logical size, because the provider keeps the copies.

## The same estimate as a program
In a real project, keep the estimate as a small file. If one assumption changes, all lines change with it.

```python
DAY = 86_400

def rate(per_day, peak=4):                      # average and peak, per second
    return per_day / DAY, per_day / DAY * peak

def gbit(bytes_per_s):                          # network links are sold in bits
    return bytes_per_s * 8 / 1e9

users, photos = 5e6, 1e6
avg, peak = rate(photos)
print(f"uploads/s      avg {avg:.0f}, peak {peak:.0f}")
print(f"upload traffic peak {gbit(peak * 3e6):.1f} Gbit/s")
print(f"photo storage  {photos * 3.33e6 / 1e12:.1f} TB/day, {photos * 3.33e6 * 365 / 1e15:.1f} PB/year")

thumbs, large = users * 100, users * 10
avg, peak = rate(thumbs + large)
out = thumbs * 30e3 + large * 300e3             # bytes per day
print(f"image requests avg {avg:,.0f}/s, peak {peak:,.0f}/s")
print(f"download       {out / 1e12:.0f} TB/day, peak {gbit(rate(out)[1]):.0f} Gbit/s")
print(f"origin at 95% CDN hits: peak {gbit(rate(out)[1]) * 0.05:.2f} Gbit/s")
print(f"metadata       {photos * 500 * 365 / 1e9:.0f} GB/year before indexes and copies")
```

It prints:

```
uploads/s      avg 12, peak 46
upload traffic peak 1.1 Gbit/s
photo storage  3.3 TB/day, 1.2 PB/year
image requests avg 6,366/s, peak 25,463/s
download       30 TB/day, peak 11 Gbit/s
origin at 95% CDN hits: peak 0.56 Gbit/s
metadata       182 GB/year before indexes and copies
```

## Memory depends on the language
Line 5 counts plain bytes. Objects in memory are larger. I measured one million 8-byte IDs (64-bit Python 3.14, Java 25, GCC on Windows):

| Structure | Python | Java | C++ |
|---|---|---|---|
| Plain array: `array('q')`, `long[]`, `std::vector<long long>` | 8 bytes each | 8 | 8 |
| List of objects: `list`, `ArrayList<Long>` | 44 | 30 | (stores the values, so 8) |
| Hash set: `set`, `HashSet<Long>`, `std::unordered_set` | 70 | 67 | about 30, plus the allocator's own bytes |

So "10 million user IDs are 80 MB" is right for an array and wrong by a factor of 8 for a set in Python or Java. In an interview, add: "in a hash set that is 600 to 700 MB in Java, so I use a sorted array, or a bitmap if the IDs are dense." (A Redis set of this size is a hash table too. It moves the memory to another machine, and does not save it.) Why it is so is explained in the topics Python, Java, and C and C++.

## Check the result from the other side
Two quick tests find most mistakes:

1. **Per person.** 30 TB / 5M users = 6 MB per user and day. That is two photos from a phone. Plausible. If it were 6 GB, a unit is wrong.
2. **Against something known.** 12 uploads per second means one every 80 ms. For 5 million users, that sounds small, but only one in five uploads something each day.

## How exact must it be?
Wrong by 2: no problem. Wrong by 10: the design may change. So work with one digit, and use your time for the input that is least certain. If you are unsure whether a user looks at 10 or at 100 pictures, calculate both, and see if the decision changes. When it does not, move on.

```real
Where: A team plans a feature in which drivers upload a short video of each damaged parcel.
Problem: The plan said "10,000 videos per day, 0.1 per second, no problem". Nobody wrote the size. Each video had 80 MB, so 800 GB arrived per day, mostly between 17:00 and 19:00, through the same servers as the order API.
Fix: Never stop after requests per second. Multiply by the size and by 8. Here 800 GB in two hours is 0.9 Gbit/s, so upload directly to object storage and let the app reduce the video to 8 MB first.
Problem: The cache was ordered with 4 GB, because 20 million entries of 200 bytes are 4 GB. It was full after a third of the entries.
Fix: Measure the real size of 100,000 entries in the real store, then multiply. Keys, pointers and free space often double or triple the payload.
```

@@lesson Capacity planning: from a business number to machines and a date
An estimate says how much you need. A **capacity plan** adds three things: what one machine really does (measured), what must still work when a part is missing, and the **date** when the next limit is reached. Interviewers ask it as "How many servers?" and "When does this design stop working?"

## The method in five steps
```flow
Business number > Requests at the worst minute > Limit of one unit, measured > Units, with one zone missing > Date of the next limit
```

The example is the order API of a shop. Today: 900 requests per second in a normal peak. A sale brings 3 times that. The traffic grows by 8% per month.

## Step 1. Measure one unit: find the knee
A **unit** is what you add when you need more, for example one container with 4 CPUs. Send it slowly rising traffic and write down latency and throughput. (**p50** is the time that half of the requests stay under, **p99** the time that 99% stay under.)

| Sent per s | Answered per s | p50 | p99 | CPU |
|---|---|---|---|---|
| 100 | 100 | 38 ms | 80 ms | 18% |
| 200 | 200 | 40 ms | 95 ms | 36% |
| 300 | 300 | 44 ms | 140 ms | 54% |
| 400 | 400 | 58 ms | 290 ms | 73% |
| 450 | 440 | 180 ms | 1,900 ms | 88% |
| 500 | 430 | 900 ms | 6,000 ms | 95% |

(An invented example with the usual shape.) The **knee** is the last point before p99 explodes: 400 per second. Notice the last row. More was sent and **less** was answered, because the unit works on requests whose clients have left.

Three rules for this test:

- Send at a **fixed rate**. A test tool that waits for each answer before it sends the next one slows down together with the server, and hides the problem. This mistake is called **coordinated omission**.
- Use many different users and products. With one product, you measure the cache.
- Test the unit together with the real database, but watch the database. If it is at 80%, you have found the limit of the database and not of the unit.

## Step 2. Units, with one zone missing
Plan each unit at 60% of its knee: 400 × 0.6 = **240 per second**. The rest is room for small bursts, a slow neighbour and a release in progress. The units stand in three zones, and one zone may fail. So **two** zones must carry everything:

```
Sale peak:         900 x 3        = 2,700 per second
Units needed:      2,700 / 240    = 11.25 -> 12, in two zones
Per zone:          12 / 2         = 6
In total:          6 x 3          = 18 units
```

```bars
max 100
Normal peak, all zones, of the knee: 12.5 %
Sale, all zones: 37.5 %
Sale, one zone gone: 56 %
```

18 units look like a waste on a normal day. That is what autoscaling is for: 6 units (2 per zone) are enough for the normal peak, and the other 12 come **before** the sale by the calendar. With two zones instead of three you would need 24, because one zone alone must carry it all.

## Step 3. The date of each limit
Every resource has a limit: writes on the primary, connections, disk, address space, a quota of the cloud account. For steady growth, the time until a limit is

```
months = log(limit / now) / log(growth per month)
```

```python
import math

knee, use = 400, 0.60                       # measured: requests/s of one server; planned use
growth, sale = 1.08, 3                      # 8% more per month, a sale is 3 times a normal peak

def servers(rps, zones=3):                  # one zone may be gone
    need = math.ceil(rps / (knee * use))
    return math.ceil(need / (zones - 1)) * zones

def months_until(limit, now):               # when does growing traffic reach a limit?
    return math.log(limit / now) / math.log(growth)

for m in (0, 6, 12, 18):
    peak = 900 * growth**m * sale
    print(f"month {m:2}: sale peak {peak:6,.0f}/s  servers {servers(peak):3}  "
          f"db connections {servers(peak) * 10:4}")

print(f"writes      reach 1,800/s in {months_until(1800, 900 * sale * 0.30):4.1f} months")
print(f"connections reach 400 of 500 in {months_until(400 / 10 * 2 / 3 * knee * use, 900 * sale):4.1f} months")
# disk: 60 GB this month, 8% more each month, 2,000 GB left until 80% full
print(f"disk        reaches 80% in     {math.log(1 + 2000 * 0.08 / 60) / math.log(growth):4.1f} months")
```

```
month  0: sale peak  2,700/s  servers  18  db connections  180
month  6: sale peak  4,285/s  servers  27  db connections  270
month 12: sale peak  6,799/s  servers  45  db connections  450
month 18: sale peak 10,789/s  servers  69  db connections  690
writes      reach 1,800/s in 10.4 months
connections reach 400 of 500 in 11.2 months
disk        reaches 80% in     16.9 months
```

Here 30% of the requests write. The primary was measured at 3,000 write transactions per second, so 1,800 (60%) is the planned limit. Each server has a pool of 10 connections, and the database allows 500.

A useful shortcut: at 8% per month, traffic **doubles in 9 months** (72 / 8). This "rule of 72" works well for small growth rates.

## Step 4. Subtract the time you need
A limit in 10.4 months sounds far away. But sharding a live database can take half a year. So the start date is what counts:

```timeline
unit months
Writes under the limit: 0-10.4 fine; 10.4-14! too much
Sharding project: 4-10 six months
Latest start: 0-4 time to prepare
```

| Resource | Time to get more | So start when you have left |
|---|---|---|
| Containers in the cluster | Seconds to minutes | Automatic |
| Machines from the cloud | Minutes, but quotas need days | A month: raise the quota early |
| A bigger database machine | A short failover, planned | A month |
| Read replicas | Hours to days to copy | A month |
| Shards | Months | Half a year or more |

Before the big project, look for the cheap steps that move the date: a bigger machine, moving one busy table away, fewer writes per order.

## Step 5. Write the plan as a table
| Resource | Now, sale | Planned limit | Full in | Action, owner |
|---|---|---|---|---|
| App units | 18 | Quota 100 | More than 18 months | None |
| Writes on primary | 810 per s | 1,800 per s | 10 months | Decide on sharding in 4 months |
| Connections | 180 | 400 | 11 months | PgBouncer, 2 weeks of work |
| Disk | 1.2 of 4 TB | 3.2 TB | 17 months | Drop order events older than 2 years |

One line per resource, updated each month from real numbers. If reality leaves the line, the plan is wrong, and you find out early.

## The language changes the table
The unit has 4 CPUs, but the number of **processes** in it depends on the language, and each process has its own pool:

| | Python (default build) | Java | C++ or Go |
|---|---|---|---|
| Processes per unit | 4, one per CPU because of the GIL | 1 | 1 |
| Pool of 10 for each process | 40 connections per unit | 10 | 10 |
| 18 units | **720 connections, over the limit of 500 today** | 180 | 180 |
| Memory | Each process has its own copy of code and caches | One heap, plus threads and JIT code outside the heap | Smallest |
| After a start | Full speed quickly | Slower until the JIT compiler has worked, so warm up before taking traffic | Full speed at once |

So the Python team needs a pooler such as PgBouncer on the first day, or pools of 2. And the Java team must not judge a unit in its first minute. The load test in step 1 needs a warm-up phase, too.

## The price of a request
```
18 units x 0.20 per hour (invented price)   = 3.60 per hour
Average traffic 300 per s x 3,600           = 1.08 million requests per hour
Per 1,000 requests                          = 0.0033
```

This number is more useful than the bill. If the bill grows and the price per 1,000 requests stays the same, you have more customers. If the price grows, something became wasteful. It also shows what the reserve costs: with 6 units on normal days, the price falls to a third.

> Likely next question: "Why not simply autoscale everything?" Autoscaling moves the app units. It does not move the primary, the connection limit, the quota or a partner's rate limit. The plan is for the things that do **not** scale by themselves.

```real
Where: The month before a big yearly sale, when a team must say how many machines it wants and which part would fail first.
Problem: A team doubled the app servers for the sale. At the start, all of them opened their connection pools, the database refused new connections, and the site was down with 40% CPU everywhere.
Fix: Go through the plan for every resource, and not only for the one with the best graph. Test the full number of servers with their pools **before** the day.
Problem: The database disk was full on a Sunday. The growth had been 60 GB per month for a year, and then a new feature wrote an event per click.
Fix: Alert on the **date**, not on the level: "at the speed of the last 7 days, this disk is full in 10 days". It reacts to a change in speed, which a fixed limit of 80% does not see in time.
Story: For the launch of Pokémon GO in 2016, the teams planned for a target and a worst case of about 5 times that target. The traffic reached 50 times the target. Google added capacity, and before the start in Japan the cluster was upgraded so that it could grow by over a thousand nodes. | https://cloud.google.com/blog/products/containers-kubernetes/bringing-pokemon-go-to-life-on-google-cloud
```

@@lesson The map: one order from the browser to the disk, and where each part is explained
A user taps "Buy". This lesson follows that one **write** down to the magnetic or flash cell that keeps it, and back up to the email. At each stop you get what happens, how long it takes, what can go wrong, and the **name of the lesson** that opens this part completely. Use it as the table of contents for all deep topics. (The way of a **read** is in "One request through every cache layer" in Caching in Systems, and "One request, every millisecond, and the slow tail" in Distributed Systems.)

## The whole way
```seq
Phone -> Balancer: POST /orders, key k-77
Balancer -> App: over an open connection
App -> Postgres: BEGIN, stock, order, outbox
Postgres -> Disk: log record, fsync
Postgres -> Standby: the same log record
Standby --> Postgres: stored
Postgres --> App: COMMIT is done
App --> Phone: 201, order 881 (through the balancer)
note: From here on the user no longer waits
Postgres -> Event log: outbox row, by a relay
Event log -> Workers: email, search, cache delete
```

## The time budget, inside the data centre
The connection from the phone is already open. All values are an example of the usual size:

| Stop | ms | Sum |
|---|---|---|
| Balancer: ends TLS, chooses a server | 0.5 | 0.5 |
| Kernel and container: socket, wake-up, wait for a CPU | 0.2 | 0.7 |
| App: parse JSON, check token and rules | 1.3 | 2.0 |
| Rate limit in Redis | 0.5 | 2.5 |
| Wait for a database connection | 0.2 | 2.7 |
| Four statements in the transaction, 0.7 ms each with the network | 2.8 | 5.5 |
| COMMIT: log to the local disk and to the standby in another zone | 2.5 | 8.0 |
| App: build the reply, balancer sends it | 1.0 | 9.0 |

```timeline
unit ms
Balancer, kernel, app: 0-2 checks; 8-9 reply
Redis, pool: 2-2.7 limit
Database: 2.7-5.5 four statements; 5.5-8 COMMIT
```

More than half of the time is the transaction, and the largest single step is the COMMIT. It is the only step that must wait for a disk **and** for another building. Everything above it is there to reach this point; everything after it can be late.

## Stop by stop
### 1. The phone and the network
The app creates the key `k-77` **before** the first try, so that a repeated tap or a retry is the same order. Then the request goes through DNS, TCP, TLS and HTTP.

- Breaks: the reply is lost. The phone does not know whether the order exists, and repeats with the same key.
- Deeper: "How a DNS lookup works" (DNS), "Opening and closing a connection" (TCP and UDP), "How TLS works" (HTTP, HTTPS and TLS), "Idempotency, concurrency and versioning" (API Design).

### 2. The edge: CDN and load balancer
A CDN cannot store a POST. But it can carry it: the TLS handshake is made near the user, and the rest goes over warm connections. The balancer picks a healthy server.

- Breaks: the server closes an idle connection at the moment when the balancer uses it, and the user gets a 502.
- Deeper: "Load balancing and discovery from the inside" (Distributed Systems), "CDN caches: keys, purging and private data" (Caching in Systems).

### 3. The kernel and the container
The network card writes the packet into memory, the kernel puts the bytes into the buffer of the socket, and `epoll` wakes the process. The process lives in a container: an ordinary process with a limited view and limited CPU time.

- Breaks: the container has used its CPU share for this period of 100 ms and is **stopped** until the next one. The p99 rises while the average CPU looks low.
- Deeper: "I/O models: from the network card to your code, and epoll inside" (Concurrency), "The CPU limit, throttling, and limits on processes and disk" (Docker and Containers).

### 4. The language runtime
Now your code runs. What "a request" is depends on the language:

| | Python | Java | C++ |
|---|---|---|---|
| Who runs the request | One of several processes, in a thread or an event loop | A thread of the pool, or a virtual thread | A thread or an event loop, one per core |
| The order object | A dict or class instance, counted by references | An object in Eden, moved or dropped by the garbage collector | A value on the stack, or on the heap with an owner |
| Typical trap | A blocking call inside `async def` stops all requests of this process | A pool with an endless queue hides overload | A pointer to data of a request that has ended |
| Deeper | "The GIL, threads, free threading and subinterpreters" and "Python in web services: WSGI, ASGI, workers and pools" | "Executors, futures and the ways they fail silently" and "Garbage collection: what happens step by step" | "Smart pointers, exceptions and who owns what" |

### 5. The CPU caches
Parsing 2 KB of JSON takes some microseconds, if the data is in the CPU caches. A miss to the main memory costs about 100 ns. That is nothing for one order, and it decides whether the product search over 5 million items takes 5 ms or 500 ms.

- Deeper: "A read, step by step: hit and miss" and "What all this decides in a system design" (CPU Caches and Memory).

### 6. Shared limits: rate limit and connection pool
Redis counts the requests of this user in one atomic step. Then the app takes a connection from its pool.

- Breaks: another query became slow, all connections are busy, and orders wait **in front of** a database that looks idle.
- Deeper: "Rate limiting, every algorithm" (Distributed Systems), "Redis inside: one command from socket to memory" (Caching in Systems), "Connection pools, timeouts and dead peers" (TCP and UDP).

### 7. The transaction
```sql
BEGIN;
INSERT INTO orders (id, user_id, idem_key, total) VALUES (881, 7, 'k-77', 4990);   -- UNIQUE (user_id, idem_key)
UPDATE stock SET n = n - 1 WHERE product_id = 42 AND n > 0;                        -- 0 rows: sold out, ROLLBACK
INSERT INTO order_lines (order_id, product_id, qty) VALUES (881, 42, 1);
INSERT INTO outbox (event_type, payload) VALUES ('order.placed', '{"order": 881}');
COMMIT;
```

For the `UPDATE`, the database walks down a B+ tree with three or four pages, finds the row, locks it, and writes a **new version**. Readers still see the old one. All this happens in pages in memory, the buffer pool.

- Breaks: 1,000 buyers want product 42 at the same moment. They wait in line for one row lock, and each holds a connection while waiting.
- Deeper: "The B+ tree at page level: searches, splits and bloat", "MVCC in depth: which version of a row do you see?" and "Locks, deadlock detection and serializable, from the inside" (Storage Engines).

### 8. COMMIT: the moment of truth
The changed pages stay in memory. Only the **log** goes to the disk: some hundred bytes, appended at the end, then `fsync`. The standby gets the same bytes. After its answer, the order survives a power cut and the loss of a machine.

- Breaks: the server dies one millisecond **before** the log is on the disk: the order never existed, and the phone repeats it. One millisecond **after**: it exists, and the repeat finds the key.
- Deeper: "The write-ahead log: commit, checkpoint, crash recovery" and "From write() to durable: page cache, fsync and atomic rename" (Storage Engines), "One leader: replication, lag and failover" (Distributed Systems).

### 9. After the answer
| What | When | Deeper |
|---|---|---|
| A relay reads the outbox and publishes `order.placed` | Some ms to 1 s | "Saga and outbox, step by step" (Microservices) |
| A worker sends the email, perhaps twice | Seconds | "Idempotency and the truth about 'exactly once'" (Distributed Systems) |
| The cached product page is deleted | Up to 1 s | "Races between cache and database" (Caching in Systems) |
| The search index learns about the lower stock | 1 s and more | "Beyond the B+ tree: hash, inverted, spatial, BRIN and vector indexes" (Storage Engines) |
| The changed page itself reaches the data file, at a checkpoint | Minutes | "The buffer pool: hit, miss, pin, dirty, evict" (Storage Engines) |
| The SSD moves the data internally to free blocks | At any time | "What a disk really does: HDD, SSD and cloud volumes" (Storage Engines) |

## The same map as a list of questions
When you see a drawing, ask at each stop which of these it answers:

```layers
Phone | Which key makes a repeat harmless?
Edge | What must not even reach us?
Server | What fills first: CPU, memory, threads or connections?
Runtime | What stops all requests of a process at once?
Database | Which single row or page do all want?
Disk and standby | How many copies exist when we say "done"?
After the answer | What may be late, and who notices when it is too late?
```

## Which topic when?
| The interviewer asks about | Read first |
|---|---|
| "Why is it slow only sometimes?" | Distributed Systems, Concurrency |
| "Can we lose data here?" | Storage Engines, Distributed Systems |
| "How many machines?" | This topic, then Concurrency and Containers |
| "What if the cache is empty?" | Caching in Systems |
| "Why Java and not Python here?" | Python, Java, C and C++ |

```real
Where: An online shop in which "Buy" sometimes took 400 ms, although the average was 9 ms. The team used the stops above as a checklist.
Problem: Every team showed a good graph. The app was idle, the database answered in 3 ms, the network was fine. The time was lost **between** the boxes: the container was stopped by its CPU limit about once a second, when four processes worked at the same moment.
Fix: Measure the waiting at each border, not only the work inside: time in the accept queue, throttled periods, wait for the pool, wait for row locks. The limit was raised, and the p99 fell to 25 ms.
Problem: To make COMMIT faster, somebody switched off the wait for the disk (`synchronous_commit = off`). Orders became 2 ms faster. After a crash, the last fraction of a second of orders was gone, and the users had seen "thank you".
Fix: Decide it per type of data. Clicks may be lost, orders may not. PostgreSQL lets you set this for each transaction.
```

@@lesson Choosing between components, with numbers
"Why Kafka and not a table?" "Why a cache and not a replica?" A good answer compares two options on the same requirement and names the number where the choice would change. The choice of the **database** has its own lesson, "Choosing storage in a system design interview" in the topic Storage Engines. This one is about the parts around it.

## The rule: start left, move right when a number forces you
| Need | Start with | Move to | When |
|---|---|---|---|
| Faster reads | An index | Cache, then replicas | The query is already good and the database is above 60% |
| Background jobs | A table in your database | RabbitMQ or SQS, then Kafka | Thousands of jobs per second, several teams, or reading again |
| Text search | `LIKE 'abc%'`, full text in PostgreSQL | Elasticsearch | Typing errors, ranking, facets, or slow above some millions of rows |
| Live updates | Ask again every 10 s | SSE, then WebSocket | The answer is mostly "nothing new", or both sides talk |
| Files | Object storage | + CDN | Many reads, or users far away |
| Scheduled work | One cron with a lock row | A workflow engine | Many steps, retries over days |
| One service | Modules in one program | Several services | Teams block each other, or parts need different machines |

Moving right costs work every month: upgrades, alerts, backups, knowledge. So the left column wins every tie.

## Queue: table, broker or log?
Three candidates for "send 300 emails per second at the peak, 5 million per day":

| Question | Table with `SKIP LOCKED` | RabbitMQ or SQS | Kafka |
|---|---|---|---|
| Job saved together with the order? | **Yes**, the same transaction | No, needs an outbox | No, needs an outbox |
| Jobs per second | Thousands | Tens of thousands | Hundreds of thousands and more |
| Delay between try 1 and try 2 | `run_at` in the row | Delay queues, SQS up to 15 min | You build it |
| Several independent readers | Awkward | One queue for each | **Natural** |
| Read last week again | Only if you keep rows | No | **Yes** |
| New system to run | None | One | One, larger |

`SKIP LOCKED` is what makes a table work as a queue. Each worker locks the rows it takes, and the others skip locked rows instead of waiting for them. So two workers never hold the same job at the same time.

Is "thousands" true for a table? I measured it. PostgreSQL 18 on a laptop, 600,000 waiting jobs, 8 connections:

```sql
WITH j AS (
  SELECT id FROM jobs WHERE run_at <= now()
  ORDER BY run_at, id LIMIT 100                  -- take 100 at a time
  FOR UPDATE SKIP LOCKED)
DELETE FROM jobs USING j WHERE jobs.id = j.id
RETURNING payload;
```

```bars
One job per transaction: 6200 jobs per s
100 jobs per transaction: 52000 jobs per s
```

(A single short run without any work in the jobs, so take it as an order of magnitude.) 300 per second is far below both.

**When does the worker COMMIT?** After the work. If it dies before, the rows are free again and the batch runs a second time, so up to 100 emails may go out twice. If it commits first, a crash loses up to 100 jobs. But 100 emails of 250 ms, one after the other, would hold the transaction for 25 seconds. Then take fewer at a time, or write a `locked_until` into the rows, commit, send, and delete them afterwards.

**Answer:** "A table. The email job is written in the order's transaction, so it cannot get lost, and I need no outbox. I would move to a broker when several teams want the event, or above some thousands per second." The weak point is known too: every job is one inserted and one deleted row, so vacuum must keep up, and a long transaction somewhere else stops it from cleaning.

When does the answer become Kafka? "Every click of every user, 100,000 per second, for the warehouse, for recommendations and for fraud checks." Volume, several readers, and reading again: three reasons at once.

## Cache or read replica?
| | Cache | Replica |
|---|---|---|
| Helps when | The **same** items are read again and again | Every read is different: searches, reports |
| Saves | The whole query | Only moves it to another machine |
| Old data | Up to the TTL, or a lost delete | The lag, normally under a second |
| New code | Keys, deletes, stampedes | Choose the connection, handle "read my own write" |
| If it fails | All reads hit the primary **at once** | Reads go to the other replicas |

Decide with one measurement: the share of repeated reads. Take one hour of real reads and count the different keys. 10 million reads of 200,000 different products mean a hit rate of up to 98%: a cache. 10 million reads of 9 million different keys mean 10%: a cache does almost nothing here, so use a replica or a better index.

```
best possible hit rate = 1 - different keys / all reads
products:  1 - 200,000 / 10,000,000    = 98%
searches:  1 - 9,000,000 / 10,000,000  = 10%
```

## Asking or pushing: 1 million open pages
With **polling**, the page asks again and again. With **SSE** (server-sent events), it keeps one connection open, and the server sends a message when there is news. A **WebSocket** is such an open connection in which both sides can send.

A page shows the status of an order. It changes about 5 times in 30 minutes.

```
Polling every 5 s:   1M / 5                = 200,000 requests per second
                     360 questions per user in 30 minutes for 5 answers: 98.6% say "nothing new"
SSE:                 1M open connections x 20 KB = 20 GB of memory in total
                     1M x 5 / 1,800 s      = 2,800 messages per second
```

```bars
log
Polling: 200000 per s
SSE messages: 2800 per s
```

SSE wins here. It wins **not** with 2,000 open pages: polling is then 400 requests per second, which any server does, with no open connections to care for during a release. A middle way is polling with a clever interval: every 30 s while the food is cooked, every 3 s when the driver is near.

## Synchronous or asynchronous?
Ask three questions about the second step:

1. Does the user need its **result** to go on? Then synchronous.
2. May it fail for ten minutes without harm? Then asynchronous.
3. How much slower and less reliable does it make the call?

```
Order call alone:     40 ms,  99.95% available
+ email provider:     40 + 250 = 290 ms,  99.95% x 99.5% = 99.45%
```

A synchronous email makes the order **seven times slower and fails eleven times as often** (0.55% against 0.05%). This calculation is a stronger argument than "loose coupling".

## Balancer: layer 4 or layer 7? Function or server?
- **Layer 7** (reads HTTP) is the default for APIs: routes by path, retries, ends TLS. **Layer 4** (sees only connections) for other protocols, very high packet rates, or when TLS must reach the server untouched. Big sites put 4 in front of 7. One trap: with long-lived HTTP/2 or gRPC connections, a layer 4 balancer sends all requests of a client to **one** server.
- **Functions** (serverless) for rare or jumping load, containers for steady load. The calculation is in "System design with containers: sizing, density, sidecars and when not to use them" in the topic Docker and Containers.

## Which language for the new service?
Decide by where the time goes, and by who will maintain it:

| The service mostly | Good choice | Reason, and the price |
|---|---|---|
| Waits for databases and other services | What the team knows best | The language is not the limit. 1 ms or 0.3 ms of CPU next to 30 ms of waiting |
| Calls models and works with data | Python | The libraries are there, and their heavy part is C++. Pure Python loops are slow |
| Handles business rules at high traffic for years | Java, C#, Go | Real threads, strong tools, types. Java needs memory and a warm-up |
| Must answer in microseconds, or sits in every request (proxy, cache, game server) | C++, Rust | No garbage collector, control of memory. Slower to write, and in C++ memory bugs become security holes |

## How to say it
**"I choose X over Y, because of [requirement with a number]. It costs me Z. At [number] I would change."** For example: "Polling over WebSocket, because we have 2,000 users at the same time. It costs up to 10 seconds of delay. At 100,000 users I would change to SSE."

```real
Where: The weekly design review of a company with 25 developers and 40 orders per minute.
Problem: A proposal had Kafka, Redis, Elasticsearch and four services for an invoice feature. Asked for the numbers, the author found 58,000 invoices per day, under one per second.
Fix: One table for the invoices, one for the jobs, PDF files in object storage. The proposal got a last section: "We look at this again above 500 invoices per second".
Problem: The opposite case, one year later. The jobs table also carried 3,000 click events per second, and a nightly report kept a transaction open for two hours. Deleted rows could not be cleaned, and taking a job slowed from 1 ms to 400 ms.
Fix: Move the clicks to a log, because they need volume and no transaction. The email jobs stay in the table. Set a limit for the length of transactions.
Story: On 9 February 2016 Stack Overflow answered 209 million HTTP requests with 11 web servers, 4 SQL Servers and 2 Redis servers. Nick Craver wrote that it had run on a single web server a few times by accident: it works, but it is not a good idea. | https://nickcraver.com/blog/2016/02/17/stack-overflow-the-architecture-2016-edition/
```

@@lesson Failure analysis: a method that finds the weak points of any drawing
"What if this fails?" is asked in every round. Most candidates answer box by box, and stop at "we have two of them". This lesson gives a method that takes ten minutes in a design review and two minutes in an interview. (Walking along every **arrow** with slow, crashed and twice is shown in "Two complete designs: failure at every arrow" in the topic Distributed Systems. Here the question is how to find, rank and limit the failures.)

## Step 1. List everything the request needs, and mark it hard or soft
A **hard** dependency must work, or the request fails. A **soft** one can be missing, with a simpler answer. Example: "place an order" in a shop. The availabilities are assumptions:

| Dependency | Available | Hard today? | Must it be hard? |
|---|---|---|---|
| Balancer, app | 99.99% each | Yes | Yes |
| Orders database | 99.95% | Yes | Yes |
| Payment provider | 99.9% | Yes | Yes |
| Login service | 99.95% | Yes | No: check the signed token locally |
| Stock service | 99.95% | Yes | Yes |
| Tax service | 99.9% | Yes | No: keep yesterday's tax rates |
| Discounts | 99.5% | Yes | No: order without a new discount, or a cached rule |
| Recommendations | 99.5% | Yes | No: leave the box out |
| Email | 99.5% | Yes | No: send it later from a queue |

If all parts must work, the availabilities multiply:

```
All ten are hard:        0.9999² x 0.9995³ x 0.999² x 0.995³   = 98.1%   -> 13.4 hours down in 30 days
Only the five that must: 0.9999² x 0.9995² x 0.999             = 99.78%  -> 1.6 hours
```

```bars
All hard: 13.4 hours per 30 days
Only what must be hard: 1.6 hours per 30 days
```

No server was added. Five dependencies became soft, and the downtime fell to an eighth. This is the cheapest improvement in most designs, and it starts with one question per box: **"What do we show without it?"**

## Step 2. Give the soft ones a time limit and an answer
A soft dependency that is **slow** is still hard, until it has a timeout and a fallback (the answer you give without it). The reason is the threads. The app in this picture has three:

```graph
node Customers 0 0 users
node Shop app 1 0 server
node Price 0 1 coins
node Ratings 1 1 star
Customers -> Shop app
Shop app -> Price
Shop app -> Ratings
start Shop app: 3 threads free
step Normal. For each page, the app asks for the price and the ratings. Both answer quickly. | Shop app -> Price: price? | Shop app -> Ratings: ratings?
step The ratings service hangs. Page 1 has its price, but its thread waits for the ratings. | !Ratings | Shop app -> Ratings: ratings? | Shop app: !page 1 waits, 2 threads free
step More customers come. Each page takes a thread and waits too, until no thread is left. | Customers -> Shop app: pages 2 and 3 | Shop app: !page 1 waits, !page 2 waits, !page 3 waits
step Page 4 gets no answer at all. A part that nobody needs has stopped the whole shop. | Customers -x Shop app: page 4 | !Shop app
step Now the same with a time limit of 150 ms. The ratings still hang, but the app stops waiting. | +Shop app | Shop app -> Ratings: ratings? | Shop app: page 1, 2 threads free
step The page goes out without ratings. Its thread is free again for the next customer. | Shop app -> Customers: page, no ratings | Shop app: 3 threads free
```

The same page in three languages: the price is required, the ratings are optional and take 2 seconds today.

```python
import asyncio

async def price():   await asyncio.sleep(0.030); return 4990          # required
async def ratings(): await asyncio.sleep(2.000); return ["*****"]     # optional, slow today

async def optional(call, seconds, fallback):
    try:
        return await asyncio.wait_for(call, seconds)     # also cancels the call
    except Exception:                                    # late or broken: same answer
        return fallback                                  # count this in a metric

async def page():
    p, r = await asyncio.gather(price(), optional(ratings(), 0.150, []))
    return {"price": p, "ratings": r}

print(asyncio.run(page()))       # {'price': 4990, 'ratings': []}   after 150 ms, not 2 s
```

```java
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

public class ProductPage {
    static int price() { sleep(30); return 4990; }                       // required
    static List<String> ratings() { sleep(2000); return List.of("*****"); }   // optional, slow today

    static void sleep(long ms) {
        try { Thread.sleep(ms); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
    }

    public static void main(String[] args) {
        ExecutorService core = Executors.newFixedThreadPool(20);
        ExecutorService extras = Executors.newFixedThreadPool(5);        // own pool: ratings cannot fill "core"
        var p = CompletableFuture.supplyAsync(ProductPage::price, core);
        var r = CompletableFuture.supplyAsync(ProductPage::ratings, extras)
                .completeOnTimeout(List.of(), 150, TimeUnit.MILLISECONDS)
                .exceptionally(e -> List.of());                          // late or broken: same answer
        System.out.println("price=" + p.join() + " ratings=" + r.join());   // price=4990 ratings=[]
        core.shutdown();
        extras.shutdownNow();       // the late call was NOT cancelled by the timeout, its thread was still busy
    }
}
```

```cpp
#include <chrono>
#include <future>
#include <iostream>
#include <memory>
#include <string>
#include <thread>
#include <vector>
using namespace std::chrono_literals;

int price() { std::this_thread::sleep_for(30ms); return 4990; }                       // required
std::vector<std::string> ratings() { std::this_thread::sleep_for(2s); return {"*****"}; }   // optional

int main() {
    auto t0 = std::chrono::steady_clock::now();
    auto result = std::make_shared<std::promise<std::vector<std::string>>>();
    auto r = result->get_future();
    std::thread([result] {                       // not std::async: its future WAITS in the destructor
        try { result->set_value(ratings()); } catch (...) { result->set_exception(std::current_exception()); }
    }).detach();                                 // a real server uses a small fixed pool here
    int p = price();
    std::vector<std::string> list;               // empty is the fallback
    if (r.wait_until(t0 + 150ms) == std::future_status::ready) {
        try { list = r.get(); } catch (...) {}   // broken: same answer as late
    }
    auto ms = std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now() - t0);
    std::cout << "price=" << p << " ratings=" << list.size() << " after about " << ms.count() << " ms\n";
}
```

The three differ in what happens to the late call:

- **Python**: `wait_for` cancels the coroutine, so its connection is given back.
- **Java**: `completeOnTimeout` only stops the **waiting**. The call goes on and keeps its thread. Therefore the extra call has its own small pool, and the HTTP client needs its own timeout too.
- **C++**: a future from `std::async` waits in its destructor until the work has ended. The page would take 2 seconds although the timeout was 150 ms. Use a promise with a thread pool, or an asynchronous library with cancellation.

And if the ratings fail for one hour, do not try 1,000 times per second. A circuit breaker belongs around the call: "Circuit breaker in code, and the Spring Cloud map" in Microservices.

## Step 3. For each hard one: how far does the damage go?
The **blast radius** is the share of users or features that one fault reaches. Ask for each box, and also for things that are not boxes:

| What fails | Reaches | Make it smaller |
|---|---|---|
| One app server | Requests in progress, 1 of 18 | Retry idempotent calls |
| One zone | A third of the servers | Two zones can carry all |
| Primary database | **All** writes | Failover in 30 s; split by customer, so one shard is 1/8 |
| A bad release | **All**, if released at once | 1%, then 10%, then all, with an automatic stop |
| A wrong setting or flag | **All, within seconds** | The same steps as for a release |
| An expired certificate | **All**, at one second | Renew automatically, alert 21 days before |
| One customer with huge requests | All who share the queue | Limits per customer, own cells (separate copies of the system for groups of customers) |
| DNS, login of the staff, the monitoring | All, and the **repair** too | A second way in that is tested |

The upper lines get much attention. The middle ones cause more outages, because redundancy does not help: three zones run the same wrong setting.

## Step 4. How do we notice, and how long does it take?
Downtime is number × duration. The duration has four parts:

```timeline
unit min
Notice: 0-6 alert after 6 min
Understand: 6-26! which part, which change
Act: 26-31 roll back
Recover: 31-40 caches fill, queues empty
```

Four such incidents per year are 4 × 40 = 160 minutes, or 99.97%. If a release is rolled back by itself when the error rate rises, the 20 minutes of understanding disappear: 4 × 20 = 80 minutes, 99.985%. **Faster repair is worth as much as fewer failures**, and is often easier.

Write for each line of the table: which graph shows it, which alert fires, which action helps. If you find no graph, you have found the real problem.

## Step 5. Rank, and do three things
Give each failure 1 to 3 points for "how often", "how bad" and "how hard to notice", and multiply:

| Failure | Often | Bad | Hidden | Points | Action |
|---|---|---|---|---|---|
| Bad release | 3 | 3 | 1 | 9 | Steps with automatic rollback |
| Payment provider slow | 3 | 2 | 1 | 6 | Timeout, breaker, second provider for new payments |
| Outbox relay stands still | 1 | 2 | 3 | 6 | Alert on the age of the oldest event |
| Primary dies | 1 | 3 | 1 | 3 | Failover, practised each quarter |
| Backup is empty | 1 | 3 | 3 | 9 | Restore automatically each week |
| Zone lost | 1 | 2 | 1 | 2 | Enough spare, test once a year |

The points are not science. They start the right discussion: the quiet failures (relay, backup) rise above the dramatic one (zone).

## Step 6. Keep working without the control system
A strong idea for the last line of your answer is **static stability**: when something breaks, the system goes on with what it already has, and needs **no new action** to survive.

- Three zones already have enough servers. Nothing must be started while the zone is down, at the very moment when everybody else wants machines.
- The app keeps its last good configuration when the configuration service is away.
- The balancer keeps the last list of servers when the registry is silent. An empty list is treated as an error, not as "no servers".

## In the interview: two minutes
"Of these ten boxes, five must work. The other five have a timeout and a simple answer. The largest blast radius has the primary database: failover takes about 30 seconds, orders fail with a clear message, nothing confirmed is lost, because the standby is synchronous. More likely than that is a bad release, so I release to 1% first. And the quiet one is the outbox relay: I alert on the age of the oldest event."

```real
Where: The "what can go wrong" page of a design document, one hour with four people before the code is written.
Problem: The recommendations were called "optional" in the drawing. In the code, the call had no timeout. When the service hung, all threads of the shop waited for a box that nobody needs.
Fix: Test each soft dependency by switching it off and by making it **slow**. The second test finds more. Run it in the pipeline: checkout must pass with recommendations answering after 30 seconds.
Problem: A certificate for the internal message broker expired on a Saturday. No drawing had shown certificates. All services lost the broker in the same second.
Fix: Add a section "things with a date" to each design: certificates, tokens, licences, quotas, disk growth. Each gets an owner and an alert weeks before.
Story: On 8 June 2021, a valid change by one Fastly customer triggered a bug that had been deployed on 12 May. 85% of the network returned errors. The fault was noticed within one minute, and after 49 minutes 95% of the network worked again. One setting of one customer had a blast radius of nearly everybody. | https://www.fastly.com/blog/summary-of-june-8-outage
```

@@lesson Observability from the inside: metrics, logs, traces
Earlier lessons say **what** to watch: four signals, an SLO, an error budget. This one shows how the three kinds of data are made and stored, because this decides what they can answer and what they cost. OpenTelemetry itself, with a worked search for a slow request, is in "Finding a slow request with OpenTelemetry" in Microservices.

## One request, three traces of it
One order leaves three kinds of data behind. A **metric** is a number, such as "orders so far: 81,204". A **log line** is a text about one event. A **trace** is the way of one request through all services, and each step on this way is a **span**.

```graph
node Order service 0 1
node Metrics store 1 0 store
node Node agent 1 1
node Collector 1 2
node Log store 2 1 store
node Trace store 2 2 store
Metrics store -> Order service: asks every 15 s
Order service -> Node agent: log lines
Order service -> Collector: spans
Node agent -> Log store: in blocks
Collector -> Trace store: 1% + errors
```

| | Metric | Log | Trace |
|---|---|---|---|
| What is kept | A number per time and label set | One text or JSON record per event | A tree of timed steps per request |
| Grows with | The number of **label combinations** | The **traffic** | The traffic × steps |
| Answers | Is something wrong? Since when? | What exactly happened to order 881? | Where did the time go? |
| Cannot answer | Which user? | How is the trend over 90 days (too slow, too large) | Anything about requests that were not sampled |

## What they cost, with numbers
A metric is stored once for each combination of its **labels**, for example `route="/orders", status="2xx"`. Each combination is one **series**, a row of numbers over time. Now take a service with 50 copies and 3,000 requests per second:

```
Metrics:  50 copies x 20 routes x 5 status classes x 12 numbers  = 60,000 series
          60,000 / 15 s x 1.5 bytes                              = 6 KB per second, 0.5 GB per day
Logs:     3,000 x 6 lines x 400 bytes                            = 7.2 MB per second, 620 GB per day
Traces:   3,000 x 25 steps x 500 bytes                           = 37.5 MB per second, 3,240 GB per day
          1% of them                                             = 32 GB per day
```

```bars
log
Metrics: 0.5 GB per day
Traces, 1%: 32 GB per day
Logs: 620 GB per day
Traces, all: 3240 GB per day
```

Prometheus needs 1 to 2 bytes per stored value, because neighbours in time are nearly equal and only the difference is saved. That is why you can keep metrics for everything, and traces only for a part.

At twice the traffic, logs and traces double. **The metrics stay the same size**, as long as the number of copies of the service stays the same. So alerts and long trends belong in metrics.

## Inside a metric: counters and buckets
A **counter** only goes up: "requests so far: 81,204". The store reads it every 15 seconds and calculates the speed: (81,204 − 80,604) / 15 = 40 per second. If the process restarts, the counter starts at 0. The store sees that the value fell, and counts from 0 again, so a restart does not look like a negative speed.

For response times, a **histogram** has one counter for each range. This makes something possible that ready-made percentiles do not allow: adding.

```python
BOUNDS = [0.05, 0.1, 0.25, 0.5, 1.0, float("inf")]       # seconds, upper edge of each bucket

def add(*servers):                                       # buckets of all servers are simply added
    return [sum(b) for b in zip(*servers)]

def quantile(q, buckets):
    rank, seen = q * sum(buckets), 0
    for i, n in enumerate(buckets):
        if seen + n >= rank:
            low, high = (BOUNDS[i - 1] if i else 0.0), BOUNDS[i]
            if high == float("inf"): return low          # we only know "more than the last edge"
            return low + (high - low) * (rank - seen) / n   # assume an even spread inside the bucket
        seen += n

a = [9000, 900, 90, 10, 0, 0]                            # fast server, 10,000 requests
b = [100, 300, 400, 150, 50, 0]                          # slow server, 1,000 requests
pa, pb = quantile(0.99, a), quantile(0.99, b)
print(f"p99 of A {pa*1000:.0f} ms, of B {pb*1000:.0f} ms")
print(f"average of both p99  {(pa + pb) / 2 * 1000:.0f} ms   <- wrong")
print(f"p99 of all requests  {quantile(0.99, add(a, b)) * 1000:.0f} ms")
```

```java
import java.util.concurrent.atomic.LongAdder;

public class Histogram {
    static final double[] BOUNDS = {0.05, 0.1, 0.25, 0.5, 1.0, Double.POSITIVE_INFINITY};
    private final LongAdder[] buckets = new LongAdder[BOUNDS.length];

    Histogram() { for (int i = 0; i < buckets.length; i++) buckets[i] = new LongAdder(); }

    void record(double seconds) {                         // called by every request thread
        int i = 0;
        while (seconds > BOUNDS[i]) i++;
        buckets[i].increment();                           // no lock, no list of values
    }

    double quantile(double q) {
        long total = 0, seen = 0;
        for (LongAdder b : buckets) total += b.sum();
        for (int i = 0; i < buckets.length; i++) {
            long n = buckets[i].sum();
            if (seen + n >= q * total && n > 0) {
                double low = i == 0 ? 0 : BOUNDS[i - 1];
                return BOUNDS[i] == Double.POSITIVE_INFINITY ? low
                        : low + (BOUNDS[i] - low) * (q * total - seen) / n;
            }
            seen += n;
        }
        return Double.NaN;
    }

    public static void main(String[] args) {
        Histogram h = new Histogram();
        for (int i = 0; i < 980; i++) h.record(0.030);
        for (int i = 0; i < 20; i++) h.record(0.800);
        System.out.printf("p50 %.0f ms, p99 %.0f ms%n", h.quantile(0.5) * 1000, h.quantile(0.99) * 1000);
        // p50 26 ms, p99 750 ms: the true values are 30 and 800. The buckets decide how exact it is.
    }
}
```

The Python version prints:

```
p99 of A 100 ms, of B 900 ms
average of both p99  500 ms   <- wrong
p99 of all requests  406 ms
```

**You cannot average percentiles.** You can add buckets and calculate once. The price is exactness: the result lies somewhere inside a bucket. So put a border exactly at your limit. With a border at 300 ms, "share of requests under 300 ms" is an exact division. Prometheus also has **native histograms**, which choose fine buckets by themselves, and its documentation prefers them where available.

In C++ the idea is the same: an array of `std::atomic<uint64_t>`, one per bucket, with `fetch_add(1, std::memory_order_relaxed)`.

## Labels: the way to break the metrics store
Each different combination of label values is its own series, with its own memory. `status` has 5 values, `user_id` has 5 million. The Prometheus documentation advises to stay below 10 values per metric, and to look for another way above 100. Typical accidents: a full URL with an ID in it (`/orders/881` and not `/orders/{id}`), an error text, a customer name. IDs belong in logs and traces.

## Inside logging: a line from your code to the search page
```flow
Your code > Buffer in the process > stdout or file > Agent on the machine > Broker > Index > Search
```

Every arrow can be full. The most important question is what your **program** does then: wait, or throw away?

| Language | Default | Better for a busy service |
|---|---|---|
| Python | The request thread writes itself and waits | `QueueHandler` with a bounded queue, and `QueueListener` in one thread. A full queue drops the line |
| Java | Logback's `ConsoleAppender` writes in the request thread | `AsyncAppender`: by default it drops `INFO` and below when 80% full, and **waits** when it is completely full, unless `neverBlock` is set |
| C++ | Depends on the library | An asynchronous logger such as spdlog's. Its default is to wait when full. The alternative overwrites the oldest lines |

Three rules that make logs useful:

- **One event, one JSON line**, with fixed names: `trace_id`, `order_id`, `route`, `duration_ms`. Search `order_id = 881`, not a sentence.
- One rich line at the **end** of each request (with user, route, status, times of the parts) is worth more than ten lines on the way.
- Levels cost money. `DEBUG` in production for a day can be more than a month of `INFO`. Make it possible to switch it on for one user or one minute.

## Inside tracing: how the pieces find each other
Each step (a **span**) has the ID of the trace, its own ID, and the ID of its parent. The trace ID and the ID of the calling span travel in the header `traceparent`. The next service uses the second one as the parent of its own span:

```fields
version 00:1, trace ID (32 hex digits):8, parent span ID (16):4, flags:1
```

Every service sends its spans on its own. Only the store puts them together. If one service does not pass on the header, the tree breaks there.

**Which 1%?** Head sampling decides at the start, by the trace ID, so that all services decide the same. It is cheap, and it misses most errors. Tail sampling waits until the trace is complete, and keeps errors and slow ones. The collector must then hold everything for that time: 3,000 traces × 25 spans × 500 bytes × 30 s = 1.1 GB, and all spans of one trace must reach the **same** collector.

## Which signals for which box
Two short lists are enough for any drawing:

- For each **service**, RED: **r**ate, **e**rrors, **d**uration.
- For each **resource** (CPU, disk, pool, queue), USE: **u**tilisation, **s**aturation (how much is waiting), **e**rrors.

| Box | The number that warns first |
|---|---|
| Connection pool | Time spent waiting for a connection |
| Queue | Age of the oldest message, not the length |
| Cache | Queries per second that reach the database |
| Replica | Lag in seconds |
| Container | Throttled periods, memory near the limit |
| Java process | GC pause time, heap after a full collection |
| Python process | Event loop delay, requests per worker process |
| C++ process | Resident memory that only grows, restarts by signal |
| The business | Orders per minute compared with last week |

> Likely next question: "The monitoring says all is fine, but users complain." Then you measure in the wrong place. Requests that never reach the server are in no server graph. Add a check from outside every minute, and measure in the app of the user.

```real
Where: Any service after the first incident in which nobody could say what had happened.
Problem: A team added the label `customer` to its request metric. 40 customers became 9,000 in a year. The metrics store needed 60 GB of memory and restarted every few hours, also in the night of an incident.
Fix: Limit the number of series per service in the collector, and alert on new ones. The question "which customer?" goes to the logs, or to a metric with only the top 20.
Problem: The log bill was larger than the bill for the servers. Half of the lines said "health check ok".
Fix: Look at the ten most frequent lines first. Drop health checks, write one line per request, and keep 7 days searchable and the rest as compressed files.
Story: Uber's Spark jobs wrote up to 200 TB of logs on a busy day. With a compressor that knows how log lines are built (CLP), 5.38 PB of one month became 31.4 TB, a factor of 169. Logs could then be kept for a month and not only three days. | https://www.uber.com/blog/reducing-logging-cost-by-two-orders-of-magnitude-using-clp/
```

@@lesson Changing a live system: migrations without downtime
"Your design works. How do you get there from the system you have today?" At work this is the usual question, because nobody starts with an empty page. The rules for a single column are in "Backups, silent corruption and schema changes on a live table" (Storage Engines), and taking a service out of a monolith is in "Moving a monolith to services, step by step" (Microservices). Here is the general method, for the hardest case: **moving a large, busy table to another database**, for example to shards, while people use it.

## Two rules for every step
1. **At each moment, one place is the truth**, and everybody knows which.
2. **Each step can be undone** in minutes, until the last one.

Everything below follows from these two.

## The six phases
Copying takes hours, and people change rows during this time. So the order matters: first start to save all changes, and only then copy the old rows. In the other order, every change between the copy and the start would be missing.

```graph
node App 0 0
node Old DB 1 0 store
node New DB 1 2 store
node Change stream 2 0 queue
node Copier 2 1
node Checker 2 2
App -> Old DB: reads, writes
Old DB -> Change stream: log
Change stream -> Copier
Copier -> New DB: if newer
Checker -> New DB: compares
```

| Phase | What happens | How long, for example | Way back |
|---|---|---|---|
| 1. Follow | The change stream of the old database is saved from now on | Minutes | Switch off |
| 2. Fill | Old rows are copied in ID order, in small batches | 1 billion rows at 20,000 per s = 14 hours | Stop, empty the new one |
| 3. Catch up | The saved changes are applied, until the delay is under a second | Hours | The same |
| 4. Check | Compare rows, and run real reads on both | Days | The same |
| 5. Switch | New becomes the truth, and its changes flow **back** to the old one | Seconds | Switch again, nothing is lost |
| 6. Clean up | Stop the stream back, delete the old table | After weeks | **None** |

```timeline
unit days
Old is the truth: 0-9 follow, fill, check
New is the truth: 9-30 old one is kept up to date
Way back exists: 0-30 yes
```

## Why not simply write to both from the app?
It is the first idea of most people, and it has three holes:

- The second write fails, or the process dies between the two. Now they differ, and nothing repairs it.
- Two requests change the same row at the same time. The old database sees A then B, the new one B then A. They differ **for ever**.
- One of the 14 places in the code that write to this table was forgotten: a script, an admin page, a trigger.

The change stream (CDC) has none of these, because the log of the old database contains every committed change once, in one order. Writing to both can work, if the second write is allowed to fail, the versions are compared, and a job repairs the rest. Stripe describes this way for its subscriptions: write to both, compare reads of both with a library, then move the reads, then the writes. Notion wrote each change into an audit log and applied it to the new databases from there (see below). Say which one you choose and why.

## The race in the copy
Phases 2 and 3 run at the same time as normal traffic. This is where data gets lost silently:

```seq
Copier -> Old DB: read row 7: asha@old, version 1
User -> Old DB: change to asha@new, version 2
Old DB -> New DB: change stream: version 2
Copier -> New DB: write version 1, much too late
note: Without a check, the old value wins
```

The cure is one condition: **write only if the version is newer**. A small program shows both cases:

```python
import sqlite3

def run(safe):
    db = sqlite3.connect(":memory:")
    db.execute("CREATE TABLE old(id INTEGER PRIMARY KEY, email TEXT, version INT)")
    db.execute("CREATE TABLE new(id INTEGER PRIMARY KEY, email TEXT, version INT)")
    db.execute("INSERT INTO old VALUES (7, 'asha@old', 1)")

    # 1. the copy job reads a batch, then is slow for a moment
    batch = db.execute("SELECT id, email, version FROM old").fetchall()

    # 2. meanwhile the user changes the email: the app writes to both tables
    db.execute("UPDATE old SET email = 'asha@new', version = 2 WHERE id = 7")
    db.execute("INSERT OR REPLACE INTO new VALUES (7, 'asha@new', 2)")

    # 3. the copy job writes its batch
    if safe:
        db.executemany("""INSERT INTO new VALUES (?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET email = excluded.email, version = excluded.version
            WHERE excluded.version > new.version""", batch)
    else:
        db.executemany("INSERT OR REPLACE INTO new VALUES (?, ?, ?)", batch)
    return db.execute("SELECT email FROM new WHERE id = 7").fetchone()[0]

print("overwrite:      ", run(False))      # asha@old   the change is lost, silently
print("only if newer:  ", run(True))       # asha@new
```

It prints `asha@old` for the first and `asha@new` for the second. The version can be a counter in the row, or the position in the log of the old database. A time of the application server is a poor choice, because clocks differ.

**Deletes need the same care.** If the user deletes row 7 between the read and the write, the copier brings it back to life. So a delete in the stream does not remove the row in the new database at once. It leaves a mark, "deleted at version 3" (a tombstone), and the late copy with version 1 loses against it. Remove the marks after the check.

## Copy at a speed that nobody feels
- Batches of 1,000 to 5,000 rows by primary key: `WHERE id > :last ORDER BY id LIMIT 1000`. Never `OFFSET`, which reads everything before it again.
- Save `last` after each batch, so a restart goes on where it stopped.
- Read from a replica if possible. Let the copier **slow itself down**: if replica lag is over 2 s or the p99 of the app rises, wait.
- Calculate the time first: 1 billion rows / 20,000 per second = 50,000 s = 14 hours. At 2,000 per second it is 6 days, and then you also need room for 6 days of saved changes.

## Check before you believe
1. **Count** per day or per ID range. Finds missing batches.
2. **Checksum** per range of 10,000 rows on both sides. If one differs, compare its rows. Finds wrong values, cut texts, moved time zones.
3. **Shadow reads**: real reads go to both, the user gets the old answer, and differences are logged. Finds wrong **queries** and shows if the new one is fast enough under real load.

Differences that vanish when you look again a second later are only the delay. The others need a cause, each one.

## The switch, second by second
```timeline
unit s
Old DB: 0-10 normal; 10-13! refuses writes; 13-30 follows the new one
Delay of the stream: 0-10 0.5 s; 10-12 falls to 0
New DB: 12-13 takes over; 13-30 is the truth
Users: 0-10 normal; 10-13! writes wait or repeat; 13-30 normal
step 5 Normal work. The old database is the truth, and the new one follows half a second behind.
step 10 The old database refuses writes from now on. So no new change can appear and be forgotten.
step 12 The last changes have arrived. The delay is 0, and both databases are equal.
step 12.5 First the stream is turned round. Then the route changes, and the new database takes the writes.
step 20 The new database is the truth. The old one follows it, so the way back stays open.
```

1. Raise a number, the **epoch**, in the shared configuration: 41 becomes 42. The old database refuses writes from now on.
2. Wait until transactions that are still open have ended (or cancel them), and then until the stream has delivered the last change. Compare the position. Set the ID sequences of the new database above the last used ID, because the stream may not carry them.
3. Start the stream in the other direction, and only then set the route to the new database. In the other order, the first new writes would never reach the old one.
4. Writes that failed in these 3 seconds are repeated by the callers. They are idempotent, or this is the moment when you wish they were.

Why does the **database** have to refuse, and not only the app? Because one of 60 app servers may not have read the new configuration yet. For some seconds, two servers would write to two truths. Take the right to write away from the old user (`REVOKE`, or read-only mode).

With many shards or customers, switch **one small part first**: one shard, one friendly customer. Then the risk of the first switch is 1 of 256 and not everything.

## The same pattern for other changes
| Change | Follow and fill | Check | Switch and back |
|---|---|---|---|
| New format of cache values | New key prefix `v4:`, both versions live side by side | Hit rate, errors | Flag. The old keys expire |
| New event format | Producer sends old and new, or only adds fields | Consumers report the version they read | Stop the old one when nobody reads it |
| Other message broker | Consumers read **both**, producers move one by one | Compare counts per hour | Producer flag. Duplicates are normal, so consumers must be idempotent |
| Rewrite in another language | Copy real requests to the new service, throw its answer away | Compare the answers | 1%, 10%, 100% by user |
| New region or cloud | Replica in the new place | Lag, read tests | Failover, as practised |

For a rewrite, for example from Python to Java or C++, compare more than the obvious fields. Typical differences: `round(2.5)` is 2 in Python and `Math.round(2.5)` is 3 in Java. `-7 // 2` is -4 in Python and `-7 / 2` is -3 in Java and C++. The order of keys in JSON may change. Integers in Python never overflow, while an `int` in Java wraps around at 2,147,483,647, and in C++ an overflow of a signed integer is undefined.

## What to say in the interview
"I follow the log, fill in the background, compare, switch in seconds, and keep the old one up to date until I am sure. The dangerous moment is not the switch. It is the copy that overwrites a newer value, so each write compares the version."

> Likely next question: "Why not one night of maintenance?" Ask for the size. 20 GB can be copied in ten minutes at night, and that is simpler and safer than all of the above. 5 TB at 200 MB per second needs 7 hours, without any check. The method without downtime is for that case.

```real
Where: A booking platform moves 900 million bookings from one PostgreSQL to 16 shards.
Problem: After the switch, everything looked fine for a day. Then support found 1,300 customers with an old phone number. The copier had overwritten changes made while it ran, and the check had only counted rows.
Fix: Compare the version on each write, and compare checksums and not only counts. The rows were repaired from the old database, which was still there.
Problem: On day three, a report on the new shards was wrong, and the team wanted to go back. But the old database had received nothing since the switch. Going back would have lost three days of bookings.
Fix: Start the stream back in the same minute as the switch, and keep it for weeks. "Can we go back now?" must have the answer yes on every day until the clean-up.
Story: Notion split its PostgreSQL into 480 logical shards on 32 databases. It recorded each write in an audit log and applied it to the shards, filled in the old rows in about three days on a machine with 96 CPUs, compared random samples and did reads on both. The switch took five minutes of planned maintenance. | https://www.notion.com/blog/sharding-postgres-at-notion
```

@@quiz
? What should you do first in a system design interview?
- Draw the database
- Choose Kafka or RabbitMQ
+ Clarify requirements and scale
- Estimate the cost
! Everything else depends on the features, scale and constraints.
? 5 million requests per day is about how many per second on average?
- 5
+ 60
- 600
- 5,000
! 5,000,000 / 86,400 is about 58.
? In cache-aside, what should you do to the cache after updating the database?
- Nothing at all
+ Delete the key
- Flush the entire cache
- Double the TTL
! The next read reloads it. Deleting avoids concurrent writers leaving an older value.
? A hot key expires and thousands of requests hit the database. What is this called?
- Cache penetration
+ Cache stampede
- Split brain
- Write amplification
! Let one request rebuild it, refresh early, or serve stale data meanwhile.
? With N=3 replicas, which setting guarantees read and write sets overlap?
- W=1, R=1
- W=2, R=1
+ W=2, R=2
- W=1, R=2
! The rule is W + R > N, and 2 + 2 > 3.
? Why prefer consistent hashing over hash % N?
- It sorts the keys
- It encrypts keys
+ Changing the number of nodes moves far fewer keys
- It needs only one node
! With modulo, changing N remaps nearly every key.
? During a network partition, what should a bank ledger prefer?
- Availability with stale balances
+ Consistency, refusing some requests
- Dropping old transactions
- Eventual consistency with last write wins
! Wrong balances are worse than a temporary error.
? How should a mobile app upload large videos?
- Through the API server as JSON
- Into a database column
+ Directly to object storage with a pre-signed URL
- Through Redis
! It keeps heavy traffic off your servers while you still control permission.
? What can a Bloom filter tell you with certainty?
- The item is present
+ The item is not present
- How many items there are
- When the item was added
! It has false positives but no false negatives.
? 2,000 requests per second take 100 ms each. How many are in progress at once?
- 20
+ 200
- 2,000
- 20,000
! Little's law: 2,000 × 0.1 = 200.
? What does an RPO of 5 minutes mean?
- Recovery must finish in 5 minutes
+ At most 5 minutes of data may be lost
- Backups take 5 minutes
- Alerts fire after 5 minutes
! RPO is about data loss. RTO is about recovery time.
? Which write strategy risks losing data if the cache crashes?
- Cache-aside
- Write-through
+ Write-behind
- Read-through
! Data waits in the cache before it reaches the database.
? Which problem does adding a second app server behind a load balancer solve that a bigger server does not?
- Slow database queries caused by missing indexes
+ One app machine failing no longer stops the service
- High latency for users on another continent
- Duplicate messages arriving from a queue
! Scaling up adds power but leaves a single point of failure. Two instances can cover for each other.
? Requests take anywhere from 10 ms to 30 s. Which load balancing rule usually fits best?
- Round robin
- IP hash
+ Least connections
- Random without weights
! Least connections notices servers that are still busy with slow requests.
? You have 20 app servers, each with a database pool of 50. How many connections can they open in total?
- 70
- 250
- 500
+ 1,000
! 20 × 50 = 1,000. This can exceed the database limit even when traffic is low.
? Which index best serves "the last 20 orders of one customer"?
+ (customer_id, created_at)
- (created_at)
- (created_at, customer_id)
- (total, customer_id)
! The customer is found first, and that customer's rows are already sorted by date.
? What does partitioning a table inside one database server NOT give you?
- Quick removal of old months
- Skipping partitions with a date filter
- Smaller indexes per partition
+ Write capacity beyond that one server
! All partitions still share the same server. Sharding spreads writes over several servers.
? Why do read replicas not fix a write overload?
- Replicas accept writes only at night
+ Every replica must also apply every write
- Replicas cannot use indexes
- Writes are always sent to the cache first
! Replication copies the write work. It only spreads the reads.
? 500 messages/s arrive and workers handle 400/s for 10 minutes. How large is the backlog?
- 6,000
- 24,000
+ 60,000
- 240,000
! The backlog grows by 100 per second for 600 seconds, which is 60,000.
? A worker finishes a job and crashes before it sends the ack. What usually happens?
+ The message is delivered again
- The message is lost for good
- The broker rolls back the worker's changes
- The producer gets an error
! This is at-least-once delivery, so the consumer must handle duplicates safely.
? A Kafka topic has 6 partitions and one consumer group has 9 consumers. How many read messages?
- 3
+ 6
- 9
- 54
! Within a group, each partition is read by one consumer, so three consumers stay idle.
? On a hash ring, a fifth server joins four others with many virtual nodes. About how many keys move?
- Almost none
+ About 20%
- About 50%
- About 80%
! The new server takes about 1/5 of the keys. With hash % N, about 80% would move.
? How many failed nodes can a 5-node Raft cluster survive and still commit writes?
- 1
+ 2
- 3
- 4
! A majority of 5 is 3, so 2 nodes may fail.
? A class has a long if/else chain that grows with every new payment type. Which principle is under most pressure?
- Liskov substitution
- Interface segregation
+ Open/closed
- Least privilege
! New behaviour should be added as a new class, for example with the Strategy pattern.
? Two servers must not oversell the last item. Which protection is enough on its own?
- A mutex inside each server process
- Reading the stock twice before writing
+ An UPDATE that also checks stock > 0
- Asking the browser to disable the button
! The database does the check and the change as one step. A mutex covers only its own process.
? 98 requests take 50 ms and 2 take 5 s. Which number shows the slow ones?
- Median
+ p99
- Average requests per second
- p50
! With 2 slow requests in 100, the 99th percentile is 5 s, while the median stays at 50 ms.
? An SLO is 99.9% over 30 days. How long may the service be fully down in that time?
- About 4 minutes
+ About 43 minutes
- About 7 hours
- About 9 hours
! 30 × 24 × 60 × 0.001 = 43.2 minutes.
? The error rate is 1% and the SLO is 99.9%. What is the burn rate?
- 0.1
- 1
+ 10
- 100
! 0.01 / 0.001 = 10. A 30 day budget would be gone in 3 days.
? What is the difference between an SLO and an SLA?
+ An SLO is an internal target, an SLA is a contract with consequences
- An SLO measures latency, an SLA measures errors
- An SLO is set by the customer, an SLA by the engineers
- They are two names for the same number
! The SLA is usually weaker than the SLO, so you notice trouble first.
? In the logger design, why does the buffer have a maximum size?
- To keep the lines in the right order
- To make the remote service answer faster
+ So a slow log service cannot fill the memory of the app
- Because the Observer pattern requires it
! When it is full, lines are dropped and counted. The business request matters more.
? Which class in the logger is a decorator?
- `Logger`, because it creates the entries
- `ConsoleSink`, because it prints text
- `text`, because it is a function
+ `LevelFilter`, because it is a sink that wraps another sink
! It has the same `write()` method as the sink inside it and adds one behaviour.
? The disk of the database is encrypted. Which attack does this NOT stop?
- A stolen disk
+ An attacker who can run SQL through the app
- A thrown-away server that is sold again
- A copy of the raw disk without the key
! The database decrypts for every valid connection. Field encryption and access rules address other risks.
? What is the main benefit of envelope encryption?
- The data needs no key any more
- Encrypted fields can be sorted and searched
+ The main key stays in the key service, and changing it does not rewrite all data
- It replaces TLS between services
! Data keys encrypt the data, and the main key only locks the data keys.
? A dashboard has unique users per minute. How do you get unique users per hour?
- Add the 60 values
- Take the average of the 60 values
- Take the highest value and multiply it by 60
+ Count again from raw events, or merge sketches such as HyperLogLog
! The same user can appear in many minutes, so the values cannot be added.
? A phone was offline and sends a click two minutes late. To which minute should it be counted?
+ The minute in which the click happened
- The minute in which it arrived
- The minute in which the job runs
- None, late events are always wrong
! Use event time, wait a limited time for late events, and correct the sums.
? It is minute 22 of 45 and your drawing is not complete. What is the best move?
- Go deeper into the part you know best
+ Finish a simple complete path first, then choose one hard part
- Start again with a cleaner drawing
- Ask for more requirements
! A complete simple design with one good detail is worth more than half of a perfect one.
? 40 uploads per second with 5 MB each. How much network traffic is that?
- 0.2 Gbit/s
- 200 Gbit/s
+ 1.6 Gbit/s
- 25 Mbit/s
! 40 × 5 MB = 200 MB per second, and × 8 = 1.6 Gbit/s. Networks are sold in bits.
? 80% of the daily traffic comes within 4 hours. How large is the peak factor?
+ About 4.8
- About 2
- About 10
- About 1.2
! 4 hours are 16.7% of the day, and 80 / 16.7 = 4.8.
? A sale needs 12 servers. You have three zones and one may fail. How many do you run?
- 12
- 15
- 24
+ 18
! Two zones must carry 12, so 6 per zone, and 6 × 3 = 18.
? Traffic grows by 8% per month. After about how long has it doubled?
- 4 months
+ 9 months
- 12 months
- 25 months
! 72 / 8 = 9. Exactly: log 2 / log 1.08 = 9.0.
? A load test tool waits for each answer before it sends the next request. What goes wrong?
- The test uses too much memory
- The server caches all answers
+ The tool slows down with the server and hides the bad latencies
- The p50 becomes higher than the p99
! This is coordinated omission. Send at a fixed rate instead.
? In the order transaction, which step makes the order survive a power cut?
- Changing the page in the buffer pool
- Deleting the cache key
- Taking the row lock
+ Writing the log record and calling fsync at COMMIT
! The changed data page reaches the disk later, at a checkpoint. The log can repeat the change.
? 10 million reads in an hour ask for 9 million different keys. What helps least?
+ A cache in front of the database
- A better index
- A read replica
- A smaller result per query
! The best possible hit rate is 1 − 9/10 = 10%.
? An optional service is slow, not down. What turns it into a truly optional one?
- A second instance of it
+ A timeout and a fallback answer
- A larger connection pool
- An entry in the diagram that says "optional"
! Without a time limit, the page waits for it, and a slow service takes the page down.
? Server A has p99 = 100 ms, server B has p99 = 900 ms. What is the p99 of both together?
- 500 ms
- 900 ms
+ You cannot tell from these two numbers
- 1,000 ms
! It depends on the traffic and the distribution of each. Add up the histogram buckets, then calculate.
? Which label makes a metric dangerous for the metrics store?
- `status_class`
- `region`
- `http_method`
+ `user_id`
! Each user would become a separate time series. IDs belong in logs and traces.
? During a live migration, the copy job writes a row that a user changed a second ago. What protects the change?
- A faster copy job
+ Writing only if the version is newer
- Comparing the number of rows
- Copying the table twice
! The late copy has the lower version and is refused. Counting rows does not notice an old value.
? Why does the change stream flow back to the old database after the switch?
- To save storage in the new one
- To make reads faster
+ So that you can go back without losing the newest writes
- Because the new database has no log
! Without it, the way back is lost with the first write after the switch.
@@qa
? {1-2} How would you scale an application from 100 to 1 million users?
! Step by step, driven by measurements. Separate app and database. Make the app stateless behind a load balancer. Add indexes, a cache and a CDN. Move slow work to queues. Add read replicas, then partition or shard the busiest data. Split services when teams or load need it. Add monitoring from the start. Name the bottleneck that each step removes.
? {0-1*} Explain CAP with an example.
! Two groups of servers lose the link between them. A CP store lets only the group with a majority accept writes, so some users get errors. An AP store accepts writes on both sides and merges later, so users may see different values. Payments want the first, a like counter the second.
? {1-2} How do you keep a cache and database in sync?
! Perfect sync is not realistic, so agree how stale is acceptable. Use cache-aside: write the DB, delete the key, and set a TTL as a safety net. For stronger needs, invalidate from the database change log. Read critical values from the database.
? {0-1*} SQL or NoSQL for your design?
! Decide from access patterns. Relations, transactions and changing queries suggest SQL. Very high write volume with known key lookups suggests key-value or wide-column. A single well-tuned SQL database goes further than most candidates assume.
? {2-3} How do you handle a hot partition?
! Confirm it with per-shard metrics. For hot reads, cache or replicate the key. For hot writes, add a suffix to spread the key and combine on read. Large customers can get their own shard. Longer term, choose a better shard key.
? {2-3} How do you make sure a scheduled job runs only once?
! Assume it may run twice and make it idempotent. Claim the work atomically: insert a row for (job, scheduled time) with a unique constraint, and only the winner runs. Add a timeout so a crashed run can be picked up, and alert if it did not run.
? {0-1*} What is the difference between vertical and horizontal scaling?
! Vertical scaling means a bigger machine: more CPU, memory or faster disks. It is simple because the code does not change. But there is a hardware limit, an upgrade may need downtime, and it is still one point of failure.

Horizontal scaling means more machines behind a load balancer. It survives the loss of one machine and grows further. The cost is complexity: the app must be stateless, and data must be shared or split.

In practice I use both. App servers scale out easily. For the database I first scale up and tune queries, then add replicas, and shard only when I must.
? {0-1*} What is the difference between latency and throughput?
! Latency is the time for one request, for example 80 ms. Throughput is how many requests finish per second, for example 2,000.

They are linked but not the same. If I send database writes in batches, throughput goes up, but each write waits for its batch, so latency also goes up. When a server gets close to full, requests wait in line and latency rises sharply while throughput stays flat.

I measure latency with percentiles such as p95 and p99, because an average hides the slow users.
? {0-1*} What does a load balancer do, and how does it choose a server?
! It receives client traffic and spreads it over several healthy servers. It also runs health checks, removes failed servers, and often ends the TLS connection.

- **Round robin**: each server in turn. Good when requests are similar.
- **Weighted**: larger servers get more.
- **Least connections**: good when some requests are much slower than others.
- **Hash of IP or key**: the same client goes to the same server.

A layer 4 balancer sees only addresses and ports. A layer 7 balancer reads HTTP, so it can send `/images` and `/api` to different groups. The balancer must also be redundant.
? {0-1*} What is a CDN and when would you not use one?
! A CDN is a group of servers in many locations that keep copies of content near users. The first request in a region goes to my origin server. Later requests are answered nearby, so they are faster and my servers do less work.

It is best for images, scripts, video and public pages. It helps little for personal data that differs per user, for writes, or when all users are close to the origin.

The hard part is updates. I put a version or hash in the file name, such as `app.3f9a.js`, so a new release has a new URL and no purge is needed.
? {0-1*} How is replication different from sharding?
! Replication stores the **same** data on several servers. It helps when a server dies, and it spreads reads. It does not increase write capacity, because every copy applies every write.

Sharding stores **different** data on each server, for example customers split by a hash of their ID. It increases storage and write capacity. The cost is that queries and transactions across shards become hard.

Large systems use both: each shard has its own primary and replicas. I would add replicas first, because sharding is difficult to undo.
? {0-1*} What makes a service stateless, and why do we want it?
! A stateless service keeps nothing between requests that another instance would need. The session is in Redis or in a signed token, files are in object storage, and data is in the database.

Then any instance can answer any request. I can add instances in a peak, replace one during a deployment, and lose one without logging users out.

The state has not gone away. It moved to a system built to hold it. Some services are stateful by nature, such as databases and WebSocket servers, and they need more care when they restart.
? {0-1*} Why would you put a message queue between two services?
! For three reasons. The user does not wait: checkout replies at once and the email goes later. A short failure is hidden: if the email service is down, messages wait. And peaks are smoothed: workers take messages at their own speed.

The costs are real. Work happens later, so the screen must show "processing". Messages can arrive twice or out of order, so consumers must be idempotent. There is one more system to run and watch.

I would not use a queue when the caller needs the answer immediately.
? {0-1*} When do you choose synchronous and when asynchronous communication?
! I ask one question: does the user need the result to continue?

If yes, I use a synchronous call, such as checking a password or reading a price. It is simple, but both services must be up, and waiting times add up along the chain.

If no, I use an asynchronous message, such as sending a receipt or updating analytics. The caller is protected from slow or failed receivers, but the data becomes consistent later and debugging is harder.

One order often uses both: the payment result is needed now, while the invoice email is a message.
? {0-1*} Explain strong and eventual consistency with an example.
! With strong consistency, once a write succeeds, every later read returns it. With eventual consistency, copies may differ for a time and become equal when writes stop.

If I change my profile photo, it is fine that a friend sees the old one for a few seconds. If I withdraw money, the next withdrawal must see the new balance.

Strong consistency costs latency, and during a network split it costs availability. So I choose per feature, not for the whole system. A useful middle level is "read your own writes": I see my change at once, others later.
? {0-1} What is the difference between high-level and low-level design?
! High-level design shows the parts of the system and how they work together: services, databases, caches, queues and the main data flow. It answers questions of scale, failure and cost.

Low-level design goes inside one part: classes, methods, tables, states and error handling. It answers whether the code is clear, correct and easy to change.

For ticket booking, the high-level design says that a booking service uses PostgreSQL and a queue. The low-level design defines `Show`, `Seat` and `Booking`, and how `hold()` stays correct when two users click together. I ask the interviewer which one they want.
? {0-1} What are functional and non-functional requirements?
! Functional requirements say **what** the system does: create a short link, redirect, show click counts.

Non-functional requirements say **how well**: redirect in under 100 ms, 99.9% availability, 4,000 reads per second, no lost links.

The second group decides most of the architecture. A link shortener for one office and one for the whole internet have the same features but very different designs. So I ask for numbers early. If the interviewer has none, I state an assumption and continue.
? {0-1*} What does a database index do, and why not index every column?
! An index is a sorted structure, usually a B-tree, that points to rows. Without it, the database reads the whole table. With it, the database goes down a few levels and finds the rows directly. It also helps with sorting and joins.

But each index must be updated on every insert and on updates of its columns, and it takes disk and memory. An index on a column with few different values, such as gender, rarely helps.

I look at the slow queries, add an index that matches the `WHERE` and `ORDER BY`, and confirm with the query plan.
? {0-1*} Explain SOLID briefly, with one real example.
! - **S**: a class has one reason to change.
- **O**: add behaviour without editing tested code.
- **L**: a subclass can replace its parent safely.
- **I**: several small interfaces instead of one large one.
- **D**: depend on abstractions, not on concrete details.

Example: `OrderService` created an SMTP client itself. We could not test it without sending mail, and SMS needed another `if`. I passed in a `Sender` with one method, `send()`. Now email and SMS are separate classes, and tests use a fake. That covers S, O and D.

They are guides, not laws. For a small script they add more code than value.
? {0-1} When do you use composition and when inheritance?
! Inheritance is for a true "is a" relation where the child can do everything the parent promises. Composition means an object holds another object and uses it: a car has an engine.

I prefer composition by default. Parts can be replaced at run time and tested alone, and a change in one class does not break a whole family. With inheritance, a change in the parent affects every child.

The classic problem is `Bird` with `fly()` and then a penguin. With composition, only some birds receive a flying behaviour.
? {0-1*} Where can you add a cache in a web application?
! From the user inwards: the browser, using `Cache-Control`; the CDN, for public files; the memory of the app server, for small data that rarely changes; Redis, shared by all app servers; and the database's own buffer cache.

The nearer to the user, the faster, but the harder it is to clear. I cannot easily remove something from a user's browser, so I use versioned file names.

Before adding one, I ask how stale the data may be and what happens if the cache is empty. If the database cannot survive an empty cache, that is a risk I must handle.
? {1-2*} What is consistent hashing and which problem does it solve?
! It assigns keys to servers so that adding or removing a server moves few keys. With `hash % N`, going from 4 to 5 servers moves about 80% of the keys, and a cache cluster becomes nearly empty.

With consistent hashing, servers and keys are placed on a ring. A key belongs to the first server clockwise. A new server takes only the keys just before it, about 1/N of the total.

Each server gets many points, called virtual nodes. This evens out the load, and when a server dies its keys spread over all the others instead of one neighbour. It does not fix one very hot key.
? {1-2*} What is the difference between partitioning and sharding?
! Partitioning means splitting a large table into smaller pieces. Sharding is partitioning where the pieces live on **different servers**. People often mix the words, so I define them first.

Partitioning by month inside one PostgreSQL server gives quick removal of old data and faster queries with a date filter. It does not add CPU or write capacity.

Sharding adds capacity, but it brings routing, rebalancing, and hard cross-shard queries. There is also **vertical** partitioning, which moves rarely used or large columns to another table.
? {1-2} Queue, pub/sub or Kafka: how do you decide?
! I ask who needs each message, and whether it must be read again.

- One job, one worker, such as resizing an image: a work queue like SQS or RabbitMQ.
- One event, several independent readers: pub/sub, for example a topic with one queue per subscriber.
- Many events, ordered per key, that new services may want to replay: a log like Kafka.

Kafka keeps messages for a configured time after they are read. It handles high volume well, but it is more work to run. For 50 emails per second, a simple queue is the better choice.
? {1-2} You are hitting the database read limit. Cache, replicas or sharding?
! First I look at the slow query log. One missing index is often the real cause.

Then it depends on the reads. If the same items are read again and again and may be slightly old, a **cache** gives the most for the least work. If the reads are varied, such as reports and searches, a cache will miss often, so **read replicas** fit better. I must then handle replica lag.

**Sharding** is last. It solves data size and write load, and it makes queries and operations harder. If reads are the only problem, sharding is the wrong tool.
? {1-2} A user updates their name and still sees the old one. What is happening?
! Something served old data. I check in this order: browser cache, CDN or Redis, then a read replica that is behind the primary.

If a write goes to the primary and the next page reads from a replica with 2 seconds of lag, the user sees the old name. Fixes:

- Read from the primary for a few seconds after that user's own write.
- Return the new object in the update response and show it directly.
- Delete the cache key after the write is committed.

I would also graph replica lag, because a sudden rise means a bigger problem.
? {1-2} Two servers increase the same counter and some increments are lost. Why?
! Each server reads the value, adds one, and writes it back. If both read 10, both write 11, and one increment is lost. It is a race condition.

The best fix is to let the database do it in one step: `UPDATE pages SET views = views + 1 WHERE id = 5`. In Redis, `INCR` is atomic.

If the logic is too complex for one statement, I use `SELECT ... FOR UPDATE`, or a version column and retry when no row was changed. A lock in the application code does not help, because it works only inside one process.
? {1-2*} What is idempotency and how do you implement it?
! An operation is idempotent if doing it twice has the same effect as doing it once. It matters because networks fail after the work is done but before the reply arrives, and then clients retry.

Reading or setting a value is naturally idempotent. "Charge 500" is not. So the client creates a unique key for the action and sends the same key on each retry. The server stores the key under a unique constraint in the same transaction as the change. If the key exists, it returns the saved result.

I also compare the request body, and reject the same key with different data.
? {1-2*} How do you make a system fault tolerant?
! I assume every part will fail and plan for it.

1. **Redundancy**: at least two instances in different zones, and a database standby.
2. **Detection**: health checks and heartbeats, with automatic failover.
3. **Limits**: a timeout on every call, a few retries with backoff and jitter, and a circuit breaker.
4. **Reduced service**: if recommendations are down, show the page without them.
5. **Recovery**: backups that have been restored in a test.

Then I test it, for example by stopping an instance in staging. Redundancy that was never tested often fails when it is needed.
? {1-2} What happens if the load balancer fails?
! If there is only one, the whole site is down even though every app server is healthy. So I run at least two.

In an active-passive pair, both share a virtual IP. The standby takes the IP when heartbeats stop, usually in seconds, but open connections may break. In an active-active setup, DNS returns several addresses, and clients may need to retry until they use a healthy one.

Managed cloud balancers run over several zones for me. I still need my servers in more than one zone, and I should know the provider's limits.
? {1-2*} How would you design login for a web application?
! At sign-up I store a salted hash made with Argon2id or bcrypt, never the password. At login I compare hashes, give the same error for a wrong email and a wrong password, and limit attempts per account and per IP.

After login there are two common choices. A **server session** keeps the data in Redis and sends a random ID in a cookie marked `HttpOnly`, `Secure` and `SameSite`. It is easy to cancel. A **JWT** needs no lookup but is hard to cancel, so I keep it short, with a refresh token.

For one web app I choose sessions. I add a second factor and short-lived reset links.
? {1-2} Which design patterns have you used, and why?
! I answer with a problem from my own code, not a list. For example: "We had three payment providers with different APIs. I wrote one **Adapter** for each, so the checkout code calls only `charge()` and `refund()`. A small **Factory** picks the adapter from configuration. For discounts I used **Strategy**, so each rule is a class with its own tests."

Then I give the cost: more small files, and a new developer needs a short explanation. I also say where I avoided a pattern because an `if` was enough. Expect the follow-up "how did you test it?"
? {2-3*} What is leader election and when do you need it?
! It is how a group of nodes agrees that one of them is in charge, and picks a new one when it fails. I need it when a job must have one owner: accepting writes in a replicated database, or running a scheduler.

In Raft, followers wait for heartbeats. If they stop, a follower waits a random time, raises the term number and asks for votes. It becomes leader with a majority.

I would not write this myself. I would use a lease in etcd or ZooKeeper, or a database row with an expiry. The work should still be safe if two nodes briefly both think they lead.
? {2-3} After a network problem, two nodes both believe they are the leader. What now?
! This is split brain. The danger is that both accept writes and the data separates into two versions.

Prevention: a leader needs a **majority**. With 5 nodes split 3 and 2, only the side with 3 can commit. The old leader on the small side cannot get enough acknowledgements, so its writes are not confirmed.

But the old leader may still write to another system, such as a file store. So each leadership has a rising number, a **fencing token**, and the storage rejects a lower number than it has already seen. If it already happened, I stop one side, compare the data, and repair it from the logs.
? {2-3} Traffic grows 10 times overnight. What do you do first?
! First I protect the system, then I scale it.

1. Look at the dashboards. Is this real users, a bot, or a client in a retry loop? Which part is full?
2. Reduce load: rate limits, turn off heavy optional features, raise cache times.
3. Add app instances, if they are the limit. If the database is the limit, more app servers make it worse.
4. For the database: fix the top query, cache the hottest reads, add a replica or a bigger machine.
5. Move non-urgent writes to a queue.

After it is calm, I run a load test and set autoscaling. I explain that autoscaling needs minutes to start, so some spare capacity is always needed.
? {2-3} Response time doubled after a release. How do you investigate?
! If users are hurt and the change is recent, I **roll back first** and investigate after. I check that the rollback is safe for any database change.

Then I narrow it down. Is it all endpoints or one? All instances or one? p50 or only p99? I compare a trace from before and after to see which step grew. Common causes are a new query without an index, one query per list item (N+1), a smaller cache hit rate, a new synchronous call, or an exhausted connection pool.

After the fix I add a test or alert that would have caught it, and suggest releasing to a small share of users first.
? {2-3} The queue backlog keeps growing. What do you check?
! I compare the arrival rate with the processing rate. Either more messages come in, or workers became slower.

If workers are slower, I look at what they wait for: a slow database, a provider that times out, or one bad message that is retried again and again. More workers do not help if they all wait for the same slow database. They make it worse.

If the arrival rate grew and the resources behind the workers are fine, I add workers. With Kafka, more consumers than partitions do nothing. Meanwhile I move urgent messages to their own queue and drop expired ones. I tell the team how long the backlog will take to clear.
? {2-3*} How does a distributed lock work, and what can go wrong?
! A shared store decides who holds the lock. In Redis: `SET lock:job1 <random> NX PX 30000`. `NX` means only if it does not exist, and the expiry frees it if the holder dies. To release, I delete it only if the value is still my random value, using a script so it is one step.

The main danger is a pause. The holder stops for 40 seconds, the lock expires, another node takes it, and then both work. A fencing token fixes this if the storage checks it. Also, a Redis failover can lose the lock.

So I use such locks to avoid wasted work. For correctness I rely on a unique constraint or a conditional update.
? {2-3*} How do you change a database schema with no downtime?
! During a rollout, old and new code run together, so each step must work with both. I use **expand and contract**. To rename `name` to `full_name`:

1. Add `full_name`, allowing null.
2. Release code that writes both columns and still reads the old one.
3. When no server runs the old code any more, copy old rows in small batches.
4. Release code that reads the new column.
5. Stop writing the old column, and later drop it.

Each step can be reversed as long as the code still writes both columns. After step 5, going back would lose the newest names, so I wait there until I am sure. I also check locks: some changes lock a large table, depending on the database and version. In PostgreSQL I create indexes with `CONCURRENTLY` and set a lock timeout.
? {2-3*} How would you design monitoring for a group of services?
! Each service sends three kinds of data. **Metrics** such as request rate, error rate and latency go to a time series store such as Prometheus. **Logs** are structured, carry a request ID, and go through an agent to a central search store. **Traces** follow one request through all services, usually sampled to control cost.

Dashboards show the main user journeys first, then each service. Alerts follow user impact: "checkout errors above 2% for 5 minutes" wakes someone, "CPU at 80%" does not.

The monitoring must not share the fate of the system. If the log store is down, services drop or buffer logs and keep working. I also set how long data is kept, because log volume is costly.
? {0-1} What is the difference between a reverse proxy, a load balancer and an API gateway?
! All three stand in front of servers, and one product can play all the roles. The names describe the job.

A **reverse proxy** receives requests for a server behind it. It can end TLS, compress and cache. A **load balancer** is a reverse proxy whose main job is to spread traffic over several healthy servers. An **API gateway** knows about APIs: it checks tokens, limits each client, and sends `/orders` and `/users` to different services.

For one application, a load balancer is enough. I add a gateway when several services would otherwise repeat the same checks.
? {0-1} Why store images in object storage and not in the database?
! A database is good at small, structured rows that change together. Images are large and rarely change. In the database they fill the memory cache, make backups and replication slower, and use expensive disk.

Object storage is cheaper per gigabyte, grows without planning, and works directly with a CDN and pre-signed URLs. The row keeps only the key, size and type.

The cost is that two systems can disagree. I upload first and save the row after that. If the second step fails, there is only an unused file, which a cleanup job removes.
? {0-1} What is the difference between availability, reliability and durability?
! **Availability**: does the system answer now? It is given as a share of time, such as 99.9%. **Reliability**: does it work correctly over time? A service that answers quickly with wrong totals is available but not reliable. **Durability**: is saved data still there later?

They are separate. A storage service can be down for ten minutes and lose nothing: lower availability, full durability. A cache is available but not durable.

So I ask per feature. For a payment record, durability comes first. For a product page, availability does.
? {0-1} Redis or Memcached?
! Both keep data in memory and answer very fast. Memcached is a simple cache for keys and values, uses several threads, and by default keeps nothing on disk.

Redis has more: lists, sets, sorted sets, streams, scripts, replication and optional saving to disk. So it can also hold a leaderboard, a rate limiter or sessions.

I normally choose Redis because one tool covers more needs. If the team already runs Memcached and needs only a plain cache, there is no reason to change. In both cases, I treat the content as something I may lose.
? {1-2} Why not simply make the database connection pool bigger?
! Because the database has a fixed number of CPU cores and disks. If it can work on about 20 queries at once, 200 connections do not make it faster. They compete for the same cores, locks and memory, and every query gets slower.

A full pool is usually a symptom. I look for slow queries, a transaction that stays open during an outside call, or a connection that is never returned.

The right size is found by a load test, and is often smaller than people expect. I also count all instances: 20 servers with 50 each is 1,000 connections. A pooler such as PgBouncer can share fewer real connections between them.
? {1-2} Autoscaling added servers, but the site is still slow. Why?
! The new servers were not the limit. Usually everything waits for one shared part: the database, a lock, or an outside provider. More app servers then send even more work to it.

Other causes: the new instances are not ready yet, they start with an empty local cache, or the scaling metric is wrong. A service that mostly waits has low CPU, so a CPU rule never fires.

I check where time goes in a trace, fix that part, and reduce load in the meantime with limits or cached data. Then I choose a metric that follows the real bottleneck.
? {1-2} How do you keep a search index in step with the database?
! The database is the source of truth. I do not write to both from the application, because the second write can fail and leave them different.

Instead I save an event in an outbox table in the same transaction, or read the database log with change data capture. A worker updates the index from these events. Updates carry a version, so an old event cannot overwrite a newer one.

Search is then a second or so behind. For safety, a nightly job compares counts or timestamps and repairs differences. I also need a way to rebuild the whole index: fill a new one, then switch an alias to it.
? {1-2} Each of three layers tries a failed call 3 times. Why is that dangerous?
! The numbers multiply. The top layer makes 3 calls, each causes 3 in the middle layer, and each of those causes 3 at the bottom. One click becomes 3 × 3 × 3 = 27 calls to a database that is already in trouble. It cannot recover while this continues.

I let only one layer retry, usually the one closest to the failure or the one that knows the call is idempotent. The others pass the error up.

I also add backoff with jitter, a circuit breaker, and a **retry budget**, for example at most 10% extra calls.
? {2-3} How do you move to more shards without downtime?
! I plan for it early: I create many **logical** shards, for example 256, and place them on a few servers. Growing means moving whole logical shards, not splitting every key again.

To move one:

1. Copy its data to the new server while the old one still works.
2. Send ongoing changes there too, from the change log.
3. When the delay is near zero, stop writes to this shard for a moment, let it catch up, and compare.
4. Change the routing table, then allow writes again.
5. Keep the old copy for some days, and send the new changes back to it, so that I can return.

I move one small shard first. The rest of the system does not notice, because only the routing table changed.
? {2-3} Two regions both accept writes, and the same record is changed in both. What now?
! First I try to avoid it, by giving each user or record a home region that takes all its writes.

If both must accept writes, I need a rule:

- **Last write wins** is simple, but it silently drops one change, and clocks are never exactly equal.
- **Merge by meaning**: for a cart, take the items of both. For a counter, add both increases.
- **Keep both versions** and let the user or the application choose.

Some data cannot be merged, such as the last seat or an account balance. For those I accept one write region and the extra delay. So the answer is different per type of data.
? {2-3} The interviewer says: "Your design is too complicated for this traffic." How do you respond?
! I take it as a hint, because it is probably right. I go back to the numbers: "We said 50 requests per second. One application, one PostgreSQL with a standby, and object storage can carry that."

Then I remove parts aloud and say what I lose. "Without the queue, email is sent in a background table job. Without Redis, the database serves reads directly, which is fine at this level."

Finally, I name the signal that would bring each part back, for example "a cache when database CPU stays above 60%". This shows that I choose parts for a reason, not from habit.
? {2-3} How do you release a risky new feature to a system with many users?
! I separate deployment from release. The code goes out switched off behind a **feature flag**, so turning it on or off needs no new deployment.

Then I increase slowly: our own team, 1% of users, 10%, all. The same user always gets the same version, based on a hash of the user ID. At each step I compare error rate, latency and one business number between the two groups, and I decide beforehand which value means "stop".

Data changes need more care, because a flag cannot undo them. The new code must write data that the old code can still read. After the full release, I remove the flag, since old flags make code hard to follow.
? {0-1} What are SLI, SLO and SLA?
! An **SLI** is what I measure, for example the share of successful checkout calls. An **SLO** is the target for it, such as 99.9% over 30 days. An **SLA** is a contract with the customer and says what happens if a promised level is missed, for example a refund.

The SLA is usually weaker than the SLO. If we aim for 99.9% and promise 99.5%, we have time to react before we owe money.

I choose few indicators and measure them near the user, such as at the load balancer. CPU is not a good SLI, because users do not feel CPU. They feel errors and waiting.
? {1-2} What is an error budget, and what do you do when it is used up?
! It is the amount of failure the SLO allows. With 99.9% and 2 million calls a month, 2,000 calls may fail.

It turns an argument into a rule. While budget is left, the team releases normally and takes some risk. When it is gone, the agreed rule applies: only fixes and reliability work until the number recovers.

I also use it for alerts. If errors use the budget many times faster than planned, someone is woken up. If they use it slowly, a ticket is enough. A budget that is never touched is a signal too: perhaps we move too slowly.
? {1-2} You are on call and checkout errors rise to 5%. What do you do?
! I acknowledge the alert and write in the incident channel what users see. Then I check the size: all users or one region, one version, one payment method?

Next I ask what changed. If a release or a setting changed in the last hour, I undo it **before** I understand it. If nothing changed, I look at the dependencies, starting with the payment provider and the database.

My first goal is to reduce harm, not to find the cause. That can mean switching off one payment method. I post an update at fixed times and ask for help early. When it is over, I check the number again, and we write a blameless postmortem with a few clear actions.
? {1-2} Design a logging library. Which classes do you need?
! I ask first what matters: levels, several targets, and that logging never blocks or breaks the app.

`Logger` checks the level, adds the time and a context such as the request ID, and passes the entry to its sinks. A `Sink` has one method, `write(entry)`. There is one for the console, one for a file and one for a remote service. A formatter is passed to the sink, so text and JSON are easy to change.

The remote sink has a bounded buffer and a background sender. When it is full, it drops entries and counts them. I pass the clock in for tests, and flush at shutdown. One step before all sinks hides fields such as passwords.
? {2-3} How do you protect sensitive personal data in your design?
! I start by collecting less, and by listing where each field goes. Then I work through the layers.

TLS protects data on the way. Disk encryption protects a stolen disk, and backups need their own encryption. For the most sensitive fields I also encrypt in the application, with data keys that are locked by a key service. So a leaked database alone is not readable.

Access follows least rights: each service has its own database user, and support staff see masked values. Each read of a sensitive record goes to an audit log.

Finally, the copies. Logs, search, the warehouse and test systems get masked data or none. They need an expiry date and must be included when a user asks for deletion.
? {2-3} A user asks you to delete all their data. How does your design support that?
! I need a list of all places that hold personal data: main tables, replicas, caches, search, the warehouse, files, logs, partners and backups.

A deletion request is a job with a state for each place. The main database publishes "user deleted", each system removes its copy and confirms, and the job stays open until all have answered.

I do not edit backups. They expire after a fixed time, and I keep the IDs of deleted users, so that a restored backup is cleaned again. With one encryption key per user, I can destroy the key instead, if the key is not in the same backups.

Some data must be kept by law, such as invoices. I separate it, limit access, and tell the user. The legal team decides this, not I.
? {1-2} How do you build a dashboard with live numbers without slowing the main database?
! I do not count rows in the main database for each view. The app sends events, or I read the database's change log. A job counts them per minute or hour and saves the sums in a separate store. The dashboard reads only these small tables.

I ask how fresh the numbers must be. Five minutes is a simple timer job. A few seconds needs stream processing.

The details that matter: count by the time the event happened, remove duplicates by event ID, and let the job replace sums instead of adding, so it can run twice. Every night I compare with the main database. And I do not add unique users of several hours, because the same person would be counted again.
? {2-3} Your cloud bill doubled in three months. How do you find out why?
! I split the bill by service and by day, and look for the date when the line bends. Then I compare that date with releases and traffic. If the traffic doubled too, the useful number is the cost **per order** or per user, and that may be fine.

Usual findings are test systems that nobody switched off, logs kept for ever, traffic between zones or out to the internet, large images, and databases sized for a peak that is over.

I fix the largest line first, and choose changes that do not hurt users: expiry rules, compression, smaller idle machines. Then I add labels that name the owning team, a budget alert, and a cost line in design reviews. Halving something that costs 1% is not worth a week.
? {0-1} How do you divide the time in a 45 minute design interview?
! About five minutes for questions and scope, four for a few numbers, four for the API and the data, nine for a small complete design with one request walked through it, fifteen for one or two hard parts, and the rest for failures, measuring and limits.

I look at the clock twice. At minute 13 I want to start drawing, and at minute 22 the drawing must be complete, even if it is simple.

If the interviewer pulls me into a detail earlier, I follow, and then say "I would like to finish the overall path first". The plan is mine, but the interest is theirs.
? {0-1} What is a peak factor and how do you justify yours?
! It is the peak traffic divided by the daily average. I do not only say "times three". I derive it: if 80% of the traffic comes in 4 evening hours, these are 16.7% of the day, so the peak is about 4.8 times the average.

For a worldwide product, the factor is lower, because the evenings do not come together. For events such as a sale or exam results, the daily average says nothing, and I estimate the worst minute: how many people come, and in how many seconds.
? {0-1} What is a single point of failure? Give one that is not a server.
! It is a part whose failure stops the whole service. Most people name the only database or balancer.

Less visible ones are a certificate that is used everywhere, the DNS zone, the configuration service, the login of the staff, or a release that goes to all servers at once. Adding a second server does not help against these. What helps is renewing automatically, keeping the last good configuration, and changing things in small steps.
? {0-1} Which is better for background jobs, a database table or a message broker?
! For a small system, a table. The job is written in the same transaction as the business change, so it cannot be lost or appear for an order that was rolled back. Workers take rows with `FOR UPDATE SKIP LOCKED`. Thousands of jobs per second are possible.

I change to a broker when several teams want the same message, when the volume makes the table hard to clean, or when the workers should not touch my database. Then I need an outbox, because the broker is not part of my transaction.
? {1-2} Walk me through what happens inside when a user places an order, down to the disk.
! The phone sends the order with a key. The balancer ends TLS and picks a server. The kernel puts the bytes in a socket buffer and wakes the process. The app checks token, rate limit and input, and takes a connection from the pool.

In one transaction it inserts the order (the key is unique), lowers the stock with a condition, and inserts an event in the outbox. The database changes pages in memory only. At COMMIT it appends the log record, calls `fsync`, and waits for the standby. Then the user gets the answer.

Everything else is later: a relay publishes the event, workers send the email, delete the cache key and update search. The changed page itself reaches the data file at a checkpoint, minutes later.
? {1-2} How many servers do you need? Show the way to the answer.
! I need three numbers: the peak, what one server does, and what may fail.

Say 2,700 requests per second at a sale. A load test shows that p99 explodes above 400 per second for one server. I plan at 60%, so 240 each, and need 12. They stand in three zones, and one zone may be lost, so two zones must hold the 12. That is 6 per zone and 18 in total.

Then I check what these 18 do to others: with a pool of 10 connections each, that is 180 at the database. In Python with 4 processes per server it would be 720, and I would need a pooler.
? {1-2} How do you find the maximum load of one server?
! I send traffic at a fixed rate and raise it in steps of some minutes, with realistic users and data and after a warm-up. I note throughput, p50, p99, CPU and the waiting time for connections.

The limit is the knee, the last step before p99 rises sharply. Beyond it, the server often answers *less*, because it works for clients that have left.

I watch the parts behind it, since the test may find the limit of the database instead. And I check that the tool does not wait for answers before sending more, because then it hides the slow phase.
? {1-2} Polling, SSE or WebSocket for an order status page?
! I calculate. A status changes about five times in 30 minutes. If 2,000 pages ask every 5 seconds, that is 400 requests per second. Any server does this, and nothing stays open, so I take polling.

With 1 million pages it would be 200,000 per second, and nearly all answers say "nothing new". Then I use SSE: 1 million open connections, some 20 GB of memory over all servers, and about 2,800 messages per second.

WebSocket is for traffic in both directions, such as chat or a shared drawing. Here the client has nothing to send.
? {1-2} What is the difference between a hard and a soft dependency?
! Without a hard one, the request must fail. Without a soft one, I can give a simpler answer. For an order, the database is hard, recommendations are soft.

It matters because hard dependencies multiply. Ten parts with 99.5 to 99.99% can end near 98%. If five of them become soft, the same system is near 99.8%, without a new server.

A dependency is only soft if it has a timeout, a fallback and its own limit of threads. I test it by making the service slow, not only by switching it off.
? {1-2} Why can you not average the p99 of ten servers?
! A percentile is a position in a sorted list, not an amount. A server with 100 requests would count as much as one with 100,000, and the result matches no real request.

The right way is a histogram in each server: one counter per range, such as "50 to 100 ms". The counters of all servers can be added, and the percentile is calculated once from the sum. It is exact to the width of a range, so I put one border exactly at my target, for example 300 ms.
? {1-2} Logs, metrics or traces: which do you use when?
! Metrics tell me *that* something is wrong and since when. Their cost hardly depends on the traffic, so alerts and long trends use them. A trace shows *where* a request lost its time. A log line shows *why*, with the details of one event.

In an incident I go in this order: the alert comes from a metric, I open a slow trace from that minute, and search the logs with its trace ID.

The costs differ a lot. Logs and full traces grow with the traffic, so I sample traces, keep all errors, and write one rich log line per request.
? {2-3} How do you move a table with a billion rows to a new database without downtime?
! I save the change stream of the old database first. Then I copy old rows in small batches by ID, and apply the saved changes until the delay is under a second. Each write has a version and only wins if it is newer, because otherwise the slow copy overwrites fresh changes. Deletes leave a marker for the same reason.

Then I compare checksums per range and run real reads on both. For the switch, the old database refuses writes, the last changes arrive, and the route changes. That takes seconds. From then on the changes flow back to the old one, so I can return at any time. After some weeks I delete it.

If I can choose, I switch one small shard first.
? {2-3} Your system is fine today. How do you find out when it will not be?
! I list the resources with a hard limit: writes on the primary, connections, disk, quotas, partner limits. For each I note today's value at the peak, the planned limit (60% of the measured maximum) and the growth.

With steady growth, the months left are log(limit / now) / log(growth). At 8% per month, traffic doubles in nine months.

Then I subtract the time that the solution takes. If writes reach the limit in 10 months and sharding takes 6, the decision is due in 4. I would also alert on "full in 10 days at the current speed" and not only on 80% full.
? {2-3} You have ten minutes to review a design for failures. What do you do?
! First, I mark each dependency as hard or soft, and ask for each one "what do we show without it?". This usually removes half of the risk.

Second, I look for the largest blast radius. It is often not a machine but a change that reaches everything at once: a release, a setting, a certificate. The answer is small steps with an automatic stop.

Third, I look for quiet failures: a backup that is empty, a relay that stands still, a replica that no longer follows. Each needs an alert on age, because nothing reports an error.

I rank by how often, how bad and how hidden, and the first three get an owner.
? {2-3} What is static stability?
! The system survives a failure with what it already has, without needing a new action at that moment.

Example: three zones with 6 servers each, and 12 are enough. When a zone is lost, nothing must be started. If I had only 4 per zone, I would depend on autoscaling exactly when everybody in the region asks for machines, and when the control system may be affected too.

The same idea holds for configuration and service lists: keep the last good version, and treat an empty list as an error. The price is spare capacity that is idle on normal days.
? {2-3} Your metrics store needs more and more memory. What is the likely cause?
! Almost always a label with too many values. Every combination of label values is a separate series. Somebody added a user ID, a full URL or an error text.

I list the metrics with the most series, find the label, and remove it in the collector first, because that is quicker than a release. Then I fix the code: the route pattern and not the URL, a class of error and not its text.

The question behind the label is often a fair one, such as "which customer causes the errors?". That belongs in logs or traces, or in a metric with only the top 20 customers. A limit of series per service stops the next accident.
? {2-3} How do you compare two designs by cost?
! I calculate the cost per business unit, such as per order, not per month. Then growth does not hide waste.

For each design I list four things: compute hours, stored bytes with all copies, bytes that cross a zone or leave to the internet, and paid requests. The third is often forgotten. An event that is copied to three zones and read by four services crosses a border several times.

Then I add what no price list shows: how many systems the team must run and be on call for. A design that costs 10% more and needs one system fewer is usually the cheaper one. Finally I say which number would change my decision.
? {2-3} Python, Java or C++ for a new service: how do you decide?
! I ask where the time goes. If the service mostly waits for databases, the language hardly matters for speed, and I take what the team knows and can maintain.

If it needs much CPU per request, I count cores. 5,000 requests per second with 5 ms of CPU are 25 cores, with 0.5 ms they are 2.5. Then Java, Go or C++ pay off. For models and data, Python is right, because the heavy part runs in native libraries.

I also count connections: Python normally needs one process per core, each with its own pool. C++ or Rust I would choose for a proxy, a cache or a hard latency limit, where a garbage collector or a large footprint would hurt.
@@sources
- Top system design interview questions and answers, Internshala | https://internshala.com/blog/system-design-interview-questions-and-answers/
- Top 30 system design interview questions, roadmap.sh | https://roadmap.sh/questions/system-design
- System design interview questions, WeCreateProblems | https://wecreateproblems.com/interview-questions/system-design-interview-questions
- System design interview questions, KnowledgeHut | https://knowledgehut.com/interview-questions/system-design-interview-questions
- System design interview questions, DataCamp | https://www.datacamp.com/blog/system-design-interview-questions
- System design interview questions for each level, Adaface | https://www.adaface.com/blog/system-design-interview-questions
- System design interview: junior and senior engineers, DEV Community | https://dev.to/fahimulhaq/guide-to-ace-the-system-design-interview-junior-vs-senior-engineers-1den
- Low-level design interview questions, Intellipaat | https://intellipaat.com/blog/interview-question/low-level-design-pattern-interview-questions
- Object-oriented design interview patterns, techinterview.org | https://techinterview.org/object-oriented-design-interview-patterns/
- The Raft consensus algorithm, project site | https://raft.github.io/
- HTTP load balancing, nginx documentation | https://nginx.org/en/docs/http/load_balancing.html
- Service level objectives, Google SRE book | https://sre.google/sre-book/service-level-objectives/
- Alerting on SLOs, Google SRE workbook | https://sre.google/workbook/alerting-on-slos/
- Bringing Pokémon GO to life on Google Cloud | https://cloud.google.com/blog/products/containers-kubernetes/bringing-pokemon-go-to-life-on-google-cloud
- Summary of the 8 June 2021 outage, Fastly | https://www.fastly.com/blog/summary-of-june-8-outage
- Stack Overflow: the architecture, 2016 edition, Nick Craver | https://nickcraver.com/blog/2016/02/17/stack-overflow-the-architecture-2016-edition/
- Online migrations at scale, Stripe | https://stripe.com/blog/online-migrations
- Lessons learned from sharding Postgres at Notion | https://www.notion.com/blog/sharding-postgres-at-notion
- Reducing logging cost by two orders of magnitude using CLP, Uber | https://www.uber.com/blog/reducing-logging-cost-by-two-orders-of-magnitude-using-clp/
- Instrumentation practices, labels, Prometheus | https://prometheus.io/docs/practices/instrumentation/
- Histograms and summaries, Prometheus | https://prometheus.io/docs/practices/histograms/
- Storage, bytes per sample, Prometheus | https://prometheus.io/docs/prometheus/latest/storage/
- Sampling, OpenTelemetry | https://opentelemetry.io/docs/concepts/sampling/
- AsyncAppender, Logback manual | https://logback.qos.ch/manual/appenders-async-sift.html
- Asynchronous logging, spdlog wiki | https://github.com/gabime/spdlog/wiki/Asynchronous-logging
- Trace Context, `traceparent` header, W3C | https://www.w3.org/TR/trace-context/
- Restrictions of logical replication (sequences), PostgreSQL 18 | https://www.postgresql.org/docs/18/logical-replication-restrictions.html
