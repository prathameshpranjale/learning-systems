# Concurrency: Threads, Locks and Async
> What really happens when many things run at once: from the atomic instruction and the futex up to event loops, thread pools and the size of a server.
@@lesson Process, thread and coroutine: who owns what
A server must do many things at the same time: answer 500 users, wait for a database, write a log. **Concurrency** means that several tasks are in progress during the same period. **Parallelism** means that several tasks execute at the same instant, on different CPU cores. One cook who switches between three pans is concurrent. Three cooks are parallel.

Three units of work make this possible. They differ in one thing: how much they own.

- A **process** is a running program with its own private memory. The operating system (its core part is the **kernel**) creates it.
- A **thread** is one line of execution inside a process. The kernel decides when it runs. All threads of a process share the same memory.
- A **coroutine** is a function that can pause and continue later. The kernel does not know it exists. A library or language runtime switches between coroutines on top of one or more threads. A **fiber** or **green thread** is the same idea with its own small stack. Goroutines and Java virtual threads belong to this family.

## What each one owns
| | Process | Thread | Coroutine |
|---|---|---|---|
| Memory (address space) | Its own | Shared with its process | Shared |
| Open files and sockets | Its own table | Shared | Shared |
| Stack (local variables, return addresses) | One per thread | Its own, often 8 MB reserved on Linux | Small: a saved frame or a stack that grows |
| CPU registers while paused | Saved by the kernel | Saved by the kernel | A few values saved in user memory |
| Who switches it | Kernel | Kernel | The program or runtime |
| When it can be stopped | At any instruction | At any instruction | Usually only at a waiting point such as `await` |
| A crash (bad pointer) | Kills only itself | Kills the whole process | Kills the whole process |

```graph
node Process 1 0
node Heap and globals 0 1 store
node Open files 1 1 store
node Thread 1 stack 2 1
node Thread 2 stack 3 1
Process -> Heap and globals: one, shared
Process -> Open files: one, shared
Process -> Thread 1 stack: private
Process -> Thread 2 stack: private
```

Sharing is the whole trade. Threads pass data to each other for free, because both see the same address. For the same reason, two threads can damage each other's data. Processes cannot do that, but they must copy data through a pipe, a socket or an explicitly shared memory area.

## What it costs, measured
These numbers come from one laptop (Intel i5-1235U, Linux 6.6 inside WSL2, C++ and Python 3.12). WSL2 is a virtual machine, so creation is slower here than on a normal Linux server. Look at the ratios.

```bars
log
Function call or plain add: 0.001 µs
System call: 0.18 µs
Switch between two threads: 4 µs
Create and join a thread: 200 µs
fork, exit and wait: 790 µs
```

Memory, measured with 2,000 sleeping Python threads and then 100,000 sleeping `asyncio` tasks:

| | Reserved address space | Real RAM (RSS) | RAM each |
|---|---|---|---|
| 2,000 threads | 22 GB more | 31 MB more | about 16 KB |
| 100,000 tasks | 0.1 GB more | 87 MB more | about 0.9 KB |

The 22 GB surprises people. The kernel only **reserves** the addresses of each stack. The stacks explain 16 GB (2,000 × 8 MB). Most of the rest is probably address space that the C memory allocator reserves for threads, and it is just as empty. The kernel gives real RAM page by page (4 KB each) when a thread touches it for the first time. So "1,000 threads need 8 GB" is wrong for RAM. A busy thread with deep calls uses far more than 16 KB, however, and it also has kernel structures that RSS does not show.

## Creating a process: fork, exec and copy-on-write
On Linux a new program starts in two steps, for example when a shell runs `ls`.

1. The shell calls `fork()`. The kernel makes a child process: a new process ID, a copy of the file descriptor table, and a copy of the **page table** (the map from the addresses of the program to real RAM). It does **not** copy the memory itself.
2. Both processes now point to the same RAM pages, and the kernel marks the writable private pages read-only.
3. `fork()` returns twice: the child gets 0, the parent gets the ID of the child.
4. If one of them writes to a shared page, the CPU raises a page fault. The kernel copies that single page, makes both copies writable, and repeats the write. This is **copy-on-write**.
5. The child calls `exec("ls")`. The kernel throws away the old memory map and loads the new program. The process ID and the open files stay (except files marked close-on-exec).
6. The parent calls `wait()` to read the exit code. Until then, the dead child stays as a **zombie** entry.

```cells
After fork, parent: *page A, *page B, *page C
After fork, child: *same A, *same B, *same C
Child writes to B: page A shared, copy of B, page C shared
```

**When it goes wrong.** Redis saves its data with `fork()`: the child writes a snapshot while the parent keeps serving. With 10 GB of data, the memory use grows only by the pages that change during the save. If writes touch 30% of the pages, about 3 GB extra is needed. A server with 12 GB of RAM can then be killed by the out-of-memory killer, although "the data is only 10 GB".

A second trap: `fork()` copies only the calling thread. If another thread held a lock at that moment, the lock stays locked forever in the child, because its owner does not exist there. This is why mixing threads with `fork()` can hang. Python changed its default start method for `multiprocessing` on Linux from `fork` to `forkserver` in version 3.14 for this reason.

## How the languages differ
| | A "thread" is | Cheap unit |
|---|---|---|
| Python | An OS thread, but only one runs Python code at a time in the default build (the GIL) | `asyncio` task |
| Java | An OS thread ("platform thread") | Virtual thread, final since Java 21 |
| C and C++ | An OS thread (`pthread`, `std::thread`) | C++20 coroutines, but you bring the scheduler |
| Go | You never create one directly | Goroutine, starts with a stack of a few KB |
| Node.js | One main thread for your JavaScript, plus workers | Promise and `async` function |

## What this means for a design
Choose processes when isolation matters: Chrome runs sites in separate processes, and PostgreSQL uses one process per connection. Choose threads when tasks share a lot of data or need several cores. Choose coroutines when there are thousands of tasks that mostly wait. The PostgreSQL choice has a visible result in system design: a connection is expensive there, so you put a connection pool in front of it.

```real
Where: An image service that starts one process per upload with `subprocess`. It worked for years at 5 uploads per second. Processes gave good isolation: a broken image killed only its own converter.
Problem: The main app grew to 6 GB of memory. Each start became slow, because `fork()` must copy a page table for 6 GB, about 12 MB of entries, and requests stopped for a moment each time.
Fix: Start a small helper process early, while memory is low, and let it start the converters. Or use `posix_spawn` or `vfork`, which do not copy the page table. Python can choose these by itself in simple cases.
Problem: A worker process created threads and then forked. About once a day a child hung at 0% CPU, waiting for a logging lock whose owner did not exist in the child.
Fix: Fork first and create threads later, or use the `spawn` or `forkserver` start method.
Story: In November 2020 Amazon Kinesis failed in one region for most of a day. Each front-end server kept one operating system thread for every other server in the fleet. A small addition of servers pushed all of them over the configured thread limit at once. AWS moved to fewer, larger servers and added alarms for thread use. | https://aws.amazon.com/message/11201/
```

@@lesson Into the kernel: system calls, interrupts and the scheduler
A program cannot touch the disk, the network or another thread's CPU time by itself. It must ask the kernel. This lesson follows that request, and then the part of the kernel that decides who runs next.

## User mode and kernel mode
The CPU has a privilege level. In **user mode**, instructions that control hardware or memory maps are forbidden. In **kernel mode**, everything is allowed. Your code runs in user mode. There are three ways into kernel mode:

| Way in | Caused by | Example |
|---|---|---|
| **System call** | The program asks | `read()`, `write()`, `futex()` |
| **Exception** | An instruction cannot finish | Page fault, division by zero |
| **Interrupt** | Hardware, at any time | Network packet, timer |

## A system call, step by step
1. The C library puts the number of the call (0 for `read` on x86-64) and the arguments into registers.
2. It runs the `syscall` instruction. The CPU switches to kernel mode and jumps to one fixed address that the kernel set at boot.
3. The kernel saves the user registers and switches to the kernel stack of this thread.
4. It checks the arguments. A pointer from a program is never trusted.
5. It does the work. If the data is not there yet, the thread **sleeps** and another one runs.
6. It restores the registers and returns to user mode. The result is in a register.

A trivial call cost 183 ns on the laptop above, against less than 1 ns for an addition. So reading a file one byte at a time with `read()` is slow because of the entries, not the disk. That is why libraries **buffer**: one call for 8 KB instead of 8,192 calls.

## An interrupt, step by step
1. The network card has written a packet into RAM and signals a core.
2. The core finishes its current instruction, saves its position and enters the kernel. The running thread did nothing to cause this.
3. A short handler confirms the interrupt and schedules the longer work for "soon" (a **softirq**).
4. The softirq processes the packets, and may mark a sleeping thread as ready.
5. The kernel returns to the interrupted thread, or decides that another one should run now.

The **timer interrupt** is the special one. It arrives 100 to 1,000 times per second, depending on the kernel build, and it lets the kernel take the CPU back from a thread that never waits.

## The scheduler
Each core has a **run queue**: the threads that could run now. Every thread is in one of these states:

```graph
node Ready 0 0 queue
node Running 1 0
node Sleeping 1 1
Ready -> Running: chosen
Running -> Ready: time is over
Running -> Sleeping: waits for I/O or a lock
Sleeping -> Ready: woken up
```

Sleeping threads cost no CPU time. 10,000 sleeping threads are only memory. 10,000 **ready** threads are a problem.

**How it chooses.** For normal threads, Linux aims for fairness.

- **CFS** (the default from 2.6.23 until 6.5) gave each thread a **virtual runtime**: CPU time used, scaled by its priority. It always ran the thread with the smallest value.
- **EEVDF** began to replace CFS in kernel 6.6. For each thread it tracks the **lag**: the CPU time it should have received minus what it did receive. Only threads with a lag of zero or more are **eligible**. Among them it picks the earliest **virtual deadline**. A thread that asks for a short time slice gets an earlier deadline, so it runs sooner but for less time.

Threads of real-time classes (`SCHED_FIFO`, `SCHED_RR`) always run before all normal ones. **nice** values from -20 to 19 change the weight of a normal thread.

A small example. Threads A and B both want the CPU all the time, with equal weight. A web thread W sleeps most of the time and wakes at 5 ms for 1 ms of work:

```timeline
unit ms
Core: 0-3 A; 3-5 B; 5-6 W; 6-9 A; 9-12 B
W: 0-5 sleeps; 5-6 runs; 6-12 sleeps
```

W used little CPU, so it is owed time. It gets the core quickly after waking. This is why a machine at 90% CPU can still answer a keystroke fast, and why a thread that computes a lot waits longer.

## What a context switch saves, and what it really costs
A **context switch** replaces the running thread on a core.

1. The kernel is entered by a system call or an interrupt.
2. It saves the registers of the old thread, including the stack pointer and, when used, the large vector registers.
3. If the next thread belongs to **another process**, it also changes the page table. Cached address translations (the TLB) may be lost, or kept with a process tag on modern CPUs.
4. It loads the registers of the new thread and returns into it.

The direct cost is about one to a few microseconds, including the wake-up. The **hidden** cost comes after: the caches still hold the data of the old thread. Suppose the new thread needs 256 KB of data that is no longer in the fast caches. That is 4,096 lines of 64 bytes. If each comes from RAM at about 80 ns with no overlap, that is about 330 µs in the worst case. Real CPUs load several lines at once, so it is less, but it can still be many times more than the switch itself.

- A **voluntary** switch happens when a thread waits: I/O, a lock, `sleep`.
- An **involuntary** switch happens when its time is over or a more urgent thread woke up.

```bash
pidstat -w -p 1234 1                  # cswch/s = voluntary, nvcswch/s = involuntary
grep ctxt /proc/1234/status           # totals since the start
vmstat 1                              # column r: threads that run or want to run
```

Many involuntary switches and `r` far above the number of cores mean too many busy threads. Many voluntary switches with low CPU often mean lock waits or many tiny I/O calls.

## CPU limits in containers: throttling
A container limit of "0.5 CPU" is not half a core. It is a **time budget**. In cgroup v2 the file `cpu.max` holds two numbers, quota and period. The default period is 100,000 µs, so 0.5 CPU is `50000 100000`: 50 ms of CPU time in each 100 ms. When the budget is used, **all** threads of the container stop until the next period.

This was measured with that limit and one busy loop. The loop saw a gap of about 50 ms in every period, and `cpu.stat` showed 10 of 11 periods throttled:

```timeline
unit ms
Container: 0-50 runs; 50-100! stopped; 100-150 runs; 150-200! stopped
```

It gets worse with many threads. Take a limit of 2 CPUs (200 ms per period) on a 32-core machine, with 20 busy threads. Together they use 20 ms of budget per millisecond of time. The budget is gone after 10 ms, and everything stops for 90 ms. A request that needs 15 ms of CPU now takes over 100 ms, while the average CPU graph looks harmless.

```bash
cat /sys/fs/cgroup/cpu.stat    # nr_periods, nr_throttled, throttled_usec
```

Runtimes choose thread counts from the number of CPUs they see. Java reads the container limit. Go does so by default since version 1.25; older versions used all cores of the machine. For Python's `os.cpu_count()`, set the number of workers yourself. Python 3.13 added the option `-X cpu_count=n`.

```real
Where: An API with a limit of 1 CPU per container on machines with 64 cores. The dashboards show 35% average CPU use, but p99 latency is 180 ms, while the median is 12 ms.
Problem: The runtime started one worker thread per core of the machine, so 64 threads. A burst used the whole 100 ms budget within a few milliseconds, and then the container was frozen until the next period.
Fix: Set the worker count to the limit, not to the machine. Put `nr_throttled / nr_periods` on the dashboard. Raise or remove the limit for latency-sensitive services, and keep the CPU request, which guarantees a share.
Problem: A batch job on the same machine made the API slow. Both had the same weight, so the scheduler treated them as equals.
Fix: Give the batch job a low `cpu.weight` (the range is 1 to 10000, the default is 100), or its own machines.
Story: Indeed saw containers that were throttled although their CPU use looked normal. They found a change in kernel 4.18 behind it. In one application, worst-case response time fell from over two seconds to 30 milliseconds after the work. | https://engineering.indeedblog.com/blog/2019/12/unthrottled-fixing-cpu-limits-in-the-cloud/
```

@@lesson Race conditions: how two correct threads give a wrong result
A **race condition** means that the result depends on the timing of threads or requests. Each thread runs correct code. Only the mixture is wrong. The introductions are in the lessons on virtual memory and scheduling in Linux and on concurrency in System Design. Here we look at the instructions.

## counter++ is three steps
A CPU adds in registers. A shared counter lives in memory. So `counter++` becomes:

```
load  r1, [counter]     copy the value from memory to a register
add   r1, 1             change the private copy
store [counter], r1     write it back
```

The registers are private to each thread. Between any two of these steps, the other thread can run. On two cores, both really run at the same time. On one core, a timer interrupt can stop a thread between them.

One bad order, starting with counter = 5:

| Step | Thread A | Thread B | A's register | B's register | Memory |
|---|---|---|---|---|---|
| 1 | load | | 5 | | 5 |
| 2 | | load | 5 | 5 | 5 |
| 3 | add | | 6 | 5 | 5 |
| 4 | store | | 6 | 5 | 6 |
| 5 | | add | 6 | 6 | 6 |
| 6 | | store | 6 | 6 | **6, not 7** |

B wrote a value computed from old data. One update disappeared. This is a **lost update**.

The dangerous window reaches from the load to the store. If the other thread stores inside it, the result is wrong:

```timeline
unit ns
Thread A: 0-1 load 5; 1-2 add; 2-3 store 6
Thread B: 1-2 load 5; 2-3 add; 3-4! store 6
```

Try it below. First press Step thread A three times and then Step thread B three times: the result is right. Reset, and alternate A, B, A, B, A, B: one update is lost. Then choose Mutex, Atomic add or Compare and swap under Fix, and try to lose an update again.

```viz race
```

## The same program, really run
Two threads, one million additions each. The correct result is 2,000,000.

```cpp
#include <cstdio>
#include <thread>
long counter = 0;
void work() { for (int i = 0; i < 1000000; i++) counter++; }
int main() {
    std::thread a(work), b(work);
    a.join(); b.join();
    std::printf("%ld\n", counter);
}
```

| Build | Three runs |
|---|---|
| `g++ -O0` | 1,222,831, then 1,137,165, then 1,161,780 |
| `g++ -O2` | 2,000,000 each time |

The second line is the dangerous one. The optimiser replaced the loop with one addition of 1,000,000, so the window became tiny. The program is still wrong. A test that passes does not show that a race is absent.

Python shows the same trap. With four threads and `counter += 1` one million times each, Python 3.14 gave 4,000,000 in every run. With a function call between the read and the write, it lost updates:

```python
import threading
counter = 0
def one(): return 1
def work():
    global counter
    for _ in range(1_000_000):
        counter = counter + one()     # read, call, write
threads = [threading.Thread(target=work) for _ in range(4)]
for t in threads: t.start()
for t in threads: t.join()
print(counter)                        # one run: 2656840, not 4000000
```

The Python lock around the interpreter (the GIL) is released between some bytecodes, for example when a function is called. So the GIL protects the interpreter, not your logic. The first version works only by accident of where the interpreter checks for a switch.

## The three shapes of a race
**1. Read-modify-write.** The counter above. Also `balance = balance - 100` and `list = list + [x]`.

**2. Check-then-act.** The check is true, and then it is not true any more:

```python
if not os.path.exists(path):     # both requests see "no file"
    create(path)                 # both create it
```

The same shape: "if the user name is free, insert it", "if the seat is empty, book it", "if the key is not in the map, put it".

**3. Publishing something half built.** One thread stores a pointer to an object before the object is complete, and another thread uses it. The lesson on memory ordering explains how this happens even when the code looks correct.

## Data race and race condition are not the same
| | Data race | Race condition |
|---|---|---|
| Meaning | Two threads access the same memory without ordering, and at least one writes | The result depends on timing |
| Level | Language rule | Program logic |
| C and C++ | Undefined behaviour: anything may happen | A normal bug |
| Java | Defined, but you may see old or unexpected values | A normal bug |
| Tool | ThreadSanitizer finds it | Only tests and thinking find it |

You can have one without the other. This code has **no** data race, because every access is locked. It still sells one seat twice:

```python
with lock: free = seats > 0        # correct alone
if free:
    with lock: seats -= 1          # correct alone, wrong together
```

```timeline
unit ms
User 1: 0-1 locked: free?; 1-4 thinks yes; 4-5 locked: minus 1
User 2: 1-2 locked: free?; 2-5 thinks yes; 5-6! locked: minus 1
```

With one seat, the result is -1. Two atomic steps in a row are not one atomic step. The lock must cover the **whole decision**, from the read on which you decide to the write.

## The fixes
| Fix | Idea | Use when |
|---|---|---|
| Do not share | Each thread has its own data, combined at the end | Always try this first |
| Immutable data | Nobody writes, so nobody can race | Configuration, messages |
| Atomic operation | The hardware does read, change and write as one step | One counter or flag |
| Lock | One thread at a time in the critical section | Several values that belong together |
| One owner | All changes go through one thread or actor | Complex state |
| Database constraint | A unique index or a conditional `UPDATE` | More than one server |

The part of the code that must not run twice at once is called the **critical section**. Keep it small, but complete.

## Thread-local data: one copy per thread
A **thread-local** variable has one name, but each thread sees its own value. So nothing is shared, and no lock is needed. Java has `ThreadLocal`, Python `threading.local()`, C++ `thread_local`. Typical contents: the current user, a transaction, a buffer to reuse.

In a thread pool, the thread lives longer than the request. This gives two traps:

- **Old values.** The next request on this thread still sees the user of the last one. Clear the value in `finally`, in Java with `remove()`.
- **Memory.** The value normally stays as long as the thread lives. With 200 workers and 1 MB each, that is 200 MB.

With `asyncio`, many tasks share one thread, so they also share its thread-local values. After an `await`, a task can read the user of another task. Use Python's `contextvars`: each new task gets its own copy of the context.

Java's virtual threads support `ThreadLocal`, but a million threads can mean a million copies. `ScopedValue`, final since Java 25, is lighter: code can read the value only during one call, and there is no `set` method.

## What this means for a design
In a system with several servers, the "memory" is a row in a database, and the "threads" are requests. The table above stays true, except that the lock must live where the data lives. When you draw an arrow "read, decide, write", ask: what if two of these run together?

```real
Where: A food delivery app that gives each new user one free delivery. The code reads `free_used`, and if it is false, creates the order and sets it to true.
Problem: Users pressed the button twice on slow phones. Both requests read `false`, and both orders were free. The logs showed two correct requests, 40 ms apart.
Fix: Make the decision one step: `UPDATE users SET free_used = true WHERE id = 7 AND free_used = false`, and continue only if one row changed. This also works with ten app servers.
Problem: A developer added a lock around the read and another around the write. Reviews saw locks and approved. The bug stayed.
Fix: In a review, do not ask "is there a lock?". Ask "which rule must always be true, and does one lock cover everything from the check to the change?".
Story: In March 2021 GitHub signed all users out. In rare cases, a background thread that reported errors still used data of one request while the server already reused the same object for the next request. A response could carry the session of another user. GitHub removed the thread and patched the server to stop sharing the object. | https://blog.github.com/security/vulnerability-research/how-we-found-and-fixed-a-rare-race-condition-in-our-session-handling/
```
@@lesson Locks from the bottom: atomics, spinlocks, futex and mutex
A **lock** (also **mutex**, from "mutual exclusion") lets one thread at a time into a critical section. But a lock is itself a variable in memory. Two threads could both read "free" and both write "taken". So how can a lock be built? The hardware must help first.

## Layer 1: atomic instructions
An **atomic** operation happens completely or not at all, and no other core can see a middle state. On modern CPUs, the core takes the 64-byte cache line that holds the variable into its own cache in exclusive state, does the read, change and write, and does not give the line away in between. (The lesson "Cache coherence: MSI, MESI, MOESI and MESIF" in CPU Caches and Memory shows these states.)

