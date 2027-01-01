@@ 0 | URL shortener
Simple: Long links are hard to send and to type. This service saves the long link under a short code. Whoever opens the short link is sent on to the long one. People open links about 100 times more often than they create them, so finding a code must be very fast.
Like: The cloakroom of a theatre
- shirt > ticket*=4c92 | You hand in your coat and get a small ticket with a number. | The long link is saved under a short code
- ticket > shirt | Later you show the ticket, and the clerk finds your coat at once. | Look up the code, then redirect to the long link
- ticket=1-1000 ticket=1001+ | Two coats must never get the same number. So each clerk gets a separate block of numbers. | Each server reserves a range of 1,000 numbers
Breaks: A cloakroom uses its numbers again the next day. A short code is never given out again, because the old link may still be in letters and messages.
Remember:
- To count clicks, redirect with code 302 (temporary). Browsers may remember a 301 (permanent) and skip your server.
- Seven characters from 62 letters and digits give about 3.5 trillion codes.
- Do not update a counter during the redirect. Put the click into a queue, a waiting line for work, and count it later.
Quiz: 0, 1
@@ 1 | Distributed rate limiter
Simple: One customer with a broken script can send so many requests that all others suffer. A rate limiter counts the requests of each customer and refuses what is over the limit. If you have several servers, they must share one count. Otherwise a customer gets the full limit at each of them.
Like: Ride tickets at a fair
- ticket ticket ticket | Each child has a box for ten ride tickets. Every minute, one new ticket drops in. | A bucket of tokens that fills up again
- ticket > train-front* | One ride costs one ticket. With a full box, a child can ride many times in a row. | Each request takes a token, and short bursts are fine
- box~=empty ban | The box is empty. The guard says: come back in one minute. | Status 429 ("too many requests"), with the time to wait in `Retry-After`
- hand ticket! hand | Two guards see the last ticket at the same time, and both let the child in. | Read and save must be one step that nothing can interrupt: a small script inside the shared store
Remember:
- Read, calculate and save in one step. Otherwise two servers can spend the same token.
- If the full bucket holds a whole minute's limit, the refill on top lets almost twice the limit through in the first minute.
- If the shared store (Redis) is down, let normal requests pass with a local limit, but refuse login and code attempts.
Quiz: 7, 8
@@ 2 | News feed
Simple: You open the app and want to see the newest posts of 200 friends. Collecting them at this moment would be slow. So each new post is put into a ready list for every follower. For a star with millions of followers this is too much work, so those posts are fetched when you read.
Like: Notes in the mailboxes of a town
- mailbox* mailbox* mailbox* | Your neighbour has news and puts a note into the mailbox of each friend. | Push: the post goes into the list of each follower
- mailbox > mail-open | You open your mailbox, and everything is already there. | Opening the feed reads one ready list
- crown > mailbox! | The mayor would need a note for every person in town. That takes all day. | A star with millions of followers means millions of writes
- mail-open newspaper*=board | So the mayor writes once on the town board, and you look there too. | Pull: posts of stars are added when you read
Remember:
- Push for normal authors, pull for stars. The reader gets both, sorted into one list.
- Keep only post IDs in the lists. Then an edited or deleted post needs no change in millions of lists.
- The lists are only copies. If they are lost, build them again from the posts in the database.
Quiz: 2
@@ 3 | Chat application
Simple: A chat message should arrive within a second, and it must never get lost, even if a phone is offline. So the server saves each message first and says "sent" only after that. Each message of a chat gets a number. With these numbers, a phone notices when one is missing.
Like: Messages at a hotel desk
- user > book-open* check | You leave a message for a guest. The clerk writes it into the book first, and then says "done". | The server saves, then sends the confirmation (ack)
- luggage~ book-open | The guest is out. The message waits in the book. | The receiver is offline, and the message is in the database
- message-square=55 circle-help*=56 message-square=57 | The guest has number 55 and now gets 57. So one is missing, and the guest asks for 56. | The phone sees the gap and asks the server
Breaks: One desk serves the whole hotel. A chat has many servers, so a shared list must say which server holds the connection of each user.
Remember:
- Save first, then confirm. Otherwise a crash loses a message that the sender believes is sent.
- The server gives the numbers that set the order. The clock of a phone can be wrong.
- If the app sends a message again with the same ID, do not save it twice, but confirm it again.
Quiz: 3, 4
@@ 4 | Notification system
Simple: An app sends login codes, order news and advertising by SMS, push and email. A login code is useless if it comes late, but advertising can wait. So urgent and slow messages get separate lines and separate workers. Then a large campaign cannot hold up a code.
Like: A lane for the ambulance
- truck truck truck ambulance! | There is one road for all. The ambulance stands behind a long row of trucks. | A login code waits behind a campaign in one queue
- ambulance* > hospital | Now it has its own lane and passes, while the trucks wait in theirs. | Separate queues for urgent messages, with their own workers (programs that send)
- traffic-cone! ambulance > hospital | The main bridge is closed. The ambulance takes the second bridge. | One provider is down, so switch to a second one
Remember:
- "Sent" means only that the provider took the message. Only its later report, the callback, tells you that it arrived.
- Give login codes an end time and drop them when they are too late to be useful.
- You cannot promise exactly one delivery. Let codes come twice rather than never, and ads the other way.
Quiz: 6
@@ 5 | Ticket booking
Simple: Two people click on the same seat at the same moment, and only one may get it. The database checks the seat and takes it in one step, so there is exactly one winner. The winner has ten minutes to pay. If no payment comes, the seat is free again.
Like: The last guitar in a music shop
- user guitar* user | Two people want the last guitar. The one who takes it from the wall first has it. | One `UPDATE` with a condition: the first changes a row, the second changes none
- sticky-note*=10:15 guitar | The clerk puts a note on it: "reserved until 10:15". Other customers can go on buying. | The hold is saved with an end time. No database lock makes other buyers wait
- sticky-note!=10:15 user | At 10:20 nobody has paid. The note no longer counts, and the next person may have it. | An expired hold is free without any clean-up
- users > door-open | On the day of the big sale, a guard lets in a few people at a time. | The virtual waiting room
Remember:
- Do not check first and change later. One update that changes only a free seat decides who wins.
- Never keep a database lock open while a person pays. Save a hold with an end time.
- If the money comes after the hold has ended, confirm if the seats are still free. Otherwise refund.
Quiz: 5, 9
@@ 6 | Parking lot (low-level design)
Simple: Cars drive in, get a ticket, and pay when they leave. You design the classes for this, the building blocks of the program. The task is small on purpose. It shows whether each class has one clear job, and whether your code stays right when two gates want the last free spot.
Like: A car in the garage
- car > ticket* | At the gate, the garage finds the smallest free spot that fits and prints a ticket. | `ParkingLot` finds the spot, `Spot` knows its size
- ticket clock > banknote | At the exit, the time becomes a price. Each started hour counts. | `Pricing` is a class of its own, so you can replace it
- car car > map-pin!=C1 | Two gates see the last free spot at the same moment. Both send a car there. | Finding and taking a spot must be one step
Remember:
- Put the price rule into its own class. A weekend price is then a new class, and the garage stays the same.
- A lock protects one program. With a computer at each gate, a conditional update in the database decides.
- Cars and trucks differ only in size here. A size value is enough, and you need no class for each type.
Quiz: 10, 11
@@ 7 | LRU cache (low-level design)
Simple: A cache keeps a few items in fast memory, so that they need not be loaded again. When it is full, this one removes the item that nobody has used for the longest time. The hard part is speed: finding any item and knowing the oldest one must both work in one step.
Like: A desk with room for two books
- book*=B book=A | You had book A, then book B. The one you used last always lies on the left. | A list in the order of use, newest first
- book*=A book=B | You read A again, so you move it to the left. Now B is the oldest. | `get` moves the item to the front
- book*=C book=A trash-2=B | Book C arrives, and there is no room. B must go, because you used it least recently. | `put` removes the last item of the list
Breaks: You find a book with one look. A program would search the whole list, so it also needs a map that leads from the key straight to the item.
Remember:
- The map finds the item, and the doubly linked list keeps the order. Both steps stay equally quick in a large cache: O(1).
- `get` changes the order, so it is a write. A lock that lets many readers in is wrong here.
- Save the key inside the list item too. You need it to delete the map entry of the oldest item.
Quiz: 12, 13, 14
@@ 8 | File storage and sync (Dropbox)
Simple: You change a small part of a large file, and your other devices need the new version in seconds. Sending the whole file again would be slow. So the file is cut into pieces, and only new pieces are sent. If two devices changed the same file offline, both versions are kept.
Like: The same binder in two offices
- file-text file-text pencil*=3 | Two offices have the same thick binder. You change only chapter 3. | The file is cut into chunks, and one of them changed
- file-text*=3 > building | You send chapter 3 to the other office, and not the whole binder. | Only chunks that the storage does not have are uploaded
- file-text=3_yours file-text=3_mine | Both offices changed chapter 3 without knowing it. Nobody throws one away, both are kept. | The server refuses the second version (409, conflict), and the app keeps it as a second copy
Breaks: Chapters keep their borders. With pieces of a fixed size, one new letter at the start moves all borders, and every piece looks new.
Remember:
- Send the pieces directly to object storage, a store for large files. The database keeps only names, versions and lists of chunks.
- Cut where the content itself shows a pattern. Then one new byte changes one chunk and not all.
- Each upload says on which version it is based. If that is no longer the newest, refuse it.
Quiz: 15, 16
@@ 9 | Video streaming
Simple: A video should start quickly and keep playing, even when the network gets weak. So each video is prepared in several sizes and cut into pieces of a few seconds. The player loads one piece after the other. When the network gets slow, it asks for a smaller size.
Like: A film on a train journey
- film > scissors film film | After the upload, the film is cut into short pieces. Each piece is made in several sizes. | Workers create segments in 360p, 720p and 1080p
- smartphone film=720p film=720p | In the station the phone loads sharp pieces, and always some seconds ahead. | The player keeps a buffer
- train-front wifi! > film*=360p | In the tunnel it asks for small pieces. The picture gets softer, but it does not stop. | Adaptive bitrate: the player picks the size of each segment
Remember:
- The player chooses the size, not the server. The pieces are normal files, so any CDN (servers near the viewers) can deliver them.
- 100,000 viewers at 3 Mbit/s need 300 Gbit/s. Only a CDN can send that much.
- Uploading and watching are two separate systems that share only the storage. Say this early.
Quiz: 17, 18
@@ 10 | Ride hailing (Uber-style)
Simple: A rider needs a free car nearby, and hundreds of thousands of cars report their place every few seconds. So the map is cut into small fields, and the app looks only at the fields around the rider. The trip itself is saved with great care, because no driver may get two trips.
Like: Is there a doctor in the stadium?
- users users search! | Somebody in a full stadium needs a doctor. Asking every single person takes far too long. | Measuring the distance to every driver
- grid-3x3* stethoscope | So you ask in your own block and in the blocks around it. One may sit right across the line. | Search the cell of the rider and its 8 neighbours
- timer stethoscope | You ask one doctor, who has ten seconds to say yes. Then you ask the next one. | An offer with a time limit
- stethoscope* user lock | The doctor is with a patient now. Nobody else can call this doctor away. | A unique rule: one active trip for each driver
Breaks: People in a stadium stay in their seats. Cars move, so a position that is 30 seconds old is thrown away.
Remember:
- Positions are many and soon worthless, so keep them in memory. If they are lost, new ones come in seconds.
- Always search the neighbour cells too. A car can be 30 metres away and still be in another cell.
- Rank cars by travel time and not by distance. A car on the other side of a river is not near.
Quiz: 19, 20, 21
@@ 11 | E-commerce checkout
Simple: A shop must not sell what it does not have, and it must not charge a customer twice. So it puts the goods aside when the order is placed, for about 15 minutes. If the answer about the payment gets lost, the shop does not guess. It asks the payment provider.
Like: Ordering flowers by phone
- flower* > inbox | You order roses. The florist puts them aside, so that nobody else can buy them. | Reserve the stock and save the order in one transaction: both happen, or neither
- landmark phone-off! | You pay at the bank, and then the line breaks. Did the money arrive? The florist cannot know. | A timeout means that the result is unknown
- phone > landmark* | The florist does not ask you to pay again, but calls the bank first. | Ask the provider for the status before you try again
- clock > flower | After 15 minutes without money, the flowers go back into the shop. | The order expires, and the stock is free again
Remember:
- Copy the price into the order. If the shop changes it tomorrow, old orders must stay as they were.
- A payment call without an answer is "unknown", never "failed". A blind second try can charge twice.
- Call the payment provider outside the database transaction. A slow answer would hold the locks for seconds.
Quiz: 22, 23
@@ 12 | Search autocomplete
Simple: You type "ca", and a list with "cat videos" should appear at once. Finding and sorting millions of words after each key would be too slow. So a job prepares the ten best answers for every beginning of a word. While you type, the service only looks up a ready list.
Like: Cards at a railway counter
- user > book! | You say "Mum...", and the clerk goes through the whole list of stations. That takes too long. | Sort all matches again for each key
- moon > sticky-note sticky-note | So each night the clerk writes a card for every beginning, with the most popular stations. | A job builds the top 10 for each prefix
- user > sticky-note*=Mum | The next day, one look at the card "Mum" is enough. | One lookup in a key-value store
Breaks: A card from last night does not know the news of today. So a second small list, made every few minutes, adds fresh topics.
Remember:
- Nearly all work here is reading. So do the hard work in advance, and make each read one lookup.
- Wait about 150 ms after the last key, and ignore an old answer that no longer fits the text.
- Show only terms that many different people searched. Otherwise a private name could appear.
Quiz: none
@@ 13 | Splitwise (low-level design)
Simple: Friends pay for each other, and in the end nobody knows who owes what. The app saves every expense. Then it calculates one number for each person: what they paid, minus their share. From these numbers it finds a few payments that make everybody even.
Like: Three friends and a pizza
- pizza=10.00 user=3.34 user=3.33 user=3.33 | Three friends share 10.00. With 3.33 each, 0.01 is missing. So one of them pays 3.34. | The shares must add up to the total
- user*=+600 user=-150 user=-450 | After some more expenses, Asha should get 600, Ben owes 150 and Chen owes 450. | The net balance of each person. The sum is 0
- user=Ben user=Chen > user*=Asha | Ben pays Asha 150 and Chen pays Asha 450. Two payments, and all are even. | Match the person who owes most with the one who gets most
Remember:
- Store money as whole numbers in the smallest unit, and refuse shares that do not add up to the total.
- All net balances together are always 0. This is a quick test for your code.
- A repayment is a new row. Never overwrite a balance, or two people can erase each other's change.
Quiz: none
@@ 15 | Payment system and wallet with a ledger
Simple: Money must never appear, disappear or move twice. So the system does not keep only a balance. It writes down every movement as two lines: minus for one account, plus for the other. If they do not add up to zero, you know that something is wrong.
Like: A notebook for shared money
- user=-200 > user=+200 | You give a friend 200. The notebook gets two lines: minus 200 for you, plus 200 for the friend. | Double entry: each transfer adds up to 0
- eraser! plus*=new_line | One line was wrong. You do not rub it out, but add a new line that takes it back. | Correct with a new transfer in the other direction
- search notebook-pen* | 100 seem to be missing. The lines show every movement. A total alone could not explain it. | The entries are the truth, the balance is a fast copy
- notebook-pen equal landmark | Each evening you compare the notebook with the bank, line by line. | Reconciliation with the report of the provider
Remember:
- Never change or delete an entry. A correction is a new transfer, so the history shows both.
- When a user adds money by card, raise the balance only after success is confirmed. A timeout means "unknown".
- Compare your entries with the report of the provider every day. Do not trust your own code with money.
Quiz: 24, 25
@@ 16 | Distributed key-value store
Simple: This store saves each value under a name, its key. One machine is too small and can break, so the keys are spread over many machines, and three of them hold each value. A write is confirmed when two have it. A read asks two, so at least one of them knows the newest confirmed value.
Like: Telling three friends about a party
- user > user*=ok user*=ok user~ | You tell three friends the new time. Two answer "got it", and that is enough for you. | Three copies, and a write needs two answers
- user~=7_pm user*=8_pm | Somebody asks two of the three. One may still have the old time, but the other knows the new one. | A read asks two copies, so the groups overlap
- calendar!=off user~=away | The party is off, but one friend was away and still invites people. A newer note "off" must win. | A tombstone: a mark that says "deleted"
Breaks: Friends remember which news came last. Machines compare versions or times, and their clocks are never quite equal.
Remember:
- Of 3 copies (N), any 2 for writing (W) and any 2 for reading (R) share at least one. The rule is W + R > N.
- If a remainder (`hash % 4`) picks the machine, a fifth one moves about 80% of the keys. Consistent hashing, a ring, moves about 20%.
- A delete must leave a mark. Otherwise a machine that was offline brings the old value back.
Quiz: 26, 27, 28
@@ 17 | Web crawler
Simple: A search engine needs copies of many web pages. A crawler opens a page, saves it, collects its links and then opens those. Speed is not the hardest part. The crawler must not flood a small website with requests, must not run in circles, and must go on after a crash.
Like: Collecting old stories in a village
- house > house house | You ask at one door, write down the story, and hear which doors to try next. | Save the page, and add its links to the list
- house clock house | You do not ring the same bell 200 times in a row. Each house gets a rest before the next visit. | One queue for each website, with a delay
- notebook-pen search house~ | Before each visit you look at your list. Have I been here before? | A set of URLs that were already seen
Breaks: A village has a last house. Some websites never end, such as a calendar with a "next month" link. So set a limit of pages for each site.
Remember:
- Keep one queue for each website and ask it slowly. One page can hold 200 links to its own site.
- A Bloom filter remembers seen URLs in little memory. "Not seen" is certain, but "seen" can be a false alarm.
- First read `robots.txt`, the site's rules for crawlers. Slow down when a site answers 429 or 503 (too busy).
Quiz: 29, 30
@@ 18 | Hotel booking
Simple: A hotel guest books a type of room for several nights, and not one exact room. So the system counts, for each night, how many rooms of this type are taken. A booking works only if every night has a room left. If one night is full, the whole booking is undone.
Like: Three nights in January
- bed=10 bed=11 bed=12 | You stay from 10 to 13 January. That is three nights, because you leave on the 13th. | One row for each room type and night
- bed*=10 bed!=11 bed*=12 | The system takes one room for each night. But the 11th is full, so only two nights work. | The update changes 2 rows, and 3 were needed
- undo-2* bed~=10 bed~=12 | Two nights of three are no use to you. So the 10th and the 12th are given back. | The transaction is rolled back
Remember:
- Compare the number of changed rows with the number of nights. To forget this is the classic bug.
- The day of departure is not a night. Save a night as a date in the city of the hotel.
- The search page may be some seconds old. The booking step checks the real numbers.
Quiz: 31
@@ 19 | Vending machine (low-level design)
Simple: A machine takes coins, gives you a snack and returns the change. But it has only a few coins for change, and a snack can get stuck. So it must check everything it can before the motor turns. A snack that has fallen cannot be taken back.
Like: Change for a snack
- coins=100 > cookie=40 | You put in 100 and choose a snack for 40. The machine must give back 60. | The machine holds your money and checks your choice
- coins!=50 circle-help=10 | It has some 50s and three 20s. If it takes a 50 first, it cannot give the last 10. | "Largest coin first" fails when coins are limited
- coins*=20 coins*=20 coins*=20 | Without the 50 it works: three times 20 is 60. Only now the motor turns. | Try fewer large coins, and act after all checks
Remember:
- "Largest coin first" can fail although the right coins are there. The program must go back and try again.
- Check product, money and change first, and turn the motor last.
- For three states, one field is enough. Use a class for each state when each has much behaviour of its own.
Quiz: 32
@@ 20 | Distributed job scheduler
Simple: "Send this report every day at nine" must work even if a server dies at 08:59. So the jobs are kept in a database and not on one server. A worker takes a job for a limited time. If the worker dies, this time runs out, and another worker does the job.
Like: Watering a shared garden
- list-checks*=9:00 flower | The garden has a list: "roses, today, 9:00". This line can exist only once. | A unique key on job and planned time
- user hourglass*=1_hour | A helper signs for the task. The signature is valid for one hour. | A lease: a lock that ends by itself
- user!=try_1 user*=try_2 | The helper falls asleep. The hour ends, and a second helper signs with "try 2". | The next claim raises the attempt number
- user~=try_1 ban | The first one wakes up and wants to tick it off. The list says "try 2", so this does not count. | The old attempt number changes no row
Breaks: Watering twice does little harm. Sending an invoice twice does. So a job must be built in a way that a second run changes nothing.
Remember:
- A job can run twice, because a worker can finish the work and die before it reports. Plan for it.
- The unique key on job and planned time stops two schedulers from creating the same run.
- A job that did not run makes no error. So send an alert when an expected run is missing.
Quiz: 33, 34
@@ 21 | Collaborative document editor
Simple: Two people type in one document at the same time. If each one saved the whole text, one would erase the work of the other. So they send only small changes, such as "insert s at the front". One server puts the changes in order and corrects places that have moved.
Like: A broken chair in a row
- armchair=1 armchair=2 armchair!=3 | A row has three chairs. Your friend calls: "Take away number 3, it is broken." | Ben deletes the last letter of "cat"
- armchair*=new armchair armchair armchair! | At the same moment you put a new chair at the front. The broken one is now number 4. | Asha inserts "s" in front, and all positions move
- user=3 > user*=4 > trash-2 | The person in charge heard both of you and says: "Then take away number 4." | The server transforms the second edit
Breaks: Programs count places from 0. So the "t" in "cat" has position 2, and after the insert it has position 3.
Remember:
- All people of one document are connected to one server, because one place must set the order.
- The server saves an edit before it confirms it. Until then, the app keeps the edit and can send it again.
- All people get the same text, but perhaps not a good one. Two rewrites of one sentence can get mixed.
Quiz: 35, 36
@@ 22 | Ad click counting: streaming numbers that people pay for
Simple: Advertisers pay for each click, so the count must be right, but they also want to see it within a minute. That is why there are two counts. A quick one adds up clicks as they arrive. At night a second one reads all saved clicks again, and only this one is for the invoice.
Like: Election night
- vote > monitor* | In the evening, votes are counted as they come in, and the screen shows a first result. | The stream job and the dashboard
- mail clock=wait | Some letters were posted in time and come a little late. So the count waits for a moment. | Count by the time of the click, and wait for late events
- id-card vote vote! | One voter number appears twice. It counts only once. | The click ID removes repeats
- archive search check* | The next day all papers are counted again. Only this result is official. | The nightly job reads the raw clicks for the invoice
Remember:
- Count a click in the minute when it happened, and not in the minute when it arrived.
- Write "the total is 120" and never "add 120". Then a repeated write after a crash does no harm.
- Keep the raw clicks. You can count them again, but you cannot turn counts back into clicks.
Quiz: 37, 38
@@ 23 | Online judge: running code from strangers
Simple: Users send you programs, and your machines run them and say whether the answers are right. But some strangers will try to break in or to block everything. So each program runs in a closed box: no network, no passwords, and limits for time and memory. The box is thrown away after use.
Like: An exam in an empty room
- user door-closed* | A student gets one question and sits alone in a room, without phone or books. | The sandbox: one input, no network, no passwords
- moon alarm-clock* | The student falls asleep. If only writing time counted, the exam would never end. | Sleep uses no CPU time, so a second limit on the normal clock is needed
- file-text > user*=teacher | The solutions are with the teacher outside. The student never sees them. | The worker compares the output outside the sandbox
- recycle door-open | The room is cleaned before the next student comes in. | A new sandbox for the next submission
Breaks: A student cannot walk through a wall. A program may find a bug in the kernel, the core of the system, which it shares with your machine. So add a small virtual machine as a second wall.
Remember:
- Set two time limits: one for computing time and one on the normal clock, kept by the judge.
- A normal container (a closed box for a program) is not enough for foreign code, because it shares the kernel of the machine.
- If the judge itself has a fault, say "judge error" and never "wrong answer".
Quiz: 39, 40
