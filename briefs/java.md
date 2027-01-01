@@ 0 | From source to a running class
Simple: You write Java as text, but a processor understands only its own machine code. So Java first turns the text into bytecode, a language for an imaginary computer. A program called the JVM then runs this bytecode on your real computer. It loads each part, called a class, when it is first needed.
Like: One play, staged in many theatres
- pen-line > file-text* | A writer prints one script. It is the same for every theatre. | javac turns source code into bytecode
- file-text > landmark | Each theatre stages the script with its own people. | Each system has its own JVM for the same bytecode
- user~ > user* | An actor is called in when the role first comes up. | A class is loaded at its first use
- file-text > user-x! | One actor is missing. Nobody notices before that scene begins. | A missing class or method fails only when it is used
Breaks: Actors read the same script every evening. The JVM gets faster while it runs, because it turns busy parts into machine code.
Remember:
- Bytecode is the same everywhere. The JVM is different for each system.
- A wrong library version can stay hidden for days, until a rare path runs first.
- When you see NoClassDefFoundError, search the log for an earlier ExceptionInInitializerError. It has the real cause.
Quiz: 0, 1, 2

@@ 1 | The JIT compiler and warm-up
Simple: At the start, Java reads your program one small instruction at a time, and that is slow. Meanwhile it counts which parts run often. It turns those parts into fast machine code while the program runs. So a Java service needs some time before it is fast.
Like: A translator who writes cards
- mail > book-open user | A translator looks up every word of a letter in the dictionary. This is slow. | The interpreter runs bytecode step by step
- mail mail mail > id-card* | The same letter comes again and again, so the translator writes a ready card. | The JIT compiles busy methods to machine code
- mail*=new id-card! > book-open | One day a sentence is different. The card is useless, so back to the dictionary. | Deoptimisation: a guess was wrong, run slowly again
Breaks: The translator stops work to write a card. Java compiles in the background, and the slow version keeps running until the fast one is ready.
Remember:
- Send warm-up requests to a new server before it gets real traffic.
- Small methods are good: the compiler can copy them into the caller and simplify both.
- The compiler itself needs CPU, so a tight CPU limit makes the slow phase longer.
Quiz: 3, 4, 5

@@ 2 | Memory areas, object layout and the container
Simple: A Java program keeps its objects in an area called the heap. But it also needs memory for its threads, its compiled code and its own tables. The system limits all of this together. If you give the whole limit to the heap, the system can kill the program.
Like: A suitcase on the airport scale
- shirt shirt > luggage | You fill the suitcase with clothes up to the allowed weight. | The heap gets nearly all of the memory limit
- luggage umbrella book > weight! | But the suitcase itself, the umbrella and the books are weighed too. | Threads, compiled code and buffers count as well
- shirt luggage > badge-check* | You pack fewer clothes and leave room for the rest. Now it passes. | A smaller heap, for example 60% of the limit
Breaks: At the airport somebody tells you the problem. The system kills the process without any line in the Java log. You see only exit code 137.
Remember:
- The limit counts the whole process, not only the heap. A larger heap can make the problem worse.
- A container is a limited box for a program. Without a setting, Java takes only a quarter of its memory for the heap.
- Small objects are expensive: an Integer holds 4 bytes of data and takes 16.
Quiz: 6, 7, 9

@@ 3 | Garbage collection: what happens step by step
Simple: A program creates many objects and soon forgets most of them. Java finds the objects that the program can still reach, and reuses the memory of all others. You never free memory by hand. The price is some CPU time and short moments when the program must stop.
Like: Clearing a full desk
- file-text file-text* file-text | Your desk is full of notes. Only a few belong to work that is still open. | Eden, the area for new objects, is full. Few of them are still reachable
- file-text* > folder | You do not sort the old notes. You only move the few useful ones to a folder. | A young collection, the quick cleaning of this area, copies the survivors
- eraser file-text~ | Then you wipe the whole desk in one go. It is empty again. | The whole area is free, whatever was in it
- folder > archive | A note that stays useful many times goes to the archive. | Long-living objects move to the old generation
Breaks: You can work on while you think about a note. In the simple collectors, all threads of the program stop until the move is finished.
Remember:
- In a young collection, garbage costs nothing. Survivors cost time, because they must be copied.
- Java asks "can the program still reach it?". Two objects that only know each other are both removed.
- Objects should live very short or very long. Those that die in the middle cost the most.
Quiz: 10, 11, 12