| Instruction | What it does as one step | x86-64 | ARM64 |
|---|---|---|---|
| Exchange | Write a new value, return the old one | `xchg` | `swp` |
| Fetch-add | Add, return the old value | `lock xadd` | `ldadd` |
| **Compare-and-swap (CAS)** | If the value is X, write Y. Say if it worked | `lock cmpxchg` | `cas` |
| Load-linked, store-conditional (LL/SC) | Load and watch the address. The store fails if somebody touched it | none | `ldxr`, `stxr` |

ARM had only the LL/SC pair at first, and added the single instructions in version 8.1. LL/SC can fail without a real conflict, for example after an interrupt, so it always sits in a loop. This is why C++ has `compare_exchange_weak`, which may fail for no visible reason, and `compare_exchange_strong`, which hides that.

CAS is the most general one. With it you can build any update: read the old value, compute the new one, and try to swap. If somebody was faster, try again.

## Layer 2: the spinlock
The simplest lock tries again and again until it wins.

```cpp
#include <atomic>
class SpinLock {
    std::atomic<bool> taken{false};
public:
    void lock() {
        while (taken.exchange(true, std::memory_order_acquire))   // got "true": somebody has it
            while (taken.load(std::memory_order_relaxed)) { }     // wait by reading only
    }
    void unlock() { taken.store(false, std::memory_order_release); }
};
```

The inner loop only reads. A waiting core then keeps a shared copy of the line and creates no traffic until the lock changes.

A spinlock is good when the wait is shorter than a sleep and a wake-up (a few microseconds), and when the owner cannot be stopped. That is true inside the kernel. In a normal program it is usually wrong: the owner may lose its core for several milliseconds, and all others burn CPU for that time. With more threads than cores, they may even take the core the owner needs.

## Layer 3: sleep in the kernel with a futex
A good lock does two things: it is very cheap when nobody else wants it, and it sleeps when it must wait. On Linux, the **futex** (fast user-space mutex) system call makes that possible. The lock is a normal integer in user memory. The kernel is asked only when there is somebody to put to sleep or to wake.

- `FUTEX_WAIT(address, expected)`: "put me to sleep, but only if the value at this address is still `expected`".
- `FUTEX_WAKE(address, n)`: "wake up to n threads that sleep on this address".

The integer has three states: **0** free, **1** taken with nobody waiting, **2** taken and somebody may be waiting. 

```graph
node 0 free 0 0
node 1 taken 1 0
node 2 waiters 2 0
0 free -> 1 taken: lock
1 taken -> 0 free: unlock
1 taken -> 2 waiters: second thread
```

From state 2, unlock also goes back to 0, and it wakes one sleeper. This small mutex works. It was tested with four threads:

```cpp
#include <atomic>
#include <linux/futex.h>
#include <sys/syscall.h>
#include <unistd.h>
class Mutex {
    std::atomic<int> state{0};
    void futex(int op, int value) {
        syscall(SYS_futex, reinterpret_cast<int*>(&state), op, value, nullptr, nullptr, 0);
    }
public:
    void lock() {
        int seen = 0;
        if (state.compare_exchange_strong(seen, 1)) return;     // fast path: 0 -> 1
        if (seen != 2) seen = state.exchange(2);                // announce a waiter
        while (seen != 0) {
            futex(FUTEX_WAIT_PRIVATE, 2);                       // sleep if still 2
            seen = state.exchange(2);                           // awake: try to take it
        }
    }
    void unlock() {
        if (state.exchange(0) == 2) futex(FUTEX_WAKE_PRIVATE, 1);
    }
};
```

**The fast path (no competition).** `lock()` changes 0 to 1 with one CAS. `unlock()` changes 1 to 0 with one exchange. No system call. In a test with one thread, lock, one addition and unlock took about 15 ns with this class and 17 ns with `std::mutex`.

**The slow path (somebody has it).**

```seq
Thread A -> Lock word: CAS 0 to 1, success
Thread B -> Lock word: CAS fails, it reads 1
Thread B -> Lock word: exchange to 2, waiter exists
Thread B -> Kernel: FUTEX_WAIT, expected 2
note: The kernel checks: the word is still 2, so B sleeps
Thread A -> Lock word: exchange to 0, the old value was 2
Thread A -> Kernel: FUTEX_WAKE, 1 thread
Kernel --> Thread B: wakes up, joins the run queue
Thread B -> Lock word: exchange to 2, the old value was 0: it has the lock
```

Why does the kernel compare the value again? Without this check, A could unlock after B decided to sleep and before B sleeps. A's wake-up would find nobody, and B would sleep forever. This bug is called a **lost wake-up**. With the check, the word is 0 by then, the kernel refuses to sleep, and B tries again.

This is not only theory. In the deadlock test in the lesson on finding bugs, the debugger shows a thread of a normal C++ program inside `futex_wait` with `expected=2`. Windows has a similar tool (`WaitOnAddress`), and macOS uses its own.

Real mutexes add one more idea: **spin for a short time first, then sleep**. If the owner finishes within a microsecond, the two context switches are saved.

## What it costs, measured
Eight million operations in total, split between the threads. Time per operation from start to end, on the same laptop:

| Threads | Atomic add on one variable | Mutex around an add | One counter per thread |
|---|---|---|---|
| 1 | 7 ns | 19 ns | 7 ns |
| 2 | 25 ns | 83 ns | 4 ns |
| 4 | 36 ns | 66 ns | 4 ns |
| 8 | 46 ns | 90 ns | 2 ns |

Read the columns downward. With a shared variable, **more threads make the whole work slower**, because the cache line travels between the cores for every operation. Only the last column gets faster. A lock is cheap. Competition for a lock is expensive.

## Kinds of locks
| Kind | Behaviour | Choose when |
|---|---|---|
| Plain mutex | One owner. Locking twice from the same thread hangs or is an error | The default |
| **Recursive** (reentrant) | The owner may lock again, and a counter goes up. It must unlock as often | Old code where locked methods call each other |
| **Read-write** | Many readers together, or one writer alone | Reads are long and far more frequent than writes |
| Spinlock | Waits by looping | Kernel, very short sections, never sleeps inside |
| Try-lock, timed lock | Gives up at once or after a time | To avoid deadlocks, or when there is other work |
| Fair lock (FIFO) | Longest waiter goes first | Somebody starves with the normal lock |

**Read-write locks are often a disappointment.** Every reader must still change the shared reader count, so the cache line travels just like with a mutex. For a critical section of 50 ns, a plain mutex is usually as fast or faster. They pay off when the readers hold the lock for a long time. Also decide who goes first: if readers always may enter, a writer can wait forever.

**Fairness costs throughput.** Most locks let a running thread take a free lock before a sleeping thread that waited longer. This is called **barging**. It is fast, because the running thread needs no wake-up. A fair lock hands the lock to the sleeper, and everybody waits for that wake-up each time.

| | Default lock | Recursive? | Notes |
|---|---|---|---|
| Python | `threading.Lock` | No, `RLock` is | Use `with lock:` |
| Java | `synchronized`, `ReentrantLock` | Both yes | `ReentrantLock` adds timeouts, fairness, several conditions |
| C++ | `std::mutex` | No, `std::recursive_mutex` is | Use `std::lock_guard` or `std::scoped_lock` |
| Go | `sync.Mutex` | No | Switches to a fair mode when a waiter waits over 1 ms |

## Rules for daily work
- Release the lock on every path. Use `with`, `try/finally` or a guard object, never a bare `lock()` and `unlock()` around code that can throw.
- Never do I/O, call a remote service or run unknown callbacks while holding a lock.
- One lock protects a **rule**, not a line. Write the rule in a comment: "`lock` protects `items` and `total`; `total` is the sum of `items`".

## What this means for a design
A lock turns parallel work into a line. If a request holds one global lock for 2 ms, the whole server cannot do more than 500 of these per second, with any number of cores. In an interview, look for the thing that all requests must touch one after the other: a counter, a hot row, a single queue. It sets the limit.

```real
Where: A pricing service keeps its price table in memory. Each request reads about 20 prices. A mutex protects the table, and a background job replaces prices every 10 seconds.
Problem: On the new 32-core machines the service was slower than on 8 cores. The profiler showed that most of the CPU time was inside `lock` and `unlock`.
Fix: Build the new table completely, then replace one atomic pointer. Readers load the pointer once and need no lock at all. The old table is freed when the last reader is finished (automatic in Java, Go and Python, `std::shared_ptr` or similar in C++).
Problem: A developer logged to a file inside the critical section. On most days nobody noticed. When the disk was slow, each log line held the lock for 30 ms, and all request threads queued behind it.
Fix: Copy what you need while holding the lock, release it, and then log. Measure how long locks are held, not only how often they are taken.
```

@@lesson Waiting for a condition: condition variable, semaphore, latch and barrier
A mutex answers "may I enter?". Often a thread has another question: "is there something to do yet?". A consumer waits for an item. The main thread waits until all workers are finished. Checking in a loop (**polling**) wastes CPU or reacts late. The tools in this lesson let a thread sleep until something becomes true.

## Condition variable
A **condition variable** is a waiting room that belongs to a mutex. It has three operations:

- `wait`: release the mutex **and** go to sleep as one atomic step. After waking up, take the mutex again before returning.
- `notify_one`: wake one waiting thread, if there is one.
- `notify_all`: wake all of them.

It stores nothing. A notification that arrives when nobody waits is gone. So the condition itself must be ordinary data, protected by the mutex.

```python
with cond:                      # 1. lock
    while not queue:            # 2. check the data, in a loop
        cond.wait()             # 3. unlock + sleep, later lock again
    item = queue.popleft()      # 4. true now, and we hold the lock
```

One full pass, with an empty queue at the start:

```seq
Consumer -> Mutex: lock
note: The consumer sees an empty queue
Consumer -> Condition: wait, this releases the mutex
Producer -> Mutex: lock
note: The producer adds item 7
Producer -> Condition: notify_one
Producer -> Mutex: unlock
Condition --> Consumer: awake
Consumer -> Mutex: lock again
note: The consumer checks again, finds item 7 and takes it
```

## Why a loop and never an if
Three reasons, and each is enough alone:

1. **Spurious wake-up.** The specifications of POSIX, Java and C++ allow `wait` to return without any notification. This keeps implementations fast.
2. **A stolen condition.** Consumer 1 is notified. Before it gets the mutex, consumer 2 arrives, locks and takes the item. Consumer 1 now finds an empty queue.
3. **The wrong wake-up.** With `notify_all`, ten threads wake up for one item. Nine must go back to sleep.

## The lost wake-up
```python
# WRONG: the change and the check are not protected by the same lock
if not ready:        # consumer checks: False
                     # producer runs here: ready = True, notify (nobody waits)
    cond.wait()      # consumer sleeps, and no other notification will come
```

The rule: **change the condition while holding the mutex, and check it while holding the same mutex**. Then the producer cannot run between the check and the sleep, because `wait` releases the mutex only when the thread is already registered as waiting.

`notify_one` or `notify_all`? Use one when any waiter can do the job and only one can. Use all when waiters wait for different things, or when the change helps many. If you are unsure, `notify_all` is correct but slower.

## Monitor
A **monitor** is an object whose methods run under one lock, together with its condition variables. In Java every object can be one: `synchronized` is the lock, and `wait()`, `notify()`, `notifyAll()` are the waiting room. The bounded queue in the lesson on classic problems is a monitor.

## Semaphore
A **semaphore** is a counter of permits. `acquire` takes one, or waits if there are none. `release` gives one back.

```cells
3 permits, start: *free, *free, *free
After A and B acquire: A, B, *free
C acquires, D must wait: A, B, C
A releases, D continues: D, B, C
```

| | Mutex | Semaphore |
|---|---|---|
| Meaning | "This data is mine now" | "There are N places" or "something happened" |
| Owner | The thread that locked it must unlock it | None: any thread may release |
| Count | 1 | N |
| Typical use | Protect data | Limit calls to a service to 20 at a time; signal from one thread to another |

A semaphore with one permit looks like a mutex, but it has no owner. So nobody can detect that the wrong thread released it, and priority inheritance (see the lesson on deadlocks) cannot work.

**A common bug**: the code acquires, then an exception skips the release. One permit is lost each time. After N errors, everything waits forever, and the CPU is idle. Put the release into `finally`.

## Latch and barrier
| | Latch | Barrier |
|---|---|---|
| Question | "Have these N things finished?" | "Has everybody reached this line?" |
| Who waits | Others, for the workers | The workers, for each other |
| Reusable | No, it stays open | Yes, for the next round |
| Example | Start serving when 3 caches are loaded | Each step of a simulation or a parallel training job |
| Python | `Event`, or join the threads | `threading.Barrier` |
| Java | `CountDownLatch` | `CyclicBarrier`, `Phaser` |
| C++20 | `std::latch` | `std::barrier` |

```timeline
unit s
Worker 1: 0-3 step 1; 3-5 waits; 5-9 step 2
Worker 2: 0-5 step 1; 5-7 step 2; 7-9 waits
Worker 3: 0-2 step 1; 2-5 waits; 5-8 step 2; 8-9 waits
```

The barrier at 5 s and at 9 s costs waiting time: every round is as slow as its slowest worker. This is the same effect as in a request that calls 20 services and waits for all of them.

## Which tool for which sentence
| You say | Tool |
|---|---|
| "Only one at a time may change this" | Mutex |
| "Wait until the queue is not empty" | Condition variable, or a ready blocking queue |
| "At most 20 at the same time" | Semaphore |
| "Continue when all 3 are finished" | Latch, `join`, `gather` |
| "Everybody waits for everybody, again and again" | Barrier |
| "Tell a thread to stop" | A flag that is safe to share: `Event`, `volatile boolean`, `std::atomic<bool>` |

```real
Where: A report service that may send at most 10 queries at the same time to an old database. A semaphore with 10 permits guards the calls.
Problem: After two days the service stopped answering, with 0% CPU. Queries that ended with a timeout error left the function before `release()`. Each one took a permit with it, and after ten errors none were left.
Fix: `with semaphore:` in Python, `try/finally` in Java, a guard object in C++. Export the number of free permits as a metric, because a slow decline over days is easy to see.
Problem: A worker used `if` instead of `while` around `wait()`. It passed all tests. In production, with several consumers, it crashed about once a week with "pop from an empty queue".
Fix: Always loop, or use the form that contains the loop: `cond.wait_for(lambda: queue)` in Python, `cv.wait(lock, [&]{ return !queue.empty(); })` in C++. Better still, use the blocking queue of the standard library.
```

@@lesson Memory ordering: why another thread can see your writes in the wrong order
Look at this program. Both variables start at 0. Can both threads read 0?

| Thread 1 | Thread 2 |
|---|---|
| `x = 1` | `y = 1` |
| `r1 = y` | `r2 = x` |

In every order you can write down, one of the two stores comes first, so at least one thread should read 1. This test ran 200,000 times on a normal Intel laptop, in C++:

| Ordering used for the accesses | Both read 0 |
|---|---|
| `memory_order_relaxed` | 487 times |
| `release` stores and `acquire` loads | 1,444 times |
| `memory_order_seq_cst` (the default) | 0 times |

So it happens. The counts vary from run to run; the zero in the last line is a guarantee. This lesson explains why, and what the words mean.

## Who changes the order
1. **The compiler.** It may reorder, combine or remove memory accesses if a single thread cannot notice. A loop `while (!stop) {}` can become "read `stop` once, then loop forever".
2. **The CPU.** A store first goes into a small private queue, the **store buffer**, and reaches the cache later. The next load does not wait for it.

```seq
Core 1 -> Store buffer 1: x = 1
Core 2 -> Store buffer 2: y = 1
Core 1 -> Cache: load y, gets 0
Core 2 -> Cache: load x, gets 0
Store buffer 1 -> Cache: x = 1 arrives, too late
Store buffer 2 -> Cache: y = 1 arrives, too late
```

Each core sees its own store at once, because it looks into its own buffer. The other core does not. The caches themselves are coherent. The delay is in front of them. The hardware side is in the lesson "False sharing, store buffers and why memory barriers exist" in CPU Caches and Memory. Here we look at the rules that your code can rely on.

| | x86-64 | ARM64 (phones, Apple silicon, AWS Graviton) |
|---|---|---|
| Load after load | Kept in order | May be reordered |
| Store after store | Kept in order | May be reordered |
| Load, then store | Kept in order | May be reordered |
| **Store, then load** of another address | **May be reordered** | May be reordered |

This difference has a practical result: a program with a missing barrier can work for years on Intel servers and fail after a move to cheaper ARM servers. The compiler can break it on both.

## Happens-before: the only rule you need
Do not reason about buffers. Languages define a relation called **happens-before**. If A happens-before B, then B sees everything A wrote. If there is no such relation between a write and another access in a different thread, you have a data race.

You get it from:

- Order inside one thread.
- **Unlock** of a mutex, before the next **lock** of the same mutex.
- **Write** of a volatile (Java) or atomic variable, before a **read** that sees this value. In C++ this is not true for `memory_order_relaxed`.
- Starting a thread, before everything in that thread. Everything in a thread, before a successful `join` on it.
- Putting an item in a concurrent queue, before taking it out.

It is transitive. This is the useful part: one synchronised variable carries all earlier normal writes with it.

```seq
Thread 1 -> Memory: data = 42, a plain write
Thread 1 -> Memory: ready = true, release
Memory --> Thread 2: ready is true, acquire
Memory --> Thread 2: data is 42, guaranteed
```

## Acquire, release and the rest
| Ordering in C++ | Promise | Typical use |
|---|---|---|
| `relaxed` | The operation is atomic. No order for anything else | A statistics counter |
| `release` (store) | Everything before stays before it | Publish data, unlock |
| `acquire` (load) | Everything after stays after it | Read published data, lock |
| `acq_rel` | Both, for read-modify-write | Reference count reaching zero |
| `seq_cst` | Also one single order of all such operations | The default. Start here |

Think of a room: acquire is the door in, release is the door out. Work may move into the room, but not out of it. A `release` store followed by an `acquire` load of another variable can still swap, as the second line of the test shows. That is why some algorithms need `seq_cst`.

On x86, a release store and an acquire load are normal `mov` instructions. Only a `seq_cst` store needs a costly instruction. On ARM there are special instructions for all of them.

## The correct message pattern in three languages
```python
import threading
ready = threading.Event()
data = None
def producer():
    global data
    data = 42
    ready.set()          # everything before is visible after wait()
def consumer():
    ready.wait()
    print(data)          # 42
threading.Thread(target=consumer).start()
producer()
```

```java
class Message {
    private int data;                  // plain field
    private volatile boolean ready;    // the synchronised one
    void produce() { data = 42; ready = true; }
    void consume() {
        while (!ready) Thread.onSpinWait();
        System.out.println(data);      // 42, guaranteed
    }
}
```

```cpp
#include <atomic>
#include <cstdio>
#include <thread>
int data = 0;                          // plain variable
std::atomic<bool> ready{false};
int main() {
    std::thread consumer([] {
        while (!ready.load(std::memory_order_acquire)) std::this_thread::yield();
        std::printf("%d\n", data);     // 42, guaranteed
    });
    data = 42;
    ready.store(true, std::memory_order_release);
    consumer.join();
}
```

## volatile means different things
| | Java `volatile` | C and C++ `volatile` |
|---|---|---|
| Other threads see the write | Yes | **No promise** |
| Orders other writes | Yes | No |
| `x++` is atomic | **No** | No |
| Made for | Flags and publishing between threads | Hardware registers, signal handlers |
| Use for threads | Yes, or `AtomicInteger` for counting | Never. Use `std::atomic` |

An interview favourite: "Is `volatile int count; count++` safe in Java?" No. The read is fresh and the write is visible, but another thread can write between them.

## Double-checked locking
Goal: create an object once, on first use, without taking a lock each time.

```java
class Config {
    private static volatile Config instance;       // volatile is required
    static Config get() {
        Config c = instance;                       // first check, no lock
        if (c == null) {
            synchronized (Config.class) {
                c = instance;                      // second check, with lock
                if (c == null) instance = c = new Config();
            }
        }
        return c;
    }
}
```

Without `volatile`, the line `instance = new Config()` is three steps: get memory, run the constructor, store the pointer. The last two may be seen in the other order. Another thread then sees a pointer that is not null, skips the lock and uses an object with empty fields.

You rarely need this pattern. C++ guarantees that a local `static` variable is initialised once. Java loads a class once, so a nested holder class is enough. Python runs a module once. The lesson on classic problems, part 2, has the code.

## What this means for a design
You will not write barriers in a system design interview, but the same idea appears at a larger scale: "the order row is visible, but the event about it arrived first". Between machines, happens-before comes from message order, versions and transactions. The question is the same: which write carries the promise that all earlier writes are visible?

```real
Where: A trading dashboard in C++. One thread receives prices and sets a plain `bool ready`, another draws them. It ran for three years on Intel servers.
Problem: After a compiler update, the drawing thread hung. With optimisation, the compiler read the plain `bool` once, kept it in a register and looped forever. The code always had a data race, and the old compiler happened to be kind.
Fix: `std::atomic<bool>`. Then run the tests with ThreadSanitizer, which reports the missing order even when the result is right by luck.
Problem: The company moved services to ARM machines to save money. One home-made lock-free queue delivered half-filled messages about once in ten million, because it used `relaxed` where `release` was needed.
Fix: Replace it with a tested library or a mutex. If it must stay, use the default `seq_cst`, and run stress tests on ARM hardware before the move.
```
@@lesson Lock-free code: CAS loops, the ABA problem and sharded counters
With a lock, a thread that is stopped inside the critical section stops everybody else. **Lock-free** code gives another promise: at any time, at least one thread makes progress, even if some threads are paused. It is built from atomic instructions, mostly compare-and-swap (CAS).

## The CAS loop
Example: sell a ticket only while some are left. "If more than zero, subtract one" must be one step, but no single instruction does that. So: read, compute, and swap only if nothing changed.

