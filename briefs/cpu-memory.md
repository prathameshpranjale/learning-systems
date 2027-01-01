@@ 0 | What the CPU does with one instruction
Simple: A processor calculates much faster than memory can deliver data. To avoid standing still, it works on many small steps at the same time. It does first what is ready, and it guesses what comes next. When too much depends on slow memory, it still has to wait.
Like: Making sandwiches at a busy counter
- sandwich~ sandwich > sandwich* | One person cuts, one fills, one wraps. Several sandwiches are in work at once. | Pipeline: many instructions at once, each in another stage
- hourglass=cheese > sandwich* | One order waits for cheese. The team makes other orders meanwhile. | Out-of-order execution: do what is ready
- user-check > sandwich! | A regular guest comes in, so they start the usual. Today it is wrong and is thrown away. | Branch prediction: a wrong guess costs 15 to 25 ticks (cycles)
Breaks: You can see when a kitchen team waits. A core that waits for memory is still shown as 100% busy by most tools.
Remember:
- A cycle is one tick of the processor. An addition takes about 1 cycle, a read from main memory about 300.
- A busy CPU may be calculating or waiting for memory. IPC, the finished instructions per cycle, tells you which.
- Right guesses are almost free. Conditions that change at random can slow down a loop that runs very often.
Quiz: 39
@@ 1 | The memory hierarchy, and why DRAM is slow
Simple: No memory is large, fast and cheap at once. So a computer has several. Small, fast ones sit close to the processor and are called caches. They keep copies of data that was used a short time ago. The large main memory is farther away and much slower.
Like: Where a worker keeps the tools
- hammer > hand*=1_second | The hammer hangs on the belt. | L1, the nearest cache. The real time is 1.7 ns, stretched here to 1 second
- box > hand=12_seconds | The toolbox stands at the other end of the room. | L3 cache, shared by many cores
- warehouse > hand=1_minute | The big store is in the next building. | Main memory (DRAM)
- truck! > hand=16_hours | Something must come from another city. | A read from an SSD
Remember:
- "In memory" can mean 2 ns or 100 ns. Ask at which level the data is found.
- A few slow loads (reads from memory) matter: 0.5% of the loads can take 20% of the time.
- Reading in order is faster than jumping around, even when nothing is in a cache.
Quiz: 28, 29
@@ 2 | Cache lines, and how an address finds its place
Simple: A cache never fetches a single byte. It fetches a block of neighbours, usually 64 bytes, called a cache line. It must also find each block again in about a nanosecond. So the address of the data itself says where in the cache to look.
Like: Buying one egg
- egg > package* | You need one egg, but the shop sells only whole boxes. | One byte is read, and the whole line of 64 bytes comes
- package > rows-3*=shelf_41 | The number on the box tells you its shelf at home. | The index, a part of the address, selects a set, a small group of places
- tag* > package | Several boxes stand on that shelf. You compare the labels to find yours. | The tag, the rest of the address, is compared
- package > egg*=no._5 | The last part of the number says which egg in the box you want. | The offset selects the byte inside the line
Breaks: You read one label after the other. The hardware compares all labels of the shelf at the same moment.
Remember:
- Neighbours come almost for free, so keep data together that is used together.
- The index says where to look, the tag says whose data it is, and the offset says which byte.
- Number of sets = cache size / line size / ways. Ways are the places in one set.
Quiz: 0, 2, 3
@@ 3 | Direct mapped, set associative, fully associative
Simple: Each block of data may be stored only in certain places of a cache. With few allowed places, the search is quick, but blocks push each other out. With many allowed places, this happens less, but the search costs more hardware. Most caches choose a middle way.
Like: Coat hooks at a school
- shirt shirt! > pin | Each coat has one fixed hook. Two children have the same hook, so one coat must always go. | Direct mapped: one possible place
- shirt shirt > pin pin | Each group of children shares a few hooks. Two coats now fit. | Set associative: a few places per set, usually 8 to 16
- shirt > pin pin pin | Any coat may hang anywhere. No fights, but you must search every hook. | Fully associative: only for very small caches
Remember:
- A conflict miss means that one set is too full while other places in the cache are free.
- Data smaller than the cache does not always fit. It must also spread over the sets.
- Table rows whose length is a large power of two, such as 4,096 bytes, can be slow in memory. A few unused bytes per row help.
Quiz: 4, 5
@@ 4 | A read, step by step: hit and miss
Simple: When a program reads a value, the processor looks in its nearest cache first. If the value is there, this is a hit, and it takes a moment. If not, this is a miss, and the request goes to larger and slower memories. Meanwhile the processor does other work.
Like: Asking for medicine at a pharmacy
- user > pill* | The pack lies behind the counter. You get it at once. | Hit in L1: about 5 cycles
- pill! > warehouse | It is not there. The clerk asks the back room, then the big supplier. | Miss: ask L2, then L3, then main memory
- user~ user* | While you wait, the clerk serves people who need something else. | Instructions that do not need the value go on
- package*=new package!=old | Your pack arrives. The shelf is full, so an old pack must go. | The line is stored, and an older one is evicted
Breaks: An old pack can be thrown away. A cache line that was changed must first be saved in the next level.
Remember:
- Misses that do not depend on each other overlap. Misses that do depend on each other add up.
- In a linked list, the next address is inside the data that is still on its way, so the core must wait.
- The same rule holds for services: send independent requests together, not one after the other.
Quiz: 1
@@ 5 | A write, step by step: hit, miss, dirty lines
Simple: When a program changes a value, the processor usually changes only its quick copy in the cache. Main memory still has the old value. The cache marks its copy as "dirty", which means changed but not yet saved below. It saves the copy later, when it needs the space.
Like: A waiter and the bill of one table
- pencil > receipt* | A guest orders coffee. The waiter notes it on the slip, not in the office book. | A write changes only the line in the cache
- coffee coffee > receipt | More orders follow. They all go on the same slip. | Many writes to one line cost no extra transfer
- receipt > book* | The guests leave. Now the total goes into the book, once. | Write-back: the dirty line is saved when it is evicted
Breaks: A waiter can start with an empty slip. A cache normally loads the whole line first, because a write changes only some of its bytes.
Remember:
- Write-back is fast, but until the line is saved, only the cache has the true value.
- A normal copy of 1 GB moves about 3 GB, because the target is also read before it is overwritten.
- Write-back is safe inside one machine. In a cache server that can fail alone, it can lose data.
Quiz: 6, 7, 8
@@ 6 | Miss types, replacement policies and prefetching
Simple: A miss means that the data is not in the cache. It can be new, the cache can be too small, too many blocks can want the same place, or another core, a second worker in the processor, changed the data. Each reason needs its own cure. The processor also tries to load data before you ask for it.
Like: A student with a small desk
- book~ > book* | The first time, every book must be fetched from the library. | Cold miss: first use of this data
- book! book book > book* | The desk holds three books, but the work needs four. One always has to go back. | Capacity miss: the cache is too small
- book=1 book=2 > book*=3 | The librarian sees you read parts 1 and 2, and brings part 3 early. | Prefetching: a pattern is found and the next lines are loaded
Remember:
- Find out the kind of miss first. A larger cache does not help when two cores fight for a line.
- Speed can fall suddenly when data grows a little past the size of the cache.
- The prefetcher can follow a regular pattern, but it cannot guess the next node of a mixed-up linked list.
Quiz: 26, 27, 30
@@ 7 | Cache coherence: MSI, MESI, MOESI and MESIF
Simple: Each core of a processor has its own cache, so the same data can exist in several copies. If one core changes its copy, the others would be wrong. A fixed set of rules prevents this: before a core writes, all other copies must be dropped.
Like: Two colleagues with the same price list
- file-text file-text | Both have a copy. Both may read it, at the same time. | State Shared: many readers
- phone > file-text! | One wants to change a price. First a call: "Throw your copy away." | The message "invalidate"
- pencil > file-text* | Now there is only one valid list, and it can be changed freely. | State Modified: one writer
- file-text* > file-text | The other one needs the list again and gets the new version. | A coherence miss. Afterwards both are Shared
Remember:
- Many cores can read the same data cheaply. Writing the same data from many cores is expensive.
- If a core knows that nobody else has a copy (state Exclusive), it writes without any message.
- Threads are parts of a program that run in parallel. A counter that all share gets slow. Give each its own and add them up.
Quiz: 9, 13, 14
@@ 8 | False sharing, store buffers and why memory barriers exist
Simple: Two surprises appear when several cores, the workers inside a processor, share memory. First, two threads can slow each other down although they use different variables, because these lie in the same block of memory. Second, a write waits for a moment in a private list, so other cores see it late.
Like: Two roommates and their notes
- user notebook-pen! user | One uses the left page, one the right. But only one can hold the notebook. | False sharing: two variables in one cache line
- notebook-pen* notebook-pen* | Each gets a notebook. Nobody waits any more. | Each variable on its own cache line
- sticky-note~ > user-x | One writes a message but still has it in the pocket. The other cannot know. | Store buffer: the write is not visible to other cores yet
- sticky-note* > user-check | New rule: first hand over all messages, then go on. | Memory barrier: wait until earlier writes are visible
Remember:
- If a program gets slower with more threads and has no lock, look for variables in the same cache line.
- Space between variables does not help when all threads write the same variable.
- A lock lets one thread in at a time. Locks, atomics and volatile (Java) contain the right barriers. A test may not show a missing one.
Quiz: 15, 16, 17
@@ 9 | The life of a cache line, from first touch to eviction
Simple: Data travels between memory and the cores in blocks of 64 bytes, called cache lines. If you change one byte, the whole block is loaded, owned and saved. Following one block from start to end shows all the rules together, and where the newest value is at each moment.
Like: The journey of one counter with the value 5
- memory-stick=5 > cpu*=core_0:_5 | Core 0 reads the counter. The whole block comes from main memory.
- cpu*=core_0:_6 memory-stick~=5 | Core 0 writes 6. Nobody else has a copy, so no message is needed.
- cpu!=core_0 > cpu*=core_1:_7 | Core 1 gets the block and writes 7. Core 0 loses its copy.
- cpu~=core_1 > memory-stick*=7 | Core 1 needs the space, so the block is written back to memory.
Remember:
- For most of its life, the newest value of a changed line is in one core, not in main memory.
- Cost follows the number of lines, not of values: reading every 8th or every 64th byte takes about the same time.
- A value that lies across two lines is slower, and another core can see it half old and half new.
Quiz: 10, 11, 12
@@ 10 | Virtual memory and the TLB
Simple: Each program uses its own private addresses. The processor must translate them to real places in memory, on every single read and write. The translation list is itself in memory, so looking there each time would be slow. A small cache in the processor, the TLB, keeps the latest translations.
Like: Letters inside a large company
- mail=desk_12 > circle-help | The letter says "desk 12". That means something only inside this company. | Virtual address: valid only in this process
- mail > book-open book-open | The clerk looks it up: building, floor, room, desk. Four books for one letter. | Page table walk: up to four extra reads
- mail > sticky-note* > check | The last places are on a small note. The next letter for that desk goes out at once. | TLB hit: no extra time
Breaks: A clerk translates each desk alone. A TLB entry covers a whole page of 4 KB, so neighbours use the same entry.
Remember:
- A TLB with 2,048 entries covers only 8 MB with pages of 4 KB. Large programs need more.
- Huge pages of 2 MB let one entry cover 512 times more. They help big databases and other programs with a lot of memory.
- A process cannot touch the memory of another one, because its own list has no entry for it.
Quiz: 19, 20, 21
@@ 11 | Page faults, copy-on-write, huge pages and context switches
Simple: The operating system is lazy on purpose. When a program asks for memory, it gets a promise, and the real memory comes at the first use. This moment is called a page fault. The system also lets two processes share memory until one of them changes something.
Like: A school that prints workbooks late
- user > book~=promised | Each pupil is promised a full workbook. Nothing is printed yet. | malloc, the call that asks for memory, returns at once, without real memory
- printer > file-text*=page_5 | A pupil opens page 5. Only now it is printed, and the pupil waits. | Page fault at the first touch
- user file-text user | Two pupils read the same printed page. | After fork, which copies a running program (process), both share the same memory
- pencil > copy*=own_page | One wants to write on it, and gets a copy of this one page. | Copy-on-write: only changed pages are copied
Remember:
- The first requests after a start are slow. Warm up the service before it gets traffic.
- A page fault that reads from disk takes 100 microseconds or more. Many of them long after the start can mean too little memory.
- Redis, a database in memory, needs free memory to save a snapshot: every page that changes meanwhile is copied.
Quiz: 22, 23, 24
@@ 12 | Cores, hyper-threads, NUMA and containers
Simple: A container is a program with limits on a shared server. Its CPU limit is an amount of time in each short period. When it is used up, the program must wait. Caches and memory are shared with the neighbours. In large servers, some memory is far from your core and slower. This is called NUMA.
Like: The laundry room of an apartment house
- house > clock*=1_hour | Each flat may use one hour of machine time per day. | CPU limit: a budget of time per 100 ms
- refresh-cw refresh-cw refresh-cw | One family starts three machines at once. The hour is gone after 20 minutes. | Several threads use up the budget together
- house! hourglass | They must wait until tomorrow, although machines are free. | Throttling: all threads stop until the next period
- house > droplet!=hot_water | Another flat washes a lot and takes the hot water, within its own hour. | Noisy neighbour: L3 and memory are not divided
Remember:
- Average CPU use can look low while a container is stopped again and again. Check the counter nr_throttled.
- Match the number of threads to the CPU limit. Many programs see all CPUs of the host instead.
- A vCPU is often one of two threads that share a core. Compare machine types with your own load test.
Quiz: 31, 33, 34
@@ 13 | Cache-friendly code 1: loop order, blocking and data layout
Simple: Two programs can do the same number of steps, and one can be many times slower. The reason is the order in which they visit the data. Memory arrives in blocks of neighbours. Good code uses everything in a block before it asks for the next one.
Like: Bringing leaflets to every house in town
- house* house* house* | You do one street, house after house, and then the next street. | By rows: each loaded line is used completely
- house > footprints! > house | You do house 1 of every street, then house 2 of every street. You mostly walk. | By columns: nearly every step needs a new line
- grid-3x3* > check | If you need both directions, you finish one small part of town at a time. | Blocking: work on pieces that fit into the cache
Remember:
- Walk through a matrix in the order in which it is stored. In C, C++ and numpy that is row by row.
- Few fields of many items: store each field in its own array. Whole items: keep the fields together.
- Change the layout only where a measurement shows that the time is lost. Elsewhere, clear code is worth more.
Quiz: 37
@@ 14 | Cache-friendly code 2: pointers, objects, hash tables and batching
Simple: Some data structures keep their values side by side. Others keep only directions to values that are spread all over memory. Following directions one by one is slow, because the processor learns the next place only after it has reached the current one.
Like: Collecting sweets at a party
- map-pin > map-pin > gift~ | A treasure hunt: each note tells you where the next note is. You must go step by step. | Linked list: one miss after the other
- list-checks > gift gift | You get a list of all places, so several friends can run at once. | Array of references: the misses overlap
- box* > gift* gift* gift* | All sweets are in one box in front of you. | Flat array: the values are neighbours
Remember:
- Prefer flat arrays of values, then arrays of references. Chains of references come last.
- A Python list or an ArrayList of Long holds pointers (directions) to objects, so it needs far more memory than a flat array.
- Test with data of real size and age. Fresh objects lie in good order, and old ones are spread out.
Quiz: 38
@@ 15 | Measuring: counters, tools and benchmark mistakes
Simple: You cannot see in the code why a program is slow, and even experts guess wrong. Processors count what happens inside them, for example how often data was missing in the cache. Tools read these counters and lead you from "it is slow" to the exact line.
Like: A visit to the doctor
- user > thermometer | You feel weak. The doctor does not guess, but measures first. | perf stat: is the core working or waiting?
- stethoscope > heart! | More tests show which part of the body has the problem. | perf record: which function and which line?
- pill > thermometer* | You get one medicine, and then the doctor measures again. | Change one thing, then measure again
Remember:
- If the program hardly uses the CPU, it waits for network, disk or a lock. Cache tuning will not help.
- Check the share first: making 3% of a request 6 times faster speeds up the whole by only about 3%.
- Test the real build with real data sizes, several times. The compiler may delete a loop with an unused result.
Quiz: 40
@@ 16 | Spectre and Meltdown: when speculation leaks data
Simple: Processors work ahead on a guess. If the guess was wrong, they throw the result away. But the data they loaded stays in the cache, and cached data is faster to read. By measuring time, an attacker can find out what was loaded, and so learn a secret.
Like: The secret order in the canteen
- user-x > clipboard!=secret | You may not see what your colleague ordered. | Secret data that a program may not read
- chef-hat > soup* | The cook starts that dish early, before the order is checked. | Speculative execution: work on a guess
- ban soup* | The order is cancelled, but the finished soup still stands there. | The result is thrown away, the cache line stays
- timer* > soup=at_once | You ask for each dish. The soup comes at once, so now you know. | Measuring the time shows which line was loaded
Remember:
- Speculation leaves traces in the cache, and timing makes these traces readable.
- Containers share the caches and the kernel, the core of the system. For code from strangers, use a virtual machine per customer.
- The Meltdown fix makes each system call (a request to the kernel) slower, so do more work in each call.
Quiz: 41, 42
@@ 17 | What all this decides in a system design
Simple: Knowing what one request costs inside the machine lets you plan with numbers. You can say how many servers you need, where the data fits, and why. Often one machine could do the work, and you take several because one may fail.
Like: From four numbers to a decision
- users=3,000 | 3,000 requests arrive each second at the busiest time.
- timer=1_ms | Each needs about 1 millisecond of work from a core.
- cpu* cpu* cpu* | 3,000 times 1 ms is 3 seconds of work per second. That is 3 busy cores.
- server server! server | One server is enough for the load. You take three small ones, because one may fail.
Remember:
- Cores needed = requests per second × CPU time per request. Then plan for about 50% load.
- Calculate the size of the data first. Small data that rarely changes can live in each server's own memory.
- Reports over a few columns: a column store, which keeps each column together. Single orders: a row store, which keeps each row together.
Quiz: 36
