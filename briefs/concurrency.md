@@ 0 | Process, thread and coroutine: who owns what
Simple: A computer does many jobs at once by splitting work into pieces. A process is a whole program with its own memory. A thread is a worker inside it. A coroutine is a tiny task that a worker can put aside while it waits. The smaller the piece, the cheaper it is, and the more it shares.
Like: Restaurants, cooks and dishes
- store store | Two restaurants have separate kitchens. A fire in one does not hurt the other. | Processes: separate memory, so a crash stays inside
- chef-hat chef-hat > refrigerator* | Two cooks in one kitchen use the same fridge. Fast, but they can get in each other's way. | Threads share the memory of their process
- chef-hat > cooking-pot cooking-pot~ cooking-pot~ | One cook starts a soup, and prepares the next dish while it boils. | Coroutines: one thread switches tasks while they wait
Remember:
- A process owns its memory. Threads share it. Coroutines share even the thread.
- Sharing makes talking cheap, and mistakes dangerous.
- Use processes for safety, threads for several cores, coroutines for thousands of tasks that wait.
Quiz: 0, 1, 2

@@ 1 | Into the kernel: system calls, interrupts and the scheduler
Simple: A program may not touch the disk or the network by itself. It asks the kernel, the core of the operating system. The kernel also decides which thread may use a processor core now, and for how long. So a few cores can serve hundreds of threads.
Like: One window at the bank
- user > user-check=clerk > banknote | You may not take money out of the safe yourself. You ask the clerk at the window. | System call: the program asks the kernel
- armchair~=wait user* > door-open=window | The clerk needs time to fetch your papers. You sit down, and the next customer steps up. | A thread that waits sleeps, and another thread gets the core
- bell > user! > users=line | Somebody talks for very long. A bell rings, and this customer goes back into the line. | The timer interrupt takes the core from a thread that never waits
Remember:
- Each system call has a fixed cost. Read 8 KB in one call, not 8,192 single bytes.
- Sleeping threads cost only memory. Many threads that all want to run cost speed: after each switch, data must be loaded into the CPU cache again.
- "0.5 CPU" for a container is a time budget. When it is used up, all its threads stop until the next period.
Quiz: 3, 4, 5
@@ 2 | Race conditions: how two correct threads give a wrong result
Simple: Two threads change the same number at the same time. Each one reads it, adds one and writes it back. If both read before one of them writes, one change is lost. Each thread did everything right. Only the timing was wrong, and that is called a race condition.
Like: Counting guests at two doors
- user=A eye=5 user=B eye=5 | Two helpers count guests on one board. Both read 5 at the same moment. | Two threads load the same value
- user=A pencil > clipboard*=6 | Helper A adds one guest and writes 6. | The first thread stores its result
- user=B pencil > clipboard!=6 | Helper B also counts from 5 and writes 6. Two guests came, and one is missing. | Lost update: the second write is based on old data
Remember:
- One lock must cover the whole decision, from the check to the change. Two locked steps are not one step.
- The best fix is not to share. Give each thread its own data and combine it at the end.
- With several servers, the decision belongs in the database: one UPDATE with a condition, or a unique index (each value only once).
Quiz: 6, 8
@@ 3 | Locks from the bottom: atomics, spinlocks, futex and mutex
Simple: A lock lets only one thread at a time use some shared data. To take it, a thread must check that it is free and mark it as taken in one single step. The processor has special instructions for this. A thread that finds the lock taken usually sleeps until it is free.
Like: The changing room in a shop
- user > door-open > lock* | The room is free. You go in and turn the key. Nobody else can do that at the same moment. | One atomic instruction (a single step) takes a free lock, without the kernel
- user~ armchair > lock!=taken | The room is taken. You sit down and do not push the door all the time. | The thread sleeps in the kernel (futex) and uses no CPU
- lock-open* > bell > user | The person inside comes out and tells you that the room is free. | Unlock wakes one sleeping thread
Remember:
- A lock (also called mutex) is cheap. Many threads that want the same lock are expensive.
- Never do slow work, such as a network call or a log write, while you hold a lock.
- A read-write lock is not always faster. All readers still change one shared counter.
Quiz: 10, 11, 12
@@ 4 | Waiting for a condition: condition variable, semaphore, latch and barrier
Simple: Often a thread has nothing to do until something happens: a new item arrives, or the others are finished. Asking again and again wastes processor time. These tools let the thread sleep and wake it at the right moment. After waking up, it must check if the reason is still true.
Like: Waiting for sandwiches at a kiosk
- user > circle-help circle-help circle-help | You ask every minute if the sandwiches are ready. Nearly always the answer is no. | Polling in a loop wastes CPU
- armchair~ > bell* > sandwich | You sit down. The seller rings a bell when a sandwich is on the shelf. | wait and notify of a condition variable
- user! user > sandwich!=gone | The bell rang, but somebody was faster. You look at the empty shelf and sit down again. | Always check the condition in a loop after waking up
Remember:
- A notification is not stored. If nobody waits at that moment, it is lost, so keep the fact in a variable.
- A semaphore says "at most N at once". Give the permit back in `finally`, or errors use up all permits.
- A latch waits once until N things are done. A barrier lets a group wait for each other in every round.
Quiz: 13, 14, 15
@@ 5 | Memory ordering: why another thread can see your writes in the wrong order
Simple: To be fast, the compiler and the processor may change the order of memory accesses. Your own thread never notices. But another thread can see your second write before the first one. Locks and special variables tell the machine to keep the order where it matters.
Like: A message that is faster than the gift
- gift message-circle > user | You want to put a gift into a garage and then tell your friend that it is there. | Write the data, then set the flag "ready"
- message-circle* > house!=empty | The message arrives first. Your friend opens an empty garage. | Another thread sees the flag, but still the old data
- gift > house* > message-circle | New rule: the message may leave only when the gift is in the garage. | Release and acquire: who sees the flag also sees the data
Remember:
- If one thread writes and another reads, something must fix the order: a lock, an atomic or a Java `volatile`.
- In Java, `volatile` makes a flag safe, but not `n++`. In C and C++, never use `volatile` for threads.
- A program can work for years on Intel servers and fail on ARM, because ARM allows more changes of the order.
Quiz: 17, 18, 19
@@ 6 | Lock-free code: CAS loops, the ABA problem and sharded counters
Simple: With a lock, one stopped thread can stop all others. Code without locks works differently. A thread prepares its change and writes it only if the old value is still there. If somebody was faster, it reads again and retries. One special processor instruction does this check and write in one step.
Like: A sign-up list on the wall
- eye > list-ordered=free > pencil~ | You see that the next line is free, and you go to fetch a pen. | Read the value and prepare the new one
- eye* > list-ordered!=taken > repeat | You look once more at the moment of writing. Somebody was faster, so you take the next line. | Compare-and-swap fails, and the loop tries again
- list-ordered* list-ordered* > sigma | Too many people want to write. You hang up more lists and add them up at the end. | Sharded counters: one counter per thread, the sum on reading
Breaks: Between your look and your writing, somebody could still come. The processor does both in one step. But a line that was used and wiped clean looks free to it too. This is the ABA problem.
Remember:
- Lock-free does not mean faster. When many threads compete, most of the attempts are wasted.
- Go in this order: do not share, then a mutex, then several locks, then a tested lock-free library.
- Cores share memory in blocks of 64 bytes. Counters in the same block can be as slow as one shared counter.
Quiz: 9, 20, 21
@@ 7 | When locks go wrong: deadlock, livelock, starvation, convoys and priority inversion
Simple: Locks protect data, but they can also stop a program. In a deadlock, threads wait for each other in a circle, for ever. In other cases they are busy and get nothing done, or one of them never gets its turn. The use of the CPU helps you to tell these cases apart.
Like: Two children and one paint set
- baby=A paintbrush droplet baby=B | One child holds the brush and wants the paint. The other holds the paint and wants the brush. | Deadlock: each holds one lock and waits for the other
- baby=A undo-2! baby=B undo-2! | Both give up at the same moment, and both try again at the same moment. | Livelock: busy, but no progress. A random pause helps
- paintbrush*=first > droplet=then | New rule: everybody takes the brush first. Now nobody can hold only the paint. | One fixed order for all locks makes the circle impossible
Remember:
- A deadlock uses almost no CPU, and two thread dumps (lists of what each thread does) look the same. A livelock uses a lot of CPU.
- A timeout does not prevent a deadlock. It turns "for ever" into an error after some seconds.
- Priority inheritance: while an important thread waits for a lock, the owner of the lock gets its priority.
Quiz: 23, 24
@@ 8 | Classic problems 1: bounded queue, readers and writers, dining philosophers
Simple: Three old exercises show how threads must wait for each other. In the first one, some threads make work and others do it, with a queue of limited size between them. The second has many readers and few writers. In the third, each thread needs two things that its neighbours want too.
Like: Unloading a truck onto a small table
- truck > package table user | One worker puts boxes on a small table. Another one carries them away. | Producer, bounded queue, consumer
- package! > table*=full | The table is full. The first worker stops and waits. | The producer sleeps on the condition "not full"
- table=space > bell* > package | One box is taken away, and the second worker calls: there is space again. | The consumer signals, the producer checks again and goes on
Remember:
- A queue needs a limit. Without it, a fast producer fills the memory until the process dies.
- Readers may work together, a writer works alone. Decide who goes first, because someone may wait for ever.
- Philosophers with forks: if everybody takes the fork with the lower number first, no deadlock is possible.
Quiz: 22
@@ 9 | Classic problems 2: print in order, rate limiter, LRU cache, once-only
Simple: These short interview tasks train two things: waking the right thread, and finding all steps that must belong together. One of them is a rate limiter. It decides if a request may pass now, or if the customer has already sent too many.
Like: A bowl with free tickets
- ticket ticket ticket > users | A bowl holds at most ten tickets. Each visitor takes one. Ten may come at once. | Token bucket: the capacity allows a short burst
- ticket!=none > user! | The bowl is empty. The next visitor must come back later. | No token: the request is refused
- clock > calculator > ticket*=5 | Nobody drops in tickets all day. At each visit, you calculate from the clock how many are new. | Tokens are computed from the time that has passed
Remember:
- Reading the time, refilling and taking a token must happen under one lock, or too many requests pass.
- An LRU cache drops what was not used for the longest time. So even `get` is a write: it changes the order of use.
- A limit in memory counts for one server only. Ten servers allow ten times as much.
Quiz: 25
@@ 10 | Thread pools: how many workers, and what happens when they are all busy
Simple: Starting a new thread for every task costs time and memory, and nothing limits the number. A thread pool starts a fixed group of workers once. New tasks wait in a queue, and each free worker takes the next one. When the queue is full, the pool must refuse new tasks or slow down the sender.
Like: A hairdresser with a waiting bench
- scissors scissors armchair~ armchair~ | Two people cut hair. The next customers wait on a bench. | Workers and a queue
- armchair armchair > hand!=full | The bench is full. A new customer hears at the door: please come later. | Bounded queue: reject at once, for example with error 503
- scissors! clock scissors! clock | Each hairdresser needs a free colleague to help. Nobody is free, so all wait for ever. | Pool deadlock: tasks wait for tasks in the same full pool
Remember:
- For computing, use about one worker per core. For tasks that mostly wait, use many more.
- In Java, a pool grows above its core size only when the queue is full. An endless queue is never full.
- Give each slow service its own small pool, so that one slow service cannot block all others.
Quiz: 26, 27, 29
@@ 11 | I/O models: from the network card to your code, and epoll inside
Simple: A server may have 10,000 open connections, but only a few of them bring data right now. One thread per connection costs a lot of memory. Asking every connection again and again wastes time. With epoll, a tool of Linux, the system keeps a list of the connections that have news, and one thread can serve them all.
Like: One nurse and many beds
- user > bed~ bed~ bed* | The nurse walks to every bed and asks if somebody needs help. Most say no. | poll: every socket (connection) is checked on each call
- bed* > bell > list-checks* | Each bed gets a button. A board shows only the beds that called. | epoll: the ready list holds only the active sockets
- user > send > badge-check*=done | A helper does the whole job and reports only when it is done. | io_uring: the kernel moves the data and says "done"
Remember:
- The cost of epoll depends on the active connections, not on all open ones.
- Edge triggered means: you are told once. Read until nothing is left, or the rest stays unseen.
- epoll says "you can read now". io_uring says "the data is already in your buffer".
Quiz: 31, 32, 33
@@ 12 | The event loop and the four server models
Simple: Most requests spend their time waiting, for a database or a slow phone. An event loop uses that. One single thread does a small piece of work for one request, then goes on to the next one that is ready. This works well as long as no piece of work takes long.
Like: One chess master plays against twenty people
- user* > grid-3x3 > grid-3x3~ | The master makes a move at one board and goes on to the next. | The loop runs one small piece of code for each ready socket
- grid-3x3~ clock~ grid-3x3~ clock~ | While the other players think, the master does not wait beside them. | Waiting connections need memory, but no thread
- user! hourglass > grid-3x3! grid-3x3! | At one board the master thinks for ten minutes. All other players must wait. | Slow code on the loop blocks every connection
Remember:
- Never run slow code on the loop. Move heavy computing and blocking calls to a thread or a worker process.
- Measure the loop lag: how late does a timer fire? It shows blocking code early.
- Java virtual threads let you write simple waiting code again, but the database then needs its own limit.
Quiz: 34, 35
@@ 13 | async and await from the inside: state machines, cancellation, backpressure
Simple: An async function can stop in the middle and go on later. At `await` it saves its place and its variables in a small object, and the thread does other work. When the answer arrives, the function continues from that place. So one thread can hold thousands of paused functions.
Like: Two machines on washing day
- shirt sticky-note*=next > book-open | You start the washing machine and note the next step: hang up the clothes. While it runs, you read. | await saves the position, and the thread does something else
- shirt clock > utensils clock | You start the clothes and wait until they are done. Only then you start the dishes. | Two awaits in a row: the waiting times add up
- shirt utensils > clock* | You start both machines and then wait once. | Start both tasks together, for example with `gather`
Breaks: At home you can leave a task at any moment. Async code can switch to another task only at an `await`.
Remember:
- `await` does not mean parallel. Start independent calls together, and only then wait for them.
- Cancelling raises an exception at the `await` of your task. It does not stop the work on another server.
- Never start 50,000 calls at once. Set a limit. Backpressure means that a slow receiver can make the sender wait.
Quiz: 36, 37
@@ 14 | Shared memory, actors and channels: three ways to organise it
Simple: Threads can share data and protect it with locks. There is another way: only one thread owns the data, and all others send it messages. The owner handles one message after the other, so two changes can never mix. This owner with its mailbox is called an actor.
Like: The cash box of a club
- users > key > piggy-bank | Everybody may open the cash box. There is one key, and people wait for it. | Shared memory with a lock
- mail mail > mailbox user*=owner | Now only the treasurer has the box. The others post a note, and the notes are done one by one. | Actor: one owner, a mailbox, one message at a time
- mail mail mail > mailbox!=full | More notes arrive than one person can handle. The mailbox runs over. | One actor has a top speed, so a mailbox needs a limit
Remember:
- Use a lock for a quick look at shared data, and an owner for complex state such as a game room.
- Messages do not remove every deadlock. Two actors can still wait for an answer from each other.
- A channel is a queue between tasks. When it is full, the sender waits, so a fast sender cannot fill the memory.
Quiz: 38
@@ 15 | Beyond one process: why your lock does not protect two servers
Simple: A normal lock lives in the memory of one program. When the same program runs on two servers, each copy has its own lock. Both can take "the lock" at the same time and sell the same seat twice. The decision must happen where the data is, usually in the database.
Like: Two ticket offices for one theatre
- store lock store lock | Each office lets in one customer at a time. But the offices do not know about each other. | Each server has its own mutex
- store > armchair!=12 store | Both see that seat 12 is free, and both sell it. | Check, then act, on two servers at once
- store store > book-open* ban | Now there is one central book with one line per seat. The second name for seat 12 is refused. | A unique index or one atomic UPDATE in the database
Remember:
- For repeated requests, a lock does not help. The client sends a key, and a unique constraint stops the second try.
- A lock with an end time is not safe alone. Its owner can pause, wake up late and still write.
- A fencing token is a number that grows with each new owner. The storage must refuse writes with an older one.
Quiz: 39, 40
@@ 16 | Finding concurrency bugs: dumps, sanitizers and symptoms
Simple: These bugs appear rarely and disappear when you look for them. So do not only look at the result. First ask if the processor is busy or if the threads are waiting. Then take a picture of what every thread is doing at this moment. Such a picture is called a thread dump.
Like: Finding the reason for a traffic jam
- car car > gauge*=busy circle-help | The road is slow. First question: do the cars drive, or do they stand? | Is the CPU busy, or do the threads wait?
- camera camera camera > car | You take three photos of the road, a few seconds apart. | Three thread dumps
- car!=same car!=same > traffic-cone | The same cars stand at the same place in all photos. There is the problem. | Many threads at the same line of code in every dump
Remember:
- A slow service with an idle CPU is waiting for something. Look at thread dumps, not at a CPU profile.
- A correct result does not prove that there is no race. ThreadSanitizer can find the race even then.
- Make rare bugs frequent: start all threads together, repeat many times, and add short random pauses.
Quiz: 7, 41
@@ 17 | Sizing a server: connections, requests and the language you use
Simple: "How many users can one server handle?" hides three questions. How many connections are open? How many requests are in progress at the same moment? How much computing does one second of traffic need? Two short multiplications answer most of it.
Like: 3,000 requests per second, calculated
- send=3,000 clock=0.12_s > layers*=360 | Each request takes 0.12 seconds. So 3,000 x 0.12 = 360 are in progress at any moment.
- send=3,000 cpu=0.004_s > cpu*=12 | Each request needs 0.004 seconds of CPU. So 3,000 x 0.004 = 12 cores are busy.
- server server server server~ | Four machines with 8 cores have 32. If one fails, 24 are left, and they are half busy.
Remember:
- In progress = requests per second x time. When a service gets ten times slower, ten times more requests wait.
- Do not plan for 90% CPU. Waiting times explode near full use, so plan for 50 to 60%.
- One server port can take far more than 65,535 clients. Memory and the allowed number of open files and connections set the limit.
Quiz: 28, 42, 43
@@ 19 | Multithreading round 1: the LeetCode problems, solved
Simple: In these tasks, several threads must print or work in a fixed order. The way to the answer is always the same. Say what each thread waits for, which variable shows it, who wakes it up, and how every thread ends. A semaphore, which is a counter of permits, solves many of them.
Like: Print "foobar" again and again with two permits
- ticket*=foo ticket~=bar | At the start, the foo thread has one permit. The bar thread has none, so it waits.
- printer=foo > ticket*=bar | The foo thread uses its permit, prints "foo" and gives a permit to the bar thread.
- printer=bar > ticket*=foo | The bar thread prints "bar" and gives a permit back to the foo thread.
Remember:
- Take the semaphore before the lock. If you wait for space while you hold the lock, nobody can make space.
- To let threads pass only in complete groups, add a barrier. Permits alone do not keep a group together.
- Work that creates new work is finished when nothing is open any more, not when the queue is empty.
Quiz: 44, 45, 46
@@ 20 | Multithreading round 2: build it from scratch
Simple: Here you write the tools yourself: a thread pool, a timer, a queue that can be closed. The interviewer looks for three things. One clear lock protects the state. No signal gets lost. And there is a good answer to the question: how does it stop?
Like: The life of a small thread pool
- file-text > inbox* > bell | A caller takes the lock, puts a task into the queue and wakes one worker.
- lock-open > user cog* | The worker takes the task, gives the lock back, and only then runs the task.
- flag > bell > users | Shutdown sets a flag and wakes all workers. They finish the queue and then end.
Remember:
- Need several locks? Give back the one you hold, then take all of them in a fixed order.
- For a wait with a time limit, compute the end once. Do not start the full time again after each wake-up.
- Single-flight: the first caller loads a value, and all others who want it now wait for the same result.
Quiz: 51, 52, 53
@@ 21 | Multithreading round 3: find the bug
Simple: You get a few lines of code that look right and pass a simple test. But with several threads they fail. To find the bug, ask which data is shared, which lock protects it, and what another thread could do between two lines. Then ask what happens after an error.
Like: The safe map that is not safe
- user=A > table=map > circle-help | Thread A asks the map: is report r1 there? The answer is no.
- user=B > table=map > circle-help | Before A has stored anything, thread B asks the same. The answer is still no.
- user=A cog! user=B cog! | Both build r1. Each call on the map was safe, but the two steps together were not.
Remember:
- Replace "check, then act" by one atomic call, such as `computeIfAbsent` in Java.
- Lock on a `private final` object. If the field can point to another object, two threads use two different locks.
- First acquire, then `try`. Otherwise `finally` gives back a permit that you never had.
Quiz: 47, 48, 49
