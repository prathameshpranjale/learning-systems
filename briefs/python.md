@@ 0 | From source text to a running program
Simple: A computer cannot run your Python text directly. Python first translates it into a list of small steps, called bytecode. Then a program written in C, the interpreter, does these steps one by one. Python keeps the translation of imported files, so that the next start is faster.
Like: A recipe in a foreign language
- book-open > languages > list-checks | Somebody translates a foreign recipe into short, clear steps. | The compiler turns source text into bytecode
- list-checks > chef-hat | The cook never looks at the book and follows the steps one by one. | The interpreter runs the bytecode
- list-checks* > archive | The translation goes into a drawer. It is used again while the recipe stays the same. | The .pyc file of an imported module
Breaks: Python also improves the steps while it runs. If it sees two whole numbers in one place again and again, it uses a faster step there.
Remember:
- A .pyc file makes the start faster, not the program itself.
- A syntax error stops the file before its first line runs. A wrong name is noticed only when its line runs.
- Code inside a function is faster than at file level, because local variables have numbered places.
Quiz: 0, 1, 2
@@ 1 | Names, objects and identity
Simple: In Python, a variable is not a box with a value inside. It is a label on an object. Two labels can hang on the same object. If you change the object through one label, you see the change through the other one too. Many surprising bugs come from this.
Like: Name tags on a suitcase
- tag=a tag=b > luggage | Two tags hang on one suitcase. There is no second suitcase. | b = a makes a second name, not a copy
- shirt > luggage*=b | You follow tag b and put a shirt in. Your friend follows tag a and finds the shirt. | b.append(3) changes the shared list
- tag=b > luggage*=new luggage=a | Now you tie tag b to a new, fuller suitcase. The one with tag a stays as it was. | b = b + [4] makes a new list and moves only the name b
Remember:
- Assigning never copies. If you need a copy, ask for one, and check whether inner lists are still shared.
- A default such as cart=[] is created once and shared by all calls. Use None, and create the list inside.
- Use == to compare values. Use "is" only for single objects such as None.
Quiz: 3, 4, 5
@@ 2 | Reference counting and the cycle collector
Simple: Python cleans up memory for you. Each object counts how many places still use it. When the count reaches zero, the object is removed at once. Two objects that point to each other never reach zero. So a second cleaner, the cycle collector, looks for such groups from time to time.
Like: The light in a meeting room
- user user lightbulb* | Everybody who enters is counted. While somebody is inside, the light stays on. | Each reference raises the count of the object
- door-open > lightbulb~=0 | The last person leaves, and the light goes off at once. | The count reaches 0: the object is destroyed immediately
- user! user! lightbulb | Two people stay, each only because the other one is there. The light never goes off. | A cycle: two objects hold each other, so no count reaches 0
- flashlight > door-closed | A guard comes round now and then and ends such meetings. | The cycle collector frees groups that nothing outside uses
Remember:
- Close files with "with". Do not rely on the moment when an object is destroyed.
- While the cycle collector runs, your code stands still. In a large process this can be seen as slow requests.
- A weak link from child to parent avoids the cycle, so that counting alone frees the objects.
Quiz: 6, 7, 8
@@ 3 | Where the memory goes: pymalloc, slots and leaks
Simple: Python takes memory from the computer in large pieces and puts many small objects into each. A piece goes back only when it is completely empty. So a program can delete nearly everything and still look large. That is different from a leak, where something keeps objects that nobody needs.
Like: Egg boxes in the fridge
- egg egg egg > package | You store eggs in large boxes, many in each. | An arena: 1 MiB that pymalloc, Python's own memory manager, fills with small objects
- package=1_egg package=1_egg | You eat nearly all, but one egg stays in each box. The fridge is still full of boxes. | One living object keeps its whole arena
- egg* > package | New eggs go into the free places. You need no new boxes. | Free places are used again, so this is not a leak
Remember:
- Memory that rises and then stays flat is usually normal. A line that never stops rising is a leak.
- `__slots__` gives each attribute a fixed place in the object. This saves memory when you have millions of small objects.
- Most leaks are a dictionary, list or cache without a maximum size. Give every cache a limit.
Quiz: 9, 10
@@ 4 | list, tuple, deque, heapq and bisect
Simple: Python has several ways to keep many things together, such as a list, or a tuple, which cannot change. Each is fast for some actions and slow for others, because of how it lies in memory. Taking the first item out of a long list is slow, since all others must move. Choose by what you do most often.
Like: People on a long bench
- user* > users | A new person sits down at the right end. Nobody else has to move. | list.append is fast
- user-x! arrow-left users | The first person leaves. All others slide one place, and on a long bench that takes time. | list.pop(0) moves every other element
- door-open users door-open | A row of seats with a door at each end: people come and go on both sides. | deque is fast at both ends
Remember:
- Use a deque for a waiting line. pop(0) works in a small test and is far too slow with 100,000 items.
- "x in list" looks at the items one by one. For many lookups use a set, or bisect, a fast search in a sorted list.
- heapq keeps the smallest item of a list in front. For the 10 largest of many numbers, keep a heap of 10 and sort nothing.
Quiz: 11, 12
@@ 5 | dict and set from the inside
Simple: A dictionary finds a value without searching through all keys. It calculates a number from the key, the hash, and this number says where to look. Sometimes two keys want the same place. Then a fixed rule leads to the next place. So a lookup normally stays fast, even with many entries.
Like: Coat hooks in a theatre
- tag=Asha > calculator=3 | The clerk works out a hook number from the name. For Asha it is 3. | hash(key) gives the first place to look
- pin!=3 > pin*=1 > shirt | Another coat hangs on hook 3. A fixed rule says: try hook 1 next. | A collision: two keys want the same slot
- tag=Asha > pin=3 > pin*=1 | Later the clerk takes the same way again and compares the name on each coat. | A lookup follows the same path and compares the keys
Remember:
- A key must not change while it is in the dictionary. Otherwise Python looks in the wrong place.
- A dict keeps the order in which you added the keys. A set, which has keys but no values, does not.
- Never use hash() of a text to choose a server. Each start of Python gives another number.
Quiz: 13, 14, 15
@@ 6 | str, bytes, int, float, and the bugs with money and time
Simple: Numbers, text and times look easy, but each has a hidden rule. A computer stores 0.1 only nearly, because it counts in base 2. Text must be turned into bytes before it is sent. A time without a time zone can mean several moments. Know these rules, or totals and dates go wrong.
Like: A bill for three on a small calculator
- user user user > receipt=1.00 | Three friends share a bill of 1.00. | An amount that must be divided or calculated
- calculator=0.33 > receipt!=0.99 | The calculator has room for 0.33 only. Three times that is 0.99, so a cent is missing. | A float keeps only the nearest value, also for 0.1
- coins*=34 coins=33 coins=33 | They count in cents instead: 34, 33 and 33. Now the sum is exactly 100. | Store money as a whole number of cents, or as Decimal
Remember:
- Never use float for money. Use Decimal, which counts in base 10, and create it from text, not from a float.
- Turn bytes into text (decode) at the entrance, and text into bytes (encode) at the exit. For files, always write encoding="utf-8".
- Store moments in UTC, the common world time, and change to local time only to show them.
Quiz: 16, 17
@@ 7 | Functions, scopes, closures and decorators
Simple: Many functions need the same extra step, for example a login check. You do not want to write it into each one. In Python, you can put one function around another. The outer one does the extra step before or after. This is a decorator. The inner function stays as it was.
Like: A guard in front of an office
- user > briefcase | Visitors walk straight to the expert and ask. | A normal call of your function
- user > shield-check* > briefcase | You put a guard at the door. The expert works as before. | @require_login wraps the function
- user > archive! > shield-check | A desk with ready answers stands before the guard. Now strangers get secret answers. | A cache outside the login check gives pages to everybody
Remember:
- At each call, the top decorator runs first. Put the login check outside and the cache, the store of ready answers, inside.
- Use functools.wraps in every decorator. Otherwise all functions are called "wrapper" in the logs.
- A closure is a function that remembers outer variables. Made in a loop, it sees the last value, not the one of its own round.
Quiz: 18
@@ 8 | Iterators, generators, context managers and exceptions
Simple: A function that returns a list must first make all items. A generator makes one item, pauses, and goes on when you ask for the next. So even a huge file needs little memory. A "with" block solves another problem: it cleans up at the end, also after an error.
Like: Pancakes for many guests
- chef-hat > layers! | The cook makes 1,000 pancakes before anybody eats. The table is too small. | A list holds all items in memory at once
- user > chef-hat > cake* | Better: a guest asks, the cook makes one pancake and then pauses. | A generator runs until yield and waits for the next request
- flame > flame~=off | At the end the stove is switched off, even if something went wrong before. | A context manager: "with" always calls its __exit__ at the end
Remember:
- A generator is an iterator, a thing that gives one item after another. It works only once: a second loop over it finds nothing, without an error.
- Whenever you take something and must give it back, use "with": files, locks, connections.
- Catch only errors that you can handle. "except Exception: pass" hides your own mistakes.
Quiz: 19, 20
@@ 9 | Classes: attribute lookup, descriptors, MRO and metaclasses
Simple: When you write order.total, Python looks for the name "total" in several places, in a fixed order: the object, its class, which is its building plan, and the parents of the class. Some names are really small functions, called properties, and they go first. If you know the order, you can explain most of Python's "magic".
Like: Looking for scissors at home
- user > backpack | You need scissors and look into your own bag first. | The values of the object itself
- backpack~ > house > house* | They are not there. You ask your parents, then your grandparents. | The class, then its parents, in the order of the MRO
- pill! > lock* > user | Medicine is different. Even if some is in your bag, your parents must hand it out. | A property, one kind of descriptor, sits in the class and wins over a value in the object
Remember:
- super() means the next class in the order of this object. If one class forgets it, all later classes are skipped silently.
- A metaclass is the class of a class. You rarely need your own one: `__init_subclass__` is nearly always enough.
- Keep a property cheap. Nobody expects a database query behind order.total.
Quiz: 21, 22
@@ 10 | Dataclasses, type hints, protocols and pydantic
Simple: You can write in Python which type a value should have, such as number or text. But Python itself does not check it while the program runs. Other tools do: one kind reads your code before the start, another checks real data when it arrives. You need to know which tool checks what, and when.
Like: A parcel with a label at the border
- tag=3_books > package | The label says "3 books". The driver does not look inside. | A type hint: Python stores it and ignores it
- glasses > clipboard-list!=error | In the office, somebody compares all papers before the truck leaves. | mypy or Pyright reads the code before it runs
- package-open > badge-check* | At the border, an officer opens the parcel and counts the books. | pydantic checks real data when the object is created
Remember:
- Check data where it comes in: requests, messages, settings. Inside, use dataclasses: Python writes their usual methods.
- A wrong type hint causes no error in Python. Run a checker in CI, the automatic build, or the hints are only comments.
- A Protocol says which methods an object must have. Every class with these methods fits, without inheriting anything.
Quiz: 23
@@ 11 | The GIL, threads, free threading and subinterpreters
Simple: A program can have several workers, called threads. In normal Python, they share one lock, the GIL, and only the thread that holds it can run Python code. So threads do not make calculations in Python code faster. They help when the work is mostly waiting, because a waiting thread gives the lock away.
Like: Three clerks and one stamp
- user user user > stamp* | Only the clerk with the stamp can work on a form. Three clerks are no faster than one. | The GIL: one thread runs Python code at a time
- phone-call=waits stamp > user* | A clerk waits on the phone and puts the stamp down. A colleague takes it. | The GIL is free while a thread waits for network or disk
- stamp=room_1 stamp=room_2 | For more speed, open a second office with its own stamp. | Several processes, or several subinterpreters in one process: each has its own GIL
Breaks: A clerk finishes the form first. A thread can lose the GIL in the middle of a step such as "read, add, write", so shared values still need a lock.
Remember:
- Waiting work: threads, or asyncio, where one worker switches between waiting tasks. Calculating work: processes.
- The GIL does not protect your own data. Free threading, a Python build without a GIL, makes such bugs more common. Use locks.
- One calculating thread slows all others in the same process. Move heavy work out of the web process.
Quiz: 24, 25, 26
@@ 12 | asyncio from the inside: loop, task, await, cancellation
Simple: A program often waits, for example for an answer from the network. With asyncio, one single worker looks after thousands of such tasks. When a task has to wait, the worker goes on with another one. This works only if every task gives the worker back quickly.
Like: One person and many washing machines
- user > shirt hourglass | You start machine 1. You do not stand there and wait. | await: the task pauses and gives control back
- user > shirt shirt shirt | You start machines 2 and 3 meanwhile. When one beeps, you go back to it. | The event loop, the one worker, continues a task when its data has arrived
- phone-call! bell~ bell~ | You talk on the phone for an hour. All machines beep, and nobody comes. | A blocking call such as time.sleep stops all tasks
Remember:
- Two awaits in a row still run one after the other. Create tasks to wait for both at once.
- Never block inside async def. Use an async library, or move the call with asyncio.to_thread.
- Other tasks can run at every await, so a value that you checked before may have changed.
Quiz: 28, 29, 30
@@ 13 | multiprocessing: start methods, pickling, pools, shared memory
Simple: A computer has several cores that can calculate at the same time. To use them all for Python, you start several processes. Each is a complete Python with its own memory. So data must be packed, sent and unpacked. This pays off only if the work is much larger than the sending.
Like: Workshops at different ends of town
- hammer hammer hammer | Each workshop has its own tools, so all can work at the same time. | A pool of processes: each has its own interpreter, memory and GIL
- package > truck > package-open | Every piece must be packed, driven over and unpacked. | pickle turns data into bytes and sends them through a pipe
- truck!=1_nail truck*=1_box | One nail per trip is a waste. Send a full box each time. | chunksize: send many small jobs together
Breaks: Some memory can be seen by several processes at once. This shared memory avoids the sending for large arrays.
Remember:
- One piece of work should take at least some milliseconds. Otherwise the sending costs more than it saves.
- Never unpickle data from a stranger. It can run any code on your machine.
- spawn starts a fresh process, fork copies the running one. With threads, fork can copy a taken lock, and the child waits for ever.
Quiz: 31, 32, 33
@@ 14 | Imports, packages, environments and the supply chain
Simple: An import brings the code of another file into your program. It runs that whole file, once. If the file comes from another person's package, you run that person's code. So you should know exactly which packages and which versions you install, and get the same files every time.
Like: Flour for a bakery
- clipboard=flour > wheat > cake!=flat | The order says only "flour". One day the mill sends another kind, and the cakes fail. | Open version ranges: the same code gets other packages
- clipboard-list* > fingerprint | Now the list names the brand, the batch and the seal of each bag. | A lock file: exact versions of all packages, with a hash
- wheat!=other_seal > ban | A bag with the right name arrives, but its seal is different. You refuse it. | A changed file: its hash does not match the lock file
Breaks: The list helps only if the first bag was good. If you put a false package on it by a typing error, its seal matches too.
Remember:
- Give each project an environment, a folder with its own packages. Lock all versions, also those that your packages need.
- Keep connections and threads out of the top level of a file, because it runs at import.
- If two files import each other, move the shared part into a third file.
Quiz: 34
@@ 15 | Performance, and when to choose Python
Simple: A Python loop is slow, because every number is a full object and every step needs several checks. Often this does not matter, since the program mostly waits for a database. If it does matter, do not guess. Measure which part takes the time, and change that part first.
Like: Always late in the morning
- user!=late > car | You are late every day and want to buy a faster car. | The plan to rewrite everything in a faster language
- timer > key*=80_% | You measure for a week. Most of the time goes into looking for your keys. | A profiler shows the one function that takes the time
- key > house=hook > check | You put a hook next to the door. The old car is fast enough. | A small change at the right place
Remember:
- The order is: less work, a better algorithm, fewer trips to the database or network, built-in functions, numpy, compiled code.
- numpy, a library for arrays of numbers, is fast when it does the whole loop. A Python loop over its arrays is the slowest way.
- Cross the border to fast code rarely: one call with a million numbers, not a million calls.
Quiz: 36
@@ 16 | Python in web services: WSGI, ASGI, workers and pools
Simple: A Python web service runs as several processes, because one process can calculate only on one core. Each process handles requests and keeps its own open connections to the database. These numbers multiply. So a service that works in a test can use up all connections on the first busy day.
Like: A company with 100 phone lines
- building=6 user=4_each | A company has 6 offices with 4 desks each. That makes 24 desks. | 6 pods, which are running copies of the service, with 4 processes each
- user > phone=15 | Each desk may use up to 15 lines at once. Together that is 360. | Default of SQLAlchemy, a database library: 5 connections plus 10 extra for each process
- phone-off! > users | The phone company has only 100. On a busy day, many callers get no line. | PostgreSQL allows 100 connections by default
- users router* phone | One switchboard in the middle lets many callers share few lines. | PgBouncer: many client connections, few real ones
Remember:
- Count before you deploy: pods × processes × connections for each process. It must stay below the limit of the database.
- Server and framework talk through WSGI, one call per request, or ASGI, which is async and lets thousands of requests wait.
- In FastAPI, use a normal def for blocking libraries. One blocking call in async def stops the whole process.
Quiz: 35, 37
@@ 17 | Background jobs with Celery, and eight production incidents
Simple: Some work takes too long for a web request, such as sending invoices. So the web app writes a note about the job, and a worker does it later. But the worker can die in the middle. Then the job is either lost or done twice, depending on when the note was thrown away.
Like: Notes for watering the plants
- sticky-note > user | You leave a note: "Water plant 42". A helper takes it. | The web app sends a message, a worker fetches it
- trash-2 > flower!=dry | The helper throws the note away first and is then called away. Plant 42 stays dry. | Early ack, the default of the tool Celery: message deleted before the work, a crash loses the job
- droplet droplet! flower! | The note now stays until the end. One helper waters and is called away. The next one waters again. | Late ack: message deleted only after the work, so after a crash the job runs again
- book-open*=42_ok > check | Each helper first looks into a book: is plant 42 done? | An idempotent job: the second run changes nothing
Remember:
- Use late acks only for jobs that may run twice without harm.
- With Redis as the message store, a late ack job that runs longer than one hour goes to a second worker by default.
- Send the ID of an order, not the order itself. The data may have changed when the job runs.
Quiz: 38
@@ 18 | Testing, and Python in the coding round
Simple: A test should check your code without calling the real bank or sending real mail. So you replace the real function with a false one during the test. The trap: several files can have their own name for the same function, and you must replace the name that your code really uses.
Like: A fire drill with two phone books
- user > phone-call > siren! | You want to practise an emergency call, but the real fire brigade must not come. | A test must not call the real service
- pencil > book-open*=hall | You write a practice number into the phone book in the hall. | patch("shop.fetch_rate") replaces one name in one module
- book-open=kitchen > siren! | Your friend uses the other book, in the kitchen. The real fire brigade comes. | checkout has its own name: patch checkout.fetch_rate
Remember:
- Replace the name in the module that uses it, not where the function was written.
- Replace only what lies outside: network, time, payment. Otherwise the test only repeats your code.
- In a coding round, say the cost of each line aloud. "x in list" inside a loop is the usual trap.
Quiz: 39
@@ 20 | Coding round: implement it in Python
Simple: In this kind of interview you build a small tool yourself: a function that tries again after an error, a cache with a time limit, a chain of steps that handles one item at a time. The code is short. The interviewer looks at the cases that go wrong, so learn these tasks with their typical traps.
Like: The retry tool, step by step
- send > x! > repeat | A call fails with a connection error. Try it again, but not at once.
- hourglass hourglass=longer dice-5* | Double the longest wait after each failure, and choose a random time up to it.
- x!=last_try > undo-2 | After the last try, pass the error on. Other kinds of errors go out at once.
Remember:
- Check whether the function is async. A normal wrapper around an async function never sees its errors.
- Pass the clock or the sleep function as a parameter. Then the test does not have to wait.
- For millions of items, start a few workers that share one input, not one task per item.
Quiz: 40, 43, 45
@@ 21 | What does this print, and why? Python
Simple: Interviewers like short programs with a surprising output. Each surprise comes from a rule: when a value is calculated, which object is changed, or which name is meant. Do not learn the outputs. Learn the rules, and say the rule before you say the answer.
Like: One line in slow motion: t[1] += [3]
- box=t > list-ordered=[2] | t is (1, [2]). Python first takes the list out of the fixed pair t.
- plus > list-ordered*=[2,_3] | It adds 3 to this list. That works, because a list may change.
- list-ordered > box!=t | Then it tries to store the list in t again. A tuple forbids this: TypeError. But the 3 stays.
Remember:
- += on a list changes the same object, so everybody who holds this list sees the change.
- One yield anywhere turns the whole function into a generator. A return with a list then gives no items.
- 1, 1.0 and True are equal and have the same hash, so in a dictionary they are one key.
Quiz: 41, 42, 44