@@ 4 | The collectors: G1, ZGC and friends, logs and tuning
Simple: Cleaning up memory costs something. Either your program stops for a while, or the cleaning takes processor time beside your work, or you need more memory. Java offers several collectors, which are different ways to clean. You choose by what hurts you most.
Like: Cleaning a train station
- door-closed > users* | Close the station and clean with everybody. Done soonest, but no train runs. | Parallel: best total speed, long pauses
- clock > grid-3x3* | Close often, but only briefly. Each time clean a few parts, the dirtiest first. | G1: short pauses, region by region
- train-front* user | Clean while the trains run. Nearly no stop, but you pay extra staff. | ZGC: pauses below 1 ms, but it needs CPU
Breaks: A station has a quiet night. A server often has none, so a collector that works beside the program must always find free CPU.
Remember:
- G1 is the default and right for most services. Change only when the log shows that pauses are the problem.
- Parallel fits a nightly job. ZGC fits a service with a strict limit on waiting time.
- First set a goal and create fewer objects. Change flags last, one at a time.
Quiz: 13, 14, 15

@@ 5 | Memory leaks, reference types and OutOfMemoryError
Simple: Java removes only objects that the program cannot reach any more. If a list or map still holds an object that nobody needs, it stays for ever. This is a memory leak. Memory fills up slowly until the program fails, often in a part that did nothing wrong.
Like: The coat room that never forgets
- shirt > ticket* | Each coat gets a ticket on the board. The cleaner removes only coats without one. | An object stays while something refers to it
- user shirt! | A guest goes home without the coat. The ticket stays on the board. | Nobody removes the entry from the map
- shirt! shirt! user-x | Weeks later all hooks are full. A new guest is sent away and did nothing wrong. | OutOfMemoryError hits whoever asks next
- clock > trash-2* | The fix: a limit for the room and an end time for each ticket. | A cache with a maximum size and an expiry
Remember:
- Look at the memory after each full cleaning. If this lowest point keeps rising, you have a leak.
- A weak reference does not keep an object alive, a normal one does. So each collection that lives long needs a limit.
- A ThreadLocal is a value kept for one thread. In a thread pool, clear it in finally, or the next user may see old data.
Quiz: 16, 17, 18

@@ 6 | Values, objects, strings and the equals contract
Simple: A Java variable holds either a plain value, such as a number, or a reference. A reference says where an object is. So there are two questions: "is it the same object?" and "does it have the same content?". Many bugs come from asking the wrong one.
Like: Houses and notes with addresses
- sticky-note=2 > house | Your note and a second note have the same address. Both lead to one house. | `==` asks: do both references point to one object?
- house equal house | Two houses are built from the same plan. They look equal, but they are two houses. | `equals` asks: is the content the same?
- paintbrush > house* | You give a painter a copy of your note. The painter can change your real house. | A method can change the object you pass
- sticky-note=new sticky-note* | The painter writes a new address on the copy. Your own note stays the same. | A new assignment inside a method stays inside
Remember:
- Compare objects with `equals`. With `==`, Integer values up to 127 look right in tests, and larger ones then fail.
- Write equals and hashCode from the same fields. A HashMap searches by hashCode first. A record, a class for fixed data, has both.
- Never change a field that equals uses while the object is in a HashSet or is a map key.
Quiz: 19, 20, 21

@@ 7 | Types in modern Java: generics, records, sealed, patterns, exceptions
Simple: A type tells the compiler what a value can be. The compiler is the program that checks and translates your code. The more exactly you describe your data, the more mistakes it finds before anything runs. Modern Java can even list all possible results and check that you handled each one.
Like: A form with too few boxes
- clipboard=yes/no user | A courier must tick "paid" or "not paid". But today the courier does not know. | A boolean has room for only two results
- x=not_paid > credit-card! | The courier ticks "not paid". The office asks again, and the customer pays twice. | A timeout was treated as a refusal
- list-checks*=3_boxes > badge-check | The new form has a box "unknown". The office must have a rule for each box. | A sealed type lists all its cases, and the compiler wants each one handled
Breaks: The office can check a form at any time. The compiler checks only before the run. Generics such as `List<String>` are for the compiler: a running list no longer knows its type.
Remember:
- Patterns let a switch choose by type. Leave out default with a sealed type: then a forgotten new case does not compile.
- A record is a short class whose fields never change. A list inside it still can, so copy the list in the constructor.
- When you throw a new exception, always pass the old one as its cause.
Quiz: 22, 23

