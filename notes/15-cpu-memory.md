# CPU Caches and Memory
> What happens inside the processor on every load and store: caches, hits, misses, coherence, virtual memory, and what they decide in a system design.
@@lesson What the CPU does with one instruction
A CPU core repeats one job: take the next instruction, do it, move on. A modern core does this for hundreds of instructions at the same time. The whole topic of this page follows from one fact: **the core can calculate much faster than memory can deliver data**.

## The parts you need to know
| Part | What it is | Why it exists |
|---|---|---|
| **Register** | A named slot inside the core that holds one value, usually 64 bits | Arithmetic works on registers, not on memory |
| **ALU** | The circuit that adds, compares and shifts | Does the actual work, often in 1 cycle |
| **Load/store unit** | The circuit that reads and writes memory | Connects the core to the caches |
| **Clock cycle** | One tick of the core. At 3 GHz, 3 ticks take 1 nanosecond (ns) | The unit for all costs below |
| **Program counter** | The address of the next instruction | Tells the core where it is |

x86-64 has 16 general registers that a program can name. 64-bit ARM has 31. That is very little space, so a program must read values from memory all the time. A read from memory is called a **load**, and a write to memory is called a **store**. The line `total += price[i];` becomes three simple steps:

```
load   r1, [address of price + i*8]    read memory into a register
add    r2, r2, r1                      calculate
add    i, i, 1                         prepare the next round
```

The add takes 1 cycle. The load takes about 5 cycles if the data is in the nearest cache, and about 300 if it is in main memory. **The same line of code can differ in cost by a factor of 60.**

## Pipeline: an assembly line
One instruction passes through several stages: **fetch** it, **decode** it (find out what it asks for), **execute** it, and **write** the result into a register. The core does not wait for the last stage before it starts the next instruction.

```timeline
unit cycles
Instruction 1: 0-1 fetch; 1-2 decode; 2-3 execute; 3-4 write
Instruction 2: 1-2 fetch; 2-3 decode; 3-4 execute; 4-5 write
Instruction 3: 2-3 fetch; 3-4 decode; 4-5 execute; 5-6 write
step 0 The core fetches instruction 1. The other stages have nothing to do yet.
step 1 Instruction 1 moves on to decode. So the fetch stage is free, and instruction 2 can enter.
step 2 Now three instructions are in work at the same time, each one in another stage.
step 4 Instruction 1 is finished after 4 cycles.
step 5 Instruction 2 is finished only one cycle later, because most of its work was already done.
step 6 Instruction 3 is finished too. Three instructions took 6 cycles. One after the other, they would need 12.
```

Each instruction needs 4 cycles here, but one finishes every cycle. Real cores have about 15 to 20 stages, and they are also **superscalar**: they start several instructions per cycle, 4 to 8 on current server and laptop cores.

The average number of finished instructions per cycle is called **IPC**. It is the most useful single number about a running program. An IPC of 3 means that the core is well fed. An IPC of 0.3 usually means that it is waiting for memory.

## Out-of-order execution: work on what is ready
Suppose that instruction 1 is a load that takes 300 cycles. Instruction 2 needs its result. Instructions 3 to 50 do not. A simple core would stop. An **out-of-order** core continues with 3 to 50.

1. The core decodes instructions in program order and puts them into a queue, the **reorder buffer**. Intel's Golden Cove core has 512 entries.
2. Each instruction waits until its inputs are ready, and then runs, in any order.
3. Results become visible in the original order. This step is called **retire**. So a single thread never notices the shuffle.

Here are the first four instructions in the buffer:

```cells
They enter: 1 load, 2 needs 1, 3 add, 4 add
The core works ahead: 1 waits for DRAM, 2 waits for 1, *3 done, *4 done
The data arrives: *1 done, *2 done, 3 done, 4 done
They leave in order: *1 retires, *2 retires, *3 retires, *4 retires
step Four instructions enter the buffer. Number 2 needs the result of the load. Numbers 3 and 4 do not.
step The load needs 300 cycles. The core does not stand still: it finishes 3 and 4 first. But they may not leave yet.
step The data is here. The load is done, and now number 2 can run as well.
step All four leave in program order. For the program it looks as if they ran one after the other.
```

As long as the load at the front waits, nothing behind it can retire. New instructions keep coming in, so the buffer fills up, and then the core really stops. This is a **memory stall**. Most tools, including `top`, still report the core as 100% busy, because the thread is running from the view of the operating system.

> This is why "CPU is at 90%" does not tell you what the problem is. The core may be calculating, or it may be waiting for memory. IPC tells the two apart.

## Branch prediction and speculative execution
An `if` is a problem for an assembly line. The next instruction is not known until the condition is calculated. So the core **guesses**. The **branch predictor** remembers what happened at this branch before, and at the branches just before it. The core then runs the guessed path before it knows that the guess is right. This is **speculative execution**.

```flow
Fetch branch > Predict the direction > Run the guessed path > Condition is known > Guess right: keep the results
Fetch branch > Predict the direction > Run the guessed path > Condition is known > Guess wrong: throw away and start again
```

- **Right guess**: the branch is almost free. Loops are guessed right more than 99% of the time, because "go round again" is nearly always true.
- **Wrong guess**: all speculative work is thrown away and the pipeline is filled again. This costs roughly 15 to 25 cycles, which is about as much as a load from the L2 cache, the second of the cache levels in the next lesson.

## Worked example: sorting data makes a loop faster
This loop adds only the values of 128 and more. The data is random, from 0 to 255.

```cpp
#include <cstdint>
#include <vector>

uint64_t sum_big(const std::vector<int>& a) {
    uint64_t s = 0;
    for (int x : a)
        if (x >= 128) s += x;   // random data: a coin flip for the predictor
    return s;
}
```

I ran it on a laptop (12th generation Intel Core i5-1235U, one fast core, g++ 15.2). The vector has about 1 million values, and the loop goes over it 50 times. Vector instructions and branch removal were switched off, so that the `if` stays a real branch.

```bars
Random order: 245 ms
Same values, sorted: 17 ms
```

The work is identical. In the sorted array the answer is "no, no, no" for the first half and "yes, yes, yes" for the rest, so nearly every guess is right. In random order, half of the guesses are wrong. The extra time is about 4.3 ns per value. Every second value is a wrong guess, so one wrong guess costs about 9 ns here, including the work that was thrown away.

With the normal `-O2` option, the same code took 33 ms and 35 ms: no difference. The compiler replaced the branch with a **conditional move**, an instruction that calculates both cases and keeps one. There is nothing left to guess. The lesson: measure your real build before you "optimise" a branch.

## What this looks like in each language
| Language | What matters |
|---|---|
| C, C++ | The compiler decides between a branch and a conditional move. `[[likely]]` only changes the code layout, it does not control the predictor |
| Java | The JIT compiler (it compiles the program while it runs) watches which path is common and lays it out first. A benchmark without warm-up measures the interpreter, which runs the code before it is compiled |
| Python | One `a + b` runs through dozens of machine instructions and several branches in the interpreter. Your own `if` is a small part of the cost |

```real
Where: Every request handler. JSON parsing, routing and permission checks are mostly small branches and small loads, so the work of a web service depends on prediction and on caches more than on arithmetic speed.
Problem: A price filter in a shop's search service was fast in the test and three times slower in production. The test data was sorted by price, so the branch was easy to guess. Real data was not sorted.
Fix: Test with data that has the same order and the same mix as production. For a hot loop with an unpredictable condition, compute without a branch, or let the compiler do it, and confirm with the `branch-misses` counter.
Problem: A dashboard shows 85% CPU, and the team buys instances with a higher clock speed. The service becomes only slightly faster, because the cores were waiting for memory and memory did not become faster.
Fix: Look at IPC before you pay. A low IPC with many cache misses asks for smaller data or a larger cache. A high IPC with a busy CPU asks for more cores or less work.
```

@@lesson The memory hierarchy, and why DRAM is slow
No memory is large, fast and cheap at the same time. So a computer has several, arranged in levels: small and fast near the core, large and slow far away. Each level keeps a copy of the data that was used most recently from the level below.

The small, fast memories between the core and the main memory are called **caches**. They are numbered from the core outward: level 1 (L1), L2 and L3. If the core finds its data in a cache, that is a **hit**. If the data is not there, that is a **miss**, and the core must ask the next level.

## Sizes and speeds
These are rounded teaching numbers for a 3 GHz server core of the years 2020 to 2025. **This page uses them in all examples.** The time is the total time to get the data if it is found at that level.

| Level | Typical size | Time | Cycles at 3 GHz | Shared by |
|---|---|---|---|---|
| Register | 16 to 31 values | 0 | 0 | One thread |
| **L1i** and **L1d** (instructions, data) | 32 to 64 KB each | 1.7 ns | 5 | One core |
| **L2** | 0.5 to 2 MB | 5 ns | 15 | One core, usually |
| **L3**, also last-level cache | 10 MB to several 100 MB | 20 ns | 60 | Many cores |
| **DRAM** (main memory) | 16 GB to several TB | 100 ns | 300 | The whole machine |
| Local NVMe SSD | TBs | 100 µs | 300,000 | The machine |
| Another server, same data centre | | 500 µs round trip | 1,500,000 | |

```bars
log
L1: 1.7 ns
L2: 5 ns
L3: 20 ns
DRAM: 100 ns
SSD read: 100000 ns
Network round trip: 500000 ns
```

A picture for the memory: if an L1 hit took 1 second, L2 would take 3 seconds, L3 12 seconds, DRAM one minute, the SSD 16 hours and the network round trip more than 3 days.

L1 is split in two because the core reads instructions and data in the same cycle. Two small caches side by side can serve both without waiting. L2 and L3 hold both kinds.

## My own machine
A program that jumps through memory in a random order, one load after the other, shows the steps clearly. Same laptop as in the lesson before, with 48 KB L1d, 1.25 MB L2 and 12 MB of shared L3:

```bars
log
32 KB of data (fits L1): 1.6 ns
256 KB (fits L2): 4.7 ns
1 MB (nearly fills L2): 6.3 ns
4 MB (in L3): 25 ns
32 MB (in DRAM): 128 ns
256 MB (in DRAM): 146 ns
```

The last bars are slower than pure DRAM time, because the address translation also begins to miss. The lesson on the TLB explains that.

## Why caches are SRAM and main memory is DRAM
| | **SRAM** (caches) | **DRAM** (main memory) |
|---|---|---|
| One bit is | 6 transistors (electronic switches) that hold each other in place | 1 transistor and 1 tiny capacitor, which holds an electric charge |
| Reading | Direct, does not disturb the value | Drains the capacitor, so the value must be written back |
| Refresh | Not needed | Every cell, normally every 64 ms, because the charge leaks away |
| Space and price per bit | High | Low |

Size alone also costs time. A signal must cross a larger area, and more entries must be selected. That is why even SRAM is slower when the cache is bigger.

## Inside DRAM: banks, rows and the row buffer
A memory chip is a set of **banks**. Each bank is a large table with rows and columns. The chip cannot read one cell of the table directly. It must first copy a whole row, typically 8 KB across the chips of one memory module, into the **row buffer**. Then it can read columns from there. Each bank has its own row buffer.

The core sends an address to the **memory controller**, a part of the processor that gives the commands to the chips. How long the answer takes depends on the row that is open at that moment:

```graph
node Bank 0 0 0 store
node Row buffer 0 1 0 scan-line
node Memory controller 1 1 queue
node Bank 1 0 2 store
node Row buffer 1 1 2 scan-line
Memory controller -> Bank 0
Bank 0 -> Row buffer 0
Row buffer 0 -> Memory controller
Memory controller -> Bank 1
Bank 1 -> Row buffer 1
Row buffer 1 -> Memory controller
start Bank 0: row 5, row 9
start Bank 1: row 2
step The core needs data from row 5 of bank 0. No row is open, so the bank first copies row 5 into its row buffer. | Memory controller -> Bank 0: open row 5 | Bank 0 -> Row buffer 0: row 5 | Row buffer 0: *row 5
step Now the wanted column can be read. Opening and reading together take 21 ns. | Row buffer 0 -> Memory controller: 64 bytes | Memory controller: 64 bytes | *Row buffer 0
step The next address is in row 5 too. The row is still open, so only the column must be read: 10 ns. | Row buffer 0 -> Memory controller: next 64 bytes | Memory controller: 64 bytes, next 64 bytes | *Row buffer 0
step Another address is in bank 1. It opens its own row 2. Row 5 stays open in bank 0. | Memory controller: - | Memory controller -> Bank 1: open row 2 | Bank 1 -> Row buffer 1: row 2 | Row buffer 1: *row 2
step Now an address in row 9 of bank 0. The row buffer is taken, so row 5 must be closed first. | Memory controller -> Bank 0: close row 5 | Row buffer 0: -
step Only then can the bank open row 9. | Memory controller -> Bank 0: open row 9 | Bank 0 -> Row buffer 0: row 9 | Row buffer 0: *row 9
step The column is read. Closing, opening and reading took 32.5 ns, three times as long as in an open row. | Row buffer 0 -> Memory controller: 64 bytes | *Row buffer 0
```

So a DRAM access has three cases. The times are for a DDR4-3200 module sold as "16-18-18", where one memory clock is 0.625 ns:

| Case | What must happen | Time in the chip |
|---|---|---|
| **Row hit** | The row is already in the row buffer. Read the column (16 clocks) | 10 ns |
| **Row empty** | No row is open. Open it (18), read the column (16) | 21 ns |
| **Row miss**, also row conflict | Another row is open. Close it (18), open the new one (18), read (16) | 32.5 ns |

The rest of the 100 ns is the way there and back: the search in L1, L2 and L3, the on-chip network, the queue in the memory controller, and the transfer. Reading memory in order gives row hits. Jumping around gives row misses. That is one reason why sequential access is faster even when nothing is in a cache.

## Average memory access time
**AMAT** is the average time of one load. Count 1,000 loads of a typical program:

| Found in | Loads | Cycles each | Cycles in total |
|---|---|---|---|
| L1 | 950 | 5 | 4,750 |
| L2 | 35 | 15 | 525 |
| L3 | 10 | 60 | 600 |
| DRAM | 5 | 300 | 1,500 |
| **Sum** | 1,000 | | **7,375** |

AMAT = 7,375 / 1,000 = **7.4 cycles**, about 2.5 ns. Only 0.5% of the loads go to DRAM, but they are 20% of the time.

Textbooks write the same thing as a formula: hit time + miss rate × miss penalty, applied level by level. The miss rates are **local**, which means "of the loads that arrive at this level": L1 5%, L2 15 of 50 = 30%, L3 5 of 15 = 33.3%. The penalties are the extra cycles for each level: 15 − 5 = 10 for L2, 60 − 15 = 45 for L3, and 300 − 60 = 240 for DRAM.

```
L3 part:  45 + 0.333 x 240 = 125
L2 part:  10 + 0.30  x 125 = 47.5
AMAT:      5 + 0.05  x 47.5 = 7.375 cycles
```

Now a new release makes objects bigger, and 10 loads in 1,000 go to DRAM instead of 5. The sum becomes 945 × 5 + 525 + 600 + 3,000 = 8,850, so AMAT is 8.9 cycles: **20% slower from a change of half a percent**. Small changes in the miss rate matter, exactly as with the hit rate of a Redis cache.

## Latency and bandwidth are different limits
**Latency** is how long one load takes. **Bandwidth** is how much data can flow per second. A memory **channel** is one connection between the processor and its memory modules. One channel of DDR4-3200 can move 3.2 billion transfers × 8 bytes = 25.6 GB per second.

Memory usually delivers blocks of 64 bytes (the next lesson explains them). If each load must wait for the previous one, you get one block every 100 ns, which is 0.64 GB per second: 2.5% of the channel. To use the bandwidth, many loads must be on the way at once. The core does this for you when the loads are independent, for example in a plain loop over an array. It cannot do it when the next address is inside the data that is still on its way, as in a linked list.

```real
Where: Every estimate in a system design. "Data in memory" can mean 2 ns or 100 ns, and "in memory on another server" means 500 µs. Knowing the ladder tells you which step is worth removing.
Problem: A team moved a small lookup table of country settings into Redis "because memory is fast". Each request read it 40 times, one after the other. That added 40 × 0.5 ms = 20 ms to every request.
Fix: Keep small data that rarely changes in the memory of the process, where one lookup costs well under a microsecond. Refresh it in the background. If data must stay remote, fetch all keys in one round trip.
Problem: A service ran well with 8 threads. With 32 threads on the same machine the throughput hardly grew. CPU looked busy, but the total memory traffic had reached the limit of the memory channels.
Fix: Measure memory bandwidth, not only CPU. Reduce the bytes read per request, or choose an instance type with more memory channels per core. More threads cannot help when the shared pipe is full.
Story: Cloudflare compared a server with one AMD EPYC 7642 to its previous generation with two Intel Xeon Platinum 6162. The AMD chip has 256 MiB of L3 cache. It served 50% more requests per second in the lab and 36% more in production, and Cloudflare explained the result with cache locality. | https://blog.cloudflare.com/impact-of-cache-locality/
```

