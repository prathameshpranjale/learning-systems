# Caching in Systems: From App Memory to CDN
> Every cache layer at mechanism level: hits, misses, expiry, eviction, races, stampedes, Redis from the inside, and how to run it all in production.

@@lesson Why caching works, in numbers
A **cache** is a small, fast store that keeps copies of data whose original lives somewhere slower. It solves one problem: the same answer is needed again and again, and fetching or computing it each time is expensive.

The original is called the **source of truth** or **origin**. The copy may be thrown away at any moment. If losing the copy would lose information, it is not a cache but a database, and it needs the care of a database.

If you want the short overview first, read the lesson Caching in depth in System Design. This topic goes through every part of it.

## The four words you need
| Word | Meaning |
|---|---|
| **Hit** | The item is in the cache and may be used |
| **Miss** | It is not there, or it is too old. The origin must be asked |
| **Expiry** | The item reached its time limit, its **TTL** (time to live) |
| **Eviction** | The item was still valid but was removed to make room |

Expiry is about **freshness**. Eviction is about **space**. They are different events with different graphs, and mixing them up leads to the wrong fix.

Here all four happen to a cache that has room for two items:

```graph
node App 0 0 server
node Cache 1 0 layers
node Database 0 1 store
App -> Cache
App -> Database
step The app asks for p1. The cache is empty, so this is a miss. | App -> Cache: p1?
step The app asks the origin, here a database. This is slow. | Database -> App: p1 | App: p1
step It stores a copy in the cache, so that the next request does not need the database. | App -> Cache: copy of p1 | App: - | Cache: *p1
step The next request for p1 is a hit. The database does not notice it. | Cache -> App: p1 | *Cache
step The same happens with p2: a miss, then a copy. Now the cache is full. | App -> Cache: copy of p2 | Cache: p1, *p2
step p3 is needed too. To make room, the cache removes p1, although p1 was still valid. This is eviction. | App -> Cache: copy of p3 | Cache: p2, *p3
step The time limit of p2 ends. This is expiry: the copy is too old, however much room there is. | Cache: !p2 too old, p3
step So the next request for p2 is a miss, and a new copy replaces the old one. | App -> Cache: new copy of p2 | Cache: *p2, p3
```

If many items are evicted, more memory helps. If many items expire, more memory changes nothing, and a longer lifetime may help.

## Why a small cache can catch most requests
Requests are not spread evenly. Two kinds of **locality** make a cache useful:

- **Temporal locality**: an item used now is likely to be used again soon. A news article is read thousands of times in its first hour.
- **Spatial locality**: neighbours of an item are likely to be used soon. After page 1 of a list comes page 2. CPU caches and database pages depend on this. Application caches use it when they load a whole object instead of one field.

On top of that, popularity is very uneven. It often follows a **Zipf distribution**: the item at rank `k` is requested in proportion to `1 / k^a`. With `a = 1`, the second item gets half the requests of the first, and the tenth gets a tenth. The larger `a` is, the more the top items dominate.

How many requests go to the most popular items, for 100,000 items? These values are calculated from the formula:

| Share of items kept | `a = 0.8` | `a = 1.0` | `a = 1.2` |
|---|---|---|---|
| Top 0.1% (100 items) | 17.9% | 42.9% | 70.8% |
| Top 1% (1,000 items) | 34.0% | 61.9% | 85.2% |
| Top 10% (10,000 items) | 59.5% | 81.0% | 94.3% |
| Top 20% (20,000 items) | 69.8% | 86.7% | 96.3% |

```bars
max 100
Keep 0.1% of items: 42.9% of requests
Keep 1% of items: 61.9% of requests
Keep 10% of items: 81.0% of requests
Keep 20% of items: 86.7% of requests
```

The bars show `a = 1.0`. Two lessons follow. A cache of 1% of the data can already serve most requests. And each further step costs much more memory for less gain: going from 10% to 20% doubles the memory for 5.7 more points.

These numbers are an upper limit. They assume that the cache always holds exactly the most popular items and that nothing expires. Real caches do worse, because they must learn what is popular.

A study of 153 cache clusters at Twitter (2020) found most values of `a` between 1 and 2.5, so the traffic there was even more uneven than the table.

## The maths of the hit ratio
The **hit ratio** `h` is hits divided by all lookups. Two formulas are enough for an interview.

**Average latency** when the cache is asked first:

```
average = cache time + (1 - h) x origin time
```

**Load on the origin:**

```
origin requests = all requests x (1 - h)
```

Take a cache lookup of 1 ms, a query of 20 ms, and 10,000 reads per second:

| Hit ratio | Average latency | Database reads per second |
|---|---|---|
| 0% (no cache) | 20 ms | 10,000 |
| 80% | 1 + 0.20 × 20 = 5 ms | 2,000 |
| 90% | 1 + 0.10 × 20 = 3 ms | 1,000 |
| 95% | 1 + 0.05 × 20 = 2 ms | 500 |
| 99% | 1 + 0.01 × 20 = 1.2 ms | 100 |

Look at 95% and 90%. The average moves from 2 ms to 3 ms, which nobody notices. The database load moves from 500 to 1,000, which is **double**. From 99% to 95% it is five times.

```bars
Hit ratio 99%: 100 reads per s
Hit ratio 95%: 500 reads per s
Hit ratio 90%: 1,000 reads per s
Hit ratio 80%: 2,000 reads per s
```

> Always think in **miss ratio**, not hit ratio. "We fell from 99% to 97%" sounds small. "Misses tripled" is the same fact and the one the database feels.

## What a cache does not improve
The slowest requests. If 5% of requests miss, then the slowest 5% are all misses, so the **p99** (the time that 99% of requests stay under) is the time of a miss, not of a hit. In the example the p99 at a 95% hit ratio is about 21 ms, slightly worse than without a cache, because the failed lookup comes first. A cache fixes averages and load. Slow queries still need to be fixed.

A cache can even make things slower. It pays off only when `h` is larger than cache time divided by origin time. With 1 ms and 20 ms that is 5%, which is easy. With a 1 ms cache in front of a 1.5 ms query, you need more than 67% before the average improves at all.

## What to cache, and what not
| Question | Good sign | Bad sign |
|---|---|---|
| How often is it read for each write? | 100 reads per write | Changes as often as it is read |
| How expensive is it to get? | A join, a remote call, a rendered page | A primary key lookup that takes 0.5 ms |
| Who needs it? | Everybody: a product, a config | One user, once |
| How bad is an old value? | A like count that is 1 minute old | A balance at the moment of payment |
| How large is it? | A few KB | 50 MB |

The number that combines the first two is the number of hits one entry gets before it expires or changes. An entry read 0.5 times in its lifetime only costs memory. An entry read 500 times saves 499 queries.

The amount of data that is really used in a period, for example an hour, is the **working set**. A cache that holds the working set has a high and stable hit ratio. A cache that is a little too small can lose much more than you expect, as the lesson on eviction shows.

## What this means for system design
Say the numbers, in this order: reads per second, expected hit ratio and why, load that remains on the database, and whether the database survives with the cache **empty**. The last one is what the interviewer is waiting for. If the answer is no, the cache is no longer an optimisation. It has become a part you cannot run without, and it needs replicas, limits and a restart plan.

```real
Where: The product API of a shop, 10,000 reads per second in the evening. The database can do about 2,000 of these reads per second. The cache normally answers 95%.
Problem: A release added the user's language to the cache key. There are 12 languages, so popular products were now stored up to 12 times, and the hit ratio fell to 85%. The database load tripled from 500 to 1,500 reads per second, close to its limit, although traffic had not changed.
Fix: Put the miss ratio, not only the hit ratio, on the dashboard and alert when it doubles. Before changing a key, count how many variants each item gets. Here only two text fields depended on the language, so they moved into their own small entry.
Problem: The team celebrated an average of 2 ms, while customers complained about slow pages. The average hid that every twentieth request missed and took over 20 ms, and one page makes 30 such calls, so most pages contained at least one miss.
Fix: Measure p95 and p99, separately for hits and misses. Fetch many keys with one call, and make the query behind the miss fast too. With 30 lookups at 95%, only about 21% of the pages have no miss at all.
```

@@lesson One request through every cache layer
Between a finger on a screen and a byte on a disk, a request can meet eight or more caches. Each one exists because it removes a different cost. This lesson follows one request, `GET /products/42`, through all of them.

```layers
Browser memory and disk | saves the whole network trip, for one user
Service worker | code of the site decides, works offline, for one user
CDN edge | saves the trip to your region, for all users near that edge
CDN shield | one more cache, so many edges ask your origin only once
Reverse proxy | Nginx or Varnish, saves running your application
In-process cache | a map in the memory of one app process, saves a network call
Distributed cache | Redis or Memcached, shared by all app servers
Database buffer pool | pages in the memory of the database, saves a disk read
```

## Rough speed and size
Orders of magnitude, for planning. Measure your own system.

| Layer | Time for a hit | Usual size | Shared by |
|---|---|---|---|
| Browser memory | Under 1 ms | Tens of MB | One tab or browser |
| Browser disk | A few ms | Hundreds of MB | One browser |
| CDN edge | 5 to 30 ms (distance to the edge) | Terabytes | Everyone nearby |
| Reverse proxy | Network to your site plus under 1 ms | GB | Everyone |
| In-process | Under 1 microsecond for an object | MB to a few GB | One process |
| Redis, same data centre | 0.2 to 1 ms (mostly network) | GB to TB | All servers |
| Database, page in memory | 0.5 to several ms | GB to hundreds of GB | All servers |
| Database, page on SSD | About 0.1 ms more for each page read | TB | All servers |

The jump from in-process to Redis is about a thousand times. Not because Redis is slow, but because a network round trip is. The jump from your data centre to a user on another continent is a hundred times again, and only the browser and the CDN can remove that one.

## 1. The browser
The browser has several caches, asked in this order:

1. **Memory cache**: resources that this page already loaded, such as one image used twice. It is lost when the tab closes.
2. **Service worker**, if the site installed one. This is a script that sits between the page and the network and can answer from its own `Cache` storage.
3. **HTTP cache** on disk. It follows the `Cache-Control` rules of the next lesson.

- **Hit and fresh**: no network request at all. Your server never learns about it, and you **cannot delete this copy**. The only tools are a short lifetime or a new URL.
- **Stale** (too old): the browser asks the server whether the copy is still good. If it is, the server answers with status 304, "not modified", and does not send the content again.
- **Full**: old entries are removed by the browser. You cannot rely on a copy still being there.

The **back/forward cache** (bfcache) is something else. It keeps a whole page frozen in memory, with its JavaScript state, so the Back button is instant. A page restored from it does not run its start code again and can show old data, such as an old basket. Listen for the `pageshow` event and refresh when `event.persisted` is true.

A service worker is programmable, so it can use any strategy: cache first, network first, or stale while revalidate. It can also be wrong in a programmable way. A worker that serves its own old `index.html` from its cache can keep users on an old release for a long time, even after you purge the CDN.

## 2. The CDN edge and the shield
A **CDN** (content delivery network) is a set of servers in many cities. The user connects to a near one, the **edge**. Each edge location has its own cache, so a **purge** must reach all of them, and a new object misses once **per location**.

With 200 locations and a lifetime of 60 seconds, your origin can get 200 requests per minute for one single file. A **shield** (also called tiered cache) fixes this. All edges ask one chosen location, and only that one asks you.

```graph
node User Oslo 0 0 user
node User Rome 1 0 user
node Edge Oslo 0 1 store
node Edge Rome 1 1 store
node Shield 0.5 2 store
node Your origin 0.5 3 server
User Oslo -> Edge Oslo
User Rome -> Edge Rome
Edge Oslo -> Shield
Edge Rome -> Shield
Shield -> Your origin
step A user in Oslo asks for a file. The edge in Oslo does not have it yet. | User Oslo -> Edge Oslo: GET | *Edge Oslo
step So the edge asks the shield, not your origin. | Edge Oslo -> Shield: miss | *Shield
step The shield does not have the file either. It sends one request to your origin. | Shield -> Your origin: miss | Your origin: *1 request
step The file comes back, and the shield keeps a copy. | Your origin -> Shield: file | Shield: *copy
step The edge keeps a copy too, and the user gets the file. | Shield -> Edge Oslo: file | Edge Oslo: *copy
step Now a user in Rome asks. The edge in Rome has its own cache, so it misses too. | User Rome -> Edge Rome: GET | Edge Rome -> Shield: miss
step But the shield has the file already. Your origin does not notice the request from Rome. | Shield -> Edge Rome: file | Edge Rome: *copy
```

With 200 locations it is the same: up to 200 misses at the edges, and one request at your origin.

## 3. Reverse proxy
Nginx or Varnish in your own data centre can store complete responses. A hit saves the entire run of your application: authentication code, template, queries. It follows the same HTTP rules as a CDN, but you control and can empty it completely. Many teams that have a CDN no longer need this layer.

## 4. In-process cache
A map in the memory of the application, for example Caffeine in Java or `functools.lru_cache` in Python. A hit costs one hash lookup and gives you a ready object, with no network and no parsing.

The price: **each process has its own copy**. Ten servers with four processes each hold 40 copies, make 40 misses, and after a change show up to 40 different ages. A restart empties it. Its memory also counts against the application and, in Java, gives the garbage collector more to do.

## 5. Distributed cache
Redis or Memcached on its own machines. One copy for all servers, so one miss fills it for everybody, and one delete removes it for everybody. It survives a deployment of the application. The price is a network trip, turning objects into bytes and back (**serialisation**), and one more system that can fail.

## 6. The caches of the database
The database keeps recently used pages in its **buffer pool** (shared buffers in PostgreSQL), and the operating system keeps file pages in the page cache. So a "database read" is often a memory read. What you save with Redis is then not the disk but the connection, the parsing, the planning, the joins and the CPU of a machine that is hard to scale. This part is explained in the Storage Engines topic.

## How the layers multiply
Each layer sees only what the layer before missed. Start with 1,000,000 requests:

| Layer | Requests in | Hit ratio here | Passed on |
|---|---|---|---|
| Browser | 1,000,000 | 40% | 600,000 |
| CDN | 600,000 | 80% | 120,000 |
| In-process | 120,000 | 50% | 60,000 |
| Redis | 60,000 | 90% | 6,000 |
| Database, page in memory | 6,000 | 95% | 300 disk reads |

Only 0.6% of the requests become a query. This also explains a common surprise. If you improve the CDN, the hit ratio of Redis goes **down**, because the popular requests no longer reach it. Judge the whole chain by the load on the database, not each layer by its own ratio.

## How old can the answer be?
Ages of application layers add up. Say Redis keeps an item for 300 s, the process for 10 s, and the response has `max-age=60`.

1. Redis stored the value. 299 s later a process copies it. It is already 299 s old, and the process does not know that.
2. Almost 10 s later the process uses it to build a response.
3. The CDN and browser may keep that response for 60 s.

Worst case: about 300 + 10 + 60 = **370 seconds**, not 60.

```timeline
unit s
In Redis: 0-300 copy of the database
In the process: 300-310 +10 s
In CDN or browser: 310-370 response
step 0 A value from the database is stored in Redis. From now on, this copy gets older.
step 299 Shortly before Redis drops the value, the process copies it. The process does not know that it is 299 s old.
step 309 Almost 10 s later, the process builds a response from it. The CDN gives the response 60 new seconds.
step 369 At the end, a user can see a value that is about 370 s old, although each layer kept its own rule.
```

Between HTTP caches the ages do **not** add up, because HTTP sends an `Age` header that says how long a copy has already been waiting. Your own layers have no such header. If you need an exact limit, store the time when the value was read from the database inside the value, and check it at the end.

## What this means for system design
Put a cache as close to the user as the data allows. Public and equal for all: CDN. Shared but needs a permission check: Redis, behind your code. Tiny and read on every request, such as feature flags: in-process with a few seconds of lifetime. Every layer you add is one more place that must be emptied when something is wrong, so add one only when you can say which cost it removes.

```real
Where: A news app with a CDN, Nginx, an in-process cache and Redis. Each layer was added in a different year by a different person.
Problem: An editor fixed a wrong name in an article. The team deleted the Redis key, but readers still saw the mistake for minutes. The process caches and the CDN still held old copies, and some of them were filled again from the process cache after the CDN was purged.
Fix: Write down the list of layers with lifetime and way to empty each. Empty them from the inside to the outside: database first, then Redis, then processes, then the CDN. In the other order, an outer layer refills itself from an inner one that is still old.
Problem: After adding a CDN rule, the Redis hit ratio fell from 92% to 70%, and somebody was called at night because of the alert. Nothing was broken: the easy requests simply ended at the CDN.
Fix: Alert on queries per second at the database and on user latency. Keep hit ratios of single layers as information for finding causes.
```

@@lesson HTTP caching from the inside
The lesson Caching with HTTP headers in HTTP and HTTPS introduced `Cache-Control`, `ETag` and 304. Here you act as the cache and apply the rules of the standard (RFC 9111) one after the other. There are only four decisions: may I **store** it, does it **match**, is it **fresh**, and if not, is it still **valid**?

A cache in a browser is a **private cache**: one user. A CDN or proxy is a **shared cache**: many users. Several rules are different for the two.

## Decision 1: may I store this response?
| The response has | Browser stores? | CDN stores? |
|---|---|---|
| `no-store` | No | No |
| `private` | Yes | No |
| `public, max-age=60` | Yes | Yes |
| `max-age=60`, and the request had an `Authorization` header | Yes | No, unless `public`, `s-maxage` or `must-revalidate` is present |
| `no-cache` | Yes, but must ask before each use | Yes, same rule |
| No caching header at all | Yes, and it may guess a lifetime | Often yes. Depends on the CDN |

The request header `Cookie` has **no** such protection in the standard. A CDN that follows only the standard may store a page that was built from a cookie, if you mark it cacheable. Many CDNs add their own safety rule, for example not storing responses with `Set-Cookie`. Do not rely on it.

## Decision 2: does a stored response match?
The **cache key** is at least the method and the full URL, including the query string. `/p?a=1&b=2` and `/p?b=2&a=1` are two entries, although your code treats them the same.

If the stored response has a `Vary` header, the named request headers must match too. `Vary: Accept-Encoding` keeps the gzip version and the Brotli version apart:

```cells
Key: GET /app.js, GET /app.js
Vary part: *gzip, *br
Stored body: 41 KB, 35 KB
```

`Vary` is dangerous for the hit ratio. `Vary: User-Agent` creates an entry for each of thousands of browser versions. `Vary: Cookie` makes nearly every user unique, so the shared cache is useless. `Vary: *` never matches. Also check your CDN, because they differ. At Cloudflare, for example, a cache rule decides for each header in `Vary` whether its value is normalized first, used as it is, or makes the answer uncacheable (documentation of November 2026).

## Decision 3: is it fresh?
A copy is fresh while its **age** is smaller than its **freshness lifetime**.

**Lifetime**, the first rule that applies wins:

1. `s-maxage`, only for shared caches.
2. `max-age`.
3. `Expires` minus `Date`.
4. Nothing given: the cache may guess. A common guess is 10% of the time since `Last-Modified`. A file last changed 100 days ago may then be used for 10 days without asking you.

**Age** is not simply "time since I got it". The copy may have waited in another cache before, and that cache says so in the `Age` header:

```
age when received = largest of (Age header + time the request took,
                                time received - Date header)
age now           = age when received + time in my own store
```

Example with `max-age=60`. The CDN has held the page for 40 s and sends `Age: 40`. The request took 1 s. The browser starts at 41, so the page is fresh for only 19 more seconds.

```timeline
unit s
Held by the CDN: 0-40 fresh in the CDN
Network: 40-41 x
Held by the browser: 41-60 fresh; 60-80! stale, must ask
```

This is why HTTP layers do not add up their lifetimes. It also explains a strange effect: with `max-age=60`, users who arrive when the CDN copy is 59 s old get almost no browser caching. To give browsers their own time, use different values: `max-age=60, s-maxage=600` gives the CDN ten minutes. But then a copy older than 60 s from the CDN is already stale for the browser. Some CDNs can rewrite the header or reset the age for this reason.

## Decision 4: stale, but is it still valid?
The cache asks the origin with a **conditional request**, and sends back the tag that it stored. The tag (**ETag**) is a short name for one version of the content. If the content changes, the tag changes too, so comparing two tags is enough.

```seq
Browser -> CDN: GET /products/42
note: The CDN copy is stale and has ETag "a7"
CDN -> Origin: GET /products/42, If-None-Match "a7"
Origin --> CDN: 304 Not Modified, max-age=60
note: The CDN keeps the body and starts a new 60 s
CDN --> Browser: 200, body from the CDN store
```

- **304**: the body is unchanged. No body travels, and the headers of the stored copy are updated, so it is fresh again.
- **200**: here is a new body and a new tag. Replace the copy.
- **5xx or no answer**: use the old copy only if the rules allow it.

A 304 saves bandwidth, not work. If your server renders the whole page, calculates a hash and then says 304, you paid for everything except the sending. A cheap ETag comes from data you already have: a version column, or `updated_at` of the row.

A **strong** tag (`"a7"`) promises identical bytes. A **weak** tag (`W/"a7"`) promises the same meaning. Compression can change bytes, so some proxies turn strong tags into weak ones or remove them. Tags built from file details such as the inode number differ between servers, so each server says "changed" about the same file. Build tags from the content or a version.

## The directives that decide about failure
| Directive | Meaning | Use |
|---|---|---|
| `stale-while-revalidate=30` | For 30 s after expiry, answer with the old copy at once and refresh in the background | Pages where speed matters more than seconds |
| `stale-if-error=86400` | If the origin answers 500, 502, 503 or 504, use the old copy for up to a day | A site that stays readable while the origin is down |
| `must-revalidate` | Once stale, never use it without asking. If the origin is unreachable, answer with an error | Data where old is worse than nothing |
| `proxy-revalidate` | The same, only for shared caches | Rare |
| `immutable` | Do not even ask on reload while fresh | Files with a hash in the name |
| `no-transform` | Proxies must not change the body | Images that must stay exact |
| `must-understand` | Store only if you know the rules of this status code | Rare, sent together with `no-store` |

> A trap: by the standard, `s-maxage` also forbids serving a stale copy without asking. So `s-maxage=600, stale-while-revalidate=30` contradicts itself for a strict shared cache. Cloudflare documents that `s-maxage` switches `stale-while-revalidate` off. Other CDNs behave differently, so test yours.

The browser can send directives too. A normal reload sends `Cache-Control: max-age=0` for the page itself, so that copy is checked with the origin. (Browsers differ for images and scripts on the page.) A forced reload sends `no-cache`, so stored copies are skipped. That is why a developer who always forces a reload never sees the bug that users see.

## What a write does
After a successful `PUT`, `POST` or `DELETE` to a URL, a cache on the way must drop its stored copy of **that URL**. It does not know which other URLs show the same data. `DELETE /products/42` removes `/products/42` from this cache, but the list `/products` stays, and so do copies in all other edge locations and browsers. This is why explicit purging exists, the subject of the next lesson.

## A header for each kind of response
| Response | Header | Reason |
|---|---|---|
| `app.3f9c.js` | `public, max-age=31536000, immutable` | A new version gets a new name |
| Public HTML | `public, max-age=0, must-revalidate`, plus a CDN rule or `s-maxage` | The user sees a release at once, the CDN takes the load |
| Public API list | `public, max-age=30, stale-while-revalidate=60, stale-if-error=600` | Fast, and survives short outages |
| API for a logged-in user | `private, no-cache` with an ETag | Checked each time, but cheap |
| Bank statement, token, password page | `no-store` | Must not be left on a shared computer |
| Error 500 | `no-store` | Otherwise an error can outlive its cause |

Check with `curl -sI https://example.com/page`. Look at `cache-control`, `age`, `etag`, `vary`, and the header in which your CDN reports the result (`cf-cache-status` at Cloudflare, `x-cache` at several others). Run it twice: the second answer should be a hit, with a growing `age`.

## What this means for system design
Decide per URL who may store the answer, and for how long. If you say "the CDN caches the API for 30 seconds", also say what is in the key and what happens on an error. Even 1 second of shared caching helps a hot public endpoint: 5,000 requests per second become about one per second from each location, or one in total with a shield.

```real
Where: The public status API of a delivery company, read by a widget on thousands of shop pages. The content changes about every minute.
Problem: The origin had a short failure and answered with status 500 and an error page. The CDN was configured to store everything for ten minutes. The origin was healthy again after 20 seconds, but users saw the error for ten minutes.
Fix: Set lifetimes per status code: 200 for 30 s, 404 for a few seconds, 5xx never. Add `stale-if-error`, so that the last good answer is shown during a failure.
Problem: The API never sent a caching header, so some browsers guessed a lifetime from the old `Last-Modified` date. A few users saw data that was hours old, and nobody could reproduce it.
Fix: Send `Cache-Control` on every response, and let a test fail if an endpoint has none.
```

@@lesson CDN caches: keys, purging and private data
A CDN cache is a hash map spread over many cities. The key decides who shares an entry. If the key contains too much, hardly any two requests share an entry, and the cache is wasted. If the key contains too little, different answers share one entry, and one user can see the data of another. Most CDN incidents are one of these two.

## Designing the key
Default key: method, host, path and the full query string. Now look at one product page as links on the internet really look:

```
/p/42
/p/42?utm_source=mail&utm_id=881
/p/42?utm_id=881&utm_source=mail
/p/42?fbclid=IwAR3kd...        (unique for every click)
```

These four return the same page and make four entries. The last form creates a new entry for **every visitor**, so the hit ratio for a popular advertisement is near zero, exactly when traffic is highest.

Steps to a good key:

1. **List what changes the answer**: path, `page`, `sort`, language, currency, device class if the HTML differs.
2. **Remove everything else** from the key: tracking parameters, unknown parameters. An allowlist is safer than a blocklist.
3. **Normalise**: sort parameters, lower-case the host, map `en-GB,en;q=0.9` to `en` or `de`.
4. **Reduce**: a currency has 3 values, a user agent has thousands. Multiply the numbers: 3 currencies × 4 languages × 2 device classes = 24 variants of each page.

> The rule that prevents disasters: anything that is **not** in the key must **not** influence the response. If your page depends on it, it goes into the key, or the page must not be cached.