```java
import java.util.concurrent.atomic.AtomicInteger;
class Tickets {
    private final AtomicInteger left = new AtomicInteger(100);
    boolean sell() {
        int seen = left.get();
        while (seen > 0) {
            if (left.compareAndSet(seen, seen - 1)) return true;  // nobody was faster
            seen = left.get();                                    // changed: look again
        }
        return false;                                             // sold out
    }
}
```

```cpp
#include <atomic>
class Tickets {
    std::atomic<int> left{100};
public:
    bool sell() {
        int seen = left.load();
        while (seen > 0)
            if (left.compare_exchange_weak(seen, seen - 1))   // on failure, seen = current value
                return true;
        return false;
    }
    int remaining() const { return left.load(); }
};
```

```go
package main

import "sync/atomic"

type Tickets struct{ left atomic.Int32 }

func (t *Tickets) Sell() bool {
	for {
		seen := t.left.Load()
		if seen <= 0 {
			return false
		}
		if t.left.CompareAndSwap(seen, seen-1) {
			return true
		}
	}
}
```

A trace with one ticket left and two buyers:

| Step | Buyer A | Buyer B | left |
|---|---|---|---|
| 1 | reads 1 | | 1 |
| 2 | | reads 1 | 1 |
| 3 | CAS(1, 0) works: sold | | 0 |
| 4 | | CAS(1, 0) fails, reads 0 | 0 |
| 5 | | returns "sold out" | 0 |

This is the same idea as optimistic locking in a database: `UPDATE ... WHERE version = 7`, and retry if no row changed.

**The slow case.** If 32 threads try together, one wins and 31 did useless work. A retry costs a trip of the cache line between cores. Under heavy competition, a CAS loop burns CPU, while a mutex puts the losers to sleep.

## The ABA problem
CAS asks "is the value the same?", not "did nothing happen?". Here is a stack made of linked nodes, where `top` points to the first node. To pop, a thread reads `top` = A and A's next node = B, and then does CAS(top, A, B).

```cells
Start, top on the left: *A, B, C
Thread 1 reads top = A, next = B, then it is paused: *A, B, C
Thread 2 pops A, pops B, frees B, pushes A again: *A, C
Thread 1 continues, CAS from A to B succeeds: *B (freed memory), ?
```

The top is A again, so the CAS works, although the world changed. The stack now points to freed memory.

| Solution | Idea |
|---|---|
| Garbage collection | A node cannot be reused while somebody has a reference. This removes the usual form in Java and Go when you allocate a new node for each push |
| Version counter | Swap pointer and counter together with a double-width CAS: (A, 1) is not (A, 3). In Java: `AtomicStampedReference` |
| **Hazard pointers** | Each thread publishes "I am using node A". A node on any such list is not freed yet |
| **Epochs** | Threads announce when they enter and leave. Memory removed in epoch 5 is freed when all threads have passed it |
| RCU | The Linux kernel version: readers pay almost nothing, writers copy, swap a pointer and wait until old readers are done |

The hard part of lock-free structures is not the CAS. It is knowing **when memory may be freed**.

## Progress guarantees
| Term | Promise |
|---|---|
| Blocking | A paused lock owner can stop all others |
| Obstruction-free | A thread finishes if it runs alone long enough |
| Lock-free | Somebody always makes progress, but one thread may retry for long |
| Wait-free | Every thread finishes in a limited number of steps. `fetch_add` on x86 is an example |

## Sharded counters: avoid the fight
A page view counter is written by all threads and read once per second. Let each thread, or each core, have its own counter, and add them up when reading.

```cpp
#include <atomic>
#include <functional>
#include <thread>
class ShardedCounter {
    static constexpr int N = 16;
    struct alignas(64) Slot { std::atomic<long> value{0}; };   // one cache line each
    Slot slots[N];
public:
    void add(long n) {
        auto i = std::hash<std::thread::id>{}(std::this_thread::get_id()) % N;
        slots[i].value.fetch_add(n, std::memory_order_relaxed);
    }
    long sum() const {
        long s = 0;
        for (auto& x : slots) s += x.value.load(std::memory_order_relaxed);
        return s;
    }
};
```

```bars
1 shared atomic, 8 threads: 46 ns per add
1 counter per thread, 8 threads: 2 ns per add
```

The second bar was measured with a fixed slot for each thread. The class above picks a slot by hash, so two threads can meet in one slot, and the gain is then smaller.

The `alignas(64)` matters. Without it, eight counters share one cache line, and the cores fight for the line although they use different variables. This is **false sharing**; CPU Caches and Memory measures it. Java offers this counter ready-made as `LongAdder`.

The price: the sum is not a snapshot of one instant. For a metric this is fine. For "stop at 100" it is not.

The same trick works in a database. One row `likes = likes + 1` for a famous post makes all writers queue for one row lock. If a transaction holds the row for 5 ms, the limit is 200 likes per second. With 20 rows for the post and a random choice, the limit is about 4,000 per second, and a read adds 20 rows.

## When lock-free is not worth it
- The critical section is short and there is little competition. A mutex costs about 20 ns.
- Several values must change together.
- You would have to write it yourself. Use the tested ones: `ConcurrentHashMap` and `ConcurrentLinkedQueue` in Java, `atomic` counters everywhere, a library such as Folly or `moodycamel::ConcurrentQueue` in C++.

Good reasons for it: a counter or flag, a read-mostly pointer, a signal handler or an audio thread that must never wait for a lock.

> In an interview, say it in this order: do not share, then a mutex, then a finer lock or shards, then lock-free from a library. Measuring comes before each step.

```real
Where: An advertising service that counts every view per campaign. Ten large campaigns get 80% of all views. The counters are `AtomicLong` objects in a map.
Problem: CPU use rose with the traffic, but throughput stopped growing at 12 cores. The profiler pointed to `getAndIncrement` on a few objects. Many cores wanted the same ten cache lines.
Fix: `LongAdder` instead of `AtomicLong` for these counters. It splits the value when it notices competition, and adds the parts on read, once per second for the export.
Problem: The daily budget check used the same counter: "stop when 1,000,000 views are reached". With a sharded counter it stopped a little too late, and the campaign got free views.
Fix: Separate the two needs. Use shards for statistics. For the limit, give each server a block of, say, 1,000 views from one exact counter in the database, and ask for the next block when it is used up.
```

@@lesson When locks go wrong: deadlock, livelock, starvation, convoys and priority inversion
All five problems look the same from outside: the system is slow or silent, and nothing is broken. The CPU use tells them apart.

## Deadlock
A **deadlock** is a circle of threads, each waiting for something the next one holds. Nobody can move, forever. The lesson on concurrency in System Design has the picture with two transfers. It needs four conditions **at the same time**:

| Condition | Meaning | How to break it |
|---|---|---|
| Mutual exclusion | A resource has one owner | Share read-only data, copy it |
| Hold and wait | Keep one, wait for another | Take all at once, or none |
| No preemption | Nobody can take it away | Timeouts, `tryLock` and give back |
| Circular wait | A waits for B, B waits for A | **One fixed order for all locks** |

The classic example is a money transfer that locks the sender first. Transfer 1 goes from account 1 to 2, transfer 2 from 2 to 1.

```python
import threading
class Account:
    def __init__(self, id, balance):
        self.id, self.balance, self.lock = id, balance, threading.Lock()

def transfer(a, b, amount):
    first, second = sorted((a, b), key=lambda x: x.id)   # one order for everybody
    with first.lock, second.lock:
        if a.balance < amount: return False
        a.balance -= amount
        b.balance += amount
        return True
```

```java
class Account {
    final long id; private long balance;
    Account(long id, long balance) { this.id = id; this.balance = balance; }

    static boolean transfer(Account a, Account b, long amount) {
        if (a == b) return true;
        Account first = a.id < b.id ? a : b, second = first == a ? b : a;
        synchronized (first) {
            synchronized (second) {
                if (a.balance < amount) return false;
                a.balance -= amount;
                b.balance += amount;
                return true;
            }
        }
    }
}
```

```cpp
#include <mutex>
struct Account { long id; long balance; std::mutex m; };

bool transfer(Account& a, Account& b, long amount) {
    if (&a == &b) return true;
    std::scoped_lock both(a.m, b.m);     // locks both without a deadlock
    if (a.balance < amount) return false;
    a.balance -= amount;
    b.balance += amount;
    return true;
}
```

In Python, `transfer(a, a, 10)` would lock the same lock twice and hang, because `Lock` is not reentrant. Add the same check there. This question comes often as a follow-up.

**Hidden circles.** Real deadlocks rarely have two locks in one function. Look for these:

- A callback or listener is called while a lock is held, and it calls back into the object.
- A task in a thread pool waits for another task of the same full pool (see the lesson on thread pools).
- Every request holds one database connection and asks the pool for a second one.
- A process waits for its child, while the child waits because nobody reads its full output pipe.

**How to find it.** The threads are asleep, CPU use is near 0%, and the state does not change. A dump of all stacks shows it. Java prints "Found one Java-level deadlock" in `jstack`. Databases check for circles and cancel one transaction. PostgreSQL starts this check after waiting one second (`deadlock_timeout`). The inside of that check is in the lesson "Locks, deadlock detection and serializable, from the inside" in Storage Engines.

**Timeouts** do not prevent a deadlock. They turn "forever" into "an error after 2 seconds". Use them as a second line behind a fixed order.

## Livelock
In a **livelock**, the threads are busy but make no progress. Two people meet in a corridor, both step aside in the same direction, again and again.

```timeline
unit ms
Thread 1: 0-2 locks A; 2-4 B is busy; 4-5 gives A back; 5-7 locks A; 7-9 B is busy; 9-10 gives A back
Thread 2: 0-2 locks B; 2-4 A is busy; 4-5 gives B back; 5-7 locks B; 7-9 A is busy; 9-10 gives B back
```

The usual cause is `tryLock` with an immediate retry. In distributed systems it is the retry storm: all clients fail together, wait the same time and fail together again. The fix is the same: wait a **random** time that grows with each attempt.

## Starvation
**Starvation** means that one thread never gets its turn, while others do. A writer waits behind an endless stream of readers. A low-priority job never runs. Small jobs wait behind huge ones in one queue. Fixes: fair locks, writer preference, ageing (priority grows with waiting time), and separate queues for separate kinds of work.

## Lock convoy
A **convoy** forms when a lock is needed often and held for a moment. One owner is descheduled, 50 threads queue up. From then on, each release wakes a sleeping thread. The wake-up takes 5 µs, the work takes 0.5 µs. The line never disappears, although the lock would be nearly free without it.

You see many context switches, low CPU use and low throughput. Locks that allow barging reduce it. The real fix is to need the lock less often: collect 100 items locally, and lock once.

## Priority inversion
A **low**-priority thread holds a lock that a **high**-priority thread needs. That alone is normal and short. But a **medium** thread, which needs no lock at all, pushes the low one off the CPU. So the high one waits for the medium one.

```timeline
unit ms
Low: 0-2 takes the lock; 2-14! holds it, not running; 14-15 releases
Medium: 2-14 long computation
High: 3-15! waits for the lock; 15-17 runs
```

The cure is **priority inheritance**: while High waits, Low temporarily gets High's priority, finishes and releases the lock. On Linux, a `pthread` mutex can be created with `PTHREAD_PRIO_INHERIT`.

You meet the same shape without real-time threads. In a container, a thread that holds a lock is throttled for 90 ms, and everyone waits for it. In a database, a slow report holds a row that checkout needs.

## Tell them apart
| | CPU use | Progress | Typical sign |
|---|---|---|---|
| Deadlock | Near 0% | None, forever | The same stacks in two dumps, `lock` at the top |
| Livelock | High | None | Many retries in the log |
| Starvation | Normal | Others progress | Very high maximum latency for one kind of work |
| Convoy | Low | Slow | Very many context switches |
| Priority inversion | Normal | Stops at times | The important task misses its deadline |

```real
Where: The order service of a furniture shop. Each order updates the stock rows of all its articles in one transaction, in the order in which the customer added them to the cart.
Problem: On busy days, some orders failed with "deadlock detected". One customer bought a chair and a table, another bought a table and a chair. Each transaction held one row and wanted the other.
Fix: Sort the articles by ID before updating. The error disappeared for this path. A retry of the whole transaction stays in place, because other code can still create a circle.
Problem: The first fix was only a retry without a pause. Under load, the same transactions met again at once, and the database was busy with cancelled work.
Fix: At most 3 attempts, with a random and growing wait of 20 to 200 ms, and a counter for retries on the dashboard.
Story: In 1997 the Mars Pathfinder spacecraft kept resetting itself on Mars. A low-priority weather task held a mutex that the high-priority bus task needed, while a medium-priority communications task ran for long. A watchdog saw the missed deadline and reset the system. Engineers reproduced it on a copy on Earth and switched on priority inheritance by uploading a short program. | https://www.cs.cornell.edu/courses/cs614/1999sp/papers/pathfinder.html
```
@@lesson Classic problems 1: bounded queue, readers and writers, dining philosophers
These three problems are old because each one is a model of something real. Every program here was run with several threads and thousands of operations, and the result was checked.

## Producer and consumer with a bounded queue
Producers create items, consumers process them, and a queue with a **limit** sits between them. The limit is the important part. Without it, a fast producer fills the memory. With it, the producer must wait, and this pressure travels back to the source (**backpressure**).

Two different things can be waited for, so there are two conditions on **one** mutex: "not full" for producers and "not empty" for consumers.

```python
import threading
from collections import deque
class BoundedQueue:
    def __init__(self, capacity):
        self.items, self.capacity = deque(), capacity
        lock = threading.Lock()
        self.not_full = threading.Condition(lock)
        self.not_empty = threading.Condition(lock)      # same lock, two waiting rooms

    def put(self, item):
        with self.not_full:
            while len(self.items) == self.capacity:
                self.not_full.wait()
            self.items.append(item)
            self.not_empty.notify()

    def take(self):
        with self.not_empty:
            while not self.items:
                self.not_empty.wait()
            item = self.items.popleft()
            self.not_full.notify()
            return item
```

```java
import java.util.ArrayDeque;
import java.util.concurrent.locks.Condition;
import java.util.concurrent.locks.ReentrantLock;
class BoundedQueue<T> {
    private final ArrayDeque<T> items = new ArrayDeque<>();
    private final int capacity;
    private final ReentrantLock lock = new ReentrantLock();
    private final Condition notFull = lock.newCondition();
    private final Condition notEmpty = lock.newCondition();
    BoundedQueue(int capacity) { this.capacity = capacity; }

    void put(T item) throws InterruptedException {
        lock.lockInterruptibly();
        try {
            while (items.size() == capacity) notFull.await();
            items.addLast(item);
            notEmpty.signal();
        } finally { lock.unlock(); }
    }
    T take() throws InterruptedException {
        lock.lockInterruptibly();
        try {
            while (items.isEmpty()) notEmpty.await();
            T item = items.removeFirst();
            notFull.signal();
            return item;
        } finally { lock.unlock(); }
    }
}
```

```cpp
#include <condition_variable>
#include <cstddef>
#include <deque>
#include <mutex>
#include <utility>
template <class T> class BoundedQueue {
    std::deque<T> items;
    const std::size_t capacity;
    std::mutex m;
    std::condition_variable notFull, notEmpty;
public:
    explicit BoundedQueue(std::size_t c) : capacity(c) {}
    void put(T item) {
        std::unique_lock lock(m);
        notFull.wait(lock, [&] { return items.size() < capacity; });   // loops inside
        items.push_back(std::move(item));
        lock.unlock();                 // so the woken thread finds the mutex free
        notEmpty.notify_one();
    }
    T take() {
        std::unique_lock lock(m);
        notEmpty.wait(lock, [&] { return !items.empty(); });
        T item = std::move(items.front());
        items.pop_front();
        lock.unlock();
        notFull.notify_one();
        return item;
    }
};
```

A trace with capacity 2, one fast producer P and one consumer C:

| Step | Action | Queue | Who sleeps |
|---|---|---|---|
| 1 | P puts 1, then 2 | 1, 2 | nobody |
| 2 | P wants to put 3: full | 1, 2 | P on "not full" |
| 3 | C takes 1, signals "not full" | 2 | nobody, P is awake |
| 4 | P gets the lock, checks again, puts 3 | 2, 3 | nobody |

```seq
Producer -> Queue: put 3, but the queue is full
note: The producer releases the mutex and sleeps on "not full"
Consumer -> Queue: take 1
Consumer -> Producer: signal "not full"
note: The producer locks again, checks the size, continues
Producer -> Queue: put 3
```

**Follow-up questions.**

- *What if one condition served both?* Then `notify_one` could wake a producer when only a consumer can continue, and all may sleep forever. You would need `notify_all`.
- *How do the consumers stop?* Put one special "stop" item per consumer (a **poison pill**), or add a `closed` flag that wakes everybody with `notify_all`.
- *What do you use at work?* The library: `queue.Queue(maxsize=100)`, `ArrayBlockingQueue`, a buffered channel in Go.
- *What if the producer must not wait?* Then use `offer` with a timeout and reject. For a web request, a fast "try later" is better than a request that hangs.

## Readers and writers
Many threads read, few write. Readers may work together, a writer must be alone. This version prefers writers: a waiting writer stops new readers from entering, so it cannot starve.

```python
import threading
class ReadWriteLock:
    def __init__(self):
        self.cond = threading.Condition()
        self.readers = 0; self.writing = False; self.waiting_writers = 0
    def acquire_read(self):
        with self.cond:
            while self.writing or self.waiting_writers:
                self.cond.wait()
            self.readers += 1
    def release_read(self):
        with self.cond:
            self.readers -= 1
            if self.readers == 0: self.cond.notify_all()
    def acquire_write(self):
        with self.cond:
            self.waiting_writers += 1
            while self.writing or self.readers:
                self.cond.wait()
            self.waiting_writers -= 1
            self.writing = True
    def release_write(self):
        with self.cond:
            self.writing = False
            self.cond.notify_all()
```

```java
class ReadWriteLockDemo {
    private int readers = 0, waitingWriters = 0;
    private boolean writing = false;
    synchronized void acquireRead() throws InterruptedException {
        while (writing || waitingWriters > 0) wait();
        readers++;
    }
    synchronized void releaseRead() { if (--readers == 0) notifyAll(); }
    synchronized void acquireWrite() throws InterruptedException {
        waitingWriters++;
        try {
            while (writing || readers > 0) wait();
            writing = true;
        } finally {
            waitingWriters--;
            if (!writing) notifyAll();        // interrupted: let the readers go on
        }
    }
    synchronized void releaseWrite() { writing = false; notifyAll(); }
}
```

```cpp
#include <map>
#include <mutex>
#include <shared_mutex>
#include <string>
class PriceTable {                        // the library lock, used correctly
    mutable std::shared_mutex m;
    std::map<std::string, int> prices;
public:
    int get(const std::string& key) const {
        std::shared_lock lock(m);         // many at once
        auto it = prices.find(key);
        return it == prices.end() ? -1 : it->second;
    }
    void set(const std::string& key, int value) {
        std::unique_lock lock(m);         // alone
        prices[key] = value;
    }
};
```

Why is `notify_all` needed in `release_write`? The waiters are of two kinds, and many readers may continue together. A trap: a reader that wants to become a writer while it still holds the read lock. Two such readers wait for each other forever. Release the read lock first, take the write lock, and **check the condition again**.

With strict writer preference, the readers can starve if writers never stop. Say this aloud in an interview: each choice starves somebody under some load.

## Dining philosophers
Five people sit at a round table with five forks, one between each pair. Each needs both neighbouring forks to eat. If everybody takes the left fork first, everybody waits for the right one: a deadlock with five participants.

```graph
node P0 0 0 user
node Fork 1 1 0
node P1 2 0 user
node Fork 2 2 1
node P2 1 1 user
P0 -> Fork 1: wants, P1 has it
P1 -> Fork 2: wants, P2 has it
P2 --> P0: and so on, a circle
```

The fix is a global order: always take the fork with the **lower number** first. Philosopher 4 needs forks 4 and 0, so this one takes 0 first, unlike the others. The circle cannot close.

```python
import threading
N = 5
forks = [threading.Lock() for _ in range(N)]
meals = [0] * N
def philosopher(i, rounds):
    low, high = sorted((i, (i + 1) % N))
    for _ in range(rounds):
        with forks[low], forks[high]:
            meals[i] += 1                 # eat
threads = [threading.Thread(target=philosopher, args=(i, 1000)) for i in range(N)]
for t in threads: t.start()
for t in threads: t.join()
print(meals)                              # [1000, 1000, 1000, 1000, 1000]
```

```java
import java.util.Arrays;
public class Philosophers {
    static final int N = 5;
    public static void main(String[] args) throws InterruptedException {
        Object[] forks = new Object[N];
        Arrays.setAll(forks, i -> new Object());
        int[] meals = new int[N];
        Thread[] threads = new Thread[N];
        for (int k = 0; k < N; k++) {
            final int i = k, low = Math.min(i, (i + 1) % N), high = Math.max(i, (i + 1) % N);
            threads[i] = new Thread(() -> {
                for (int r = 0; r < 1000; r++)
                    synchronized (forks[low]) { synchronized (forks[high]) { meals[i]++; } }
            });
            threads[i].start();
        }
        for (Thread t : threads) t.join();
        System.out.println(Arrays.toString(meals));   // [1000, 1000, 1000, 1000, 1000]
    }
}
```

```cpp
#include <cstdio>
#include <mutex>
#include <thread>
#include <vector>
int main() {
    constexpr int N = 5;
    std::mutex forks[N];
    int meals[N] = {};
    std::vector<std::thread> threads;
    for (int i = 0; i < N; i++)
        threads.emplace_back([&, i] {
            for (int r = 0; r < 1000; r++) {
                std::scoped_lock both(forks[i], forks[(i + 1) % N]);  // deadlock-free by itself
                meals[i]++;
            }
        });
    for (auto& t : threads) t.join();
    for (int m : meals) std::printf("%d ", m);        // 1000 1000 1000 1000 1000
    std::printf("\n");
}
```