@@lesson Cache lines, and how an address finds its place
A cache never stores single bytes. It stores **cache lines**: blocks of 64 bytes on x86 and on most ARM servers (128 bytes on Apple's M chips). If you read one byte, the whole line comes with it.

## Why whole lines
Two habits of programs make caches work. They are called **locality**:

- **Temporal locality**: data that was used now will probably be used again soon. A loop counter is an example. So keep it.
- **Spatial locality**: data next to it will probably be used soon. The next array element is an example. So fetch the neighbours too.

A 64-byte line holds 16 integers of 4 bytes. If you walk through an integer array, the first access to each line misses, and the next 15 hit: a hit rate of 15/16 = 93.75%, without any cleverness.

```cells
One 64-byte line: *a[0] miss, a[1] hit, a[2] hit, a[3] hit, a[4] hit, a[5] hit, a[6] hit, a[7] hit
the rest of it: a[8] hit, a[9] hit, a[10] hit, a[11] hit, a[12] hit, a[13] hit, a[14] hit, a[15] hit
Next line: *a[16] miss, a[17] hit, a[18] hit, a[19] hit, ... , ... , ... , ...
```

Lines have fixed borders, at addresses that are multiples of 64. A value that crosses a border needs two lines. Compilers avoid this by **alignment**: an 8-byte number is placed at a multiple of 8.

## What one cache entry contains
A line in the cache needs more than its data. The hardware must know whose data it is.

```fields
Valid bit:3, Dirty bit:3, Tag:12, Data (64 bytes):40
```

- **Valid**: is there anything useful in this entry? After power-on, all entries are invalid.
- **Dirty**: was the line changed here, and not yet in the level below?
- **Tag**: the part of the memory address that identifies the line.
- In practice there are also bits for the coherence state and for the replacement order. Later lessons use them.

"48 KB of L1" counts only the data. The tags and the other bits come on top.

## Splitting the address
The cache has to answer one question in about a nanosecond: "is this address here, and where?" Comparing with every entry would need too much hardware. So the address itself says where to look.

Think of a post office with 100 shelves. Parcel 5,327 always lies on shelf 27, its last two digits, so the clerk looks at one shelf only. The rest of the number, 53, is on the label. It is needed, because parcel 8,127 also belongs on shelf 27.

A cache does the same with bits. It cuts the address into three parts:

```fields
Tag (which block is it):36, Set index (where to look):6, Offset (which byte):6
```

1. **Offset**: the lowest bits, the position inside the line. 64 bytes need 6 bits, because 2 to the power of 6 is 64.
2. **Index**: the next bits, the number of the **set**. A set is a small group of entries in which this line may be stored.
3. **Tag**: all other bits. They are stored with the line and compared on each lookup.

The size of the parts follows from the cache:

```
number of lines = cache size / line size
number of sets  = number of lines / ways          (ways = entries per set)
index bits      = log2(number of sets)
```

| Cache (my laptop, fast core) | Lines | Ways | Sets | Offset bits | Index bits |
|---|---|---|---|---|---|
| L1d, 48 KB | 768 | 12 | 64 | 6 | 6 |
| L2, 1.25 MB | 20,480 | 10 | 2,048 | 6 | 11 |
| L3, 12 MB | 196,608 | 12 | 16,384 | 6 | 14, mixed by a hash |

## Worked example 1: a tiny cache
Take a cache with 8 lines of 64 bytes and 2 ways. That gives 4 sets, so 2 index bits. Where does byte address 420 go?

```
block number = 420 / 64 = 6      (rest 36)
offset       = 36
set index    = 6 mod 4 = 2
tag          = 6 / 4 = 1
```

So the cache looks in set 2, compares the two stored tags with 1, and if one matches, returns byte 36 of that line. In bits, 420 is `1 10 100100`: tag 1, index 2, offset 36. No division is needed. The hardware only connects the right wires.

## Worked example 2: a real L1d
Address `0x7FFE3A7C` in the 48 KB cache with 64 sets. The lowest 12 bits are `0xA7C`, in binary `1010 0111 1100`:

```
offset = lowest 6 bits   = 111100  = 60
index  = next 6 bits     = 101001  = 41
tag    = everything else = 0x7FFE3
```

The cache reads all 12 entries of set 41 at once and compares 12 tags with `0x7FFE3` in parallel. A 4-byte read at offset 60 uses bytes 60 to 63 and just fits. An 8-byte read at this address would cross into the next line and need two lookups.

## Why index and offset are 12 bits together
The addresses in a program are not the real places in the memory chips. The program uses **virtual** addresses, and the hardware translates each one into a **physical** address, in blocks of usually 4 KB called pages (see the lesson on virtual memory). The cache must check the physical address. Does it have to wait for the translation?

No. The translation changes only the number of the page, and not the position inside the page, the **page offset**. For 4 KB pages, that offset is exactly the lowest 12 bits. Offset and index of this L1 use the same 12 bits, so they are known at once. The cache can **start reading the set before the translation is ready**, and compare the tags when it arrives.

This has a price. With 64 sets and 64-byte lines, one way holds 4 KB, and the L1 can only grow by adding ways: 8 ways give 32 KB, 12 ways give 48 KB. Apple uses 16 KB pages, and that is one reason why its L1 data cache can be 128 KB.

## What this changes in your code
| | Python | Java | C++ |
|---|---|---|---|
| 1,000 whole numbers one after the other | `array('q')` or numpy: 8,000 bytes | `long[]`: 8,000 bytes plus a small header | `vector<long long>`: 8,000 bytes |
| The usual container | `list` holds pointers. Each number is an object of 28 bytes elsewhere | `ArrayList<Long>` holds references to objects of 16 or more bytes | The same `vector` |
| Can you control alignment? | No | Not directly | Yes, `alignas(64)` |

```real
Where: File formats, network packets and databases use the same idea at a larger scale. A database page of 8 KB is a "cache line" between disk and memory: fetching one row brings its neighbours.
Problem: A session object had 30 fields, and the three that every request needs were spread over it. Each request touched three or four lines per session instead of one.
Fix: Put the fields that are used together next to each other. In C++ order the members by use and check with `pahole`, a tool that prints the layout of a struct. In Java the JVM chooses the order, so split rarely used fields into a second object.
Problem: A C program read 8-byte numbers directly from a packed network buffer at odd addresses. It worked on the laptops, was slower than expected, and the compiler was allowed to break it, because unaligned access through a normal pointer is undefined behaviour in C.
Fix: Copy the bytes with `memcpy` into a normal variable. Compilers turn this into one load instruction. Design binary formats so that large fields start at multiples of their size.
```

@@lesson Direct mapped, set associative, fully associative
Some bits of the address, the **index**, say in which **set** a line may live. A set is a small group of entries. The number of entries per set, the **ways**, decides how much freedom the cache has. This is the main design choice in every cache, and the source of a strange kind of slowness.

## The three types
A cache has 8 entries. In how many of them may line number 12 be stored? In one (12 modulo 8 = entry 4), in the two entries of one set (12 modulo 4 = set 0), or in all eight? These are the three types:

| Type | A line can go to | Compare on lookup | Good | Bad |
|---|---|---|---|---|
| **Direct mapped** (1 way) | Exactly one entry | 1 tag | Simple, fast, little power | Two hot lines with the same index push each other out again and again |
| **Set associative** (N ways) | Any of N entries in one set | N tags | Good compromise | More comparisons, needs a replacement policy |
| **Fully associative** | Any entry | All tags | No conflicts at all | Hardware cost grows with size, so only for very small structures |

Where each is used: L1, L2 and L3 are set associative, usually with 8 to 16 ways. A first-level TLB, a cache for address translations with some dozens of entries, can be fully associative. Direct mapped is rare in modern CPUs for data, but common as an idea in software: an array indexed with `hash(key) % size`, where a new key simply replaces the old one, is a direct mapped cache.

The same 8 lines, arranged in three ways:

```cells
Direct mapped (8 sets): set 0, set 1, set 2, set 3, set 4, set 5, set 6, set 7
2-way (4 sets): set 0, set 0, set 1, set 1, set 2, set 2, set 3, set 3
Fully associative (1 set): any, any, any, any, any, any, any, any
```

## Worked example: five accesses
Use the tiny cache from the lesson before: 8 lines, 2 ways, 4 sets. When a set is full, it removes the line that was not used for the longest time (LRU). The program reads the addresses 0, 256, 0, 512, 256.

Their block numbers are 0, 4, 0, 8, 4. All of them modulo 4 are 0, so **all go to set 0**, while sets 1, 2 and 3 stay empty.

| Access | Block | Set 0 before | Result | Set 0 after |
|---|---|---|---|---|
| 0 | 0 | empty | Miss, first use (cold) | 0 |
| 256 | 4 | 0 | Miss, first use (cold) | 0 and 4 |
| 0 | 0 | 0 and 4 | **Hit** | 0 and 4 |
| 512 | 8 | 0 and 4 | Miss, first use. Removes 4, the least recently used | 0 and 8 |
| 256 | 4 | 0 and 8 | Miss, but it was here before: a **conflict miss** | 4 and 8 |

The cache has room for 8 lines and the program uses only 3. Still, the last access misses. In a fully associative cache it would hit. This is the definition of a conflict miss.

## Try it
Start with the pattern "Two arrays that collide" and 1 way, and press "Run all". Then change the ways to 2 and compare the hit rate. After that, compare "Row by row" with "Column by column", and watch which addresses share a set.

```viz cpucache
```

The interactive has one cache and one core. A fourth kind of miss, the coherence miss, needs a second core. You will meet it in the lesson on coherence.

## The same cache in a few lines of code
This simulator is enough to test any access pattern. I used it to check the numbers below.

```python
from collections import OrderedDict

def run(addresses, lines=8, ways=2, line_size=64):
    sets = [OrderedDict() for _ in range(lines // ways)]
    hits = 0
    for a in addresses:
        block = a // line_size
        index, tag = block % len(sets), block // len(sets)
        s = sets[index]
        if tag in s:
            hits += 1
            s.move_to_end(tag)          # now the most recently used
        else:
            if len(s) == ways:
                s.popitem(last=False)   # evict the least recently used
            s[tag] = True
    return hits, len(addresses)

# Two integer arrays whose starts are 4096 bytes apart, read in turns
pairs = [x for i in range(64) for x in (i * 4, 4096 + i * 4)]
print(run(pairs, ways=1))   # (0, 128)
print(run(pairs, ways=2))   # (120, 128)
```

With 1 way, not one of 128 accesses hits. Each array removes the line of the other. With 2 ways, 120 of 128 hit. The 8 misses are the 8 lines that must be loaded once.

## The critical stride on a real CPU
A **stride** is the distance between one access and the next. The L1d of my laptop has 64 sets and 64-byte lines. So addresses that are 64 × 64 = **4,096 bytes** apart always have the same index. The set has 12 places. What happens if a program uses 16 such lines in turns? I compared it with 16 lines that are 4,160 bytes apart. They lie on the same number of memory pages, but in different sets.

```bars
8 lines, 4096 bytes apart: 1.6 ns
8 lines, 4160 bytes apart: 1.6 ns
16 lines, 4096 bytes apart: 3.3 ns
16 lines, 4160 bytes apart: 1.6 ns
```

Sixteen lines are only 1 KB of data in a 48 KB cache. With the bad distance, they do not fit into their set, and the time doubles, because the program now lives partly in L2.

This is why **sizes that are powers of two can be slow**. In a matrix with 1,024 columns of 4 bytes, one row is 4,096 bytes. Then all elements of one column fall into the same set. Adding a few unused columns (**padding**) moves them to different sets.

> Common mistake: "The working set is smaller than the cache, so it fits." It fits only if the addresses are spread over the sets.

L2 and L3 use physical addresses for the index, and the L3 also mixes the bits with a hash. The operating system chooses the physical pages, so patterns from your code are less visible there.

```real
Where: Image processing, matrix code and machine learning kernels, where rows with 1,024 or 4,096 elements are normal. Also hash tables with a power-of-two size and keys that share their low bits.
Problem: An image filter became much slower for pictures exactly 4,096 pixels wide than for 4,000. The larger number of pixels explains 2%, not a factor of three. The columns of the picture shared a few cache sets.
Fix: Add some unused bytes to the end of each row, so that the row length is no longer a multiple of 4,096 bytes. Image libraries call this the stride or pitch. Working in small blocks helps as well.
Problem: A team wrote its own in-process cache as an array with `hash(user) % 1024`. Two very active users got the same slot. Both were loaded from the database on nearly every request.
Fix: This is a conflict miss in software. Give each slot 4 or 8 entries and replace the oldest, which is a set associative cache. Or use a library cache with a hash map and a proper eviction policy.
```

@@lesson A read, step by step: hit and miss
This lesson follows one load, `x = a[i]`, from the core to the memory chip and back. First the good case, then the bad one.

## The read hit
The element is at address `0x7FFE3A78`, and its line is already in L1. (These are the numbers of the last lessons: set 41, tag `0x7FFE3`, and offset 56, so 8 bytes just fit into the line. To keep the example short, the virtual and the physical address are the same here.)

1. The **load unit** calculates the virtual address: start of `a` plus `i` × 8.
2. Two things start at the same time. The low 12 bits select set 41 of L1. The high bits go to the **TLB**, a small cache of address translations.
3. The cache reads the 12 tags of set 41. The TLB delivers the physical page.
4. Twelve comparators check the 12 tags against the physical address. One matches, and its line is valid: a **hit**.
5. The offset selects bytes 56 to 63 of the line. The value goes to the register.
6. The replacement bits of the set are updated: "this way was used just now".

Total: **about 5 cycles, 1.7 ns**. The core can start two or three such loads in every cycle, so with independent loads it hardly notices the 5 cycles.

One step happens before the cache answers: the core also checks its own **store buffer**, the list of writes that have not reached the cache yet. If this thread has just written `a[i]`, the value comes from there (**store forwarding**).

## The read miss
Now no tag matches. The line is nowhere in the caches. This is what happens next:

```seq
Core -> L1: load address X
note: L1 has no matching tag. A miss entry is created
L1 -> L2: need line X
L2 -> L3: not here, need line X
L3 -> Memory controller: not here, need line X
Memory controller -> DRAM: open row, read column
DRAM --> Memory controller: 64 bytes
Memory controller --> Core: line X, filled on the way
note: L1 removes an old line and stores X
```

1. **L1 misses.** The cache writes a note into a **miss status holding register** (MSHR, Intel calls it a line fill buffer): "line X is on its way, register r1 waits for bytes 56 to 63".
2. **The core goes on.** The load waits in the reorder buffer. Later instructions that do not need the value still run.
3. **L2 is checked**: other index bits, other tags, same principle. A miss again, after about 15 cycles in total.
4. **L3 is checked**, about 60 cycles in total. L3 is shared, so the hardware also finds out here if another core has a changed copy of the line. If so, that core must deliver it. The lesson on coherence covers this case.
5. **The memory controller** puts the request into a queue, sends it to the right bank, and the row is opened if necessary.
6. **The data comes back** as a burst of 8 transfers × 8 bytes = 64 bytes. Memory can send the 8 bytes that the core waits for first (**critical word first**), and the core can continue before the rest has arrived.
7. **Fill**: the line is stored in L1 and, depending on the design, in L2 and L3. The MSHR wakes up the waiting load and is free again.

```timeline
unit cycles
Found in L1: 0-5 L1
Found in L2: 0-5 L1; 5-15 L2
Found in L3: 0-5 L1; 5-15 L2; 15-60 L3
From DRAM: 0-5 L1; 5-15 L2; 15-60 L3; 60-300! memory controller and DRAM
```

## Eviction: making room
The set of the new line is full. So one of its lines must leave. This is an **eviction**.

- The replacement policy chooses a victim, usually a line that was not used for a long time.
- **The victim is clean** (same as the copy below): it can simply be overwritten. No traffic.
- **The victim is dirty** (changed here): its data must be saved in the next level first. The cache moves it into a small **write-back buffer**, so that the new line does not have to wait, and writes it down later.

So one read miss can cause a write. That surprises people who look at memory traffic: a program that only reads can still push out dirty lines that were written before.

## Many misses at the same time
Early caches stopped at the first miss. Modern ones are **non-blocking**. They continue to serve hits, and also other misses, until all MSHRs are in use. A core has roughly 10 to 25 of them for L1, depending on the design (16 in Golden Cove).

- A second load to **the same line** does not send a second request. It is added to the existing entry. The first load is the primary miss, the next is a secondary miss.
- Loads to **different lines** travel in parallel.
- When all entries are in use, the next miss has to wait.

This gives an upper limit for one core with random reads. If 12 lines are on the way at any moment, and each needs 100 ns, then 12 lines arrive every 100 ns: 12 × 64 bytes / 100 ns = 7.7 GB per second. (This rule, rate = things on the way / time for each, is called Little's law.)

## Worked example: does the next load depend on this one?
I measured 2 million random lookups in a table of 256 MB, once with independent keys, and once with a small trick that makes each address depend on the previous result.

```cpp
#include <cstdint>
#include <vector>

// The address of each load is known early: many misses travel together
uint64_t independent(const std::vector<uint64_t>& t, const std::vector<uint32_t>& keys) {
    uint64_t s = 0;
    for (uint32_t k : keys) s += t[k];
    return s;
}

// The address needs the last result: one miss after the other
uint64_t dependent(const std::vector<uint64_t>& t, const std::vector<uint32_t>& keys) {
    uint64_t s = 0;
    for (uint32_t k : keys) s += t[k ^ (s & 1)];
    return s;
}
```

```bars
Independent lookups: 19 ns each
Dependent lookups: 183 ns each
```

(My test also mixed the key with a multiplication, in both versions.) In the second version, `s & 1` is the last bit of the sum so far. So the next address is unknown until the load before it has finished. The number of misses is the same. The time differs by a factor of nearly 10, because the independent version has nearly 10 misses on the way at once. A linked list, a tree and a chain of object references are the dependent case. An array of numbers is the independent case.

```timeline
unit ns
Dependent 1: 0-100 miss
Dependent 2: 100-200 miss
Dependent 3: 200-300 miss
Independent 1: 0-100 miss
Independent 2: 5-105 miss
Independent 3: 10-110 miss
step 0 Both programs send their first load. The independent one already knows the next addresses.
step 10 Three independent loads are now on the way together. The dependent program can only wait.
step 100 The first data arrives. Only now does the dependent program know its second address.
step 110 The independent program already has all three values.
step 200 The dependent program sends its third load.
step 300 It is finished. The same three misses took 300 ns instead of 110 ns.
```

## How you see misses in production
On Linux, `perf stat -e cycles,instructions,cache-misses -p PID` shows the total. For Intel CPUs, events such as `cycle_activity.stalls_l3_miss` count the cycles in which the core stood still because of DRAM. The lesson on measuring explains how to read them.

## The idea in system design
A read in a web system has the same shape: process memory, then Redis, then the database. The vocabulary is the same, and so are the solutions:

| In the CPU | In a web system |
|---|---|
| MSHR: one request per line, others join it | Request coalescing: one query per key, others wait for it |
| Eviction of a dirty line costs a write | A write-behind cache must flush before it can drop a key |
| Independent misses overlap | Send independent calls in parallel or as one batch |
| Dependent misses add up | The "N+1 query" pattern: each step waits for the last one |

```real
Where: The hot path of every service that looks up objects by key: sessions, carts, permissions, ad candidates.
Problem: A recommendation service looked up 500 items per request, and each lookup followed a chain of four references: map entry, item, details, price. In a large heap nearly every step was a miss. 500 × 4 × 100 ns is 0.2 ms of pure waiting per request, and it grew with each new field that became its own object.
Fix: Put price and the few needed fields directly into one compact record. One miss per item instead of four, and the misses of different items can overlap.
Problem: The same service called a price API once per item, one after the other. The code looked like the loop above, only with 1 ms per step: half a second per request.
Fix: Collect the 500 IDs and send one batch request, or a few in parallel. Always ask: does the second request really need the answer of the first?
```

@@lesson A write, step by step: hit, miss, dirty lines
A write is harder than a read. After it, two copies of the data are different: the one in the cache and the one in memory. Each cache needs a rule for two questions. **When is memory updated? And what happens if the line is not in the cache?**

## Question 1: the line is in the cache (write hit)
A counter is 5 in the cache and 5 in memory. Now the program writes 6. Does memory get the 6 at once, or later?

| Policy | On a write hit | Good | Bad |
|---|---|---|---|
| **Write-through** | Change the line here **and** send the write to the next level at once | The level below is always correct, eviction is free | Every write uses bandwidth |
| **Write-back** | Change only the line here and set its **dirty bit**. The level below gets it at eviction | Many writes to one line cost one transfer | The level below is out of date, eviction costs a write |

The main processors for servers and laptops use write-back at all levels. Write-through is found in some small L1 caches, in simple embedded processors, and in L1 designs where a write-back L2 is close behind it.

**The difference in numbers.** A loop increases one counter in memory 1,000,000 times. The counter has 8 bytes.

- Write-through: 1,000,000 writes × 8 bytes = 8 MB go to the next level.
- Write-back: the line becomes dirty once and is written once, at eviction: 64 bytes.

## Question 2: the line is not in the cache (write miss)
| Policy | On a write miss | Fits with |
|---|---|---|
| **Write-allocate** | Load the line into the cache first, then change it there | Write-back, because more writes to the same line are likely |
| **No-write-allocate** (write-around) | Send the write to the next level and do not load the line | Write-through, and data that is written once and not read soon |

Why must the line be loaded if we want to overwrite it? Because a store changes 1 to 64 bytes, and the cache has only one valid bit for the whole line. If 8 bytes are new, the other 56 must come from somewhere. This load is called **read for ownership** (RFO): it brings the data and also asks the other cores to give up their copies.

## A write hit, traced
The usual combination, write-back with write-allocate. The instruction is `a[i] = 7`:

1. The store calculates its address and value. Both go into the **store buffer**, a small waiting list inside the core (roughly 50 to 110 entries). The program continues at once.
2. The store retires, which means it is now certain that it really happens and was not a wrong guess. Speculative stores must never reach the cache.
3. The store reaches the front of the buffer. L1 is searched: set 41, compare tags, **hit**.
4. The core checks that it is the only owner of the line. If other cores have copies, they must drop them first (next lessons).
5. The 8 bytes are written into the line and the **dirty bit** is set. L2, L3 and DRAM still have the old value. That is allowed.

## A write miss, traced
```seq
Core -> Store buffer: store 8 bytes to line X
note: The core continues with other work
Store buffer -> L1: write line X
note: Miss. Write-allocate: get the line first
L1 -> L2, L3, DRAM: read for ownership of X
L2, L3, DRAM --> L1: 64 bytes, and nobody else has a copy
Store buffer -> L1: merge the 8 bytes, set dirty
note: Much later, X is evicted
L1 -> L2, L3, DRAM: write back 64 bytes
```

The core does not wait for the miss, because the store buffer hides it. So **a store miss is usually cheaper for the program than a load miss**. This is true until the store buffer is full. Then the core stops. Programs that write a lot of new memory run into this limit.

## What a dirty line does on its way down
A dirty line moves down one level at a time: L1 to L2 when it is evicted from L1, L2 to L3 later, and L3 to DRAM at the end. In each step the dirty bit goes with it.

```graph
node Core 0 0 cpu
node L1 1 0
node L2 and L3 1 1
node DRAM 0 1 memory-stick
Core -> L1
L1 -> L2 and L3
L2 and L3 -> DRAM
start L1: counter 5
start L2 and L3: counter 5
start DRAM: counter 5
step All copies are the same. The line in L1 is clean. | *L1
step The core writes 6. Only L1 changes, and it marks the line as dirty. All levels below are out of date now. | Core -> L1: write 6 | L1: *counter 6, *dirty | L2 and L3: ~counter 5 | DRAM: ~counter 5
step The program adds 1 another 999 times. No write leaves L1, so they all are fast. | Core -> L1: 999 more writes | L1: *counter 1005, dirty
step L1 needs the place for another line. The dirty line moves down one level, and it is still dirty there. | L1 -> L2 and L3: counter 1005 | L1: other line | L2 and L3: *counter 1005, *dirty
step Much later, L3 needs the place too. Only now is DRAM written: one transfer for 1,000 writes. | L2 and L3 -> DRAM: counter 1005 | L2 and L3: other line | DRAM: *counter 1005
```

Between the first write and the last write-back, **only the cache has the true value**. If the power fails, this value is lost, like everything in DRAM. That is why a database writes its log to disk and calls `fsync`, and does not rely on "it is in memory".

## Worked example: copying costs three times, not two
A program copies an array of 1 GB to another place. How much memory traffic is that?

```bars
Read the source: 1 GB
Read the target (for ownership): 1 GB
Write the target back: 1 GB
```

The expected 2 GB are really 3 GB. The second one is pure waste, because every byte of the target will be overwritten. CPUs have two answers:

- **Non-temporal stores** ("we will not need this again soon", `_mm_stream_si128` and relatives on x86) skip the cache. They collect 64 bytes in a **write-combining buffer** and send the full line to memory. The total is 2 GB. But the target is then not in the cache, so this is only good for large copies that are not read right away.
- `memcpy` in the C library switches to such stores by itself when the block is large. Use it instead of your own loop.

## Reading and writing the same line again and again
Write-back is excellent for a hot counter **in one thread**: all writes stay in L1. With several threads the picture changes completely, because the line must move between the cores. That is the topic of the lesson on coherence.

## The same choice in your architecture
You choose between the same policies when you put Redis in front of a database. The words even are the same:

| CPU | Web system | Same trade-off |
|---|---|---|
| Write-through | Write-through cache | Safe and simple, each write pays the full price |
| Write-back | Write-behind cache | Fast, but data is lost if the cache dies first |
| No-write-allocate | Write-around | Good if new data is rarely read soon |
| Dirty bit | "Not yet saved" queue | Somebody must remember what to save |

One difference matters. A CPU cache is lost together with the whole machine, so no other machine sees half of the data. A Redis node can fail alone, while the database goes on with old values. So write-back is the safe default in hardware and a risky choice in a distributed system. The notes on caching go through each strategy.

```real
Where: Logging, metrics and data pipelines: programs that write much more than they read. Also database buffer pools, which mark changed pages as dirty and write them later, the same idea with 8 KB or 16 KB pages.
Problem: An ingest service cleared a 64 MB buffer to zero before each batch, although the batch then overwrote it completely. Profiling showed `memset` as the largest function. Each round pulled 64 MB into the cache and threw out everything that was useful.
Fix: Do not clear what will be overwritten. Use smaller buffers, 256 KB for example, that stay in L2, and use the same buffer again.
Problem: A metrics library updated a "last seen" timestamp in every object on each read. All these lines became dirty, so later evictions wrote them back. The read-only workload produced a constant stream of memory writes.
Fix: Write only if the value changes in a useful way, for example once per second: `if (now - last > 1000) last = now;`. A read that avoids a write is cheaper, and it helps even more when several cores share the object.
```

@@lesson Miss types, replacement policies and prefetching
"We have cache misses" is not a diagnosis. There are four kinds, and each needs a different fix.

Think of the books on your desk. A book can be missing because you never fetched it, because the desk is too small, because two books must use the same place, or because a colleague took it to write in it. The table has the same four reasons.

## The four kinds of misses
| Miss | Why it happens | Test question | What helps |
|---|---|---|---|
| **Compulsory** (cold) | First access to this line ever | Would it miss in an endless cache? Yes | Prefetching (loading early, see below), fewer different lines |
| **Capacity** | The program uses more lines than the cache has | Would a fully associative cache of this size miss too? Yes | Smaller data, working in blocks, a larger cache |
| **Conflict** | Too many lines in the same set, while others are free | Would a fully associative cache hit? Yes | Padding (unused bytes that move data to another set), other sizes, more ways |
| **Coherence** | Another core wrote to the line, so our copy was invalidated | Would it hit with only one thread? Yes | Less sharing, one copy per thread |

The first three are called the "three Cs". The fourth came with multi-core processors, and in server programs it is often the most expensive one.

**Example.** A cache has 512 lines (32 KB). A program goes through an array of 48 KB, that is 768 lines, twice, in order.

- First round: 768 cold misses (without a prefetcher).
- Second round: with LRU, line 0 was removed long before we come back to it. All 768 accesses to a new line miss again: capacity misses.
- An array of 24 KB (384 lines) would have 384 cold misses and then only hits. **The step at the cache size is sharp.** This is why performance can fall suddenly when data grows by a little.

## Replacement: who has to leave?
When a set is full, one line must go. The best choice would be the line that is needed furthest in the future (**Belady's rule**). Nobody knows the future, so hardware estimates it from the past.

| Policy | How it works | Cost and use |
|---|---|---|
| **LRU** (least recently used) | Remove the line that was not used for the longest time | Must store the exact order. For 8 ways there are 40,320 orders, at least 16 bits per set, updated on every hit |
| **Pseudo-LRU** (tree) | One bit per branch of a small tree points to the "older" half | 7 bits for 8 ways. Not exact, but close. Common in L1 and L2 |
| **Random** | Remove any line | Almost no hardware, no worst-case pattern. Used in several ARM cores |
| **Adaptive** (RRIP and others) | Guess how soon a line is used again. New lines start with a low rank | Large L3 caches, protects against long scans |

**Tree pseudo-LRU with 4 ways**, traced. Three bits: the root says which pair is older, and each pair has a bit for its older member. On an access, every bit on the path is turned to point **away** from the line just used. To find a victim, follow the bits.

```tree
Root: which pair is older?
  Left pair: way 0 or 1?
    Way 0
    Way 1
  Right pair: way 2 or 3?
    Way 2
    Way 3
```

Access the ways 0, 1, 2, 3 in this order, and then way 0 once more:

| Access | Root points to the | Left bit points to | Right bit points to | Victim now |
|---|---|---|---|---|
| 0 | right | 1 | not set | |
| 1 | right | 0 | not set | |
| 2 | left | 0 | 3 | |
| 3 | left | 0 | 2 | **0**, the same as with real LRU |
| 0 again | right | 1 | 2 | **2**, but real LRU would remove 1 |

That is the "pseudo": not always the oldest, but certainly not the newest.

## When LRU is the worst choice
A loop reads the lines 1, 2, 3, 4, 5 again and again, in a set with 4 ways. Each row shows the set after an access:

```cells
After 1, 2, 3, 4: 1, 2, 3, 4
Access 5, LRU removes 1: *5, 2, 3, 4
Access 1, LRU removes 2: 5, *1, 3, 4
Access 2, LRU removes 3: 5, 1, *2, 4
Access 3, LRU removes 4: 5, 1, 2, *3
step The first four lines fill the set. All of them had to be loaded.
step Line 5 needs a place. Line 1 was not used for the longest time, so it must leave.
step The loop starts again with line 1, which was removed a moment ago: a miss. Now line 2 must leave.
step The next access is line 2. It was removed one step ago, so this is a miss again.
step And so on, for ever. The loop needs only one place more than the set has, and nothing ever hits.
```

LRU always removes exactly the line that is needed next. The hit rate is **0%**. A simulation of random replacement on the same loop gives about 60%. The same thing happens in Redis or in a database buffer pool when one large scan runs through an LRU cache. The notes on caching show this with the interactive on eviction.

## Inclusive, exclusive, non-inclusive
Does a line in L2 also have to be in L3?

| Type | Rule | Good | Bad |
|---|---|---|---|
| **Inclusive** | Everything in L1 and L2 is also in L3 | To know whether any core has the line, checking L3 is enough | Copies waste space. If L3 removes a line, L1 and L2 must drop it too (**back-invalidation**), even if it is hot there |
| **Exclusive** | A line is in L2 or in L3, not in both | The sizes add up | Lines must be moved around on each hit |
| **Non-inclusive** | No promise | Flexible | A separate directory must track what the cores have |

With 8 cores, 1 MB of L2 each, and 16 MB of L3: an inclusive design holds 16 MB of different data, an exclusive one holds 24 MB. When L2 caches became large, inclusion became expensive. Intel's server chips changed from inclusive to non-inclusive L3 in 2017 (Skylake-SP). In AMD's Zen design, L3 is mostly filled with lines that were evicted from L2 (a **victim cache**).

## Prefetching: getting data before you ask
The **hardware prefetcher** watches your misses. If they follow a pattern, it loads the next lines early.

```flow
Miss on line 10 > Miss on line 11 > Pattern: +1 > Load 12, 13, 14 in advance > Your next loads hit
```

| Prefetcher | Finds |
|---|---|
| Next line | The neighbour of the line you just used |
| Stream | Lines in ascending or descending order, runs far ahead |
| Stride | A fixed distance, such as every 200 bytes, per load instruction |

What it cannot do: follow pointers in a linked list, guess the result of a hash function, or, for most prefetchers, cross the border of a 4 KB page, because the next virtual page can be anywhere in physical memory.

On my laptop, a linked list with 4 million nodes stored in order took 1.9 ns per node. The same list with nodes in random order took 119 ns. The program is the same. In the first case the prefetcher and the full lines hide the memory. In the second case nothing does.

Prefetching has a cost: a wrong guess uses bandwidth and removes useful lines.

**Software prefetching** is an instruction that says "I will need this address soon". It never crashes the program and it returns nothing.

```cpp
#include <cstddef>
#include <cstdint>
#include <vector>

uint64_t lookup_all(const std::vector<uint64_t>& table, const std::vector<uint32_t>& keys) {
    uint64_t s = 0;
    const size_t ahead = 16;              // must be tested: too small is late, too large is wasted
    for (size_t i = 0; i < keys.size(); i++) {
        if (i + ahead < keys.size()) __builtin_prefetch(&table[keys[i + ahead]]);
        s += table[keys[i]];
    }
    return s;
}
```

In my test with a 256 MB table this gave 15 ns instead of 19 ns per lookup. That is a small gain, because the out-of-order core already overlaps independent misses by itself. Prefetching helps more when the work between two lookups is long enough to fill the reorder buffer. Python and Java have no such instruction in their normal libraries.

## What it changes in a design
- Data that is used together should be **stored in order**. This is the reason for clustered indexes, sorted files and column stores.
- The size of the hot data matters more than the size of all data. "Does the working set fit?" is the first question for L3, for Redis and for a database buffer pool.
- A cache that serves both small hot reads and large scans needs protection against scans.

```real
Where: Any service whose data grows slowly: price lists, feature tables, routing tables, spam rules.
Problem: A rules engine was stable for a year. Then its table grew from 28 MB to 40 MB, and response times doubled within a week. No code had changed. The server had 32 MB of L3 cache, and the table was scanned for each request.
Fix: Watch the size of hot data like a capacity number. Here the rules were stored with 8-byte numbers where 2 bytes were enough. The smaller table fits into the cache again.
Problem: On a shared machine, a nightly report read a huge file in memory. During that time, the API on the same machine got slower, although it had its own cores. The report filled the common L3 with data that it used only once.
Fix: Move batch work to other machines, or limit its share of L3 with Intel's Cache Allocation Technology (`resctrl` in Linux). Processing the file in blocks that fit into L2 also reduces the damage.
```

@@lesson Cache coherence: MSI, MESI, MOESI and MESIF
Each core has its own L1 and L2. So one address can have copies in several places. What happens when one core writes to its copy?

## The problem
```timeline
Core 0: 0-2 reads x = 1; 4-6 writes x = 2 in its cache
Core 1: 2-4 reads x = 1; 6-8! reads x: 1 or 2?
```

Without extra rules, core 1 could read the old 1 from its own cache forever. **Cache coherence** is the promise that this does not happen:

1. **Single writer or many readers.** At any time, a line has either one core that may write it, or any number of cores that may only read it.
2. **The last write is seen.** A read returns the value of the latest write to this address.

Coherence is about **one address**. The order in which writes to **different** addresses become visible is a different topic, memory ordering. The hardware reason for it is in the next lesson, and the rules for programmers are in the concurrency notes.

## How cores learn about each other
| Method | How | Good for |
|---|---|---|
| **Snooping** | Each request goes to all caches. Each cache listens ("snoops") and answers if it has the line | Few cores. The traffic grows with every core |
| **Directory** | A table remembers for each line which cores have it. Only those get a message | Many cores and several sockets (processor chips in one server). Needs memory for the table and an extra step |

Real server chips mix both, for example a directory in the L3 ("snoop filter") on each chip, and messages between sockets.

## MSI: the basic protocol
Each line in each cache has a state:

- **M, Modified**: only I have it, and I changed it. Memory is out of date.
- **S, Shared**: I have a clean copy. Others may have it too. I may only read.
- **I, Invalid**: I do not have it.

MSI works, but it wastes messages. A very common case is "read x, then write x" by one thread, with data that nobody else uses. MSI needs two messages: one to read (state S), one to ask the others to drop copies that do not exist.

## MESI: one more state
MESI adds **E, Exclusive**: I have a clean copy and **nobody else has one**. From E, a core may write **without any message**. The state silently changes to M. This makes single-threaded code as cheap as on a machine with one core.

| State | Other caches have it? | Same as memory? | May I read? | May I write? |
|---|---|---|---|---|
| **M** | No | No | Yes | Yes |
| **E** | No | Yes | Yes | Yes, silently becomes M |
| **S** | Perhaps | Yes | Yes | Only after the others have dropped it |
| **I** | Perhaps | Does not matter | No, a miss | No, a miss |

All transitions, from the view of one cache. Read it like this: my state is E and I write. That is a hit, the state becomes M, and no message is sent.

| My state | I read | I write | Another core reads | Another core writes |
|---|---|---|---|---|
| **M** | Hit, stay M | Hit, stay M | Send the data, save it to memory, go to S | Send the data, go to I |
| **E** | Hit, stay E | Hit, go to M, no message | Go to S | Go to I |
| **S** | Hit, stay S | Send "invalidate", wait for the answers, go to M | Stay S | Go to I |
| **I** | Miss. Go to E if nobody has it, else to S | Miss. Read for ownership, go to M | Stay I | Stay I |

The message names in textbooks: **BusRd** (I want to read), **BusRdX** (I want to read in order to write, all others drop it), **BusUpgr** (I have it already, all others drop it).

## Try it
Click in this order and predict the states before each click: core 0 Read, core 0 Write, core 1 Read, core 2 Read, core 1 Write, core 0 Read.

```viz mesi
```

What should happen, with the value 0 in memory at the beginning:

| Click | Core 0 | Core 1 | Core 2 | Message and reason |
|---|---|---|---|---|
| Core 0 Read | E | I | I | Read request. Nobody has it, so Exclusive |
| Core 0 Write | M | I | I | **None.** It was the only owner |
| Core 1 Read | S | S | I | Read request. Core 0 delivers the changed line, memory is updated |
| Core 2 Read | S | S | S | Read request |
| Core 1 Write | I | M | I | Invalidate. Cores 0 and 2 lose their copies |
| Core 0 Read | S | S | I | Read request. This is a **coherence miss**: core 0 had the line, and another core took it away |

As a sequence, the most expensive step, a write to a shared line:

```seq
Core 1 -> Directory: I want to write line X
Directory -> Core 0: invalidate X
Directory -> Core 2: invalidate X
Core 0 --> Core 1: done
Core 2 --> Core 1: done
note: Now core 1 is the only owner and may write
```

## MOESI and MESIF: small improvements
| Protocol | Extra state | What it saves | Used by |
|---|---|---|---|
| **MOESI** | **O, Owned**: I have a changed line, others have copies to read. I must save it later | On "another core reads", M becomes O. The line goes directly to the other core without a write to memory | AMD (documented for AMD64), many ARM designs in similar form |
| **MESIF** | **F, Forward**: one of the sharers is chosen to answer | If five caches have the line in S, only the one in F answers a new reader, instead of five or none | Intel, for systems with several sockets |

O means **dirty and shared**. F means **clean and shared, and responsible for answering**. They look similar and solve different problems.

## What it costs
| Situation | Rough time |
|---|---|
| Line is in my own L1 in state M or E | 1.7 ns |
| Line is changed in the cache of another core, same chip | About 20 to 100 ns, depends on the chip |
| Line is changed in a cache on the other socket | About 100 to 300 ns |

So a line that is written by many cores is about as slow as DRAM. **An atomic counter shared by all threads does not get faster with more cores.** It gets slower, because all of them wait for the same line. On my laptop, 20 million atomic increments took 120 ms with one thread. Two threads on two cores with the same line needed over 400 ms for 20 million each: twice the work in more than three times the time. (A core often makes several increments before it loses the line again. That is why one increment costs less than one transfer.)

## What it means for your design
- **Reading shared data is cheap.** All cores can have it in state S. Configuration, price tables and routing tables scale well when they do not change.
- **Writing shared data is expensive**, also without any lock. Reference counters, statistics and "last used" fields are typical hidden writers.
- The fix is always the same: give each core its own copy and combine them when you read. Java's `LongAdder` and the Linux kernel's per-CPU counters do this. In a distributed system it is called sharded counter.

```real
Where: Any server with one global object that all requests touch: a request counter, a connection count, a random generator with a lock, a reference-counted configuration.
Problem: A gateway used one atomic counter for "requests served" and one for "bytes sent". With 8 cores it was not visible in the profile. On a new machine with 64 cores, these two lines used more time than the routing logic.
Fix: One counter per thread or core, added up once per second for the dashboard. In Java, replace `AtomicLong` with `LongAdder` for counters that are written often and read rarely.
Problem: In a C++ service every request copied a `shared_ptr` to the global configuration. The configuration never changed, but each copy increased and decreased the same reference counter, a write from all cores.
Fix: Pass a plain reference during the request, or keep one `shared_ptr` per thread and refresh it when the version changes. The object is then only read, and all cores keep it in state S.
```

@@lesson False sharing, store buffers and why memory barriers exist
Two effects of coherence reach normal application code. The first makes programs slow. The second makes them wrong.

## False sharing: neighbours who do not know each other
Coherence works on lines, not on variables. Two threads may use two different variables, with no shared data at all. If both variables are in the same 64-byte line, the hardware sees two cores that write to the same line.

```cells
Bad, one line: *counter A (core 0), *counter B (core 1), unused, unused, unused, unused, unused, unused
Good, line 1: *counter A (core 0), padding, padding, padding, padding, padding, padding, padding
Good, line 2: *counter B (core 1), padding, padding, padding, padding, padding, padding, padding
```

What happens in the bad case:

```seq
Core 0 -> Core 1: I write A, invalidate the line
note: Core 0 has it in state M. Core 1 has nothing
Core 1 -> Core 0: I write B, give me the line
note: Core 1 has it in state M. Core 0 has nothing
Core 0 -> Core 1: I write A, give me the line
note: The line jumps with every write
```

This is **false** sharing. If both threads really write the same variable, it is **true** sharing, and padding cannot help.

The same experiment in two languages: two threads, each adds 20 million times to its own counter.

```cpp
#include <atomic>
#include <cstdint>
#include <thread>

struct Bad {                               // both counters in one line
    std::atomic<uint64_t> a{0}, b{0};
};
struct Good {                              // each counter starts a new line
    alignas(64) std::atomic<uint64_t> a{0};
    alignas(64) std::atomic<uint64_t> b{0};
};

template <class T> void run(T& c) {
    std::thread x([&] { for (int i = 0; i < 20000000; i++) c.a.fetch_add(1, std::memory_order_relaxed); });
    std::thread y([&] { for (int i = 0; i < 20000000; i++) c.b.fetch_add(1, std::memory_order_relaxed); });
    x.join(); y.join();
}
```

```java
import java.util.concurrent.atomic.AtomicLongArray;

public class Counters {
    static void run(AtomicLongArray a, int i, int j) throws InterruptedException {
        Thread x = new Thread(() -> { for (int k = 0; k < 20_000_000; k++) a.getAndIncrement(i); });
        Thread y = new Thread(() -> { for (int k = 0; k < 20_000_000; k++) a.getAndIncrement(j); });
        x.start(); y.start(); x.join(); y.join();
    }
    public static void main(String[] args) throws InterruptedException {
        AtomicLongArray a = new AtomicLongArray(64);
        run(a, 16, 17);    // neighbours: the same line
        run(a, 16, 32);    // 16 longs = 128 bytes apart: different lines
    }
}
```

```bars
C++, same line: 410 ms
C++, separate lines: 122 ms
Java 25, neighbours: 550 ms
Java 25, 128 bytes apart: 165 ms
```

Both languages lose a factor of about 3.4. (Laptop with a 12th generation Intel Core i5. The C++ threads were pinned to two fast cores, the Java threads were not pinned.) When I put the two C++ threads on the two hardware threads of **one** core, the layout made no real difference, because both use the same L1.

| Language | How to separate hot data |
|---|---|
| C++ | `alignas(64)`, or `alignas(128)`, because some Intel CPUs prefetch lines in pairs. C++17 names the constant `std::hardware_destructive_interference_size` |
| Java | `LongAdder`, or space in arrays. `@Contended` exists, but outside the JDK it needs the option `-XX:-RestrictContended`. The JVM can reorder fields, so hand-made padding fields are fragile |
| Python | With the normal build, the global interpreter lock lets only one thread run Python code, so you will not see it. It can appear between processes that share memory, in numpy code with threads, and in the free-threaded build |

**How to find it.** The sign is a program that gets slower with more threads, with no lock in the profile and low IPC (few finished instructions per cycle, because the cores wait). On Linux, `perf c2c record` and `perf c2c report` list the lines that move between cores, with the offset inside the line and the code that touches them.

Do not pad everything. Padding makes data larger and causes other misses. Pad only what is **written often by different threads**.

## The store buffer: your write is not visible yet
A write that needs ownership of a line can take 100 ns. The core does not want to wait. So a store goes into the **store buffer** first, and the core continues. The core itself sees its own write at once, through store forwarding. **The other cores do not see it** until it leaves the buffer and reaches the L1 cache.

The caches are coherent. The store buffers are private. That is the hole.

## Watch it go wrong
`X` and `Y` are 0. Two threads run at the same time:

```cells
Thread 1: X = 1, then r1 = Y
Thread 2: Y = 1, then r2 = X
```

Common sense says that at least one thread must see the other's 1. But this order is possible (the two L1 caches are drawn as one box, because they are coherent):

```graph
node Core 0 0 0 cpu
node Store buffer 0 0 1 queue
node Caches 1 1 store
node Store buffer 1 2 1 queue
node Core 1 2 0 cpu
Core 0 -> Store buffer 0
Store buffer 0 -> Caches
Core 0 -> Caches
Core 1 -> Store buffer 1
Store buffer 1 -> Caches
Core 1 -> Caches
start Caches: X = 0, Y = 0
step Core 0 writes X = 1. The write goes into its private buffer, and the core continues at once. | Core 0 -> Store buffer 0: X = 1 | Store buffer 0: *X = 1
step Core 1 does the same with Y. The caches know nothing about both writes yet. | Core 1 -> Store buffer 1: Y = 1 | Store buffer 1: *Y = 1
step Core 0 reads Y. It looks into its own buffer and into the caches, and finds 0. | Caches -> Core 0: Y = 0 | Core 0: !r1 = 0
step Core 1 reads X and finds 0 as well. Each core missed the write of the other one. | Caches -> Core 1: X = 0 | Core 1: !r2 = 0
step Now the writes reach the caches. That is too late. | Store buffer 0 -> Caches: X = 1 | Store buffer 1 -> Caches: Y = 1 | Store buffer 0: - | Store buffer 1: - | Caches: *X = 1, *Y = 1
step Again from the start, now with a full barrier between the write and the read. Both writes are in the buffers. | Core 0: - | Core 1: - | Caches: X = 0, Y = 0 | Store buffer 0: X = 1 | Store buffer 1: Y = 1
step The barrier says: first empty your buffer, then read. So both writes reach the caches. | Store buffer 0 -> Caches: X = 1 | Store buffer 1 -> Caches: Y = 1 | Store buffer 0: - | Store buffer 1: - | Caches: *X = 1, *Y = 1
step Only now do the cores read. In this run both see 1. With the barriers, at least one always does. | Caches -> Core 0: Y = 1 | Caches -> Core 1: X = 1 | Core 0: r1 = 1 | Core 1: r2 = 1
```

I ran this 300,000 times on my laptop, with relaxed atomics in C++ (atomic variables that promise nothing about the order). **146 runs ended with both at 0.** With a full memory barrier between the write and the read, it was 0 of 300,000. The number changes with every run and every machine. That is what makes such bugs so hard: a test may never show them.

This is no exotic example. "I raise my flag, then I check yours" is the core of many hand-written locks.

## The invalidate queue
There is a second place where a delay can hide. When a core gets the message "invalidate line X", it may confirm at once and put the message into a queue, to do the work a little later. In that short time it can still read its old copy. This is a model that explains the behaviour of processors with weak ordering, such as ARM and POWER. On x86 you never see the effect: the hardware checks for it and repeats loads that read too early.

## What a memory barrier does
A **barrier** (or fence) is an instruction that says: "do not pass this point until your buffers are in order".

- A **store barrier**: earlier writes become visible before later writes.
- A **load barrier**: earlier reads are finished before later reads, and pending invalidations are applied.
- A **full barrier**: all of it. In particular, the store buffer must be empty before the next load.

| Reordering that others can see | x86-64 | ARM64 |
|---|---|---|
| Load after load | No | Yes |
| Store after store | No | Yes |
| A store moves before an earlier load | No | Yes |
| **A load moves before an earlier store** (another address) | **Yes** | Yes |

So a missing barrier may work on an Intel laptop for years and fail on an ARM server such as AWS Graviton.

What your language does with this:

| Language | Tool | On x86-64 it becomes |
|---|---|---|
| C, C++ | `std::atomic` with the default order | Store: `xchg`, a full barrier. Load: a normal `mov` |
| Java | `volatile` | Store plus a locked instruction. Load: a normal `mov` |
| Python | `threading.Lock`, `queue.Queue` | You never use barriers directly |

A full barrier costs roughly 20 to 40 cycles on x86, more if the store buffer is full. That is part of the price of a lock. The rules for writing correct code (acquire, release, happens-before) are in the notes on concurrency.

> Common mistake: "volatile in Java flushes the cache to main memory." No. Caches are coherent, and nothing is written to DRAM. The barrier only makes the core wait for its own store buffer.

```real
Where: Thread pools, queues, metrics libraries and runtimes: every place where several threads write small fields that were allocated next to each other.
Problem: A queue between two threads had its `head` and `tail` index next to each other. The producer writes one, the consumer writes the other, and the line moved with every message.
Fix: Put `head` and `tail` on different lines, and let each side keep a private copy of the other index that it refreshes only when the queue looks full or empty.
Problem: An array `results[thread_id]` with one 8-byte slot per thread was used to add up partial sums. With 8 threads the program was slower than with one.
Fix: Sum into a local variable, which stays in a register, and write to the array once at the end. This is better than padding and works in every language.
Story: Netflix moved a Java service from 16 to 48 vCPUs and expected three times the throughput. It got about 25% more. Two fields inside the JVM shared a cache line, on about 7 of 8 machines by chance. After padding them, and then removing a true sharing problem at the same place, the service reached 3.5 times the throughput it first had on the large machines. | https://noise.getoto.net/2022/11/10/seeing-through-hardware-counters-a-journey-to-threefold-performance-increase/
```

@@lesson The life of a cache line, from first touch to eviction
The last lessons explained reads, writes and coherence one by one. Here is everything together: one line of 64 bytes, called X, from the first access until it leaves the cache. After that: why it has 64 bytes, what happens when an access crosses its border, and how a program can control it.

## One line, step by step
Core 0 and core 1 have their own L1 and L2 and share L3. The protocol is MESI, with the states M (changed here), E (the only clean copy), S (shared, clean) and I (invalid). X holds a counter with the value 5.

```seq
Core 0 -> DRAM: 1. read X, a miss in L1, L2 and L3
DRAM --> Core 0: 2. 64 bytes, stored in the caches, state E
note: 3. Core 0 reads X again: hits, no message
note: 4. Core 0 writes 6: E becomes M, no message
Core 1 -> Core 0: 5. read X
Core 0 --> Core 1: the changed line. Both are now S
Core 1 -> Core 0: 6. write X = 7: invalidate your copy
Core 0 --> Core 1: done, core 0 is now I
Core 1 -> DRAM: 7. evicted, dirty: write back 64 bytes
```

| Step | What happens | Core 0 | Core 1 | Newest value is in | Rough cost for the program |
|---|---|---|---|---|---|
| 1 | Core 0 reads, all levels miss | I | I | DRAM (5) | 100 ns |
| 2 | Fill: the line is stored, nobody else has it | **E** | I | Everywhere the same (5) | Part of step 1 |
| 3 | More reads by core 0 | E | I | Everywhere the same (5) | 1.7 ns each, and they overlap |
| 4 | Core 0 writes 6. Dirty bit set, no message | **M** | I | Only core 0 (6). L3 and DRAM still say 5 | Nearly nothing |
| 5 | Core 1 reads. Core 0 must deliver | **S** | **S** | Both cores, and the shared level (6) | About 20 to 100 ns for core 1 |
| 6 | Core 1 writes 7. Core 0 loses its copy | **I** | **M** | Only core 1 (7) | About 20 to 100 ns, hidden by the store buffer |
| 7 | Core 1 needs the place for other data. X is dirty, so it is written to the next level, and later to DRAM | I | **I** | Next level, at the end DRAM (7) | Nothing directly, but it uses bandwidth |

Three variations:

- **Step 5 with MOESI**: core 0 goes to **O** and not to S. It keeps the duty to write the line back, and memory still has the old value.
- **Step 7 with a clean line** (state E or S): the line is simply overwritten. Nothing is sent to DRAM, because the data is still there.
- **After step 6, core 0 reads again**: a coherence miss, and the game goes on with step 5 in the other direction. This is the line that "jumps" in false sharing.

Look at the column "newest value". For most of its life, the truth about X is **not in main memory**. It is in one core.

## The line is the unit of everything
| Job | Unit | What follows if you change one byte |
|---|---|---|
| Transfer | 64 bytes | The whole line is loaded first, and the whole line is written back later: 128 bytes of traffic for 1 byte |
| Eviction | 64 bytes | 63 bytes that nobody needs take the place of useful data |
| Coherence | 64 bytes | All other cores lose all 64 bytes, not only the changed one |
| Prefetching | 64 bytes, often in pairs | The neighbour may be loaded as well |
| Dirty bit | 64 bytes | The hardware does not know which byte was changed |

The same happens in bigger systems. A database that changes one row writes a page of 8 KB. An SSD that changes one page must later erase a whole block. It is called **write amplification**.

## Why 64 bytes?
| | Smaller lines (16 or 32) | Larger lines (128 or 256) |
|---|---|---|
| Sequential reads | More misses | Fewer misses |
| Random reads of small objects | Little waste | Most loaded bytes are never used, and fewer different lines fit into the cache |
| Tags | Many tags for the same data | Fewer tags |
| Time to transfer | Short | Longer, the channel is busy |
| False sharing | Less likely | More likely |

With about 6 bytes for tag and state bits, the overhead is around 38% with 16-byte lines, 9% with 64 bytes, and 5% with 128 bytes. So 64 is a compromise, and it fits the memory: one burst of a DDR4 module is exactly 8 transfers × 8 bytes = 64 bytes.

Apple's M chips use 128-byte lines. And many Intel CPUs have an **adjacent-line prefetcher**: it likes to load lines in pairs of 128 bytes into L2. Coherence still works with 64 bytes, but the neighbour of a hot line can be pulled along. That is why some libraries put 128 bytes, and not 64, between data of different threads. In my own test with two threads, the large step was from "same line" (640 to 740 ms) to "next line" (170 to 420 ms in three runs). With 128 bytes the time was 200 to 235 ms, so not faster than the best run with 64, but more even. (These runs were made on a busier machine than the 410 ms and 122 ms in the lesson before. Compare only numbers from the same run.)

## Measure it: the stride experiment
Go through an array of 256 MB, but read only every 4th, 8th, 16th byte position, and so on. The number of additions halves with each step. Does the time halve too?

```cpp
#include <cstddef>
#include <cstdint>
#include <vector>

uint64_t walk(const std::vector<int>& a, size_t step) {   // step 1 = 4 bytes, 16 = 64 bytes
    uint64_t s = 0;
    for (size_t i = 0; i < a.size(); i += step) s += a[i];
    return s;
}
```

```java
class Stride {
    static long walk(int[] a, int step) {
        long s = 0;
        for (int i = 0; i < a.length; i += step) s += a[i];
        return s;
    }
}
```

| Distance | Reads | C++, total | Java 25, total | C++, per read |
|---|---|---|---|---|
| 4 bytes | 67 million | 44 ms | 46 ms | 0.7 ns |
| 8 bytes | 34 million | 28 ms | 31 ms | 0.8 ns |
| 16 bytes | 17 million | 25 ms | 24 ms | 1.5 ns |
| 32 bytes | 8 million | 22 ms | 23 ms | 2.6 ns |
| **64 bytes** | 4 million | 22 ms | 21 ms | 5.3 ns |
| 128 bytes | 2 million | 19 ms | 19 ms | 9.1 ns |
| 256 bytes | 1 million | 11 ms | 12 ms | 10.8 ns |

(One fast core of a 12th generation Intel Core i5 laptop. C++ without vector instructions.)

How to read it:

1. **From 8 to 64 bytes, the total time stays almost the same**, although the program does 8 times fewer additions. The time is decided by the number of **lines**, and that number does not change: 4.2 million.
2. **At 4 bytes** the additions themselves begin to count.
3. **After 64 bytes** the number of lines halves. But at 128 bytes the time hardly falls. The likely reason is prefetching: the hardware also loads lines that the program skips. At 256 bytes, the drop is clear.
4. **5.3 ns per line is not the 100 ns of a DRAM access.** The prefetcher runs ahead, and many lines are on the way at once. In this test you see bandwidth, not latency. For latency you need a random order in which each step depends on the last, as in the lesson on the memory hierarchy.

## Accesses that cross the border
A value of 8 bytes at offset 60 has 4 bytes in one line and 4 in the next.

```cells
Line 1: ... , byte 58, byte 59, *byte 60, *61, *62, *63
Line 2: *byte 0, *1, *2, *3, byte 4, byte 5, ...
```

**Speed.** The core needs two lookups, and perhaps two misses. In a chain of dependent loads, I measured about 2.0 ns inside a line and 5 ns across the border. An unaligned value **inside** one line was as fast as an aligned one, or nearly.

**Correctness.** An **aligned** load or store of up to 8 bytes is done in one piece on all x86-64 processors. Intel promises the same for unaligned ones inside one line. Across two lines there is **no such guarantee**. I let one thread write "all bits 0" and "all bits 1" in turns, while another one read 20 million times:

| Place of the 8 bytes | Reads with a mix of old and new |
|---|---|
| Aligned | 0 |
| Across a line border | 5,682 and 11,246 in two runs |

Such a half-old, half-new value is called a **torn read**. (In C and C++, two threads that use a plain variable like this are a data race and undefined behaviour anyway, so use atomics. My test used `volatile` only to show what the hardware does.)

**Split locks.** An atomic instruction such as `lock add` works across a border too, but at a terrible price: the core cannot simply own one line, so it locks the bus for the whole machine. During this time no other core can reach the memory. The Linux documentation speaks of thousands of cycles. On my Windows laptop, the program saw about 26,000 ns for each one, against 7 to 10 ns inside a line. That is far more than the bus lock alone, so it probably includes a trap into the operating system. Because one program can slow down all others in this way, Linux acts on CPUs that can detect it. The option `split_lock_detect` has the default `warn`: a message in the kernel log, plus an artificial delay for the program. With `fatal`, the program gets the signal SIGBUS.

**You rarely meet this by accident**, because languages align their data:

| Language | Rule | How to break it |
|---|---|---|
| C, C++ | Each type has an alignment (`alignof`), and the compiler adds padding inside structs. `alignas(64)` asks for more | `__attribute__((packed))`, casting a `char*` from a network buffer to `long*` |
| Java | Fields and array elements are aligned by the JVM. A plain `long` need not be atomic by the language rules, `volatile long` is | Views on a `byte[]` with `VarHandle` at odd positions: atomic operations throw an exception there |
| Python | The interpreter handles it | `ctypes` and `struct` with packed data |

## How to find the line size
```bash
getconf LEVEL1_DCACHE_LINESIZE                                       # Linux: 64
cat /sys/devices/system/cpu/cpu0/cache/index0/coherency_line_size    # Linux: 64
sysctl hw.cachelinesize                                              # macOS: 128 on Apple M chips
```

On Windows, the function `GetLogicalProcessorInformationEx` returns size, ways and line size for each cache. Java has no standard method.

C++17 has two constants in `<new>`:

- `std::hardware_destructive_interference_size`: keep things **at least** this far apart to avoid false sharing.
- `std::hardware_constructive_interference_size`: things within this size are **likely in one line**.

They are fixed when you **compile**, not when the program runs. So a binary for "any ARM64" cannot know the real machine. And if the constant is part of a struct in a public header, two libraries compiled with different settings can disagree about the layout. GCC warns about this (`-Winterference-size`). Many projects simply write 64 or 128 as their own constant.

## Controlling lines by hand
| Tool (x86) | What it does | Used for |
|---|---|---|
| `prefetcht0`, `__builtin_prefetch` | Load this line soon | Batched lookups |
| `prefetchw` | The same, and ask for ownership because a write follows | Queues, locks |
| `clflush`, `clflushopt` | Write the line back if it is dirty, and remove it from **all** caches | Tests, special devices |
| `clwb` | Write it back, but allow it to stay in the cache | Persistent memory |
| `movnti` and other non-temporal stores | Write full lines past the caches | Large copies, video memory |

I flushed a line and measured the next load with the cycle counter: about 80 to 110 ticks for a cached line and 305 to 390 for a flushed one, with the cost of measuring included in both. A program can clearly **feel** if a line was cached. This is the basis of the attacks in the lesson on Spectre.

Two situations really need this control:

- **Persistent memory** keeps its content without power. But a store that is still in the cache is lost. So the program must write the line back (`clwb`) and then use a fence, before it may say "saved". This is the same idea as `fsync` for files.
- **DMA**: a network card or disk controller reads and writes memory without the core. On x86 servers, the hardware keeps this coherent with the caches. On many small ARM systems, the driver must flush lines before the device reads and invalidate them before the core reads the result.

Application code needs none of it. Order your data well first.

## Where to use the knowledge
**1. One counter per thread.** Each on its own line, or as a local variable that is written once at the end.

**2. A ring buffer between two threads.** The producer writes `tail`, the consumer writes `head`. Each also reads the index of the other. If they share a line, every message moves it. The rule: `head`, `tail` and the data in separate lines, plus a private copy of the other index.

```cpp
#include <atomic>
#include <cstddef>

struct Ring {
    alignas(64) std::atomic<size_t> head{0};   // written by the consumer
    size_t cached_tail = 0;                    // private to the consumer, same line on purpose
    alignas(64) std::atomic<size_t> tail{0};   // written by the producer
    size_t cached_head = 0;                    // private to the producer
    alignas(64) int slots[1024];
};
static_assert(sizeof(Ring) == 64 + 64 + 4096);
```

**3. A lock and the data it protects.** Together or apart? If the lock is **rarely contended**, put them in one line: taking the lock also brings the data. If many threads **wait** for the lock, put them apart, because every attempt takes the line away from the thread that is working on the data.

**4. Hot and cold fields.** Keep the fields that are read in every request together. And keep fields that are **written** often away from fields that are only **read** by many threads. One "last access" time next to a configuration pointer turns a read-only line into a jumping one.

```real
Where: Message queues in trading systems, network drivers, database engines, metrics libraries, and the runtimes of Java and Go.
Problem: A C++ service read numbers from a packed binary message and used one of them directly as an atomic counter. It crossed a line border. After a kernel update the service became extremely slow, and the kernel log was full of split lock messages.
Fix: Never place atomics in packed structs. Copy the fields into an aligned struct with `memcpy`. Search the kernel log for "split lock" after moving to new machines.
Problem: A cache stored for each entry a pointer to the value, and next to it a hit counter. Reads were common and changes were rare, but each read increased the counter, so all cores fought for the lines of the popular entries.
Fix: Count only a sample, for example one hit in 64, or count per thread. The line with the pointer then stays in state S in all cores.
Story: The LMAX exchange built the Disruptor, a ring buffer that avoids locks and shared writes, for its trading system. In its own test with three stages, the mean latency per hop was 52 ns, compared with 32,757 ns for Java's `ArrayBlockingQueue`. The authors explain most of the difference with locks and signalling, and also describe how the head, tail and size of a queue often share a cache line. | https://lmax-exchange.github.io/disruptor/disruptor.html
```

@@lesson Virtual memory and the TLB
The lesson on virtual memory in the Linux notes explains the idea: each process has its own address space, and the CPU translates its addresses to real memory. Here is what the hardware does for that **on every single load and store**, and why it can cost more than the load itself.

## Pages and frames
Memory is managed in blocks of 4 KB. A block of virtual memory is a **page**, a block of physical memory is a **frame**. The translation replaces the page number and keeps the position inside the page.

```fields
Virtual page number (36 bits):36, Offset in the page (12 bits):12
Physical frame number:28, The same offset:12
```

The unit that does this is the **memory management unit** (MMU), a part of each core. The mapping is stored in the **page table**, in normal memory, one per process. The register `CR3` on x86 holds the address of the table of the running process.

## Why the page table is a tree
Of the 64 bits of an address, 48 are used, and 12 of these are the offset. The other 36 bits are the page number. So a flat table would need 2 to the power of 36 entries × 8 bytes = 512 GB per process. Most of it would be empty. So it is a tree with 4 levels, and only the used branches exist. Each node is one 4 KB page with 512 entries of 8 bytes. Choosing one of 512 needs 9 bits:

```fields
Unused:16, Level 4:9, Level 3:9, Level 2:9, Level 1:9, Offset:12
```

4 × 9 + 12 = 48 bits, which covers 256 TB. Newer server CPUs can add a fifth level for 57 bits.

An entry holds the frame number and some control bits: **present**, **writable**, **user or kernel**, **accessed**, **dirty**, and **no-execute**. The protection between processes lives here. A process cannot even name the memory of another one, because no entry in its table points there.

## Worked example: a page table walk
Virtual address `0x00007F3A1C2B4D58`. Cut the bits into groups:

| Part | Value |
|---|---|
| Level 4 index | 254 |
| Level 3 index | 232 |
| Level 2 index | 225 |
| Level 1 index | 180 |
| Offset | `0xD58` = 3,416 |

```flow
CR3 > Level 4 table, entry 254 > Level 3 table, entry 232 > Level 2 table, entry 225 > Level 1 table, entry 180 > Frame + 0xD58
```

Four memory reads before the real one. If all four came from DRAM, one load would cost 500 ns instead of 100. This is why there must be a cache for translations.

## The TLB
The **translation lookaside buffer** stores recent translations: page number in, frame number and permissions out. It has levels too. For the fast cores of my laptop (Intel Golden Cove) reviews report these numbers:

| | Entries | Covers with 4 KB pages | Covers with 2 MB pages |
|---|---|---|---|
| L1 data TLB | 96 | 384 KB | (own, smaller part) |
| L2 TLB | 2,048 | **8 MB** | **4 GB** |

The amount of memory that the TLB covers is called **TLB reach**. It is the number of entries times the page size, here 2,048 × 4 KB = 8 MB. That is surprisingly small. The L3 cache of a server may hold 64 MB, but the TLB covers only 8 MB. So data can be in the cache while its translation is not.

## All paths, step by step
```seq
Core -> L1 TLB: page 0x7F3A1C2B4
note: Hit: done, no extra time (in parallel with L1 cache)
L1 TLB -> L2 TLB: miss, ask the larger one
note: Hit: about 7 extra cycles
L2 TLB -> Page walker: miss, walk the tree
Page walker -> Page table: up to 4 reads, usually from L1, L2 or L3
note: Found: about 20 to 100 cycles, much more if the table is in DRAM
Page walker --> Core: frame number, store it in the TLB
note: Entry not present: page fault, the kernel takes over
```

1. **L1 TLB hit**: free. This is the case for most accesses.
2. **L2 TLB hit**: a few cycles.
3. **Miss, page walk**: a hardware circuit, the **page walker**, reads the tree. No kernel is involved. Special small caches remember the upper levels, so often only the last level must be read. The page table entries are normal data and use the normal caches.
4. **No valid entry**: the CPU stops the instruction and calls the kernel. This is a **page fault**, and it is much more expensive than a walk: about a microsecond if the page is in RAM, and 100 µs or more if it must come from a disk. The next lesson covers it.

## Try it
The TLB in this interactive has 3 entries. Access A, B, C, then A again: the last one is a hit. Access D: one entry must leave. Then access E and watch the page fault, and access E once more. Now switch on "Huge pages" and repeat.

```viz tlb
```

## Hit or miss: what it does to a real program
In the measurement in the lesson on the memory hierarchy, random loads took 128 ns with 32 MB of data and 146 ns with 256 MB. Both sizes live in DRAM. The extra time comes from the translation: with 256 MB there are 65,536 pages, and the page table entries themselves need 512 KB, so they no longer stay in the nearest cache.

**Access pattern matters twice.** Reading 1 MB in order uses 256 translations, one for every 64 lines. Reading 16,384 values from 16,384 different pages uses 16,384 translations, for the same number of cache lines.

## In a virtual machine it is worse
Inside a VM, the guest has its own page table, and its "physical" addresses must be translated again by the table of the host. Each step of the guest walk needs a walk in the host table. In the worst case, 4 levels and 4 levels give 24 memory reads: the guest walk uses 5 guest addresses (4 tables and the data itself), each needs 4 reads in the host table, and the 4 guest tables must be read too. 5 × 4 + 4 = 24. Cloud servers are VMs, so a TLB miss there costs more than on your own computer. Large pages on both sides reduce this.

## Two processes, one TLB
Two processes can use the same virtual address for different frames. When the kernel changes the process, old entries would be wrong. The old solution was to delete the whole TLB at each switch. Modern CPUs store a small process number with each entry (**PCID** on x86, **ASID** on ARM), so the entries of several processes can stay. Threads of one process share the page table, so switching between them does not touch the TLB.

**ASLR** (address space layout randomisation) uses the same freedom for security: the kernel puts the stack, heap and libraries at random virtual addresses in each run, so an attacker cannot know them in advance.

## What it means in design
- A process with a very large heap and random access (a big in-memory index, a JVM with a 100 GB heap, a database buffer pool) spends real time on translation. This is the main reason for **huge pages**.
- "It fits in RAM" is only the first question. "It fits in L3" and "it fits in the TLB reach" are the next ones.

```real
Where: Databases, key-value stores and search engines with tens of gigabytes in memory. PostgreSQL uses huge pages when they are available, and its manual recommends them for large `shared_buffers`.
Problem: A database server with a 64 GB buffer pool spent more than 10% of its CPU time in page walks. In `top` it was simply "CPU". The counters `dtlb_load_misses.walk_active` and `cycles` showed the share.
Fix: Reserve huge pages (`vm.nr_hugepages`) and set `huge_pages = on`, so that the database refuses to start if they are missing instead of silently using small ones.
Problem: With 500 PostgreSQL connections, "page tables" in `/proc/meminfo` showed over 10 GB. Each connection is a process with its own page table for the same shared memory.
Fix: Huge pages again, because one entry then covers 2 MB instead of 4 KB. In addition, a connection pooler, so that far fewer processes exist.
```

@@lesson Page faults, copy-on-write, huge pages and context switches
The TLB and the page walker, which reads the page table, are hardware. When they find no valid entry for an address, the CPU stops the program and calls the kernel. This is a **page fault**. These events take microseconds or milliseconds, so they are visible in your latency graphs.

## A page fault, step by step
```seq
Core -> Page walker: translate this address
Page walker --> Core: entry not present
Core -> Kernel: page fault, here is the address
note: The kernel checks: does this address belong to the process?
Kernel -> Memory: find a free frame, fill it
Kernel -> Page table: write the new entry, present = 1
Kernel --> Core: return, run the same instruction again
note: Now the walk succeeds
```

The program does not notice anything, except the time. What happens in the middle decides the type:

| Fault | Cause | What the kernel does | Rough time |
|---|---|---|---|
| **Minor** | First use of new memory, or the page is in RAM but not yet in this page table | Take a frame, fill it with zeros or just add the entry | 0.1 to 2 µs |
| **Major** | The page is on disk: a mapped file not read yet, or swapped memory | Read it from disk, while the thread sleeps | 100 µs on an SSD, about 10 ms on a hard disk |
| **Copy-on-write** | Write to a page that is shared after `fork` | Copy the page and make the copy writable | 0.5 to 4 µs |
| **Invalid** | The address belongs to nothing, or writing is not allowed | Send the signal SIGSEGV: "Segmentation fault" | The process ends |

## malloc gives you a promise, not memory
`malloc(1 GB)` returns quickly, because the kernel only notes "this range is allowed". Frames come later, one page at a time, at the **first touch** (**demand paging**). So the first pass over new memory is slow and the next ones are fast.

I measured this in Linux (kernel 6.6 in WSL 2, a virtual machine, on my laptop) with 256 MB:

```bars
log
First pass, 4 KB pages, 65539 faults: 129 ms
First pass, 2 MB pages, 128 faults: 69 ms
Second pass, no faults: 2 ms
```

256 MB / 4 KB = 65,536 pages, and the counter shows almost exactly this number of minor faults: one per page, about 2 µs each in this virtual machine. The number of faults is stable. The time varied from 129 to 290 ms between two runs.

Two results in practice:

- **The first requests after a start are slow.** Java can touch the whole heap at startup with `-XX:+AlwaysPreTouch`, so the faults happen before traffic arrives.
- **Overcommit.** The kernel may promise more memory than it has. If all processes use their promise, the memory runs out, and a part of the kernel, the OOM killer, must end one of them.

## Copy-on-write
`fork()` creates a copy of a process. Copying 20 GB would take seconds. So the kernel copies only the page table, and marks all pages as read-only in both processes. Both use the same **frames**, the 4 KB blocks of real memory.

The first write by either process causes a fault. The kernel copies this one page, and the writer continues with its own copy.

Redis uses this to save its data to disk: the child writes a snapshot of the moment of the fork, while the parent keeps serving. Here with only two pages, one holds `x` and one holds `y`:

```graph
node Parent 0 0 server
node Child 0 1 copy
node RAM 1 0.5 memory-stick
node Disk 1 1.5 hard-drive
Parent -> Child
Parent -> RAM
Child -> RAM
Child -> Disk
start Parent: x in frame 1, y in frame 2
start RAM: 1: x = 5, 2: y = 8
step Redis holds two pages. Its page table says in which frame of the RAM each page lies. | *Parent
step fork() copies only the page table. Both processes now point to the same two frames, read-only. | Parent -> Child: page table | Child: x in frame 1, y in frame 2
step The child starts to save. It reads y and writes it to the disk. | RAM -> Child: y = 8 | Child -> Disk: y = 8 | Disk: *y = 8
step Meanwhile a client sets x to 6. The parent may not write to the shared frame: a page fault. | Parent -x RAM: x = 6
step The kernel copies this one page into a new frame. The parent writes there. | Parent -> RAM: x = 6 | RAM: 1: x = 5, 2: y = 8, *3: x = 6 | Parent: *x in frame 3, y in frame 2
step The child still reads the old x. So the file shows the data exactly as it was at the fork. | RAM -> Child: x = 5 | Child -> Disk: x = 5 | Disk: y = 8, *x = 5
```

The price has two parts:

1. **The page table must be copied during the fork.** The Redis documentation calculates it: 24 GB / 4 KB × 8 bytes = 48 MB of page table. Redis cannot answer during that time.
2. **Every changed page is copied.** If clients write to all pages during the snapshot, memory use doubles. That is why a Redis server with persistence needs free RAM.

In my test, a fork with 256 MB took about 5 ms. Writing to all pages afterwards caused another 65,540 faults, and took more than 100 times as long as a normal pass.

## Huge pages
With 2 MB pages, one TLB entry covers 512 times more, and the tree has one level less. There are two ways to get them on Linux:

| | Reserved huge pages (`hugetlbfs`) | Transparent huge pages (THP) |
|---|---|---|
| Who decides | The administrator, `vm.nr_hugepages` | The kernel, automatically |
| Change in the program | Yes, it must ask for them | None, or a hint with `madvise` |
| Risk | Reserved memory is lost for others | The kernel searches and moves memory to build large blocks (**compaction**), which can cause pauses. Memory use can grow |
| Typical users | PostgreSQL, Oracle, JVM with `-XX:+UseLargePages` | JVM with `-XX:+UseTransparentHugePages`, batch jobs |

`/sys/kernel/mm/transparent_hugepage/enabled` shows the setting: `always`, `madvise` (only where the program asks) or `never`.

The Redis documentation tells you to switch THP off. Its reason: after a fork, a small write makes the kernel copy a whole huge page, so a few thousand writes can copy almost all of the memory. That was true for older kernels. Since Linux 5.8 the kernel splits the huge page and copies only 4 KB. I saw the same in a test on kernel 6.6. The advice is still reasonable: the split and the many small page faults cost time, and Redis switches THP off for its own process by default (`disable-thp yes`).

## TLB shootdown
Each core has its own TLB. If a thread releases memory (`munmap`) or changes its protection, the other cores may still have the old translation. Hardware does not fix this. The kernel must do it:

```seq
Core 0 -> Page table: remove the entry
Core 0 -> Core 1: interrupt: drop this translation
Core 0 -> Core 2: interrupt: drop this translation
Core 1 --> Core 0: done
Core 2 --> Core 0: done
note: Only now may core 0 give the frame to somebody else
```

This is a **TLB shootdown**. It costs microseconds and grows with the number of cores that run the process. You see it in the line `TLB` in `/proc/interrupts`. Typical causes are memory allocators that return memory to the system all the time, and programs that map and unmap many files. (64-bit ARM can send the message in hardware, without interrupts, but it still has to wait.)

## What a context switch costs
Changing the thread on a core has a direct and an indirect price.

- **Direct**: enter the kernel, choose the next thread, save and load registers, change `CR3` for another process. About 1 to 3 µs.
- **Indirect**: the new thread finds caches, TLB and branch predictor full of data from the old one. If it needs 1 MB of its own data in L2 again, at 10 GB per second, that takes 100 µs, spread over the next moments and invisible in any switch counter.

```timeline
unit us
Core: 0-20 thread A, warm caches; 20-23! switch; 23-60 thread B, many misses; 60-80 thread B, warm
```

So 20,000 switches per second and core × 2 µs is already 4% of the core for the direct part alone. This is the hardware reason behind event loops, and behind the rule "about as many busy threads as cores".

## How the languages differ
| | Behaviour |
|---|---|
| C, C++ | `new` touches nothing by itself. `std::vector<int> v(n)` writes zeros, so it causes all faults at once |
| Java | The heap is reserved at the start and touched as it is used. The garbage collector walks through a lot of memory, so swap is fatal for it: one collection can cause thousands of major faults |
| Python | Every object has a reference counter inside. Even **reading** an object writes to its page. So after `fork`, worker processes slowly copy pages that they only read. `gc.freeze()` before the fork reduces one part of this |

```real
Where: Redis snapshots, web servers with several worker processes (gunicorn, Apache prefork), containers with memory limits, and every service just after its start.
Problem: A Redis node with 20 GB of data on a machine with 32 GB was killed at night. The snapshot ran during a bulk import. Nearly every page was changed and copied, and the total went above 32 GB.
Fix: Leave room for the copies, move the bulk import or the snapshot to another time, or take snapshots on a replica. Watch `latest_fork_usec` and the memory used for copy-on-write in `INFO persistence`.
Problem: The first minute after each deployment had response times ten times higher than normal. The new processes touched their memory and their mapped files for the first time, with major faults for the files.
Fix: Warm up before the health check says "ready": touch the heap, load the files, and send some typical requests. Then let the load balancer increase the traffic slowly.
```

@@lesson Cores, hyper-threads, NUMA and containers
"The server has 64 CPUs" can mean very different machines. This lesson shows what is shared, by whom, and what that does to a container.

## The words
| Word | Meaning | Has its own | Shares |
|---|---|---|---|
| **Socket** | One processor chip package in the server | Memory channels, L3 | The board |
| **Core** | A complete calculating unit | L1, L2 (usually), ALUs | L3 and memory channels |
| **Hardware thread** | One of two (sometimes more) threads that a core runs at the same time (**SMT**, Intel: Hyper-Threading) | Registers, program counter | Everything else of the core: L1, L2, ALUs |
| **vCPU** | What the cloud sells | Depends on the instance type | Depends |

```tree
Server
  Socket 0 | own memory, 256 GB
    L3 cache
      Core 0 | L1, L2
        Hardware thread 0
        Hardware thread 1
      Core 1 | L1, L2
  Socket 1 | own memory, 256 GB
    L3 cache
      Core 2 | L1, L2
```

## Hyper-threading: two threads in one core
When one thread waits for DRAM, the ALUs of the core have nothing to do. With SMT, a second thread uses these gaps. The operating system sees two CPUs.

- It is **not** two cores. The total throughput often grows by something like 15 to 30%, not by 100%. It depends on the program, and some programs gain nothing.
- Each thread alone becomes slower when the other one is busy, because they share L1, L2 and the ALUs.
- **CPU usage is misleading.** At 50% on a machine with SMT, every core may already have one busy thread. The second half gives much less than the first.

In the cloud, one vCPU is one **hardware thread** on most Intel instance types: an AWS `m5.xlarge` has 4 vCPUs, which are 2 cores with 2 threads each. On AWS Graviton and on some newer AMD types such as `m7a`, one vCPU is a full core. So "8 vCPUs" of one type can do clearly more work than "8 vCPUs" of another.

## NUMA: memory has a distance
In a server with two sockets, each socket has its own memory. A core can use all of it, but the way to the other socket is longer. This is **non-uniform memory access**. A socket together with its memory is usually one **node**.

So it matters in which memory a page lies. Linux normally uses **first touch**: a frame comes from the node of the core that writes to the page first. This has a well-known trap. One thread initialises a large array, so all of it lands on node 0. Then 32 threads on both sockets work with it. Half of them have only remote memory, and all of them use the memory channels of node 0.

```graph
node Socket 0 0 0 cpu
node Memory 0 0 1 store
node Socket 1 1 0 cpu
node Memory 1 1 1 store
Socket 0 -> Memory 0
Socket 1 -> Memory 1
Socket 0 -> Socket 1
step A core reads from the memory of its own socket. This takes about 100 ns. | Memory 0 -> Socket 0: 100 ns
step A core of socket 1 needs data from memory 0. The way over the link adds 50 to 100 ns. | Memory 0 -> Socket 0: 100 ns | Socket 0 -> Socket 1: +50 to 100 ns
step Now the trap. One thread on socket 0 fills a large array, so every page lands in memory 0. | Socket 0 -> Memory 0: first write | Memory 0: *page 1, *page 2, *page 3, *page 4
step Threads on both sockets use the array. Half of them need the link, and memory 1 has nothing to do. | Memory 0 -> Socket 0: pages 1 and 2 | Socket 0 -> Socket 1: pages 3 and 4 | ~Memory 1
step The fix, from the start again: each thread fills the part that it will use later. | Socket 0 -> Memory 0: first write | Socket 1 -> Memory 1: first write | Memory 0: page 1, page 2 | +Memory 1 | Memory 1: *page 3, *page 4
step Now all threads find their pages in their own memory, and both memories share the work. | Memory 0 -> Socket 0: 100 ns | Memory 1 -> Socket 1: 100 ns
```

| Strategy | How | When |
|---|---|---|
| Local | Initialise the data in the thread that will use it | Data can be split between threads |
| Interleave | `numactl --interleave=all`, spread pages evenly | One large shared pool, such as a database cache |
| Bind | `numactl --cpunodebind=0 --membind=0`, one process per node | Several independent instances, for example Redis |

Check with `numactl --hardware` and `numastat -p PID`. The JVM can allocate new objects locally with `-XX:+UseNUMA`. Python and most application code cannot control placement, so the answer there is one process per node. On cloud instances up to a medium size, everything is usually on one node, and you can ignore NUMA.

## Containers: CPU limits are time slices
A container is a normal process with a cgroup, a kernel group that limits its members. A CPU limit does not give it "two cores". It gives it **time**. The file `cpu.max` has two numbers, for example `200000 100000`: 200 ms of CPU time in each period of 100 ms. This is what a limit of 2 CPUs in Kubernetes becomes.

**Worked example.** Limit 2 CPUs, on a host with many free cores. A request is split over 8 threads, and each needs 40 ms of CPU time, together 320 ms.

- In the first period, 8 threads run at the same time. They use 8 ms of the budget per millisecond. After 200 / 8 = **25 ms** the budget is empty.
- All 8 threads stop until 100 ms. They are **throttled**.
- In the second period the remaining 120 ms are used up in 15 ms.
- The answer is ready after **115 ms** instead of 40 ms.

```timeline
unit ms
Without a limit: 0-40 8 threads run
Limit 2 CPUs: 0-25 8 threads run; 25-100! throttled; 100-115 rest
step 0 Eight threads start. With the limit, they may use 200 ms of CPU time together in this period.
step 25 8 threads x 25 ms = 200 ms. The budget is empty, so all eight must stop, although cores are free.
step 40 Without a limit, the work is finished now.
step 100 A new period begins, with a new budget of 200 ms. The threads go on.
step 115 The last 120 ms of work took 8 threads 15 ms. The answer is ready after 115 ms instead of 40 ms.
```

If this container gets one such request every second, it uses 0.32 CPUs on average. The dashboard shows 16% of its limit, and the latency is still nearly three times higher. **Average CPU use cannot show throttling.** Look at `cpu.stat`: `nr_periods`, `nr_throttled` and `throttled_usec`. In Kubernetes the metric is `container_cpu_cfs_throttled_periods_total`.

**Requests are different.** A CPU request becomes `cpu.weight`, a share that matters only when the host is full. It never stops a process when cores are free.

What the programs see:

| Runtime | How many CPUs does it think it has? |
|---|---|
| Java | Reads the cgroup limit since JDK 10 (also 8u191). `Runtime.availableProcessors()` returns 2 here |
| Python | `os.cpu_count()` returns the CPUs of the **host**. Set the number of workers yourself |
| Go | Since 1.25, `GOMAXPROCS` respects the limit. Before, it was the number of CPUs of the host |
| C++ | `std::thread::hardware_concurrency()` does not know the CPU limit |

A program that starts 64 threads with a limit of 2 CPUs empties its budget in about 3 ms.

## Noisy neighbours
A CPU limit divides time. It does **not** divide the L3 cache, the memory bandwidth, or the second hardware thread of your core. So a container on the same host can slow you down, although both stay inside their limits.

- **Sign**: your latency rises, your CPU time per request rises, and your own load did not change. IPC falls and L3 misses rise.
- **Fix, from cheap to expensive**: put batch work on other nodes. Pin sensitive containers to whole cores (static CPU manager policy in Kubernetes with whole-number requests). Limit the L3 share with `resctrl` on machines you control. Use larger or dedicated instances.

Netflix built a system that chooses the cores for each container so that they disturb each other less in L1, L2 and L3. One of its services needed 13% less capacity at peak afterwards.

```real
Where: Every Kubernetes cluster. The limit in the deployment file, the number of threads in the runtime, and the type of vCPU decide the tail latency together.
Problem: An API has a 99th percentile of 120 ms, but a median of 15 ms and only 20% average CPU use. The team suspects the network. `nr_throttled` shows that the container is stopped in a third of all periods.
Fix: Set the thread pool to the limit, raise or remove the CPU limit for latency-critical services while keeping a correct request, and alert on the throttled share of periods.
Problem: A service moved to instances with the same number of vCPUs but lower price. It needed 40% more instances. The old type had one core per vCPU, the new one had one hardware thread per vCPU.
Fix: Compare instance types with your own load test and with the price per request, not per vCPU. Look up the threads per core in the provider's documentation.
Story: Indeed found services that were throttled although they stayed far below their CPU limit. A change in the Linux 4.18 scheduler was the cause. Fixing it lowered the worst-case latency of one application from over two seconds to 30 milliseconds. | https://engineering.indeedblog.com/blog/2019/12/unthrottled-fixing-cpu-limits-in-the-cloud/
```

@@lesson Cache-friendly code 1: loop order, blocking and data layout
Big-O notation counts operations. It says nothing about how far away the data is. This lesson shows three changes that keep the number of operations the same and make the program several times faster.

## Row by row or column by column
A table with rows and columns is stored in memory **row after row** in C, C++ and numpy (by default). The matrix has 4,000 × 4,000 integers of 4 bytes.

```cells
Memory: row 0 col 0, row 0 col 1, row 0 col 2, ... , row 0 col 3999, row 1 col 0, row 1 col 1
By rows: *1st, *2nd, *3rd, ... , *4000th, 4001st, 4002nd
By columns: *1st, no, no, ... , no, *2nd, no
```

- **By rows**: 16 integers per line, so 1 miss per 16 accesses. And the prefetcher sees the pattern.
- **By columns**: each step jumps 16,000 bytes. Every access needs another line. One column touches 4,000 lines = 256 KB, more than L1. When the next column starts, those lines are gone from L1. Each step also needs another page, and 4,000 pages are more than the L2 TLB has entries.

```python
import numpy as np

a = np.ones((4096, 4096), dtype=np.int32)

def by_rows():
    return sum(int(a[i, :].sum()) for i in range(4096))

def by_columns():
    return sum(int(a[:, j].sum()) for j in range(4096))
```

```java
class Sums {
    static long byRows(int[][] m) {
        long s = 0;
        for (int i = 0; i < m.length; i++)
            for (int j = 0; j < m[i].length; j++) s += m[i][j];
        return s;
    }

    static long byColumns(int[][] m) {
        long s = 0;
        for (int j = 0; j < m[0].length; j++)
            for (int i = 0; i < m.length; i++) s += m[i][j];
        return s;
    }
}
```

```cpp
#include <cstddef>
#include <cstdint>
#include <vector>

int64_t by_rows(const std::vector<int>& m, size_t n) {
    int64_t s = 0;
    for (size_t i = 0; i < n; i++)
        for (size_t j = 0; j < n; j++) s += m[i * n + j];
    return s;
}

int64_t by_columns(const std::vector<int>& m, size_t n) {
    int64_t s = 0;
    for (size_t j = 0; j < n; j++)
        for (size_t i = 0; i < n; i++) s += m[i * n + j];
    return s;
}
```

Measured on one laptop (12th generation Intel Core i5, g++ 15.2 with `-O2`, JDK 25, Python 3.14, numpy 2.5):

| Version | By rows | By columns | Slower by |
|---|---|---|---|
| C++, 4,000 × 4,000 | 6.4 ms | 112 ms | 17 times |
| C++, 4,096 × 4,096 | 7.1 ms | 232 ms | **33 times** |
| Java `int[][]`, 4,000 × 4,000 | 6 ms | 235 ms | 39 times |
| numpy, 4,096 × 4,096 | 18 ms | 244 ms | 14 times |
| Python lists of lists, 2,000 × 2,000 | 194 ms | 480 ms | 2.5 times |

**Why do they differ?**

- **4,096 is worse than 4,000 in C++.** One row is 16,384 bytes, a multiple of 4,096. All elements of a column fall into one L1 set. These are conflict misses on top of the capacity misses.
- **Java is hit harder than C++ at 4,000.** A likely reason: `int[][]` is an array of references to 4,000 separate row objects. Column order reads a reference, then the length of that row, then the element: more lines per step.
- **Plain Python hardly notices.** One loop step costs about 50 ns in the interpreter in any case. The memory delay is a smaller part of a larger number. So "Python is not affected by caches" is wrong, but in pure Python, the interpreter is the first problem. numpy suffers much more than plain Python (14 times here), because its inner loop is C.

## Loop blocking
Sometimes both orders are needed. To transpose a matrix, you read by rows and write by columns. One side is always bad. The solution: work on small squares that fit into L1.

```cpp
#include <algorithm>
#include <cstddef>
#include <vector>

void transpose(const std::vector<double>& x, std::vector<double>& y, size_t n) {
    const size_t B = 32;                          // 32 x 32 doubles = 8 KB per block
    for (size_t ii = 0; ii < n; ii += B)
        for (size_t jj = 0; jj < n; jj += B)
            for (size_t i = ii; i < std::min(ii + B, n); i++)
                for (size_t j = jj; j < std::min(jj + B, n); j++)
                    y[j * n + i] = x[i * n + j];
}
```

```cells
Order of work: block 1, block 2, block 3, block 4
Inside one block: *8 KB from x, *8 KB to y, both stay in L1 until the block is finished
```

For 4,000 × 4,000 doubles, the plain version took about 140 ms, and the blocked one about 30 ms: **4 to 5 times faster**, with four loops instead of two and the same number of copies. Each line is loaded once, used completely, and then left.

You know this idea from databases. A join that does not fit into memory is split into partitions that do. An external sort works in memory-sized runs. It is always "bring in a piece that fits, finish everything on it, then go on".

## Array of structs or struct of arrays
A game or a pricing service has 4 million items, and each has 9 fields, 64 bytes together. One calculation needs only field `x`. There are two ways to store the items: item after item (an **array of structs**, AoS), or field after field (a **struct of arrays**, SoA). This is what one cache line then contains:

```cells
AoS, one line: *x, y, z, vx, vy, vz, mass, id and kind
SoA, one line: *x0, *x1, *x2, *x3, *x4, *x5, *x6, *x7
```

| | **Array of structs** (AoS) | **Struct of arrays** (SoA) |
|---|---|---|
| Layout | All fields of item 0, then all of item 1 | All `x`, then all `y`, then all `z` |
| Good for | Reading or writing one whole item | One or two fields of many items |
| Useful bytes per line here | 8 of 64 | 64 of 64 |
| Vector instructions | Difficult | Easy |
| In databases | Row store: PostgreSQL, MySQL | Column store: ClickHouse, DuckDB, Parquet files |

Adding all `x` took 26 ms with AoS and 4 ms with SoA in C++, without vector instructions: **6.5 times faster**. The theory says 8 times fewer bytes, so the result fits.

```java
// AoS in Java is worse than in C++: the array holds references, and each Item is a separate object
record Item(double x, double y, double z, long id) { }

// SoA: flat arrays of numbers, one object header for each array instead of one for each item
class Items {
    final double[] x, y, z;
    final long[] id;

    Items(int n) { x = new double[n]; y = new double[n]; z = new double[n]; id = new long[n]; }

    double sumX() {
        double s = 0;
        for (double v : x) s += v;
        return s;
    }
}
```

In Python, a list of objects is the most scattered form of AoS. A pandas or Polars table is SoA, and that is a large part of why it is fast.

A middle way is to **split hot and cold fields**: keep the 2 or 3 fields that every request needs in one small struct, and the rest in a second one.

## How to decide
```flow
Which fields does the hot loop read? > Few fields of many items: SoA
Which fields does the hot loop read? > All fields of one item: AoS
Which fields does the hot loop read? > A few hot fields, many cold ones: split the struct
```

> Do this only for the hot loops that a profile shows. For most application code, a clear class is worth more than a perfect layout.

```real
Where: Analytics engines, game engines, image and signal processing, feature computation for machine learning.
Problem: A pandas job calculated a score row by row with `iterrows()`. Each step built a new object from values of many columns. It needed 40 minutes.
Fix: Work on whole columns: `df.a * 0.3 + df.b * 0.7`. The inner loop runs in C over flat arrays. Such jobs often become a hundred times faster, mostly because the interpreter is gone, and partly because of the layout.
Problem: A reporting query needed 3 of 80 columns, but the row-based table had to read all of them. Adding memory did not help enough, because the CPU still had to move all the bytes.
Fix: Copy the data for reports into a column store or into Parquet files, and leave orders and payments in the row store. This is the AoS and SoA decision at the size of a whole system.
```

@@lesson Cache-friendly code 2: pointers, objects, hash tables and batching
The last lesson changed the order of the work. This one is about where the objects are. The keyword is **pointer chasing**: to find the next address, you must first load the current object.

## Linked list or array
Both can be walked in O(n). In memory they are very different:

```graph
node Node 1 0 0
node Node 2 3 1
node Node 3 1 1
node Node 4 2 0
Node 1 -> Node 2: jump
Node 2 -> Node 3: jump
Node 3 -> Node 4: jump
```

```cells
Array: 1, 2, 3, 4, 5, 6, 7, 8
```

The sum of 4 million numbers of 8 bytes, C++ on my laptop (`-O2`, without vector instructions):

```bars
log
Array: 0.56 ns per number
List, nodes in order in memory: 1.9 ns per number
List, nodes in random order: 119 ns per number
```

The random list is **more than 200 times slower** than the array. Three effects come together:

1. **Fewer useful bytes.** A node of 16 bytes holds 8 bytes of data, and only one node of the loaded line is used before the jump.
2. **No prefetching.** The next address is inside the data that is still missing.
3. **No overlap.** The misses come strictly one after the other (dependent loads, as in the lesson on reads).

A new list starts in good order. After hours of adding and removing, the nodes are spread over the heap. That is why a test with fresh data shows nothing, and production becomes slower over time.

**When is a linked list right?** If you already hold a pointer to the node and must remove it in O(1), as in an LRU cache, or if elements must never move in memory. For nearly everything else, a dynamic array wins, even for insertions in the middle of small lists, because moving 1 KB is cheaper than a few misses.

## Python and Java: a list of numbers is a list of pointers
```cells
C++ vector, Java long[], numpy: 1000, 1001, 1002, 1003, 1004, 1005
Python list, ArrayList of Long: pointer, pointer, pointer, pointer, pointer, pointer
the objects, somewhere else: header and 1003, ... , header and 1000, ... , header and 1005, header and 1001
```

| 1 million whole numbers | Bytes each | Total |
|---|---|---|
| C++ `vector<int64_t>`, Java `long[]`, numpy `int64` | 8 | 8 MB |
| Java `ArrayList<Long>` | 4 (compressed reference) + 24 (object) | 28 MB |
| Python `list` of `int` | 8 (pointer) + 32 (object of 28, rounded up) | 40 MB |

The Java object has a header of 12 bytes. With compact object headers, a product feature that must be switched on in JDK 25, the header has 8 bytes and the object 16.

```python
import array, random

n = 3_000_000
in_order = [i + 1000 for i in range(n)]    # objects are created one after the other
mixed = in_order[:]
random.shuffle(mixed)                      # the same objects, pointers in random order
flat = array.array('q', in_order)          # 8 bytes per number, no objects

sum(in_order)    # 15 ms
sum(mixed)       # 83 to 107 ms: the same numbers, 5 to 7 times slower
sum(flat)        # 30 ms: flat, but sum() must create an object for each number
```

```java
import java.util.*;

class Boxed {
    static long sum(List<Long> list) {
        long s = 0;
        for (Long v : list) s += v;       // follow the reference, then read the value
        return s;
    }

    static long sum(long[] a) {
        long s = 0;
        for (long v : a) s += v;
        return s;
    }

    public static void main(String[] args) {
        int n = 4_000_000;
        long[] plain = new long[n];
        List<Long> boxed = new ArrayList<>(n);
        for (int i = 0; i < n; i++) { plain[i] = i + 1000; boxed.add((long) i + 1000); }
        sum(plain);                        // 2.6 ms
        sum(boxed);                        // 9 ms, objects still in order
        Collections.shuffle(boxed, new Random(1));
        sum(boxed);                        // 50 ms
    }
}
```

```cpp
#include <cstdint>
#include <vector>

struct Node { Node* next; int64_t value; };

int64_t sum_list(const Node* p) {              // 7.5 ms in order, 475 ms in random order
    int64_t s = 0;
    for (; p; p = p->next) s += p->value;      // the next address depends on this load
    return s;
}

int64_t sum_array(const std::vector<int64_t>& a) {   // 2.2 ms for 4 million
    int64_t s = 0;
    for (int64_t v : a) s += v;
    return s;
}
```

Look at the shuffled Java list: 50 ms for 4 million, about 12 ns per number. The shuffled C++ list needs 119 ns. Both miss all the time. But the Java references stand in a flat array, so the core knows the next addresses and loads many objects at once. **Independent misses overlap, dependent ones do not.**

And note `sum(flat)` in Python: flat data alone is not enough. As long as the interpreter touches each element, it must create an object for it. `numpy.sum` on the same data took 3 ms.

The Java garbage collector often helps: when it copies living objects, it puts them next to each other. CPython never moves objects. C++ never moves them either, but you can choose to store them **by value**: `vector<Item>` and not `vector<Item*>`.

## Hash tables: the same question again
A lookup in a hash table is O(1). But how many misses is it? That depends on what happens when two keys belong to the same slot, a **collision**. With **chaining**, each slot points to a list of nodes. With **open addressing**, all entries stand in one flat array, and the second key goes into a slot nearby.

```flow
Chaining (Java HashMap, C++ unordered_map) > bucket array: miss > node: miss > key object: miss > value object: miss
Open addressing (flat table) > slot with key and value: miss > next slot: usually the same line
```

| | **Chaining** | **Open addressing** |
|---|---|---|
| Collision | Follow a pointer to the next node | Look at the next slots of the array |
| Misses per lookup (large table) | 2 to 4 | 1, sometimes 2 |
| Deleting | Simple | Needs markers for deleted slots |
| When it is nearly full | Slowly gets worse | Gets much worse, so it is kept below 50 to 90% full |
| Examples | `std::unordered_map`, `java.util.HashMap` | Python `dict`, Abseil `flat_hash_map`, Rust `HashMap`, Go maps since 1.24 |

I compared `std::unordered_map` with a simple flat table with keys and values of 8 bytes:

| Keys | `unordered_map` | Flat table | Factor |
|---|---|---|---|
| 10,000 (fits L2) | 7 to 10 ns | 3.5 to 4.8 ns | 2 |
| 4 million (DRAM) | 82 ns | 27 ns | 3 |

Modern designs ("Swiss tables") keep one byte of each hash in a separate, dense array. The CPU compares 8 or 16 of these bytes in one step, so most wrong slots are rejected without loading their keys. Python's `dict` uses a small index array plus a dense array of entries in insertion order. But the keys and values are still pointers to objects.

## Batching
A batch helps the hardware in three ways. The instructions of one step stay in L1i. The branch predictor sees the same path again and again. And independent misses overlap.

- **Per item**: parse, check, look up, write, and then the next item. Every step pushes out the code and data of the others.
- **Per batch**: parse 100, check 100, look up 100, write 100.

```timeline
One by one: 0-1 parse; 1-2 check; 2-5 look up; 5-6 write; 6-7 parse; 7-8 check; 8-11 look up; 11-12 write
In a batch: 0-1 parse; 1-2 check; 2-6 look up both, overlapping; 6-7 write
```

Do not make batches too large. If the batch itself no longer fits into L2, the effect turns around. DuckDB works on 2,048 values at a time. A batch also makes the first item wait, so there is a trade-off with latency.

## Rules that work in practice
1. Prefer flat arrays of values. Second choice: arrays of references. Last choice: chains of references.
2. Use the smallest type that fits. 4 bytes instead of 8 means twice as many values per line.
3. Reserve the size in advance (`reserve`, `new ArrayList<>(n)`), so data is not copied while growing.
4. In Python, move the loop into numpy, pandas or a library. In Java, prefer `long[]` to `List<Long>` in hot code.
5. Measure before and after, with data of real size and age.

```real
Where: In-memory indexes, order books in trading, ad selection, graph services, and every cache inside a process.
Problem: A Java service kept 50 million ID pairs in a `HashMap<Long, Long>`. The heap was over 4 GB for 800 MB of data, garbage collection took long, and lookups were slow.
Fix: Use a map for primitive values, such as `Long2LongOpenHashMap` from fastutil, or two sorted `long[]` arrays with binary search if the data changes rarely. Several times less memory, and nearly nothing for the collector to follow.
Problem: A C++ scheduler with a `std::list` of jobs was fast in tests and slow after some days. Profiling showed one load instruction, `node->next`, with most of the time.
Fix: Store the jobs by value in a `std::vector`, and mark removed jobs instead of deleting them at once. Clean up from time to time by copying the living ones into a new vector.
```

@@lesson Measuring: counters, tools and benchmark mistakes
You cannot see a cache miss in the source code. Guesses about performance are often wrong, also those of experts. This lesson shows how to get facts, from the first look to the exact line.

## Hardware counters
Each core has a **performance monitoring unit** (PMU): a few registers that count events, such as cycles, instructions and cache misses. Counting costs nearly nothing. On Linux, `perf` reads them.

```bash
perf stat -e cycles,instructions,branches,branch-misses,cache-references,cache-misses ./app
perf stat -d -p 1234 sleep 10        # a running process, 10 seconds, with cache details
```

Here is a **made-up example** of the result, with the calculation you should do:

```
30,000,000,000   cycles
12,000,000,000   instructions          # 0.40 insn per cycle
 4,000,000,000   L1-dcache-loads
   240,000,000   L1-dcache-load-misses # 6.0% of all L1 loads
    60,000,000   LLC-load-misses
```

1. IPC = 12 / 30 = **0.4**. This is low. The core is mostly waiting.
2. For what? LLC means last-level cache, here L3. So 60 million loads missed L3 and went to DRAM. If each cost the full 300 cycles, that would be 18 billion cycles: 60% of the total. Some of them overlap, so the real share is lower, but DRAM is clearly the main suspect.
3. Next question: which line of code? `perf record -e LLC-load-misses` and then `perf report`.

## What the counters mean
| Counter | Question it answers | Rough guide |
|---|---|---|
| **IPC** (instructions / cycles) | Is the core working or waiting? | Under 1: waiting. Over 2: busy with real work |
| **branch-misses** / branches | Is the predictor often wrong? | Over 2 to 3% in a hot loop is a lot |
| **MPKI**: misses per 1,000 instructions | How heavy is the memory use, independent of the run time? | L3 over 5 to 10: bound by memory |
| **dTLB-load-misses** and page walk cycles | Do I need huge pages? | Over 5% of the cycles in walks: try them |
| **context-switches**, **page-faults** | Is the kernel in the way? | Compare with a good time |
| **HITM** in `perf c2c`: loads that found a line changed by another core | Do cores fight for a line? | Look at the top lines in the list |

`perf stat` prints `cache-misses` as a percentage of `cache-references`. On Intel this usually means "last-level cache", not L1. A rate of 50% can be harmless if there are few references. So use misses per 1,000 instructions, and not the rate alone.

## The top-down method
Intel describes a fixed order of questions. Every slot in which the core could start an operation belongs to exactly one group:

```tree
All pipeline slots
  Retiring | useful work. High is good: now improve the algorithm or use vector instructions
  Bad speculation | wrong branch guesses. Look at branch-misses
  Frontend bound | instructions arrive too slowly: very large code, L1i misses
  Backend bound | the core has work but cannot finish it
    Memory bound | L1, L2, L3, DRAM or a full store buffer
    Core bound | divisions, too few ALUs
```

`perf stat --topdown` shows the first level on many Intel CPUs. Large web services are often **frontend bound**: their code is so big and jumps around so much that instructions, not data, are missing in the cache.

## Cachegrind: a simulator
`cachegrind`, a part of Valgrind, runs your program on a simulated CPU with a simple cache.

```bash
valgrind --tool=cachegrind --cache-sim=yes ./app
cg_annotate cachegrind.out.12345
```

In current versions, the cache simulation is switched off unless you ask for it with `--cache-sim=yes`. The names in the output: `Ir` instructions, `I1mr` instruction misses in L1, `D1mr` read misses in the L1 data cache, `DLmr` read misses in the last level.

| | `perf` | `cachegrind` |
|---|---|---|
| Measures | The real CPU | A model with two cache levels |
| Speed | Almost normal | Many times slower than normal |
| Repeatable | Changes a little in each run | Nearly the same each time, good for automatic tests |
| Does not see | | Prefetching, out-of-order execution, other processes, the kernel, TLB effects |
| Works in the cloud | Often limited: many VMs hide the counters | Yes |

## The way from alert to line
A **flame graph** is a picture of a CPU profile. The wider a function is drawn, the more CPU time was spent in it.

```flow
Latency alert > CPU busy or waiting? (top, pidstat) > IPC low? (perf stat) > Which function? (perf record, flame graph) > Which data? (perf mem, perf c2c) > Change one thing > Measure again
```

If the process does not use the CPU at all, stop here. Then it waits for the network, the disk or a lock, and cache tuning is a waste of time. That is the most frequent case in web services.

## Benchmark mistakes
| Mistake | What happens | Better |
|---|---|---|
| The result is not used | The compiler deletes the whole loop: "0 ns" | Use the value: `benchmark::DoNotOptimize`, a JMH `Blackhole`, or print it |
| Data too small | Everything is in L1 | Use the real data size |
| Data too regular | Sorted or fresh objects: predictor and prefetcher look perfect | Random order, objects created and deleted for a while |
| No warm-up | Page faults, cold caches, Java still in the interpreter | Touch the memory, throw away the first runs, use **JMH** for Java |
| One run | Clock speed, other programs and temperature change the result | Repeat, report the median and the spread |
| A debug build | You measure missing optimisation | Measure what you ship |
| Micro only | The function is 2 times faster but only 1% of the request | Check the share first, then test the full service with load |

Real examples from this page:

- With `-O2`, the "sorted array" effect disappeared, because the compiler removed the branch. I had to switch that off to show you the effect.
- The first run of my latency test showed 2.3 ns for L1, and the next one 1.6 ns. Other programs were running, and the clock speed changes on a laptop. So I repeated each test and trust **ratios** more than single numbers.
- My laptop has fast and slow cores. Without pinning (`taskset -c 2 ./app` on Linux), a run can move to another kind of core in the middle.

```python
import timeit

# repeat gives several results. The minimum has the least disturbance
runs = timeit.repeat("sum(a)", setup="a = list(range(1000, 101000))", number=100, repeat=7)
print(min(runs) / 100 * 1000, "ms per call")
```

## Amdahl's law: how much can it help?
If a part takes the share p of the time and becomes s times faster, the total becomes 1 / ((1 − p) + p / s) times faster. A cache-friendly layout makes a function 6 times faster, and this function is 30% of the request: 1 / (0.7 + 0.05) = 1.33. So 33% more throughput. If it is 3% of the request, the result is 1 / (0.97 + 0.005) = 1.026. Not worth a complicated layout.

```bars
Function is 30% of the request: 1.33 times faster
Function is 3% of the request: 1.03 times faster
```

```real
Where: Capacity work in larger companies. When a service runs on hundreds of machines, 10% fewer cycles is a visible amount of money.
Problem: A team rewrote a JSON parser after a micro-benchmark showed it 4 times faster. In production nothing changed. Parsing was 2% of the request, and the rest was waiting for the database.
Fix: Start with a trace of the request, then a flame graph of the process, and only then a micro-benchmark. Calculate with Amdahl's law before you write code.
Problem: `perf stat` on a cloud VM printed "not supported" for all cache events, and the team gave up.
Fix: Many VM types hide some counters, and larger or bare-metal types show more. Run the test there. Or use cachegrind, or compare run times with different data sizes: a jump at the size of L2 or L3 tells the same story.
```

@@lesson Spectre and Meltdown: when speculation leaks data
In January 2018, researchers published attacks that changed how CPUs, kernels, browsers and clouds are built. They use exactly the mechanisms of this page: speculative execution, and the time difference between a cache hit and a cache miss. Here is the idea, without attack code.

## The two facts behind it
1. **Speculative work is thrown away, but not completely.** After a wrong guess, registers go back to the old values. The cache does not. A line that was loaded by mistake **stays in the cache**.
2. **You can feel the cache with a clock.** A load that takes 2 ns was a hit. A load that takes 100 ns was a miss. So a program can find out which lines were loaded, even if it was not allowed to see the data itself. This is a **side channel**.

```flow
Make the CPU guess wrong > It reads secret data for a moment > The secret decides which line is loaded > The guess is thrown away > Measure which line is fast > The secret is known
```

An everyday picture: you may not look at a colleague's order in the canteen. But if you then ask for the same dish and get it at once, you know that it has just been cooked.

## The main variants
| Name | What is tricked | What can be read | CVE |
|---|---|---|---|
| **Meltdown** | The check "may a user program read this kernel page?" came too late. The data was already used speculatively | Kernel memory, and through it other processes | CVE-2017-5754 |
| **Spectre variant 1**, bounds check bypass | The branch predictor guesses "the index is inside the array" when it is not | Memory of the same process, for example across a sandbox | CVE-2017-5753 |
| **Spectre variant 2**, branch target injection | The attacker trains the predictor for indirect jumps, and the victim jumps speculatively to a chosen place | Memory of another process, the kernel or another VM | CVE-2017-5715 |

**Meltdown** is a hardware bug, mainly in Intel processors of that time. Newer ones have a fix in silicon. **Spectre** is a property of speculation itself. It was shown on Intel, AMD and ARM, and there is no single repair. More variants followed in the years after.

## A Spectre 1 pattern, in words
Think of a sandbox that runs code from strangers, for example JavaScript in a browser. The sandbox checks every index:

```c
if (index < length) {
    value = table[index];      /* may run speculatively with a bad index */
    use(other[value * 64]);    /* loads a line that depends on the value */
}
```

The code is correct. The result with a bad index is never visible in a register. But the line of `other` that was loaded depends on the forbidden value. The `* 64` gives each possible value its own line of 64 bytes.

```graph
node Attacker 0 0 user
node CPU core 1 0 cpu
node Cache 0 1 zap
node Memory 1 1 memory-stick
Attacker -> CPU core
CPU core -> Memory
Memory -> Cache
CPU core -> Cache
Attacker -> Cache
start Memory: table, other, secret: 5
step The attacker calls this code with an index that is too large. | Attacker -> CPU core: bad index
step The check is slow, because it waits for the length. So the core guesses "index is fine" and goes on. | CPU core: guess: fine
step It reads behind the end of the table. There lies the secret. | Memory -> CPU core: 5 | CPU core: guess: fine, !value 5
step The next instruction loads line 5 of "other", because the value is 5. | CPU core -> Memory: need line 5 | Memory -> Cache: line 5 | Cache: *line 5
step The check is done: the guess was wrong. The core forgets the value, but the line stays in the cache. | CPU core: - | *Cache
step The attacker reads all lines and takes the time. Only line 5 is fast, so the secret is 5. | Cache -> Attacker: line 5 in 2 ns | Attacker: !secret is 5
```

The program follows all rules, and the hardware leaks anyway. That is why normal code review does not find it.

## The defences and their price
| Defence | What it does | Cost |
|---|---|---|
| **KPTI** (kernel page table isolation) | Removes nearly the whole kernel from the page table of user programs. Each system call must change the table | Every system call and interrupt gets slower. Small for calculation, clear for programs with many system calls |
| **PCID** | The TLB keeps entries of both tables, so a change does not empty it | Reduces the cost of KPTI a lot |
| **Retpoline**, later **eIBRS** in hardware | Indirect jumps can no longer be trained by an attacker | Indirect calls get slower. The hardware version is cheaper |
| **Index masking**, `LFENCE` at sensitive places | Even a speculative index cannot leave the array | Small, but must be put in the right places |
| **Site isolation** in browsers | Each website gets its own process, so there is no secret in the same memory | More memory |
| **No shared core between tenants** | Another customer never runs on your second hardware thread | Less flexible use of the machine |

On Linux you can see the state of your machine:

```bash
$ grep . /sys/devices/system/cpu/vulnerabilities/{meltdown,spectre_v1,spectre_v2}
meltdown:   Not affected
spectre_v1: Mitigation: usercopy/swapgs barriers and __user pointer sanitization
spectre_v2: Mitigation: Enhanced / Automatic IBRS; IBPB: conditional; RSB filling; ...
```

This is the shortened result on my laptop with a CPU from 2022: Meltdown is fixed in the hardware, the Spectre variants still need help from software.

## Worked example: the price of a system call
Assume that KPTI without PCID adds 0.4 µs to each system call, including the TLB misses that follow. This is an example number, and the real one depends on the CPU and the program.

- Service A makes 5,000 system calls per second and core: 5,000 × 0.4 µs = 2 ms per second, that is **0.2%**.
- Service B, a small proxy, makes 200,000: 80 ms per second, that is **8%**.

```bars
Service A, 5,000 calls per second: 0.2 % of the core
Service B, 200,000 calls per second: 8 % of the core
```

The same defence is invisible for one service and serious for the other. The number of system calls decides. This is one more reason for the general rule: **do more work per system call**. Larger buffers, `writev`, `sendmmsg`, `io_uring`, and pipelining in Redis all follow it.

## What it means for system design
- **A container is not a security border against hostile code.** All containers on a host share one kernel and one set of caches. For code from unknown customers, use a virtual machine per tenant. This is why AWS Lambda runs functions in small VMs (Firecracker).
- **Never keep secrets in a process that runs foreign code.** A plugin system or a template engine for customers belongs in its own process, without keys in memory.
- **Time is information.** The same idea exists far above the CPU. If a login answers faster for unknown users, an attacker can collect the names of the known ones. If a shared cache answers faster, somebody else has asked the same question before. Compare secrets with constant-time functions: `hmac.compare_digest` in Python, `MessageDigest.isEqual` in Java, `CRYPTO_memcmp` from OpenSSL in C.
- **Keep the defences on.** Switching them off with `mitigations=off` is only discussable for machines that run no foreign code at all, for example a closed computing cluster.

> In an interview, one clear sentence is enough: "Speculative execution leaves traces in the cache, and cache timing makes the traces readable."

```real
Where: Cloud providers, browsers, serverless platforms, and every company that updated its kernels in January 2018 and saw its CPU graphs change.
Problem: After the kernel update, a message proxy with very small messages used clearly more CPU, while the calculation servers did not change. The proxy made one `read` and one `write` per message.
Fix: Read and write several messages per system call. That reduced the calls by a factor of ten, and the proxy became faster than before the update.
Problem: A company let customers run small scripts inside its main process, in a language sandbox. After Spectre, the sandbox no longer protected the API keys in the same memory.
Fix: Run the scripts in separate processes or small VMs without secrets, and give them only the data of that one customer through a narrow interface.
Story: Brendan Gregg measured the cost of KPTI for Netflix. He expected 0.1% to 6% for their systems, depending on the system call rate: about 2% at 50,000 system calls per second and CPU. In one of his tests with a large working set, huge pages turned the loss into a small gain. | https://www.brendangregg.com/blog/2018-02-09/kpti-kaiser-meltdown-performance.html
```

@@lesson What all this decides in a system design
No interviewer wants a lecture about MESI in a system design round. But these facts give you better numbers and better reasons. This lesson turns the hardware into decisions.

## Why one server can do so much
A machine with 32 cores at 3 GHz has 32 × 3 billion = 96 billion cycles per second. What a request costs decides everything:

| CPU time per request | Requests per second, theory | At a healthy 50% load |
|---|---|---|
| 10 µs (lookup in memory) | 3,200,000 | 1,600,000 |
| 100 µs (small API in a fast language) | 320,000 | 160,000 |
| 1 ms (typical web request) | 32,000 | 16,000 |
| 10 ms (heavy page, large JSON) | 3,200 | 1,600 |

The formula: cores / CPU time per request. For 1 ms: 32 / 0.001 s = 32,000.

**Say it like this**: "We expect 3,000 requests per second at the peak with about 1 ms of CPU each. That is 3 busy cores. One server would do it. I use three small ones, because one may fail and we want to deploy without downtime." This is stronger than "I need Kubernetes and autoscaling for the scale".

## How much data fits, and at which level
| Hot data | Fits in | Example |
|---|---|---|
| Up to 1 MB | L2 of one core | Routing table, feature flags |
| Up to 30 MB and more | L3 | Product categories, price rules |
| Up to 500 GB and more | RAM of one server | Sessions of 100 million users × 2 KB = 200 GB |
| Terabytes | NVMe SSD | Order history |

Before you draw a distributed cache, calculate the size. 5 million products × 200 bytes = 1 GB. Every app server can hold this in its own memory, and a lookup takes 100 ns instead of 500 µs through the network. The price is that you must distribute updates.

## Why Redis is fast with one thread
```timeline
unit us
Reading and answering one GET: 0-4 receive: kernel, TCP, read(); 4-5 the command; 5-9 write(): kernel, TCP
```

The times are rough. The command itself, a hash table lookup in RAM, is some cache misses: about 10 × 100 ns = 1 µs or less. The rest is network code in the kernel. From this follow the well-known facts:

- **One thread is enough**, because the calculation is not the bottleneck. And one thread needs no locks, and no cache line jumps between cores.
- **Roughly 100,000 to 200,000 commands per second** per node without pipelining (sending several commands at once, without waiting for each answer), limited by system calls and network. Examples in the Redis documentation show 180,000 `SET` per second, and about 1.5 million with 16 commands per pipeline (on different computers). The commands did not become cheaper. The system calls were shared.
- **One slow command blocks everybody.** `KEYS *` on 10 million keys walks through memory with a miss at nearly every step: up to 10 million × 100 ns = 1 second in which nobody else is served.
- The documentation recommends **fast cores with large caches, not many cores**. For more throughput you run several instances. Since version 6, extra threads can do the network part.

## Why column stores are fast
A table has 100 million rows with 100 bytes each, 10 GB. The query is `SELECT avg(price)`, and `price` has 4 bytes.

```bars
log
Row store, bytes to read: 10000 MB
Column store, bytes to read: 400 MB
Column store, compressed 4 to 1: 100 MB
```

At 20 GB per second of memory bandwidth, the row store needs 500 ms, the column store 20 ms, and with compression about 5 ms plus the work to decode. Four effects from this page work together:

1. **Full lines**: all 64 bytes are useful, not 4 of 64.
2. **Prefetching**: the access is perfectly sequential.
3. **Vector instructions**: 8 or 16 values per instruction, because they are next to each other.
4. **Batches**: DuckDB processes 2,048 values per step, so the data of one step stays in L1 or L2, and the cost of calling an operator is divided by 2,048.

The other side: reading **one complete row** with 50 columns costs 50 different places instead of one or two. So: orders and payments in a row store, reports in a column store.

## Shard per core
A classic server has a shared cache with locks, and all threads use it. With many cores, the threads fight for the same lines. The alternative: **treat one machine like a cluster**. Each core has its own part of the data, its own memory and its own connections. Nobody else touches them.

```graph
node Request 0 1 user
node Core 0 1 0
node Core 1 1 1
node Core 2 1 2
node Keys A to H 2 0 store
node Keys I to P 2 1 store
node Keys Q to Z 2 2 store
Request -> Core 1: key K
Core 0 -> Keys A to H
Core 1 -> Keys I to P
Core 2 -> Keys Q to Z
```

If a request arrives at the wrong core, this core sends a message to the right one. ScyllaDB (with the Seastar library) works like this, and several Redis processes on one machine are the simple form of the idea.

| | Shared memory with locks | Shard per core |
|---|---|---|
| Good | Simple, any thread can do any work, load spreads by itself | No locks, no jumping lines, stays fast with 64 cores and more |
| Bad | Contention grows with the number of cores | One hot key can fill one core while others are idle. Operations over several shards are harder |

The same trade-offs as with database shards, only inside one box.

## Choosing an instance type
| The service is limited by | Sign | Choose |
|---|---|---|
| Calculation | High IPC, busy CPU | More or faster cores, for AWS the C family |
| Size of the data | Misses in the buffer pool or cache, swap | More RAM per core: R or X family |
| Memory latency, L3 | Low IPC, many L3 misses | CPUs with large L3 per core |
| Memory bandwidth | More threads do not help | More memory channels per core |
| One thread (Redis, a Node.js process) | One core at 100%, others idle | The fastest single core, not more cores |
| Network | Packets dropped, CPU idle | An instance size with more bandwidth |

Then test two or three types with real traffic, and compare the **cost per 1,000 requests**.

## Worked example: a session store
100 million users, 2 KB per session, 200,000 reads and 20,000 writes per second at the peak.

- **Size**: 100 million × 2 KB = 200 GB. With overhead of about 30%: 260 GB. This fits in one large machine.
- **CPU**: 220,000 operations per second at 10 µs each = 2.2 cores.
- **Network**: 220,000 × 2 KB = 440 MB per second = 3.5 Gbit/s. Fine with 10 Gbit/s, not with 1 Gbit/s.
- **Decision**: the numbers allow one machine, but losing it would log out everybody, and loading 260 GB again takes a long time. Six nodes with about 45 GB each, plus a replica for each, are safer and recover faster.

So the hardware does not force us to have many nodes. **Availability does.** To know the difference, and to say it, is what a good answer shows.

```real
Where: Capacity plans, cloud bills and the "why did you choose this?" part of design interviews.
Problem: A start-up ran 24 small app servers and a six-node cache cluster for 400 requests per second. Most of the time in a request was spent on calls between these machines.
Fix: Three medium servers with the reference data in process memory, and one database with a standby. Fewer network hops, lower latency, and a much smaller bill. The design can still grow later.
Problem: A Redis node reached its limit. The team moved it to a machine with four times as many cores, and nothing changed.
Fix: Commands run on one thread. Look for slow commands and use pipelining first. Then split the keys over several instances, or use Redis Cluster.
Story: For its Gen 12 servers Cloudflare chose an AMD EPYC 9684X with 1,152 MB of L3 cache, 12 MB per core, against 4 MB per core in the generation before. It measured 2.45 times the requests per second of the old server, and about 22.5% more than the similar 96-core chip with only 384 MB of L3. | https://blog.cloudflare.com/gen-12-servers/
```

@@lesson Mock interview: CPU caches and memory
Answer aloud before you read. Notice how the interviewer takes one sentence of your answer and pulls on it.

## Chain 1: the slow loop
**Two loops add the same matrix, one by rows, one by columns. Which is faster, and why?**
By rows, if the language stores rows one after the other, as C++ does. A cache line has 64 bytes, so 16 integers. By rows I miss once per 16 elements, and the prefetcher helps. By columns nearly every access needs a new line.

**How much slower?**
Between 10 and 40 times in a large matrix. I would measure it, because it depends on the size. If a row is a multiple of 4,096 bytes, it gets worse.

**Why 4,096?**
An L1 with 64 sets and 64-byte lines repeats its set numbers every 4,096 bytes. The whole column then falls into one set with 8 or 12 places. These are conflict misses, although the rest of the cache is free.

**The same test in pure Python shows only a factor of two. Is Python better at this?**
No. Each step costs so much time in the interpreter that the memory delay is a small part. With numpy, whose loop is written in C, the factor was 14.

A weak answer: "Both are O(n²), so they are the same."

## Chain 2: more threads, less speed
**A service is slower with 16 threads than with 4. There is no lock in the code. What do you check?**
First, if there are 16 real cores and no CPU limit in the container. Then shared writes: a common counter, a reference count, or variables that share a cache line.

**What happens if two threads write different variables in one line?**
False sharing. Each write needs the line in state Modified, so the other core must give it up. The line jumps between the cores, and each jump costs some 20 to 100 ns.

**How do you prove it?**
On Linux with `perf c2c`. It lists the lines that move between cores, and the offsets in them. A quick test is to put 128 bytes between the variables and to measure again.

**You padded it, and it is better but still does not scale.**
Then there may be true sharing: all threads write the same counter. Padding cannot help. I give each thread its own counter and add them when somebody reads, like `LongAdder` in Java.

A weak answer: "Threads have overhead, so use fewer threads."

## Chain 3: one memory access
**What happens when the CPU reads an address?**
It translates the virtual address, normally from the TLB, and looks into L1 at the same time. The address bits select a set, and the tags are compared. On a hit, the value is there after about 5 cycles.

**And on a miss?**
The request goes to L2, L3 and then DRAM, with roughly 15, 60 and 300 cycles in total. The complete line comes back, it is stored in the caches, and an older line has to leave. If that one was dirty, it is written back first.

**What does the core do during these 300 cycles?**
It runs other instructions that do not depend on the value. Several misses can be on the way together. In a linked list this does not help, because the next address is in the data that is missing.

**What if the TLB has no entry?**
The hardware walks the page table, up to four reads. If there is no valid entry at all, there is a page fault, and the kernel provides the page or ends the process.

A weak answer: "It reads from RAM", with nothing in between.

## Chain 4: the container
**Our API has a p99 of 120 ms and a median of 15 ms. CPU is at 20% of the limit. Ideas?**
I would check CPU throttling first. The limit is a budget per 100 ms. Several threads can use it up in a few milliseconds, and then all of them stop until the next period. The average hides this.

**How do you see it?**
In `cpu.stat`: `nr_throttled` against `nr_periods`. In Kubernetes there is a metric with `cfs_throttled_periods`.

**What do you change?**
I set the thread pool to fit the limit, because many runtimes count the CPUs of the host. For latency-critical services I would raise or remove the limit, and keep an honest request, so that the scheduler still plans correctly.

**There is no throttling. But it is slow only when a certain other container runs on the node.**
Then I think of shared hardware: L3 cache, memory bandwidth, or the second thread of the same core. CPU limits do not divide those. I would compare IPC with and without the neighbour, and then move the batch job to other nodes.

A weak answer: "Add more replicas", without knowing the reason.

## Chain 5: Redis and huge pages
**Why is Redis fast although it uses one thread for commands?**
All data is in RAM, so a command needs about a microsecond. Most of the time goes to the network code. One thread avoids locks and cache lines that jump between cores.

**So how do you get more throughput?**
Pipelining first, because several commands then share the system calls. After that, more instances with the keys split between them.

**During the snapshot the latency gets worse and memory grows. Why?**
Redis forks. The page table is copied, and that blocks for a moment. After that, each page that a client changes is copied, because parent and child share memory with copy-on-write. With many writes, the memory can nearly double.

**Huge pages make memory faster. Should Redis use them?**
Huge pages reduce TLB misses, but the Redis documentation says to switch off transparent huge pages. On kernels before Linux 5.8, the copy after a fork could become 2 MB instead of 4 KB for one small write. Newer kernels split the huge page first, but that also costs time. For a database such as PostgreSQL with a fixed shared buffer, reserved huge pages are a good idea.

A weak answer: "Redis is fast because it is written in C."

## Chain 6: from hardware to design
**You need to look up a country for each request, from 5 MB of data. Where do you put it?**
In the memory of each app process. 5 MB fits into L3, and a lookup costs well below a microsecond. Redis would cost a network round trip of about half a millisecond. I load it at the start and refresh it in the background.

**And 200 GB of user profiles?**
This does not fit into each server, so it goes to a shared store. One machine could hold it, but losing it would hurt, so I split it over several nodes with replicas.

**The report over all orders takes minutes in PostgreSQL. More RAM?**
Perhaps, but the row layout reads all columns to use three. A column store reads only those three, in order, with better compression. I would copy the orders there, and keep the live orders in PostgreSQL.

**How many servers for 3,000 requests per second?**
I need the CPU time per request. With 1 ms, that is 3 busy cores. One machine is enough for the load. I would take three smaller ones for failures and deployments, and confirm the 1 ms with a load test.

A weak answer: a number of servers without any calculation.

@@quiz
? What is the usual size of a cache line on x86 processors?
- 8 bytes
- 32 bytes
+ 64 bytes
- 4 KB
! Caches always move whole lines of 64 bytes. 4 KB is the usual size of a memory page.
? A load is found in L1 on a 3 GHz core. About how long does it take?
+ 5 cycles
- 60 cycles
- 300 cycles
- 1 cycle, like an add
! About 5 cycles or 1.7 ns. 60 cycles is typical for L3 and 300 for DRAM.
? A cache has 32 KB, 8 ways and 64-byte lines. How many sets does it have?
- 8
- 512
- 128
+ 64
! 32 KB / 64 bytes = 512 lines. 512 lines / 8 ways = 64 sets.
? Which part of the address is stored in the cache and compared on a lookup?
- The offset
+ The tag
- The index
- The page offset
! The index selects the set, the tag says which block is stored there, and the offset selects the byte in the line.
? With 64-byte lines and 64 sets, which addresses fall into the same set?
- Addresses that are 64 bytes apart
- Addresses that are 1,024 bytes apart
+ Addresses that are 4,096 bytes apart
- All addresses in one page
! 64 sets × 64 bytes = 4,096 bytes. After that, the set numbers repeat.
? A program uses 16 lines that all map to one set of an 8-way cache, while the rest of the cache is empty. What are the repeated misses called?
- Capacity misses
- Compulsory misses
- Coherence misses
+ Conflict misses
! The total size would fit. The lines only compete for the 8 places in their set.
? What does the dirty bit of a cache line tell the hardware?
+ The line was changed here and must be written back before it is dropped
- The line has an error and must be read again from the level below
- Another core has a newer copy
- The line has never been used
! With write-back caches, the next level is out of date until the dirty line is written down.
? Why does a write miss in a write-allocate cache first load the line?
- To check if the program may write there
- To make the write visible to the disk before the program ends
+ Because the store changes only some of the 64 bytes
- Because writes must be slower than reads
! The cache keeps complete lines. The bytes that are not overwritten must come from the level below. The request also takes ownership from other cores.
? Copying 1 GB with normal stores causes about how much memory traffic?
- 1 GB
- 2 GB
- 4 GB
+ 3 GB
! Read the source, read the target for ownership, write the target back. Non-temporal stores avoid the second part.
? Which state lets a core write to a line without sending any message?
- Shared
+ Exclusive
- Invalid
- None, a write always needs a message
! In Exclusive, nobody else has a copy, so the line changes silently to Modified.
? Core 0 is the only core that has read a line. It now writes to it. What happens on the bus?
- All other cores get an invalidate message
- The line is written to DRAM at once
+ Nothing, the state changes from Exclusive to Modified
- The line is loaded again with ownership
! In Exclusive, the core knows that there are no other copies. The write stays in its own cache until the line is requested or evicted.
? A loop reads every 8th byte position of a large array, and then every 64th. The second does 8 times fewer reads. Why does it take about the same time?
+ Both load the same number of cache lines
- The compiler makes both loops equal
- The TLB limits both loops
- The second loop has more branch misses
! Up to a distance of 64 bytes, every line of the array must be loaded in both cases. Loading lines takes the time, not the additions.
? A plain 8-byte store crosses the border of two cache lines on x86-64. What can another core see?
- Always the old value or the new value
- A crash of the program
- Nothing until the line is evicted
+ A mix of old and new bytes
! Such an access is done in two parts and has no atomicity guarantee. Aligned 8-byte values never cross a line.
? Core 0 has a line in Modified, and core 1 reads it (MESI). What are the states afterwards?
- Core 0 Modified, core 1 Shared
- Core 0 Invalid, core 1 Exclusive
- Core 0 Exclusive, core 1 Shared
+ Both Shared
! Core 0 delivers its changed data, memory is updated, and both keep a clean copy.
? What does the Owned state in MOESI allow?
- Writing without telling the others
+ Sharing a changed line without writing it to memory first
- Keeping a line as valid after another core wrote to it
- Reading a line that is not in the cache
! The owner answers requests and is responsible for writing the line back later.
? Two threads increase two different variables, and it gets slower with more cores. What is a likely reason?
- The variables are in different pages
- The TLB is too large
+ The variables are in the same cache line
- The variables are too far apart for the prefetcher
! This is false sharing. Coherence works on whole lines, so the line moves between the cores with each write.
? What does padding NOT fix?
+ Many threads that write the same counter
- Two counters in the same line
- The head and tail of a queue in the same line
- An array with one 8-byte slot per thread
! That is true sharing. The fix is one counter per thread, added up when reading.
? On x86-64, which reordering can another core observe?
- A store before an earlier store
- A load before an earlier load
- None at all
+ A load before an earlier store to another address
! The store waits in the store buffer while the later load already reads the cache.
? What is the store buffer for?
- It keeps deleted lines for later
+ It lets the core go on while a write waits for its cache line
- It stores the page table entries that were used most recently
- It makes writes survive a power failure
! Without it, each store that misses would stop the core for up to 100 ns or more.
? What does the TLB store?
- The most used data of a page
- The next instructions
- The addresses of free frames
+ Recent translations from page to frame
! On a miss, the hardware walks the page table.
? How many table levels does a normal 48-bit x86-64 address pass with 4 KB pages?
- 1
- 2
+ 4
- 9
! 4 levels with 9 bits each, plus 12 bits of offset, are 48 bits.
? A TLB has 2,048 entries. How much memory does it cover with 4 KB pages?
+ 8 MB
- 2 MB
- 64 MB
- 4 GB
! 2,048 × 4 KB = 8 MB. With 2 MB pages it would be 4 GB.
? Which page fault needs the disk?
- Minor
+ Major
- Copy-on-write
- The first touch of new heap memory
! A major fault reads the page from a file or from swap. The others only need a frame in RAM.
? `malloc` returns 1 GB almost at once. Why?
- The memory was already reserved for the program at boot time
- The compiler removed the call
- The memory comes from L3
+ The kernel gives frames only when the pages are touched
! This is demand paging. The cost comes later as minor page faults.
? After `fork`, why can the memory use of Redis grow during a snapshot?
- The child reads the data into a second buffer first
- The page table is deleted and must be built again
+ Each page that is changed must be copied
- The snapshot is kept in L3
! Parent and child share frames as copy-on-write. Every write to a shared page creates a copy.
? What is a TLB shootdown?
- The TLB is switched off to save power
+ A core tells the others to drop an old translation
- An attack that reads secret addresses from the TLB of another core
- The TLB is full and removes the oldest entry
! It is needed after `munmap` or a change of permissions, because hardware does not keep TLBs coherent.
? A program scans 5 lines in a loop, and the set has 4 ways with exact LRU. What is the hit rate after the start?
+ 0%
- 20%
- 80%
- 100%
! LRU always removes the line that is needed next. Random replacement does better here.
? What can a hardware prefetcher NOT predict?
- An array that is read backwards from the end
- Every fourth element of an array
- An array that is read in order
+ The next node of a shuffled linked list
! The address of the next node is inside the current node. There is no pattern in the addresses.
? 1,000 loads: 950 take 5 cycles, 50 take 100 cycles. What is the average?
- 5 cycles
- 52.5 cycles
+ 9.75 cycles
- 14.75 cycles
! (950 × 5 + 50 × 100) / 1,000 = (4,750 + 5,000) / 1,000 = 9.75.
? Why is a random read in DRAM slower than reading the next bytes?
- Random addresses are longer
+ Another row must be opened in the bank
- The capacitors of random addresses are further away
- DRAM can only send even addresses
! If the row is already in the row buffer, only the column must be read. Otherwise the old row is closed and a new one is opened.
? Why does an inclusive L3 sometimes hurt L1 and L2?
- It is not coherent
- It cannot store instructions, only data, so L1i is always slow
- It uses larger lines
+ If L3 removes a line, L1 and L2 must drop it as well
! This is called back-invalidation. It keeps the promise that everything in L1 and L2 is also in L3.
? A container has a limit of 1 CPU (100 ms per 100 ms). Four threads are busy at once. When are they stopped?
- Never, each has its own budget
- After 100 ms
+ After 25 ms
- After 4 ms
! Four threads use 4 ms of the budget per millisecond. 100 / 4 = 25 ms. Then they wait until the next period.
? Which value shows CPU throttling?
+ `nr_throttled` in `cpu.stat`
- The average CPU use per minute
- The load average of the host
- RSS in `ps`
! The average can be low while the container is stopped in many periods.
? What do two hyper-threads of one core share?
- Nothing
- Only the L3 cache
- The registers
+ L1, L2 and the calculation units
! Each hardware thread has its own registers. Nearly everything else in the core is shared.
? Two containers have their own cores and limits. What can they still take from each other?
- Registers
+ Space in L3
- Virtual addresses
- File descriptors
! CPU limits divide time. They do not divide the last-level cache or the memory bandwidth.
? In a server with two sockets, one thread fills a large array. Where does Linux normally put the pages?
- Spread evenly over both sockets
- On the node that has the most free memory at that moment
- On the slower node
+ On the node of the core that touched them first
! This is the first-touch policy. If threads on both sockets use the array later, half of them have remote memory.
? A query needs one 4-byte column from rows of 100 bytes. How much of the data that a row store reads is useful?
- All of it
- About half
+ About 4%
- About 25%
! 4 of 100 bytes. A column store reads only the column.
? Which layout is best for reading one complete order with all its fields?
+ Array of structs (rows)
- Struct of arrays (columns)
- A linked list of fields
- One hash table for each field
! All fields of one item are next to each other, so a few lines are enough.
? Why is `sum` over a shuffled Python list slower than over the original list?
- The numbers are larger
- `sum` must sort the list again before it can add the numbers
- The list changed to a linked list
+ The pointers now jump to objects all over the heap
! The list holds pointers. In the original order, the objects are next to each other in memory. After shuffling, nearly each object is a cache miss.
? IPC is 0.3 and the CPU is 100% busy. What is the best first guess?
- The program calculates very efficiently and needs more cores
+ The core is mostly waiting for memory
- The program waits for the network
- The clock is too slow
! Waiting for the network would show an idle CPU. A busy core with few finished instructions usually waits for cache misses.
? A function takes 10% of the time and becomes 10 times faster. How much faster is the whole program?
- 10 times
- 2 times
+ About 1.1 times
- 1.9 times
! 1 / (0.9 + 0.01) = 1.099. This is Amdahl's law.
? What makes the Spectre attacks possible?
- Passwords in log files
+ Traces of wrong guesses that stay in the cache
- Encryption keys that are too short for modern computers
- A bug in the C library
! The results of speculative work are thrown away, but the loaded lines stay, and their loading time can be measured.
? Which kind of program loses the most from kernel page table isolation?
+ One with very many system calls
- One that multiplies large matrices in memory
- One that waits for a timer
- One with much free memory
! With KPTI, each entry into the kernel must change the page table.
@@qa
? {0-1*} What are L1, L2 and L3 caches, and how fast are they?
! They are small, fast memories between the core and main memory. L1 has 32 to 64 KB for data and answers in about 5 cycles. L2 has 0.5 to 2 MB and needs about 15 cycles. Both usually belong to one core. L3 has tens of megabytes, is shared by many cores and needs around 60 cycles. DRAM needs about 300 cycles, or 100 ns.

They work because programs use the same data again (temporal locality) and data next to it (spatial locality). I would add that these are rough numbers for a 3 GHz server.
? {0-1} What is a cache line?
! The block that caches move and store as one unit: 64 bytes on x86 and most ARM servers. Reading one byte loads the whole line. So neighbours are almost free, and an array of 4-byte integers misses only once per 16 elements when it is read in order. The line is also the unit of coherence, which is the reason for false sharing.
? {0-1} What is the difference between temporal and spatial locality?
! Temporal: data used now will be used again soon, such as a loop counter or a popular product. Spatial: data near it will be used soon, such as the next element of an array. Caches use the first by keeping recent data, and the second by loading complete lines and by prefetching.
? {0-1} What happens on a cache hit and on a cache miss?
! On a hit, the index bits select a set, one stored tag matches, and the value is returned in a few cycles.

On a miss, the cache notes the request and asks the next level: L2, L3, then DRAM. The complete line comes back and is stored. If the set is full, an older line is evicted, and if that line is dirty, it is written to the next level first. Meanwhile, the core runs other instructions that do not need the value.
? {1-2} How does a cache find an address? Do the calculation for a 32 KB, 8-way cache with 64-byte lines.
! 32 KB / 64 = 512 lines. 512 / 8 = 64 sets. So the offset has 6 bits, the index has 6 bits, and the rest is the tag.

The index selects one set. The 8 tags in this set are compared at the same time. If one matches and its valid bit is set, it is a hit, and the offset selects the bytes.
? {1-2} Compare direct mapped, set associative and fully associative caches.
! Direct mapped: each line has exactly one place. Simple and fast, but two hot lines with the same index remove each other all the time. Fully associative: a line can go anywhere, so there are no conflicts, but all tags must be compared, which works only for small structures such as a first-level TLB. Set associative is the compromise: a few places per set, usually 8 to 16.
? {1-2} What are the types of cache misses, and how do you reduce each?
! Compulsory: first use of a line. Prefetching and smaller data help. Capacity: the working set is larger than the cache. Work in blocks or make the data smaller. Conflict: too many lines in one set. Change the sizes or add padding. Coherence: another core wrote to the line. Share less, and give each thread its own copy.
? {1-2} What is the difference between write-through and write-back?
! Write-through sends each write to the next level at once. The next level is always correct, but every write costs bandwidth. Write-back changes only the cache and marks the line as dirty. It is written down when it is evicted, so 1,000 writes to one line cost one transfer.

CPUs mostly use write-back. In a distributed cache the choice is harder, because a cache node can fail alone and lose data that the database never saw.
? {1-2} What does write-allocate mean?
! On a write miss, the line is first loaded into the cache and then changed there. It fits with write-back, because more writes to the same line are likely. The alternative, no-write-allocate, sends the write to the next level and leaves the cache alone. That is good for data that is written once and not read soon.
? {2-3} Why can copying 1 GB of memory cause 3 GB of memory traffic?
! The source is read: 1 GB. The target lines are loaded first, because of write-allocate: 1 GB. Later the dirty lines are written back: 1 GB. Non-temporal stores avoid the middle part, because they collect full lines and write them past the cache. `memcpy` does this by itself for large blocks.
? {0-1} Why is an array usually faster than a linked list, although both are O(n) to walk through?
! The array uses every byte of a line, the prefetcher sees the pattern, and several loads can overlap. In a linked list each node can be anywhere, only a part of the line is useful, and the next address is known only after the current node has arrived. With 4 million numbers I measured a factor of about 200 for a shuffled list in C++.

A list is still right if I already have the pointer to a node and must remove it in O(1), as in an LRU cache.
? {1-2*} What is cache coherence, and why do we need it?
! Each core has its own caches, so one address can have several copies. Coherence guarantees that a write becomes visible to all cores, and that a line has either one writer or many readers at a time. Without it, a core could read an old value from its own cache forever.

Hardware does this with a protocol such as MESI, by snooping or with a directory. The price is that data written by many cores moves between them, and each move costs about as much as a DRAM access.
? {1-2} Explain the MESI protocol.
! Each line in a cache has one of four states. Modified: only here, and changed. Exclusive: only here, and clean. Shared: clean, others may have it. Invalid: not usable.

A core may write only in M or E. In E it needs no message. In S it must first tell the others to drop their copies. If another core reads my M line, I deliver the data and we both go to S. If another core writes, I go to I.
? {1-2} Follow one cache line from the first read until it leaves the cache.
! The first read misses in all levels, so 64 bytes come from DRAM. Nobody else has them, and the state is Exclusive. More reads are hits. My first write sets it to Modified without any message, and now only my cache has the right value.

If another core reads it, I deliver the data and both copies become Shared. If the other core writes, my copy becomes Invalid. At the end the line is evicted: a clean one is just overwritten, and a dirty one is written to the next level.
? {2-3} Why do cache lines have 64 bytes, and when is the size a problem?
! It is a compromise. Larger lines help sequential reads and need fewer tags. But they waste bandwidth and cache space for random access to small objects, and they cause more false sharing. 64 bytes also fit one DDR4 burst. Apple uses 128 bytes on its M chips.

It becomes a problem when threads write to neighbours in the same line, when I read 8 useful bytes from each line, or when a value crosses two lines. Then the access is slower and not atomic, and an atomic instruction across the border can lock the bus.
? {2-3} What does the E state give you that MSI does not have?
! In MSI, a line that was read is in S, so the first write always sends an "invalidate", even if nobody else has the line. With E, the cache knows that it is alone, and the write is silent. Reading and then writing private data is the most common case of all, so this saves a lot of messages.
? {2-3} What is the difference between MOESI and MESIF?
! Both add one state to MESI. O in MOESI means "changed, but shared": the owner gives the data to other cores without writing it to memory first. AMD uses it. F in MESIF means "clean, and I am the one who answers": it avoids that many sharers answer the same request. Intel developed it for systems with several sockets.
? {2-3} Snooping or directory: what is the difference?
! With snooping, each request goes to all caches, and everyone checks. That is simple and fast for a few cores, but the traffic grows with each core. A directory remembers which cores have a line, so only those get messages. It scales better, but it needs memory and an extra lookup. Large servers use directories or snoop filters.
? {1-2*} What is false sharing, and how do you fix it?
! Two threads write different variables that are in the same cache line. Coherence works on lines, so each write takes the line away from the other core. The program gets slower with more threads, without any lock in the profile.

I find it with `perf c2c`. The fixes: collect results in a local variable and write once at the end, use one structure per thread, or put the variables on different lines, with `alignas(64)` in C++. In Java, `LongAdder` solves the counter case.
? {2-3} An atomic counter is slow with 64 threads. Why, and what do you do?
! Each increment needs the line in Modified state. So the 64 cores take turns, and each transfer costs around 20 to 100 ns. A core may do several increments before it loses the line, but the total for all cores together hardly grows, no matter how many there are. Often it falls.

I split the counter: one per thread or per core, each on its own line, and add them when reading. The reader gets a value that is slightly behind, which is fine for metrics. The same idea works for a hot counter in a database.
? {2-3} Caches are coherent. Why do we still need memory barriers?
! Because of the buffers between the core and its cache. A store waits in the store buffer, and a later load can finish before other cores can see the store. So with two different variables, two threads can each miss the write of the other. Coherence promises something only about a single address.

A barrier makes the core wait until the earlier writes are visible. In practice I use locks, `volatile` in Java or `std::atomic` in C++, and they put in the right barriers.
? {2-3} A lock-free class works on Intel and fails on ARM servers. What do you suspect?
! A missing barrier. x86 only lets a load pass an earlier store. ARM also allows stores to become visible in another order, and loads to run in another order. So "write the data, then set the ready flag" can be seen the wrong way round on ARM. I would make the flag atomic with release and acquire, or `volatile` in Java. I would not add a sleep or a second check.
? {0-1*} What is virtual memory, and why do we use it?
! Each process has its own address space. The CPU translates virtual addresses to physical ones in pages of 4 KB. This gives isolation, because a process cannot name the memory of another one. It allows sharing, for example one copy of a library. And it lets the system promise more memory than it gives out, and load pages only when they are used.
? {1-2} What is the TLB, and what happens on a TLB miss?
! It is a small cache in the CPU for translations from page to frame. A hit costs nothing extra. On a miss in both levels, the hardware walks the page table: up to four memory reads on x86-64, usually from the caches. If there is no valid entry, a page fault calls the kernel.

A TLB with 2,048 entries covers only 8 MB with 4 KB pages. So programs with much memory and random access benefit from huge pages.
? {0-1} What is a page fault? Is it always bad?
! The CPU found no valid entry for an address, so the kernel must act. A minor fault only needs a frame or a new entry and takes around a microsecond. It is normal, for example when new memory is touched for the first time. A major fault reads from disk and takes 100 µs or more. Many of them mean too little RAM. An address that is not allowed ends in "Segmentation fault".
? {1-2} When do huge pages help, and when do they hurt?
! They help with a large amount of memory and random access: database buffer pools, big JVM heaps. One TLB entry then covers 2 MB instead of 4 KB, and the page table is much smaller.

They can waste memory if only a part is used, and transparent huge pages can cause pauses when the kernel searches for free blocks. Redis advises against transparent huge pages because of copy-on-write after a fork: older kernels copied 2 MB for one small write, newer ones split the page first. I would test with the real load.
? {1-2} What is copy-on-write, and where do you meet it?
! After `fork`, parent and child share all pages as read-only. When one of them writes, the kernel copies that one page. So the fork is fast, even for a large process.

I meet it in Redis snapshots: the more the clients write during the snapshot, the more memory is needed. And in Python web servers with worker processes: even reading an object changes its reference counter, so the shared pages are slowly copied.
? {2-3} What is a TLB shootdown?
! When a process unmaps memory or changes its protection, other cores may still have the old translation. The kernel sends them an interrupt, they delete it, and the first core waits for the answers. This costs microseconds and grows with the number of cores. It shows up with programs that map and unmap memory all the time. I would look at the `TLB` line in `/proc/interrupts` and use memory again instead of returning it.
? {1-2} Why is a context switch expensive?
! The direct part is a few microseconds: enter the kernel, choose a thread, change registers, and change the page table for another process. The hidden part is often larger: the new thread finds the caches, the TLB and the branch predictor filled with data of the old one. So thousands of busy threads on a few cores waste time. This is one reason for event loops and for limited thread pools.
? {0-1} What is a pipeline in a CPU?
! The CPU splits each instruction into stages, such as fetch, decode, execute and write, and works on many instructions at the same time, each in another stage. One instruction still takes many cycles, but one or more finish in every cycle. Problems are waiting for data, wrong branch guesses, and two instructions that need the same unit.
? {1-2*} What is branch prediction, and what does a misprediction cost?
! At an `if`, the CPU guesses the direction and runs ahead speculatively. If the guess is right, the branch is almost free. If it is wrong, the work is thrown away, which costs around 15 to 25 cycles.

It matters in hot loops with random data. A well-known example is a filter over sorted and unsorted data. Compilers often replace such a branch with a conditional move, so I would measure the release build before changing the code.
? {2-3} What is the difference between latency and bandwidth of memory?
! Latency is the time for one access, about 100 ns. Bandwidth is the amount per second, for example 25 GB per second and channel. A pointer chase is limited by latency: 64 bytes per 100 ns is only 0.64 GB per second. A sequential scan is limited by bandwidth, because many lines are on the way at once. So faster memory modules help a scan, and a better data structure helps a pointer chase.
? {2-3} What is NUMA, and when must you care?
! In a server with several sockets, each socket has its own memory. Access to the memory of the other socket takes maybe 50 to 100% longer. Linux places a page on the node of the core that touches it first.

I care for large databases, in-memory stores and big JVMs on machines with two sockets. The options are one process per node, bound with `numactl`, or interleaved memory for one big shared cache. For small cloud instances I can ignore it.
? {1-2} Is a vCPU a core?
! Often not. On most Intel instance types, a vCPU is one of two hardware threads of a core, so 8 vCPUs are 4 cores. On AWS Graviton and some newer AMD types, one vCPU is a full core. The two threads share L1, L2 and the calculation units, so the second one adds perhaps 15 to 30%. I compare instance types with a load test and with the cost per request.
? {1-2} How can a container be throttled when its CPU use is only 20%?
! The limit is a time budget for each period of 100 ms. With 2 CPUs, that is 200 ms. If 16 threads run at once, the budget is gone after 12.5 ms, and all of them stop for the rest of the period. The average over a minute stays low, but the slow requests get 80 ms slower or more.

I check `nr_throttled`, match the number of threads to the limit, and raise the limit for services where latency matters.
? {2-3} What is a noisy neighbour, if all containers have CPU limits?
! Limits divide CPU time. The L3 cache, the memory bandwidth and the second hardware thread of a core are still shared. A batch job that scans gigabytes can push my hot data out of L3. My CPU time per request rises and my IPC falls, although my traffic is the same.

I separate batch and latency-critical work on different nodes, pin cores for sensitive services, or use dedicated machines.
? {1-2} Why does it matter if you walk through a matrix by rows or by columns?
! In C, C++ and numpy, rows are stored one after the other. By rows, one line serves 16 integers. By columns, each access needs another line and often another page. I measured a factor of 17 for 4,000 × 4,000, and 33 for 4,096 × 4,096, where conflict misses are added. In Fortran, columns are stored together, so it is the other way round.
? {2-3} What is loop blocking (tiling)?
! The work is divided into small blocks that fit into L1 or L2, and each block is finished before the next one starts. So each line is loaded once and used fully. For transposing a 4,000 × 4,000 matrix, blocks of 32 × 32 made my program 4 to 5 times faster. Partitioned hash joins in databases use the same idea.
? {1-2*} When do you use an array of structs, and when a struct of arrays?
! Array of structs, if I work with one whole item at a time, such as one order. Struct of arrays, if I read one or two fields of many items, because then every byte of a line is useful and vector instructions work well. Row stores and column stores in databases are the same decision. A middle way is to split hot fields and cold fields.
? {1-2} Why is numpy so much faster than a Python list for numbers?
! A Python list holds pointers to objects. For each number, the interpreter follows the pointer, checks the type, and creates a new object for the result. numpy stores plain values next to each other and runs a loop in C over them, often with vector instructions. So there are fewer cache misses, and above all no interpreter work per element. If I loop over a numpy array in Python, this advantage is lost.
? {1-2} `ArrayList<Long>` or `long[]` in Java: what is the difference in memory?
! `long[]` needs 8 bytes per number, all next to each other. `ArrayList<Long>` holds references of 4 bytes, and each points to an object of 24 bytes, so about 28 bytes together. Each read follows a reference, and if the objects are spread over the heap, that is a cache miss. The garbage collector must also visit every object. For hot code or large data, I use primitive arrays or a library with primitive collections.
? {2-3} Why can `std::unordered_map` be slower than a flat hash table?
! The standard requires stable addresses for the elements, so implementations use a separate node per element. One lookup means the bucket, then the node, maybe more nodes: 2 to 4 cache misses. A flat table stores keys and values in one array, so a lookup is normally one miss. In my test with 4 million keys, the flat one was 3 times faster. The price: elements move when the table grows, so pointers to them become invalid.
? {2-3} How do you find out if a program is limited by memory?
! `perf stat` first. A low IPC, under 1, together with many L3 misses per 1,000 instructions points to memory. The top-down view shows "memory bound" directly. Then `perf record` on the miss event shows the line of code, and `perf c2c` shows fights about a line between cores.

If counters are not available in the VM, I change the size of the data and look for a jump at the size of L2 or L3.
? {1-2} What are typical mistakes in micro-benchmarks?
! The compiler removes a result that nobody uses. The data is so small that everything is in L1. The data is sorted or fresh, so predictor and prefetcher look perfect. There is no warm-up, which matters most in Java. There is only one run. And the function is just 1% of the real request. I use JMH or Google Benchmark, realistic data, several runs, and then a load test of the whole service.
? {2-3} Explain Spectre and Meltdown in simple words.
! CPUs work ahead on a guess and throw the results away if the guess was wrong. But the memory that was loaded stays in the cache. By measuring which address is fast, an attacker can find out what was loaded, and so learn secret data.

Meltdown let programs read kernel memory, and is fixed with separate page tables or in new hardware. Spectre tricks the predictor so that correct code leaks its own data. It needs defences in compilers, kernels and browsers.
? {2-3} Why did some services become slower after the Meltdown patch and others not?
! The patch separates the page tables of the kernel and of the program. So every system call and interrupt has to change the table. A service that calculates makes few system calls and hardly notices it. A proxy or a database with hundreds of thousands of small reads and writes per second pays each time. The fix is to do more work per call: larger buffers, batching, `io_uring`.
? {1-2} Why is Redis so fast with only one thread?
! The data is in RAM, and most commands need only some memory accesses, about a microsecond. The network code takes most of the time, not the command. With one thread there are no locks, and no cache lines that move between cores. The weak side: one slow command blocks all clients. For more throughput I use pipelining and several instances.
? {1-2} Why are column stores fast for analytics?
! A query usually needs few columns of many rows. A column store reads only those, and all 64 bytes of each line are useful. Values of the same type compress well. The access is sequential, so prefetching works, and vector instructions process 8 or 16 values at once. The weak side is reading or changing single rows, so I keep orders in a row store and copy them for reports.
? {2-3} What is a shard-per-core design, and what are its trade-offs?
! Each core has its own part of the data and its own connections, and does not share memory with the others. So there are no locks and no lines that jump between cores, and it scales well with many cores. ScyllaDB works like this.

The price: a hot key can overload one core while the others are idle, and an operation on data of several cores needs messages. They are the same problems as with database shards.
? {1-2} You need 5 MB of reference data in every request. Redis or process memory?
! Process memory. It fits into L3, a lookup costs around 100 ns or less, and it works when the network has a problem. Redis costs about half a millisecond per round trip. I load the data at the start and refresh it every minute or with an event. The instances can differ for a short time, so I would ask if that is acceptable. For prices at checkout it may not be.
? {2-3} How many servers do you need for 10,000 requests per second?
! It depends on the CPU time per request. If a load test shows 2 ms, that is 20 busy cores. At a target of 50% load, I need 40 cores. With machines of 16 cores, that is 3 machines. With one more, a failure or a deployment does not push the others over the target: 4 machines. I also check memory, network and database connections, because one of those can be the real limit. And I check if a vCPU is a full core.
? {2-3} A service got slower over months without a code change or more traffic. How can the cache be the reason?
! The hot data grew. When it no longer fits into L2, L3 or the TLB reach, or into the buffer pool of the database, the miss rate rises suddenly. Another reason is a heap in which objects that were once next to each other are now spread out.

I compare the size of the main structures and the misses per 1,000 instructions with older values. A test: if the service is fast right after a restart and slow after days, fragmentation is likely. The fix is smaller data types, removing old entries, or a compact layout.
@@sources
- Intel 64 and IA-32 manual volume 3, memory ordering (HTML copy of the manual page) | https://xem.github.io/minix86/manual/intel-x86-and-64-manual-vol3/o_fe12b1e2a880e0ce-265.html
- Popping the hood on Golden Cove, Chips and Cheese | https://chipsandcheese.com/p/popping-the-hood-on-golden-cove
- CAS latency and DRAM row timing, Wikipedia | https://en.wikipedia.org/wiki/CAS_latency
- MESIF protocol, Wikipedia | https://en.wikipedia.org/wiki/MESIF_protocol
- MOESI protocol, Wikipedia | https://en.wikipedia.org/wiki/MOESI_protocol
- False sharing, Linux kernel documentation | https://www.kernel.org/doc/html/latest/kernel-hacking/false-sharing.html
- Bus lock and split lock detection, Linux kernel documentation | https://docs.kernel.org/arch/x86/buslock.html
- Interference size constants, cppreference | https://en.cppreference.com/w/cpp/thread/hardware_destructive_interference_size
- LMAX Disruptor technical paper | https://lmax-exchange.github.io/disruptor/disruptor.html
- Transparent hugepage support, Linux kernel documentation | https://www.kernel.org/doc/html/latest/admin-guide/mm/transhuge.html
- Control group v2, Linux kernel documentation | https://www.kernel.org/doc/html/latest/admin-guide/cgroup-v2.html
- CFS bandwidth control, Linux kernel documentation | https://www.kernel.org/doc/html/latest/scheduler/sched-bwc.html
- perf tutorial, perf wiki | https://perfwiki.github.io/main/tutorial/
- Cachegrind manual, Valgrind | https://valgrind.org/docs/manual/cg-manual.html
- Managing kernel resources and huge pages, PostgreSQL documentation | https://www.postgresql.org/docs/current/kernel-resources.html
- Diagnosing latency issues, Redis documentation | https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/latency/
- Redis benchmark, Redis documentation | https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/benchmarks/
- CPU options for Amazon EC2 instances, AWS documentation | https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/instance-optimize-cpu.html
- Seeing through hardware counters, Netflix (republished) | https://noise.getoto.net/2022/11/10/seeing-through-hardware-counters-a-journey-to-threefold-performance-increase/
- Predictive CPU isolation of containers at Netflix (republished) | https://nexus-decode.blogspot.com/2019/10/predictive-cpu-isolation-of-containers.html
- Unthrottled: fixing CPU limits in the cloud, Indeed Engineering | https://engineering.indeedblog.com/blog/2019/12/unthrottled-fixing-cpu-limits-in-the-cloud/
- Impact of cache locality, Cloudflare | https://blog.cloudflare.com/impact-of-cache-locality/
- Gen 12 servers, Cloudflare | https://blog.cloudflare.com/gen-12-servers/
- KPTI performance, Brendan Gregg | https://www.brendangregg.com/blog/2018-02-09/kpti-kaiser-meltdown-performance.html
- Meltdown and Spectre, official site | https://meltdownattack.com/
- Speculative execution side channel mitigations, Intel | https://www.intel.com/content/www/us/en/developer/articles/technical/software-security-guidance/technical-documentation/speculative-execution-side-channel-mitigations.html
- Shared-nothing design, Seastar | https://seastar.io/shared-nothing/
- Shard-per-core architecture, ScyllaDB | https://www.scylladb.com/product/technology/shard-per-core-architecture/
- Execution format and vectors, DuckDB documentation | https://duckdb.org/docs/2.0/internals/vector.html
- Faster Go maps with Swiss Tables, Go blog | https://go.dev/blog/swisstable
- Go 1.25 release notes, container-aware GOMAXPROCS | https://go.dev/doc/go1.25
- Compact object headers in Java 25, InfoQ | https://www.infoq.com/news/2025/06/java-25-compact-object-headers
- Computer architecture interview questions, Guru99 | https://www.guru99.com/computer-architecture-interview-questions.html
- Cache coherence interview questions, Climb the Ladder | https://climbtheladder.com/cache-coherence-interview-questions/
- C++ quant interview questions, Quantt | https://www.quantt.co.uk/resources/cpp-quant-interview-questions
- CPU cache optimization interview guide, Tech Interview | https://www.techinterview.org/post/3233473069/lld-cpu-cache-optimization/
- Operating system interview questions, WeCreateProblems | https://www.wecreateproblems.com/interview-questions/operating-system-interview-questions