@@ 8 | HashMap and ConcurrentHashMap from the inside
Simple: A HashMap finds a value by its key without searching through everything. It calculates a number from the key, and this number says where to look. But if two threads, workers inside one program, write at once, entries can get lost without any error. ConcurrentHashMap is the safe version for several threads.
Like: The drawers of a pharmacy
- calculator > archive* | From the name of a medicine you calculate a drawer number, and open only that one. | The hash code of the key gives the bucket
- archive > pill=2 | Two medicines share the drawer. You read the names to find yours. | Collision: entries are compared with equals
- archive! > archive*=x2 | The drawers get too full, so the pharmacy doubles their number. | Above 75% the table doubles
- users > pill! | Two helpers fill one drawer at once, and a box gets lost. | HashMap has no locks, so entries disappear
Breaks: A helper would notice a lost box. HashMap throws no exception when two threads damage it, and even its size can be wrong.
Remember:
- The speed depends on good hash codes. If all keys land in the same place, each search gets slow.
- With several threads use ConcurrentHashMap. Reading takes no lock, and writing locks at most one bucket.
- `get` followed by `put` is two steps, also in ConcurrentHashMap. Use `merge` or `compute` to count safely.
Quiz: 24, 26, 27

@@ 9 | The other collections, and how to choose
Simple: Java has many classes that hold a group of objects. They differ in how the objects lie in memory, and so in which question they answer quickly. Ask first what you need: the tenth item, the smallest item, or the nearest smaller key. Then the choice is easy.
Like: Three ways to store parcels
- hash package package* | Parcels stand in numbered places. You walk straight to place 40. | ArrayList: fast by index, close together in memory
- package > footprints package | Parcels lie all over town. Each one says only where the next one is. | LinkedList: every step is a walk
- calendar package* package | Parcels are sorted by date. You quickly find the last one before Tuesday. | TreeMap: finds neighbours of a key
Breaks: A new parcel in the middle of a full shelf sounds like much work. A computer moves the whole row in one fast copy, so ArrayList still wins.
Remember:
- Take ArrayList for a list and ArrayDeque for a queue or a stack. LinkedList is rarely the right answer.
- A PriorityQueue knows only its smallest element. A loop over it does not give sorted order.
- Do not remove elements inside a for-each loop. Use removeIf, which skips nothing.
Quiz: 28, 29

@@ 10 | Lambdas and streams: how they run, and the shared pool trap
Simple: A stream is a chain of steps for many elements, such as "keep the large orders, then take their city". The steps only describe the work. It starts when somebody asks for the result. Streams can also use several threads, but all parts of the program share those threads.
Like: A fruit juice stand
- clipboard-list apple~ | The plan says wash, peel, press. No guest is there, so nobody starts. | filter and map take lambdas, small functions without a name, and only describe the work
- apple > glass-water* | A guest orders. Apples go through all steps one by one, until the glass is full. | The last step starts it, and it can stop early
- users~ > truck! | All stands share a few helpers. If they wait for a truck, every stand waits. | Parallel streams share one thread pool
Remember:
- Without a last step such as collect or toList, nothing runs at all.
- Never wait for a network call in a parallel stream. It blocks threads that the whole program shares.
- parallel() helps only with much pure calculation, and only when processors are free.
Quiz: 30, 31

@@ 11 | Monitors, the Java Memory Model and java.util.concurrent locks
Simple: A program can have several workers, called threads. When one changes a value, another may not see the change, or see it much later. Rules, the Java Memory Model, say when a change must be visible. Locks and the word volatile are the usual ways to get this promise. A lock also lets only one thread in at a time.
Like: The baker and the door sign
- eye > signpost=open | A baker looks at the sign once in the morning: open. So the baker bakes. | A thread reads a plain field once and remembers it
- signpost*=closed cooking-pot! | At noon somebody turns the sign to "closed". The baker never looks again. | The change is not seen, and the loop never ends
- eye eye > signpost* | New rule: look at the sign before each bread. | volatile: each read sees the latest write
Breaks: The baker is careless. Java is not: without volatile or a lock, the rules allow the compiler to read the field only once.
Remember:
- Every object has a monitor, its own lock. Who locks it sees all changes made before the last unlock.
- volatile makes a change visible. It does not make `count++` safe, because that is three steps.
- A lock is cheap when nobody else wants it. Threads that fight for the same lock are the expensive part.
Quiz: 32, 33, 34