Other correct solutions: a semaphore that lets only four sit down, so at least one can always eat, or a waiter who hands out both forks together.

## The real things behind the stories
| Story | Real system |
|---|---|
| Bounded queue | Request queue of a server, log buffer, Kafka consumer with a limited buffer |
| Readers and writers | Configuration in memory, a cache index, a table lock |
| Philosophers | Transactions that lock several rows, services that hold one connection and want another |

```real
Where: A photo app. Web threads put uploads into a queue in memory, and eight threads make thumbnails.
Problem: The queue had no limit. After a post by a famous user, uploads came faster than the workers could process them. The queue held 200,000 images, the process reached its memory limit and was killed. All waiting images were lost.
Fix: `ArrayBlockingQueue` with 500 places and `offer` with a timeout of 100 ms. If it is full, the app answers 503 with `Retry-After`. Work that must not be lost goes to a durable queue outside the process.
Problem: During a deployment, the service took the full 30 seconds to stop and was then killed. The consumers slept in `take()` and never noticed the shutdown.
Fix: On SIGTERM, stop accepting, put one stop item per consumer into the queue and join the threads with a time limit. In Java, interrupt them; `take()` then ends with an exception.
```

@@lesson Classic problems 2: print in order, rate limiter, LRU cache, once-only
Four short tasks that fit into a coding round. The first tests signalling, the others test whether you find the complete critical section.

## Print in turn
N threads print the numbers 1, 2, 3 and so on in the right order. Thread 0 prints 1, thread 1 prints 2, and after the last thread, thread 0 is next. The question "print odd and even with two threads" is the case N = 2.

The shared state is `next`. Thread `i` may continue when `next` belongs to it.

```python
import threading
def run(n_threads, last):
    cond, state, out = threading.Condition(), {"next": 1}, []
    def worker(i):
        while True:
            with cond:
                cond.wait_for(lambda: state["next"] > last or (state["next"] - 1) % n_threads == i)
                if state["next"] > last: return
                out.append(state["next"])
                state["next"] += 1
                cond.notify_all()
    threads = [threading.Thread(target=worker, args=(i,)) for i in range(n_threads)]
    for t in threads: t.start()
    for t in threads: t.join()
    return out
print(run(3, 10))       # [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
```

```java
public class InTurn {
    private int next = 1;
    private final int threads, last;
    InTurn(int threads, int last) { this.threads = threads; this.last = last; }

    synchronized void work(int i) throws InterruptedException {
        while (true) {
            while (next <= last && (next - 1) % threads != i) wait();
            if (next > last) return;
            System.out.print(next++ + " ");
            notifyAll();
        }
    }
    public static void main(String[] args) {
        InTurn t = new InTurn(3, 10);
        for (int k = 0; k < 3; k++) {
            final int i = k;
            new Thread(() -> {
                try { t.work(i); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            }).start();
        }
    }
}
```

```cpp
#include <condition_variable>
#include <cstdio>
#include <mutex>
#include <thread>
#include <vector>
int main() {
    const int N = 3, last = 10;
    int next = 1;
    std::mutex m; std::condition_variable cv;
    std::vector<std::thread> threads;
    for (int i = 0; i < N; i++)
        threads.emplace_back([&, i] {
            std::unique_lock lock(m);
            while (true) {
                cv.wait(lock, [&] { return next > last || (next - 1) % N == i; });
                if (next > last) return;
                std::printf("%d ", next++);
                cv.notify_all();
            }
        });
    for (auto& t : threads) t.join();
}
```

Two typical mistakes: `notify_one`, which may wake a thread whose turn it is not, and a missing notification at the end, which leaves the others asleep. Here the last printing thread calls `notify_all`, and the others see `next > last`.

Be honest about the use: threads that wait for each other at every step are slower than one thread. It is an exercise in signalling.

## Token bucket rate limiter
A bucket holds up to `capacity` tokens and gets `rate` tokens per second. Each request takes one. The trick: no timer thread. Compute the missing tokens from the time that has passed. The read of the time, the refill and the take must be **one** critical section.

```python
import threading, time
class TokenBucket:
    def __init__(self, rate, capacity, clock=time.monotonic):
        self.rate, self.capacity, self.clock = rate, capacity, clock
        self.tokens, self.last = float(capacity), clock()
        self.lock = threading.Lock()
    def allow(self):
        with self.lock:
            now = self.clock()
            self.tokens = min(self.capacity, self.tokens + (now - self.last) * self.rate)
            self.last = now
            if self.tokens < 1: return False
            self.tokens -= 1
            return True
```

```java
class TokenBucket {
    private final double ratePerNano, capacity;
    private double tokens;
    private long last = System.nanoTime();
    TokenBucket(double ratePerSecond, double capacity) {
        this.ratePerNano = ratePerSecond / 1e9;
        this.capacity = capacity;
        this.tokens = capacity;
    }
    synchronized boolean allow() {
        long now = System.nanoTime();
        tokens = Math.min(capacity, tokens + (now - last) * ratePerNano);
        last = now;
        if (tokens < 1) return false;
        tokens -= 1;
        return true;
    }
}
```

```cpp
#include <algorithm>
#include <chrono>
#include <mutex>
class TokenBucket {
    using Clock = std::chrono::steady_clock;
    const double rate, capacity;
    double tokens;
    Clock::time_point last = Clock::now();
    std::mutex m;
public:
    TokenBucket(double r, double c) : rate(r), capacity(c), tokens(c) {}
    bool allow() {
        std::lock_guard lock(m);
        auto now = Clock::now();
        double passed = std::chrono::duration<double>(now - last).count();
        tokens = std::min(capacity, tokens + passed * rate);
        last = now;
        if (tokens < 1) return false;
        tokens -= 1;
        return true;
    }
};
```

A trace with 5 tokens per second and room for 10. The bucket is full at time 0.

| Time | Requests | Tokens before | Allowed | Tokens after |
|---|---|---|---|---|
| 0.0 s | 12 | 10 | 10 | 0 |
| 1.0 s | 3 | 5 | 3 | 2 |
| 1.5 s | 5 | 4.5 | 4 | 0.5 |

```cells
Tokens at 0.0 s, full: *1, *2, *3, *4, *5, *6, *7, *8, *9, *10
Tokens at 1.0 s, 5 came back: *1, *2, *3, *4, *5, -, -, -, -, -
```

Use a **monotonic** clock. The normal clock can jump when it is corrected, and then the bucket gets hours of tokens or none. The clock as a parameter makes the test exact, without `sleep`.

This limits **one process**. With 10 servers behind a balancer, a customer gets up to 10 times the limit. Then the bucket must live in a shared store, for example Redis, where a script runs as one atomic step.

## Thread-safe LRU cache
A cache that drops the **least recently used** entry when it is full. The trap: `get` looks like a read, but it moves the entry to the front. So `get` is a **write**, and a read-write lock does not help.

```cells
Capacity 3, newest on the left: C, B, A
get A moves it to the front: *A, C, B
put D, B is the oldest and leaves: *D, A, C
```

```python
import threading
from collections import OrderedDict
class LRUCache:
    def __init__(self, capacity):
        self.data, self.capacity, self.lock = OrderedDict(), capacity, threading.Lock()
    def get(self, key, default=None):
        with self.lock:
            if key not in self.data: return default
            self.data.move_to_end(key)              # this is why get needs the lock
            return self.data[key]
    def put(self, key, value):
        with self.lock:
            self.data[key] = value
            self.data.move_to_end(key)
            if len(self.data) > self.capacity:
                self.data.popitem(last=False)       # the oldest one
```

```java
import java.util.LinkedHashMap;
import java.util.Map;
class LRUCache<K, V> {
    private final Map<K, V> data;
    LRUCache(int capacity) {
        data = new LinkedHashMap<>(16, 0.75f, true) {            // true = order of access
            @Override protected boolean removeEldestEntry(Map.Entry<K, V> eldest) {
                return size() > capacity;
            }
        };
    }
    synchronized V get(K key) { return data.get(key); }
    synchronized void put(K key, V value) { data.put(key, value); }
}
```

```cpp
#include <cstddef>
#include <list>
#include <mutex>
#include <optional>
#include <unordered_map>
#include <utility>
template <class K, class V> class LRUCache {
    using Item = std::pair<K, V>;
    std::list<Item> order;                                       // front = newest
    std::unordered_map<K, typename std::list<Item>::iterator> index;
    const std::size_t capacity;
    std::mutex m;
public:
    explicit LRUCache(std::size_t c) : capacity(c) {}
    std::optional<V> get(const K& key) {
        std::lock_guard lock(m);
        auto it = index.find(key);
        if (it == index.end()) return std::nullopt;
        order.splice(order.begin(), order, it->second);          // move to the front, O(1)
        return it->second->second;                               // a copy, safe after unlock
    }
    void put(const K& key, V value) {
        std::lock_guard lock(m);
        if (auto it = index.find(key); it != index.end()) {
            it->second->second = std::move(value);
            order.splice(order.begin(), order, it->second);
            return;
        }
        order.emplace_front(key, std::move(value));
        index[key] = order.begin();
        if (order.size() > capacity) {
            index.erase(order.back().first);
            order.pop_back();
        }
    }
};
```

**Follow-ups.** *It is too slow with 64 threads.* Split it into 16 caches, each with its own lock, and choose by `hash(key) % 16`. The eviction order is then only correct per part. Real libraries (Caffeine in Java) record reads in small buffers and update the order in batches.

*Two threads miss the same key and both query the database.* The cache is safe, but the work is done twice. Keep a map from key to a running task ("single flight"), so that the second one waits for the first. The caching topic covers this under stampedes.

## Do it exactly once
```python
import threading
_client, _lock = None, threading.Lock()
def get_client():
    global _client
    if _client is None:                 # fast path
        with _lock:
            if _client is None:         # check again: somebody may have been faster
                _client = object()      # the expensive creation
    return _client
```

```java
class Client {
    private Client() { /* expensive */ }
    private static class Holder { static final Client INSTANCE = new Client(); }
    static Client get() { return Holder.INSTANCE; }   // the JVM loads Holder once, on first use
}
```

```cpp
#include <mutex>
struct Client { Client() { /* expensive */ } };
Client& getClient() {
    static Client client;               // since C++11: created once, others wait
    return client;
}
std::once_flag flag;
void setup() { std::call_once(flag, [] { /* runs once, even with many callers */ }); }
```

In Go the tool is `sync.Once`. If the creation fails with an exception, the next caller tries again in the Python version and in C++. In the Java holder version, the class stays broken: every later call throws `NoClassDefFoundError`. So do not open network connections in a static initialiser.

## How to talk through any of these
1. Name the shared state.
2. Name the rule that must always hold: "size is between 0 and capacity".
3. Put every step of one decision under one lock.
4. Say who waits for what, and who wakes them.
5. Say how it stops, and what happens on an exception.

```real
Where: A public weather API with a limit of 100 calls per minute per customer. Each server keeps a counter per customer in memory and sets it to zero at each full minute.
Problem: A customer sent 100 calls at 10:00:59 and 100 more at 10:01:00. That is 200 calls in two seconds, and every one was allowed. The database behind it felt the peak each minute.
Fix: A token bucket with a capacity of 20 and a rate of 100 per minute. The long-term average is the same, but a burst is limited to 20.
Problem: The counters were in a normal map. Under load, some customers got more than their limit, because two threads read the same old count.
Fix: Put the whole decision under one lock per customer, or use one atomic script in Redis when there are several servers. Test with 50 threads and check that exactly the allowed number passes.
```
@@lesson Thread pools: how many workers, and what happens when they are all busy
Starting a thread for each task costs time (0.2 ms in the measurement of the first lesson) and memory, and it has no limit: 50,000 requests would start 50,000 threads. A **thread pool** starts a fixed set of workers once. Tasks wait in a queue, and each worker takes the next one when it is free. The pool is therefore two things: a way to reuse threads, and a **limit**.

```graph
node Callers 0 0 user
node Queue, bounded 1 0 queue
node Worker 1 2 0
node Worker 2 2 1
node Rejected 1 1 bad
Callers -> Queue, bounded: submit
Queue, bounded -> Worker 1
Queue, bounded -> Worker 2
Callers --> Rejected: no place left
```

## One task, step by step
1. `submit(task)` locks the queue, adds the task and wakes one sleeping worker. The caller gets a **future**: a box that will hold the result.
2. The worker takes the task, runs it, and stores the result or the exception in the future.
3. Threads that wait on the future wake up.
4. The worker goes back to the queue. If it is empty, it sleeps on a condition variable.

An exception inside a task does not appear anywhere until somebody asks the future for the result. A task that you submit and forget can fail for months in silence.

## The surprising growth rule of Java
`ThreadPoolExecutor` has a core size, a maximum size and a queue. Many people expect: "first grow to the maximum, then queue". It is the other way round.

1. Fewer threads than core: start a thread.
2. Else, put the task into the queue.
3. Only if the queue is **full**, start a thread up to the maximum.
4. If that is also reached: reject.

```java
import java.util.concurrent.*;
public class PoolGrowth {
    public static void main(String[] args) throws Exception {
        CountDownLatch gate = new CountDownLatch(1);
        ThreadPoolExecutor pool = new ThreadPoolExecutor(
            2, 4, 30, TimeUnit.SECONDS, new ArrayBlockingQueue<>(2));
        for (int i = 1; i <= 7; i++) {
            try {
                pool.execute(() -> {
                    try { gate.await(); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
                });
                System.out.println("task " + i + ": threads " + pool.getPoolSize() + ", queued " + pool.getQueue().size());
            } catch (RejectedExecutionException e) {
                System.out.println("task " + i + ": rejected");
            }
        }
        gate.countDown();
        pool.shutdown();
    }
}
```

| Task | Threads | Queued | Why |
|---|---|---|---|
| 1, 2 | 1, then 2 | 0 | Below core size |
| 3, 4 | 2 | 1, then 2 | The queue has places |
| 5, 6 | 3, then 4 | 2 | The queue is full, below maximum |
| 7 | 4 | 2 | **Rejected** |

With an **unbounded** queue, step 3 never happens. The maximum size has no effect, and the queue can grow until the memory is full. `Executors.newFixedThreadPool(n)` in Java and `ThreadPoolExecutor(max_workers=n)` in Python both use an unbounded queue.

## When the pool is full
| Policy | What happens | Fits |
|---|---|---|
| Reject with an error | The caller knows at once | Web requests: answer 503 or 429 |
| Caller runs the task | The submitting thread is busy, so it submits less. Simple backpressure | Batch jobs. Dangerous on an event loop thread |
| Drop the new or oldest | Data is lost silently | Metrics, live positions |
| Block the caller | Waits for a place | Pipelines inside one process |

A queue only helps with short bursts. If tasks arrive faster than they are finished for a long time, any queue fills up. A longer queue then means a longer wait, not more work done. With 10 workers and 100 ms per task, the pool finishes 100 tasks per second. A queue of 1,000 tasks is 10 seconds of waiting. The users have already left, and the workers compute answers for nobody.

> Choose the queue length from time: `length = tasks per second × acceptable wait`. For 100 per second and 200 ms, that is 20.

## How many workers?
**CPU work** (compress, resize, hash): about one worker per core. More workers cannot compute more. They only cause switches.

**Waiting work** (database, HTTP): a waiting thread leaves its core free, so you need more:

`workers = cores × target use × (1 + waiting time / computing time)`

Example: 8 cores, each request computes for 10 ms and waits for 90 ms, target use 100%.

- Workers: 8 × 1 × (1 + 90/10) = **80**.
- Throughput: 8 cores / 0.010 s = **800 requests per second**.
- Check with **Little's law** (in progress = rate × time): 800 × 0.1 s = 80. It agrees.

At a more careful target of 70%, it is 56 workers and 560 requests per second.

Little's law also shows what happens when the database becomes slow. The same 80 workers, but each request now takes 1 second: 80 / 1 = 80 requests per second. The traffic is still 800. The pool is full within a tenth of a second, the CPU is idle, and every endpoint of the service is down, including those that do not need the database.

For a **database connection pool**, the limit is the number of cores and disks of the **database**, not the number of your threads. The HikariCP documentation suggests to start near `cores × 2 + disks`. A small pool with a short line in front of it is usually faster than a large one.

## Separate pools: bulkheads
Give each slow dependency its own small pool or semaphore. The name comes from the walls in a ship: one flooded room does not sink it.

```timeline
unit s
Shared pool, payment calls: 0-2 normal; 2-10! hang
Shared pool, search: 0-3 normal; 3-10! no free worker
Own pools, payment calls: 0-2 normal; 2-10! hang, pool of 20 is full, fail fast
Own pools, search: 0-10 normal, uses its own 40 workers
```

## Pool deadlock
A task in the pool submits a second task to the **same** pool and waits for it. If all workers do this, no worker is left for the second tasks.

```python
import threading
from concurrent.futures import ThreadPoolExecutor, TimeoutError
pool = ThreadPoolExecutor(max_workers=2)
both_started = threading.Barrier(2)
def child(): return "done"
def parent():
    both_started.wait()                              # both workers are busy now
    return pool.submit(child).result(timeout=1)      # no worker left for child
for f in [pool.submit(parent) for _ in range(2)]:
    try: print(f.result())
    except TimeoutError: print("no worker was free for the child")
```

At least one parent runs into the timeout. Without the timeout, the program would hang forever. Fixes: a second pool for the children, let the parent return and chain the next step with a callback, or run the child directly.

The same arithmetic applies to connections. If each of T threads needs C connections at once, a pool can only be safe from this deadlock with at least `T × (C - 1) + 1` connections. For 10 threads with 2 each, that is 11.

## Work stealing: one queue per worker
With one shared queue, all workers compete for the same lock. For many tiny tasks, this costs more than the tasks. **Work stealing** gives each worker its own **deque**, a queue with two ends. The owner adds and takes tasks at one end. A worker without tasks looks at the others in random order and **steals** from the opposite end.

Most of the time, each worker touches only its own deque, so there is little contention. Owner and thief compete only when few tasks are left. If tasks split themselves into smaller ones, the oldest task is usually the biggest, so one theft brings a lot of work.

Java's `ForkJoinPool` works this way, for example for parallel streams. A second one runs the virtual threads, but there the owner also takes the oldest task first. Go's scheduler steals too: there, owner and thief both take from the front, and the thief takes half.

It does not help if the tasks are few and large, if all of them need the same lock or database, or if they block their OS threads.

## More cores do not always help
**Amdahl's law**: if a part `s` of the work must run alone, then N workers give at most `1 / (s + (1 - s) / N)`. With s = 3%, the limit is 33 times, even with endless cores.

The **Universal Scalability Law** (Neil Gunther) adds a second cost: workers must also exchange data with each other, and the number of pairs grows with the square of N:

`speed-up(N) = N / (1 + a × (N - 1) + b × N × (N - 1))`

Here `a` is the share of waiting in line, and `b` the cost of keeping data in agreement. With a = 0.03 and b = 0.0005:

| N | Amdahl (b = 0) | With exchange cost |
|---|---|---|
| 8 | 6.6 | 6.5 |
| 16 | 11.0 | 10.2 |
| 32 | 16.6 | 13.2 |
| 44 | 19.2 | **13.6, the peak** |
| 64 | 22.1 | 13.0 |
| 128 | 26.6 | 9.9 |

After the peak at 44, more workers make the system **slower**. The shared atomic counter in the lesson on locks behaves this way from the second thread on. So measure throughput at several pool sizes, and stop where the curve becomes flat.

```real
Where: A travel site. One Java service calls flights, hotels and a small weather provider. All calls share one pool with 200 threads.
Problem: The weather provider became slow: 30 seconds instead of 100 ms. Weather was 10% of 500 requests per second. After 4 seconds, all 200 threads waited for the weather, and nobody could book a flight.
Fix: A timeout of 300 ms for the weather, an own limit of 20 concurrent calls, and a page that also works without it. Alert on active threads and queue length for each pool.
Problem: The nightly import used an unbounded queue. When the database was slow, 3 million tasks waited in memory, and the process was killed.
Fix: A bounded queue with "caller runs". The reader of the file then slows down by itself.
Story: The HikariCP project describes a test video by Oracle: with no other change than a much smaller connection pool, response times fell from about 100 ms to about 2 ms. | https://github.com/brettwooldridge/HikariCP/wiki/About-Pool-Sizing
```

@@lesson I/O models: from the network card to your code, and epoll inside
A server spends most of its time waiting for the network. The question of this lesson: how can one program wait for 10,000 connections at the same time? This was once a famous problem with its own name, **C10k**, from a page by Dan Kegel in 1999.

## Two questions about every read
A socket has a **receive buffer** in the kernel. A `read()` has two phases: wait until data is in this buffer, then copy it to the memory of the program.

- **Blocking or non-blocking**: what does `read()` do if the buffer is empty? A blocking socket puts the thread to sleep. A non-blocking one returns at once with the error `EAGAIN`, which means "nothing now, try later".
- **Synchronous or asynchronous**: who does the copy? With a synchronous call, your thread does it inside `read()`. With an asynchronous one, you hand over a buffer, and the system tells you when it is **filled**.

| Model | Waits for data | Copies | Example |
|---|---|---|---|
| Blocking | Your thread sleeps in `read` | Your thread | One thread per connection |
| Non-blocking, polling | Your thread asks in a loop | Your thread | Burns CPU, rarely right |
| **Readiness** | One thread sleeps for many sockets | Your thread | `select`, `poll`, `epoll`, `kqueue` |
| **Completion** | The system | The system | `io_uring`, Windows IOCP |

## A packet on its way to your code
```flow
Network card > DMA into RAM > interrupt > softirq > TCP > socket buffer > ready list > thread wakes > read()
```

