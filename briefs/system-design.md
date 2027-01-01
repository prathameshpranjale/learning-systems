@@ 0 | A framework for the 45 minutes
Simple: In a design interview you get a large, vague task, such as "design a link shortener". If you draw at once, you may design the wrong thing. So work in a fixed order: ask, estimate, describe the data, draw something small, go deep into one hard part, and talk about failures.
Like: Ordering a cake for a party
- user > cake!=? | A customer orders "a cake for my party". One baker starts to bake at once. | Drawing before asking
- users=80 ban=nuts | Another baker asks first. How many guests? What must never be in it? | Requirements, numbers, and a list "what must never happen"
- pencil > cake=plan | The baker draws a plain cake and goes through the plan with the customer. | The smallest design that works, with one request walked through
- cake > car | Then the baker looks at the hard part: how does it survive the drive? | The deep dive, and what happens when a part fails
Remember:
- Ask about features, number of users and "what must never happen" before you draw a box.
- For each part say: I choose X because of requirement Y, and the downside is Z.
- Follow one request through the drawing. At each arrow ask: what if it is slow, fails or happens twice?
Quiz: 0
@@ 1 | Back-of-envelope estimation
Simple: Before you build, you need to know roughly how big the job is. You turn users per day into requests per second and bytes, with round numbers. Then you compare this with what one machine can do. The result is a decision, such as "one database is enough".
Like: Buses for a school trip
- users=190 > users=200 | A school plans a trip for 190 people. Somebody says "about 200", and that is good enough. | Round the daily numbers hard
- bus=50 bus=50 bus=50 bus=50 | One bus holds 50, so four buses are needed. That was the question. | Compare the need with the capacity of one machine
- alarm-clock=8:00 > users! users! | All of them arrive at 8:00, and not spread over the morning. The door gets too narrow. | The peak, often 2 to 5 times the average
Remember:
- 1 million requests per day is about 12 per second on average. Then think about the peak.
- Requests in progress = arrivals per second × seconds for each. 1,000 per second at 200 ms are 200 at once.
- Say the decision that follows from a number. The number alone helps nobody.
Quiz: 1, 9
@@ 2 | Caching in depth
Simple: Some data is read again and again, and asking the database each time is slow. A cache keeps a copy in fast memory. But the copy can be old or missing. So you plan when to delete it, and what happens when many readers find nothing at the same moment.
Like: The most asked question in a hardware store
- user > book | Where are the nails? For each customer, a clerk walks to the back room and looks in a thick list. | Each read asks the database
- user > sticky-note* | The clerk writes the shelf number on a note at the desk. Now the answer takes a second. | A cache hit
- users > book! | The note is thrown away at noon. All clerks run to the back room for the same answer. | Stampede: a popular copy expires, and all requests hit the database
- user* > book | Better: the old note stays up. One clerk goes, and the others use it until the new one is there. | One request rebuilds the value, the others get the old copy
Remember:
- After a database write, delete the copy in the cache and do not update it. Also give each copy an end time (TTL).
- Saving to the cache first and to the database later is fast, but a crash of the cache loses data.
- Read data that must be exact, such as a balance before a payment, from the database.
Quiz: 2, 3, 11
@@ 3 | Consistency, replication and sharding
Simple: One database server can die, or it can become too small. Copies on other servers help against the first, and splitting the data over several servers helps against the second. But if the connection between the copies breaks, you must choose: give no answer, or give one that may be old.
Like: Two offices of a sports club
- store phone store | Two offices have the same member list. They phone each other about each change. | Replication: the same data on several servers
- store phone-off! store | The line is cut. Somebody asks the second office about a member who changed today. | A network partition
- ban=later book=old? | The office can say "ask later", or read from its own list, which may be old. | CP refuses to answer. AP answers with data that may be old
- book=A-M book=N-Z | The list gets too long. One office takes the names A to M, the other N to Z. | Sharding: each server holds different data
Breaks: Names are not spread evenly, so one office may get most of the work. Databases often split by a hash, a number calculated from the key, because this spreads the load better.
Remember:
- Copies help when a server dies and when there are many reads. Shards help with size and many writes.
- With N copies, if W confirm a write and R are read, W + R > N means each read meets a copy with the last confirmed write.
- Decide for each feature. A like counter may be a little old, a bank balance may not.
Quiz: 4, 6
@@ 4 | Building blocks and reliability
Simple: If all users need one machine, and this machine dies, the whole service stops. So go through your drawing, point at each box and ask "what if this one dies?". Give the important boxes a second one that can take over, and practise the change before you need it.
Like: A theatre with one lead actor
- user!=ill ticket! | The only lead actor is ill on Friday. The evening is cancelled. | A single point of failure
- user!=ill > user*=second | Now a second actor knows the part, has practised it, and steps in. | A standby takes over, and the failover was tested
- user user key!=lost | Both actors are healthy, but nobody has the key to the stage door. | A dependency that nobody drew, such as the configuration service
Breaks: The second actor needs only the text. A standby database also needs the newest data, and the last changes may be missing when it takes over.
Remember:
- RPO says how much data you may lose. RTO says how long the repair may take.
- Services in a row make each other worse: three with 99.9% each are down about 26 hours a year.
- Keep sessions (who is logged in) and files out of the app server. Then any server can answer, and any one can be replaced.
Quiz: 10
@@ 5 | From one server to many, step by step
Simple: A small service can live on one machine. When more people come, one part gets full first, perhaps the processor, perhaps the database. You find this part, add one thing that helps there, and do the same at the next limit.
Like: A soup stand that gets popular
- chef-hat users! | One cook takes the orders and makes the soup. At noon the line is too long. | One server for everything
- user chef-hat!=busy chef-hat*=free | A second cook comes. A helper sends each guest to the cook with less work. | A load balancer that picks the server with the fewest active requests
- chef-hat clipboard* chef-hat | At first each cook remembered the orders alone. Now they hang on a board for both. | Sessions and files move to a shared store
- chef-hat fuel! chef-hat | Both cooks wait for the only stove. A third cook would make it worse. | The database is the limit, and more app servers add load
Remember:
- A bigger machine is often the cheapest first step, but it is still one machine that can fail.
- Move sessions and uploaded files to a shared place before you add the second server.
- Count connections: 20 app servers with a pool of 50 can open 1,000 at the database.
Quiz: 12, 13, 14
@@ 6 | Choosing and growing the database
Simple: A table that is quick with a thousand rows can be slow with millions. First give the database an index for your most common question. An index is a sorted list that leads straight to the right rows. Split the table, or use more servers, only when measurements show that this is not enough.
Like: The repair notes of a bicycle shop
- user > files! | All notes lie in one pile. To find your repairs, somebody must look at every page. | No index: the database scans the whole table
- user > id-card* | Now each customer has a card with their repairs, sorted by date. One look is enough. | An index on customer and date
- box!=old box box | Each year has its own box. To clean up, they carry out one old box. | Partitions: dropping an old one is quick
- store=1-500 store=501+ | The shop is too small. A second one takes half of the customers. | Sharding by customer: each server takes a part of the writes
Remember:
- An index on `(customer_id, created_at)` finds the last 20 orders of a customer without sorting.
- Partitions make old data easy to remove. But one server still does all the writing.
- Replicas help with reads only, because every replica must also apply every write.
Quiz: 15, 16, 17
@@ 7 | Message queues and pub/sub
Simple: Some work can wait, such as sending an email, and the user should not wait for it. So the program puts a message into a queue, and a worker does the job later. If the worker is down, the message stays there. The price: it can come twice. Pub/sub is another form: each interested program gets its own copy.
Like: Leaving a shirt at the laundry
- shirt > inbox* | You drop your shirt in the basket and go home. You do not watch the washing. | The user gets a quick reply, the work waits in the queue
- shirt > check | A worker washes it and then ticks it off on the list. | The worker sends an ack after the work
- shirt > shirt*=again | One worker went home before the tick. So the shirt is washed again, and that does no harm. | At-least-once delivery, and work that may safely happen twice
- shirt! > box=boss | One shirt blocks the machine each time. After five tries it goes to the boss. | The dead letter queue
Remember:
- Messages can arrive twice. Build the worker so that the second time changes nothing.
- If 500 messages per second arrive and 400 are handled, 100 more wait every second.
- Do not use a queue when the user needs the answer now, such as for a password check.
Quiz: 18, 19, 20
@@ 8 | Consistent hashing, leader election and consensus
Simple: In a group of servers, machines come and go. So each piece of data gets a place on an imaginary circle, and a new machine takes over only a small part of it. If the leader dies, the others vote, and whoever gets more than half of the votes leads.
Like: Postal workers on a round street
- user=A user=B user=C | The houses stand in a circle. Each worker has the houses up to their own corner. | The hash ring: a key belongs to the next server
- user*=D > house | A fourth worker comes and takes some houses from one colleague. All others keep theirs. | Only the keys between the new server and the one before it move
- crown! hand=vote_me | The boss no longer calls in the morning. After a while one worker says "vote for me". | No heartbeat (sign of life), so a follower becomes a candidate
- hand*=3_yes hand~=1_no | Everybody has one vote. More than half say yes, so nobody else can win this time. | A majority makes the leader
Breaks: A real server stands at many points on the ring, not at one. So the shares are even, and a new server takes a little from all others.
Remember:
- `hash % N` picks a server by the remainder. Going from 4 to 5 servers moves about 80% of the keys. A ring moves about 20%.
- Five nodes need three votes and survive two failures. Four nodes survive only one, like three.
- An old leader may still believe that it leads. So the storage should refuse an older leadership number.
Quiz: 5, 21, 22
@@ 9 | Low-level design: SOLID and patterns
Simple: Code changes all the time, and a small change can break something far away. So give each class, one building block of the program, a single job. Put the part that will probably change behind a small, fixed connection. Then you add a new case without editing the old code. SOLID is five rules for this.
Like: A lamp, a wall and a socket
- lightbulb wrench! | In an old house, the lamp is wired into the wall. For a new lamp, somebody must open the wall. | Each new type edits the old class
- plug* lightbulb radio | Now there is a socket. Everything with this plug fits, and the wall does not care what it is. | An interface, such as `send()`
- microwave > plug | You buy a new device and plug it in. Nobody touches the wall. | A new class, and the old code stays the same
- flashlight=test > plug | The electrician plugs in a small test lamp to check the line. | A test passes in a fake object
Remember:
- Ask "what will probably change?" and put only that part behind an interface.
- For two fixed cases an `if` is fine. Add the interface when the next real case arrives.
- If a new type forces you to edit many classes, the border between them is in the wrong place.
Quiz: 23
@@ 10 | Concurrency, monitoring, security, and better answers
Simple: A design can look right on paper and fail with real users. Two people buy the last item at the same moment, or a few very slow answers hide behind a good average. Somebody opens an order that belongs to another person. Talk about such cases before you say "done".
Like: One umbrella and two phone calls
- user umbrella user | One umbrella is left. Two clerks look at the shelf, and both see it. | Two requests read stock = 1
- phone umbrella! phone | Each clerk promises it to a customer on the phone. One customer will get nothing. | A race condition: checking and changing are two steps
- hand > umbrella* check | New rule: first take the umbrella in your hand, then say yes. | One `UPDATE` that checks and changes in a single step
Remember:
- `UPDATE ... WHERE n > 0` is safe for the last item. A lock inside one server does not protect two servers.
- If 2 of 100 requests take 5 seconds, the average and the median hide it. The p99, the 99th of 100 sorted times, shows it.
- A strong answer has four parts: the requirement, your choice, its cost, and what happens if it fails.
Quiz: 24, 25
@@ 11 | Overload: queues, backpressure and autoscaling
Simple: When too many requests come, a server does not get a little slower. The waiting time jumps up, people press reload, and that brings even more requests. So keep the lines short, refuse early with a quick "no", and protect the important things until new servers are ready.
Like: A full emergency room
- users users hourglass! | The hospital lets everybody in. The wait is so long that many leave before their turn. | An endless queue: the server works for clients who have left
- phone phone! phone! | Those who left call again and again. Now the staff is busy with the phone. | Retries add load to a server that is already full
- ambulance* users~ | A nurse at the door takes urgent cases, and tells the others at once to come later. | Load shedding: a quick 503 for the less important requests
- clock > stethoscope~ | More doctors are on the way, but they need an hour. | Autoscaling takes minutes, so the other defences must hold first
Remember:
- Plan for about 60% load at the peak. In a simple model, requests take 10 times as long at 90%.
- Retry in one layer only. Three layers with three tries each can turn one click into 27 calls.
- More app servers do not help if all of them wait for the same full database.
Quiz: none
@@ 12 | Where data lives: files, copies and regions
Simple: The same data often exists in several places: the database, a search index, a cache, a report. Choose one of them as the original. The others are copies that can be built again from it. Large files, such as photos, go to a separate file store, and the database keeps only their key.
Like: A recipe book in a large family
- book-open* file-text file-text | Grandmother's book is the original. The children have copies of some pages. | The database is the truth. Search, cache and reports are copies
- pencil > book-open* | A change goes into the book first. The copies are then made new from the book. | Copies follow the change log of the database
- eraser! file-text! file-text! | Somebody crosses out a recipe by mistake. Soon it is gone in all copies too. | A replica repeats a wrong `DELETE` at once
- archive* > book-open | Only the photos of the book from last month bring the recipe back. | A backup
Remember:
- Do not write to the database and then to the search index from the app. If the second write fails, they differ.
- A replica helps when a server dies. Only a backup helps after a wrong `DELETE`, so test the restore.
- Let phones upload large files directly to object storage, with a short-lived link (a pre-signed URL).
Quiz: 7
@@ 14 | SLOs, error budgets and being on call
Simple: "Is the service healthy?" needs a number. So you set a target, for example 99.9% good answers over 30 days. The other 0.1% is your budget for failures and risky releases. When it is used up, the team stops new features and only repairs until the number is good again.
Like: The data plan of your phone
- smartphone gauge=10_GB | Your plan has 10 GB for a month. You may use all of it, that is what it is for. | The error budget: the share of failures that the target allows
- film film > gauge*=fast | You watch films for three days, and half is gone. A warning comes because you use it too fast. | The burn rate: how fast the budget is used
- gauge!=0_GB film~ | Nothing is left. Until the month is over, you only send short messages. | The agreed rule: only fixes until the number recovers
Breaks: A data plan is something good that you use up. Here you use up failures. Fewer are better, but a target of zero would cost far too much.
Remember:
- 99.9% over 30 days allows about 43 minutes of full downtime.
- Burn rate = error rate / allowed error rate. At rate 10, a budget for 30 days is gone in 3.
- The SLO is your own target. The SLA is a contract with a penalty, and it is weaker on purpose.
Quiz: 26, 27, 28
@@ 15 | Low-level design round in full: a logger
Simple: Programs write down what they do, so that people can find faults later. Here you design the part that writes these lines. Its main rule: it must never slow down or stop the program. So a line goes into a small waiting space in memory, and a helper sends it away later.
Like: A cashier and a box for receipts
- receipt > inbox* | The cashier drops a copy of each receipt into a box and serves the next customer at once. | `write()` only adds the line to a buffer in memory
- inbox > truck building | From time to time a helper carries all copies to the office. | A background job sends the lines in groups
- inbox=full receipt! hash=2 | The helper is late and the box is full. The cashier throws new copies away and counts them. | The buffer has a limit. Lines above it are dropped and counted
Breaks: If a copy must never get lost, this box is the wrong place. Such records belong in a database transaction, not in a logger.
Remember:
- Give the buffer a maximum size. Otherwise a slow log service fills the memory of your app.
- A filter with the same `write()` as the target behind it is a decorator: it wraps that target.
- Remove passwords and tokens in one place, before a line goes to any target.
Quiz: 29, 30
@@ 16 | Security and privacy in the design
Simple: Do not begin with locks, begin with the data. What do you store, who may see it, and what happens if it leaks? Then protect every way that it travels and every place where it lies. Data that you never collected cannot be stolen.
Like: Locked boxes at a lawyer's office
- file-text > lock=box_7 | The papers of each client lie in a separate box, and each box has its own small key. | Each record is encrypted with a data key
- key=small > lock* | The small keys are locked away too. Only a guard outside has the main key. | The main key stays in the key service (KMS)
- user-x lock lock | A thief carries away the boxes and the locked keys, and cannot read a word. | A stolen database is not readable
- id-card > notebook-pen | At each visit, a clerk checks whose box it is and writes the visit in a book. | Check the owner on every read, and keep an audit log
Breaks: The locks do not stop somebody who takes over a clerk. An attacker who controls the app can ask for the data as the app does.
Remember:
- An encrypted disk helps against a stolen disk. It does not help against someone who can query the database.
- When the main key changes, you lock the small keys again. You do not rewrite all the data.
- On every read, the server must check that this record belongs to this user.
Quiz: 31, 32
@@ 17 | Analytics pipelines, and what a design costs
Simple: A seller wants live numbers, such as clicks per hour. Counting millions of rows in the main database would slow down the checkout. So events are collected on the side, a job adds them up, and the page reads only the finished sums. Interviewers then often ask what all this costs.
Like: Counting visitors in a museum
- user=guard users! | The boss asks for the numbers. The guard at the door stops to count, and visitors must wait. | A heavy report on the main database
- ticket > calculator* | Now a part of each ticket goes to a back room, and a helper adds them up for each hour. | Events go to a log, and a job saves the sums
- ticket=9:58 clock=10:05 | A ticket from 9:58 reaches the helper at 10:05. It still counts for the hour before ten. | Count by the time of the event, not of its arrival
- user=Mon user=Tue | One person came on Monday and on Tuesday. Adding both days gives two people, and that is wrong. | Unique users may not be added up
Remember:
- Count by the time when it happened, and use an event ID to count each event once.
- You can add up clicks. For unique users, count again from the raw data or merge sketches (small, slightly inexact summaries).
- A cost estimate shows where to work. In the example, images cost 40 times more than a year of events.
Quiz: 33, 34
@@ 18 | The interview minute by minute: one task, spoken aloud
Simple: Many candidates know enough, but the time runs out with half a drawing on the board. So divide the 45 minutes into parts and watch the clock. At minute 22, a simple and complete design must be there. Only then go deep into one or two hard parts.
Like: Voting for a singer on TV, designed in 45 minutes
- circle-help users=8_M | Until minute 5 you ask. Result: 8 million people vote once, within two minutes.
- calculator database! | Until 9 you calculate. 200,000 votes per second at the peak are too many for one database.
- smartphone > database | Until 22 you draw the whole way of one vote, from the phone to the result.
- search triangle-alert | Until 38 you explain one or two hard parts. Then you talk about failures and limits.
Remember:
- Ask only what would change the drawing. Turn the rest into assumptions that can be corrected.
- Look at the clock at minute 13, when the drawing starts, and at minute 22, when it must be complete.
- Say what each number decides: "0.8 GB is small, so I do not split the data because of its size."
Quiz: 35
@@ 19 | Estimation worked out: traffic, bytes, bandwidth and memory
Simple: Counting requests is only half of an estimate. Often the size of the data decides. Multiply the requests by their bytes, and you see how much network, disk and memory you need. Usually one line is much larger than the others, and this line shapes the design.
Like: A photo site, calculated line by line
- camera camera > server | At the peak, 46 photos per second arrive. That sounds like a small number.
- camera=3_MB > network*=1.1_Gbit | But each photo has 3 MB. 46 × 3 MB × 8 bits is 1.1 Gbit per second.
- hard-drive*=90% hard-drive~=10% | 90% of the storage is large originals that hardly anyone opens. So move them to a cheaper place.
Remember:
- Networks are sold in bits and files are measured in bytes. Multiply bytes by 8.
- You can derive a peak: if 80% of the traffic comes in 4 hours, the peak is about 4.8 times the average.
- Data on disk needs far more than its plain size. Indexes, copies and free space can make it 11 times as much.
Quiz: 36, 37
@@ 20 | Capacity planning: from a business number to machines and a date
Simple: If your service grows, one day it will be too small. A capacity plan says how many machines you need now, and when the next limit comes. You measure what one machine can really do, leave room for a failure, and calculate the date. Then you can act in time.
Like: Ferries to a popular island
- ship=400 > ship*=240 | A ferry can carry 400 people before it gets very slow. You plan with 240, so there is room. | Measure the limit of one server, and plan with 60% of it
- ship ship ship! | The ferries start from three harbours. If one is closed, the other two must carry everybody. | Plan with one zone (a separate data centre) missing
- trending-up calendar* | Each month more people come. In ten months all ferries will be full. | Growth gives the date of the next limit
- factory=6_months ship~ | A new ferry takes six months to build. So you must order within four. | Subtract the time that the solution needs
Remember:
- If you need 12 servers and one of three zones may fail, run 18: six in each zone.
- At 8% growth per month, traffic doubles in about 9 months, because 72 / 8 = 9.
- Send test traffic at a fixed rate. A tool that waits for each answer hides how slow the server gets.
Quiz: 38, 39, 40
@@ 21 | The map: one order from the browser to the disk, and where each part is explained
Simple: You tap "Buy" and see "thank you". In between, your order passes a server, a database and a disk, and a second machine gets a copy. In the data centre this takes about 9 milliseconds. Here you follow the order from stop to stop and see what can break at each one.
Like: One tap on "Buy", stop by stop
- smartphone > server | The phone sends the order with a key. If it must send again, the key shows that it is the same order.
- server > database | The app checks the order. The database lowers the stock and adds the order, both or neither.
- file-text* > hard-drive | The change is written to the log on disk and to a second machine. Now it survives a power cut.
- check* mail~ | Only then you see "thank you". The email and the search index follow later.
Remember:
- An order is safe when its log record is on the disk. The changed table page follows minutes later.
- The final save, the COMMIT, is the slowest single step. It waits for a disk and for another building.
- If every box looks fast and users still wait, measure the time between the boxes.
Quiz: 41
@@ 22 | Choosing between components, with numbers
Simple: There are many tools, and somebody must run, update and repair each of them. So begin with the simplest part that does the job. Often this is a table in the database that you already have. Write down the number at which you would change.
Like: A bicycle or a truck for the parcels
- package > bike* | A shop delivers five parcels a day. A bicycle does this and costs very little. | Start with a table in your database as the job list
- truck! banknote banknote | The owner buys a truck, because large companies have one. It costs money every month. | A big message system that must be updated and watched
- package package > truck* | With 200 parcels a day, the truck is right. The owner had written down this number. | Move to the larger tool when a number forces you
Remember:
- Say it like this: I choose X over Y because of this number. It costs me Z. At that number I would change.
- A cache helps only when the same items are read again. 10 million reads of 9 million different keys give at most 10% hits.
- A job in a table can be saved together with the order, so it cannot get lost between two systems.
Quiz: 42
@@ 23 | Failure analysis: a method that finds the weak points of any drawing
Simple: Some parts of a system must work, and others are only nice to have. Mark each part, and decide what the user sees without it. A part that may be missing needs a time limit and a simple answer in its place. This needs no new server and saves many hours of downtime.
Like: A concert without the light show
- guitar* lightbulb~ | The band must be there. The light show is nice, but the concert works without it. | Hard and soft dependencies
- hourglass! lightbulb! | The light technician is late. Nobody set a limit, so the band and all guests wait. | A slow soft dependency without a timeout stops everything
- timer* > guitar | New rule: wait five minutes, then play with normal light. | A timeout and a fallback answer
- zap! guitar! lightbulb! | One fuse feeds the whole hall. If it blows, the evening is over, so check it first. | The blast radius: how much one fault can reach
Remember:
- In the example, ten parts that must all work give 98.1%. With only five such parts it is 99.78%.
- Test an optional part by making it slow, and not only by switching it off.
- A bad release or a wrong setting reaches all servers at once. Go in small steps with an automatic stop.
Quiz: 43
@@ 24 | Observability from the inside: metrics, logs, traces
Simple: When a service has a problem, you must see what happens inside it. Metrics are numbers over time, and they show that something is wrong. A trace shows where one request lost its time. Logs are notes that tell you what exactly happened.
Like: Why are the parcels late today?
- package! trending-up! | A screen in the office shows: since 14:00, more and more parcels arrive late. | A metric: something is wrong, and since when
- route truck clock!=40_min | The trip record of one van shows: 40 of its 60 minutes were lost at one stop. | A trace: which step took the time
- notebook-pen* thermometer! | The notes of the driver say: "14:10, engine too hot, waited until it was cool." | A log line: what exactly happened
Remember:
- You cannot average the p99 of several servers. Add up their counters for each range of response times, then calculate once.
- Never use a user ID or a full URL as a label of a metric. Each new value becomes a data series of its own.
- With twice the traffic, logs and traces double. Metrics do not grow while the number of servers stays the same.
Quiz: 44, 45
@@ 25 | Changing a live system: migrations without downtime
Simple: You want to move a busy table to a new database while people use it. So you copy the old rows in the background, pass on every new change, and compare both sides. Then you switch in seconds. The old database still gets all changes for some weeks, so you can go back.
Like: A new phone book for a busy office
- book-open > book*=new | An office copies its phone book into a new one, page by page. This takes days. | Old rows are copied in small batches
- phone > pencil | Meanwhile numbers change. Each change is also sent on to the new book. | The change stream of the old database
- book!=old_number | A slow helper copies an old number over a newer one. So each entry gets a version, and the newer wins. | Write only if the version is newer
- book*=new book-open~=old | On Monday all use the new book. The old one still gets every change, in case they must go back. | The switch, with a stream back to the old database
Remember:
- At each moment one place is the truth, and everybody knows which one.
- The dangerous moment is not the switch. It is a late copy that overwrites a newer value.
- Equal row counts prove little. Compare checksums, and try real reads on both databases.
Quiz: 46, 47