@@ 12 | Executors, futures and the ways they fail silently
Simple: Instead of starting a new thread for each task, a program hands its tasks to an executor. Its pool, a team of threads, is used again and again. This saves time. But a task that fails in a pool often tells nobody. You must ask for its result, or write down the error yourself.
Like: The helper who never complains
- user > clipboard-list user | You give a helper a job, and you go on with your own work. | submit hands a task to a pool
- x! > sticky-note inbox~ | The job goes wrong. The helper leaves a note in a tray that nobody opens. | The exception sits in the Future, the box for the result, until `get()`
- calendar > eraser! | A daily job fails once. It is silently removed from the calendar for ever. | A scheduled task that throws never runs again
Remember:
- Catch and log every exception inside a scheduled task. One error stops it for ever.
- Give each pool a limited queue. Without a limit, waiting tasks can fill the whole memory.
- A time limit on a CompletableFuture ends the waiting, not the work. The call itself needs a limit too.
Quiz: 35, 48

@@ 13 | Virtual threads, structured concurrency and scoped values
Simple: A server often waits for a database or another service. A normal thread is expensive, and it can do nothing else while it waits. A virtual thread is very light. It runs on a normal thread, its carrier, and leaves it while it waits. So one program can wait for very many answers at once.
Like: The chairs of a hairdresser
- user user > armchair! | Guests sit in the few chairs while their hair colour works. New guests must wait. | Platform threads are blocked while they wait
- user > sofa armchair* | Now guests wait on the sofa. The chair is free for the next one. | A waiting virtual thread leaves its carrier
- alarm-clock > user armchair | When the colour is ready, the guest takes any free chair. | It continues, maybe on another carrier
Breaks: A guest who needs a long haircut keeps the chair. In the same way, a virtual thread that calculates keeps its carrier until it is done.
Remember:
- Virtual threads make waiting cheap, not calculation. Do not put them in a pool: create one for each task.
- Structured concurrency ends all subtasks with their block. A scoped value shares data only inside a block.
- The old pool also protected the database. Put a limit in front of it, such as a Semaphore.
Quiz: 36, 37

@@ 14 | Input and output: streams, buffers, selectors, Netty and zero copy
Simple: Your program cannot read a file or the network itself. It must ask the operating system, and each question costs time. So good programs ask rarely and take a lot at once. And one thread can watch many connections, instead of waiting at each one.
Like: Buying eggs
- footprints store > egg | You walk to the shop for one egg, go home, and walk again for the next one. | One system call for each byte
- store > package refrigerator* | You buy a whole box. The next eggs come from your own fridge. | A buffer fetches 8 KB and answers from memory
- phone-call* store store | You order in many shops. One phone at home tells you which order is ready. | A selector: one thread watches many network connections
Breaks: If you talk to one shop for an hour, you miss the other calls. In the same way, a slow job on an event loop stops all its connections.
Remember:
- Zero copy sends a file to the network without passing through your program. It does not help with TLS, encryption, in Java.
- One read can return fewer bytes than you asked for, so read in a loop.
- Netty is a library where one thread, an event loop, serves many connections. Never block it: all its other connections wait.
Quiz: 38, 39

@@ 15 | Spring from the inside: beans, proxies, transactions, one request
Simple: Spring creates the objects of your program, called beans, and connects them. Around some it puts a wrapper, a proxy, which works before and after your method. For example, it makes sure that database changes are saved together or not at all. This is a transaction. Calls that miss the proxy get none of this.
Like: The front desk of an office
- user > bell door-open | A visitor must pass the front desk to reach an office. | A call from outside reaches the proxy first
- bell* > notebook-pen | The desk opens a record before the visit and closes it afterwards. | The proxy begins and commits the transaction
- user > user notebook-pen! | A colleague inside asks the next colleague. The desk sees nothing and records nothing. | `this.method()` skips the proxy
Remember:
- `@Transactional` asks for a transaction. It does nothing when you call the method through `this`. Move the method to another bean.
- By default, a checked exception such as IOException does not undo a transaction. Only unchecked ones do.
- A normal bean is shared by all requests. Never keep the data of one request in its fields.
Quiz: 40, 41

@@ 16 | The database side: connection pool, JPA, Hibernate, clean shutdown
Simple: Opening a connection to a database is slow. So a program opens a few once and lends them out again and again. If one part keeps a connection too long, all others wait. Hibernate, a tool that follows the JPA standard, saves Java objects in tables. It writes the queries for you, but can send far too many.
Like: The bikes at the station
- bike* bike > user | The station lends ten bikes. You take one, ride, and bring it back. | A connection pool lends and takes back
- bike! > coffee user~ | One rider keeps the bike during a long coffee. Others stand and wait. | A slow HTTP call while the connection is held
- bike bike bike > traffic-cone! | More bikes are no help. They jam the narrow road, and all get slower. | The database can serve only few at once
Remember:
- Connections in use = requests per second x seconds that each holds one. Pool empty? Hold them for a shorter time first.
- Clean shutdown: take no new requests, finish the open ones, and close the connection pool last.
- One query for a list plus one for each row is the N+1 problem. Fetch all with one join.
Quiz: 42, 43