1. The network card writes the packet directly into RAM, into a ring of buffers that the driver prepared (**DMA**: no CPU needed).
2. It raises an interrupt. The handler does almost nothing: it switches off further interrupts of this queue and schedules a softirq. Under high load, the kernel then **polls** the ring for many packets with one interrupt (this mechanism is called NAPI).
3. The softirq builds a packet structure, checks the IP and TCP headers, and finds the socket by its four numbers: source address and port, destination address and port.
4. TCP puts the bytes in order into the receive buffer of the socket and prepares an acknowledgement.
5. The socket calls its wake-up function. If a thread is blocked in `read()`, it becomes ready. If the socket is registered with epoll, it is added to epoll's **ready list**, and a thread sleeping in `epoll_wait` becomes ready.
6. The scheduler gives that thread a core. `epoll_wait` returns the list of ready sockets.
7. The program calls `read()`, which copies the bytes and does not have to wait.
8. In an async program, the event loop finds the coroutine that waits for this socket and continues it.

Many things can go wrong between these steps, and each has its own counter. The ring is full: the card drops packets (`ethtool -S`). The program reads too slowly: the socket buffer fills up, and TCP tells the sender to stop (**window** of zero). So the backpressure of TCP comes from step 7 not happening.

## select, poll, epoll
All three ask: "which of these sockets are ready?".

**select** takes three sets of bits. The kernel checks every socket, and the program must check every bit again. It cannot handle file descriptor numbers of 1024 and above.

**poll** takes a list instead of bits, so this limit is gone. But the whole list is copied and searched on each call. With 10,000 connections and 10 of them active, 9,990 checks are wasted every time.

**epoll** (Linux) splits the question. You register each socket **once**, and the kernel remembers it:

- The **interest list** holds all registered sockets, in a search tree. It changes only with `epoll_ctl`.
- The **ready list** holds the sockets with news. Step 5 above adds to it.
- `epoll_wait` returns only the ready list.

```graph
node Your program 0 0
node Interest list 1 0 store
node Ready list 1 1 queue
node TCP in the kernel 2 1
Your program -> Interest list: epoll_ctl
TCP in the kernel -> Ready list: data came
Ready list -> Your program: epoll_wait
```

```bars
Sockets checked per call, poll, 10,000 connections: 10,000
Sockets returned per call, epoll, 10 are active: 10
```

So the cost of epoll depends on the **active** connections, not on all of them. A registration needs about 160 bytes of kernel memory. macOS and BSD have **kqueue** with the same idea, and also for files, timers and processes.

Two limits. epoll does not work with normal files on disk: `epoll_ctl` refuses them, because a file always counts as ready. A read from a slow disk still blocks the thread. Event loops therefore send file work to a small thread pool. And for a few busy connections, epoll is no faster than plain blocking threads.

## Level triggered and edge triggered
| | Level triggered (default) | Edge triggered (`EPOLLET`) |
|---|---|---|
| Reports | "There **is** data", each time you ask | "New data **arrived**", once |
| If you read only a part | The next call reports it again | Silence until more data comes |
| Rule | Easy to use | Non-blocking socket, read until `EAGAIN` |

This test sends 2,000 bytes and reads only 1,000 after the first event:

```python
import select, socket                  # Linux only
def demo(flag, name):
    a, b = socket.socketpair()
    b.setblocking(False)
    ep = select.epoll()
    ep.register(b.fileno(), select.EPOLLIN | flag)
    a.send(b"x" * 2000)
    print(name, "wait 1:", len(ep.poll(0.1)), "event, read", len(b.recv(1000)))
    print(name, "wait 2:", len(ep.poll(0.1)), "event")
demo(0, "level")                       # wait 1: 1 event, wait 2: 1 event
demo(select.EPOLLET, "edge")           # wait 1: 1 event, wait 2: 0 event
```

With edge triggering, 1,000 bytes lie in the buffer and nobody is told. This is a classic bug: a connection hangs until the client sends more. nginx uses edge triggering for its client connections, because it saves calls. Redis uses level triggering.

A related problem is the **thundering herd**: 16 processes wait for the same listening socket, one connection arrives, all wake up and 15 find nothing. Linux offers `EPOLLEXCLUSIVE` (wake few), and `SO_REUSEPORT`: each process has its own listening socket, and the kernel spreads new connections by a hash.

## Completion: io_uring and IOCP
**io_uring** (Linux, since 5.1) uses two rings in memory that program and kernel share.

```seq
Program -> Submission ring: read socket 7 into buffer A
Program -> Submission ring: write file 9 from buffer B
Program -> Kernel: one system call for both
Kernel -> Completion ring: socket 7, 512 bytes, done
Kernel -> Completion ring: file 9, 4096 bytes, done
Completion ring --> Program: read the results, no system call
```

It works for files too, and many operations need one system call, or none if a kernel thread watches the ring. The buffer must stay valid until the completion arrives, which makes memory handling harder. It has also had many security problems: Docker's default profile blocks its system calls. So check whether your platform allows it.

Windows has used completion for a long time with **I/O completion ports**. Threads wait at one port, and Windows wakes only as many as there should be running, the most recent one first, because its caches are still warm.

## Zero copy: send a file without touching it
To send a file with `read()` and `write()`, a program needs two system calls, so four switches between user and kernel mode. The bytes are copied four times: disk to page cache, page cache to program, program to socket buffer, socket buffer to network card. The program only passes them on.

`sendfile()` needs one call and two switches, and the bytes never enter the program:

```seq
Program -> Kernel: sendfile(socket, file)
Disk -> Page cache: only if the data is not there yet
Page cache -> Network card: the only other copy, at best
Kernel --> Program: number of bytes sent
```

`splice()` does something similar when one of the two sides is a pipe.

This works only if the program does not change the bytes. Normal **TLS** encrypts inside the program, so `sendfile` is not possible. With **kernel TLS**, the kernel or the network card encrypts, and `sendfile` works again. nginx can use both: `sendfile on` (the default is off), and kernel TLS since version 1.21.4 with OpenSSL 3. Kafka sends records to consumers with `sendfile`, but not over TLS.

## What this means for a design
"One thread per connection" is not wrong. It is simple, and for a few hundred connections it is a good choice. The limit comes from connections that are open and idle: chat, live updates, slow phones. That is the moment for epoll, directly in nginx, Node.js and Netty, or hidden under `asyncio`, goroutines and virtual threads. The next lesson compares these server models.

```real
Where: A chat backend with one thread per connection. 300 test users worked perfectly.
Problem: At 9,000 users, new connections failed with "Too many open files", and after raising that limit, with "cannot create thread". Average CPU use was 6%.
Fix: Two different limits. Raise the file descriptor limit (`LimitNOFILE=` in systemd), and stop using one thread per idle connection. An event loop served the same users with four threads.
Problem: A home-made edge-triggered server lost the end of long messages. Messages under 4 KB always worked, because one read emptied the buffer.
Fix: Read in a loop until `EAGAIN`. Add a test with a message larger than the read buffer, sent in several pieces.
```
@@lesson The event loop and the four server models
An **event loop** is one thread that repeats: ask the kernel which sockets are ready, run the small piece of code that belongs to each, then ask again. Redis, nginx, Node.js and Python's `asyncio` all work this way.

## One turn of the loop
1. Run everything in the **ready queue**: callbacks and coroutines that can continue now.
2. Look at the timers. Which one is due next, and in how many milliseconds?
3. Call `epoll_wait` with this time as the limit. The thread sleeps here if there is nothing to do.
4. For each ready socket, put its callback into the ready queue. Do the same for timers that are due.
5. Go to 1.

Here is a complete event loop in 30 lines. Each task is a generator that says what it waits for. Read it once: `asyncio` is this idea plus error handling, cancellation and speed.

```python
import heapq, selectors, socket, time
from collections import deque

ready, timers, sel, count = deque(), [], selectors.DefaultSelector(), 0

def spawn(task): ready.append((task, None))

def run():
    global count
    while ready or timers or sel.get_map():
        while ready:
            task, value = ready.popleft()
            try: kind, arg = task.send(value)              # run until the next yield
            except StopIteration: continue                 # this task is finished
            if kind == "sleep":
                count += 1; heapq.heappush(timers, (time.monotonic() + arg, count, task))
            elif kind == "read":
                sel.register(arg, selectors.EVENT_READ, task)
        wait = max(0, timers[0][0] - time.monotonic()) if timers else None
        if sel.get_map():
            for key, _ in sel.select(wait):                # epoll_wait on Linux
                sel.unregister(key.fileobj); ready.append((key.data, key.fileobj.recv(100)))
        elif wait: time.sleep(wait)
        while timers and timers[0][0] <= time.monotonic():
            ready.append((heapq.heappop(timers)[2], None))

a, b = socket.socketpair()
def reader():
    data = yield "read", b
    print("got", data)
def writer():
    yield "sleep", 0.1
    a.send(b"hello")
spawn(reader()); spawn(writer()); run()                    # got b'hello'
```

`yield` is the whole secret. The function stops, its local variables stay in memory, and the loop runs something else. `await` does the same with nicer syntax.

Now compare the loop with threads. Six requests arrive together, and both designs have one CPU core. Choose "Mostly waiting", press Next tick a few times and watch the ready queue and the waiting sockets. Then press Run all: the message shows the average response time of both designs. Choose "One CPU-heavy task" and repeat it. Request B now computes for 8 ms, and in the event loop nobody can interrupt it: the average is 14.8 ms, against 11.8 ms with threads.

```viz eventloop
```

## What blocks a loop
The loop cannot interrupt a callback. If one runs for 300 ms, **every** connection waits for 300 ms. Measured with Python's `asyncio`: a small task sleeps for 10 ms again and again, and we record its longest sleep while a 300 ms computation runs:

```bars
Nothing else runs: 11 ms
Computation in another thread: 21 ms
Computation on the loop: 310 ms
```

The usual suspects:

| Blocks the loop | Do this instead |
|---|---|
| `time.sleep`, `requests.get`, a normal database driver | `asyncio.sleep`, an async client, or `asyncio.to_thread` |
| JSON of 50 MB, image work, compression | Worker process or thread, stream it, limit the size |
| A regular expression with nested repeats, such as `(a+)+$` | Rewrite it, limit the input length, use an engine without backtracking |
| Password hashing | A thread pool: bcrypt and Argon2 are slow on purpose |
| File reads, `dns.lookup` in Node | Already sent to a pool. In Node it has only 4 threads by default (`UV_THREADPOOL_SIZE`), and lookups may use half of them. So two slow lookups delay all other lookups |

**How to notice**: measure the **loop lag**. A timer should fire every 100 ms. Record how late it is. Python prints callbacks slower than 100 ms in debug mode (`PYTHONASYNCIODEBUG=1`), and Node has `perf_hooks.monitorEventLoopDelay()`.

## The four models
| | Thread per request | One event loop | Several loops (multi-reactor) | Many light threads on few OS threads (M:N) |
|---|---|---|---|---|
| Examples | Classic Tomcat, Gunicorn sync workers | Node.js, Redis commands, one `asyncio` process | nginx, Netty, Envoy | Go, Java virtual threads, Erlang |
| Idle connection costs | A thread: tens of KB and kernel structures | About 1 KB plus buffers | The same | A few KB |
| Code looks like | Normal, top to bottom | `async` and `await`, or callbacks | The same | Normal, top to bottom |
| Uses all cores | Yes | No, start one process per core | Yes, one loop per core | Yes |
| One slow computation | Hurts little | **Stops everybody** | Stops the connections of this loop | Hurts little in Go. Holds one carrier in Java |
| Debugging | Simple stack traces | Stack traces end at the loop | The same | Good |

```graph
node Clients 0 1 user
node Accept 1 1
node Loop core 1 2 0
node Loop core 2 2 1
node Loop core 3 2 2
node Worker pool 3 1
Clients -> Accept
Accept -> Loop core 1
Accept -> Loop core 2
Accept -> Loop core 3
Loop core 2 -> Worker pool: CPU work
```

This is the multi-reactor. Each connection belongs to one loop for its whole life, so its state needs no lock.

## M:N threads: blocking code without blocked threads
The runtime has many light threads (M) and few OS threads (N, about one per core). When a light thread would block on a socket, the runtime **parks** it, registers the socket with epoll, and lets the OS thread run another light one. So the code says `read()`, and epoll does the work underneath.

**Go.** The scheduler has goroutines (G), OS threads (M) and processors (P, their number is `GOMAXPROCS`). Each P has its own queue of ready goroutines. If it is empty, it **steals** half of another queue. If a goroutine makes a blocking system call, for example on a file, its P moves to another OS thread. Since Go 1.14, the runtime can also stop a goroutine that computes in a loop without any function call.

**Java.** A virtual thread is mounted on a **carrier**, an OS thread of a small pool. When it blocks, it is unmounted, and its stack is copied to the heap. This program was run on the laptop with JDK 25:

```java
import java.time.Duration;
import java.util.concurrent.Executors;
public class ManyThreads {
    public static void main(String[] args) {
        long start = System.nanoTime();
        try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
            for (int i = 0; i < 10_000; i++)
                pool.submit(() -> { Thread.sleep(Duration.ofSeconds(1)); return 1; });
        }                                                   // close() waits for all tasks
        System.out.printf("%.1f s%n", (System.nanoTime() - start) / 1e9);
    }
}
```

```go
package main

import (
	"fmt"
	"sync"
	"time"
)

func main() {
	start := time.Now()
	var wg sync.WaitGroup
	for i := 0; i < 10_000; i++ {
		wg.Add(1)
		go func() { defer wg.Done(); time.Sleep(time.Second) }()
	}
	wg.Wait()
	fmt.Printf("%.1f s\n", time.Since(start).Seconds())
}
```

Both finish 10,000 tasks of one second a little over one second: 1.2 s in Java and 1.1 s in Go. A pool with 200 normal threads would need 10,000 / 200 = 50 seconds.

Three rules for virtual threads:

- Do not pool them. Create one per task.
- They remove the natural limit. 200 threads used to protect the database from more than 200 queries. Now 10,000 arrive. Use a **semaphore** for each dependency.
- **Pinning**: a virtual thread that cannot leave its carrier blocks an OS thread. In Java 21 to 23 this happened when it blocked inside `synchronized`. Java 24 removed that case. Native calls still pin.

## Which one to choose
- A normal business API with some hundred requests at once: threads. Simple code and simple debugging win.
- Thousands of open, mostly idle connections, or a proxy: event loops or M:N.
- Heavy computation: processes or threads, about one per core, behind a queue. No I/O model makes the CPU faster.
- Often the language decides: Go and new Java have M:N. In Python, choose between `asyncio` and processes with threads.

```real
Where: A Node.js service that answers 2,000 requests per second with one process per core. It also offers a CSV export.
Problem: An export of 80 MB blocked the loop for 1.5 seconds. The health check on the same loop timed out, the platform restarted the process, and all other users of it got errors.
Fix: The export goes to a queue and a separate worker service. The response is a link. Loop lag above 100 ms raises an alert.
Problem: A Java team switched to virtual threads and removed the thread pool. In the next peak, 6,000 requests asked for one of 30 database connections, and most of them timed out.
Fix: A semaphore in front of the database with 60 permits, so 30 requests use a connection and at most 30 wait. Everybody else gets a fast "busy" answer.
Story: On 2 July 2019, one new firewall rule at Cloudflare contained a regular expression that backtracked heavily. CPU use rose to nearly 100% on its servers worldwide, and the service was down for 27 minutes. A protection against too much CPU use by a regular expression had been removed by mistake some weeks before. | https://blog.cloudflare.com/details-of-the-cloudflare-outage-on-july-2-2019/
```

@@lesson async and await from the inside: state machines, cancellation, backpressure
`async` code looks like normal code that pauses. This lesson shows what the compiler or interpreter really builds, and then the four things that go wrong in production: cancellation, timeouts, lost tasks and missing limits.

## A coroutine is a state machine
Take this function:

```python
async def order_page(user_id):
    user = await get_user(user_id)        # pause 1
    orders = await get_orders(user)       # pause 2
    return render(user, orders)
```

A normal function keeps its variables on the stack, and the stack disappears when it returns. A coroutine must survive a pause. So its local variables and its position move into an **object on the heap**. Written by hand, it is this:

```python
class OrderPage:
    def __init__(self, user_id): self.state, self.user_id = 0, user_id
    def resume(self, value):                    # the loop calls this
        if self.state == 0:
            self.state = 1
            return "wait", ("get_user", self.user_id)
        if self.state == 1:
            self.user, self.state = value, 2    # value = result of the wait
            return "wait", ("get_orders", self.user)
        return "done", f"page of {self.user} with {value}"
page = OrderPage(7)
print(page.resume(None))           # ('wait', ('get_user', 7))
print(page.resume("Asha"))         # ('wait', ('get_orders', 'Asha'))
print(page.resume([11, 12]))       # ('done', 'page of Asha with [11, 12]')
```

```graph
node State 0 0 0
node State 1 1 0
node State 2 2 0
node Finished 3 0
State 0 -> State 1: await user
State 1 -> State 2: await orders
State 2 -> Finished: return
```

C#, Rust and C++20 compilers create such a machine from the source. Python and JavaScript keep a frame object with the position. The cost is one small object per paused call, not a thread with a stack.

Two consequences:

- Calling an `async` function in Python only **creates** this object. Nothing runs until somebody awaits it or makes a task of it. In JavaScript it runs at once up to the first `await`.
- `async` spreads: a function that awaits must be `async` itself, and so must its caller. A normal function in between breaks the chain. Goroutines and virtual threads do not have this problem.

## await does not mean parallel
```python
import asyncio, time
async def call(name):
    await asyncio.sleep(0.1)                     # stands for a network call
    return name
async def main():
    t = time.perf_counter()
    a = await call("price"); b = await call("stock"); c = await call("reviews")
    print(f"one after the other: {time.perf_counter() - t:.1f} s")     # 0.3 s
    t = time.perf_counter()
    a, b, c = await asyncio.gather(call("price"), call("stock"), call("reviews"))
    print(f"together: {time.perf_counter() - t:.1f} s")                # 0.1 s
asyncio.run(main())
```

Each `await` in the first part finishes before the next line starts. This is the most common performance mistake in async code.

And a race is still possible. Between two `await` points nothing else runs on this loop, so `counter += 1` is safe. But `value = await read(); await write(value + 1)` is a read-modify-write with a gap in the middle. Use `asyncio.Lock`, or a single atomic operation in the database.

## Cancellation and timeouts
A user closes the page, or the time is over. The work behind it should stop. In `asyncio`, cancelling means: the exception `CancelledError` is raised **at the current `await`** of the task.

```seq
Caller -> Task: start, with a timeout of 1 s
Task -> Database: query, waiting
note: 1 second passes
Caller -> Task: cancel
note: CancelledError is raised at the await
Task -> Database: finally block: close or clean up
Task --> Caller: cancelled, the caller sees TimeoutError
```

Rules:

- Clean up in `finally` or `async with`, and let the exception continue. A bare `except:` that swallows it makes the task impossible to stop.
- Cancellation is **cooperative**. Code without an `await`, or work in a thread (`to_thread`), does not stop. The thread runs to its end.
- A connection that was cancelled in the middle of a request is in an unknown state. The answer may still arrive. Close it, do not put it back into the pool.
- Stopping the waiting does not stop the server on the other side. A payment may still happen after your timeout. That is why retries need an idempotency key.

Give a **deadline** to the whole request, not a new timeout to each step. With three calls and "2 s each", the user can wait for 6 seconds. With a deadline of 2 seconds, each step gets what is left. Go passes this in a `context.Context`; gRPC sends it to the next service.

## Structured concurrency
"Start a task and forget it" causes three bugs: its error is never seen, it continues after the request is over, and in Python it can even disappear, because the event loop keeps only a weak reference to a task.

**Structured concurrency** has one rule: tasks live inside a block, and the block ends only when all of them have ended. If one fails, the others are cancelled.

```python
import asyncio
async def stock():
    await asyncio.sleep(0.05); raise ValueError("stock service failed")
async def reviews():
    try: await asyncio.sleep(10); return "reviews"
    except asyncio.CancelledError: print("reviews cancelled"); raise
async def main():
    try:
        async with asyncio.timeout(1), asyncio.TaskGroup() as group:
            group.create_task(stock())
            group.create_task(reviews())
    except* ValueError as errors:
        print("page failed:", errors.exceptions[0])
asyncio.run(main())
# reviews cancelled
# page failed: stock service failed
```

Python has `TaskGroup` since 3.11. Kotlin has `coroutineScope`. Go uses the package `errgroup` with a context. Java has `StructuredTaskScope`, still a preview up to Java 27; Java 28 is planned to make it final. With plain `gather`, a failure is reported, but the other tasks keep running.

## Limit the fan-out
Async makes it easy to start 50,000 calls at once. The other side is not happy: ports, file descriptors and memory run out, or you attack your own database.

```python
import asyncio
running = peak = 0
async def fetch(i):
    global running, peak
    running += 1; peak = max(peak, running)
    await asyncio.sleep(0.01)
    running -= 1
async def main():
    limit = asyncio.Semaphore(20)
    async def guarded(i):
        async with limit: await fetch(i)
    async with asyncio.TaskGroup() as group:
        for i in range(500): group.create_task(guarded(i))
    print("never more than", peak)               # never more than 20
asyncio.run(main())
```

```go
package main

import (
	"fmt"
	"sync"
	"sync/atomic"
	"time"
)

func main() {
	limit := make(chan struct{}, 20) // a buffered channel as a semaphore
	var wg sync.WaitGroup
	var running, peak atomic.Int32
	for i := 0; i < 500; i++ {
		limit <- struct{}{} // waits here: no 21st goroutine
		wg.Add(1)
		go func() {
			defer func() { <-limit; wg.Done() }()
			n := running.Add(1)
			for p := peak.Load(); n > p && !peak.CompareAndSwap(p, n); p = peak.Load() {
			}
			time.Sleep(10 * time.Millisecond)
			running.Add(-1)
		}()
	}
	wg.Wait()
	fmt.Println("never more than 20:", peak.Load() <= 20)
}
```