## The life of an object at the edge
```seq
User -> Edge: GET /p/42
note: Miss. 300 more requests for /p/42 arrive now
Edge -> Shield: one request, the 300 wait
Shield -> Origin: one request
Origin --> Shield: 200, s-maxage=600
Shield --> Edge: 200, stored
Edge --> User: 200, and the 300 are answered too
```

- **Hit**: answered from the edge. The origin sees nothing, and its logs and counters see nothing either.
- **Miss**: the edge asks the shield or the origin. While it waits, it holds other requests for the same key and answers them together. This is **request collapsing**. If the response then turns out to be private, the waiting requests cannot use it and must each go to the origin, one after another in bad cases. Mark such paths as "never cache", so that they are not collapsed.
- **Expired**: revalidation with the ETag, as in the lesson before.
- **Evicted**: edges are full of other customers' objects. A rarely used file can disappear long before its lifetime ends. `max-age` is a maximum, not a promise.
- **Edge crash**: another server or location takes over with an empty or partly filled cache. A shield absorbs this.

## Removing content early
| Method | What happens | Good for | Watch out |
|---|---|---|---|
| New URL (`app.9be1.js`) | The old copy is never asked for again | All static files | The HTML that names it must be fresh |
| Purge by URL | Each edge deletes one key | One page | You must know every variant and every page |
| Purge by tag (**surrogate key**) | Deletes all objects that carry the tag | "Everything that shows product 42" | Needs tags on every response |
| Purge everything | The whole cache is empty | Emergencies | The origin gets the full load at once |
| Soft purge | Marks as stale, does not delete | Normal updates | Old copy may be served during the refresh |

A surrogate key works like this. The origin sends a header with the names of all things on the page. Fastly calls it `Surrogate-Key`, with names separated by spaces, and removes the header before the response goes to the user. Other CDNs have the same idea under the name `Cache-Tag`.

```
GET /p/42          Surrogate-Key: product-42 brand-7
GET /category/9    Surrogate-Key: category-9 product-42 product-51 product-60
GET /              Surrogate-Key: home product-42
```

```graph
node Price change 0 1 user
node Product service 1 1
node Purge product-42 2 1
node /p/42 3 0 bad
node /category/9 3 1 bad
node / 3 2 bad
Price change -> Product service
Product service -> Purge product-42: after commit
Purge product-42 -> /p/42
Purge product-42 -> /category/9
Purge product-42 -> /
```

The CDN keeps an index from tag to objects, so one call removes pages that the product service has never heard of. Limits exist: at Fastly one key may have up to 1 KB and the whole header up to 16 KB. A list page with 2,000 products needs a coarser tag.

Purging has a race too, if your origin has its own cache, such as Redis. The price changes from 100 to 120, and somebody purges the edge too early:

```graph
node Reader 0 0 user
node Edge 1 0 cloud
node Redis 0 1 store
node Origin 1 1 server
Reader -> Edge
Edge -> Origin
Origin -> Redis
start Edge: page with 100
start Redis: price 100
step The database has the new price 120. The edge is purged first, while Redis still holds 100. | Edge: -
step At this moment a reader asks. The edge is empty. | Reader -> Edge: GET /p/42
step So the edge asks the origin, and the origin builds the page with the old price from Redis. | Edge -> Origin: miss | Redis -> Origin: 100 | Origin: page with 100
step The edge stores the old page again, now with a full new lifetime. | Origin -> Edge: page with 100 | Origin: - | Edge: !page with 100
step Redis is cleared too late. The edge does not notice it. | Redis: -
step Now the edge is purged once more. This is the right order: first Redis, then the edge. | Edge: -
step The next reader misses. The origin reads 120 from the database, and the edge stores the right page. | Origin -> Edge: page with 120 | Edge: *page with 120
```

So purge last. For important pages, purge a second time a few seconds later.

## Two attacks on the key
**Web cache poisoning**: the attacker makes the cache store a harmful answer that others then receive.

1. Find an input that changes the response but is not in the key, an **unkeyed input**. A typical one is the header `X-Forwarded-Host`, which some frameworks use to build links.
2. Send `GET /` with `X-Forwarded-Host: evil.example`. The page now contains `<script src="https://evil.example/app.js">`.
3. The cache stores this page under the normal key `/`.
4. Every visitor gets the attacker's script until the entry expires.

```seq
Attacker -> CDN: GET / with X-Forwarded-Host evil.example
CDN -> Origin: miss, header passed on
Origin --> CDN: page with a script from evil.example
CDN --> Attacker: stored under key /
Visitor -> CDN: GET /
CDN --> Visitor: hit, the poisoned page
```

Defence: build URLs from configuration, not from headers. Drop headers you do not use at the edge. If a header matters, put it in the key.

**Web cache deception**: the attacker makes the cache store **the victim's** private page.

1. The attacker sends the victim a link: `https://bank.example/account/x.css`.
2. The application ignores the extra part and returns the account page of the victim.
3. The CDN sees `.css`, thinks "static file" and stores it.
4. The attacker opens the same URL and reads the victim's page.

Defence: the application answers 404 for paths it does not know, private pages send `private, no-store`, the CDN obeys these headers instead of the file ending, and it compares the content type with the extension.

## Pages that are partly personal
A product page is the same for all users except "Hello Asha" and the basket count. Do not give up on caching the whole page:

- **Split it**: cache the page for all, and load `/me/summary` with a small uncached call from the browser.
- **Assemble at the edge**: Edge Side Includes or an edge function insert the personal part.
- **Cache per group**: if there are 3 customer classes with different prices, put the class in the key. The class must come from a checked token, not from a header that a user can write.

## What this means for system design
In an interview, "we put a CDN in front" is half an answer. Complete it with the key, the lifetime, how you remove a changed object, and the sentence "personal responses are never stored at the edge". Those four points decide if the CDN takes 90% of the traffic or 10%, and whether it is safe.

```real
Where: A ticket shop sends a newsletter to 2 million people. The CDN should carry the traffic, since the event page is the same for everyone.
Problem: Each link in the mail had a personal tracking parameter. Every click was a new cache key, so every click was a miss. The CDN passed the whole wave to the origin, which failed after a minute.
Fix: Remove tracking parameters from the cache key, with an allowlist of the parameters the page really uses. Before each campaign, open two links from different mails and check that the second one is a hit.
Problem: A developer added "Welcome back, name" to the header of the cached event page. For some minutes, thousands of people were greeted with a stranger's name.
Fix: Cookies are removed at the edge for cached paths, so the application cannot build a personal page there. An automatic test loads each cached path as user A, then as user B, and looks for A's name.
```

@@lesson Read and write strategies, step by step
A strategy answers three questions: who loads the cache on a miss, who writes to it, and in which order the cache and the database change. For each strategy this lesson walks the steps and stops at every one to ask: what if the process **crashes here**?

| Strategy | Reads | Writes | Main risk |
|---|---|---|---|
| **Cache-aside** | App asks the cache, then the database, then fills | Database, then delete the key | A short time with old data |
| **Read-through** | App asks only the cache, which loads by itself | Any of the others | The cache must know your database |
| **Write-through** | From the cache | Cache and database in the same operation | Slower writes, two systems can disagree |
| **Write-behind** | From the cache | Cache now, database later | Lost writes |
| **Write-around** | Cache-aside | Database only, the cache is not touched | Old value until the TTL ends |
| **Refresh-ahead** | From the cache | A job renews entries before they expire | Work for items nobody reads |

The first two are about reading, the others about writing. Real systems combine one of each.

## Cache-aside
The cache stands **beside** the database, and the application does all the work.

```python
def get_product(pid):
    key = f"product:v3:{pid}"
    raw = cache.get(key)                       # 1
    if raw is not None:
        return json.loads(raw)                 # hit
    row = db.fetch_product(pid)                # 2  miss
    if row is not None:                        #    "not found": see a later lesson
        cache.set(key, json.dumps(row), ex=300)  # 3  fill
    return row

def change_price(pid, price):
    db.update_price(pid, price)                # A  commit first
    cache.delete(f"product:v3:{pid}")          # B  then delete
```

| What fails | Result | What to do |
|---|---|---|
| Step 1: cache is down or slow | The request would fail or hang | Timeout of a few tens of ms, treat as a miss, limit the load on the database |
| Step 2: database error | Nothing is stored | Return an error, or an old copy if you kept one. **Never** store the error as a value |
| Crash between 2 and 3 | The next reader misses again | Harmless |
| Step 3 fails | The same | Harmless, but count it |
| Crash between A and B | **The cache keeps the old price until the TTL ends** | TTL as a safety net, or delete through a log (next lesson) |
| Step B fails | The same | Retry, then queue the delete |

**Why delete and not set the new value?** Two writers, 120 and then 130, can reach the cache in the other order, and the cache would keep 120. Two deletes have the same result in any order. Also, many written items are never read again, so building their cache value would be wasted work.

**Benefits**: only requested data is stored. The cache may be empty or down and everything is still correct, only slower. This is the default choice.

## Read-through
The application calls one function, and the cache component runs the loader. Caffeine does this inside a process with `LoadingCache`. CDNs are read-through too: the loader is "ask the origin".

The big gain is that the **loader lives in one place**, so it can make sure that only one request per key loads at a time. With cache-aside, each of your fifty call sites must do that correctly. The failure cases are the same as above, plus one: if the cache is a separate system and it is down, the application has no path to the data at all. Keep a fallback.

## Write-through
The write goes to the cache component, which writes the database **in the same request** and answers when both are done.

```seq
App -> Cache: write price 120
Cache -> Database: UPDATE
Database --> Cache: committed
note: Now the cache stores 120
Cache --> App: OK
App -> Cache: read price
Cache --> App: 120, a hit
```

- Reads right after a write are hits, and they are fresh.
- Each write costs both times: with 1 ms and 8 ms, 9 ms.
- Items that nobody reads fill the cache. A TTL removes them.
- **The two writes are not one transaction.** Database done, then a crash: the cache is old. Cache first, then the database fails: the cache shows a value that does not exist. So write the database first and update the cache only after success.

If the application does the two steps itself, two writers can still arrive in different orders. A cache that takes one write per key at a time, or compares versions, does not have this problem.

## Write-behind (write-back)
The write changes the cache and is confirmed at once. A background job writes to the database later, in groups.

```seq
App -> Cache: write views = 501
Cache --> App: OK, in 1 ms
App -> Cache: write views = 502
Cache --> App: OK
note: 5 seconds later
Cache -> Database: UPDATE views = 502, one write for both
```

A video site counts 1,000 views per second on 500 popular videos. Direct writes are 1,000 updates per second, many on the same rows, which must wait for each other's locks. Collected for 5 seconds, they become at most 500 updates every 5 seconds, 100 per second. That is ten times less.

| What fails | Result |
|---|---|
| Cache crashes before the flush | All confirmed writes since the last flush are **gone**. Here up to 5 s, about 5,000 views |
| Database is down at flush time | Changes pile up in memory. If eviction removes a changed (**dirty**) entry, it is lost |
| Flush runs twice | `views = 502` is safe to repeat. `views = views + 2` counts double |
| Someone reads the database directly | Old values. Reports disagree with the screen |

Use it where a small loss is acceptable: views, likes, "last seen". To make it safer, append each change to a durable log (a queue) before confirming. Then you no longer have a cache with luck but a proper asynchronous pipeline. Your disk and database do the same internally: they write a log first, then change memory, and write the data pages later.

## Write-around
Write only to the database, and do nothing in the cache. New rows enter the cache when they are read. This is right for data that is written once and rarely read, such as logs or imports: a nightly import of 5 million products should not push the popular ones out of the cache.

For **changes** to an item that is already cached, plain write-around leaves the old value until the TTL ends. It fits only when that is acceptable, or for data that never changes.

## Refresh-ahead
Renew an entry before it expires, so that no user waits for a miss. Two forms:

- **On access**: if an entry is read during the last 20% of its lifetime, return it and start a refresh in the background. Items that nobody reads simply expire. Caffeine offers this as `refreshAfterWrite`.
- **By a job**: every 30 s, rebuild the 100 items of the home page. It works when you know the list.

If the refresh fails, keep the old value and try again, but have a hard limit after which the entry is no longer used. Otherwise a broken job shows yesterday's prices for ever and no error is seen anywhere.

## Try it
In the interactive below, choose a strategy, press Write and then Next step until the write is complete, and press Read in between. Compare what the reader sees. Then repeat with Write-behind and press Crash the cache before the database has the value. That is the write that no retry can bring back.

```viz cachewrite
```

## Choosing
| Situation | Strategy |
|---|---|
| Normal read-heavy data | Cache-aside, delete on write, TTL |
| Loaded in many places in the code | Read-through |
| Read directly after writing, writes are rare | Write-through |
| Very many small writes, loss of seconds is acceptable | Write-behind |
| Bulk imports, logs | Write-around |
| Few known hot items with an expensive query | Refresh-ahead |

```real
Where: A game with 3 million players. The score and the coins of a player change every few seconds during play. The team chose write-behind with a flush every 30 seconds to protect the database.
Problem: A cache node restarted after a memory error. Players lost up to 30 seconds. For scores nobody complained. But some had bought coins with real money in those seconds, and the purchase was gone.
Fix: Decide per field, not per system. Purchases go to the database in a transaction before the answer. The score stays write-behind. Say clearly in the design which data may be lost and how much.
Problem: The nightly import wrote each product through the cache. In the morning the hit ratio was half as high, because 5 million unread products had pushed out the popular ones.
Fix: Bulk jobs write around the cache and only delete keys that exist. Watch evictions during the job: a sudden rise shows that something floods the cache.
```

@@lesson Races between cache and database
The cache and the database are two systems without a common transaction. Between any two steps of one request, another request can run. This lesson traces the five races that matter, then the fixes, and for each fix the gap that **remains**. No fix here gives perfect consistency. The goal is to make the wrong state rare, short and noticed.

At the start in each trace, the database has price 100, and a writer changes it to 120.

## Race 1: the stale set
The reader misses, reads 100, and is then slow (a garbage collection pause, a busy network). Meanwhile the write happens completely.

```seq
Reader -> Cache: GET p9, a miss
Reader -> Database: SELECT, gets 100
Writer -> Database: UPDATE to 120, commit
Writer -> Cache: DELETE p9, nothing there
Reader -> Cache: SET p9 = 100
note: Cache 100, database 120, until the TTL ends
```

The writer did everything right. The delete came too early, because the old value was not in the cache but **on its way** to it. It needs a miss and a write of the same key within milliseconds, so it is rare for one key. At billions of reads per day it happens all the time.

## Race 2: delete before commit
```seq
Writer -> Database: BEGIN, UPDATE to 120
Writer -> Cache: DELETE p9
Reader -> Cache: GET p9, a miss
Reader -> Database: SELECT, still sees 100
Reader -> Cache: SET p9 = 100
Writer -> Database: COMMIT
note: Cache 100, database 120
```

Until the commit, other transactions still see the old row. This race is much more likely than race 1, because the open time is the whole rest of the transaction, not a rare pause. It is also easy to create by accident: a `@CacheEvict` inside a larger `@Transactional` method, or a delete in an ORM hook that runs before the commit.

**Fix**: delete **after** the commit. Frameworks have a place for this: `transaction.on_commit(...)` in Django, `@TransactionalEventListener` (after commit by default) in Spring.

## Race 3: the replica that is behind
```seq
Writer -> Primary: UPDATE to 120, commit
Writer -> Cache: DELETE p9
Reader -> Cache: GET p9, a miss
Reader -> Replica: SELECT, gets 100
Reader -> Cache: SET p9 = 100
Primary -> Replica: the change to 120 arrives
```

Many systems read from a **replica**, a copy of the database that receives each change a little later than the original, the **primary**. Say that it is 200 ms behind. The delete worked, the reader is fast, and still the old value returns. It becomes likely for hot keys: a key with 500 reads per second will certainly be read within 200 ms. The lag turns a brief delay into minutes of wrong data, because the cache **preserves** the old value for the full TTL.

## Race 4: two writers set values
Writer A sets 120, writer B sets 130. The database sees A, then B. The cache sees B, then A. The cache keeps 120. This is why you delete instead of set.

## Race 5: the delete that never comes
The process crashes after the commit, or the cache does not answer for a second. There is no race of two requests here, just a lost message. In most teams this is the most common cause of old data.

## The fixes and their limits
The table is an overview. The fixes with a new name (delayed double delete, versions, leases, the database log) are explained one by one below it.

| Fix | Solves | What can still go wrong |
|---|---|---|
| **TTL on everything** | Limits every race to a known time | Old until then |
| **Delete after commit** | Race 2 | 1, 3, 5 |
| **Delayed double delete** | Most of 1 and 3 | A pause or lag longer than the delay. The second delete can get lost |
| **Versioned value** | 1, 3 and 4 while the marker lives | The marker expires or is evicted, then an old value fits again |
| **Lease** | 1 | 3: a reader with a new lease can still read an old replica |
| **Invalidation from the database log (CDC)** | 5, and helps with 3 | Delay of the log reader. Race 1 remains |
| **Read the primary after a write** | 3 | More load on the primary |

### Delayed double delete
Delete after the commit, and once more a little later, for example after 1 second through a delayed queue message. The time must be longer than the replica lag plus the time of a slow read. It costs one extra miss. The number is a guess, so it reduces the problem and does not remove it.

### Versions
Store the row version with the value, and let the cache refuse older data. A delete leaves a small marker with the new version for a short time instead of nothing. Here is race 1 once more, now with versions:

```graph
node Reader 0 0 server
node Cache 1 0 layers
node Database 0 1 store
node Writer 1 1 server
Reader -> Cache
Reader -> Database
Writer -> Cache
Writer -> Database
start Database: price 100, version 1
step The reader missed in the cache. It reads price 100 with version 1, and then it is slow. | Database -> Reader: 100, version 1 | Reader: 100, version 1
step The writer changes the price. The same UPDATE raises the version to 2. | Writer -> Database: price 120 | Database: *price 120, *version 2
step The writer deletes the value in the cache, but leaves a marker with the new version. | Writer -> Cache: delete, version 2 | Cache: *marker version 2
step The reader wakes up and sends its old value. Version 1 is lower than 2, so the cache refuses it. | Reader -> Cache: 100, version 1 | Reader: !100 refused
step The next reader misses. It reads price 120 with version 2. | Database -> Reader: 120, version 2 | Reader: 120, version 2
step Version 2 is not lower than the marker, so the cache takes the value. | Reader -> Cache: 120, version 2 | Reader: - | Cache: *price 120, version 2
```

Comparing and storing must be one atomic step in Redis, so it is a small script:

```lua
-- KEYS[1] value key, KEYS[2] version key
-- ARGV: 1 version, 2 value, 3 ttl of value, 4 ttl of version
local current = tonumber(redis.call('GET', KEYS[2]) or '0')
if tonumber(ARGV[1]) < current then
  return 0                       -- somebody already knows something newer
end
redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
redis.call('SET', KEYS[2], ARGV[1], 'EX', ARGV[4])
return 1
```

The writer increases `version` in the same `UPDATE`. After the commit it runs a second small script, which deletes the value and **raises** the version key, never lowers it. This matters when two writers arrive in the wrong order: if version 2 could overwrite version 3, an old fill would be accepted again.

```lua
-- KEYS[1] value key, KEYS[2] version key, ARGV: 1 new version, 2 ttl of version
local current = tonumber(redis.call('GET', KEYS[2]) or '0')
if tonumber(ARGV[1]) > current then
  redis.call('SET', KEYS[2], ARGV[1], 'EX', ARGV[2])
end
return redis.call('DEL', KEYS[1])
```

The version key must live longer than the slowest reader can be delayed. In a cluster both keys need the same hash tag, such as `{p9}:value` and `{p9}:version`.

### Leases
Facebook described this for Memcached in 2013. On a miss, the cache gives the reader a **token** (64 bits) for this key. A fill is accepted only with a valid token. A delete cancels the token.

```seq
Reader -> Cache: GET p9
Cache --> Reader: miss, token 7
Reader -> Database: SELECT, gets 100
Writer -> Database: UPDATE to 120, commit
Writer -> Cache: DELETE p9, cancels token 7
Reader -> Cache: SET p9 = 100, token 7
Cache --> Reader: refused
```

The next reader misses, gets a new token and reads 120. The same tool also stops stampedes: the cache gives out only one token per key in a certain time and tells the others to wait a moment.

### Proof by replay
This program runs race 1 in a fixed order against three caches. It was run with Python 3.14, and the output is below.

```python
class DB:
    def __init__(s): s.value, s.version = 100, 1
    def read(s): return s.value, s.version
    def write(s, v): s.value, s.version = v, s.version + 1

class Plain:
    def __init__(s): s.d = {}
    def get(s, k): return s.d.get(k), None
    def fill(s, k, val, ver, token): s.d[k] = val
    def delete(s, k, ver): s.d.pop(k, None)

class Versioned(Plain):            # a write leaves a small marker with its version
    def __init__(s): s.d, s.v = {}, {}
    def fill(s, k, val, ver, token):
        if ver >= s.v.get(k, 0): s.d[k], s.v[k] = val, ver
    def delete(s, k, ver): s.d.pop(k, None); s.v[k] = max(ver, s.v.get(k, 0))

class Lease(Plain):                # a miss hands out a token, a delete cancels it
    def __init__(s): s.d, s.t, s.n = {}, {}, 0
    def get(s, k):
        if k in s.d: return s.d[k], None
        s.n += 1; s.t[k] = s.n; return None, s.n
    def fill(s, k, val, ver, token):
        if token is not None and s.t.get(k) == token: s.d[k] = val; del s.t[k]
    def delete(s, k, ver): s.d.pop(k, None); s.t.pop(k, None)

for C in (Plain, Versioned, Lease):
    db, c = DB(), C()
    _, token = c.get("p9")         # reader: miss
    val, ver = db.read()           # reader: reads 100, then is slow
    db.write(120)                  # writer: commits
    c.delete("p9", db.version)     # writer: deletes the key
    c.fill("p9", val, ver, token)  # reader wakes up and stores what it read
    print(C.__name__, "database", db.value, "cache", c.get("p9")[0])
```

```
Plain database 120 cache 100
Versioned database 120 cache None
Lease database 120 cache None
```

### Invalidation from the database log
The database already writes every committed change to its log. A reader of that log (**change data capture**, CDC, for example Debezium) sends each change to a consumer that deletes the matching keys.

The next diagram shows race 5: the app crashes at the worst moment.

```graph
node App 0 0 server
node Database 1 0 store
node Cache 0 1 layers
node Log reader 1 1 file-text
node Invalidator 0 2 eraser
node Stream 1 2 queue
App -> Database
App -> Cache
Database -> Log reader
Log reader -> Stream
Stream -> Invalidator
Invalidator -> Cache
start Database: price 100
start Cache: price 100
step The app commits the new price 120. The database writes the change to its log as well. | App -> Database: price 120 | Database: *price 120
step The app crashes before it can delete the key. Now the cache holds an old price. | !App | Cache: !price 100
step The log reader does not need the app. It finds the change in the log of the database. | Database -> Log reader: p9 changed | Log reader: p9 changed
step It puts a message into the stream. The invalidator is restarting, but the stream keeps the message. | Log reader -> Stream: p9 changed | Log reader: - | Stream: *p9 changed | !Invalidator
step The invalidator comes back and continues from its last position. So it finds the message. | +Invalidator | Stream -> Invalidator: p9 changed | Invalidator: p9 changed | Stream: ~p9 changed
step It deletes the key. The next reader misses and loads 120. | Invalidator -> Cache: DELETE p9 | Invalidator: - | Cache: -
```

In normal times the app still deletes the key itself after the commit, because this is faster.

Benefits: a crash of the application cannot lose the delete, and changes made by hand in SQL are included. If the invalidator fails, it continues from its last position. Costs: more parts to run, a delay (often under a second, but minutes when it falls behind), and a mapping from tables to keys. If it reads the log of the **replica** that readers use, then the replica has already applied the change when the delete is sent, which closes most of race 3.

## Keys that make invalidation unnecessary
If the key contains the version, a new version has a new key, and old entries are never wrong, only unused:

```
product:42:v17        value of version 17, never changes
product:42:current    -> 17, very short TTL or read from the database
```

The question "is it fresh?" moves to one tiny value. This is how hashed file names work, and it is also a way to invalidate a **group**: put a generation number into all keys of a shop, `shop:7:g12:list:page3`. Increase the number, and every old list is out of reach at once. The old entries stay in memory until TTL or eviction removes them, so they cost space.

Also put the **format** of the value into the key (`product:v3:42`). During a rollout, old and new code run together. Without it, new code reads values written by old code and fails on a missing field.

## What this means for system design
Say what is needed per use: "The page may be 60 s old. The checkout reads the price from the primary." Then choose the smallest tool. TTL plus delete after commit is enough for most data. Add CDC when a lost delete is not acceptable or many services write to the same table. Versions or leases are for very hot keys. And money never depends on a cache at all.

```real
Where: A travel site shows prices of hotel rooms from Redis. Reads go to two database replicas, writes to the primary. Hotels change prices all day.
Problem: Some hotels saw their old price for a full hour after a change, although the delete had worked. The page was so popular that a reader filled the cache again from a replica 300 ms after the change, while the replica was still behind.
Fix: The code that fills the cache after a delete now reads from the primary for a few seconds: the writer leaves a small marker key `recent:hotel:7` with a TTL of 5 s. A second delete follows after 2 s. The TTL went from one hour to five minutes.
Problem: Nobody knew how often the cache was wrong, because users rarely report it.
Fix: A small job picks random keys, compares cache and database, looks again after a minute, and counts those that are still different. This number belongs on a dashboard.
Story: In 2022 Meta wrote that it raised the consistency of its TAO cache from 99.9999% to 99.99999999% of writes, checked five minutes after the write. The key was measuring: a service called Polaris acts as a client, compares copies and reports the ones that stay different. | https://engineering.fb.com/2022/06/08/core-infra/cache-made-consistent/
```