@@ 17 | Diagnosis: from the alert to the line of code
Simple: A service is slow or hangs, and you must find the line of code. Java can show what all threads are doing while the program runs. This list is called a thread dump. Collect it before you restart, because a restart deletes all traces.
Like: Photos of a traffic jam
- camera > car | One photo shows cars on a road. It does not show whether they move. | One thread dump is only one moment
- camera=3_times > car! | Three photos, and a car stands at the same place in all of them. It is stuck. | Three dumps, 5 seconds apart
- car > truck! | You follow the row to the front. There a truck blocks the gate. | Find the thread that holds the lock
- construction > camera! | If you clear the road first, you never learn the reason. | A restart deletes the evidence
Remember:
- High CPU: find the busiest thread. Low CPU but slow: find out what the threads wait for.
- Look for who holds the lock or the connection, not only for who waits for it.
- Exit code 137 with an empty log usually means that the system killed the process over its memory limit.
Quiz: 8

@@ 18 | Security and testing in Java services
Simple: Java can turn received bytes back into objects. The danger is that the bytes decide which objects are made, so an attacker can make your program run commands. Tests have a similar trap: a test with a false database shows only what you believe, not what the real one does.
Like: The office that obeys every letter
- mail > user cog | A helper opens each letter and at once does what it says. | readObject creates what the bytes name
- mail! > lock-open! banknote | One letter says "open the safe". Only afterwards the helper sees it is no order. | The attack runs before your type check
- clipboard-list* > shield-check | Now the office accepts only its own form with fixed boxes. | JSON into a class that you name
Remember:
- Do not read Java objects from outside. If you must, allow only a fixed list of classes.
- Test everything that touches SQL or a transaction against the real database in a container.
- Know which libraries you use, and where. When the logging library Log4j had a hole (Log4Shell), many teams needed days.
Quiz: none

@@ 19 | Coding round, a job scheduler in modern Java, and when to choose Java
Simple: In a Java interview you first solve a small task and say why you chose each collection. Then you design something small. Here it is a scheduler, a part that runs jobs later and tries again after a failure. At the end you must say when Java is the right language.
Like: The way of one job through the scheduler
- clipboard-list > list-ordered* | You hand in a job with a delay. It goes into a queue that is sorted by time.
- alarm-clock > ticket-check | One timer thread sleeps until the first job is due. Then the job needs a free permit.
- cog > check repeat | The job runs in its own virtual thread. If it fails, it goes back with a longer delay.
Remember:
- Ask before you design: must jobs survive a restart, and what does cancel mean for a running job?
- A queue that sleeps until the next due time is better than a loop that keeps asking.
- Show where the time goes before you discuss the language. Often the database needs most of it.
Quiz: none

@@ 21 | Coding round: implement it in Java
Simple: Interviewers like to ask you to build something that Java already has, such as a HashMap or a cache with a time limit. They want to see if you know the rules inside. One typical task is to ask several services at once and return what has arrived in time.
Like: Four price services, 200 milliseconds
- send > store=4_calls | Start all four calls first. If you wait after each start, they run one after another.
- timer banknote=2 x! | Two prices arrive. One service reports an error, and that is an answer too.
- hourglass! > circle-help | One service is too slow. After 200 ms you write "too slow" and go on without it.
- ban* > send | The slow call still runs in the background. It needs its own time limit to end.
Remember:
- Say your rules before you write: are null keys allowed, is it safe for threads, when does it grow?
- Collect all futures in a list first, and only then wait for them.
- final protects the variable, not the list behind it. Copy lists and arrays when they come in.
Quiz: 44, 47, 49

@@ 22 | What does this print, and why? Java
Simple: Some short programs print something that surprises most people. The reason is nearly always who decides, and when. Some choices are made by the compiler before the program runs, from the written types. Others are made during the run, from the real object.
Like: The cache that was always empty
- calculator clock | Entries should live 30 days: `30 * 24 * 60 * 60 * 1000` milliseconds.
- hash > trending-down! | All factors have the type int, which has a fixed size. Java calculates in int, and the product is too large.
- database! clock | The result is negative. Each entry is already too old, and the database gets all the work.
- calendar*=30_days | Write `Duration.ofDays(30)`, or start the product with a long: `30L`.
Remember:
- The compiler chooses between methods with the same name by the written types, not by the real object.
- Overridden methods are chosen during the run, by the real object. Fields and static methods are not.
- Write `@Override` each time. Then the compiler reports an equals that nobody would ever call.
Quiz: 45, 46
