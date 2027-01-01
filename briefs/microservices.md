@@ 0 | When to use microservices, and how to split
Simple: One big program is easy to start with. But when many teams change it, every release waits for everybody. Microservices cut it into small programs. Each has its own data and its own release day. The price is high: the parts now talk over a network, and a network can fail.
Like: One big store becomes a row of small shops
- building user user user! | Three departments share one store. To change one corner, all must agree on a day. | A monolith: everything is released together
- store* store store | Now each has its own shop and its own stock. The baker rebuilds, and the butcher stays open. | Microservices: own data, own release
- store store store > database! | If the three still share one storeroom, one moves a shelf, and the others find nothing. | A shared database joins the services together again
Remember:
- Split by what the business does, such as orders or payments. Do not split by technical layer.
- If services must be released together, you have a distributed monolith: all the cost, and not the main benefit.
- One request usually does not get faster. The gain is that teams can release without waiting.
Quiz: 0

@@ 1 | Communication: synchronous and asynchronous
Simple: Services talk to each other in two ways. If the user needs the answer now, such as "was the card accepted?", the service asks and waits. If the work can happen later, such as an email, it leaves a message in a queue, a waiting line for work, and goes on.
Like: Ask at the desk, or leave a note
- user > user-x! hourglass | You ask a colleague and wait at the desk. If the colleague is ill, your work stops too. | Synchronous: both services must be up
- sticky-note > inbox* | For other things you leave a note in the tray and go on. The colleague does it later. | Asynchronous: the queue keeps the message
- sticky-note=12 sticky-note!=12 > check | The same note comes twice. The colleague knows number 12 and does the work once. | Save the message ID, so a repeat changes nothing
Breaks: A tray is emptied when the work is done. Kafka, another message system, works differently: it keeps the messages, so that several groups can read them.
Remember:
- Wait for an answer only if the user needs it now. Everything that can happen later goes to a queue.
- If a request needs five services that each work 99.9% of the time, only about 99.5% of the requests work.
- Kafka splits its messages into partitions. Each one has at most one reader per group, so extra readers stay idle.
Quiz: 3, 13

@@ 2 | Data consistency: saga, outbox and CQRS
Simple: Each service has its own database. So you cannot save an order, its payment and its stock in one single step. What if the stock is reserved, and then the card is refused? A saga does one step after another. If a later step fails, it runs new steps that undo the earlier ones.
Like: A holiday with a flight and a hotel
- plane > ticket-check* | You book the flight. It is confirmed. | The first local transaction: the stock is reserved
- bed > ban! ticket-check | Then you learn that the hotel is full. The flight is still booked. | A later step fails: the card is declined
- phone-call > undo-2* plane~ | You cancel the flight, so nothing useless stays. | The compensating action: release the stock
Breaks: Between the steps, others can see the half-finished trip. So give the order an honest state, such as PENDING.
Remember:
- Put steps that are hard to undo at the end of the saga.
- Save an event together with the change, in an outbox table. Then a crash in between cannot lose the event.
- CQRS keeps a second copy of the data, made for reading. It is fast, but always a little late.
Quiz: 4

@@ 3 | Resilience patterns
Simple: Other services can fail, and a slow one is worse than a dead one. While you wait for it, your own workers are busy, and soon you cannot serve anybody. So limit every wait, stop asking when it makes no sense, and keep some workers free for the important work.
Like: The shop with one slow supplier
- phone-call phone-call phone-call! users~ | All clerks are on the phone with a slow supplier. Nobody serves the customers. | One slow service holds all threads
- timer* > phone-off | New rule: hang up after one minute. After many bad calls, stop calling for a while. | Timeout and circuit breaker
- phone-call=supplier user*=shop | One clerk may call the supplier. The others always stay in the shop. | Bulkhead: a separate pool for each dependency
Remember:
- Wait longer before each retry and add a random part. Otherwise all clients come back at the same moment.
- Retry in one layer only. Three layers with three tries each can turn 1 request into 27.
- Show a page without recommendations if you must. Never invent the result of a payment.
Quiz: 2, 7, 9