The two differ. The Python version creates 500 task objects first, and they wait. For millions of items, use a fixed number of workers that read from an `asyncio.Queue(maxsize=100)`.

## Backpressure
**Backpressure** means that a slow receiver can slow down the sender. In a chain of steps, every buffer needs a limit, and a full buffer must make the step before it wait.

A typical leak: a WebSocket server calls `send()` for each message without waiting. For a user on a slow phone, the messages stay in the memory of the server. 2,000 slow users with 5 MB each are 10 GB. In `asyncio` streams you call `await writer.drain()` after `write()`. In Node, `write()` returns `false`, and you wait for the `drain` event. For live data, it is often better to drop old messages for slow clients, or to disconnect them.

```real
Where: A product page that calls six services with `gather`. Under normal load it takes 80 ms.
Problem: One service hung. Users left after 3 seconds and reloaded. The old requests kept running, because nothing cancelled them. Memory rose until the process was killed.
Fix: One deadline of 1 second for the page, a task group that cancels the rest, and default content for the parts that are not essential.
Problem: A nightly job started 40,000 HTTP calls at once and failed with "Too many open files" at about 1,000.
Fix: A semaphore of 50. The job then took 4 minutes and never failed again. The partner's server also stopped blocking the address.
Story: On 20 March 2023 OpenAI took ChatGPT offline. In the async Redis client library, a request that was cancelled at the wrong moment left its answer in a shared connection, and the next, unrelated request could receive it. Some users saw data of others. Payment details of 1.2% of the Plus subscribers active in a nine-hour window may have been visible. | https://openai.com/index/march-20-chatgpt-outage/
```
@@lesson Shared memory, actors and channels: three ways to organise it
Locks protect data that everybody can reach. Two other models avoid the question: **nobody else can reach the data**. You send messages instead.

| Model | Idea | Known from |
|---|---|---|
| Shared memory | Data is shared, locks protect it | Java, C++, Python threads |
| **Actor** | Each actor owns its data and has a mailbox. It handles one message at a time | Erlang, Elixir, Akka |
| **CSP** (channels) | Independent tasks, connected by channels. The channel has the name, not the receiver | Go, Kotlin channels |

The Go community has a sentence for it: "Do not communicate by sharing memory; instead, share memory by communicating."

## The actor, step by step
1. Somebody puts a message in the **mailbox** of the actor and continues at once.
2. The actor takes one message, changes its own private state, and perhaps sends messages to others.
3. Only then does it take the next message.

There is no lock around the state, because only one thread ever touches it. The mailbox itself is a synchronised queue: the lock did not vanish, it moved into a tested component.

```graph
node Player A 0 0 user
node Player B 0 1 user
node Mailbox 1 0.5 queue
node Game room actor 2 0.5
node Room state 3 0.5 store
Player A -> Mailbox: move
Player B -> Mailbox: move
Mailbox -> Game room actor: one by one
Game room actor -> Room state: owns
```

```seq
Player A -> Mailbox: move 1
Player B -> Mailbox: move 2
Mailbox -> Actor: move 1
note: The actor changes the state. Move 2 waits
Mailbox -> Actor: move 2
```

The same small bank account as an actor. `withdraw` is check-then-act, and it is safe without a lock:

```python
import queue, threading
class AccountActor:
    def __init__(self, balance):
        self.box = queue.Queue(maxsize=1000)
        self.thread = threading.Thread(target=self._run, args=(balance,))
        self.thread.start()
    def _run(self, balance):                    # only this thread sees balance
        while (msg := self.box.get()) is not None:
            amount, reply = msg
            ok = balance >= amount
            if ok: balance -= amount
            reply.put((ok, balance))
    def withdraw(self, amount):
        reply = queue.Queue(1)
        self.box.put((amount, reply))
        return reply.get(timeout=1)
    def stop(self):
        self.box.put(None); self.thread.join()
account = AccountActor(100)
print(account.withdraw(70), account.withdraw(70))    # (True, 30) (False, 30)
account.stop()
```

```java
import java.util.concurrent.*;
public class AccountActor implements AutoCloseable {
    private long balance;                                         // used only by the one thread below
    private final ExecutorService box = Executors.newSingleThreadExecutor();
    AccountActor(long balance) { this.balance = balance; }
    Future<Boolean> withdraw(long amount) {
        return box.submit(() -> {
            if (balance < amount) return false;
            balance -= amount;
            return true;
        });
    }
    @Override public void close() { box.close(); }
    public static void main(String[] args) throws Exception {
        try (var account = new AccountActor(100)) {
            var first = account.withdraw(70);
            var second = account.withdraw(70);
            System.out.println(first.get() + " " + second.get()); // true false
        }
    }
}
```

```go
package main

import "fmt"

type request struct {
	amount int
	reply  chan bool
}

func account(balance int, box <-chan request) {
	for r := range box { // only this goroutine sees balance
		ok := balance >= r.amount
		if ok {
			balance -= r.amount
		}
		r.reply <- ok
	}
}

func main() {
	box := make(chan request)
	go account(100, box)
	for i := 0; i < 2; i++ {
		r := request{70, make(chan bool, 1)}
		box <- r
		fmt.Println(<-r.reply) // true, then false
	}
	close(box)
}
```

## Channels
A Go channel is a queue with a lock and two waiting lists.

| | Send | Receive |
|---|---|---|
| Unbuffered | Waits until a receiver takes it. The two meet | Waits for a sender |
| Buffered with room | Puts the value in and continues | Takes the oldest |
| Buffered and full | Waits: backpressure | Takes the oldest |
| Closed | **Panic** | Gives the rest, then zero values at once |

`select` waits for several channels at the same time, for example for a result or a timeout. A frequent bug is the **goroutine leak**: a goroutine sends its result to a channel, but the receiver gave up after a timeout. The sender waits forever. A buffer of one place solves it.

## What messages do not solve
- **Deadlock**: actor A asks B and waits, B asks A and waits. Avoid waiting for replies inside an actor.
- **A slow actor**: one actor handles, say, 50,000 messages per second. If 60,000 arrive, the mailbox grows until the memory is full. Mailboxes need a limit too.
- **Order between senders**: messages from A arrive in A's order, but A and B are mixed.
- **Rules across two actors**, such as a transfer between two accounts. That needs a protocol with several messages, or a different cut.

## When to choose which
Use a lock when several threads need a quick look at the same data. Use an actor or an owner thread when the state is complex and belongs to one thing: a game room, a chat channel, a device, a document that several people edit. Use channels for pipelines: read, transform, write.

## What this means for a design
The actor idea also works across machines. "All messages for room 42 go to the server that owns room 42" makes the room state simple: one writer, no locks, a clear order. A Kafka partition does the same: one consumer per partition, so events with the same key are handled one by one. The price is the hot key: one room or one customer cannot be faster than one thread.

```real
Where: A document editor for several people. The first version kept each document in Redis, and every server changed it under a Redis lock.
Problem: With 30 people in one document, most time was spent waiting for the lock. When a server paused, its lock expired and two servers wrote at once. Text was lost.
Fix: One owner per document. A routing layer sends all connections of a document to the same server, and one task applies the changes in order. If the server dies, another one takes over from the saved log.
Problem: A company-wide document with 2,000 readers made its owner task slow, because it sent each change to everybody itself.
Fix: The owner only orders the changes. Separate tasks send them to groups of readers.
Story: Discord runs one Elixir process per chat server, which sends each event to all online members. For groups with up to 30,000 users online, publishing one event could take 900 ms to 2.1 s. They moved the sending work to helper processes on each machine, spread by the number of cores. | https://discord.com/blog/how-discord-scaled-elixir-to-5-000-000-concurrent-users
```

@@lesson Beyond one process: why your lock does not protect two servers
A mutex is a variable in the memory of one process. Start a second copy of the service, and it has its own variable. Both copies can hold "the lock" at the same time.

```graph
node Request 1 0 0 user
node Request 2 0 1 user
node Server A, own lock 1 0
node Server B, own lock 1 1
node Seat 12 2 0.5 store
Request 1 -> Server A, own lock: book seat
Request 2 -> Server B, own lock: book seat
Server A, own lock -> Seat 12: free, so book
Server B, own lock -> Seat 12: free, so book
```

Even with one server you may have several processes: Gunicorn with 4 workers, a Node cluster, or the old and the new version during a deployment. So the decision must happen where the data is: in the database. Storage Engines explains how row locks and row versions work inside. Here is what your code does with them.

## Three ways to be safe in the database
```sql
-- 1. Atomic update: the check and the change are one statement
UPDATE seats SET user_id = 7 WHERE id = 12 AND user_id IS NULL;   -- 1 row: yours, 0 rows: taken

-- 2. Pessimistic: lock the row first, then think
BEGIN;
SELECT balance FROM accounts WHERE id = 7 FOR UPDATE;             -- others wait here
UPDATE accounts SET balance = 30 WHERE id = 7;
COMMIT;

-- 3. Optimistic: no lock, but notice a change
SELECT title, version FROM docs WHERE id = 5;                     -- version 7
UPDATE docs SET title = 'New', version = 8 WHERE id = 5 AND version = 7;   -- 0 rows: start again
```

| | Pessimistic | Optimistic |
|---|---|---|
| Assumes | Conflicts are common | Conflicts are rare |
| A conflict costs | Waiting | Doing the work again |
| Danger | Long locks, deadlocks | Many retries on a hot row |
| Across user thinking time | No: never hold a lock while a person types | Yes: send the version to the browser and back |
| In HTTP | | `ETag` and `If-Match`, answer 412 on conflict |

A runnable optimistic update with a retry limit. Four threads each add 1 to the same row 50 times:

```python
import os, random, sqlite3, tempfile, threading, time
path = os.path.join(tempfile.mkdtemp(), "shop.db")
def connect(): return sqlite3.connect(path, timeout=10, isolation_level=None)
db = connect()
db.execute("CREATE TABLE stock (id INTEGER PRIMARY KEY, n INTEGER, version INTEGER)")
db.execute("INSERT INTO stock VALUES (1, 0, 0)")
conflicts = []
def add_one(con):
    for attempt in range(1000):
        n, version = con.execute("SELECT n, version FROM stock WHERE id = 1").fetchone()
        changed = con.execute("UPDATE stock SET n = ?, version = ? WHERE id = 1 AND version = ?",
                              (n + 1, version + 1, version)).rowcount
        if changed == 1: return
        conflicts.append(1)                          # somebody was faster
        time.sleep(random.uniform(0, 0.002))
    raise RuntimeError("too many conflicts")
def worker():
    con = connect()
    for _ in range(50): add_one(con)
    con.close()
threads = [threading.Thread(target=worker) for _ in range(4)]
for t in threads: t.start()
for t in threads: t.join()
print(db.execute("SELECT n FROM stock").fetchone()[0])     # 200, no update is lost
```

This is the CAS loop from the lesson on lock-free code, with a row in place of a memory cell.

## The same request twice
A client sends a payment, the answer is lost, and the client sends it again. No lock helps, because the requests may be a minute apart. The operation must be **idempotent**: doing it twice has the effect of doing it once.

The client creates a key per intended action. The server inserts the key into a table with a **unique constraint**, in the same transaction as the work.

```seq
Client -> Server: POST /payments, key k1
Server -> Database: INSERT key k1, and the payment
Database --> Server: committed
Server --> Client: the answer is lost
Client -> Server: POST /payments, key k1 again
Server -> Database: INSERT key k1
Database --> Server: unique constraint violated
Server --> Client: the saved answer of the first try
```

Two copies that arrive at the same moment are also safe: the second insert waits for the first transaction, and then fails.

## When the work is outside the database
"Only one server may run the nightly job." Now a **distributed lock** seems natural: a key in Redis or etcd with an expiry time. The expiry is needed, because a crashed owner cannot release the lock. But the expiry also opens a hole:

1. Server A gets the lock for 30 seconds.
2. A stops for 40 seconds: a garbage collection, a virtual machine that is moved, a throttled container.
3. The lock expires. Server B gets it and starts to write.
4. A wakes up. It does not know that time has passed, and writes too.

A check "do I still have the lock?" before each write does not close the hole, because A can stop between the check and the write. The safe solution is a **fencing token**: each new owner gets a higher number, every write carries it, and the **storage** refuses a number lower than one it has already seen. System Design has the picture in the lesson on building blocks, and Distributed Systems From the Inside covers leases and consensus.

Ask what the lock is for. If it only avoids double work, such as sending a report twice, a simple Redis lock is fine. If a mistake destroys data, use a fencing token or a constraint in the database.

## Which tool at which distance
| Who competes | Tool |
|---|---|
| Threads in one process | Mutex, atomic, actor |
| Processes on one machine | File lock (`flock`), a semaphore in shared memory |
| Servers with one database | Atomic update, row lock, version column, unique constraint |
| Servers with an outside effect | Idempotency key, lease with fencing token |
| Many regions | One home region per key, consensus, or data types that merge |

```real
Where: A clinic's booking service. It ran on one server, with a Java `synchronized` method around "check the slot, then book".
Problem: The team added a second server before the flu season. In the first week, 14 patients had the same slot as somebody else. No error was logged, and every test passed, because tests started one server.
Fix: A unique index on (doctor, start time). The second insert fails, and the app shows "just taken". The `synchronized` was then removed, because it protected nothing.
Problem: The nightly invoice job ran under a Redis lock with 60 seconds. When the data grew, the job took 90 seconds, a second server started it too, and 300 customers got two invoices.
Fix: A unique constraint on (customer, month) for invoices. The lock stays to avoid wasted work, and the owner extends it while it runs.
Story: In October 2025 an automation of Amazon DynamoDB in one region ran into a race. One worker was very slow and wrote an old DNS plan over a newer one, because its check for "is my plan newer?" was already out of date. Another worker then deleted that old plan. The result was an empty DNS record, so clients could not find the database. | https://aws.amazon.com/message/101925/
```

@@lesson Finding concurrency bugs: dumps, sanitizers and symptoms
These bugs disappear when you add a log line, and they never happen on your laptop. So you need tools that look at the structure and not at the result.

## Start with one question: is the CPU busy?
```graph
node Slow service 1 0 bad
node CPU high 0 1
node CPU low 2 1
node Profile on-CPU 0 2
node Dump all threads 2 2
Slow service -> CPU high: busy
Slow service -> CPU low: waiting
CPU high -> Profile on-CPU: what runs?
CPU low -> Dump all threads: who waits?
```

```timeline
unit ms
One request: 0-3 CPU; 3-200 waits for a lock; 200-202 CPU; 202-500 waits for the database
```

A thread is either **on-CPU** (it computes) or **off-CPU** (it waits). A normal CPU profiler shows only the first kind. A request that takes 500 ms with 5 ms of CPU is invisible there. For the other 495 ms, you need stack dumps, traces, or an off-CPU profile.

## Symptoms and first suspects
| You see | Likely | Check |
|---|---|---|
| CPU 100%, little work done | Endless loop, livelock, spinning, garbage collection | CPU profile, GC log |
| CPU high in kernel mode | Many small system calls, many switches | `vmstat 1`, `pidstat -w` |
| CPU low, slow, all requests | Pool is full, a lock, a slow dependency | Thread dump, active and queued tasks |
| CPU low, **no** progress | Deadlock, lost wake-up, lost permits | Two dumps, 10 s apart |
| Fast on average, terrible p99 | Throttling, lock with long holds, GC, blocked event loop | `cpu.stat`, loop lag, GC log |
| Number of threads grows | No timeout, a new pool per request, leaked goroutines | Thread count over time, names in the dump |
| Slower with more cores | Competition for one line or lock | `perf`, throughput at 1, 2, 4, 8 threads |
| Wrong numbers, rarely | Race | ThreadSanitizer, stress test, review |

## Take a dump
| | Command | Notes |
|---|---|---|
| Java | `jstack PID` or `jcmd PID Thread.print` | Finds deadlocks itself. For virtual threads: `jcmd PID Thread.dump_to_file -format=json out.json` |
| Python | `py-spy dump --pid PID` | From outside, no change to the program. Or `faulthandler` inside |
| Python asyncio | `python -m asyncio pstree PID` | Since 3.14. Shows which task waits for which |
| C, C++ | `gdb -p PID -batch -ex "thread apply all bt"` | Needs debug symbols for good names |
| Go | Send `SIGQUIT`, or `/debug/pprof/goroutine?debug=2` | Lists all goroutines and how long they wait |
| Linux | `cat /proc/PID/task/*/wchan` | The kernel function in which each thread sleeps |

Take **three dumps, a few seconds apart**. One dump is a photo. If the same 200 threads stand at the same line in all three, you have found the place.

## Reading a deadlock
Two threads were made to lock `a` and `b` in opposite order. In Java, `jstack` gives the answer directly (shortened real output, JDK 25):

```
Found one Java-level deadlock:
=============================
"one":
  waiting to lock monitor 0x00000238a9869f90 (object 0x000000071541db70, a java.lang.Object),
  which is held by "two"
"two":
  waiting to lock monitor 0x00000238cb885c10 (object 0x000000071541db60, a java.lang.Object),
  which is held by "one"
```

The same program in C++, seen with gdb (shortened). Remember the three states of the futex: `expected=2` means "taken, and somebody waits".

```
Thread 2
#0  futex_wait (private=0, expected=2, futex_word=0x555555559080 <b>)
#3  ___pthread_mutex_lock (mutex=0x555555559080 <b>)
#7  operator() at dead.cpp:6
Thread 1
#0  futex_wait (private=0, expected=2, futex_word=0x555555559040 <a>)
#3  ___pthread_mutex_lock (mutex=0x555555559040 <a>)
#7  main () at dead.cpp:7
```

Thread 2 wants `b`, thread 1 wants `a`. Look at the code above these lines: each holds what the other one wants.

## ThreadSanitizer
**ThreadSanitizer** (TSan) is built into gcc and clang (`-fsanitize=thread`) and into Go (`go test -race`). It records, for each memory location, which thread touched it last, and checks whether a happens-before relation exists. So it finds a race **even when the result was right in this run**.

The counter program from the lesson on race conditions printed 2,000,000, which is correct. TSan still reports (shortened):

```
WARNING: ThreadSanitizer: data race (pid=456)
  Read of size 8 at 0x555555558020 by thread T2:
    #0 work() race.cpp:4
  Previous write of size 8 at 0x555555558020 by thread T1:
    #0 work() race.cpp:4
  Location is global 'counter' of size 8
```

It also reports a **possible** deadlock. In this test, one thread locked `a` then `b` and ended. Only later another thread locked `b` then `a`. Nothing hung, and TSan still said:

```
WARNING: ThreadSanitizer: lock-order-inversion (potential deadlock)
  Cycle in lock order graph: M0 => M1 => M0
```

Its limits: it sees only code that runs, the program becomes roughly 5 to 15 times slower and needs more memory, and it finds data races, not logic races such as check-then-act with two separate locks. Run it in the nightly tests, not in production. Java has no such tool built in; use `jcstress` for small pieces and reviews for the rest.

## Make rare bugs frequent
- **Start together.** Let all threads wait at a barrier, so that they really hit the code at once.
- **Repeat.** One bad case in 10,000 is likely to appear in 100,000 runs, and very unlikely in one.
- **Widen the gap.** Put a random short sleep between the read and the write. If the test now fails, the bug was always there.
- **Check a rule, not a value.** "The sum of all accounts is unchanged" holds for every order of events.
- **Change the machine.** More threads than cores, a container with half a CPU, and ARM hardware each show different bugs.

```python
import threading
def stress(action, threads=8, rounds=200):
    gate = threading.Barrier(threads)
    errors = []
    def run():
        for _ in range(rounds):
            gate.wait()                     # everybody starts at the same moment
            try: action()
            except Exception as e: errors.append(e)
    ts = [threading.Thread(target=run) for _ in range(threads)]
    for t in ts: t.start()
    for t in ts: t.join()
    return errors
hits, lock = 0, threading.Lock()
def action():
    global hits
    with lock: hits += 1
print(stress(action), hits)                 # [] 1600
```

## Where does the waiting time go?
```bash
perf top -p PID                    # functions that use the CPU now
perf record -g -p PID -- sleep 10  # with call stacks; then: perf report
perf stat -e context-switches,cpu-migrations -p PID -- sleep 10
offcputime-bpfcc -p PID 10         # off-CPU time by stack, from the bcc tools
```

Java Flight Recorder shows lock waits with stacks (event `jdk.JavaMonitorEnter`) and is cheap enough for production. Go has a mutex and a block profile in `pprof`.

> Prevention is cheaper than all of this: name your threads and pools, put a timeout on every wait, export active, idle and queued for each pool, and log when a lock was held for more than 100 ms.

```real
Where: An invoice service in Java. Every few days it stops answering. A restart helps, so for weeks somebody restarted it.
Problem: The restart destroyed the evidence. Nobody knew where the threads were waiting.
Fix: A script that takes three thread dumps and a heap histogram before each restart. The first dump showed 200 threads in `socketRead`, called from a PDF service client without a timeout.
Problem: After adding the timeout, one test failed about once a week. The team marked it as "flaky" and ran it again each time.
Fix: They looped the test 5,000 times with a barrier at the start. It failed in 12 runs: a real race in the cache of PDF templates, which had also produced wrong headers for customers.
Story: Uber built a system that looks for data races in its Go code while the code runs. In six months it found about 2,000, and 210 developers fixed about 1,100 of them. The article lists the repeating patterns behind them. | https://www.uber.com/blog/data-race-patterns-in-go/
```
@@lesson Sizing a server: connections, requests and the language you use
"How many users can one server handle?" is a common question in a design interview. There are three different numbers behind it, and each has its own limit:

| Number | Limited by | Order of magnitude for one normal server |
|---|---|---|
| **Open connections** | Memory, file descriptors | 10,000 to 1,000,000 |
| **Requests in progress** | Threads, connection pools, memory per request | 100 to 10,000 |
| **Requests per second** | CPU time per request | 100 to 100,000 |

