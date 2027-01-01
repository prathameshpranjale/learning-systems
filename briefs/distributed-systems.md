@@ 0 | Partial failure: why distributed is hard
Simple: When one computer asks another for something, the answer may never come. Then you cannot know what happened. Maybe the request got lost, maybe the work is done and only the answer got lost. Good systems plan for this third result: "I do not know".
Like: A letter to a hotel
- user > mail > hotel | You write to a hotel: "Please book a room for me." | A program calls a service on another machine
- hotel > mail!=lost > circle-help | No answer comes. Was your letter lost, or the reply, or is the clerk slow? | A timeout: the result is unknown, not "failed"
- phone-call > hotel > check | You call and ask: "Do you have my booking number 7?" | Ask with the ID of the request, or send it again with the same ID
Breaks: One question settles it only if the service keeps results by ID. And a slow service may do the work after you asked.
Remember:
- A timeout means "unknown", never "failed". A longer timeout does not change that.
- For each call, decide: how long to wait, whether it may be repeated, and who clears up an unknown result.
- A program can stop for seconds and then go on. What it checked before the pause may no longer be true.
Quiz: 0, 1, 2
@@ 1 | One request, every millisecond, and the slow tail
Simple: One click passes many stations: finding the address, connecting, the server, the database. Each takes some milliseconds. Most calls are fast, and a few are very slow. If a page waits for many calls, the slowest one decides. So something rare for one call becomes normal for the page.
Like: A dinner that needs 100 errands
- user > store | A helper fetches one ingredient. Only 1 helper in 100 gets stuck. | One call is slow in 1% of cases
- users=100 > cooking-pot!=waits | The cook needs all 100 ingredients. At 63 of 100 dinners, somebody is stuck. | A page that waits for 100 calls is slow in 63% of cases
- user~=late user* > cooking-pot | One helper is late, so the cook sends a second one to another shop. The first one back wins. | A hedged request: a late call gets a second copy
Breaks: A second helper is only safe if it does no harm to buy twice. Use this for reading, or for calls that may be repeated.
Remember:
- An average hides slow calls. Look at p99: the time that 1 request in 100 reaches or exceeds.
- Keep connections open. In the example, opening one was two thirds of the first request.
- Pass on the time that is left, so that no server works for a user who has gone.
Quiz: 3, 4
@@ 2 | Time and order: clocks that lie
Simple: Every computer has its own clock, and each runs a little wrong. So two computers never fully agree on the time. If you use the time to decide which change is newer, the older one can win. When the order matters, count events instead of reading clocks.
Like: Two offices that stamp a change of address
- clock!=fast stamp=12:05 | At noon, office A stamps your address. Its clock is 5 minutes fast. | Server A writes a value with a timestamp from the future
- clock=right stamp=12:02 | Two minutes later you correct the address at office B. | Server B writes the newer value with a smaller timestamp
- book-open!=12:05 | The archive keeps the latest stamp, so the wrong address stays. | Last write wins: the newer value is lost, without an error
- ticket=1 > ticket*=2 | Better: one desk gives out numbers. 2 comes after 1, whatever a clock says. | A sequence number from one owner
Remember:
- Measure waiting times with the monotonic clock, which only goes forward. The normal clock can be set back while you measure.
- "Last write wins" can throw away a newer change, and both users were told OK.
- Lamport clocks count events: a cause always has a smaller number than its effect. A smaller number alone does not prove a cause.
Quiz: 5, 6, 8
@@ 3 | Is it dead? Heartbeats, suspicion and gossip
Simple: Computers that work together must notice when one of them dies. So each one regularly sends a small sign: "I am here". If the sign is missing, the computer may be dead, slow or cut off. Nobody can be sure, so a good system suspects first and acts later.
Like: The neighbour's curtains
- sun > house=open | Each morning your neighbour opens the curtains. So you know that all is well. | A heartbeat: a small message at regular times
- house!=closed circle-help | Today they stay closed. Is the neighbour ill, asleep or away? | Missing heartbeats: dead, slow or cut off look the same
- phone-call > users > house | Before you call an ambulance, you ask others to go and knock. | SWIM: other nodes (computers) try to reach the silent one before it is suspected
Breaks: A neighbour who opens the curtains is awake. A heartbeat proves less: one small part of the program runs, while the real work may be stuck.
Remember:
- A short limit gives false alarms, a long limit notices a real death late. Choose by what a false alarm costs.
- A missing heartbeat is only a hint. Before you replace the leader, the machine that takes all changes, you need a majority vote.
- With gossip, each node tells a few others the news. It reaches 10,000 nodes in about 11 rounds.
Quiz: 10, 11
@@ 4 | One leader: replication, lag and failover
Simple: If data is on one machine only, it is gone when the machine dies. So several machines keep copies. One of them, the leader, takes all changes, and the others repeat them. The hard part is changing the leader: you can lose the latest changes, or end up with two leaders.
Like: The record book of a club
- user* > book-open copy copy | Only the secretary writes in the book. Two helpers copy every line. | The leader takes all writes, the followers repeat them
- user-x! > copy!=old | The secretary is suddenly gone. The last line was not copied yet. | The leader dies before its last writes reach a follower
- key! > user-check* | First the old key must stop working. Then the helper with the most lines takes over. | Failover: stop the old leader, then promote the most complete follower
Remember:
- If the leader says OK before a copy exists, its death can lose confirmed data. Waiting for a copy makes each write slower.
- Stop the old leader before you choose a new one. Otherwise both accept changes: split brain.
- A follower can be behind. After users save something, let them read from the leader for a while.
Quiz: 12, 13, 14
@@ 5 | Many writers: conflicts, quorums and CRDTs
Simple: If only one machine accepts changes, users far away must wait for it. So some systems let several machines accept changes. That is fast, but two people can change the same thing without knowing of each other. Then the system needs a rule that decides what stays.
Like: A guest list for a family party, kept in two towns
- notebook-pen notebook-pen | Two cousins in two towns each have the guest list and write in it. | Several leaders: each accepts writes at once
- notebook-pen=table_4 notebook-pen!=table_7 | On the same day, one puts Ben at table 4, the other at table 7. | A conflict: two writes that did not know of each other
- user-check user-check > merge* | New names are easy: keep both. For the table, somebody must decide. | CRDTs are data types that merge by a rule. Other conflicts need a choice
Breaks: The cousins can talk and find a fair answer. Many databases keep the change with the latest time and drop the other one silently.
Remember:
- Try first to avoid conflicts: give each piece of data one home where it is written.
- If W nodes confirm a write and you ask R of N nodes, W + R > N makes the two groups overlap.
- A failed write is not taken back. It may sit on one node and appear later.
Quiz: 15, 16, 18
@@ 6 | Consistency models, CAP and PACELC
Simple: When data has several copies, a reader may see an old value. A consistency model is the store's promise about what you can see. For a strong promise, the copies must talk to each other first, which costs time. If they cannot talk, some of them must refuse to answer.
Like: Two ticket desks and one phone line
- ticket phone-call ticket | Two desks sell the same seats. Before each sale, they call each other. | Strong consistency: copies talk first, and each call takes time
- ticket phone-off! ticket | The line breaks, and one seat is left. Neither desk knows what the other does. | A network partition: both sides run, but cannot talk
- ban=stop scale check=sell | A desk can stop selling, or go on and risk selling the seat twice. | CAP: refuse and stay correct, or answer and maybe be wrong
Remember:
- CAP is not "pick two of three". It asks what you do while the network is split.
- Decide for each action. Selling the last seat must be exact, a product page may be a little old.
- Also without a split you pay: a stronger promise means a longer wait. PACELC adds this.
Quiz: 20, 21
@@ 7 | Consensus: Raft from election to snapshot
Simple: Several computers must agree on one list of decisions, although some may crash. Raft does it with votes. They elect one leader, and a decision counts only when more than half have written it down. Two majorities always share a member, so no later leader can miss a valid decision.
Like: A village council of five
- crown~ users | The head of the council has been silent for too long. | The leader's heartbeats stop
- vote vote vote* | One member asks for votes and gets three of five. Nobody votes twice in a round. | An election: one vote per node and term (round)
- book-open=3_of_5 > check* | A rule is valid once three of the five have it in their own books. | A new entry of the current leader is committed when a majority has stored it
- user-x=no_rule > ban | A candidate without this rule cannot win: too many members know it and say no. | A candidate with an older log gets no majority
Remember:
- With five nodes, two may fail. With four, only one may fail, so the fourth brings nothing.
- The smaller side of a split network cannot confirm anything. That prevents two truths.
- More nodes make writes slower, not faster, because every write goes to all of them.
Quiz: 22, 23, 24
@@ 8 | Locks, leases and coordination services
Simple: Sometimes only one worker may do a job at a time. A lock gives it that right. If the worker dies, the lock must end by itself, so it has a time limit. But a worker that was only asleep can wake up later and go on, although somebody else has the lock now.
Like: A loading ramp with numbered passes
- truck=pass_33 > clock=10:00 | Driver A may use the ramp until ten o'clock, with pass number 33. | A lease: a lock with an end, and a number
- truck!=asleep truck*=pass_34 | A falls asleep in the cab. At ten, the ramp goes to driver B with pass 34. | The owner pauses, the lease ends, a second owner starts
- truck!=pass_33 > shield-x | A wakes up and wants to unload. The guard has already seen 34 and refuses 33. | A fencing token: the storage refuses a lower number
Remember:
- Ask first: what happens if two workers hold the lock at once? If only time is lost, one lock in Redis, a store in memory, is enough.
- If data would be damaged, the place where the data lies must check a number or a unique rule.
- Services such as etcd give each new owner a higher number. Keep only small, important data in them.
Quiz: 25, 26
@@ 9 | Partitioning: splitting data and moving it while it is used
Simple: At some point one machine cannot hold all data or take all changes. Then you split the data, and each machine keeps a part. You need a rule that says where each piece is. Later you will add machines, so the parts must be easy to move while people use them.
Like: The file drawers of a town office
- archive user! | One clerk looks after all drawers and cannot keep up any more. | One server is at its limit
- archive > user user* | The files are in many numbered drawers. A second clerk gets some of them. | Many fixed slots: whole slots move, and the rule for a key stays
- copy > clipboard-list* | The contents are copied first. Then one line on the wall list changes: drawer 8 is with the new clerk. | The switch is one single step: the new owner is written in the directory
Breaks: A busy drawer is still one drawer. If everybody asks for the same file, more clerks do not help.
Remember:
- Split by a value that is in almost every query, such as the customer.
- Create far more slots than servers at the start, for example 4,096. Then growth means moving slots.
- Splitting costs you something: joins (queries over several tables), transactions and unique rules across all parts become hard.
Quiz: 27, 28, 29
@@ 10 | Transactions across machines: 2PC, sagas and newer ideas
Simple: In one database, a group of changes happens completely or not at all. With two databases, one can succeed while the other fails. One answer is to ask everybody first and then decide for all. Another is to do step after step, and to undo the earlier steps if a later one fails.
Like: A wedding at the town hall
- user=yes landmark user=yes | The official asks both: "Do you agree?" After a yes, nobody may walk away. | Phase 1: each database locks its rows and promises
- pen-line > book-open* | The official writes it in the book. From now on it counts. | The coordinator stores the decision, then tells everyone
- user~ user-x! user~ | If the official faints right after the second yes, the couple must stand there and wait. | Two-phase commit (2PC) blocks: the locks stay until the coordinator is back
Breaks: Separate companies do not wait like a couple. There, each step counts at once, and a later failure is repaired with a counter step such as a refund. That is a saga.
Remember:
- If two pieces of data must always agree, keep them in one database. That is the best solution.
- In a saga, others can see the half-finished state. Give it a name, such as PENDING.
- Undo with a difference, "stock + 1". Writing back the old number would delete other people's changes.
Quiz: 30, 31, 32
@@ 11 | Idempotency and the truth about "exactly once"
Simple: When no answer comes, the only useful thing is to send the request again. But then it may arrive twice. So the receiver must notice a repeat and do the work only once. For that, each request carries a number that stays the same for every try.
Like: Pressing a button twice
- hand hand > arrow-up | You press the lift button twice. One lift comes, so the second press does no harm. | Idempotent: twice has the same effect as once
- hand hand > coffee coffee! | The coffee machine is silent, so you press again. Now you get two coffees. | A retry after a timeout does the work twice
- ticket=7 ticket=7 > coffee* | A better machine reads your ticket. For ticket 7 it gives one coffee, however often you press. | An idempotency key: the receiver knows the repeat
Remember:
- Create the key before the first try, and use the same key for every retry of the same wish.
- Save the key and the effect in one transaction, with a unique rule. Never look first and insert later.
- Exactly one delivery cannot be guaranteed. Exactly one effect can: send again, and ignore repeats.
Quiz: 33, 34
@@ 12 | Logs and queues inside: Kafka, RabbitMQ, SQS
Simple: Programs often leave messages for each other instead of waiting. Kafka keeps them like a book: new ones go to the end, and reading removes nothing. RabbitMQ and SQS keep them like notes: once a note is done, it is thrown away. Copies on several machines protect the messages.
Like: The logbook of a weather station
- pen-line > book-open | The keeper only adds new lines at the end. Old lines never change. | A Kafka partition: records are appended to files
- bookmark=12 book-open bookmark=57 | Each reader has a personal bookmark and can also go back. | Each group of readers (consumer group) has its own position (offset)
- copy copy > eye* | A line may be read only after the helpers have copied it. So no line that was read can disappear. | The high watermark: all copies that keep up (in-sync replicas) have the record
Breaks: The helpers who count are only those who keep up. If all fall behind, the keeper alone decides, unless you set min.insync.replicas to 2.
Remember:
- Kafka confirms before the data is on disk. The safety comes from copies, so put them in different zones (separate data centres).
- After a crash, a consumer reads some messages again. Your code must accept repeats.
- A message that always fails blocks a Kafka partition. Count the tries and put it aside.
Quiz: 35, 36
@@ 13 | Load balancing and discovery from the inside
Simple: One server is not enough for many users, so there are several equal ones. A load balancer stands in front and gives each request to one of them. It must know which servers are healthy, choose well, and let a server leave without breaking the work that is still open.
Like: A supermarket with many tills
- users > calculator calculator | A helper at the front sends each customer to one of the tills. | The load balancer gives each request to a server
- users > calculator!=broken | One till turns everybody away at once. Its line is always short, so it gets nearly all customers. | A server that fails fast looks idle to the rule "least connections"
- calculator~ users > calculator* | Before a till closes, new customers go elsewhere. The ones in line are still served. | Draining: report "not ready", finish open requests, then stop
Remember:
- Watch the error rate of each server. A short line can mean that a server is fast at failing.
- With many balancers and old data, take two random servers and use the less busy one.
- The server must keep idle connections open longer than the balancer, or rare 502 errors appear.
Quiz: 37, 38
@@ 14 | Rate limiting, every algorithm
Simple: One caller can send so many requests that nobody else gets through. A rate limiter counts the requests of each caller and refuses what is too much. The methods differ in one question: how do they treat many requests in a short moment?
Like: A cookie jar that is filled slowly
- cookie cookie cookie > user | The jar holds five cookies, and each child takes one. Five children can come at once. | A token bucket: a short burst is allowed
- user! > hourglass | The sixth child finds the jar empty and hears how long to wait. | Status 429 (too many requests) with Retry-After
- clock > cookie*=+1 | A new cookie goes in at regular times, until the jar is full again. | Tokens refill at a steady rate, up to the size
Breaks: With several servers, each could have its own jar and give out too much. They need one shared jar, and taking a cookie must be one single step.
Remember:
- A counter per minute allows double the limit around the change of the minute.
- Decide before a failure what happens when the limiter is down: normal calls may pass, logins may not.
- A rate limit does not stop overload. Many polite callers together can still be too much.
Quiz: 39
@@ 15 | Overload and resilience: retries, breakers, shedding, cells
Simple: When a service is too slow, its callers give up and try again. That makes even more work, so it gets slower still. This circle can go on after the first problem has gone. To break it, limit the retries, drop old work, and use a breaker: it stops calls to a failing service for a while.
Like: The call-back list of a help line
- cloud > phone-call!=many | After a storm, far more people than usual ask to be called back. | A short spike of requests
- list-ordered!=old | The clerk calls in order, but the first ones gave up and signed up again. | The server works on expired requests while clients retry
- sun list-ordered! | The storm is long over, and the list still does not get shorter. | A metastable failure: the loop keeps itself alive
- eraser > list-ordered* | The clerk deletes old entries and allows few repeats. Soon all is normal. | Drop expired requests, limit retries with a budget
Remember:
- Retry in one layer only. Three layers with three tries each can turn one click into 27 calls.
- Refuse early and cheaply. A short queue with quick refusals is better than a long queue of old requests.
- Divide the system into cells, so that one bad request or update hurts only a part of the customers.
Quiz: 40, 41
@@ 16 | More than one region, and how to test all this
Simple: All data centres of one area can be lost at once. So important systems keep a copy in another area, far away. Distance costs time, so that copy is usually a little behind. Two questions matter: how much data may you lose, and how long may you be down?
Like: A restaurant with a second house in another city
- mail > store~=copy | The main house posts each new recipe to the second house. | A copy in another region, a little behind
- flame! mail! | The main house burns down. Recipes that are still in the post are lost. | RPO: you lose what was not copied yet, the lag
- key store* clock | The second house must open: keys, staff, suppliers. That takes time. | RTO: the time until users are served again
- calendar > check | If you open it on purpose every three months, you know that the keys fit. | Practise the switch regularly
Remember:
- Judge the delay of the copy by its worst value. Before a disaster the network is often bad.
- Two active regions must each stay under half of their capacity, or one cannot carry both.
- Rare orders of events cause the worst errors. Test by stopping processes and cutting connections on purpose.
Quiz: 42
@@ 17 | Six real outages, read as design lessons
Simple: Large companies explained in public why their services broke. Here are six cases. The start was small each time: a wrong input, a short network break, one slow program. The damage came from what followed: automatic reactions, hidden dependencies, and a difficult way back. You can look for the same weak points in your own system.
Like: A power cut in a block of flats
- zap! > building | One small fuse fails on a winter evening, and the house is dark. | A small trigger, such as 43 seconds without network
- key lock! zap! | The door to the fuse room opens only with electricity. | Repair tools and monitoring need the system that is down
- flame=all > zap! | The power returns, all heaters start at once, and the fuse fails again. | All clients return together and overload the system
- toggle-right > check | So the caretaker switches on one flat after another. | Let users and work back in small steps
Remember:
- Ask of each part: what if it is slow, or half broken? Spare parts often help only against a clean crash.
- A node that removes itself when it feels ill is fine, until all nodes do it at the same moment.
- Alarms, the status page and emergency access must not depend on the system they watch.
Quiz: none
@@ 18 | Two complete designs: failure at every arrow
Simple: In a drawing, every arrow between two boxes looks safe. In real life, each one can be slow, break, or happen twice. This method takes a payment service and a chat, goes along the arrows, and asks these questions at each one. The answers turn the drawing into a real design.
Like: Numbered postcards from a long trip
- notebook-pen > mail=57 mail!=58 | You write each text in your notebook and post it with a number. Card 58 gets lost. | The chat database stores each message first, with a number
- mail=57 mail=59 circle-help | Your friend has 57 and then gets 59. So one card is missing. | The phone notices the gap in the numbers by itself
- notebook-pen > mail*=58 | Your friend asks for 58, and you copy it again from the notebook. | The phone asks again: the database is the truth
Breaks: This works for chat, where a second copy does no harm. In a payment, each arrow needs its own protection against a second charge.
Remember:
- Ask at each arrow: what if it is slow, what if it crashes in the middle, what if it happens twice?
- "Unknown" is a state with a name in the database. A job looks for it and settles it later.
- Add one last check for what the others missed: a nightly comparison for payments, numbers without gaps for chat.
Quiz: none