@@ 4 | Observability, deployment and security
Simple: With many services, one look into one log no longer shows what went wrong. So every service reports numbers, notes, and the path of each request. This also makes releases safer. A new version first serves a few users, and the numbers show if it is good.
Like: A new soup in 100 canteens
- soup* > store store~ store~ | The new soup starts in one canteen. The other 99 keep the old one. | Canary: a few users get the new version first
- chart-bar notebook-pen footprints | There the cooks count complaints, take notes, and follow a plate from kitchen to table. | Metrics, logs and traces
- trending-down! > undo-2 soup | Complaints go up. The old soup comes back, and most guests never noticed. | Roll back before all users are hit
Remember:
- A target of 99.9% allows about 43 minutes of downtime in 30 days. This is your error budget.
- During most releases, two versions run together. Database and API changes must fit both.
- Do not trust the internal network. Services prove who they are, and each gets only the rights it needs.
Quiz: 8, 10

@@ 5 | Service discovery and the API gateway in depth
Simple: Services start, stop and move all the time, and their addresses change. So a list called a registry knows where each service is now. People outside should not see any of this. They need one address, the gateway. It checks the login and sends each request to the right service.
Like: Finding a doctor in a large hospital
- door-closed!=room_12 user | A friend told you "room 12". But the doctor moved last week. | A fixed address in a file is soon wrong
- stethoscope > table* clock | Every doctor reports the room to a board. Who stops reporting is taken off. | The registry, with regular heartbeats
- user > id-card signpost* | Patients only know the reception. It checks the card and shows the way. | The API gateway: login, limits, routing
Breaks: The board can be a little old, and the doctor has left a moment ago. So every call still needs a timeout and a retry.
Remember:
- A service often runs as several copies. The caller picks one from the list, or a load balancer does it.
- Keep business rules out of the gateway. It also cannot know if order 42 belongs to this user.
- A sidecar is a small helper program beside each service. All calls pass through it. It adds encryption and retries without a change in the code.
Quiz: 11, 12, 25

@@ 6 | Worked example: splitting an online shop
Simple: You have one large shop program and must cut it into services. Where do you cut? Listen to what the business does: take orders, store goods, charge cards, send parcels. Work that changes together stays together. Each part gets its own data. Then you move one small part first.
Like: One shop, cut step by step
- notebook-pen > truck | Write down the verbs of the business: browse, order, reserve, charge, ship, tell.
- database database database | Give each part its own data. Orders keeps a copy of the product name and the price.
- hourglass=stock mail=later | Decide who waits. Orders waits for the stock. The email only needs the event "order paid".
- bell* > package~ | Move a small part first, such as notifications. Orders, in the centre, comes last.
Remember:
- "Product" means pictures in Catalog, a count in Inventory and a box in Shipping. Do not build one shared class.
- Never call another service once per line of a list. Copy what you need, or ask for many IDs in one call.
- If one small team would own all the services, modules inside one program may be the better design.
Quiz: none

@@ 7 | Docker and configuration
Simple: A program works on your laptop and fails on the server, because something there is different. Docker packs the program and its libraries into one image. Test and production then start the same image as a container, a running copy of it. Only the settings come from outside.
Like: A band on tour
- guitar cable! > music~ | At home the band sounds great. In the next town, the cables there do not fit. | The server has other libraries than your laptop
- guitar cable > package* | Now everything travels in one case. On every stage they open the same case. | An image: the app, its runtime and its libraries
- package > key* map-pin | Only the address and the door code come from the host in each town. | Settings and passwords come from outside the image
Breaks: Each band has its own stage. Containers on one machine share its Linux kernel, so the walls are thinner than between virtual machines.
Remember:
- Inside a container, localhost is the container itself. Use the service name, such as db, to reach the database.
- In the Dockerfile, the build recipe, copy the list of libraries before your code. Then a code change does not load them again.
- A password in an image stays there, even if a later step deletes the file. Use a secret manager.
Quiz: 14, 15, 16