These ranges are rough. The method below is more useful than the numbers.

## The myth of 65,535 connections
A TCP connection is identified by four values: client address, client port, server address, server port. A server on port 443 uses **one** port for all clients. So the 16-bit port number does not limit how many clients it can accept.

The limit exists on the **other** side. A proxy that opens connections to one backend address and port has a fixed target, a fixed own address, and only its own port can vary. Linux uses about 28,000 local ports by default (32768 to 60999). After closing, a port may wait for 60 seconds (TIME_WAIT). Without connection reuse, that is about 28,000 / 60 = 470 new connections per second to one backend. The fix is keep-alive with a connection pool, or more addresses.

The real limits of a server:

- **File descriptors**: each socket is one. The soft limit is often 1,024. Check with `ulimit -n`.
- **Kernel memory**: a few KB for an idle socket, much more when buffers are full.
- **Program memory**: TLS state, read buffer, user session. Often 10 to 50 KB, and usually the largest part.

WhatsApp reported in 2012 that one server held 2,277,845 open sockets, with 24 logical CPUs and about 103 GB of RAM. That is about 45 KB of RAM per connection.

## Worked example 1: a request and response API
Given: 3,000 requests per second at the peak. Each takes 120 ms, of which 4 ms is CPU and 10 ms is time with a database connection. Machines have 8 cores.

```
In progress:      3,000 x 0.120 s = 360 requests       (Little's law)
CPU needed:       3,000 x 0.004 s = 12 cores
Machines:         12 cores / 8 = 1.5, at 100% use. Too tight.
With 4 machines:  32 cores, 12 used = 37.5%
One machine dies: 24 cores, 12 used = 50%              still fine
Per machine then: 1,000 requests/s, 120 in progress
Threads:          120 plus reserve = about 200 per machine
DB connections:   3,000 x 0.010 s = 30 busy in total
Pool:             15 per machine, 60 in total, 45 after a failure
```

```bars
max 100
4 machines, CPU use: 37.5 %
3 machines, CPU use: 50 %
2 machines, CPU use: 75 %
```

**Which model?** 120 requests in progress per machine is easy for threads. There is no reason for async here. Say this in the interview: it shows that you decide from numbers.

**What breaks first?** The slowest dependency. If one call becomes slow and requests take 2 s instead of 120 ms, one of three machines needs 1,000 × 2 = 2,000 threads. It has 200, and they are full after 0.2 s. So: a timeout, a separate limit per dependency, and quick errors when the pool is full.

**Why not run at 90% CPU?** Because waiting time explodes near full use. For random arrivals, random service times and one worker, the average time in the system is `service time / (1 - use)`. With 4 ms of work:

```bars
50% use: 8 ms
75% use: 16 ms
90% use: 40 ms
99% use: 400 ms
```

Several workers with one shared queue behave better, but the shape is the same.

## Worked example 2: live connections
Given: 1 million phones hold a WebSocket. Each sends a heartbeat every 30 seconds. We assume 20 KB per connection.

```
Memory:       1,000,000 x 20 KB  = 20 GB in total
Heartbeats:   1,000,000 / 30 s   = 33,333 messages per second
Per node:     at most 100,000    = 2 GB, 3,333 heartbeats per second
Nodes:        10, plus 2 spare   = 12
Normal day:   1,000,000 / 12     = about 83,000 per node
```

A machine with 16 GB of RAM could hold 500,000 connections (10 GB). Then 2 nodes and 1 spare would be enough. Why not? Because of the bad day. When a node dies, its clients reconnect at once, and each new TLS connection costs CPU, say 1 ms. All nodes have 8 cores:

| | 3 large nodes | 12 small nodes |
|---|---|---|
| Clients that reconnect | 333,000 | 83,000 |
| CPU time for that | 333 s | 83 s |
| Cores that are left | 2 × 8 = 16 | 11 × 8 = 88 |
| All at once: CPU at 100% for | **21 s** | about 1 s |
| Random delay up to 30 s: CPU use | 69% | 3% |

During the 21 seconds, clients time out and try again, which adds even more work. So the nodes may never recover by themselves.

```timeline
unit s
3 large nodes, no delay: 0-21! CPU at 100%; 21-30! more retries
12 small nodes, random delay: 0-30 about 2,800 new connections per second
```

Smaller nodes and a random delay in the client are parts of the design, not details.

**Which model?** Idle connections by the hundred thousand: event loops, Go, Erlang or virtual threads. One OS thread each is out of the question.

## Choosing the model
```graph
node What dominates? 1 0
node CPU work 0 1
node Hundreds waiting 1 1
node Thousands idle 2 1
node Workers = cores 0 2
node Thread pool 1 2
node Loop or M:N 2 2
What dominates? -> CPU work
What dominates? -> Hundreds waiting
What dominates? -> Thousands idle
CPU work -> Workers = cores
Hundreds waiting -> Thread pool
Thousands idle -> Loop or M:N
```

## What your language gives you
| | Python | Java | C++ | Go | Node.js |
|---|---|---|---|---|---|
| Threads run code in parallel | Not in the default build (GIL). Yes in the free-threaded build | Yes | Yes | Yes | One main thread, plus `worker_threads` |
| Light tasks | `asyncio` | Virtual threads (21) | C++20 coroutines and a library | Goroutines | Promises |
| CPU work | `multiprocessing`, NumPy and other C code | Pool with one thread per core | Threads | Goroutines | Worker threads or processes |
| Unsafe sharing means | Wrong results | Wrong or old values | **Undefined behaviour** | Wrong results or damaged memory, a map can crash the program | Races only across `await` |
| Ready tools | `queue.Queue`, `concurrent.futures` | `java.util.concurrent` | `std::mutex`, `std::atomic` | Channels, `sync` | libuv pool of 4 threads |
| Typical server | Several processes, each with threads or a loop | One process, many threads | One loop per core | One process | One process per core |

**The Python GIL in one paragraph.** The global interpreter lock lets one thread execute Python bytecode at a time. A thread gives it up while it waits for I/O, inside many C functions such as compression or NumPy operations, and after about 5 ms if others want it. So threads help for waiting, not for Python computation. Since 3.13 there is a second build without the GIL. In 3.14 it is officially supported, but still not the default, and single-threaded code is roughly 5 to 10% slower in it. Code that was safe only by accident will show its races there.

A consequence for sizing: a Python server on 8 cores needs about 8 processes to use the CPU. If each has a pool of 10 database connections, one machine opens 80. With 12 machines that is 960, which is too many for a default PostgreSQL with 100. A shared pooler such as PgBouncer solves this.

The details are in the topics about Python, Java, and C and C++.

## A checklist for the design interview
1. Requests per second × time = in progress.
2. Requests per second × CPU time = cores. Plan for 50 to 60% use, with one machine missing.
3. In progress × memory for each = RAM.
4. Busy connections = queries per second × query time. Compare it with the limit of the database.
5. What fills up first when a dependency is ten times slower?
6. What happens when all clients come back at once?

```real
Where: A sports app sends live scores over WebSockets. It has 12 nodes with 80,000 connections each on match days.
Problem: A deployment restarted all nodes within two minutes. All 960,000 phones reconnected again and again, the login service got 40 times its normal load, and the app was dark for 25 minutes of a final.
Fix: Restart one node at a time, and tell clients to leave in small groups before it stops. Clients wait a random time that grows after each failure. The session is resumed with a token, without calling the login service.
Problem: The nodes had free CPU and memory, but new connections failed at 65,000 per node. An old balancer in front used one source address for each node, and it ran out of local ports.
Fix: More source addresses on the balancer. The limit belonged to the client side of the connection, and here the balancer was the client.
Story: In January 2012 WhatsApp showed a single server with 2,277,845 open sockets, on FreeBSD and Erlang, with CPU and memory to spare. | https://blog.whatsapp.com/1-million-is-so-2011
```

@@lesson Mock interview: threads, locks and async
Answer aloud before you read. The interviewer takes one word of each answer and goes one level deeper.

## Chain 1: a counter that is wrong
**Two threads add one million each to a counter. You get 1.2 million. Why?**
`counter++` is load, add, store. Both threads load the same value, and one of the two additions is overwritten.

**I make the variable volatile in Java. Fixed?**
No. Now every read is fresh, but there is still a gap between the read and the write. I use `AtomicLong`, or a lock if other values must change together with it.

**How does the atomic version work without a lock?**
The CPU does read, add and write while it owns the cache line exclusively. On x86 it is `lock xadd`. Other cores wait for the line for that moment.

**So it is free?**
No. The line travels between the cores. With many threads on one counter, the total becomes slower than with one thread. If I only need a statistic, I use one counter per thread and add them up when reading.

A weak answer: "Python has the GIL, so it cannot happen there."

## Chain 2: inside a mutex
**What happens when you lock a mutex that is free?**
One compare-and-swap in user memory, from free to taken. No system call. Some tens of nanoseconds.

**And when it is taken?**
Usually it spins for a moment. Then it marks the lock as "has waiters" and calls the kernel, on Linux with futex. The thread sleeps and uses no CPU. The owner sees the mark at unlock and wakes one.

**What if the owner unlocks just before the other one falls asleep?**
The kernel compares the value of the lock again before it lets the thread sleep. It has changed, so the call returns at once and the thread tries again. Without that check, the wake-up would be lost.

**When would you use a spinlock?**
Almost never in an application. The wait must be shorter than a sleep and wake-up, and the owner must not lose its core. That is typical for a kernel.

A weak answer: "The mutex blocks the other threads," without how.

## Chain 3: the service that stops
**Your Java service answers nothing. CPU is at 2%. What do you do?**
Low CPU means the threads wait. I take three thread dumps, a few seconds apart, before anybody restarts it.

**All 200 request threads are in `getConnection`.**
The database pool is empty. The next question is who holds the connections. I look at the other threads and at the open transactions in the database.

**The connections are held by the same 200 threads.**
Then each request needs a second connection while it holds the first. This is a deadlock on a pool. For 200 threads with two connections each, only 201 connections would make it safe. The right fix is to use one connection per request.

**How do you find such a thing before production?**
A load test with a pool of one or two connections. And a timeout on `getConnection`, so that it becomes an error with a stack trace and not silence.

A weak answer: "I increase the pool to 500." The database would pay for it, and the circle would come back later.

## Chain 4: threads or async?
**We build a chat gateway for 200,000 users at the same time. Threads or async?**
Most connections are idle, so the cost of an idle connection decides. An OS thread for each is too much. I take an event loop, Go or Java virtual threads.

**How does one thread watch 50,000 sockets?**
With epoll. Each socket is registered once. When a packet arrives, the kernel puts its socket into the ready list. The loop asks for that list and gets only the active ones.

**A developer adds a password check with bcrypt to the loop. What happens?**
bcrypt takes, for example, 200 ms of CPU on purpose. For that time, no other connection of this loop is served. I move it to a thread pool with a limited size, and I measure loop lag.

**With virtual threads, is this problem gone?**
Partly. Each one that computes occupies a carrier, and there are about as many carriers as cores. Eight hashes on eight cores stop the others too. CPU work needs a limit in every model.

A weak answer: "Async is faster." It holds more waiting connections. It does not compute faster.

## Chain 5: the queue in between
**Your thread pool has 10 workers. Each task takes 100 ms. 150 tasks arrive per second. What happens?**
The pool finishes 100 per second. So 50 more wait after each second. After one minute, 3,000 tasks are waiting, and a new one waits 30 seconds.

**So you make the queue longer?**
That only makes the wait longer. I limit it to what is still useful, for example 20 tasks for 200 ms, and reject the rest at once. Then I look for the cause: more workers if the tasks wait for I/O, faster tasks, or more machines.

**How many workers, if a task computes 10 ms and waits 90 ms, on 4 cores?**
Up to 4 × (1 + 9) = 40 at full use, which gives 400 per second. I would start with about 25 to 30 and measure, because the database behind it may have a lower limit.

**The client gets a rejection. What should it do?**
Wait for a random and growing time, try a few times, then give up. If all clients retry at once, the rejection has only moved the peak.

A weak answer: "Autoscaling solves it." It takes minutes, and it does not help if the database is the limit.

## Chain 6: two servers
**You protected "book a seat" with a mutex. We now run three servers.**
The mutex protects one process. The decision must move to the database: an update with the condition that the seat is free, or a unique index on the seat.

**Why not a lock in Redis?**
It can expire while the owner is paused, and then two owners write. If I must use a lock, the storage has to check a rising token. For a seat, the row can protect itself, so I do not need a second system.

**The user clicks twice. Do you book two seats?**
The client sends a key for this booking. The key has a unique constraint and is saved in the same transaction. The second request gets the answer of the first.

**How would you test all this?**
Two instances against one real database, 50 requests for the same seat released together at a barrier, and the check that exactly one succeeded. Repeated a few thousand times.

A weak answer: "We use sticky sessions, so the same user always reaches the same server." Two different users want the same seat.

@@quiz
? Which of these does each thread have for itself, not shared with the other threads of the process?
- The global variables
+ The stack
- The heap
- The open files
! Local variables and return addresses live on a private stack. Heap, globals and file descriptors belong to the process.
? 2,000 sleeping threads reserve 8 MB of stack each on Linux. Why does the process not use 16 GB of RAM?
+ RAM is given per page at the first touch
- The kernel compresses unused stacks
- All threads share one stack until they run
- Sleeping threads are moved to swap at once
! The kernel only reserves addresses. In the test, each sleeping Python thread used about 16 KB of real memory.
? A 10 GB Redis process forks to save a snapshot. During the save, writes touch 30% of the pages. Roughly how much extra RAM is needed?
- 0 GB
- 10 GB
- 20 GB
+ 3 GB
! With copy-on-write, only pages that change after the fork are copied: 30% of 10 GB.
? What does a system call do that a normal function call does not?
- It copies the stack to the disk
- It always switches to another process
+ It switches the CPU to kernel mode
- It always puts the thread to sleep
! The thread enters the kernel through one fixed entry point. It sleeps only if it has to wait.
? What is the largest hidden cost of a context switch?
- Updating the clock
- Writing the old stack to disk
+ The new thread finds cold caches
- Saving 16 registers
! The direct work takes about a few microseconds. Loading the working data again from RAM can cost much more.
? A container has `cpu.max` of `50000 100000`. A single busy thread runs in it. What do you see?
- It is killed after 50 ms
+ It runs 50 ms, then stops for about 50 ms, again and again
- It runs all the time at half clock speed
- It runs normally, because one thread is below one core
! The two numbers are quota and period in microseconds. When the budget is used, the group waits for the next period.
? Counter = 5. A loads 5, B loads 5, A stores 6, B stores 6. What is this called?
- Priority inversion
- A deadlock
- A spurious wake-up
+ A lost update
! B overwrote A's result with a value based on old data. Two additions gave only one step.
? The race test prints the correct 2,000,000 with `-O2`. What do you conclude?
+ Nothing: the program still has a data race
- The race exists only in debug builds
- Two threads are safe, three are not
- The optimiser added a lock
! The compiler combined the loop into one addition, so the window became tiny. ThreadSanitizer still reports the race.
? This code uses a lock for the check and again for the change: `with lock: ok = seats > 0`, then `if ok: with lock: seats -= 1`. What is true?
- Both kinds of race
+ No data race, but still a race condition
- A data race, but no race condition
- It is correct
! Each access is ordered by the lock. But another thread can act between the two blocks, so one seat can be sold twice.
? What does compare-and-swap do?
+ It writes a new value only if the old value is still the expected one
- It swaps two variables of two threads
- It compares two locks and takes the free one
- It waits until another thread changes the value and then writes the new one
! It is one atomic step and tells you whether it worked. If not, you read again and retry.
? A thread locks a free futex-based mutex. How many system calls are needed?
- One for each waiting core
- 2
- 1
+ 0
! The fast path is a single compare-and-swap in user memory. The kernel is needed only to sleep or to wake somebody.
? `FUTEX_WAIT` gets an address and an expected value. Why the expected value?
- To make the lock recursive
- To choose which of the sleeping threads should wake up first
+ To avoid sleeping after the wake-up has already happened
- To store the ID of the owner
! If the owner unlocked in between, the word has changed. The kernel then refuses to sleep, and no wake-up is lost.
? Reads take 50 ns and happen on 32 cores. Why may a read-write lock not beat a mutex?
- Readers block each other by definition
- It always needs a system call
+ Each reader still changes the shared reader count
- It allows only one reader per core
! The cache line with the count travels between all cores. Read-write locks pay off when readers hold them for long.
? Why must `wait()` on a condition variable stand in a loop?
- The loop keeps the CPU cache warm
+ The condition may be false again when the thread runs
- `wait()` returns after one time slice, even without a notification
- The mutex is not held after waking up
! Spurious wake-ups are allowed, another thread may have taken the item, and `notify_all` wakes too many.
? A thread calls `notify_one`, but nobody is waiting. What happens?
+ The notification is lost
- It is saved for the next waiter
- The caller blocks
- The mutex is released
! A condition variable stores nothing. The state must be in normal data, checked under the mutex.
? A semaphore with 10 permits guards calls. After some days nothing works and the CPU is idle. Most likely cause?
- The semaphore has too many permits
- The semaphore is fair
- The calls became faster
+ Errors skip the `release`
! Each error loses one permit. After ten, all callers wait forever. Release in `finally`.
? Which tool fits "all 8 workers must finish step 1 before any starts step 2, for 100 rounds"?
+ Barrier
- Mutex
- Latch
- Atomic counter without waiting
! A barrier can be used again for each round. A latch opens once.
? Which reordering can happen even on x86?
- A load followed by a store
+ A store followed by a load of another address
- A store followed by another store
- A load followed by another load
! The store waits in the store buffer while the later load already reads the cache. ARM allows all four.
? Is `volatile int n; n++` safe with several threads in Java?
- Yes, but only for `int`
- No, because volatile hides the value from other threads
+ No, another thread can write between the read and the write
- Yes, because volatile locks the variable
! `volatile` gives visibility and order, not atomic read-modify-write. Use `AtomicInteger`.
? A C++ thread waits with `while (!done) {}` on a plain `bool`. What may happen in an optimised build?
- It is slower but always correct
- The compiler refuses to build it
- The kernel notices the loop and ends the thread after a time slice
+ It may loop forever, although another thread sets `done`
! It is a data race, so behaviour is undefined. The compiler may read the variable once. Use `std::atomic<bool>`.
? In the ABA problem, why does the compare-and-swap succeed wrongly?
- The CPU skips the comparison when many threads compete for the line
+ The value is the same again, although things changed in between
- Two threads use different compilers
- The pointer is larger than 64 bits
! CAS compares values, not history. A version counter, hazard pointers or garbage collection help.
? Eight threads each add to their own counter in one array, and it is as slow as one shared counter. Why?
- Arrays are always slower than variables
- The array needs a lock for the index
- The threads run on one core
+ Several counters lie in the same cache line
! This is false sharing. Put each counter in its own 64-byte line.
? Which change breaks "circular wait"?
- Each lock gets a longer name
- The locks become recursive
+ All code takes locks in the same order
- More threads are started
! With one global order, no circle can form. Transfers can lock the lower account ID first.
? Threads show high CPU use, many retries and no progress. What is this?
+ Livelock
- Deadlock
- Starvation
- A lost wake-up
! In a deadlock, the threads sleep. In a livelock they are busy reacting to each other. Add random waiting.
? What does priority inheritance do?
- High-priority threads never wait for locks
- The longest waiter gets the lock
- New child threads start with the same priority as their parent thread
+ The lock owner temporarily gets the priority of the waiting thread
! So a medium-priority thread can no longer keep the low-priority owner off the CPU.
? Why is `get` in an LRU cache not a read-only operation?
+ It changes the order of use
- It hashes the key
- It checks the capacity
- It copies the value
! Moving the entry to the front changes the list. So two `get` calls at once need a lock.
? A Java `ThreadPoolExecutor` has core 5, maximum 50 and an unbounded queue. 1,000 long tasks arrive. How many threads run?
- 55
+ 5
- 1,000
- 50
! New threads above core are created only when the queue is full. An unbounded queue is never full.
? 4 cores, 5 ms of computing and 45 ms of waiting per task. How many workers can keep the CPU fully busy?
- 36
- 4
+ 40
- 200
! 4 × (1 + 45/5) = 40.
? 500 requests per second take 200 ms each. How many are in progress on average?
- 250
- 25
+ 100
- 2,500
! Little's law: 500 × 0.2 s = 100.
? A task in a pool of 4 submits a subtask to the same pool and waits for it. Four such tasks start together. What happens?
+ They wait forever, because no worker is free
- The subtasks run in the caller
- The oldest task is cancelled
- The pool creates a fifth worker
! Each worker waits for work that needs a worker. Use another pool or do not block inside a task.
? The Universal Scalability Law predicts something that Amdahl's law does not. What?
- Speed-up can be larger than the number of workers
+ Throughput can fall when workers are added
- Latency is independent of load
- Serial work disappears with enough cores
! The cost of exchanging data grows with the number of pairs, so there is a peak.
? 10,000 connections are open, 10 have data. Why is epoll better than poll here?
- It compresses the list of sockets
- It reads the data for the program
- It uses a separate kernel thread for each of the sockets
+ It returns the ready sockets instead of checking all
! The kernel keeps the interest list and adds sockets to the ready list when data arrives.
? An edge-triggered socket gets 8 KB. The program reads 4 KB and calls `epoll_wait` again. What may happen?
- It returns at once with the same socket
- `epoll_wait` returns an error
- The remaining 4 KB are deleted
+ It sleeps although 4 KB are waiting
! Edge triggering reports new arrivals only. Read until `EAGAIN`.
? What is the difference between epoll and io_uring?
- epoll is for Windows, io_uring for Linux
+ epoll says "ready", io_uring says "done"
- epoll is only for files, io_uring only for sockets
- epoll needs one thread per socket
! With readiness, your thread still copies the data. With completion, the kernel has already filled your buffer.
? In an `asyncio` server, one handler calls `time.sleep(2)`. What do other users notice?
+ All requests of this process wait for 2 seconds
- The handler is cancelled
- Only requests with the same URL wait
- Nothing, the loop switches to them
! The loop cannot interrupt a callback. Use `await asyncio.sleep(2)`, or a thread for blocking work.
? You move a service to Java virtual threads. What must you add for the database?
- A pool of virtual threads
- A larger stack size
+ A semaphore that limits concurrent queries
- One carrier thread that is reserved for each query
! The old thread pool was also a limit. Virtual threads are cheap, so that limit is gone.
? `a = await f(); b = await g()`. Both take 100 ms and are independent. How long does it take?
- 100 ms
+ 200 ms
- 0 ms, because await does not block
- It depends on the number of cores
! Each await finishes before the next line. Use `gather` or a task group to run them together.
? What does cancelling an `asyncio` task do?
- It undoes the work done so far
- It removes the task from memory without running more code
- It stops the thread at once
+ It raises an exception at the await where the task is paused
! Clean-up code in `finally` runs. Code without an await is not interrupted.
? What makes an actor safe without a lock around its state?
+ It handles one message at a time
- Its state is immutable
- It runs on its own machine
- Other actors may only read its state
! Only the actor touches its state. The mailbox is the synchronised part.
? Two servers each use a Java `synchronized` block around "check seat, then book". Is a seat safe?
- No, because `synchronized` is not recursive
- Yes, if both run the same version
+ No, each process has its own lock
- Yes, if the clocks agree
! The decision must be made where the data is: a conditional update or a unique constraint.
? What does a fencing token need to work?
+ The storage must reject older numbers
- The clients must have synchronised clocks
- All workers must run on one machine
- The lock must never expire
! A paused owner does not know that its lease ended. Only the storage can see that a newer token was used.
? A service is slow and its CPU use is 3%. What do you look at first?
- An on-CPU profile
- The number of cores
- The compiler flags and the version of the runtime
+ Thread dumps, taken several times
! Low CPU means waiting. Dumps show where the threads wait. An on-CPU profile shows only computing.
? How many clients can connect to one server on port 443?
- 28,232
+ Far more than 65,535, limited by memory and descriptors
- Exactly 65,535
- 65,535 minus the ports that the operating system reserves
! All clients share the server port. Client address and client port make each connection unique.
? A request uses 5 ms of CPU. How many 8-core machines are needed for 4,000 requests per second at about 50% use?
- 3
- 20
+ 5
- 2
! 4,000 × 0.005 = 20 cores. At 50% that is 40 cores, so 5 machines.
@@qa
? {0-1*} What is the difference between a process and a thread?
! A process has its own memory, file table and at least one thread. Threads of one process share memory and files, but each has its own stack and registers.