@@lesson Eviction policies: what to throw away
Memory is full and a new item arrives. Something must go. The **eviction policy** decides what. The perfect choice is the item whose next use is furthest in the future (Belady's rule), but nobody knows the future. Every policy is a guess about the future, made from the past.

A policy costs something too: memory for its notes about each item, and work on every hit. That second cost is why databases and Redis do not use textbook LRU.

## The basic policies
| Policy | Removes | Work on a hit | Weak point |
|---|---|---|---|
| **FIFO** | The oldest inserted | None | Throws out popular old items |
| **LRU** | The least recently used | Move to the front, needs a lock | One big scan empties it |
| **LFU** | The least often used | Increase a counter, reorder | Old fame: yesterday's hit never leaves |
| **CLOCK** | The first one not used since the hand passed | Set one bit | A rough copy of LRU |
| **Random** | Any | None | Sometimes removes the best item |

### LRU: hash map plus doubly linked list
The map finds the entry in O(1). The list holds the order of use. On a hit, unlink the node and put it at the front. On eviction, remove the last node and use the key stored in it to delete the map entry. All steps are O(1). The full code in three languages is in the lesson Local caches in Python, Java and C++.

```graph
node Map 1.5 0 store
node Front 0 1
node D (newest) 1 1
node A 2 1
node C (oldest) 3 1 bad
Map --> D (newest)
Map --> A
Map --> C (oldest)
Front -> D (newest)
D (newest) -> A
A -> C (oldest)
```

The hidden cost: a **read** changes the list, so readers need the lock. With 32 cores all reading popular items, they queue for one lock. This is why fast caches avoid true LRU.

### CLOCK: LRU for the price of one bit
Items sit in a ring, each with a **used** bit. A hit only sets the bit. For an eviction, a hand moves around the ring: if the bit is 1, set it to 0 and move on (a second chance). If it is 0, evict. Operating systems choose memory pages in similar ways, because the CPU can set such a bit by itself.

### LFU: count, but forget
Pure LFU counts for ever. A story with 2 million reads last week beats today's story with 5,000. So real LFU caches use **aging**: counters are halved, or reduced with time. New items are the other problem. They start with a count of 1 and are evicted first, before they can show that they are popular.

## One trace by hand
Requests `A B C A D A E`, room for 3 items. For CLOCK and SIEVE the bit starts at 0.

| Request | FIFO (oldest first) | LRU (oldest first) | CLOCK |
|---|---|---|---|
| A, B, C | A B C, 3 misses | A B C, 3 misses | A0 B0 C0, 3 misses |
| A | **hit**, no change | **hit**, B C A | **hit**, A1 B0 C0 |
| D | evicts A: B C D | evicts B: C A D | A loses its bit, evicts B: A0 D0 C0, hand at C |
| A | **miss**, evicts B: C D A | **hit**, C D A | **hit**, A1 D0 C0 |
| E | evicts C: D A E | evicts C: D A E | evicts C: A1 D0 E0 |
| Hits | 1 | 2 | 2 |

FIFO threw out `A`, the only popular item, because it was the oldest. LRU and CLOCK kept it.

## Scans and loops
**Scan**: a backup job or a crawler reads a million items once. With LRU each of them goes to the front, and every popular item is pushed out. After the scan the cache is full of things nobody will ask for again. A policy that survives this is **scan resistant**.

**Loop**: a job reads items 1 to 5 again and again, and the cache holds 4. LRU always removes exactly the item that is needed next:

```cells
After reading 1 2 3 4: *1, 2, 3, 4
Read 5, evict 1: *2, 3, 4, 5
Read 1, evict 2: *3, 4, 5, 1
Read 2, evict 3: *4, 5, 1, 2
step The cache is full. Item 1 was not used for the longest time, so it will go next.
step Item 5 is a miss. LRU removes item 1 to make room. Now item 2 is the oldest.
step The loop starts again and needs item 1, which was removed a moment ago. A miss, and item 2 must go.
step Now item 2 is needed, and it is gone too. LRU always removes what the loop needs next.
```

The hit ratio is **0%**, although 80% of the data fits. Random eviction reached 60% in the same test. This is the cliff behind "we added 2% more data and the cache stopped working". A little more memory fixes it completely, and a little less has already destroyed it.

Try both in the interactive below. Choose the trace "Loop slightly bigger than the cache", and press Run all. The loop there always has one item more than the cache, so changing the cache size does not help any policy. Then choose "Popular items plus one scan" and compare LRU with LFU at several sizes. (Its CLOCK gives a new item the bit 1, while the trace above starts with 0. Both variants exist.)

```viz eviction
```

## Better policies
### ARC: two lists that learn
ARC (IBM, 2003) keeps one list for items seen **once** recently and one for items seen **at least twice**. It also remembers the keys of items it evicted a short time ago, without values. These are called **ghost** entries. If a request hits a ghost of the first list, that list was too small, so it grows at the cost of the other. A hit on a ghost of the second list does the opposite. Example: `p5` was seen once and evicted. A moment later somebody asks for `p5` again. A larger first list would have kept it, so the first list gets more room. In this way, the balance between "recent" and "frequent" adjusts itself. A scan passes only through the first list.

### W-TinyLFU: an entrance exam
Caffeine, the common Java cache, uses it. A new item first enters a small **window**, 1% of the space at first. When it leaves the window, it must compete with the item that the main part would evict. The one with the higher estimated frequency stays.

```graph
node New item 0 0 user
node Window LRU 1 0
node Compare 2 0
node Main part 3 0 store
node Dropped 2 1 bad
node Frequency sketch 3 1
New item -> Window LRU: 1% of space
Window LRU -> Compare: oldest
Compare -> Main part: more frequent
Compare -> Dropped: less frequent
Frequency sketch --> Compare
```

Example: the candidate was seen 3 times, the victim 5 times. The candidate is dropped and the cache does not change. A scan item was seen once, so it never gets in.

Counting every key ever seen would need too much memory. The **count-min sketch** estimates it: a table of small counters (4 bits in Caffeine). Each key maps to four counters by four hash functions. Seeing a key increases them, and the estimate is the **smallest** of the four. Other keys can make a counter too high, never too low. After a fixed number of requests all counters are halved. That is the aging. The main part is itself split, with about 80% protected for items that were hit again. Caffeine also changes the window size while running, by trying a change and keeping it if the hit ratio rises.

### SIEVE: simpler than LRU
SIEVE (2024) is one queue, one bit per item and one hand. A hit sets the bit. The hand walks from the oldest to the newest item, clears set bits, and evicts the first item without a bit. The difference from CLOCK is small but important: surviving items stay **in place**, and new ones always enter at the front. So new items are checked soon and removed quickly if nobody asks again, while proven ones move out of the way of the hand.

```python
class Node:
    __slots__ = ("key", "value", "visited", "newer", "older")

class Sieve:
    def __init__(self, capacity):
        self.capacity, self.map = capacity, {}
        self.newest = self.oldest = self.hand = None

    def get(self, key):
        node = self.map.get(key)
        if node is None:
            return None
        node.visited = True              # the whole work of a hit
        return node.value

    def put(self, key, value):
        if key in self.map:
            node = self.map[key]
            node.value, node.visited = value, True
            return
        if len(self.map) >= self.capacity:
            self._evict()
        node = Node()
        node.key, node.value, node.visited = key, value, False
        node.newer, node.older = None, self.newest
        if self.newest: self.newest.newer = node
        else: self.oldest = node
        self.newest = self.map[key] = node

    def _evict(self):
        node = self.hand or self.oldest
        while node.visited:              # used since the last visit: spare it
            node.visited = False
            node = node.newer or self.oldest
        self.hand = node.newer           # continue here next time
        if node.newer: node.newer.older = node.older
        else: self.newest = node.older
        if node.older: node.older.newer = node.newer
        else: self.oldest = node.newer
        del self.map[node.key]

cache, hits = Sieve(3), 0
for key in "ABCADAE":
    if cache.get(key): hits += 1
    else: cache.put(key, key.lower())
print(hits, sorted(cache.map))           # 2 ['A', 'D', 'E']
```

The authors tested 1,559 traces, and it beat all compared policies on more than 45% of them. They also say where it is weak: on some disk block workloads with scans it does worse than LRU.

## Measured side by side
A simulation for this lesson: 100,000 items, Zipf with `a = 1.0`, 300,000 requests, room for 1,000 items (1%). The best possible fixed choice would reach 61.9%.

```bars
max 70
FIFO: 46.4 %
LRU: 50.5 %
CLOCK: 51.7 %
LFU: 58.9 %
SIEVE: 58.9 %
```

Popularity never changed in this test, which is ideal for LFU. With news, where today's items replace yesterday's, plain LFU loses this advantage. In the same test with room for 10,000 items and a scan of 20,000 unused items after each 50,000 requests, LRU fell from 72.9% to 68.9%, and SIEVE only from 75.5% to 75.0%.

A policy can only win a few points. In the study of Twitter's clusters, FIFO and LRU were often about equal at sensible sizes. More memory, better keys and longer lifetimes usually bring more than a cleverer policy.

## Size matters too
All these policies count items. If one item has 5 MB and another 500 bytes, evicting the large one makes room for 10,000 small ones. Caches with very different sizes, such as CDNs, weigh the size as well. Caffeine can limit by weight instead of number. Memcached avoids the question by keeping separate lists for each size class.

## What this means for system design
Say "LRU or LFU style eviction, whatever the product offers", then explain what matters for the case: is popularity stable, are there scans, and is the working set larger than the cache? Watch **evictions per second**. Evictions with a good hit ratio are normal. Rising evictions together with a falling hit ratio mean that the working set no longer fits.

```real
Where: A media site keeps 2 million article fragments in an LRU cache. At night a search crawler reads the whole archive.
Problem: Each morning at 6:00 the site was slow for half an hour. The crawler had filled the cache with old articles, and the first readers had to load all popular ones again.
Fix: Requests of the crawler read from the cache but do not fill it. The team also changed Redis from `allkeys-lru` to `allkeys-lfu`, so that one single read does not make an item look important.
Problem: A cache of 64 GB had worked for a year. After a small growth of the catalogue, the hit ratio fell from 93% to 60% in one week. A job that read the catalogue in a loop no longer fitted, and it always evicted what it needed next.
Fix: The job got its own small cache, separate from user traffic. Test how the hit ratio changes with the size before buying memory: replay one day of keys against several sizes in a simulator.
```

@@lesson The stampede, and four ways to stop it
A **stampede** (also called thundering herd or dogpile) happens when a popular entry disappears and many requests miss at the same moment. All of them see "not there", and all start the same expensive work.

## How large is it?
```
extra queries = requests per second for this key x rebuild time
```

A key with 2,000 requests per second and a rebuild time of 300 ms gets 2,000 × 0.3 = **600 identical queries**. The size of the cache and the average hit ratio do not matter. A key with a 60 s TTL has a hit ratio of 99.5% here (600 of 120,000 miss) and still hits the database with 600 queries at once, every minute.

It gets worse by itself. 600 parallel queries make the database slower, the rebuild takes 3 s instead of 0.3 s, and during these 3 s another 5,400 requests miss.

```graph
node Key expires 0 0 bad
node All miss 1 0
node Database slow 2 0 store
node Rebuild is slower 2 1
node More misses 1 1 bad
Key expires -> All miss
All miss -> Database slow
Database slow -> Rebuild is slower
Rebuild is slower -> More misses
More misses -> All miss
```

What causes the disappearance: expiry, a delete after a write, eviction, a restart, or a new key format in a release.

Try it: in the interactive, set a high request rate and a long rebuild time with Defence "None". Then switch through the three defences and watch the peak.

```viz stampede
```

## Defence 1: single flight inside a process
Requests for the same key share one running load. The first is the **leader** and does the work, the others wait for its result. It needs no network. With 40 processes, the database sees at most 40 queries instead of 600, which is often enough.

```python
import threading
from concurrent.futures import Future

class SingleFlight:
    def __init__(self):
        self._lock = threading.Lock()
        self._calls = {}

    def do(self, key, load):
        with self._lock:
            call = self._calls.get(key)
            leader = call is None
            if leader:
                call = self._calls[key] = Future()
        if not leader:
            return call.result(timeout=5)      # wait for the leader
        try:
            call.set_result(load())
        except BaseException as e:
            call.set_exception(e)              # everyone gets the error
        finally:
            with self._lock:
                del self._calls[key]           # next miss starts a new call
        return call.result()
```

```java
static final class SingleFlight<K, V> {
    private final ConcurrentHashMap<K, CompletableFuture<V>> calls = new ConcurrentHashMap<>();

    V run(K key, Supplier<V> load) {
        var mine = new CompletableFuture<V>();
        var running = calls.putIfAbsent(key, mine);
        if (running != null) return running.join();      // wait for the leader
        try {
            V value = load.get();
            mine.complete(value);
            return value;
        } catch (Throwable t) {
            mine.completeExceptionally(t);               // everyone gets the error
            throw t;
        } finally {
            calls.remove(key, mine);                     // next miss starts a new call
        }
    }
}
```

Both were run with 100 threads that asked for the same key and a load of 200 ms: **1 query** each.

Details that matter:

- The load must also **write the cache** before the call is removed, and it should check the cache once more at its start. Otherwise a request that missed a moment earlier starts a second load.
- The waiting requests need a **timeout**. If the leader hangs, all hang.
- An error goes to everyone. That is right for one attempt. Do not remember it for long.
- In Java, `cache.get(key, loader)` of Caffeine runs one load per key while the others wait. A timeout must come from your loader or from an async cache. In Go there is the package `singleflight`.

## Defence 2: a lock for all servers, plus the old value
To allow only one rebuild in the whole fleet, take a short lock in Redis. The others return the **old value**. For this the old value must still exist, so the entry has two times: a **soft** one inside the value ("fresh until") and a **hard** one, the TTL of the key.

```python
import json, random, time, uuid

RELEASE = """
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0"""

def get_guarded(r, key, load, fresh=60, keep=600, lock_ms=5000):
    raw = r.get(key)
    entry = json.loads(raw) if raw else None
    if entry and entry["fresh_until"] > time.time():
        return entry["value"]                          # normal hit
    token = uuid.uuid4().hex
    if r.set(f"lock:{key}", token, nx=True, px=lock_ms):
        try:
            raw = r.get(key)                           # did somebody just finish?
            again = json.loads(raw) if raw else None
            if again and again["fresh_until"] > time.time():
                return again["value"]
            value = load()                             # only the lock owner
            fresh_until = time.time() + fresh * random.uniform(0.9, 1.1)
            r.set(key, json.dumps({"value": value, "fresh_until": fresh_until}), ex=keep)
            return value
        finally:
            r.eval(RELEASE, 1, f"lock:{key}", token)   # only if still ours
    if entry:
        return entry["value"]                          # stale, but immediate
    for _ in range(20):                                # cold: wait for the owner
        time.sleep(0.05)
        raw = r.get(key)
        if raw:
            return json.loads(raw)["value"]
    raise TimeoutError(key)                            # do not run to the database
```

It was tested with 100 threads against a small in-memory stand-in for Redis: one load when cold, and one more load after the soft time, while the other 99 got the old value at once.

Why the **token**? Suppose the owner needs 6 s and the lock lives 5 s. The lock expires, a second process takes it, and then the first one finishes. A plain `DEL` would delete the lock of the second. With the token, each owner can remove only its own lock.

```timeline
unit s
Owner A: 0-6 rebuild takes longer than planned
Lock: 0-5 token A; 5-8 token B
Owner B: 5-8 rebuilds too
step 1 Owner A holds the lock. The value of the lock is the token of A.
step 5 The lock expires, but A is not ready. Owner B gets the lock, and now it holds the token of B.
step 6 A finishes and wants to release the lock. It finds the token of B, so the script deletes nothing.
step 8 B finishes. Its own token is still there, so B releases the lock.
```

Two rebuilds overlapped here. For a cache that is harmless, just wasted work. For money it is not. See the lesson on locks later in this topic.

What if the owner **crashes**? The lock disappears after 5 s and the next request takes over. Until then, users see the old value. Without the `px` time, the key would never be rebuilt again.

## Defence 3: refresh early, by chance
The idea of **XFetch** (2015): each request may decide to refresh a little **before** the expiry, with a probability that rises as the time comes closer. No lock and no coordination.

```python
import math, random

def should_refresh(now, expiry, delta, beta=1.0):
    # delta: how long the last rebuild took, in seconds
    return now - delta * beta * math.log(1 - random.random()) >= expiry
```

The logarithm of a number between 0 and 1 is negative, so the minus sign moves the clock **forward** by a random amount. Say that the last rebuild took 0.3 s. If the random number is 0.5, the request acts as if it were 0.2 s later (0.3 × 0.69). If it is 0.99, the amount is 1.4 s (0.3 × 4.6). A request that sees the expiry as already passed refreshes the value. So usually the amount is small, sometimes several times `delta`. A slow rebuild starts earlier, because `delta` is larger. A key with many requests refreshes earlier too, since more requests throw the dice. A rarely used key usually expires normally, which does no harm.

In a simulation of one hour, with 200 requests per second, a rebuild of 0.3 s and a TTL of 60 s:

| | Queries in one hour | Most at the same time | Requests that found the key expired |
|---|---|---|---|
| No defence | 3,616 | 89 | 3,616 |
| XFetch, `beta = 1` | 158 | 12 | 0 |
| XFetch, `beta = 2` | 117 | 5 | 0 |

The ideal would be about 60 queries. The refresh began on average about 1.2 s before the end with `beta = 1`. It is not exactly one query, but the peak is gone, and there is no lock that can fail.

## Defence 4: nobody waits, a job refreshes
For a known, short list (home page, top 100), a job renews the entries every 30 s, and requests never rebuild. The peak is zero. If the job dies, the entries grow old, so alert on the age of the entries, not on the job.

## Choosing
| Defence | Queries per expiry | Extra latency | Weak point |
|---|---|---|---|
| Single flight per process | One per process | Waiting | Many processes |
| Lock plus old value | One | None if an old value exists | Lock code, cold start |
| Early random refresh | A few | None | Only for busy keys |
| Refresh job | Zero from users | None | Only for known keys |

A good default is single flight in each process plus serving the old value. Note that a **delete** after a write also causes a stampede, and none of the time-based defences help there, because no old value is left. For very hot keys, mark the entry as stale instead of deleting it: set `fresh_until` to 0.

## What this means for system design
When you draw a cache in front of something slow, name the hottest key and calculate requests × rebuild time. If the result is more than the database can take at once, add a defence and say which one. That calculation is worth more than the word "stampede".

```real
Where: The front page of a sports site during a final. One key with the table of results gets 8,000 requests per second. Building it takes 500 ms.
Problem: The TTL was 30 s, so every 30 s up to 4,000 queries started together. During the final each goal also deleted the key, and the database went down in the most important minute.
Fix: The key is no longer deleted. A consumer of goal events builds the new table once and overwrites the value, while readers keep getting the old one. The hard TTL is one hour as a safety net.
Problem: The first version of the lock had no expiry time. A process was killed during a release while it held the lock, and the table stood still for 40 minutes, without any error in the logs.
Fix: Every lock gets an expiry and a token. A graph shows the age of the oldest important entry, with an alert at 2 minutes.
Story: Facebook reported in 2013 that for keys likely to cause stampedes, all misses together reached a peak of 17,000 database queries per second. With leases, which give one client per key the right to refill, the peak was 1,300. | https://www.usenix.org/system/files/conference/nsdi13/nsdi13-final170_update.pdf
```

@@lesson Missing keys, avalanches, hot keys and big keys
Four more ways in which a healthy cache hurts the system behind it, or itself. They sound alike in interviews, so separate them by **what** is special:

| Problem | What is special | What the graph shows |
|---|---|---|
| Stampede | **One** key disappears | One query, many copies at once |
| **Penetration** | The key exists **nowhere** | Misses that never become hits |
| **Avalanche** | **Many** keys disappear together | Database load jumps, many different queries |
| **Hot key** | One key gets extreme traffic, all **hits** | One cache node at its limit, the others idle |
| **Big key** | One value is extremely large | Latency spikes for all other keys |

## Penetration: asking for what does not exist
Cache-aside stores what the database returns. If the database returns nothing, nothing is stored, and the next request for this key goes to the database again. An attacker or a broken client that asks for random product numbers bypasses the cache completely: 5,000 requests per second for `/products/-1`, `/products/99999991` and so on are 5,000 queries.

**Step 1: reject what cannot be valid.** Check the format before anything else. Random identifiers with a checksum or signature let you refuse invented ones without a lookup.

**Step 2: negative caching.** Store "not found" as a value, with a short TTL. First the problem, then the cure:

```graph
node App 0.5 0 server
node Cache 0 1 layers
node Database 1 1 store
App -> Cache
App -> Database
step Somebody asks for product 999, which does not exist. The cache has nothing under this key. | App -> Cache: 999?
step The database has no such product either. There is no value, so nothing is stored in the cache. | Database -> App: no row
step The next request takes the same way, and so do the next thousand. The cache never helps. | App -> Database: 999? | Database: !same query again
step Now with negative caching. The app stores the answer "not found" for 30 s. | App -> Cache: 999 not found | Cache: *999 not found
step The next requests for 999 end at the cache. The database does not see them any more. | Cache -> App: not found | Database: -
step Later, product 999 is created. Without one more step, it would stay hidden for up to 30 s. | App -> Database: INSERT 999 | Database: *product 999 | Cache: !999 not found
step So the code that creates a product also deletes the key. | App -> Cache: DELETE 999 | Cache: -
```

The same in code:

```python
MISSING = b"__none__"                            # redis-py returns bytes by default

def get_product(pid):
    key = f"product:v3:{pid}"
    raw = cache.get(key)
    if raw == MISSING:
        return None                              # known not to exist
    if raw is not None:
        return json.loads(raw)
    row = db.fetch_product(pid)
    if row is None:
        cache.set(key, MISSING, ex=30)           # short
    else:
        cache.set(key, json.dumps(row), ex=300)
    return row
```

Three traps. When the product is **created**, delete the key, otherwise it stays "missing" for up to 30 s. Never store a timeout or an error as "missing": only a clear answer of the database counts. And an attacker with random keys fills your memory with markers, so keep the TTL short or use a separate small cache.

**Step 3: a Bloom filter** in front, when there are very many different missing keys.

## The Bloom filter, worked out
A **Bloom filter** is a compact set that answers "definitely not in the set" or "maybe in the set". It is an array of `m` bits, all 0, and `k` hash functions.

- **Add**: calculate `k` positions and set these bits to 1.
- **Check**: calculate the same positions. If one bit is 0, the key was never added. If all are 1, it probably was.

With 12 bits and `k = 3`. Adding `p1` sets 1, 4 and 9. Adding `p2` sets 4, 7 and 11:

```cells
Position: 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11
After p1: 0, *1, 0, 0, *1, 0, 0, 0, 0, *1, 0, 0
After p2: 0, 1, 0, 0, *1, 0, 0, *1, 0, 1, 0, *1
```

- Check `p8` with positions 1, 5 and 9. Bit 5 is 0, so it is **definitely not** there. No query needed.
- Check `p6` with positions 1, 7 and 11. All are 1, although `p6` was never added. This is a **false positive**: one unnecessary query.

You cannot remove a key, because clearing bit 4 for `p1` would also break `p2`. A deleted product stays "maybe", which only costs a query. Rebuild the filter from time to time, or use a counting or cuckoo filter.

**Size.** For `n` keys and a false positive rate `p`:

```
bits   m = -n x ln(p) / (ln 2)^2
hashes k = (m / n) x ln 2
```

For 1 million keys and 1%: about 9.59 million bits, which is **1.2 MB**, and 7 hashes. That is less than 10 bits per key, no matter how long the keys are. A set of the keys themselves would need tens of MB.

```python
import hashlib, math

class Bloom:
    def __init__(self, n, p):
        self.m = math.ceil(-n * math.log(p) / math.log(2) ** 2)
        self.k = round(self.m / n * math.log(2))
        self.bits = bytearray(self.m // 8 + 1)

    def _positions(self, key):
        d = hashlib.sha256(key.encode()).digest()
        a, b = int.from_bytes(d[:8], "big"), int.from_bytes(d[8:16], "big") | 1
        return ((a + i * b) % self.m for i in range(self.k))

    def add(self, key):
        for p in self._positions(key): self.bits[p >> 3] |= 1 << (p & 7)

    def __contains__(self, key):
        return all(self.bits[p >> 3] >> (p & 7) & 1 for p in self._positions(key))
```

Run with 100,000 keys and a target of 1%: 958,506 bits, 7 hashes. All added keys were found, and of 100,000 other keys 1.03% were false positives, as the formula promises.

In front of a cache, the order is filter, cache, database. **New keys must be in the filter before they can be asked for.** A filter that is behind says "definitely not" about a product that exists, and that is worse than any extra query.

## Avalanche: everything expires together
A job loads 100,000 products at 9:00 within 10 seconds, each with a TTL of one hour. At 10:00 they all expire within the same 10 seconds. If all are in use, the database gets up to 10,000 reloads per second instead of a small steady flow. And at 11:00 again, because the reloaded entries expire together too.

**Fix: jitter.** Multiply the TTL by a random factor between 0.9 and 1.1. The expiries now spread over 12 minutes (3,240 to 3,960 s):

```bars
All with TTL 3600: 10,000 reloads per s
With jitter of 10%: 139 reloads per s
```

100,000 / 720 s is about 139 per second.

```python
ttl = int(3600 * random.uniform(0.9, 1.1))
```

Other causes of an avalanche need other tools: a full restart of the cache, a changed key prefix in a release, or a purge of everything. They are the subject of the next lesson.

## Hot key: too many hits
Sharding spreads **keys**, not **requests**. A famous person's profile is one key on one node. Redis runs commands on one thread, so one node handles in the order of 100,000 simple operations per second. Large values hit the network first:

```
150,000 requests per s x 20 KB = 3,000 MB per s = 24 Gbit per s
```

A server with a 10 Gbit network card cannot send that. Adding nodes does not help, since the key still lives on one of them.

**How to find it**: one node with much higher CPU or network than the others. `redis-cli --hotkeys` works if an LFU policy is active. Better, count keys by sampling in the client. Do not leave `MONITOR` running in production, it slows the server a lot.

| Fix | How | Price |
|---|---|---|
| **Local cache in front** | Each process keeps the key for 1 s | Up to 1 s older. 40 processes now make 40 requests per second instead of 150,000 |
| **Copies of the key** | Write `star:42#0` to `#9`, read a random one | 10 writes and 10 deletes per change, no longer in one step |
| **Read from replicas** | Spread the reads over the replicas of the node | Slightly old values |
| **Compress or split the value** | Send only the needed 2 KB | Work in the code |

For the first fix, single flight in the process is important, otherwise each expiry of the local copy sends hundreds of requests again. **Hot writes** (a global counter) need a different idea: split the counter into 20 keys, add to a random one, and sum all when reading.

## Big key: one value blocks the rest
A list with 2 million elements, or a JSON of 20 MB. Redis executes one command after the other, so everything that takes long for one key stops all keys.

- `HGETALL` or `LRANGE 0 -1` on a big collection reads every element while others wait. Use `HSCAN`, or read a range.
- `DEL` of a collection with millions of elements must free each one. Use `UNLINK`: it removes the name at once and frees the memory in a background thread. **Expiry** and **eviction** of a big key block in the same way unless `lazyfree-lazy-expire` and `lazyfree-lazy-eviction` are on. (They are off by default in Redis 8.0 and on by default in Valkey 8.)
- 20 MB on a 1 Gbit connection needs at least 160 ms. During this time the client's other answers on that connection wait.
- In a cluster, a key cannot be divided. One node fills up while the others have space.

Find them with `redis-cli --bigkeys` and `MEMORY USAGE key`. Fix them by splitting: `followers:42:0` to `followers:42:99` by hash of the member, only the newest 1,000 entries in the cache, or large blobs in object storage with the link in the cache.

As a rough limit for daily work: strings under 100 KB, collections under some thousands of elements. Larger is possible, but then as a decision and not as an accident.

## What this means for system design
Run this list for each cache you draw. Can users ask for things that do not exist? Is anything loaded in bulk? Is one item far more popular than the rest? Can one value grow without limit? The last one is about the data model: "a list of all followers" is a big key waiting to happen, "the last 1,000 followers" is not.

```real
Where: A social app stores each user's profile and follower list in a Redis Cluster with 12 nodes.
Problem: A football star joined. One node went to 100% CPU while eleven were at 15%. The team added nodes, and nothing changed, because one key cannot be spread.
Fix: Each app process keeps the 1,000 hottest profiles for 2 seconds, with single flight. The star's key fell from 120,000 reads per second to about 100.
Problem: The follower list of the star grew to 9 million entries in one set. Each time the key expired, the node stopped for more than a second, and the cluster sometimes thought that it was dead.
Fix: The cache now holds only the count and the latest 1,000 followers. The full list is read from the database in pages. Deletes use `UNLINK`, and lazy freeing is on for expiry and eviction.
```

@@lesson Cold start, cache dependence and metastable failure
This lesson is about the day when the cache is **empty** or **gone**. Many large outages have this shape: a small event empties a cache, the database cannot carry the full load, and the system stays down although the first problem was solved long ago.

## The trap of success
A database can answer 300 requests per second. You add a cache with a hit ratio of 90%, and the system now serves 3,000. This is what the cache is for. But from now on the system runs at a load that it can carry **only with a warm cache**. The authors of a study on such failures (OSDI 2022) call this the **vulnerable** state: healthy, efficient, and one push away from falling.

Check your own system with one line:

```
peak reads per second (no cache)  compared with  what the database can do
```

If the first number is larger, the cache is not optional. Treat it like the database: replicas, capacity planning, restart plan, alerts.

## How a system falls and stays down
Numbers: 10,000 reads per second, a hit ratio of 95%, so 500 reach the database. It can do 2,000. The timeout is 1 second.

1. **Trigger**: a cache node restarts, and the hit ratio falls to 40%.
2. 6,000 reads per second go to a database that can do 2,000. Queues grow, and each query takes longer.
3. Queries take more than 1 s, so the application gives up. It got no value, so it **stores nothing in the cache**.
4. Users and services retry. The load rises to 8,000 or more.
5. The cache node is healthy again, but it stays empty, because nobody succeeds in filling it.

```graph
node Users 0 0 users
node App 1 0 server
node Cache 0 1 layers
node Database 1 1 store
Users -> App
App -> Cache
App -> Database
start Cache: 95% hits
start Database: 500 per s
step Normal. The cache answers 95%. The database gets 500 reads per second and could do 2,000. | Users -> App: 10,000 per s | App -> Database: 500 per s
step The trigger: a cache node restarts. Now 6,000 reads per second go to the database. | App -> Database: 6,000 per s | Cache: !40% hits | Database: !6,000 per s
step The queries wait so long that the app gives up after 1 s. It has no value to store in the cache. | Database -x App: too late | App: !timeouts
step The users try again, so even more reads arrive. | Users -> App: again | App -> Database: 8,000 per s | Database: !8,000 per s
step The restarted node is healthy again, but it stays empty, because no query finishes in time. | *Cache | !Database
step The way out: let in only 20% of the traffic. Now the database can finish its queries. | Users -> App: 2,000 per s | +Database | App: - | Database: 1,200 per s
step Each finished query fills the cache a little, so the hit ratio rises. More users are let in. | App -> Cache: values | Cache: *hits are rising
step The cache is warm. All traffic is back, and the database gets its 500 reads again. | Users -> App: 10,000 per s | Cache: 95% hits | Database: 500 per s
```

This is a **metastable failure**: a state that keeps itself alive after its trigger has gone. Here the trigger was the restart. The timeouts, the empty cache and the retries feed each other, and this loop is the **sustaining effect**. Repairing the trigger does not end it. You must break the loop, and that means **less load** until the cache is warm.

The study rebuilt this with MySQL, Memcached and one-second timeouts. After removing the hottest items, the system did not recover within an hour at higher loads. At low load it recovered even from a completely empty cache. So the same event is harmless or fatal depending on how close to the limit you run.

## Getting out
1. **Reduce traffic** at the entrance: rate limits, show a simple page, switch off expensive features. This is hard to accept, because you reject users on purpose, but serving 20% is better than 0%.
2. **Keep the load under what the database can do**, so that queries finish and the cache fills.
3. **Raise it step by step** as the hit ratio climbs. Too fast, and it falls again.

Two attempts, both after the cache was emptied at second 10:

```timeline
unit s
All traffic let in: 0-10 normal; 10-90! overloaded, and it stays so
Traffic limited: 0-10 normal; 10-25! 20% let in; 25-45 50% let in; 45-90 normal
```

The times are only an example. The shape is what matters.

How long does it take? With 2,000 successful fills per second, and 10,000 items needed for a hit ratio of about 80%, at least 5 seconds in theory. In reality many fills are for unpopular items or repeated, so expect minutes. If each entry costs a heavy query of 2 s, calculate again: this is where hours come from.

## Building it so that it does not fall
**Limit the way to the database.** The most important protection is a small gate in front of the origin. Only as many loads run at once as the database can handle. The rest get an old value, a reduced answer or a fast error.

```python
import threading

db_slots = threading.BoundedSemaphore(2)       # per process, see below

def load_with_limit(load, fallback):
    if not db_slots.acquire(timeout=0.05):     # do not queue for long
        return fallback()                      # old value, short page, or 503
    try:
        return load()
    finally:
        db_slots.release()
```

How many slots? Little's law gives the answer: queries running at once = queries per second × time per query. A database that can do 2,000 reads per second at 20 ms each has about 2,000 × 0.02 = **40** running at once. More parallel queries only wait inside the database and make all of them slower.

With 20 processes, 2 slots each make 40. With 100 processes even one slot each is too many, and then you need a shared limit: a connection pooler in front of the database, or a separate small service that loads. A number like 20 per process looks careful and allows 2,000 queries at once, which is no protection at all. Confirm the value with a load test.

**Let the work finish.** If the user's request times out after 1 s, let the load continue in the background and store its result. Then even a slow query helps to fill the cache, and the loop is weaker.

**Fail fast when the cache is down.** A timeout of 2 s on Redis holds every thread for 2 s, and the application stops although Redis is "only a cache". Use a few tens of ms and a circuit breaker: after several failures, skip the cache for some seconds. But then the gate above must be there, since all reads now go to the database.

**Retry less.** One retry at most, with a random delay, and a total budget for retries, for example 10% of the requests.

**A small local cache** in each process holds the hottest hundred items and still works when Redis does not.

**A replacement pool.** Facebook described a small set of idle machines, called Gutter, about 1% of its Memcached servers. When a server does not answer, clients use Gutter, with short TTLs. The alternative, giving the keys of the dead server to the remaining ones, can overload the next server with a hot key, then the next.

## Warming a cold cache
| Method | How | Good for |
|---|---|---|
| Slow opening | Send 1%, 10%, 50% of traffic to the new cache | Every new cluster or region |
| Preload a list | A script loads the top 10,000 keys before opening | Known popular items |
| Copy from a warm one | A miss in the new cache asks the old one first, then the database | Moving to a new cluster |
| Restore from disk | Redis loads its last snapshot (RDB) at start | Restart of a node. The data may be old |
| One node at a time | Restart node by node, wait until the hit ratio is back | Updates |

Copying from a warm cache has a race. A delete can arrive in the new cache first, and then the old value is copied from the warm one. Facebook used deletes with a hold-off: after a delete, the cold cache refuses a normal add for this key for 2 seconds.

A restore from disk has a similar problem. Deletes that were sent while the node was down are lost. Remove such data, or restore only if TTLs are short.

## A cache in the start path
There is a special form of dependence: the application needs Redis to **start**. In normal life it is invisible. When Redis is down, running servers work with errors, but every server that restarts does not come back. Test this in CI: start the application with no cache at all. It should start and answer slowly.

## Test the dependence before it tests you
- Switch off one cache node in the test environment under load. Then in production, at a quiet hour, with people watching.
- Measure the hit ratio, the database load and the time until all is normal.
- Once per quarter, ask: with today's traffic, do we survive an empty cache? Growth silently turns a yes into a no.

## What this means for system design
After drawing Redis, say: "If Redis is lost, 10,000 reads per second would go to a database that can do 2,000. So I limit the number of parallel loads, serve old or reduced answers, and restart the cache node by node." This is one of the clearest signs of experience in a system design interview.

```real
Where: An online school with 200,000 students. All start at 8:00. Timetables and rights come from Memcached, the database can carry about a quarter of the morning load alone.
Problem: An update restarted all cache nodes at the same time, at 7:50. At 8:00 the database was overloaded and every login failed. The nodes were healthy after one minute, but the site stayed down for two hours, because timed-out queries never filled the cache.
Fix: The team let in 5% of the users, then more every two minutes. Later they added a limit on parallel loads, let queries finish in the background, and made the update tool restart one node at a time and wait for the hit ratio.
Problem: After this, a test without Redis showed that the application did not even start: it loaded its feature flags from Redis at boot and crashed on an error.
Fix: Flags have default values in the code and a copy on disk. CI starts the application once without the cache.
Story: On 22 February 2022 many Slack users could not connect. An agent update took cache nodes out of service, and empty ones replaced them. The misses hit a query that asked every database shard. Queries timed out, so the cache could not refill, and Slack had to limit client starts and raise the limit in steps. | https://slack.engineering/slacks-incident-on-2-22-22/
```

@@lesson Redis inside: one command from socket to memory
**Redis** is a server that keeps data structures in memory and changes them by commands sent over TCP. "In memory" explains only half of its speed. The other half is that one thread executes commands, one after another, with no locks and almost no waiting.

## The path of GET p42
```seq
Client -> Main thread: 22 bytes over TCP
note: epoll reports the socket as readable. Read, split into GET and p42
note: Find the command, check arguments and rights
Main thread -> Hash table: look up p42, is it expired?
Hash table --> Main thread: value
note: The reply waits in the output buffer until the end of this round
Main thread --> Client: value
```

1. The client sends the text protocol **RESP**. `GET p42` becomes `*2`, `$3`, `GET`, `$3`, `p42`, each ended by a line break: an array of 2 strings with their lengths. Lengths make parsing cheap and allow any bytes in a value.
2. The **event loop** asks the kernel with `epoll` which of the thousands of connections have data. It reads all that are ready. No thread per client is needed. The Concurrency topic explains event loops in detail.
3. The command table gives the function for `GET`. Redis checks the number of arguments, the rights of the user (ACL), and, for a command that may add data, the memory limit.
4. The function runs against the hash table. For a small value this takes in the order of a microsecond.
5. The reply goes into the client's output buffer. Before the loop waits again, it writes the append-only file if that is on, and then sends all replies.

**Where does the time go?** Mostly into the system calls that read and write sockets, and into the network. A round trip in one data centre takes perhaps 0.2 to 0.5 ms, several hundred times longer than the lookup itself.

## What one thread gives you, and what it costs
**Gives**: each command is **atomic**. Between the read and the write inside `INCR` nothing else can happen. No locks, no deadlocks, predictable speed.

**Costs**: a slow command stops **everybody**.

```timeline
unit ms
Client A: 0-1 GET; 121-122 GET
Client B: 1-121! KEYS * over a million keys
Client C: 2-121! waits; 122-123 GET
```

| Avoid on large data | Cost | Instead |
|---|---|---|
| `KEYS pattern` | Every key in the database | `SCAN` with a cursor |
| `HGETALL`, `SMEMBERS`, `LRANGE 0 -1` | Every element | `HSCAN`, `SSCAN`, a range, `HMGET` |
| `DEL` of a huge collection | Frees every element | `UNLINK` |
| `SORT`, large `ZUNIONSTORE` | More than linear, or several sets | Do it ahead of time or on a replica |
| `FLUSHALL` | All keys | `FLUSHALL ASYNC` |
| A Lua script with a long loop | The whole script | Small steps |

`SCAN` returns a small group and a cursor for the next call. Keys that exist during the whole scan are returned at least once, sometimes twice. Keys added or removed meanwhile may or may not appear. So the consumer must accept duplicates.

Find slow commands with `SLOWLOG GET 10` (default limit 10 ms, time of execution only, without the network) and `LATENCY DOCTOR`. If the client sees 50 ms and the slow log is empty, the time was spent in the queue behind others, on the network, or in the client.

## It is not completely single-threaded
- **Background threads** do `fsync`, close files and free memory for `UNLINK`.
- **A child process** writes snapshots (two lessons further on).
- **I/O threads** (since Redis 6, off by default) write to the sockets in parallel, and since Redis 8 they also read and parse. (In 6 and 7, reading needed the extra setting `io-threads-do-reads`.) Execution stays on the main thread, so commands stay atomic.

Because sockets are the expensive part, this helps a lot on large machines. The Valkey project measured 1.19 million requests per second with 8 I/O threads, against 360,000 with the version before, on a 64-core cloud machine. It does not help against one slow command.

## Pipelining: pay the round trip once
100 separate `GET` with 0.4 ms each way and back cost 40 ms, although Redis works for about 0.1 ms. **Pipelining** sends all without waiting for each answer:

```seq
Client -> Redis: GET a, GET b, GET c ... in one packet
note: Redis runs them in order. Others may run between them
Redis --> Client: all replies together
```

Now it is about one round trip plus the work, under 1 ms. It also saves system calls on both sides. Keep groups to some hundreds of commands, because Redis must hold all replies in memory until they are read.

A pipeline is **not** a transaction. Other clients' commands can run between yours. `MGET` is a single command, thus atomic, and usually faster still, but in a cluster all its keys must be in one slot.

One risk: a big answer delays everything behind it on the same connection. Use a second connection for large values. The same goes for a request that is **cancelled** after sending. Its answer still arrives later. If the client library gives the connection back to the pool without reading it, the next request gets somebody else's answer. Use a maintained library, and close connections that are in an unknown state.

## Several commands as one: MULTI and Lua
**MULTI / EXEC** queues commands and runs them together, with nothing between them.

- Error while queueing (wrong number of arguments): the whole transaction is refused.
- Error while running (`LPOP` on a string): the others **still run**. There is no rollback.
- You cannot use the result of one command in the next, since you see results only at the end.

**WATCH** adds a condition: if a watched key changed before `EXEC`, nothing runs and you try again. For example, you watch the basket, read it, calculate the new total and send `EXEC`. If another request changed the basket meanwhile, your total would be wrong, so Redis refuses. This is optimistic locking. With much competition for one key, most attempts fail.

**A Lua script** runs on the server as one atomic unit and can make decisions in the middle. A rate limit counter in a fixed window:

```lua
-- KEYS[1] counter, ARGV[1] limit, ARGV[2] window in seconds
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[2]) end
if n > tonumber(ARGV[1]) then return 0 end
return 1
```

As two separate calls, a crash between `INCR` and `EXPIRE` would leave a counter without an expiry, and the user would be blocked for ever. In a script nothing can come between. The price: while it runs, nobody else is served. After 5 seconds (the default) Redis starts to answer others with a `BUSY` error, but does not stop the script by itself.

Since Redis 8.4 the simplest cases need no script: `SET key new IFEQ old` and `DELEX key IFEQ value` compare and act in one step.

## Connections
Opening a TCP connection (and TLS) costs more than many commands. Use a **pool**, or one multiplexed connection if the library supports it. Set `connect` and `read` timeouts in the client, because many defaults are "wait for ever". Count the total: 50 servers × 4 processes × pool of 20 = 4,000 connections, each with buffers on the server. The default limit is 10,000 clients.

## What this means for system design
Quote one node as "in the order of 100,000 simple commands per second", then say what reduces it: large values, heavy commands, no pipelining. Atomic single commands and small scripts let you build counters, limits and claims without a separate lock. And since one slow command stops all, do not share one Redis between the user traffic and the analytics job.

```real
Where: An app server group uses one Redis for sessions, product cache and a reporting job.
Problem: Every hour all requests were slow for two seconds. Nothing was wrong with the app. The reporting job used `KEYS session:*` on 8 million keys, and all others waited.
Fix: `SLOWLOG` showed the command at once. The job now uses `SCAN`, and later it got its own instance. An ACL rule forbids `KEYS` and `FLUSHALL` for application users.
Problem: A page made 60 separate calls to Redis. In the office it was fast. In production, with Redis in another zone and 1 ms per round trip, it spent 60 ms only waiting.
Fix: Collect the keys first and fetch them with one `MGET` or pipeline. A log line counts the Redis calls per request and warns above 10.
Story: In 2019 Stack Overflow wrote that its Redis servers handled about 1.59 billion commands per day at about 2% average CPU. Its connections are pipelined, so one large value can delay the commands behind it. Large items therefore use a separate connection with longer timeouts. | https://nickcraver.com/blog/2019/08/06/stack-overflow-how-we-do-app-caching/
```

@@lesson Redis memory: encodings, rehash, expiry and maxmemory
Memory is what you pay for in a cache. This lesson shows where the bytes go, how Redis removes old keys, and what it does when memory is full.

## What one key costs
A Redis database is a hash table: an array of buckets, each pointing to a chain of entries. In the classic layout (Redis 7, 64 bit), `SET product:42 <100 bytes>` with a TTL needs, by calculation:

| Part | Bytes |
|---|---|
| Entry with three pointers (key, value, next) | 24 |
| Slot in the bucket array | 8 |
| Key text, 10 bytes plus header and end | 16 |
| Value object (type, encoding, LRU clock, reference count, pointer) | 16 |
| Value text, 100 bytes plus header, rounded up | 112 |
| Second entry in the table of expiry times | 32 |
| **Total** | **208** |

So 110 bytes of data take about 200 bytes. For 10 million keys that is about 2.1 GB instead of 1.1 GB. Newer versions pack this more tightly, so measure with `MEMORY USAGE key`. The rule stays: **small values have a large relative overhead**, and long key names cost real memory.

Strings use **SDS**, a simple dynamic string: a header with length and capacity, then the bytes. The length is known without counting, any byte is allowed, and `APPEND` does not copy each time because spare room is kept. Strings up to 44 bytes are stored in the same memory block as the object (`embstr`). A number is stored as an integer.

## Encodings: one type, several shapes
An **encoding** is the way in which a value is laid out in memory. You do not choose it, but it decides what a key costs. Redis stores small collections in a compact form and changes to a fast form when they grow. Ask with `OBJECT ENCODING key`.

| Type | Small form | Limit (default) | Large form |
|---|---|---|---|
| Hash | **listpack** | 512 fields, 64 bytes per value | Hash table |
| Set of integers | **intset**, a sorted array | 512 members | Hash table |
| Set of strings | listpack (since 7.2) | 128 members, 64 bytes | Hash table |
| Sorted set | listpack | 128 members, 64 bytes | **Skip list** plus hash table |
| List | listpack | about 8 KB | **Quicklist**: linked list of listpacks |

A **listpack** is one block of memory with all elements in a row. A search reads it from the start, which is O(n). For 100 small elements that is as fast as a hash table, since the CPU cache loves neighbours, and there are no pointers. The Redis documentation speaks of up to 10 times less memory, with 5 times as an average.

```cells
Listpack: total size, count, name, Asha, city, Pune, end
Hash table: pointer, *pointer, pointer, pointer
```

The change is **one way** and happens at one single write. A hash with 512 small fields is compact. Field number 513, or one value of 65 bytes, converts everything, and memory for this key can become several times larger. If you change a format and one field crosses 64 bytes in all 5 million user hashes, memory jumps without any new data.

A **skip list** keeps a sorted set in order. It is a linked list with extra express lanes: each node also appears in level 2 with a chance of 1/4, in level 3 with 1/16, and so on. A search runs along the top lane and goes down when it would pass the target, O(log n) on average. The hash table beside it finds the score of a member in O(1). That is why `ZADD` and `ZRANK` stay fast with millions of players.

## Incremental rehash
A **bucket** is one place in the array of the hash table. With many more entries than buckets, several entries share one place, and each lookup must search among them. So when a hash table has as many entries as buckets, it must double. Moving 100 million entries at once would stop the server for seconds. So Redis keeps **two tables** for a while:

```graph
node Client 0.5 0 user
node Old table 0 1 table
node New table 1 1 table
Client -> Old table
Client -> New table
Old table -> New table
start Old table: a, b, c, d
step The old table has 4 buckets and 4 entries, so it is full. | *Old table | ~New table
step Redis creates a second table with 8 buckets. No entry is moved yet, so no client has to wait. | +New table | *New table
step A client reads d. Together with this command, Redis moves one bucket, here with entry a. | Client -> Old table: GET d | Old table -> New table: a | Old table: b, c, d | New table: *a
step A client adds e. New keys go only into the new table. Another bucket moves, the one with b. | Client -> New table: SET e | Old table -> New table: b | Old table: c, d | New table: a, *b, *e
step A client reads a. Redis looks into both tables, because a can be in either one. Entry c moves. | Client -> Old table: GET a | Client -> New table: GET a | Old table -> New table: c | Old table: d | New table: a, b, e, *c
step The last bucket moves. The work was spread over many commands, so nobody noticed it. | Old table -> New table: d | Old table: - | New table: a, b, e, c, *d
step The old table is freed. From now on, one lookup is enough again. | ~Old table
```

The same as rules:

1. Create a second table, twice the size. An index marks the next bucket to move.
2. Every read or write also moves one bucket. A timer moves more when the server is idle.
3. Meanwhile a lookup checks both tables. New keys go only into the new one.
4. When the old one is empty, it is freed.

What you notice: at the moment of doubling, memory jumps. For 134 million keys (2 to the power of 27), the new array has 268 million slots of 8 bytes, which is **2 GB at once**. If this passes `maxmemory`, Redis must evict keys to make room, and the hit ratio falls for no visible reason. Newer versions postpone the doubling in this case, but not for ever, because an overfull table becomes slow. While a snapshot child is running, Redis also delays the resize if it can.

## Expiry: lazy and active
The expiry time is stored as an absolute time in milliseconds. A key does not disappear by an alarm at that moment. Two mechanisms remove it:

- **Lazy**: a command touches the key, sees that it is expired, deletes it and answers "not there". So a client never sees an expired value.
- **Active**: a cycle runs 10 times per second. It looks at 20 keys with a TTL per round. If more than 10% of them had expired, it repeats. It stops after 25% of the CPU time of its period, at most about 25 ms each time (constants of Redis 8.0).

Expired keys that nobody asks for therefore remain in memory for some time. If very many keys expire in the same second, the active cycle uses up its 25% again and again, and you see small latency waves. This is one more reason for jitter.

Rules that surprise people:

- `SET key value` **removes** an existing TTL. Use `SET ... KEEPTTL` or set it again. `INCR` and `HSET` keep it.
- Replicas do not expire keys on their own. They wait for a delete from the primary, but hide expired keys from readers.
- A jump of the system clock can expire keys early or late.
- Since Redis 7.4, single hash fields can have a TTL (`HEXPIRE`).

## maxmemory: when it is full
Without `maxmemory`, a 64-bit Redis grows until the operating system kills it. With it, Redis checks **before** each command that can add data:

```graph
node Write command 0 0 user
node Over limit? 1 0
node Run command 2 0
node Pick samples 1 1
node Free the best 2 1 bad
node Error OOM 0 1 bad
Write command -> Over limit?
Over limit? -> Run command: no
Over limit? -> Pick samples: yes
Pick samples -> Free the best
Free the best -> Run command: enough free
Pick samples -> Error OOM: no key allowed
```

| Policy | Removes | Use |
|---|---|---|
| `noeviction` (default) | Nothing. Writes fail with an error | Redis as a database, queue or lock store |
| `allkeys-lru` | Not used for the longest time | Good default for a cache |
| `allkeys-lfu` | Used least often | Stable popularity, scans |
| `allkeys-random` | Any | Even access |
| `volatile-lru`, `-lfu`, `-random` | Only among keys **with a TTL** | Mixed use. Two instances are better |
| `volatile-ttl` | The one that expires soonest | You express priority by TTL |
| `allkeys-lrm`, `volatile-lrm` (since 8.6) | Not **modified** for the longest time | Rare |

With a `volatile` policy and no keys with a TTL, Redis behaves like `noeviction`: writes start to fail.

**It is not real LRU.** A real one would need two pointers per key. Redis has 24 bits per object for a clock with seconds. To evict, it takes 5 random keys (`maxmemory-samples`), keeps the best candidates in a pool of 16, and removes the one unused for the longest time. With 10 samples it is very close to true LRU, for more CPU.

**LFU in 24 bits**: 16 bits for the last time the counter was reduced (in minutes) and 8 bits for the counter. How do 8 bits count a million? By chance: the higher the counter, the less likely one hit increases it. With the default factor, 100 hits give about 10, 1,000 give 18, 100,000 give 142, and 1 million reach the maximum of 255. The counter goes down by one per minute without use.

## Fragmentation
Redis gets memory from an allocator (jemalloc) in fixed size classes and pages. After many keys of 100 bytes are deleted and values of 300 bytes come, the holes do not fit, and pages with one remaining key cannot be returned.

`INFO memory` shows `used_memory` (what Redis asked for) and `used_memory_rss` (what the process really has). Their ratio is `mem_fragmentation_ratio`:

- 1.0 to 1.5: normal.
- Above 1.5 on a large instance: wasted memory. After a peak it may also just be memory that was not returned. Turn on `activedefrag yes` (off by default) or restart via a replica.
- Below 1: part of Redis was moved to **swap** on disk. This is an emergency, since each access may need the disk.

`maxmemory` limits only the first number. Leave room for fragmentation, buffers for replicas, client buffers and the copy during a snapshot: about 60 to 70% of the machine's memory is a sensible limit.

## What this means for system design
Calculate memory as keys × (key + value + about 100 bytes), then divide by 0.65 for the machine. For 10 million sessions of 500 bytes: 10M × 650 bytes = 6.5 GB, so a machine with at least 10 GB. Name the policy: `allkeys-lru` for a cache, `noeviction` for data that must not disappear. If you need both, use two instances.

```real
Where: A company runs one Redis for page fragments and for the job queue, with 16 GB and the policy `allkeys-lru`.
Problem: On a busy day memory was full, and Redis evicted what had not been used for the longest time. Among these keys was a waiting job list. 40,000 emails were never sent, and no error appeared anywhere, because eviction is normal behaviour.
Fix: Two instances. The queue has `noeviction` and an alert at 70% memory. The cache may evict.
Problem: Memory grew by 60% after a release, with the same number of users. The new version stored a longer JSON in one hash field, over 64 bytes, so all small hashes were converted to hash tables.
Fix: The field was split into three short ones. A test now checks `OBJECT ENCODING` and `MEMORY USAGE` for the most common kinds of keys.
```

@@lesson Redis persistence, replication and Sentinel
Redis lives in memory, so three questions decide what you can trust it with. What survives a restart? What survives the loss of a machine? Who takes over, and which writes are lost on the way?

## RDB: a photo of the memory
An **RDB** file is a compact copy of all data at one moment. By default Redis saves after 3,600 s if at least 1 key changed, after 300 s with 100 changes, and after 60 s with 10,000 changes.

How can one thread write 20 GB to disk and still answer clients? With `fork`:

1. The main process calls `fork()`. The operating system creates a child process that sees the same memory. Nothing is copied yet, only the page tables, which say where each page is.
2. The child writes everything to a temporary file, while the parent continues to serve clients.
3. When the parent changes a page, the kernel first copies this page of 4 KB. The child keeps seeing the old one. This is **copy-on-write**.
4. The child finishes and renames the file, replacing the old one in a single step.

```cells
Pages before: P1, P2, P3, P4
Parent writes P3: P1, P2, *P3 new, P4
Child still sees: P1, P2, *P3 old, P4
```

**What it costs:**

- **A pause** at the fork itself. For 20 GB there are about 5.2 million pages, so about 40 MB of page tables to copy. That takes from some milliseconds to hundreds of them, and nobody is served. Read it in `latest_fork_usec`.
- **Extra memory** for changed pages. 5,000 writes per second to different pages, for a snapshot of 60 s, copy 300,000 pages, about 1.2 GB. In the worst case, if everything changes, memory doubles.
- **Transparent huge pages** make this worse on older Linux kernels: one small write could copy 2 MB instead of 4 KB. Since Linux 5.8 the kernel splits the huge page and copies only 4 KB, but the split and the extra page faults still cost time. Redis recommends to turn them off, and it switches them off for its own process by default (`disable-thp yes`).

**What a crash loses**: everything since the last snapshot, which can be minutes.

## AOF: a log of all writes
The **append-only file** records each write command after it was executed. After a restart Redis replays it. It is **off** by default (`appendonly no`). When you turn it on, `appendfsync` decides how often it is forced to disk. This matters because a normal write only reaches the memory of the operating system. The call `fsync` waits until the data is really on the disk:

| `appendfsync` | When is it really on disk? | Loss at a power failure |
|---|---|---|
| `always` | Before the client gets its answer | None, but slow |
| `everysec` (default once AOF is on) | Once per second, in a background thread | About 1 second |
| `no` | When the operating system decides, often within 30 s | Up to that time |

If only the Redis process crashes and the machine lives on, data already handed to the kernel is safe, even with `no`.

If the disk is too slow for `everysec`, Redis first holds back its next write for up to two seconds, so a crash can then cost more than one second. After that it writes anyway. This write call can wait for the running `fsync`, and then the main thread waits, and all clients with it. Latency peaks on a shared disk often come from this.

**Rewrite.** A counter increased a million times has a million lines in the log. From time to time a child process writes a new, short base file from memory. Since version 7.0, new commands meanwhile go into a separate file, and a list of files (the manifest) is swapped at the end. If the rewrite fails, the old files are still complete.

If both RDB and AOF exist, Redis loads the AOF, because it is more complete. The base part is stored in RDB format, so loading is fast.

| Use | Setting |
|---|---|
| Pure cache | None, or RDB for a warm start |
| Sessions, counters | AOF `everysec` |
| Must not lose anything | A database. Redis can feed from it |

## Replication
A **replica** holds a full copy and follows the **primary**.

```seq
Replica -> Primary: PSYNC, my history id and offset
note: Position no longer known, so a full copy is needed
Primary -> Primary child: fork, create RDB
Primary child --> Replica: RDB file
Primary -> Replica: writes that arrived meanwhile
Primary -> Replica: from now on, each write
```

- Replication is **asynchronous**. The client gets "OK" before any replica has the write.
- The primary keeps the last writes in a ring buffer, the **backlog** (default 1 MB). After a short break, a replica continues from its offset. If the break was longer than the backlog, a full copy follows. At 5 MB of writes per second, 1 MB lasts 0.2 s, so almost every hiccup causes a full copy. Set it for at least a minute of writes, here 300 MB.
- Several replicas that reconnect together all request a full copy. Fork, disk and network of the primary are then loaded at the worst moment.

**Reading from replicas** gives more read capacity, but the values can be old, and a user may not see their own write.

> The empty primary. The primary has no persistence and an automatic restart. It crashes and returns **empty** within a second. The replicas connect, see its new history, and copy it: now they are empty as well. If you run replicas without persistence, switch off the automatic restart.

```graph
node Primary 0 0.5 store
node Replica 1 1 0 store
node Replica 2 1 1 store
Primary -> Replica 1
Primary -> Replica 2
start Primary: 5 million keys
start Replica 1: 5 million keys
start Replica 2: 5 million keys
step Normal. The primary sends each write to both replicas. Nothing is saved on a disk. | Primary -> Replica 1: writes | Primary -> Replica 2: writes
step The primary crashes, and its memory is lost. Both replicas still have all the data. | !Primary | Primary: - | *Replica 1 | *Replica 2
step A tool restarts it within a second. Without a file on the disk, it starts empty. | +Primary | Primary: !empty
step The replicas connect again. The primary has a new history, so they need a full copy. | Replica 1 -> Primary: full copy, please | Replica 2 -> Primary: full copy, please
step They throw their own data away and copy the empty primary. Now all data is gone. | Primary -> Replica 1: nothing | Primary -> Replica 2: nothing | Replica 1: !empty | Replica 2: !empty
step Now the same crash without the automatic restart. A replica takes over, and the data is safe. | !Primary | Primary: - | Replica 1: *new primary, 5 million keys | Replica 2: 5 million keys
```

## Sentinel: automatic failover
**Sentinel** is a small extra process that watches the primary. Run at least **three**, on different machines.

1. One Sentinel gets no answer from the primary for `down-after-milliseconds` (default 30 s). It marks it *subjectively* down.
2. It asks the others. When as many agree as the **quorum** says, the primary is *objectively* down.
3. The Sentinels elect a leader. This needs a **majority** of all Sentinels, no matter how small the quorum is.
4. The leader picks the best replica (small lag, highest priority), makes it the primary, and points the others to it.
5. Clients that support Sentinel ask it for the current address.

```timeline
unit s
Old primary: 0-10 serves; 10-60! not reachable
Sentinels: 0-10 all fine; 10-40 wait for 30 s; 40-42 vote; 42-60 watch the new one
Clients: 0-10 writes work; 10-43! errors; 43-60 writes work
step 5 All is well. The primary answers the Sentinels and the clients.
step 10 The primary stops answering. This can be a short break, so the Sentinels wait before they act.
step 40 After 30 s without an answer, the Sentinels ask each other. They agree and elect a leader.
step 42 The leader makes the best replica the new primary.
step 43 The clients have learned the new address. Writes work again, after 33 s of errors.
```

With default values writes fail for more than half a minute. A smaller time reacts faster, but also starts failovers because of a long command or a slow fork.

**Which writes are lost?** Those that the old primary confirmed but had not yet sent. In a network split it is worse. The old primary is still alive on the small side, and clients there continue to write. When the network heals, it becomes a replica, throws its data away and copies the new primary. `min-replicas-to-write 1` with `min-replicas-max-lag 10` limits this: a primary without a replica in contact refuses writes after about 10 s.

`WAIT 1 100` waits until one replica has confirmed, at most 100 ms. It makes loss much rarer, but does not make Redis strongly consistent. A replica without the write can still be promoted.

## What this means for system design
Say what may be lost. "Sessions are in Redis with AOF and one replica. At a failover we can lose the last second, and some users must log in again." That is a complete answer. "The wallet balance is in Redis" is not acceptable without a source of truth behind it. And count the failover time as downtime of the cache: for 30 seconds your database sees all requests, so the gate from the lesson on cold starts is needed here too.

```real
Where: A payment company keeps the balance of prepaid customers in Redis because it is fast. A primary and three replicas run in one data centre.
Problem: After a network break, all replicas asked for a full copy together, and the primary was overloaded. Somebody restarted it to help. If the configuration on disk is not the one that was running, a restart can load an old file or none.
Fix: Do not restart the only copy of the data. Promote a replica. Practise it, and compare the running configuration (`CONFIG GET`) with the file on disk regularly.
Problem: The program treated "no balance found" as "balance is zero" and started to collect money.
Fix: A missing value is an unknown, never a zero. The balance is kept in a database with a full list of bookings. Redis holds a copy, and actions that cost money check the original.
Story: In July 2013 Twilio's billing Redis was overloaded when all replicas asked for a full copy. A restart then read a wrong configuration, and the balances were lost. With balances at zero, cards were charged again and again. About 1.4% of customers were affected. Balances came back from a separate database. | https://www.twilio.com/en-us/blog/company/communications/billing-incident-post-mortem-breakdown-analysis-and-root-cause-html
```

@@lesson Redis Cluster and scaling a cache
One node is full or too busy. There are three separate limits, and each has its own answer:

| Limit | Sign | Answer |
|---|---|---|
| Memory | Evictions rise, hit ratio falls | **Sharding**: more nodes, each with part of the keys |
| Reads per second | CPU or network at the limit | Local cache first, then replicas or shards |
| Writes per second | The primary's CPU is at the limit | Shards. Replicas do **not** help, each one repeats every write |

## Who decides where a key lives?
| Way | Who knows the map | Examples | Weak point |
|---|---|---|---|
| Client-side | A library in each app | Memcached clients | All clients need the same list at the same time |
| Proxy | A process in the middle | Mcrouter, Envoy, Twemproxy | One more hop and one more part |
| Cluster | The nodes, clients keep a copy | Redis Cluster | The client must support it |

**Why not `hash(key) % N`?** With 4 nodes, then 5, most keys get a new home. In a test with 50,000 keys, 80% moved. For a cache this means an 80% miss ratio at the moment you add capacity, which is exactly when load is high. **Consistent hashing** puts nodes on a ring, and a key belongs to the next node. In the same test, 19% moved, close to the ideal of one fifth.

```bars
max 100
hash % N, 4 to 5 nodes: 80 % of keys move
Ring with 200 points per node: 19 % of keys move
```

The ring itself is explained in the lesson Consistent hashing, leader election and consensus in System Design.

If a node **dies**, a ring gives its keys to the neighbours. That can overload them, one after another. The other choice is to keep the map and answer these keys as misses until a replacement is there. Both need the limit in front of the database.

## Redis Cluster: 16,384 slots
Redis Cluster does not use a ring. It has a fixed number of **slots**, and each primary owns some of them:

```
slot = CRC16(key) mod 16384
```

```cells
Node A, slots: 0 to 5460
Node B, slots: 5461 to 10922
Node C, slots: 10923 to 16383
```

`cart:42` is in slot 15749, so on node C. `profile:42` is in slot 2502, on node A. Moving capacity means moving slots, not calculating anything new. A key's slot never changes.

The nodes talk to each other all the time over a second port, the **cluster bus**. They exchange who owns what and who seems to be down (gossip). There is no central server.

### MOVED and ASK
The client keeps a map of slots to nodes. If it is out of date:

```seq
Client -> Node A: GET cart:42
Node A --> Client: MOVED 15749, go to node C
note: The client updates its map
Client -> Node C: GET cart:42
Node C --> Client: value
```

While a slot is **moving** from A to B, its keys are in both places, some here, some there:

```seq
Client -> Node A: GET k, slot is moving
Node A --> Client: ASK, try node B for this one time
Client -> Node B: ASKING, then GET k
Node B --> Client: value
note: The map stays the same until the move is complete
```

- **MOVED**: permanent. Update the map.
- **ASK**: only for this one request. Asking A is still right for the next one, since A knows which keys have already left.

### Hash tags
Commands with several keys work only if all are in the **same slot**. If the key contains `{...}`, only the text between the first `{` and the next `}` is hashed:

| Key | Slot |
|---|---|
| `cart:42` | 15749 |
| `profile:42` | 2502 |
| `cart:{42}` | 8000 |
| `profile:{42}` | 8000 |

Now `MGET`, `MULTI` and scripts work for the keys of user 42. Do not use a tag that is too coarse. `{shop1}` for everything puts the whole shop on one node, and the cluster is useless.

### Failure in a cluster
Each primary has one or more replicas. If most of the primaries cannot reach a node for `cluster-node-timeout` (default 15 s), it is marked as failed, and one of its replicas is elected. Until then its slots do not answer. By default, if a slot has no owner at all, the **whole** cluster stops accepting commands (`cluster-require-full-coverage yes`). For a cache, set this to `no`, so that the rest continues to work.

Replication is asynchronous here too. Writes that were confirmed just before a crash can be lost. A primary that is cut off with a minority stops accepting writes after the same timeout, and what it accepted until then is lost.

## Replicas for more reads
Put two replicas on each shard and send reads there (`READONLY` in a cluster). Capacity for reads rises, and a hot key is spread over three nodes. The price is old values and more memory. In a cache that is filled from the database, there is a new race: the primary has deleted the key, the replica has not yet, and a reader gets the old value once more. It ends within the lag, unless that reader copies the value into a local cache.

## Several regions
| Design | Reads | After a write | Good for |
|---|---|---|---|
| One cache in one region | Slow for others (50 to 200 ms) | Simple | Small systems |
| A separate cache per region, each filled from the local database replica | Fast | Deletes must reach all regions | The usual choice |
| A cache with replication across regions | Fast | Delay, and conflicts if two regions write | Sessions of travelling users |

In the usual design, the order of two messages matters. The **delete** travels through one path, the **database change** through another. If the delete arrives first, a reader in region B misses, reads the replica of B that is still old, and stores the old value for the whole TTL. Two solutions:

1. Send the delete **behind** the data: read it from the change log of the **local replica**, so it can only arrive after the change has been applied there.
2. A **marker**: before writing, the region sets a small key "this item is changing". A miss with a marker present is read from the main region.

The problem, and then solution 1:

```graph
node Main database 0 0 store
node Replica B 1.5 0 store
node Cache B 0 1 layers
node Log reader B 1.5 1 file-text
node Reader B 0 2 user
Main database -> Replica B
Main database -> Cache B
Replica B -> Log reader B
Log reader B -> Cache B
Reader B -> Cache B
Reader B -> Replica B
start Main database: price 100
start Replica B: price 100
start Cache B: price 100
step The price changes in the main region. The delete takes a fast way and arrives in region B first. | Main database -> Cache B: DELETE p9 | Main database: *price 120 | Cache B: -
step A reader in B misses and asks the replica of B. The change is not there yet, so it gets 100. | Replica B -> Reader B: 100 | Reader B: 100
step The reader stores 100 in the cache. | Reader B -> Cache B: 100 | Reader B: - | Cache B: !price 100
step Now the change reaches the replica. But no second delete comes, so the cache is wrong for the whole TTL. | Main database -> Replica B: price 120 | Replica B: *price 120
step With solution 1, the delete starts at the replica. The log reader sees a change only when it is there. | Replica B -> Log reader B: p9 changed | Log reader B: p9 changed
step So this delete cannot be too early. | Log reader B -> Cache B: DELETE p9 | Log reader B: - | Cache B: -
step The next reader misses and gets the new price from the replica. | Replica B -> Reader B: 120 | Reader B: 120
```

## Growing without a hole in the hit ratio
1. Prefer splitting slots or consistent hashing over a new modulo.
2. Add one node at a time. Move slots slowly, big keys at a quiet hour.
3. When moving to a completely new cluster: write deletes to **both**, read from the new one, on a miss ask the old one, then the database. Switch off the old one after one TTL.
4. Watch database load, not only the cache.

## What this means for system design
Start with the numbers. 40 GB of data and 300,000 reads per second. Memory: 40 / 0.65 is about 62 GB, so three nodes of 32 GB. Reads: three nodes with 100,000 each are at the limit, so six smaller nodes, or a local cache that takes away the hottest half. Then name the key that you shard by, and check two dangers: one hot key, and commands that need keys from different shards.

```real
Where: A food delivery app moves from a single Redis to a cluster with 6 primaries, because memory is full.
Problem: After the change, some features failed with `CROSSSLOT` errors. A script read the basket and the coupons of a user, and the two keys were now on different nodes.
Fix: The keys got the user as a hash tag, `basket:{42}` and `coupons:{42}`. The team searched the code for `MGET`, `MULTI` and scripts before the next try, and ran the tests against a real small cluster.
Problem: The first plan for more capacity was to change the number of servers in the Memcached list of all apps. During the rollout, half of the apps used the old list and half the new one. A delete went to one server and the read to another, so users saw old values.
Fix: Put a proxy between apps and cache, so that the list changes in one place. Until then: short TTLs during each change of the list.
Story: GitHub moved its API rate limiter from a shared Memcached to sharded Redis. In the shared cache, active counters were sometimes evicted, so clients got a fresh limit too early. The app now chooses the shard. Lua scripts keep each step atomic, and replicas serve reads. | https://blog.github.com/engineering/infrastructure/how-we-scaled-github-api-sharded-replicated-rate-limiter-redis/
```

@@lesson Redis, Valkey or Memcached, and locks
Two topics that interviewers like to combine: which product, and "can I use it as a lock?".

## Memcached from the inside
**Memcached** does one thing: keys with byte values, a TTL, no more types, no persistence, no replication, no cluster. Clients decide which server has which key. Its design shows two ideas worth knowing.

### Slabs: no fragmentation between sizes
Memory is taken in **pages** of 1 MB. Each page belongs to a **slab class** and is cut into equal chunks. Each class is about 1.25 times larger than the one before (default). A value goes into the smallest chunk that fits.

```layers
Class 1, chunks of 96 bytes | 10,922 per page
Class 2, chunks of 120 bytes | 8,738 per page
Class 3, chunks of 152 bytes | 6,898 per page
Next classes | about 1.25 times larger each, up to very large items
```

An item of 125 bytes uses a chunk of 152, so 27 bytes are wasted. With a factor of 1.25 the waste is at most about 20% of the chunk. In return, a freed chunk is always reusable for its class, and memory never breaks into odd holes.

The price: **each class evicts for itself**. If the application changes from values of 100 bytes to values of 300 bytes, the pages belong to the wrong class. The large class evicts constantly although there is free space in the small one (**slab calcification**). Modern versions move pages between classes in the background.

### Threads and a segmented LRU
Memcached uses several worker threads (4 by default), each with its own event loop. Locks protect small groups of hash buckets, so threads rarely meet. The old single LRU list was a bottleneck, because every read changed it. Since 1.5 each class has the parts **HOT**, **WARM** and **COLD**. A hit mostly sets a flag, and a background thread moves items later. Only items that were hit at least twice reach WARM, so a scan passes through and does not push out the active ones.

An item is limited to 1 MB by default. The study of Twitter's caches counted 56 bytes of metadata for each Memcached item.

## Comparison
| | Memcached | Redis, Valkey |
|---|---|---|
| Data | Bytes | Strings, hashes, lists, sets, sorted sets, streams |
| Executing commands | Many threads | One main thread per process, plus I/O threads |
| Uses 32 cores with | One process | Several processes or a cluster |
| Persistence, replicas | No | Yes |
| Atomic logic | `incr`, compare-and-swap | Many commands, Lua, transactions |
| Memory for simple small values | Predictable, some waste per chunk | Compact encodings, some fragmentation |
| Restart | Usually empty | Can load from disk or a replica |

Choose **Memcached** for a plain, large cache of small values with high traffic, if you already have the experience. Choose **Redis or Valkey** if you need counters, sorted sets, sessions that survive a restart, or simply one tool for several jobs. For most teams that is the case.

### Redis and Valkey
Until version 7.2, Redis had the free BSD licence. In March 2024 the company behind it changed the licence for later versions, so that cloud providers could not simply offer them. Since version 8, users can also choose the open source licence AGPLv3. As an answer to the change, the Linux Foundation started **Valkey** in 2024, a continuation of the old code under BSD. Its first release was 7.2.5. Both speak the same protocol, and basic commands are the same. Newer features differ, for example Redis 8.4 has `DELEX`. Before using one, check what your server or cloud service really runs.

## A lock in Redis, built step by step
A **distributed lock** should ensure that only one of many processes does something.

**Try 1**: `SETNX lock 1`, work, `DEL lock`. `SETNX` means "set if not exists", so only the first process succeeds. The process crashes, and the lock stays for ever.

**Try 2**: `SETNX`, then `EXPIRE`. A crash between the two has the same result.

**Try 3**: `SET lock 1 NX PX 30000`. `NX` is again "only if it does not exist", and `PX 30000` is an expiry of 30,000 ms. This is one atomic step. But a slow owner finishes after 31 s and deletes the lock of somebody else.

**Try 4**: a random token as value, and delete only if it is still your token:

```lua
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
```

Since Redis 8.4 this is one command: `DELEX lock IFEQ token`. This is the correct lock **for one Redis server**.

## What the correct lock still cannot do
**Problem 1: the owner sleeps.** A garbage collection pause, a virtual machine that is moved, a slow network:

```seq
Client A -> Redis: SET lock tokenA NX PX 30000
Redis --> Client A: OK
note: Client A stops for 40 seconds
Client B -> Redis: SET lock tokenB NX PX 30000
Redis --> Client B: OK, the old lock had expired
Client B -> Storage: write file, version B
Client A -> Storage: wakes up and writes version A
```

Client A checked its lock before the pause. It cannot know that time has passed. Checking again directly before writing makes the window smaller, not zero. Renewing the lock in the background (a watchdog) does not help either if the whole process stands still.

**The solution is in the storage**, not in the lock. Each lock comes with a number that always grows, a **fencing token**. The storage remembers the highest number and refuses smaller ones.

```seq
Client A -> Lock service: lock, gets number 33
Client B -> Lock service: later, gets number 34
Client B -> Storage: write with 34, accepted
Client A -> Storage: write with 33
Storage --> Client A: refused, 34 was seen
```

In SQL this is one condition: `UPDATE files SET ..., fence = 34 WHERE id = 7 AND fence <= 34`. The `<=` matters: the owner of number 34 may write more than once.

**Problem 2: failover.** A gets the lock on the primary. The primary dies before the replica knows it. The replica becomes primary, and B gets the same lock. Two owners, without any slow process.

```graph
node Client A 0 0 server
node Client B 1 0 server
node Primary 0 1 store
node Replica 1 1 store
Client A -> Primary
Client B -> Replica
Primary -> Replica
step Client A asks for the lock on the primary and gets it. | Client A -> Primary: SET lock NX | Primary: *lock of A | Client A: has the lock
step Replication comes a moment later. The primary dies before the replica has the lock. | Primary -x Replica: lock of A | !Primary
step The replica becomes the new primary. It has never heard of this lock. | Replica: *new primary
step Client B asks for the same lock. For the new primary it is free, so B gets it. | Client B -> Replica: SET lock NX | Replica: new primary, *lock of B | Client B: has the lock
step Now two clients believe that they own the lock, although nobody was slow or did anything wrong. | Client A: !has the lock | Client B: !has the lock
```

**Redlock** answers this with five independent Redis servers:

1. The client sets the same key with the same random token on all five, with a short timeout for each.
2. It has the lock if at least three agree, and if time is left: the lock time, minus the time used for asking, minus a little for clock drift.
3. Otherwise it releases the key on all five and tries again later.

It removes the single point of failure. Is it safe enough? Two experts disagreed in public, and an interviewer may ask about both sides:

- **Martin Kleppmann**: Redlock depends on timing. A clock that jumps can give the lock to two clients, and it gives no fencing number. For efficiency one Redis is enough, and for correctness it is not safe enough.
- **Salvatore Sanfilippo**, the author of Redis: the client checks the time after it has the majority, so a pause **before** that is noticed. Clocks only need to run at about the same speed. And a storage that can check growing numbers could often protect the data without a lock.

Both agree on one point: a pause **after** the check can break **every** lock that expires, not only Redlock. Only the storage can stop the late write. The Redis documentation links both articles and says that you should implement fencing tokens.

## Which lock for what?
| Purpose | If two run at once | Use |
|---|---|---|
| **Efficiency**: rebuild a cache entry, send one report | Wasted work | One Redis, `SET NX PX` with a token |
| **Correctness**: money, stock, file with one writer | Wrong data | The database itself: a unique key, a conditional update, a row lock |
| Leader for hours | Two leaders | etcd or ZooKeeper, plus fencing |

> First ask whether you need a lock at all. A unique constraint or an idempotency key often solves the problem inside the database, without a second system that can disagree.

## What this means for system design
If you say "I take a Redis lock", the next question is "and if the owner pauses for a minute?". Prepare the answer: "For cache rebuilds, two owners are harmless. For the payment I do not rely on the lock: the row has a status, and the update only works from `open` to `paid`."

```real
Where: A subscription service charges customers at night. The job runs on four servers for safety, and a Redis lock should let only one work.
Problem: One night the job was slow and took longer than the lock time of 10 minutes. A second server started, and 3,000 customers were charged twice.
Fix: Each charge now has a unique key `customer, month` in the database, and the payment provider gets the same value as idempotency key. The lock stayed, but only to avoid double work.
Problem: Another team used plain `DEL` to release locks. Under load, a slow process deleted the lock of the next one, and then three ran in parallel. In the test environment it never happened.
Fix: Release only with the token, in a script. A shared library offers one function for it, and code reviews reject self-made locks.
```

@@lesson Local caches in Python, Java and C++
A **local cache** (in-process cache) is a map in the memory of your own program. A hit costs well under a microsecond, about a thousand times less than Redis. In return you have three new duties: limit its size, limit its age, and accept that every process has its own copy.

## The same cache in three languages
An LRU cache with a TTL. `get` and `put` are O(1), and a lock protects both, because **a read also changes the order**.

```python
import threading, time
from collections import OrderedDict

class LruTtlCache:
    def __init__(self, capacity, ttl, clock=time.monotonic):
        self.capacity, self.ttl, self.clock = capacity, ttl, clock
        self.items = OrderedDict()          # key -> (value, expires_at), oldest first
        self.lock = threading.Lock()
        self.hits = self.misses = 0

    def get(self, key, default=None):
        with self.lock:
            entry = self.items.get(key)
            if entry is None or entry[1] <= self.clock():
                self.items.pop(key, None)   # lazy expiry
                self.misses += 1
                return default
            self.items.move_to_end(key)     # now the most recent
            self.hits += 1
            return entry[0]

    def put(self, key, value):
        if self.capacity <= 0:
            return
        with self.lock:
            self.items[key] = (value, self.clock() + self.ttl)
            self.items.move_to_end(key)
            if len(self.items) > self.capacity:
                self.items.popitem(last=False)   # evict the oldest
```

```java
import java.util.*;
import java.util.function.LongSupplier;

final class LruTtlCache<K, V> {
    private record Entry<V>(V value, long expiresAt) {}

    private final long ttlNanos;
    private final LongSupplier clock;
    private final Map<K, Entry<V>> map;

    LruTtlCache(int capacity, long ttlNanos, LongSupplier clock) {
        this.ttlNanos = ttlNanos;
        this.clock = clock;
        this.map = new LinkedHashMap<>(16, 0.75f, true) {   // true: order by access
            @Override
            protected boolean removeEldestEntry(Map.Entry<K, Entry<V>> eldest) {
                return size() > capacity;
            }
        };
    }

    synchronized V get(K key) {                             // a read changes the order
        Entry<V> e = map.get(key);
        if (e == null) return null;
        if (clock.getAsLong() - e.expiresAt() >= 0) {       // safe if nanoTime wraps
            map.remove(key);
            return null;
        }
        return e.value();
    }

    synchronized void put(K key, V value) {
        map.put(key, new Entry<>(value, clock.getAsLong() + ttlNanos));
    }
}
```

```cpp
#include <chrono>
#include <iostream>
#include <list>
#include <mutex>
#include <optional>
#include <string>
#include <unordered_map>

template <class K, class V, class Clock = std::chrono::steady_clock>
class LruTtlCache {
    struct Entry { K key; V value; typename Clock::time_point expires; };
    std::size_t capacity_;
    typename Clock::duration ttl_;
    std::list<Entry> order_;                                          // newest first
    std::unordered_map<K, typename std::list<Entry>::iterator> index_;
    std::mutex mutex_;

public:
    LruTtlCache(std::size_t capacity, typename Clock::duration ttl)
        : capacity_(capacity), ttl_(ttl) {}

    std::optional<V> get(const K& key) {
        std::lock_guard<std::mutex> guard(mutex_);
        auto it = index_.find(key);
        if (it == index_.end()) return std::nullopt;
        if (it->second->expires <= Clock::now()) {                    // lazy expiry
            order_.erase(it->second);
            index_.erase(it);
            return std::nullopt;
        }
        order_.splice(order_.begin(), order_, it->second);            // move, no copy
        return it->second->value;
    }

    void put(const K& key, V value) {
        if (capacity_ == 0) return;
        std::lock_guard<std::mutex> guard(mutex_);
        auto expires = Clock::now() + ttl_;
        if (auto it = index_.find(key); it != index_.end()) {
            it->second->value = std::move(value);
            it->second->expires = expires;
            order_.splice(order_.begin(), order_, it->second);
            return;
        }
        if (index_.size() == capacity_) {
            index_.erase(order_.back().key);                          // needs the key
            order_.pop_back();
        }
        order_.push_front(Entry{key, std::move(value), expires});
        index_[key] = order_.begin();
    }
};
```

All three were compiled or run for this lesson (Python 3.14, JDK 25, GCC with C++17) with a fake clock and the same test: room for 2, put `a` and `b`, read `a`, put `c`. `b` is gone, and after 10 time units `a` is expired.

What to look at:

- **Clock**: use a clock that only moves forward (`time.monotonic`, `System.nanoTime`, `steady_clock`). The wall clock can jump when it is corrected, and then entries live too long or die at once.
- **Lazy expiry**: an expired entry is removed when somebody reads it, or when it reaches the end of the list. The size limit keeps the unread rest from growing.
- **C++**: `splice` moves a list node by changing pointers. Nothing is copied, and the iterators in the map stay valid. This is the reason for `std::list` here, although lists are normally slow. `get` returns a **copy**. A reference into the cache would point to freed memory as soon as another thread evicts the entry. For large values store `std::shared_ptr<const V>`.
- **Java**: `LinkedHashMap` with `true` as third argument is ordered by access. `get` changes it, so a read-write lock with many readers would be wrong.
- **Loading happens outside the lock.** Never call the database while you hold it, otherwise one slow query stops all threads. Combine the cache with the single flight class from the lesson on stampedes.

## Python
| Tool | Limit | TTL | Notes |
|---|---|---|---|
| `functools.lru_cache(maxsize=128)` | Yes | **No** | In the standard library, very fast |
| `functools.cache` | **None** | No | Grows for ever. Only for a small set of arguments |
| `cachetools.TTLCache` (package) | Yes | Yes | Not thread safe by itself. Pass a lock to the decorator |

Traps of `lru_cache`, each checked with a small test:

- **It returns the same object each time.** If a caller appends to the returned list, the cache holds the changed list. Return tuples or copies.
- `None` is stored as a result, but an **exception is not**. A failing call runs again each time.
- Arguments must be hashable, and `f(a=1, b=2)` and `f(b=2, a=1)` can be two entries.
- On a **method**, `self` is part of the key. The cache keeps each object alive until it is evicted.
- It is safe for threads, but two threads that miss together both run the function. There is no single flight.
- No TTL. A common trick is an extra argument that changes with time: `price(pid, int(time.time() // 60))`.

**Each process has its own copy.** Python web servers run several worker processes, for example `gunicorn -w 8`. Two worker processes called the same cached function twice each:

```
worker 1: hits=1, misses=1
worker 2: hits=1, misses=1
parent:   hits=0, misses=0
```

So 5 servers with 8 workers make 40 loads for each key. `cache_clear()` clears only the worker that happens to get the request. If an admin page "clears the cache" and the old value appears on every second reload, this is why. The numbers of `cache_info()` are per worker too.

## Java
One process with many threads, so one local cache serves the whole server. That makes local caches more useful than in Python. **Caffeine** is the usual choice:

```java
LoadingCache<Long, Product> products = Caffeine.newBuilder()
        .maximumSize(10_000)
        .expireAfterWrite(Duration.ofMinutes(5))    // hard limit
        .refreshAfterWrite(Duration.ofMinutes(1))   // then the next read refreshes in the background
        .recordStats()
        .build(id -> repository.load(id));          // one load per key at a time

Product p = products.get(42L);
```

- `get(key, loader)` runs the loader once per key, and other threads wait. `getIfPresent` followed by `put` does **not** give you this.
- The loader runs inside the map's own locking. Do not call the same cache again from a loader.
- A `static HashMap` as a cache is the classic memory leak: no limit, and not safe for threads.
- Cached objects live long, so they move to the old generation. Many gigabytes of cache mean more work for the garbage collector. Then a smaller local cache plus Redis is better.
- Store immutable objects, such as records. All threads share the same instance.

**Traps of Spring's `@Cacheable`.** Spring puts a **proxy** around your object. The proxy looks into the cache before it calls your method.

```java
@Service
class PriceService {
    @Cacheable(cacheNames = "prices", sync = true)
    public Price price(long id) { return repository.load(id); }

    public Price withTax(long id) {
        return price(id).plusTax();      // no caching: this.price() skips the proxy
    }
}
```

```seq
Controller -> Proxy: price(42)
Proxy --> Controller: from the cache
Controller -> Proxy: withTax(42)
Proxy -> PriceService: withTax(42)
note: Inside, this.price(42) is a normal Java call. No proxy, no cache
```

- **Self-invocation** (above): move the cached method to another bean.
- It works on `public` methods, and not yet in `@PostConstruct`.
- Without `sync = true`, several threads can load the same key at once.
- The key is made of **all** parameters. A parameter that is always different, such as a request ID, gives a hit ratio of zero. Set `key = "#id"`.
- `@CacheEvict` on a method inside a larger transaction can delete before the commit, which is race 2 of the lesson on races.
- The default cache manager without a cache library has no limit and no TTL. Always configure one.

## C and C++
There is no cache class in the standard library. You write one as above or use a library, such as CacheLib from Meta. Points that matter more here than elsewhere:

- **One mutex is a bottleneck** with many cores. Split the cache into 16 or 64 parts by hash of the key, each with its own mutex and its own list. The order is then only correct inside each part, which is good enough.
- **Memory of small entries**: a list node and a map node are two allocations per entry, plus pointers. For 20-byte values the overhead is several times the data. Large caches allocate fixed blocks (slabs) instead.
- `thread_local` caches need no lock at all, but each thread has a copy.

## Two levels: local plus Redis
**L1** is the local cache, **L2** is Redis. L1 catches the hottest keys, L2 catches the rest.

```graph
node Request 0 0 user
node L1 in process 1 0 store
node L2 Redis 2 0 store
node Database 3 0 store
Request -> L1 in process: 0.001 ms
L1 in process -> L2 Redis: miss, 0.5 ms
L2 Redis -> Database: miss, 20 ms
```

With an L1 hit ratio of 60% and an L2 ratio of 90%, a request needs on average 0.4 × 0.5 + 0.4 × 0.1 × 20 = 1.0 ms, of which 0.8 ms comes from the rare database reads. L1 removed 60% of the load of Redis.

How do the L1 copies hear about a change?

| Way | How | Weak point |
|---|---|---|
| **Short TTL** | 1 to 10 s in L1 | Old for that time. Simple, and often enough |
| **Pub/Sub** | Delete in L2, then publish the key. All processes remove it from L1 | A message is sent once. A process that is disconnected never gets it |
| **Client-side caching** (Redis 6 and later) | Redis remembers which client read which key and sends an invalidation | Memory on the server. The library must support it |
| **Broadcast mode** | Clients register prefixes and get all changes | More messages, no memory for keys |

The weak point of Pub/Sub, step by step. The price in the database has changed from 100 to 120:

```graph
node Writer 0 0 server
node Redis 1 0 store
node Process 1 0 1 server
node Process 2 1 1 server
Writer -> Redis
Redis -> Process 1
Redis -> Process 2
start Redis: price 100
start Process 1: price 100
start Process 2: price 100
step The writer has saved 120 in the database. Now it deletes the key in Redis. | Writer -> Redis: DEL p9 | Redis: -
step Then it publishes a message for all processes. Process 2 has lost its connection at this moment. | Redis -> Process 1: p9 changed | Redis -x Process 2: p9 changed | Process 1: -
step Process 1 loads 120 from the database and fills Redis. Process 2 still uses 100. | Process 1 -> Redis: price 120 | Process 1: *price 120 | Redis: *price 120 | Process 2: !price 100
step Process 2 connects again. Redis does not repeat the message, because Pub/Sub stores nothing. | Process 2 -> Redis: connect
step Process 2 cannot know what it missed. So after each lost connection it empties its whole L1. | Process 2: -
step Its next read gets 120 from Redis. | Redis -> Process 2: price 120 | Process 2: *price 120
```

Rules for all four ways:

1. **Order**: database, then L2, then the message. If the message comes first, a process can fill its L1 again from the old L2.
2. **Lost connection**: empty the whole L1, since you do not know what you missed.
3. **Always a TTL in L1 too**, as a limit for lost messages.
4. **A small race remains.** A process reads the old value from Redis, then the invalidation arrives, then it stores the old value. Fix: put a placeholder into L1 before you ask, and store the answer only if the placeholder is still there.

```seq
Process -> L1: placeholder for p9
Process -> Redis: GET p9
Redis --> Process: value 100 is on the way
Redis --> L1: invalidate p9, removes the placeholder
Process -> L1: placeholder is gone, do not store 100
```

## What this means for system design
Use a local cache for data that is small, hot, equal for all, and allowed to be a few seconds old: configuration, exchange rates, the hottest products. Say how many copies there are (servers × processes) and how old they can be. Do not use it for sessions or rights that must be withdrawn at once: a user who was blocked stays active on some servers until the copies expire.

```real
Where: A shop backend in Python with 6 servers and 8 worker processes each. Prices are cached with `lru_cache`.
Problem: After a price change, customers saw the old and the new price in turn, depending on the worker. `lru_cache` has no TTL, so this went on until the next release, days later.
Fix: A cache with a TTL of 10 s in each worker, and Redis behind it. The checkout reads the price from the database.
Problem: In a Java service, `@Cacheable` had been on a slow method for a year. A profile showed that the method ran on every request. It was called from the same class, so the proxy never saw the call.
Fix: The method moved to its own bean. An integration test now calls the service twice and checks that the repository was called once.
Story: Stack Overflow described its two levels in 2019: memory of each web server first, then Redis. To remove a value, a server deletes it in Redis first and then publishes the key, and all servers drop their local copy. The order prevents a server from loading the old value again. | https://nickcraver.com/blog/2019/08/06/stack-overflow-how-we-do-app-caching/
```

@@lesson Caches in LLM systems
A call to a large language model takes seconds and costs money per token, so caching is attractive. But it has a new danger. A normal cache compares keys for equality. An LLM cache may compare **meaning**, and can then return the answer to a different question.

A **token** is a piece of text, on average a bit less than a word. A **prompt** is all the text that you send.

## Five places to cache
```layers
1. Exact answer cache | the same request again, the same answer returned
2. Semantic cache | a similar question, an old answer returned
3. Retrieval and embedding cache | vectors and search results, the model still runs
4. Prompt cache of the provider | the same beginning is not processed again
5. KV cache in the GPU | inside one answer, earlier tokens are not processed again
```

The important difference is what each level can do to the answer:

- **4 and 5** reuse work on exactly the same tokens. They change cost and speed, not what the model reads.
- **3** is mixed. The vector of an unchanged text is safe to reuse. Cached **search results** can be old, or belong to a user with other rights, and then the model reads the wrong documents.
- **1 and 2** skip the model. Level 1 can return an old answer. Level 2 can return the answer to **another question**.

## The KV cache, inside one answer
A model writes one token at a time. For each new token it needs two vectors, key and value, of **every** earlier token in every layer. Without a cache, all of them would be calculated again for each token. The **KV cache** keeps them in the memory of the GPU.

It speeds up writing greatly, but it is large. For a model with 32 layers, 8 key/value heads of size 128, and 2 bytes per number:

```
2 x 32 x 8 x 128 x 2 bytes = 131,072 bytes = 128 KB per token
8,000 tokens x 128 KB      = about 1 GB per conversation
```

So GPU memory, not calculation, often limits how many users are served at once. When it is full, the server moves or drops the cache of a request, and must calculate it again. That is a cache miss which costs seconds. The details are in the LLM Architecture topic.

## Prompt caching, between requests
Many requests start with the same text: instructions, tool descriptions, a long document. The provider can keep the KV cache of this **prefix** and use it again. Rules of the Claude API, read in December 2026. Other providers differ:

- The prefix must be **exactly** the same, from the first token on. One changed character makes everything after it a miss.
- The order is tools, then system text, then messages. So a change in the tools invalidates all.
- You mark up to 4 places where the cache may end. An entry lives 5 minutes and starts again with each use. One hour is possible for a higher price.
- Writing costs 1.25 times the normal input price (2 times for one hour). Reading costs 0.1 times, on some models less.
- Very short prompts are not cached. The minimum depends on the model.

A calculation in units of the normal price. A prefix of 10,000 tokens, 20 requests within the lifetime:

```bars
Without cache: 200,000 units
With cache: 31,500 units
```

The first request costs 12,500, the next 19 cost 1,000 each, so 31,500 together, 84% less for this part. With **one** request per hour you only pay the extra 25% for writing.

What this means for the prompt: **stable parts first, changing parts last**.

```
Good:  [tools][instructions][document]  |  [history][new question]
Bad:   [Now it is 14:03:22][instructions][document][question]
```

The clock at the start makes each prefix unique, and the hit ratio is zero. Other causes: a JSON object with a changing order of fields, a user name in the instructions, a random ID, examples in random order.

## The exact answer cache
The key is a hash of **everything** that influences the answer: model name and version, instructions, parameters, documents, user group and the question, with extra spaces removed. A forgotten part leads to wrong answers: without the version of the instructions, users get answers from the old ones after a release.

It works well for the same task on the same input: classify this product, summarise this article, translate this text. In a free chat, hardly anyone writes exactly the same sentence, so the hit ratio is low.

Models can answer differently each time. With a cache everyone gets the first answer, including a bad one. Store only answers that passed your checks, and give users a way to ask again.

## The semantic cache and its wrong hits
1. Turn the question into a vector (**embedding**), a list of numbers that stands for its meaning. Texts with a similar meaning get similar numbers.
2. Search for the nearest stored question.
3. If the similarity is above a threshold, for example 0.92, return the stored answer.
4. Otherwise ask the model and store question, vector and answer.

```graph
node Question 0 0 user
node Embedding 1 0
node Vector search 2 0 store
node Similar enough? 3 0
node Old answer 3 1 bad
node Model 2 1
Question -> Embedding
Embedding -> Vector search
Vector search -> Similar enough?
Similar enough? -> Old answer: yes
Similar enough? -> Model: no
```

The weakness: **similar text is not the same question.**

| Stored question | New question | Similar text | Same answer? |
|---|---|---|---|
| How do I reset my password? | I forgot my password, what now? | Yes | Yes |
| Can I return shoes after 14 days? | Can I return shoes after 40 days? | Very | **No** |
| Is the drug safe for adults? | Is the drug not safe for adults? | Very | **No** |
| Where is my order? (user A) | Where is my order? (user B) | Identical | **No** |

Numbers, negations and names change the meaning a lot and the vector only a little. So no threshold separates good from bad hits completely. A lower one gives more hits and more wrong ones.

A normal stale value is at least an old **right** answer. A wrong semantic hit is an answer to another question, written with full confidence, and no error appears in any log.

If you use one:

- Only for general questions without personal data, for example the public help page.
- The key contains tenant, language, user rights and version of the documents. Only **within** such a group is the similarity searched.
- Skip the cache if the question contains numbers, dates, order IDs or words such as "my".
- Measure: take a sample of hits each day, ask the model as well, and compare. The number to watch is the **rate of wrong hits**, not the hit ratio.
- When documents change, delete the answers that used them. Store the document IDs with each answer.

Compare the gain. If 20% of the calls are hits, you save 20% of the cost. If 3% of these hits are wrong, 0.6% of all users get a wrong answer. For a joke generator that is fine, for a bank it is not. Prompt caching often saves more and carries no such risk.

## Caching for retrieval (RAG)
A system that searches documents before it answers can cache three more things. The first two are safe, the third needs care:

- **Embeddings of documents**: key is a hash of the text plus the name of the embedding model. The text never changes for a given hash, so no TTL is needed. After a change of the model, all vectors must be new. Never mix them.
- **Embeddings of frequent questions**: the same idea.
- **Search results**: short TTL, and the **rights of the user** in the key. Otherwise a user sees text from documents that they may not read.

## What this means for system design
Go from safe to risky: first order the prompt so that the provider's cache works, then cache embeddings, then exact answers for repeated tasks, and a semantic cache only with a measured error rate. In an interview, say the sentence "a semantic cache can be wrong, not just old", and add how you would measure it.

```real
Where: A travel company runs a help assistant. Each request carries 12,000 tokens of rules and tool descriptions, then the conversation.
Problem: The provider's prompt cache was switched on, but almost no tokens were read from it. The first line of the instructions was "Today is", with date and exact time, so no two requests had the same start.
Fix: The date moved to the end, into the user message. The team also sorted the tool descriptions, since their order had changed between servers. A dashboard shows cached tokens as a share of all input tokens.
Problem: A semantic cache answered "Can I cancel within 24 hours?" with the stored answer for 48 hours. Some customers cancelled too late because of it.
Fix: Questions with numbers or booking data skip the cache. The rest uses the cache only for the public help texts, and 1% of the hits are checked against a fresh answer.
```

@@lesson Operating a cache: metrics, size, tests and security
A cache fails quietly. There is no error when the hit ratio falls, when a value is old, or when a key belongs to the wrong user. So you must look for these things on purpose.

## What to measure
| Metric | Where (Redis) | What it tells you |
|---|---|---|
| Misses per second | `keyspace_misses` in `INFO stats` | The real load on the database |
| Hit ratio | hits / (hits + misses) | Compare with last week, not with an ideal |
| Evictions per second | `evicted_keys` | Memory is too small, or something floods it |
| Expired keys | `expired_keys` | TTLs too short, or many end together |
| Memory | `used_memory`, `mem_fragmentation_ratio` | Distance to the limit |
| Operations per second | `instantaneous_ops_per_sec` | Load of the main thread |
| Latency **at the client** | Your own timer, p99 | Contains network, queues and pool |
| Connections | `connected_clients`, `rejected_connections` | Pools too large, or a leak |
| Replica lag | Offsets in `INFO replication` | How much a failover would lose |
| Load at the origin | The database itself | The reason for the cache |

Split hits and misses by **kind of key**: `product`, `session`, `search`. A total of 95% can hide that `search` has 5% and only wastes memory. Redis does not count this, so count in the client library.

```bars
max 100
Total, all keys: 95 % hits
product: 98 % hits
session: 97 % hits
search: 5 % hits
```

The server's hit ratio since its start is an average over weeks. To see today, take the difference between two moments:

```
10:00  hits 900,000,000   misses 45,000,000
10:01  hits 900,540,000   misses 45,060,000
in this minute: 540,000 / 600,000 = 90%, although the total still says 95%
```

## Alerts that are worth a call at night
- Database load above 70% of its tested limit.
- p99 of the cache at the client above 20 ms for 5 minutes, or timeouts above 1%.
- Miss ratio more than double the value of the same hour last week.
- Memory above 85% with `noeviction`.
- Primary without a replica.

Not at night: a slow fall of the hit ratio, fragmentation, a single slow command.

## From symptom to cause
| Symptom | Check first |
|---|---|
| Hit ratio falls, evictions rise | Working set too large, new big values, a crawler |
| Hit ratio falls, no evictions | New key format, shorter TTL, too many deletes |
| Hit ratio falls, evictions and expiry normal | New traffic for rare items, or the CDN took the easy hits |
| All commands slow for a moment | `SLOWLOG`, a fork, a big key |
| Slow at the client, server is idle | Network, pool too small, a pause in the client |
| One node hot | Hot key or bad hash tag |
| Users see old data | A failed delete, a replica, a local copy |

## Sizing with numbers
A product cache. 2 million products, value 1 KB, key 50 bytes, overhead about 100 bytes, peak of 50,000 reads per second.

1. **Entry**: 1,000 + 50 + 100 = 1,150 bytes.
2. **All products**: 2.3 GB. With a Zipf popularity of `a = 1`, the top 20% (460 MB) could serve up to about 89% of the reads. Memory is cheap here, so keep all.
3. **Reserve**: 2.3 / 0.65 = 3.5 GB, so a node with 4 GB.
4. **Operations**: 50,000 per second is half of a node's rough limit. OK, but not after losing one of two.
5. **Network**: 50,000 × 1 KB = 50 MB per second = 400 Mbit per second. OK.
6. **Misses by TTL**: each product is reloaded at most once per TTL. With 10 minutes: 2,000,000 / 600 = 3,333 loads per second at worst, if all products are read all the time. If the database can do 2,000, choose 30 minutes: 1,111 per second.

Step 6 is usually forgotten. **The TTL decides the minimum load on the database**, even when memory has no limit.

## Testing
- **Without the cache**: start the app and run all tests with the cache switched off. It must be correct, only slower. If a test fails, some data lives only in the cache.
- **With a cache that fails**: refused connections, and, more important, a cache that accepts and never answers.
- **With an empty cache under load**: the real test of the lesson on cold starts.
- **Two users**: call each cached endpoint as A, then as B, and look for A's data.
- **Old and new version together**: read with the new code what the old one wrote, and the other way round.
- Make time a parameter, so that TTL tests do not have to sleep.

## Rollout
```flow
Shadow mode, compare only > 1% of reads > 10% > 100% > Remove the old path
```

**A new cache**: first in **shadow mode**. Read the database, read the cache too, compare, and count the differences, but always return the database value. Then switch on 1%, 10%, 100% with a flag.

**A new value format**: change the version in the key (`v3` to `v4`). But then the cache is empty for the new code. With a rolling release this happens step by step, and old and new entries both need memory. For a big cache, release slowly or fill it before.

**An update of the server**: replicas first, then a planned failover, then the old primary. One node at a time.

**An off switch**: one flag per kind of key that makes the code skip the cache. If wrong data appears, you can act in seconds. Check before that the database can carry it.

## Security
- **Never reachable from the internet.** Private network, a firewall, a user with a password, TLS if the network is shared. Open Redis servers are found by scanners within a short time. An attacker who can change the configuration can often write files on the machine.
- **Least rights**: with ACLs the application user may only use its own key prefix, and not `CONFIG`, `FLUSHALL` or `KEYS`.
- **Tenant and user in the key**, taken from the checked session and never from the request text. A missing tenant ID in a key is one of the most common data leaks in shared systems. As a second check, store the owner in the value and compare it after reading.
- **Nothing personal in key names.** Keys appear in logs, slow logs and monitoring. Use an ID or a keyed hash, not an email address.
- **Deletion requests.** If a user must be deleted, their data must also leave the cache. A TTL on every key gives you an upper limit that you can state.
- **Do not store what you must not lose control of**: full card numbers, passwords. Store sessions under a hash of the token, so that a copy of the cache does not contain usable logins.
- **Do not deserialise blindly.** `pickle` in Python and native Java serialisation can run code while reading. Whoever can write to the cache would then control your app servers. Use JSON, Protobuf or MessagePack.
- Text from users inside a key needs checking: length, allowed characters, no `{` or `}` that changes the slot.

## What this means for system design
At the end of a design, add one sentence about operation: "I watch misses per second at the database, p99 at the client, and evictions. Every key has a TTL and a version, and there is a flag to switch the cache off." It takes ten seconds and shows that you have thought beyond the drawing.

```real
Where: A platform for tax advisers. Each customer company is a tenant with its own data. All tenants share one Redis.
Problem: A new report was cached under `report:2026:summary`. The tenant ID was missing in the key. For one hour, companies saw the totals of whichever company had opened the report first.
Fix: Keys can now only be built by one function that demands a tenant ID from the session, and direct access to the Redis client is blocked by a lint rule. The value contains the tenant ID and is checked when read.
Problem: The dashboard showed a hit ratio of 96% while the database was suffering. The number was an average since the last restart, 70 days before. The value for the last hour was 71%.
Fix: The dashboard uses differences per minute and shows misses per second next to the load of the database.
Story: On 28 January 2016 a power problem restarted a little over 25% of GitHub's servers, and several Redis clusters went offline. Application processes then could not start, because an unnoticed hard dependency on Redis had entered the start path. Service came back after two hours and six minutes. | https://blog.github.com/news-insights/company-news/january-28th-incident-report/
```

@@lesson Design exercises and a decision guide
Six typical tasks. Each has the same steps: what must be true, numbers, keys, reading, writing, failure. Cover the answer and try each one first.

## 1. Product page of a shop
**Must be true**: the page may be 60 s old. The price at checkout must be exact. **Numbers**: 20,000 page views per second at peak, 1 million products.

```graph
node User 0 0 user
node CDN 1 0 store
node App and local cache 2 0
node Redis 3 0 store
node Database 3 1 store
node Change log 2 1 queue
User -> CDN: page, 60 s
CDN -> App and local cache: miss
App and local cache -> Redis: product, 10 min
App and local cache -> Database: miss
Database -> Change log
Change log -> Redis: delete
Change log -> CDN: purge tag
```

- **Keys**: CDN with path, language and currency. Redis `product:v3:{id}`.
- **Split by speed of change**: text and images change monthly, stock every minute. Stock gets its own key with a TTL of 10 s, or its own small request from the browser. Otherwise each sale would delete the whole page.
- **Write**: commit, then delete through the change log, then purge the CDN tag `product-42`.
- **Failure**: Redis is gone: limit parallel loads, the CDN serves old pages (`stale-if-error`). Checkout reads the database and tells the customer if the price has changed.

## 2. News feed
**Must be true**: a post may appear some seconds late. Opening the feed must be fast. **Numbers**: 10 million active users, 500 entries each.

- **Store only IDs.** Feed key: `feed:{user}` with the newest 500 post IDs. 10M × 500 × 8 bytes = 40 GB of plain IDs, with overhead more, so a small cluster. The posts themselves are in `post:{id}`, once each, for all readers.
- **Read**: take 20 IDs, then 20 posts with one `MGET` (or a pipeline per shard), load the missing ones, remove deleted ones and those from blocked users.
- **Write**: a new post adds its ID to the feeds of all followers through a queue (**fan-out on write**: one write becomes many, so that reading is cheap), then trims each to 500.
- **Famous accounts**: 30 million followers would mean 30 million writes for one post. Do not copy these. Mix their latest posts in when reading. Their posts are hot keys, so also keep them in a local cache.
- **Failure**: a lost feed is rebuilt from the database: the latest posts of the followed accounts. This is expensive, so limit how many run in parallel, and do not build feeds for users who have not come for 30 days.

## 3. Session store
**Must be true**: a session is checked with each request, and logout works at once. **Numbers**: 5 million sessions, 600 bytes, 30,000 requests per second.

- **Key**: `session:{hash of token}`. The token is random with at least 128 bits. The value holds user ID, roles, time of creation.
- **Memory**: 5M × 750 bytes = 3.75 GB, so a node of 6 GB and a replica. Policy `noeviction`: an evicted session is a logged-out user.
- **TTL**: 30 minutes without use (sliding), 12 hours at most. Do not write on every request. Extend only when less than half the time is left. This turns 30,000 writes per second into a small fraction.
- **Log out everywhere**: keep a set of sessions per user, or a number `session_version` for each user that is compared.
- **Is this still a cache?** No, it is the source of truth with a short life. So AOF `everysec`, a replica, and failover. If all is lost, everyone logs in again. Can the login service stand that? This question is part of the answer.

## 4. Leaderboard
**Must be true**: the rank is current within seconds. **Numbers**: 10 million players, 5,000 score updates per second.

A sorted set keeps members ordered by score:

```bash
ZADD   board:2026-w52 4200 player:42      # O(log n)
ZREVRANGE board:2026-w52 0 9 WITHSCORES   # top ten
ZREVRANK  board:2026-w52 player:42        # my rank, starts at 0
```

- Since Redis 6.2 the documentation prefers `ZRANGE board:2026-w52 0 9 REV WITHSCORES` for the first query. The old form still works.
- In SQL, a rank means counting all better players, slow at 10 million. The skip list stores distances, so a rank is O(log n): some dozens of steps, not millions.
- **Memory**: about 100 bytes per player, 1 GB.
- **Each week its own key**, with a TTL of some weeks. No reset job needed.
- **Equal scores** are ordered by name of the member. If the earlier one should win, add a fraction to the score that gets **smaller** as time passes, for example (seconds left in the week) / 604,800, which stays below 1 after the first second. Scores are doubles with about 15 to 16 exact digits, so very large scores leave no room for the fraction.
- **Sharding** is hard: a rank needs all players. Split by region or league, where a separate board makes sense for the game too.
- **Truth**: scores are also in the database, and the set can be rebuilt. Cheating is checked before `ZADD`.

## 5. Rate limit counter
**Must be true**: 100 requests per minute for each user, equal on all servers. Slightly inexact is fine.

A fixed window allows 100 at 10:00:59 and 100 more at 10:01:00. The **sliding window counter** is a cheap improvement. It weighs the last window by the part that still counts:

```
estimate = last window x (1 - part of this window that has passed) + this window
last window 80, this window 30, 15 of 60 seconds passed:
80 x 0.75 + 30 = 90    -> allowed, limit 100
```

- **Keys**: `rl:{user}:{minute}`, TTL two minutes. `INCR` and `EXPIRE` in one script.
- **Eviction** would give the user a new limit too early. Separate instance or `noeviction`.
- **Hot key**: an attacker sends 200,000 requests per second under one name. A local counter in each server blocks obvious cases before Redis is asked.
- **Redis is down**: let requests pass (**fail open**) for a normal API, refuse (**fail closed**) for login attempts. Decide this before it happens.

## 6. Configuration and feature flags
**Must be true**: read many times in each request, a change is visible within 10 s, and it works when everything else is broken.

- Local memory only. Even 1 ms of Redis, 50 times per request, would be too slow.
- A background thread asks every 5 s for the version number, and loads all values if it changed. A push message makes it faster, but the asking stays as a safety net.
- Replace the whole set by changing **one reference**, so that no request sees half old and half new values.
- **Failure**: keep the last good set, also as a file on disk for the next start. Default values are in the code. Never empty the cache because the source does not answer.
- **Danger**: a wrong value reaches all servers in seconds. Check the format and roll out in steps.

## Decision guide
```tree
Is the origin too slow or too busy, measured?
  No | no cache
  Yes | can an index or a better query fix it?
    Yes | do that first
    No | may the value be some seconds old?
      No | read the source of truth, from the primary and not from a replica
      Yes | is it the same for all users?
        Yes, and it goes over HTTP | CDN, with key and purge
        Yes, small and very hot | local cache with a short TTL
        No, or it needs rights | Redis with the user or tenant in the key
```

| Question | Usual answer |
|---|---|
| Strategy? | Cache-aside, delete after commit |
| TTL? | The oldest value that the business accepts, with jitter. Check the load it causes |
| Eviction? | `allkeys-lru` or `allkeys-lfu`. `noeviction` if losing a key does harm |
| Stampede? | Single flight plus old value |
| Consistency? | TTL first. CDC if a lost delete is not acceptable |
| Failure? | Short timeout, limited loads, old value, off switch |
| Key? | `type:version:{tenant or user}:id` |

## How to present it in an interview
Seven sentences are enough:

1. **Why**: "Reads are 50 to 1, and the database can do a fifth of the peak."
2. **What and where**: "Products in Redis, the public page also at the CDN."
3. **Key and TTL**: "`product:v3:42`, ten minutes with jitter."
4. **Reading and writing**: "Cache-aside, delete after commit."
5. **How old**: "Up to a minute at the CDN. Checkout reads the database."
6. **Danger**: "The top product at 8,000 per second gets single flight and a local copy."
7. **Failure**: "Without Redis we limit loads to what the database can do and serve old pages."

```real
Where: A small shop with 200 orders per day and 50 requests per second. A new developer proposes Redis, a CDN and a change log.
Problem: The product page takes 900 ms, and everyone agrees that a cache is needed. A look at the query shows a full scan of the orders table for "often bought together".
Fix: An index and a table that is calculated each night bring the page to 40 ms. No cache is added. One system fewer can fail.
Problem: Two years later there are 3,000 requests per second on sale days, and now the database really is at its limit.
Fix: First the CDN for product pages with 60 s and a purge, which removes most of the reads with little code. Redis follows only for the baskets and the sessions, with a replica.
```

@@lesson Mock interview: a cache under pressure
Answer aloud before you read. The interviewer takes one sentence of your answer and pulls on it.

## Chain 1: do you need it?
**Our product service is slow. Would you add Redis?**
Not before I know why it is slow. I look at the slowest queries and at how often the same data is read. If an index brings 400 ms down to 5 ms, a cache would only hide the problem.

**The queries are fine. There are 10,000 reads per second and the database can do 2,000.**
Then a cache makes sense, if the reads repeat. I check how uneven the popularity is. For 95% hits, 500 reads per second remain.

**You get 90% and not 95%. Does it matter?**
Yes. Misses go from 5% to 10%, so 1,000 instead of 500. For the database this is double, although users hardly notice a difference in the average.

**What happens to your slowest requests?**
They stay slow, even 1 ms slower, since the failed lookup comes first. If p99 is the problem, I must make the miss faster.

A weak answer: "Redis is in memory, so everything gets faster."

## Chain 2: old data
**A customer changed their address and still sees the old one. Why?**
I go through the layers: browser, CDN, local cache, Redis, replica. For one user with private data, I suspect a lost delete or a read from a replica that was behind.

**Your code deletes the key right after the update. How can it still be wrong?**
If the delete runs inside the transaction, a reader can load the old row before the commit and store it again. Or a reader had read the old row earlier and stores it after my delete.

**How do you fix the second one?**
A version: the cache refuses a value that is older than the last known version. Or a lease: the fill needs a token that the delete has cancelled. For an address I would say that a TTL of five minutes plus reading from the primary after the user's own change is enough.

**Can you guarantee that the cache is always right?**
No. The two systems have no common transaction. I can make errors rare and short, measure them, and keep the decisions that matter on the database.

A weak answer: "I update the cache and the database at the same time."

## Chain 3: the peak
**One key gets 5,000 requests per second. It takes 400 ms to build. It expires. What happens?**
About 5,000 × 0.4 = 2,000 requests miss before the first result is there, and all run the same query. The database slows down, so it becomes more.

**And your solution?**
Inside each process only one request loads. Over all servers, one takes a short lock, and the others return the old value, which I keep longer than its soft expiry.

**The process with the lock dies.**
The lock has an expiry of a few seconds, and then the next request takes over. Users see the old value until then.

**It does not die but is only slow. Now two hold the lock.**
Then the value is built twice, which is harmless here. I release with a random token, so the slow one does not delete the other's lock. If it were a payment, I would not rely on this lock, but on a condition in the database.

A weak answer: "I set a longer TTL." Then the same thing happens less often, with the same size.

## Chain 4: Redis is gone
**The Redis node dies at the evening peak. What do users see?**
With a timeout of 50 ms and a circuit breaker, the app skips Redis. 10,000 reads would go to a database for 2,000. So a limit lets only a safe number through. The others get old data from the local cache or a short page.

**After 30 seconds a new, empty node is there. Are we fine?**
Not automatically. If queries time out, nothing is stored, and the cache stays empty. That is why the limit matters: the loads that are allowed must finish. Then the hit ratio climbs, and I raise the limit in steps.

**Why not simply more replicas?**
I do want a replica, and it makes this rarer. But it does not help against a wrong release that changes all keys, or against someone who deletes everything. The empty cache must be survivable.

**Would your app even start without Redis?**
It should. I would test it in CI, since such dependencies enter unnoticed.

A weak answer: "Redis Cluster is highly available, so that does not happen."

## Chain 5: inside Redis
**Redis uses one thread for commands. How can it be so fast?**
The work per command is tiny, about a microsecond, and in memory. One thread needs no locks. The event loop serves thousands of connections, and most of the time goes into network calls, which I/O threads can take over.

**All requests stop for two seconds every hour. Ideas?**
A slow command such as `KEYS`, the deletion of a huge key, or the fork for a snapshot on a large instance. I look at `SLOWLOG`, then `latest_fork_usec`, then `--bigkeys`.

**Memory is full. What happens now?**
It depends on the policy. With `noeviction`, writes fail. With `allkeys-lru`, it takes a few random keys and removes the one that was unused for the longest time. If my job queue is in the same instance, it can disappear without an error, so I separate them.

**You have three nodes and one is at 100%.**
Probably a hot key, or a hash tag that puts too much into one slot. A new node does not help. I put a short local cache in front, or make copies of the key.

A weak answer: "I add more nodes."

## Chain 6: private data
**Marketing wants the CDN to cache everything. Do you agree?**
For public pages yes. For pages of logged-in users no, unless I separate the personal part.

**How do you make sure that nobody makes a mistake?**
Private pages send `private, no-store`, and the CDN must obey the origin. It stores only paths on a list. A test loads each cached path as user A and as user B and looks for A's name.

**An attacker calls `/account/x.css`. What is the idea?**
Web cache deception. The app ignores the end and shows the account, and the CDN stores it as a static file. My app must answer 404 for unknown paths, and the CDN must not decide by the file ending.

**And in Redis, where could one customer see another one's data?**
If the tenant is missing in the key. Keys are built by one function that takes the tenant from the session, and the value contains the owner, which is checked after reading.

A weak answer: "We use HTTPS, so the cache is safe."

@@quiz
? The hit ratio of a cache falls from 98% to 94%. What happens to the number of reads that reach the database?
- It rises by 4%
- It doubles
+ It triples
- It stays the same, because the average latency hardly changes
! Misses go from 2% to 6% of all requests, which is three times as many.

? A cache lookup takes 1 ms and the database 20 ms. What is the average read time at a hit ratio of 90%, if the cache is always asked first?
- 1.9 ms
+ 3 ms
- 2 ms
- 11 ms
! Every request pays 1 ms, and 10% also pay 20 ms: 1 + 0.1 × 20 = 3 ms.

? With a hit ratio of 95%, what does the p99 latency show?
- The time of a typical hit
- The average of hits and misses
- Nothing useful, because p99 ignores the cache
+ The time of a miss
! The slowest 5% of requests are the misses, so the 99th percentile lies among them.

? What is the difference between expiry and eviction?
+ Expiry removes a value because it is too old, eviction removes one to make room
- Expiry happens in shared caches such as Redis, eviction happens only in the browser
- Expiry is done by the application, eviction by the database
- They are two words for the same event
! They have different causes and different fixes: TTL for the first, memory for the second.

? Redis keeps a value up to 300 s, each process copies it for 10 s, and the HTTP response has `max-age=60`. How old can the data on a screen be?
- 60 s, because the browser decides
- 300 s, because the largest value counts
+ About 370 s
- 10 s, because the process cache is the last one
! The application layers do not know the age of what they copy, so the times add up.

? After you add a CDN, the hit ratio of Redis falls. The database load has also fallen. What is the most likely reason?
- Redis has too little memory
+ The CDN now answers the popular requests, so Redis sees mostly rare ones
- The CDN deletes keys in Redis each time it stores a new page of the shop
- The TTL in Redis is shorter than at the CDN
! Each layer sees only the misses of the layer in front of it. Judge the chain by the load on the origin.

? A response has `Cache-Control: no-cache`. What may a browser do?
- Not store it at all
- Use it for a guessed time
- Store it only if there is no `ETag`
+ Store it, but ask the server before each use
! `no-cache` means "revalidate before use". `no-store` forbids storing.

? A CDN copy arrives with `max-age=60` and `Age: 45`. How long may the browser use it without asking?
+ About 15 seconds
- 60 seconds
- 105 seconds
- It must ask at once
! The time already spent in the CDN counts. HTTP passes this on in the `Age` header.

? What does a 304 answer save?
- The database query, in every case
- The round trip between the browser and the server
+ The transfer of the body
- The connection setup
! The server is still asked. Whether it saves work there depends on how cheaply it can check the tag.

? Which response header would nearly destroy the hit ratio of a shared cache?
- `Vary: Accept-Encoding`
+ `Vary: Cookie`
- `ETag: "v7"`
- `Age: 10`
! Almost every user has different cookies, so almost every request would get its own entry.

? A newsletter has links with a different `utm_id` for each reader. The CDN hit ratio is near zero. What is the best fix?
- A longer `max-age`
- Purging the page from all edge locations more often
- Sending `Vary: *`
+ Removing unknown parameters from the cache key
! Each unique URL is a new key. The page does not depend on the parameter, so it does not belong into the key.

? What is an unkeyed input in web cache poisoning?
+ A part of the request that changes the response but is not in the cache key
- A key that was stored without a TTL and stays there for ever
- A request without a cookie
- A password that was stored in the cache
! The attacker uses it to change the page, and the cache then gives this page to others under the normal key.

? An attacker sends a victim the link `/account/x.css`. What do they hope for?
- That the style sheet contains the password
- That the server crashes on an unknown path and shows its configuration in the error
+ That the app returns the account page and the CDN stores it as a static file
- That the browser runs the file as a script
! This is web cache deception. The attacker then opens the same URL and reads the stored page.

? You delete a cache key before the database transaction commits. What can go wrong?
- Nothing, the order does not matter
+ A reader loads the old row and stores it again before the commit
- The database refuses the commit, because the row and the cache differ
- The key is deleted twice
! Until the commit, others still read the old row. Delete after the commit.

? Why is a key usually deleted after a write, instead of set to the new value?
- Deleting is much faster than setting
- Redis cannot overwrite a value that still has time left on its TTL
- The database does it automatically
+ Two parallel writers could set their values in the wrong order
! Deletes give the same result in every order. Also, many written values are never read.

? Which failure can a delete after commit NOT protect against?
+ The process crashes between commit and delete
- A reader loads the old row while the transaction is still open
- Two writers change the same row one after the other
- A cache entry reaches its TTL
! The delete is then lost. A TTL limits the damage, and change data capture closes the gap.

? What does a lease in a cache do?
- It reserves extra memory for hot keys, so that they are never evicted
- It locks the row in the database
+ It accepts a fill only if the token given at the miss is still valid
- It extends the TTL on each read
! A delete cancels the token, so an old value that arrives late is refused.

? In write-behind, the cache crashes before the flush. What is lost?
- Nothing, because the database always gets the write first
+ Writes that were already confirmed to the user
- Only reads that were running
- The complete database
! The client got OK when only the cache had the value.

? A replica is 300 ms behind. A hot key is deleted after an update, and readers use the replica. What is likely?
- The replica refuses the read
- The replica notices the delete and sends its new value to the cache
- Readers wait 300 ms
+ The old value is loaded and stays for a full TTL
! The short lag turns into a long error, because the cache preserves what it was given.

? A job reads items 1 to 5 in a loop. The LRU cache has room for 4. What is the hit ratio?
+ 0%
- 20%
- 75%
- 80%
! LRU always evicts exactly the item that is needed next.

? What makes a policy scan resistant?
- It evicts items at random, so that a scan can never predict what is removed next
- It reads the disk in order
+ An item seen only once cannot push out items that were used often
- It has no size limit
! W-TinyLFU compares frequencies at the entrance, ARC keeps a separate list for items seen once.

? Why do many fast caches avoid true LRU?
- It needs O(n) time for each hit, because the list must be searched
+ Each read must change a shared list and therefore needs a lock
- It cannot be built with a hash map
- It gives a worse hit ratio than FIFO
! CLOCK and SIEVE set only one bit on a hit.

? A key gets 3,000 requests per second and takes 200 ms to rebuild. It expires without any defence. About how many queries start?
- 1
- 15
- 3,000
+ 600
! Requests per second × rebuild time = 3,000 × 0.2.

? Why does a cache lock contain a random token?
+ So that a slow owner cannot delete the lock of the next one
- So that the lock never expires
- So that Redis can encrypt it
- So that two processes can share the lock and rebuild half of the value each
! Release compares the token and deletes only if it still matches.

? What does probabilistic early refresh (XFetch) do?
- It refreshes all keys in the background, at random times during the night, by a scheduled job
- It gives every key a random TTL
+ Each request may refresh the value early, with a chance that rises towards the expiry
- It returns a random old version
! No lock is needed, and one request usually refreshes before the others miss.

? Attackers ask for product IDs that do not exist. Cache-aside does not help. Why?
- The keys are too long
+ Nothing is found, so nothing is stored, and each request reaches the database
- The TTL of such keys is too short, so they expire before the next request can use them
- Redis refuses unknown keys
! This is cache penetration. Store "not found" for a short time, or use a Bloom filter.

? A Bloom filter says "maybe present" for a key. What do you know?
- The key exists
- The key does not exist
- The key was added once and then removed again from the set
+ The key may exist, or its bits were set by other keys
! Only the answer "not present" is certain.

? 100,000 keys get the same TTL in a nightly import. What is the simplest protection against an avalanche?
+ A small random part in each TTL
- A second Redis node
- A larger connection pool
- An LFU policy
! Jitter spreads the expiries over minutes, so the database gets a steady flow.

? One key gets 150,000 reads per second and its node is at the limit. What helps?
- Doubling the number of nodes, so that the key is spread over more machines
- A longer key name
+ A copy in the memory of each process for one second
- `volatile-ttl` as the eviction policy
! A key lives on one node, no matter how many nodes there are.

? A cache node restarted an hour ago and is healthy, but the database is still overloaded and the cache is still empty. What is this?
- A split brain
+ A metastable failure
- A false positive
- A normal cold start that needs more time
! Queries time out before they can fill the cache, so the overload keeps itself alive. The load must be reduced.

? What is the danger of `KEYS user:*` in production?
- It deletes the keys
- It returns keys of other databases
- It is slow, but only for the client that calls it
+ All other clients wait while it runs
! Commands run one after another on one thread. Use `SCAN`.

? What does pipelining save?
+ Waiting for a round trip after each command
- Memory for each key
- The need for a TTL
- Disk space for the AOF
! It is not a transaction. Other clients' commands may run between those of a pipeline.

? In a `MULTI` block, the second of three commands fails while running. What happens?
- All three are undone
- The third is skipped
+ The first and the third are still executed
- Redis repeats the block
! Redis has no rollback. Only errors found while queueing refuse the whole block.

? A hash with 400 small fields gets one field with a value of 200 bytes. What happens in Redis with default settings?
- The value is cut to 64 bytes
+ The whole hash changes to a hash table and may need much more memory
- Only this field is stored in a separate block, and the rest stays compact
- Redis returns an error
! The compact listpack form is allowed only while all values are at most 64 bytes.

? Memory is full, the policy is `volatile-lru`, and no key has a TTL. What does the next `SET` of a new key do?
- It evicts the least recently used key of all
- It evicts a random key
- It waits until memory is free
+ It fails with an error
! `volatile` policies look only at keys with a TTL. Without any, they behave like `noeviction`.

? Why does Redis need extra memory during an RDB snapshot?
+ Pages that change while the child writes are copied
- The file is first built completely in memory
- All keys are locked in a second table
- Each client gets its own buffer for the snapshot
! `fork` shares pages with copy-on-write. More writes during the snapshot mean more copies.

? Two keys must be used in one `MGET` in Redis Cluster. Which pair works?
- `user:42` and `cart:42`
- `{user}:42` and `{cart}:42`
+ `user:{42}` and `cart:{42}`
- `user:42:a` and `user:42:b`
! Only the text inside the first braces is hashed, so both keys get the same slot.

? What does an `ASK` answer in Redis Cluster mean?
- The key does not exist
+ Try the other node for this one request, and do not change the slot map
- The slot has moved for good, so update the map and send all later requests there
- The client must log in first
! The slot is being moved. `MOVED` is the permanent form.

? What does a fencing token add to a lock?
- It makes the lock faster
- It extends the lock automatically while the owner is working
- It hides the lock from other clients
+ The storage can refuse a write from an old owner
! The number always grows. The storage remembers the highest one and rejects smaller ones.

? A Python service runs 8 worker processes and uses `functools.lru_cache`. An admin request calls `cache_clear()`. What happens?
+ Only the worker that handled the request clears its cache
- All workers clear their caches, because they share the memory of the parent
- The function is removed from memory
- Nothing, because `cache_clear` works only at start
! Each process has its own memory and its own copy.

? A Spring method with `@Cacheable` is called from another method of the same class. Why is nothing cached?
- The cache is full
- The key is null
+ The call does not go through the proxy
- `@Cacheable` works only on static methods of a class
! Spring intercepts calls that come from outside. Move the cached method to another bean.

? What is the special risk of a semantic cache for an LLM?
- It needs a GPU
+ It can return the answer to a different question
- It works only in English
- It forgets answers after 5 minutes
! Similar text can have a different meaning, for example another number or a negation. No error is shown.

@@qa
? {0-1} What is a cache hit, a miss, an expiry and an eviction?
! A **hit** means the value is in the cache and may be used. A **miss** means it is absent or too old, so the source is asked and the result is normally stored. **Expiry** removes a value because its time (TTL) is over. **Eviction** removes a value that was still valid, because space is needed.

I keep the last two apart when I look at graphs. Many expiries point to short TTLs. Many evictions point to too little memory.

? {0-1} Why does a cache that holds only 1% of the data help?
! Because requests are uneven. A few items get most of the reads, often close to a Zipf distribution. For 100,000 items with an exponent of 1, the top 1% gets about 62% of the requests in theory.

Real caches reach less, since they must first learn what is popular and entries expire. If all items are read equally often, a small cache helps very little.

? {0-1} A cache answers in 1 ms, the database in 20 ms, and the hit ratio is 95%. What is the average, and what does the database see?
! Average: 1 + 0.05 × 20 = 2 ms. The database sees 5% of the reads. With 10,000 reads per second that is 500.

If the ratio falls to 90%, the average is 3 ms, but the database load doubles to 1,000. That second number is the one to watch.

? {1-2} Your hit ratio is 97%, but users still complain about slow pages. How is that possible?
! The hit ratio describes the average, and users feel the slow end. If a page makes 30 lookups, the chance that all of them hit is 0.97 to the power of 30, about 40%. So most pages contain at least one miss.

I look at p95 and p99, speed up the query behind the miss, fetch keys in one batch, and check whether the time is really spent in the cache path at all.

? {0-1*} Explain cache-aside and write-through. When do you use which?
! **Cache-aside**: the application asks the cache, reads the database on a miss and fills the cache. On a write it changes the database and deletes the key.

**Write-through**: a write goes to the database and the cache in one operation, so a read after it is a hit.

Cache-aside is the default for read-heavy data. It stores only what is read, and an empty cache is still correct. Write-through fits when items are read directly after writing. It makes writes slower, and the two writes are still not one transaction.

? {1-2} What can you lose with write-behind, and when is it acceptable?
! Every write that was confirmed but not yet flushed. If the cache crashes with a flush interval of 5 s, up to 5 s of writes are gone, although users saw a success.

It is fine for view counts or "last seen". It is not for orders or money. If I need the speed and the safety, I append each change to a durable queue first and process it from there.

? {1-2} Why delete the cache key after a write, instead of updating it?
! Two writers can arrive at the cache in a different order than at the database. Then an older value stays in the cache. Deletes give the same result in any order.

Also, building the cached value may be expensive, and many written items are never read. The exception is a very hot key: a delete would cause a stampede, so I overwrite it, with a version check.

? {1-2} Your code commits, then deletes the key. How can the cache still hold the old value?
! Three ways:

1. A reader missed earlier, read the old row, was slow, and stored it **after** the delete.
2. A reader missed after the delete but read from a **replica** that was behind.
3. The delete never happened, because the process crashed or the cache did not answer.

A TTL limits all three. A lease or a version check solves the first, reading the primary for a moment solves the second, and deletes from the database log solve the third.

? {2-3} How does change data capture help with cache invalidation, and what does it not solve?
! The database writes each committed change to its log. A reader of the log sends it to a consumer that deletes the keys. A crash of the application cannot lose the delete, and manual SQL changes are included too.

It does not remove the race with a slow reader that stores an old value later. It adds a delay, and somebody must maintain the mapping from tables to keys. I often do both: a quick delete in the code and the log as a safe second one.

? {2-3} What is a cache lease?
! A token that the cache gives to a client at a miss. The client must show it when storing the value. A delete in between cancels the token, so an old value that arrives late is refused.

The cache can also limit how often it gives a token per key. The other clients are told to wait or get the old value. So leases stop both stale sets and stampedes. Facebook described this for Memcached in 2013.

? {1-2*} How do you choose a TTL?
! I start with the business question: how old may this be at most? That is the upper limit. Then I check the load: each item is reloaded about once per TTL. 2 million active items with 10 minutes give up to 3,333 loads per second. If the database cannot do that, I need a longer TTL together with explicit deletes.

I add about 10% random jitter, and a shorter TTL for "not found". Even with explicit invalidation I keep a TTL as a safety net.

? {1-2} How would you empty all cached lists of one shop at once, without scanning keys?
! I put a generation number into the keys: `shop:7:g12:list:3`. The number itself is a small key. When the shop changes, I increase it, and all old lists are out of reach. They disappear by TTL or eviction.

The price is one more lookup for the number, which can be fetched in the same script or kept locally for a second, and memory for the old entries.

? {0-1} What is negative caching?
! Storing the answer "this does not exist" for a short time. Without it, each request for a missing item reaches the database, because there is nothing to store.

I use a short TTL such as 30 s, delete the marker when the item is created, and never store an error or timeout as "missing".

? {1-2*} What is a cache stampede, and how do you prevent it?
! A popular entry disappears and many requests rebuild it at the same time. The number of extra queries is about requests per second × rebuild time: 2,000 × 0.3 s = 600.

- **Single flight**: one load per key in each process, the others wait.
- **Serve stale**: keep the old value longer than its soft expiry. One request refreshes, the others return the old one.
- **A short lock** in Redis with expiry and token, for one rebuild over all servers.
- **Early random refresh**, so that the key rarely expires at all.

My default is single flight plus the old value.

? {1-2} Stampede, penetration, avalanche, hot key: what is the difference?
! **Stampede**: one key disappears, and many build it. **Penetration**: keys that exist nowhere are asked, so nothing is ever cached. **Avalanche**: many keys disappear together. **Hot key**: one key has so many hits that its cache node is at its limit.

The fixes differ: single flight, negative caching or a Bloom filter, jitter and limits, and a local cache or copies of the key.

? {2-3} How does a Bloom filter work, and how large is it for 1 million keys?
! It is an array of bits with several hash functions. Adding a key sets its bits. If one of the bits is 0 at a check, the key was certainly never added. If all are 1, it probably was.

For 1 million keys and 1% false positives it needs about 9.6 million bits, 1.2 MB, and 7 hash functions. Keys cannot be removed from the simple form. New items must be added before users ask for them, otherwise the filter hides existing data.

? {2-3} One celebrity profile gets 500,000 reads per second. Your Redis Cluster has 20 nodes. What breaks?
! The key is in one slot, so on one node. That node reaches its CPU or network limit while 19 are idle. All other keys on this node become slow too.

I keep the hottest keys in the memory of each process for 1 or 2 seconds, with single flight. With 200 processes this leaves some hundred reads per second. Alternatives are several copies of the key, or reads from replicas. If the profile is public, the CDN should take most of it before.

? {1-2} What is a big key, and why is it a problem in Redis?
! A value of many megabytes or a collection with millions of elements. Commands on it take long, and since one thread runs all commands, everybody waits. Deleting it blocks as well, unless `UNLINK` or lazy freeing is used. In a cluster it cannot be divided.

I find them with `--bigkeys` and `MEMORY USAGE`, and split them: only the latest 1,000 entries, or parts by hash.

? {1-2*} The whole cache cluster restarts empty at peak time. What happens, and what have you prepared?
! All reads go to the database. If it can carry only a fifth, queries time out, nothing gets stored, and the system stays down even though the cache is healthy again.

Prepared: a limit on parallel loads, old or reduced answers for the rest, short timeouts with a circuit breaker, a local cache for the hottest keys, and restarts one node at a time. To recover, I let in little traffic and raise it as the hit ratio climbs.

? {2-3} What is a metastable failure? Give an example with a cache.
! A failure that keeps itself alive after its cause has gone. Example: a cache node restarts. Misses overload the database, queries time out, and because they time out, the application stores nothing. The cache stays empty, so the overload continues.

Repairing the node does not help. I must break the loop by reducing load. To prevent it, I limit loads, let slow queries finish and store their result, and restrict retries.

? {1-2} Redis does not answer. What should your application do?
! Give up after a few tens of milliseconds, count the failure, and treat it as a miss. After several failures a circuit breaker skips Redis for some seconds.

Then all reads would hit the database, so only a limited number may run at once. The others get an old value, a simple page or a quick error. For sessions or rate limits I decide in advance if a failure means "allow" or "refuse".

? {0-1*} Which data types does Redis have, and what do you use them for?
! - **String**: cached objects, counters
- **Hash**: an object with fields, such as a basket
- **List**: simple queue, latest entries
- **Set**: unique members, tags
- **Sorted set**: leaderboard, time-ordered data
- **Stream**: log with consumer groups

There are also bitmaps and HyperLogLog for compact counting. The type decides the possible commands, so I choose it by the question I need to answer.

? {1-2} Redis runs commands on one thread. Why is it fast, and when is that a problem?
! The data is in memory, one command takes about a microsecond, and no locks are needed. An event loop serves thousands of connections. Most of the time goes into the network, and I/O threads can share that part.

It becomes a problem with one slow command: `KEYS`, reading a huge collection, a long script. Everybody waits. One command thread also cannot use more than one core, so I scale with shards.

? {0-1*} What is pipelining in Redis?
! Sending many commands without waiting for each answer, and then reading all answers together. 100 commands with 0.4 ms per round trip need 40 ms one by one, and under 1 ms in a pipeline.

It is not atomic: commands of other clients can run in between. For that I use `MULTI` or a script. I keep groups to some hundreds of commands, because the replies need memory.

? {1-2*} How do you make several steps atomic in Redis?
! - A single command that does it all: `INCR`, `SET ... NX PX`, `HINCRBY`.
- `MULTI`/`EXEC`: runs a list of commands without interruption, but without rollback, and I cannot use results in between. With `WATCH` it is cancelled if a key has changed.
- A Lua script: can read, decide and write as one unit. It blocks others while it runs, so it must be short.

In a cluster, all keys must be in the same slot.

? {0-1*} How does key expiration work in Redis?
! I set a TTL with `EXPIRE` or `SET key value EX 60`. Redis stores the absolute end time. It removes the key in two ways: when a client touches it (lazy), and by a cycle that runs ten times per second and tests random keys with a TTL (active).

So a client never sees an expired value, but unread keys may use memory a bit longer. A trap: a plain `SET` removes the existing TTL.

? {0-1*} Which eviction policies does Redis have, and which one do you choose?
! `noeviction` refuses writes when memory is full. `allkeys-lru`, `allkeys-lfu` and `allkeys-random` may remove any key. The `volatile-` variants look only at keys with a TTL, and `volatile-ttl` removes the one that ends soonest. Newer versions (8.6) also have `lrm`, least recently modified.

For a cache I take `allkeys-lru`, or `allkeys-lfu` if there are scans. For queues, locks and sessions `noeviction`, in a separate instance.

? {2-3} Is the LRU in Redis exact?
! No. Exact LRU needs a linked list with two pointers per key. Redis stores a 24-bit clock in each object. To evict, it takes 5 random keys, puts the best into a small pool of candidates, and removes the one unused for the longest time.

With 10 samples it is very close to exact LRU, for more CPU. For typical uneven popularity the difference in the hit ratio is small.

? {2-3} After a small release, Redis memory grew by half although the number of keys is the same. What do you check?
! First, whether small collections lost their compact encoding. One field over 64 bytes, or more than 512 fields, turns a hash from a listpack into a hash table. `OBJECT ENCODING` and `MEMORY USAGE` on samples show it.

Then: missing TTLs, larger values, longer key names, a second key format during the rollout, and fragmentation (`mem_fragmentation_ratio`). Also client buffers of slow consumers.

? {0-1*} What is the difference between RDB and AOF?
! **RDB** is a snapshot of all data at intervals. It is compact and loads fast, but a crash loses everything since the last one, possibly minutes. **AOF** logs each write. With the default of one `fsync` per second, a power failure loses about one second.

AOF files are larger and are rewritten from time to time. Both can be on together. For a pure cache I may need neither, and for sessions I use AOF.

? {2-3} What happens in the machine when Redis takes a snapshot of 20 GB?
! Redis calls `fork`. The kernel copies the page tables, about 40 MB here, and Redis stands still for that moment. The child then writes the file, sharing all memory with the parent.

Each page that the parent changes meanwhile is copied first, so memory use grows with the write rate, in the worst case to double. That is why I leave free memory. I also keep transparent huge pages off, as Redis recommends, because on older kernels one small write could copy 2 MB. I check `latest_fork_usec`.

? {1-2} Can Redis lose a write that was confirmed with OK?
! Yes. Replication is asynchronous, so if the primary dies before the replica has the write, it is gone after the failover. With AOF `everysec`, a power failure can also lose the last second.

`WAIT` and `min-replicas-to-write` make it rarer, but not impossible. So important data has its truth in a database.

? {2-3} How does Redis Sentinel decide on a failover, and why do you need three of them?
! A Sentinel that gets no answer marks the primary as subjectively down. If as many as the quorum agree, it is objectively down. Then one Sentinel must be elected leader by a **majority** of all, and it promotes a replica.

With two Sentinels, the loss of one machine also removes the majority, so nothing happens. With three on separate machines, one can fail, and only one side of a network split can act.

? {1-2} How does Redis Cluster know which node has a key?
! It calculates CRC16 of the key modulo 16,384, which gives a slot. Each primary owns some of the slots. The client keeps this map. If it asks the wrong node, it gets `MOVED` with the right address and updates its map. While a slot is being moved, `ASK` sends it to the other node for one request only.

? {1-2} You get a CROSSSLOT error. What does it mean, and how do you fix it?
! A command, transaction or script used keys from different slots. I give related keys a common hash tag, for example `cart:{42}` and `coupons:{42}`. Only the text in the braces is hashed.

The tag must not be too coarse. If all keys of a big customer have the same tag, one node gets all of the load. If the keys have no natural group, I send separate commands in parallel.

? {2-3} Adding a server to your Memcached pool overloaded the database. Why?
! The clients probably used `hash % N`. From 4 to 5 servers, about 80% of the keys get a new place, so most reads miss at once.

With consistent hashing only about one fifth moves. I also add nodes at a quiet time, one after another, and all clients must get the new list together, or a proxy keeps it in one place.

? {1-2*} What is Redis Pub/Sub, and would you use it to invalidate local caches?
! Clients subscribe to a channel, and each published message goes to all that are connected at this moment. Nothing is stored, so a client that is disconnected misses it.

For local caches it works well with two rules: empty the whole local cache after a lost connection, and keep a short TTL as a safety net. I first delete the key in Redis, then publish. For jobs that must not get lost I use a stream or a queue.

? {1-2} When is a local in-process cache better than Redis?
! For small data that is read very often, is equal for all, and may be a few seconds old: flags, exchange rates, the hottest products. A hit costs under a microsecond instead of a network trip.

The price is one copy per process, so different servers show different ages, and a restart empties it. Not for sessions or rights that must be withdrawn at once.

? {1-2} What are the traps of `functools.lru_cache` in a web service?
! - Each worker process has its own cache, and `cache_clear` reaches only one.
- There is no TTL.
- It returns the same object, so a caller can change the cached list.
- On methods it keeps `self` alive.
- Two threads that miss together both run the function.

For values that change I use a cache with a TTL, and Redis if the workers must agree.

? {1-2} `@Cacheable` is on the method, but the method still runs each time. What do you check?
! 1. Is it called from the same class? Then the proxy is skipped.
2. Is the method public, and is caching enabled (`@EnableCaching`)?
3. Does the key contain a parameter that always changes, or an object without `equals` and `hashCode`?
4. Does an `unless` or `condition` prevent storing?
5. Is the TTL extremely short, or does an evict run too often?

A test that calls the bean twice and counts repository calls shows it quickly.

? {1-2} Write the idea of a thread-safe LRU cache with TTL in C++.
! A `std::list` of entries, newest first, and an `unordered_map` from key to list iterator, both behind one `std::mutex`. A hit moves the node to the front with `splice`, without copying. If the entry is expired by `steady_clock`, I erase it and report a miss. When full, I remove the last node and its key from the map.

I return a copy or a `shared_ptr`, never a reference into the list. For many cores I split it into parts with one mutex each.

? {2-3} How do you keep a two-level cache (local plus Redis) consistent?
! Not perfectly, but within a known time. A write commits, deletes the Redis key, then tells all processes, by Pub/Sub or Redis client-side tracking. They drop their copy. Local entries have a TTL of a few seconds in case a message is lost, and after a lost connection the process empties its local cache.

One race remains: an old value that is on its way while the message arrives. A placeholder that is removed by the message prevents storing it.

? {1-2} How do you design the cache key for a CDN?
! Only what changes the response goes in: path, a list of known parameters, language, currency. Tracking parameters are removed, and the rest is sorted and normalised. I multiply the variants to see if the number stays small.

The reverse rule is for safety: what is not in the key must not influence the page. Otherwise one user's version is shown to others.

? {2-3} Product 42 is shown on 300 different pages in the CDN. Its price changes. How do you update them?
! With tags (surrogate keys). Each response names the products it contains in a header, and the CDN keeps an index. After the change, one call purges everything with the tag `product-42`.

Order matters: database commit, then Redis, then the CDN. In the other order the edge fills itself again with old data. As a safety net the pages have a short TTL, and the checkout never trusts the page.

? {2-3} Explain web cache poisoning and web cache deception.
! **Poisoning**: the attacker sends a header that is not in the cache key but changes the page, for example `X-Forwarded-Host`. The changed page is stored and given to everyone.

**Deception**: the attacker makes a victim open `/account/x.css`. The app shows the private account page, the CDN takes it for a static file and stores it, and the attacker fetches it.

Against the first: ignore unneeded headers or add them to the key. Against the second: 404 for unknown paths, `private, no-store`, and a CDN that obeys it.

? {1-2} What does `stale-while-revalidate` do, and where is its limit?
! After the normal lifetime, the cache may use the old copy for the given time and refreshes it in the background. Users do not wait.

If nobody asks during that window, the next request waits as usual. For a shared cache, `s-maxage` or `must-revalidate` forbids stale answers by the standard, so the combination must be tested at the CDN. And I do not use it where an old value does harm.

? {2-3} Is a Redis lock safe enough to protect a payment?
! Not alone. The owner can pause longer than the lock lives and continue afterwards while another one works. After a failover, the lock may also be missing on the new primary.

For the payment I use the database: a unique key per customer and month, or an update from `open` to `paid` with a condition, plus an idempotency key at the provider. The lock may stay as a way to avoid double work.

? {2-3} What is a fencing token?
! A number that grows with each lock that is given out. The client sends it with each write, and the storage refuses a number that is smaller than the highest one it has seen. So an old owner that wakes up late cannot destroy newer data.

The important point is that the **storage** checks it. A client cannot protect itself, since it does not know that it was asleep.

? {2-3} Would you use a semantic cache for a support chatbot?
! Only for general questions, and only with measurement. Similar text can mean something else: 24 and 48 hours, "with" and "without". The user then gets a confident answer to a different question.

I would first order the prompt so that the provider can reuse the prefix, because that cannot change answers. Then exact caching for repeated tasks. If a semantic cache is added, it skips personal data and numbers, separates tenants, and a daily sample measures the rate of wrong hits.

? {1-2} How much memory does a cache for 10 million sessions of 500 bytes need?
! Per entry about 500 + 50 for the key + 100 overhead = 650 bytes. Times 10 million is 6.5 GB. I use only about 65% of a machine, to leave room for fragmentation, buffers and copies during a snapshot, so at least 10 GB, and the same for the replica.

Then I measure with real data using `MEMORY USAGE`, since the overhead depends on version and encoding.

? {1-2} Which metrics do you put on the dashboard of a cache?
! Misses per second and hit ratio by kind of key, load at the database, evictions, memory against the limit, p99 measured **at the client**, connections, and replica lag.

I calculate the hit ratio from differences per minute. The counters since the start are an average over weeks and hide today's problem.

? {1-2} How do you change the format of a cached value without errors during a release?
! I put a version into the key: `product:v3:42` becomes `product:v4:42`. Old and new servers run together for a while, and each reads only its own format.

The new keys start empty, so for a large cache I release in small steps and watch the database. A rollback is easy, because the old entries are still there. Alternatively the new code reads both formats.

@@sources
- RFC 9111: HTTP Caching | https://www.rfc-editor.org/rfc/rfc9111.html
- RFC 5861: stale-while-revalidate and stale-if-error | https://www.rfc-editor.org/rfc/rfc5861.html
- web.dev: Back/forward cache | https://web.dev/articles/bfcache
- Cloudflare: Default cache behavior | https://developers.cloudflare.com/cache/concepts/default-cache-behavior/
- Cloudflare: Origin Cache-Control | https://developers.cloudflare.com/cache/concepts/cache-control/
- Fastly: Working with surrogate keys | https://www.fastly.com/documentation/guides/full-site-delivery/purging/working-with-surrogate-keys/
- PortSwigger: Web cache poisoning | https://portswigger.net/web-security/web-cache-poisoning
- PortSwigger: Web cache deception | https://portswigger.net/web-security/web-cache-deception
- Scaling Memcache at Facebook (NSDI 2013) | https://www.usenix.org/system/files/conference/nsdi13/nsdi13-final170_update.pdf
- Meta: Cache made consistent (2022) | https://engineering.fb.com/2022/06/08/core-infra/cache-made-consistent/
- A large scale analysis of in-memory cache clusters at Twitter (OSDI 2020) | https://files.usenix.org/s3fs-public/cdn/osdi20-yang.pdf
- Metastable Failures in the Wild (OSDI 2022) | https://www.usenix.org/system/files/osdi22-huang-lexiang.pdf
- Optimal Probabilistic Cache Stampede Prevention (VLDB 2015) | https://www.vldb.org/pvldb/vol8/p886-vattani.pdf
- Cloudflare: Sometimes I cache (lock-free probabilistic caching) | https://blog.cloudflare.com/sometimes-i-cache/
- TinyLFU: A Highly Efficient Cache Admission Policy | https://arxiv.org/pdf/1512.00727
- Caffeine wiki: Efficiency | https://github.com/ben-manes/caffeine/wiki/Efficiency
- SIEVE is simpler than LRU | https://cachemon.github.io/SIEVE-website/blog/2023/12/17/sieve-is-simpler-than-lru/
- ARC: A Self-Tuning, Low Overhead Replacement Cache (FAST 2003) | https://www.usenix.org/legacy/events/fast03/tech/full_papers/megiddo/megiddo.pdf
- Redis: Key eviction | https://redis.io/docs/latest/develop/reference/eviction/
- Redis: EXPIRE | https://redis.io/docs/latest/commands/expire/
- Redis: Transactions | https://redis.io/docs/latest/develop/using-commands/transactions/
- Redis: Memory optimization | https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/memory-optimization/
- Redis: Persistence | https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/
- Redis: Replication | https://redis.io/docs/latest/operate/oss_and_stack/management/replication/
- Redis: Sentinel | https://redis.io/docs/latest/operate/oss_and_stack/management/sentinel/
- Redis: Cluster specification | https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/
- Redis: Client-side caching | https://redis.io/docs/latest/develop/reference/client-side-caching/
- Redis: Distributed locks | https://redis.io/docs/latest/develop/clients/patterns/distributed-locks/
- Martin Kleppmann: How to do distributed locking | https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html
- Salvatore Sanfilippo: Is Redlock safe? | https://antirez.com/news/101
- Redis 8.0.0 source: redis.conf | https://raw.githubusercontent.com/redis/redis/8.0.0/redis.conf
- Redis 8.0.0 source: expire.c | https://raw.githubusercontent.com/redis/redis/8.0.0/src/expire.c
- Redis 8.0.0 source: evict.c | https://raw.githubusercontent.com/redis/redis/8.0.0/src/evict.c
- Redis 8.0.0 source: dict.c | https://raw.githubusercontent.com/redis/redis/8.0.0/src/dict.c
- Redis: Licences | https://redis.io/legal/licenses/
- Valkey: History | https://valkey.io/topics/history/
- Valkey: Unlock one million RPS | https://valkey.io/blog/unlock-one-million-rps/
- Memcached: The modern LRU | https://memcached.org/blog/modern-lru/
- Memcached: Thread model | https://raw.githubusercontent.com/memcached/memcached/master/doc/threads.txt
- Python: functools | https://docs.python.org/3/library/functools.html
- Spring: Declarative annotation-based caching | https://docs.spring.io/spring-framework/reference/integration/cache/annotations.html
- Claude API: Prompt caching | https://platform.claude.com/docs/en/build-with-claude/prompt-caching
- Stack Overflow: How we do app caching (2019) | https://nickcraver.com/blog/2019/08/06/stack-overflow-how-we-do-app-caching/
- Slack: Incident on 2-22-22 | https://slack.engineering/slacks-incident-on-2-22-22/
- GitHub: January 28th incident report (2016) | https://blog.github.com/news-insights/company-news/january-28th-incident-report/
- GitHub: Sharded, replicated rate limiter in Redis | https://blog.github.com/engineering/infrastructure/how-we-scaled-github-api-sharded-replicated-rate-limiter-redis/
- Twilio: Billing incident post-mortem (2013) | https://www.twilio.com/en-us/blog/company/communications/billing-incident-post-mortem-breakdown-analysis-and-root-cause-html
- Redis interview questions (Devinterview) | https://github.com/Devinterview-io/redis-interview-questions
- Redis interview questions (Guru99) | https://www.guru99.com/redis-interview-questions.html
- Redis interview questions (OneUptime) | https://oneuptime.com/blog/post/2026-03-31-redis-interview-questions-backend-developers/view
- Caching concept for interviews (Design Gurus) | https://www.designgurus.io/system-design-interview/concepts/caching
- Caching patterns cheat sheet (TechInterview) | https://www.techinterview.org/post/3233476816/caching-patterns-system-design-interview-cheat-sheet/