@@ 8 | Kubernetes with real YAML
Simple: Docker runs containers on one machine. With many machines, somebody must choose where each container runs and replace the ones that fail. Kubernetes does this. You write down what you want, for example three copies. It compares this with reality all the time and repairs the difference.
Like: The breakfast buffet with three coffee pots
- coffee coffee coffee | A note says: "Always three full pots." The helper keeps checking. | The desired state: three copies, called Pods
- coffee=2 coffee!=broken coffee*=new | One pot breaks. The helper sees two and brings another. | A failed Pod is replaced
- hourglass coffee~ | A new pot is still brewing. It stays in the kitchen until it is ready. | The readiness probe: no traffic before it passes
- users > coffee*=6 | Many guests come. The note changes to six pots. | The autoscaler asks for more Pods
Remember:
- A failing readiness probe only stops the traffic. A failing liveness probe restarts the container.
- Never check the database in the liveness probe. One slow minute there can restart all your Pods.
- Kubernetes kills a container that uses more memory than its limit, and then starts it again.
Quiz: 17, 18, 19

@@ 9 | Kafka from the inside
Simple: Several systems want to read the same events, each at its own speed. Kafka writes events into a log, one after another, and keeps them after reading. Each group of readers remembers its own position. So no group takes anything away from another, and it can read old events again.
Like: The log book of a ship
- pencil > book-open* | The captain writes each event at the end of the book. Nobody tears out a page. | A partition is a log, and new records go to the end
- book-open > bookmark=cook bookmark=doctor | The cook and the doctor read the same book. Each one has a bookmark. | Each consumer group has its own offset
- moon bookmark! > repeat | The cook falls asleep before moving the bookmark, and reads the same page again. | A crash before the commit: records are processed twice
Breaks: A ship has one book. A Kafka topic has several, called partitions. The order is kept only inside one of them.
Remember:
- Use a key such as the order ID. Then all events of one order go to one partition and keep their order.
- Do the work first, then save the position. The other way round, a crash skips records.
- Two services that both need every event must use two different consumer groups.
Quiz: 20, 21, 22

@@ 10 | Circuit breaker in code, and the Spring Cloud map
Simple: Your service calls another one, and that one is sick. Every call waits and then fails. A circuit breaker counts the failures. After some of them it stops calling and says "no" at once. After a pause it lets one test call through, to see if the other service is well again.
Like: The broken lift
- hand hand hand! > hourglass | You press the button, wait, and nothing comes. It happens three times. | Closed: calls go through, and failures are counted
- ban* footprints | The caretaker puts up a sign. Now everybody takes the stairs at once. | Open: fail at once, or use another answer
- wrench > check* | Later the caretaker tries one ride. It works, so the sign comes down. | Half-open: one test call decides
Breaks: The words sound the wrong way round. "Closed" is the healthy state, as in an electric circuit: closed means that the current flows.
Remember:
- An open breaker helps both sides: the user gets a fast answer, and the sick service can rest.
- Count timeouts, connection errors and 5xx answers (server errors). A 404 does not mean that the service is sick.
- Older tutorials use the library Hystrix, which gets no new features. For a new Spring (Java) project, take Resilience4j.
Quiz: 5, 23

@@ 11 | Saga and outbox, step by step
Simple: An order runs through several services. The program that leads it can crash at any moment. So it writes down each step before it acts. After a restart it reads its notes and goes on. It may send a command twice, so each command has a number, and the receiver acts only once.
Like: The party planner's notebook
- notebook-pen* > phone-call | Before each call, the planner writes it down: "Step 3: order the cake." | Save the step before you send the command
- user-x! notebook-pen > user | The planner falls ill. A colleague opens the notebook and goes on at step 3. | After a crash, a restart finds the unfinished saga
- phone-call=no.3 > cake* | Was the cake ordered? The colleague orders again with number 3. The baker bakes only one. | The same command ID gives the old result
Breaks: You can cancel a cake, and it is as if nothing happened. After a refund, the customer still sees both the charge and the refund. The history stays.
Remember:
- Save the event in an outbox table, in the same transaction (saved together) as the change. A relay sends it later.
- The relay can send an event twice, but it never loses one. So the reader must check the event ID.
- If undoing a step fails, try again until it works. After many tries, a person gets an alert.
Quiz: 1