So threads are cheaper to create and share data directly, but they can damage each other's data, and one bad pointer ends the whole process. Processes are isolated and must exchange data through pipes, sockets or shared memory. I choose processes for isolation and threads for shared data.
? {0-1*} What is the difference between concurrency and parallelism?
! Concurrency means that several tasks are in progress in the same period. Parallelism means that they execute at the same instant on several cores. One core with an event loop is concurrent but not parallel. A video encoder on 8 cores is parallel.
? {0-1*} What is a race condition, and how do you prevent it?
! The result depends on timing. The usual shapes are read-modify-write (`counter++`) and check-then-act ("if free, then book").

I prevent it in this order: do not share the data, make it immutable, use an atomic operation, use a lock around the **whole** decision. With several servers, the protection must be in the database: a conditional update or a unique constraint.
? {0-1*} What is a deadlock? Name the four conditions.
! Threads wait for each other in a circle, forever. The conditions are mutual exclusion, hold and wait, no preemption, and circular wait. All four are needed.

In practice I break the circle: every place takes the locks in the same order, for example by ID. Timeouts are a second line of defence. They turn a hang into an error.
? {0-1*} What is the difference between a mutex and a semaphore?
! A mutex protects data and has an owner: the thread that locked it must unlock it. A semaphore is a counter of permits without an owner. I use it to limit something, such as 20 calls at a time, or to signal from one thread to another. A semaphore with one permit is not a full mutex, because any thread can release it.
? {0-1*} What is a thread pool and why do you use one?
! A fixed set of threads that take tasks from a queue. It saves the cost of creating threads, and it limits how much runs at once. The queue must have a limit as well, and I must decide what happens when it is full: reject, let the caller run it, or wait.
? {0-1*} What happens in a context switch, and why is it expensive?
! The kernel saves the registers of one thread and loads those of another. For another process, it also changes the memory map. That takes about a microsecond or a few. The larger cost comes afterwards: the caches hold the data of the old thread, so the new one runs slowly at first.
? {1-2*} What is a livelock, and how does it differ from deadlock and starvation?
! In a deadlock, threads sleep and wait for each other. In a livelock they are active, react to each other and make no progress, for example two threads that release and retry at the same rhythm. Starvation means that the system progresses, but one thread never gets its turn. Random waiting fixes a livelock. Fair locks or separate queues fix starvation.
? {1-2*} Explain the producer-consumer problem and solve it.
! Producers and consumers share a bounded queue. Producers wait when it is full, consumers when it is empty. I use one mutex and two condition variables, "not full" and "not empty", and check the condition in a loop.

At work I use the library: `ArrayBlockingQueue`, `queue.Queue(maxsize=...)` or a buffered channel. I also say how it stops: one stop item per consumer.
? {0-1} Why is `counter++` not atomic?
! It is three steps: load the value into a register, add one, store it. Two threads can load the same value, and then one addition is lost. An atomic add or a lock makes it one step.
? {0-1} What is a critical section?
! The part of the code that must not run in two threads at once, because it reads and changes shared data. It should be as short as possible, but it must cover everything from the check to the change. I do no I/O inside it.
? {0-1} What is the difference between blocking and non-blocking I/O?
! A blocking read puts the thread to sleep until data is there. A non-blocking read returns at once with `EAGAIN` if there is nothing. Non-blocking alone is not useful, because I would have to ask again and again. So I combine it with epoll, which tells me which sockets are ready.
? {0-1} When do you use threads, processes or async in Python?
! For computation in pure Python: processes, because of the GIL. For waiting with a few dozen or hundred tasks and normal libraries: threads. For thousands of connections with async libraries: `asyncio`. In NumPy or compression code, the GIL is often released, so threads can help there too.
? {0-1} What does it mean that a class is thread-safe?
! Several threads can call it at the same time without extra locks, and its rules stay true. It does not mean that two calls together are atomic. `if key not in map: map.put(key)` is still a race on a thread-safe map. I use the combined method, such as `putIfAbsent` or `computeIfAbsent`.
? {0-1} What is a daemon thread?
! A thread that does not keep the process alive. When all normal threads are finished, the program ends and daemon threads are stopped in the middle of their work. So I do not use them for writing files or anything that must be completed.
? {1-2} What happens inside a mutex when you call lock?
! If it is free, one compare-and-swap in user memory takes it. No system call. If it is taken, most implementations spin for a moment, then mark the lock as having waiters and sleep in the kernel, on Linux with futex. At unlock, the owner sees the mark and wakes one waiter.

The kernel compares the value again before the thread sleeps. Otherwise a wake-up just before that could be lost.
? {1-2} When is a spinlock better than a mutex?
! When the wait is shorter than going to sleep and waking up, some microseconds, and the owner keeps running on another core. This is typical in kernels. In applications the owner can lose its core, and then all others burn CPU. I use a normal mutex, which often spins for a short time by itself.
? {1-2} What is a spurious wake-up?
! A thread returns from `wait` on a condition variable without a notification. The standards allow it. So the condition is always checked in a `while` loop, or with the form that takes a predicate. The loop also covers the case that another thread was faster and took the item.
? {1-2} What is a lost wake-up?
! A thread checks the condition, finds it false, and before it sleeps, another thread changes the condition and notifies. Nobody is waiting yet, so the signal is gone, and the first thread sleeps forever. The fix is to change and check the condition under the same mutex. `wait` releases the mutex and sleeps as one step.
? {1-2} What does `volatile` do in Java, and what in C++?
! In Java, a write to a volatile field is visible to every later read, and everything written before it is visible too. It does not make `count++` atomic.

In C++ it has nothing to do with threads. It is for hardware registers. There I use `std::atomic`.
? {1-2} When do you choose a read-write lock?
! When reads are much more frequent than writes and hold the lock for a long time. For very short reads it does not help, because each reader still changes a shared counter. I also check who has priority, since writers can starve. For data that is replaced as a whole, I prefer an immutable copy and an atomic pointer.
? {1-2} How many threads should a pool have?
! For computation, about the number of cores. For waiting work: cores × (1 + waiting time / computing time). With 8 cores, 10 ms computing and 90 ms waiting, that is 80. Then I check it with Little's law and measure, because the database may allow less. In a container I use the CPU limit, not the cores of the machine.
? {1-2} Your thread pool rejects tasks during a sale. What do you do?
! First find out why it is full. If the threads wait for one slow dependency, more threads only move the problem. I set a timeout and an own limit for this dependency. If it is real load, I add machines.

Rejecting is right in itself: a fast 503 is better than a queue of 30 seconds. Clients should retry with a random, growing delay.
? {1-2} Implement a thread-safe LRU cache. What do you lock?
! A hash map plus a doubly linked list, and one mutex around both operations. `get` also needs the lock, because it moves the entry to the front. A read-write lock gives nothing here.

If the lock becomes a bottleneck, I split the cache into 16 parts by the hash of the key. The order of eviction is then only right within each part.
? {1-2} How does epoll work, and why is it better than select?
! I register each socket once in the interest list. When data arrives, the kernel puts the socket into the ready list. `epoll_wait` returns only those. With `select`, the kernel checks all sockets on each call, and it cannot handle descriptors from 1024 upward. So epoll costs depend on active connections, not on open ones.
? {1-2} What blocks an event loop, and how do you notice?
! Everything that runs long without giving control back: a blocking driver, `time.sleep`, large JSON, a bad regular expression, password hashing. Then all connections of the loop wait.

I measure loop lag: how late does a timer fire? The fix is an async library, or a worker thread or process with a limited size.
? {1-2} Why can a single-threaded Node.js or asyncio program still have a race?
! Other callbacks run at every `await`. If I read a value, await something, and write a result based on the old value, another request may have changed it in between. Between two awaits, nothing else runs. The fix is an atomic update in the database, or an async lock.
? {1-2} What is backpressure?
! A way for a slow receiver to slow down the sender. Every buffer has a limit, and when it is full, the step before must wait or drop data. TCP does it with its window. In code, I use bounded queues, `await writer.drain()`, or I reject requests. Without it, the data piles up in memory until the process is killed.
? {1-2} Optimistic or pessimistic locking?
! Pessimistic locks the row first with `SELECT ... FOR UPDATE`. It fits frequent conflicts and short transactions. Optimistic reads a version and updates with `WHERE version = 7`. If no row changed, I start again. It fits rare conflicts and cases where a person edits for minutes. For a simple counter I need neither: one atomic `UPDATE` is enough.
? {1-2} How do you make sure that something is initialised exactly once?
! I use what the language offers: a local `static` in C++, a holder class in Java, a module or a lock in Python, `sync.Once` in Go. Double-checked locking also works, but in Java the field must be `volatile`. Otherwise another thread can see a pointer to an object that is not complete.
? {1-2} What does `fork` copy?
! The page table, the file descriptors and the calling thread. The memory pages are shared and marked read-only. When one side writes, the kernel copies that page. So a fork of a large process needs time for the page table, and extra memory for every page that changes later. Other threads do not exist in the child, so a lock they held stays locked.
? {1-2} Two transactions deadlock in production. How do you fix it?
! The database has already cancelled one of them, so the user sees an error. I read the deadlock report to see which rows and statements were involved. Then I make all code touch the rows in the same order, for example sorted by ID, and keep the transactions short. The code also retries the whole transaction a few times with a random pause.
? {2-3} Explain happens-before with an example.
! If A happens-before B, B sees everything that A wrote. Thread 1 writes `data`, then sets a volatile flag. Thread 2 reads the flag as true, and then it must see `data`. The same is true for unlock and the next lock, for starting a thread and for `join`. Without such a relation, the compiler and the CPU may reorder, and I have a data race.
? {2-3} What is the difference between acquire/release and sequential consistency?
! Release makes earlier writes visible to whoever reads the value with acquire. It is enough to publish data. But a release store and a later acquire load of a different variable may still swap. Sequential consistency also puts all such operations in one order that every thread agrees on. It is the default in C++, and I leave it only with a measured reason.
? {2-3} A lock-free structure worked on Intel and fails on ARM. Why?
! x86 keeps all orders except a store followed by a load. ARM may reorder all of them. So a missing release or acquire was hidden by the hardware. The code was always wrong, and the compiler could also have broken it on x86. I add the right ordering, test with ThreadSanitizer and run a stress test on ARM.
? {2-3} What is the ABA problem?
! A thread reads A, is paused, and others change A to B and back to A. The compare-and-swap succeeds, although the structure changed, for example because the node was freed and used again. Solutions are a version number next to the pointer, hazard pointers or epochs for safe freeing, or a garbage collector.
? {2-3} What is false sharing, and how do you find it?
! Two threads write different variables in the same 64-byte cache line. The line jumps between the cores as if they shared data. The sign is a program that gets slower with more threads although nothing is shared. `perf c2c` on Linux shows the lines. I put padding or alignment of 64 bytes between the variables.
? {2-3} Your counter with an atomic does not scale past 8 cores. What now?
! All cores compete for one cache line. If I need only a total for statistics, I give each thread its own counter and add them when reading, like `LongAdder` in Java. If I need an exact limit, I hand out blocks: each thread or server takes 1,000 at once from the exact counter.
? {2-3} What is priority inversion?
! A high-priority thread waits for a lock held by a low-priority one, and a medium-priority thread keeps the low one off the CPU. So the important thread waits for an unimportant one. Priority inheritance raises the owner for that time. It is known from the Mars Pathfinder resets in 1997.
? {2-3} CPU use of a container is 40%, but p99 is terrible. What do you check?
! Throttling. The limit is a budget per 100 ms. Many threads can use it in a few milliseconds, and then the whole container stops until the next period. The average hides it. I look at `nr_throttled` in `cpu.stat`. Then I reduce the number of threads to the limit, or raise or remove the limit. After that I check garbage collection and locks.
? {2-3} A service hangs with 0% CPU. How do you find the reason?
! I do not restart it first. I take several thread dumps. If the same threads stand at the same lock, I look for who holds it. `jstack` reports a deadlock itself. For Python I use `py-spy dump`, for C++ gdb. Other candidates are an empty connection pool, a semaphore that lost its permits, and a call without a timeout.
? {2-3} Compare thread per request, event loop and virtual threads.
! Thread per request is simple and uses all cores. It gets expensive with thousands of waiting connections. An event loop holds very many idle connections with one thread, but one long computation stops everybody, and the code must be async everywhere.

Virtual threads and goroutines keep the simple code and park cheaply while waiting. They still need limits for the database, and they do not make computation faster.
? {2-3} What is pinning with Java virtual threads?
! The virtual thread cannot leave its carrier while it waits, so an OS thread is blocked. If all carriers are pinned, nothing else runs. In Java 21 to 23 it happened when blocking inside `synchronized`. Since Java 24 that is solved, and mainly native calls remain. Flight Recorder shows it with the event `jdk.VirtualThreadPinned`.
? {2-3} What is structured concurrency?
! Tasks belong to a block, and the block does not end before all its tasks have ended. If one fails, the others are cancelled and the error reaches the caller. So no task is forgotten, and no error is lost. Examples are `TaskGroup` in Python and `coroutineScope` in Kotlin.
? {2-3} A request is cancelled while it uses a pooled connection. What can go wrong?
! The query was sent, but the answer was not read. If the connection returns to the pool, the next user may receive the old answer. OpenAI had such a problem in March 2023. After a cancellation in the middle of an exchange, I close the connection. I also remember that the server may still execute the request.
? {2-3} Is a Redis lock enough to make sure only one worker writes?
! Not for correctness. The lock has an expiry. The owner can be paused longer than that, and then two workers write. I need a fencing token that the storage checks, or a constraint in the database. To avoid double work only, the Redis lock is fine.
? {2-3} How many connections can one server hold? Walk me through the estimate.
! Ports are not the limit, because all clients use the same server port. Memory is: idle connections × bytes for each. With 20 KB, 100,000 connections are 2 GB. File descriptors must be raised.

Then I look at the messages per second, and at the bad day: when a node dies, its 100,000 clients reconnect. This often sets a lower number per node than memory does.
? {2-3} 3,000 requests per second, 120 ms each, 4 ms of CPU. Size it.
! In progress: 3,000 × 0.12 = 360. CPU: 3,000 × 0.004 = 12 cores. With 8-core machines I take four, so use is 37.5%, and 50% if one fails. Each then has 120 requests in progress, so 200 threads are enough, and I do not need async. Then I check the database connections: requests per second × time per query.
? {2-3} When would you use an actor or a single owner instead of locks?
! When a complex state belongs to one thing: a chat room, a game, a document. All changes go through one queue, so the order is clear and no lock is needed. It also works across servers if all messages for a key go to the same node. The limits are a hot key and a growing mailbox.
? {2-3} How do you test for race conditions?
! I run the tests with a race detector: ThreadSanitizer for C and C++, `-race` for Go. I write stress tests in which many threads start together at a barrier, repeat thousands of times, and check a rule such as "the total stays the same". For check-then-act bugs, I add a random delay in the gap. For several servers, I start two instances against one real database.
? {2-3} Why does adding threads make some programs slower?
! Waiting for a shared lock limits the gain, which is Amdahl's law. The exchange of data between cores grows with the number of pairs, so throughput can fall after a peak, which is the Universal Scalability Law. More threads than cores also add switches and cold caches. I measure at 1, 2, 4, 8 and 16 threads and stop at the peak.
@@sources
- Linux manual: futex(2) | https://man7.org/linux/man-pages/man2/futex.2.html
- Linux manual: epoll(7) | https://man7.org/linux/man-pages/man7/epoll.7.html
- Linux manual: select(2) | https://man7.org/linux/man-pages/man2/select.2.html
- Linux manual: sendfile(2) | https://man7.org/linux/man-pages/man2/sendfile.2.html
- Linux manual: splice(2) | https://man7.org/linux/man-pages/man2/splice.2.html
- Linux kernel: kernel TLS | https://docs.kernel.org/networking/tls.html
- nginx: changes, kernel TLS in 1.21.4 | https://nginx.org/en/CHANGES
- Kafka: design, sendfile and TLS | https://kafka.apache.org/44/design/design/
- Linux manual: io_uring(7) | https://man7.org/linux/man-pages/man7/io_uring.7.html
- Linux kernel: EEVDF scheduler | https://docs.kernel.org/scheduler/sched-eevdf.html
- Linux kernel: control group v2 | https://docs.kernel.org/admin-guide/cgroup-v2.html
- Docker: seccomp profiles | https://docs.docker.com/engine/security/seccomp/
- Microsoft: I/O completion ports | https://learn.microsoft.com/en-us/windows/win32/fileio/i-o-completion-ports
- Java language specification 25, chapter 17 | https://docs.oracle.com/javase/specs/jls/se25/html/jls-17.html
- Java 25: ThreadPoolExecutor | https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/ThreadPoolExecutor.html
- Java 25: virtual threads | https://docs.oracle.com/en/java/javase/25/core/virtual-threads.html
- Java 25: ForkJoinPool | https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/ForkJoinPool.html
- Java 25: ThreadLocal | https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/ThreadLocal.html
- JEP 444: virtual threads and their scheduler | https://openjdk.org/jeps/444
- JEP 506: scoped values | https://openjdk.org/jeps/506
- Go scheduler source: runqsteal | https://go.dev/src/runtime/proc.go
- The Go memory model | https://go.dev/ref/mem
- Python: context variables | https://docs.python.org/3/library/contextvars.html
- InfoQ: structured concurrency in JDK 28 | https://www.infoq.com/news/2026/10/jep-543-jdk-28/
- cppreference: threads and data races | https://en.cppreference.com/w/cpp/language/multithread.html
- Python: asyncio tasks | https://docs.python.org/3/library/asyncio-task.html
- Python: free threading | https://docs.python.org/3/howto/free-threading-python.html
- Python 3.14: what is new | https://docs.python.org/3/whatsnew/3.14.html
- Python: multiprocessing | https://docs.python.org/3/library/multiprocessing.html
- Go blog: container-aware GOMAXPROCS | https://go.dev/blog/container-aware-gomaxprocs
- Go 1.14 release notes | https://go.dev/doc/go1.14
- Node.js: do not block the event loop | https://nodejs.org/en/learn/asynchronous-work/dont-block-the-event-loop
- Clang: ThreadSanitizer | https://clang.llvm.org/docs/ThreadSanitizer.html
- Universal Scalability Law, N. Gunther | https://arxiv.org/pdf/0808.1431
- HikariCP: about pool sizing | https://github.com/brettwooldridge/HikariCP/wiki/About-Pool-Sizing
- Martin Kleppmann: how to do distributed locking | https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html
- AWS: Kinesis event, November 2020 | https://aws.amazon.com/message/11201/
- AWS: DynamoDB event, October 2025 | https://aws.amazon.com/message/101925/
- GitHub: race condition in session handling | https://blog.github.com/security/vulnerability-research/how-we-found-and-fixed-a-rare-race-condition-in-our-session-handling/
- What really happened on Mars | https://www.cs.cornell.edu/courses/cs614/1999sp/papers/pathfinder.html
- Interview questions: Devinterview concurrency | https://github.com/Devinterview-io/concurrency-interview-questions
- Interview questions: upGrad multithreading | https://www.upgrad.com/blog/multithreading-interview-questions-and-answers/
- Interview questions: techinterview.org | https://www.techinterview.org/post/3233460375/concurrency-and-multithreading-interview-questions-2026/
