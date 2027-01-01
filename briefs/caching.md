@@ 0 | Why caching works, in numbers
Simple: Many people ask for the same few things again and again. Fetching the answer from the slow source each time is a waste. A cache is a small, fast store that keeps copies of these answers. Even a small one can serve most requests, because a few items are far more popular than the rest.
Like: The reception desk of a hotel
- users > circle-help | Most guests ask the same few questions. | A few items get most of the requests
- user > phone > building | For the first guest, the clerk must call the office. That takes time. | Miss: ask the slow source
- user > sticky-note* | The clerk writes the answer on a note. The next guests get it at once. | Hit: answer from the cache
Breaks: A guest with a rare question waits a little longer than before, because the clerk looks through the notes first. A cache does not make the slowest requests faster.
Remember:
- Watch the misses, not the hits. From 99% to 97% hits sounds small, but the load on the database triples.
- Expiry removes a copy because it is too old. Eviction removes one to make room.
- Ask early: does the database survive when the cache is empty? If not, the cache is no longer optional.
Quiz: 0, 2, 3
@@ 1 | One request through every cache layer
Simple: Between your screen and the database there can be many caches, one behind the other. The closer one is to you, the faster it answers. Your browser keeps copies only for you, others serve many people. Each layer passes on only what it does not have, so very few requests reach the database.
Like: The way of milk to your kitchen
- refrigerator* > milk | Milk in your own fridge is fastest, but only for you. | Browser cache: one user, no network
- store > milk | The corner shop serves the whole street. | CDN: a server near many users
- warehouse > milk | The warehouse serves all shops of the region. | Redis: a cache in memory, shared by all your servers
- factory~ > milk | Only what is missing everywhere comes from the dairy. | Database: the original data
Breaks: Milk has a date on the bottle. Copies in your own layers carry no such date, so their ages add up without anyone noticing.
Remember:
- Put a cache as close to the user as the data allows, but never share private data.
- Each layer sees only what the one before it missed. Judge the whole chain by the load on the database.
- After a change, empty the cache next to the database first and the one next to the user last, or an old copy comes back.
Quiz: 4, 5
@@ 2 | HTTP caching from the inside
Simple: A browser wants to use a stored page again without loading it twice. The server tells it in a short header how long the copy is good. After that time, the browser asks: "Is my version still right?" If yes, the page itself does not have to be sent again.
Like: A printed bus timetable
- file-text*=valid | The paper says how long it is valid. Until then you use it and ask nobody. | max-age: the copy is fresh
- file-text~ > phone | The time is over. You call and name the version on your paper. | Stale: ask again, with the version tag (ETag)
- phone > file-text* | "Still right." You keep your paper for another period. | 304 Not Modified: the page itself (the body) is not sent
- mail > file-text*=new | Or: "It has changed." You get a new one. | 200 with a new body and a new tag
Remember:
- no-cache means store it, but ask before each use. no-store means do not keep it at all.
- Time spent in a CDN counts too. The Age header tells the browser how old the copy already is.
- Send a caching header with every response. Without one, the browser may guess how long to keep it.
Quiz: 6, 7, 8
@@ 3 | CDN caches: keys, purging and private data
Simple: A CDN keeps copies of your pages on servers in many cities. It finds each copy by a label, called the cache key. If the label holds too much, nobody shares a copy. If it holds too little, one person can get the page of another.
Like: A canteen with ready lunch boxes
- tag!=for_Tom box box! | The label names each guest. The same meal is cooked again for everyone. | Too much in the key: tracking codes from the URL
- tag!=noodles > user-x | The label does not say "with nuts". A guest with an allergy gets the wrong box. | Too little in the key: language or currency is missing
- tag*=tomato > trash-2 | The tomatoes were bad. All boxes with this sticker are removed at once. | Purge by tag: remove every page that shows an item
Remember:
- What is not in the key must not change the page. Otherwise strangers see the wrong version.
- Remove tracking parameters from the key, or every click from a newsletter is a miss.
- Mark private pages "private, no-store", and answer 404 for unknown paths such as /account/x.css.
Quiz: 10, 11, 12
@@ 4 | Read and write strategies, step by step
Simple: With a cache, the same value is stored in two places. Somebody must decide who fills the cache, which place is written first, and what happens if the program stops in the middle. Each strategy gives a different answer, and each one has its own risk.
Like: The score at a school match
- book* > eraser=board | The point goes into the official book, and the board is wiped. Who needs it copies it again. | Cache-aside: save, then delete the copy
- book* clipboard*=board | The point goes into the book and on the board before play goes on. | Write-through: both, in the same request
- clipboard* > book~=later | Points go only on the board. The book is filled in the break. | Write-behind: the database is written later
- droplet > clipboard!=board | It rains before the break. The board is empty, and the points are gone. | The cache crashes before the data is saved
Remember:
- Cache-aside with a delete after each write and an end time (TTL) is the normal choice.
- Write-behind can lose writes that the user already saw as done. Use it for view counts, never for money.
- Large imports should go around the cache, or they push out the popular items.
Quiz: 17
@@ 5 | Races between cache and database
Simple: A cache is a quick copy of what the database knows. Updating both takes two steps, and other requests can slip in between. Then the copy can keep an old value for minutes. You cannot avoid this completely, but you can make it rare and short.
Like: A price list and a sticky note on the shelf
- user > book-open=100 | The shelf has no note yet. A helper looks up the price in the big book: 100. Then the phone rings. | A miss. A slow reader now holds the old value
- pencil > book-open*=120 | Meanwhile the boss writes 120 in the book and looks for an old note on the shelf. There is none. | The writer saves, then deletes the cache key, but nothing is there yet
- user > sticky-note!=100 | The helper comes back and puts up a note with 100. Now the shelf is wrong. | The late reader fills the cache with the old value
Breaks: A helper may see the new price the next time the book is open. A cache never looks again by itself, so each note needs an end time (TTL).
Remember:
- Delete the cache key after the database commit, the moment when the change is final, and never before.
- Give every key a TTL, so that each mistake ends by itself.
- Each fix closes some gaps and leaves others. Name the gap that remains.
Quiz: 13, 14, 15
@@ 6 | Eviction policies: what to throw away
Simple: A cache has limited space. When it is full and something new arrives, an old item must leave. Nobody knows what will be needed next, so each rule guesses from the past. A bad guess throws out exactly the things that people ask for.
Like: A small wardrobe
- shirt* > archive!=full | You buy a shirt, but the wardrobe is full. Something must go. | The cache is full: eviction
- shirt~ > gift | You give away what you have not worn for the longest time. | LRU: remove the least recently used
- ghost > shirt! | You try many costumes once. By this rule, your daily shirts are gone. | A scan pushes out the popular items
- shirt*=30_times | You count how often you wear things. A costume worn once cannot win. | Policies that look at how often an item is used
Remember:
- LRU is a good start, but one job that reads everything once can empty it of useful items.
- If a loop needs a little more than the cache can hold, LRU can fall to 0% hits.
- More memory, better keys and longer lifetimes usually bring more than a cleverer policy.
Quiz: 19, 20, 21
@@ 7 | The stampede, and four ways to stop it
Simple: A popular answer disappears from the cache. In the same moment, hundreds of requests notice that it is missing, and all start the same slow work. The database gets slower, and even more requests arrive. The cure is to let one request do the work for all.
Like: The empty coffee pot in the office
- coffee! > users | The pot is empty. Everybody runs to the kitchen, and all want to make coffee. | A popular key ends, and all requests rebuild it
- user* > coffee users~ | New rule: one person makes coffee, the others wait. | Single flight: one load, shared by all
- users > coffee~=old | Or keep the old coffee until the new pot is ready. Then nobody has to wait. | Serve the old value during the rebuild
Remember:
- Extra queries = requests per second for the key × time to rebuild it. Calculate it for your hottest key.
- One load per process, plus the old value for everyone else, is a good default.
- A lock needs an end time and a random token. Otherwise it can stay for ever, or a slow owner deletes the lock of the next one.
Quiz: 22, 23, 24
@@ 8 | Missing keys, avalanches, hot keys and big keys
Simple: A healthy cache can still cause trouble in four ways. People ask for things that do not exist. Many copies end at the same moment. Everybody wants the same item. Or one item is huge. The names sound alike, but each problem needs its own cure.
Like: A bad day at the post office
- user > package! | Someone keeps asking for a parcel that does not exist. Each time the clerk searches everywhere. | Penetration: the key exists nowhere
- ticket! ticket! ticket! | All yearly passes end on the same day, and everybody comes to renew. | Avalanche: many keys expire together
- users > store* | Everybody stands at window 3. The other windows are empty. | Hot key: one key, so one server (node)
- package package package! | One customer has 500 parcels. All people behind wait. | Big key: one slow command stops all others
Remember:
- Store "not found" for a short time too. But never store an error or a timeout as "not found".
- Add a small random part to each end time (TTL), so that not everything expires together.
- More nodes do not help a hot key. Keep a copy for a second in the memory of each process.
Quiz: 25, 27, 28
@@ 9 | Cold start, cache dependence and metastable failure
Simple: After a while, a system can need its cache to survive. If the cache is suddenly empty, all requests hit the database, which is too weak for them. Requests give up before the answer arrives, so nothing is stored. The cache stays empty, and the system stays down.
Like: When the power comes back after a blackout
- zap! house house | The power is gone for a minute. | The trigger: a cache node restarts empty
- house* house* > zap! | It comes back, and all heaters start at once. The fuse blows again, and again. | Overload: queries time out, and the cache stays empty
- house* house~ house~ | The power company switches on one street after the other. | Let in little traffic, and raise it step by step
Remember:
- Metastable means: the system stays down after the cause is repaired. You must reduce the load until the cache is filled again.
- Limit how many loads may reach the database at once. Give the rest an old value or a fast error.
- Restart cache nodes one at a time, and test that your application starts without the cache.
Quiz: 29
@@ 10 | Redis inside: one command from socket to memory
Simple: Redis is a very fast store that keeps its data in memory. One worker runs all commands, one after the other. So nobody has to wait for a lock, and each command is complete before the next begins. The price: one slow command makes everybody wait.
Like: A pizza stand with one seller
- user > chef-hat* > pizza | Everything is within reach. One guest after the other is served, very quickly. | One thread (one worker), data in memory, no locks
- user* > pizza! users~ | One guest wants to see every pizza of the day. The whole line waits. | KEYS reads every key and stops all clients
- clipboard-list* > pizza pizza | You hand over one list, and do not walk to the stand ten times. | Pipelining: many commands, one trip
Breaks: With a list at a stand, your order is done in one go. In a pipeline, commands of other clients can run in between.
Remember:
- Never use KEYS on a large production system. SCAN walks through the keys in small steps.
- Most of the time goes into the network, so fetch many keys in one trip.
- MULTI runs several commands as one group, but it does not undo the others when one fails.
Quiz: 30, 31, 32
@@ 11 | Redis memory: encodings, rehash, expiry and maxmemory
Simple: In a cache you pay for memory. Redis packs small collections tightly to save space. It removes values whose time is over, but not always at that very second. When memory is full, a rule decides: throw something out, or refuse new data.
Like: Packing one suitcase
- shirt > luggage* | Small, flat things are packed tightly, without gaps. | Compact form for small collections
- footprints!=boots > luggage | You add one pair of boots. Now everything must be packed again, and needs more room. | One value over 64 bytes changes the form of the whole collection
- milk! > trash-2 | Old food goes out when you touch it, or when you check the bag. | Expiry: on access, and by regular checks
- luggage! > scale | The suitcase is full. Something stays at home, or nothing new goes in. | maxmemory: evict a key, or refuse the write
Remember:
- Small values have a large overhead: 110 bytes of data can take about 200 bytes in Redis.
- Keep a job queue and a cache in separate instances, or a full cache can silently delete waiting jobs.
- Use at most 60 to 70% of the machine's memory. Snapshots and buffers need the rest.
Quiz: 33, 34
@@ 12 | Redis persistence, replication and Sentinel
Simple: Redis keeps its data in memory, and memory is empty after a power failure. So it can save pictures of the data, or write down each change. A second server can keep a copy and take over. But the last changes can still be lost.
Like: The blackboard in a classroom
- camera > clipboard=board | Now and then somebody takes a photo of the board. What came later is missing. | RDB: a snapshot of all data
- pencil > notebook-pen* | A pupil writes down every sentence. | AOF: a log of all changes, saved once per second
- clipboard > copy* | The room next door copies the board, a moment later. | Replica: a second copy, slightly behind
- user-x > user* | The teacher falls ill. The helpers agree on it, and the copy in the next room takes over. | Sentinel: a majority must agree to act, then a replica becomes the primary
Remember:
- Redis says OK before the copy has the change. If the main server dies then, the change is lost.
- A snapshot can lose minutes. The log with its usual setting loses about one second at a power failure.
- Keep money in a database. Redis may hold a fast copy, but not the only truth.
Quiz: 35
@@ 13 | Redis Cluster and scaling a cache
Simple: One cache server is too small or too busy, so you divide the keys between several. Everyone must agree which server has which key. Redis calculates a number from each key, called a slot, and each server owns a part of the slots.
Like: Registration desks at a large event
- signpost > user user user | Desk 1 serves the names A to H, desk 2 I to P, desk 3 the rest. | Slots: each node owns a part of them
- user! > arrow-right > user* | You stand at the wrong desk. They send you to the right one, and you remember it. | MOVED: the client updates its map
- link > users=one_name | A family registers under one name, so one desk can handle all of them together. | Hash tag: related keys land in the same slot
Breaks: Some first letters are much more common than others. Redis calculates the slot from the key, which spreads the keys more evenly.
Remember:
- More nodes spread the keys, not the requests. One very popular key still lives on one node.
- Commands with several keys need them in one slot. Write cart:{42} and profile:{42} to get that.
- If the place depends on the number of servers, hash(key) % N, a fifth server moves about 80% of the keys. Slots avoid this.
Quiz: 36, 37
@@ 14 | Redis, Valkey or Memcached, and locks
Simple: Sometimes only one of many programs may do a job. They can use a lock in Redis: who sets it first may work. The lock ends by itself, in case its owner crashes. But a slow owner may not notice that its time is over, and then two work at once.
Like: A meeting room booked for 30 minutes
- user > door-closed*=30_min | You book the room. The booking ends by itself. | A lock with an end time
- user~=asleep users* | You fall asleep inside. Your time is over, and the next team starts. | The owner pauses longer than the lock lives
- user! > eraser | You wake up, think it is still your room, and wipe their board. | A late write destroys newer data
- ticket!=33 ticket*=34 | With numbered bookings, the board refuses number 33 after 34 has written. | Fencing token: the storage checks the number
Breaks: A person who wakes up sees the other team. A program does not know that it was asleep.
Remember:
- A Redis lock is fine to avoid double work. For money, use a condition or a unique key in the database.
- Give each lock a random token, and delete it only if the token is still yours.
- Memcached is a plain, large cache. Redis and Valkey add data types, copies and saving to disk.
Quiz: 38
@@ 15 | Local caches in Python, Java and C++
Simple: The fastest cache is inside your own program, because no network is needed. But each running copy of the program has its own cache. When a value changes, every copy must learn about it. Until then, two users can see two different answers.
Like: Waiters who know the soup of the day
- user=tomato user=tomato | Each waiter knows the soup by heart and answers at once. | Each process has its own copy in memory
- user*=fish user!=tomato | The soup changes, but only one waiter hears it. Guests get different answers. | Clearing the cache reaches only one process
- alarm-clock* > chef-hat | New rule: every few minutes, each waiter asks the kitchen again. | A short end time (TTL) in each local cache
Remember:
- Always limit both the size and the age. A map that only grows is a memory leak.
- Python's lru_cache has no end time, and each worker process has its own copy.
- In Spring (Java), a @Cacheable method called from its own class is not cached, because the call skips the wrapper that caches.
Quiz: 39, 40
@@ 16 | Caches in LLM systems
Simple: Asking a large language model is slow and costs money, so you want to use work again. Keeping the work for an identical beginning of the text is safe. Giving an old answer to a similar question is risky, because a similar question can need a different answer.
Like: An expert who answers letters
- book-open* > mail mail | The expert leaves the long rule book open, and does not read it again for each letter. | Prompt caching: the same beginning is used again
- mail mail > copy* | The same letter comes twice. The helper sends a copy of the first answer. | Exact answer cache
- mail=14_days mail!=40_days | A letter looks almost the same, with another number. The old answer is now wrong. | Semantic cache: similar is not the same
Breaks: The expert could notice the wrong answer. On a hit in a semantic cache, the model is not asked, and no error appears in any log.
Remember:
- Put the stable text first and the changing parts last. A clock in the first line makes every request a miss.
- A semantic cache can be wrong, not only old. Measure the rate of wrong hits, not the hit ratio.
- The key must hold all that matters: model, instructions, documents, and the rights of the user.
Quiz: 41
@@ 17 | Operating a cache: metrics, size, tests and security
Simple: A cache fails quietly. No error appears when a value is too old, when most requests miss, or when one customer sees the data of another. So you must look for these problems on purpose: with numbers, tests and clear rules for the keys.
Like: The shared fridge in an office
- tag*=name,_date > box | Each box needs a name and a date. Without a name, somebody eats your lunch. | Customer and end time belong to each entry
- eye > refrigerator | Somebody looks inside regularly, and not only when it smells. | Watch misses, evictions and the time at the client
- unplug > refrigerator~ | You switch it off for one day, to see if people still get lunch. | Test the application without the cache
Remember:
- Put the customer into the key, and take it from the checked session, never from the request text.
- Calculate the hit ratio per minute. An average since the start can hide today's problem for weeks.
- The TTL sets the load: 2 million items with 10 minutes can mean 3,333 loads per second.
Quiz: none
@@ 18 | Design exercises and a decision guide
Simple: A cache is one more system that can fail, so it needs a good reason. First ask if a better query solves the problem. Then ask how old the data may be, who may see it, and what happens when the cache is gone. The answers choose the cache for you.
Like: How a small shop decides
- file-text > turtle!=900_ms | The product page is slow, and everybody wants a cache.
- search > rabbit*=40_ms | They look at the query first. An index (a search list) and a table made each night fix it. No cache yet.
- users > database! | Two years later, sale days bring 3,000 requests per second. Now the database is at its limit.
- globe* database~ | Now public pages go to a CDN for 60 seconds, which takes away most of the reads.
Remember:
- Measure first. An index or a better query may be enough, and one system fewer can fail.
- Public and equal for all: CDN. Small and very hot: local memory. Personal: Redis, with the user in the key.
- Pages may show an old price for a while. The checkout reads the real price from the database.
Quiz: none