@@ 12 | RabbitMQ in practice
Simple: One program has work for others, but they are busy or switched off. RabbitMQ keeps the messages for them. The sender gives each message a key, and rules decide which queues get a copy. If the worker confirms only after the work, a crash of the worker does not lose the message.
Like: The sorting room of a post office
- mail=key > signpost* mailbox mailbox | The sender does not choose a box. A rule in the sorting room looks at the address and decides. | The exchange and its bindings choose the queues
- bike! mail > mailbox | A postman falls off the bike. The letter goes back into the box for a colleague. | No ack (confirmation) came, so the message is delivered again
- mail user* > pen-line | The letter is off the list only when the receiver has signed. | The ack after the work deletes the message
Breaks: A real letter exists once. RabbitMQ can put a copy into several queues, and one message may be delivered twice.
Remember:
- Confirm after the work, not before. Then a crash means a second delivery and not a lost message.
- If no queue fits the key, the message disappears without an error, unless you set the mandatory flag.
- Limit how many open messages one worker may hold. Otherwise one worker takes all, and the others are idle.
Quiz: 6

@@ 14 | RabbitMQ: one order, with retries and dead letters
Simple: The email company is down for ten minutes. Messages fail, but they must not get lost. They also must not be tried a thousand times per second. So a failed message waits in a second queue and then comes back. After five failures it goes to a third queue, and a person looks at it.
Like: The tailor without buttons
- shirt! > repeat | The button shop is closed. The tailor takes the same shirt again and again, and nothing else gets done. | Put back at once, the message fails without a pause
- shirt > clock* shirt | Now this shirt hangs on a "later" rail. The tailor works on other clothes. | A retry queue: the message comes back after a set time
- shirt!=5_times > bell* user | After five tries it goes to a special rail, and the boss is called. | The dead queue, with an alert
Remember:
- After the wait, send the message only to the queue that failed. Otherwise other services get it a second time.
- Use one queue for each waiting time. Messages expire only at the front, so a long wait blocks a short one.
- A quorum queue keeps copies on several servers and needs a majority of them. With 3 members one may fail, with 5 members two.
Quiz: 26, 27, 28

@@ 15 | Moving a monolith to services, step by step
Simple: You want to take payments out of an old, large program while customers keep paying. One big change in one night is too risky. So you go in small steps. Old and new run side by side, you compare their answers, and until the last step you can go back.
Like: A library moves, and stays open
- signpost* > library=old | A guide stands at the door. For now, everybody still goes to the old house. | A proxy (a server in between) sends all requests to the monolith
- book > copy* | Books are copied to the new house. Helpers compare the shelves. | Copy the data, then compare the answers
- user > library*=new | First a few readers go there, then all of them. | Move the reads, then the writes, in small parts
- library~=old > trash-2 | When nobody needs the way back, the old house closes. | Delete the old code, table and sync
Breaks: Readers do not change the books. Customers do change payments. So at each moment, exactly one of the two databases must be the truth.
Remember:
- Routing requests is the easy half. Moving the data is the hard half.
- Send only reads to both sides for a comparison. A charge that is sent twice takes the money twice.
- After the writes move, keep the old database up to date. Otherwise you cannot go back.
Quiz: 29, 30

@@ 16 | From commit to production: tests, CI/CD and GitOps
Simple: Every change can break a program. So a machine builds and tests each change, with the fast checks first. It packs the program once, and this same package goes to test and to production. There it serves a few users first. If their numbers look good, everybody gets it. This is called CI/CD.
Like: A toy factory brings out a new toy
- toy-brick > eye hammer | Each new toy gets a quick look first, and then the long, hard test. | Fast unit tests first, then the slower service tests
- toy-brick > box*=lot_7 | The good batch gets a number. This batch is sold, not a new one made in the same way. | Build the image once and use it everywhere
- box=lot_7 > store* store~ | A few shops sell it first. After enough children have played with it, all shops get it. | A canary needs enough requests before you can judge it
Remember:
- If you build again for production, you release something that nobody has tested.
- GitOps: Git says what should run, and an agent in the cluster (the group of machines) pulls it. Going back is a git revert.
- 300 requests without an error prove almost nothing if normally only 1 of 1,000 fails. Wait for more.
Quiz: 31, 32, 33

@@ 17 | Finding a slow request with OpenTelemetry
Simple: An order takes three seconds, and many services took part. Which one was slow? Each request gets one ID that travels with it. Every service notes when it started and ended. Together these notes are a trace, the path of one request. OpenTelemetry is a common standard for this.
Like: The suitcase that came late
- luggage clock! | Your suitcase arrives three hours late. Nobody can tell you why. | A metric shows only that requests are slow
- luggage tag* > scan-line | So every station scans the tag and notes the time. | The trace ID travels along, and each step is a span
- luggage > hourglass!=2_hours truck | The list shows the gap. The suitcase waited two hours for a free truck. | The request waited for a free database connection
Breaks: An airport can keep every note. A busy system can create more than a billion spans a day, so it keeps only a part of its traces.
Remember:
- Metrics say that something is wrong. A trace says where. Logs say why.
- Never use a user ID as a label of a metric. Each user creates new series, and storage explodes.
- To keep every trace with an error, decide after the trace is complete. This is called tail sampling.
Quiz: 34, 35

@@ 18 | When not to use microservices: the price, and the modular monolith
Simple: Every service costs work each month, even if nobody changes it: updates, alerts, backups. A small team often pays more than it gets back. But you can also have clear borders inside one program. This is a modular monolith. Take a part out only for a reason that a border cannot solve.
Like: Six friends look for a home
- users=6 > house=6 wallet! | Six friends could rent six houses. That means six roofs, six heaters and six bills. | Each service has a fixed cost
- house > door-closed door-closed* | One house with six rooms costs less. Each room has a door, and you knock first. | Modules: use only the public part of another module
- music! > house* house | One friend plays drums every night. That friend gets a separate house. | Take out the part with a very different load or risk
Breaks: A fire in one room hurts the whole house. In the same way, a module that uses all the memory stops the other modules too.
Remember:
- Messy code stays messy when a network is added. Clean the borders inside the program first.
- Let a test check the borders in every build. Without it, they are gone after some months.
- If a page needs six calls and each is slow in 1% of cases, about 6% of the pages are slow.
Quiz: 36, 37

@@ 19 | Who owns the data: queries over several services
Simple: Each fact, such as a customer's name, has one service as its owner. Only the owner changes it. But other services need the name too, for example for a list of orders. They can ask the owner each time, or keep a copy. A copy is quick, but it can be a little old.
Like: The phone list of a club
- book-open* > pencil lock | The club office keeps the phone numbers of all members. Only the office may change them. | One owner for each fact
- clipboard-list* > check building~ | The trainer has a copy on the wall. It helps even when the office is closed. | A copy works while the owner is down
- mail=no.2 mail!=no.1 > clipboard-list | Note 2 arrives before note 1. The trainer sees the numbers and ignores the older one. | Each event has a version, and old ones are skipped
Remember:
- Ask for many IDs in one call. A list of 50 orders then needs 3 calls and not 101.
- You cannot sort orders by customer name if you load only one page. Keep the names in a copy of your own.
- The address on an old order and the customer's address today are two facts. Old bills must not change.
Quiz: 38, 39

@@ 20 | Changing an API or event that others use: versions and contracts
Simple: Services are released at different times. So an old reader can meet a new message and not understand it. You cannot change all services in the same second. So you add the new field beside the old one, wait until every reader has moved, and only then remove the old one.
Like: One recipe, many bakers
- file-text=sugar_2 > cake | A recipe says "sugar: 2". All bakers know that it means spoons. | Many services read the same field
- file-text!=sugar_2 > cake! | Now the author means cups, but the text stays "sugar: 2". All cakes are wrong. | The same name gets a new meaning, such as paise instead of rupees
- file-text file-text* > check=both | Better: a new line "sugar in cups" stands beside the old line until all bakers use it. | Send the old and the new field for a time
Breaks: A baker tastes the mistake. A program calculates with the wrong number, and no error appears.
Remember:
- A new meaning or a new unit needs a new name, such as total_paise.
- Write readers that ignore unknown fields and survive unknown values. They must not crash.
- Each reader writes down which fields it needs. The sender's build checks this and fails before the release.
Quiz: 24, 40, 41
