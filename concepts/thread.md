short: A thread is one line of execution inside a process. It has its own stack and registers, but shares memory and open files with the other threads. It lets one program do several things at once.
lessons: concurrency/0, linux/11, c-cpp/11, concurrency/17
---
## In plain words
Think of an office with one big whiteboard and one filing cabinet. If one person works there, one task moves forward. If four people work there, four tasks can move at the same time. All of them read and change the same whiteboard. Each person also has a private notepad with the current step and some notes.

The office is a [[process|process]]. Each person is a **thread**: one sequence of instructions that the operating system can run on a CPU core. The whiteboard is the shared memory. The notepad is the private part, the stack and the registers. Help is easy, because everybody sees the same board. Chaos is easy too, for the same reason.

## Why it exists
A program with one thread does one thing at a time. This hurts in two cases:

- **It waits.** A server reads from a slow database for 50 ms. During this time it serves nobody.
- **It computes.** A machine has 8 cores, but one sequence of instructions can use only one of them.

People first used several processes for this. That works, and PostgreSQL still does it. But each process has its own memory, so data must be copied through a pipe, or placed in a special shared area. A thread is the lighter choice: a second line of execution in the **same** memory.

## How it works
A thread needs very little of its own: a place in the code, the values it works with, and its chain of function calls.

```graph
node Heap, globals, files 1 0 store
node Thread 1 0 1
node Thread 2 2 1
node Stack 1 0 2 store
node Stack 2 2 2 store
Thread 1 -> Heap, globals, files: shared
Thread 2 -> Heap, globals, files: shared
Thread 1 -> Stack 1: private
Thread 2 -> Stack 2: private
```

| Private to each thread | Shared by all threads of the process |
|---|---|
| Instruction pointer and other registers | Code |
| Stack: local variables, return addresses | [[heap-memory\|Heap]] and global variables |
| Thread-local variables | Open files and sockets |
| Thread ID, signal mask | Process ID, user, current folder |

### The life of a thread
1. **Create.** The library reserves memory for a stack and asks the kernel for a new thread with a [[system-call]]. On Linux this is `clone` or `clone3`.
2. **Run.** The [[cpu-scheduler|CPU scheduler]] puts the thread on a core. With several cores, several threads really run at the same time. With one core, they take turns.
3. **Wait.** A thread that needs data from the network sleeps. It uses no CPU, and the other threads continue.
4. **End.** The start function returns.
5. **Join.** Another thread waits for this end. After the join, it can safely read everything that the finished thread wrote.

"Private stack" is a habit, not a wall. All stacks lie in the same [[virtual-memory|address space]]. If you give a pointer to a local variable to another thread, that thread can read and change it.

## Worked example
A program must add the numbers 1 to 1,000. Four threads take 250 numbers each.

| Thread | Range | Its private sum |
|---|---|---|
| 0 | 1 to 250 | 31,375 |
| 1 | 251 to 500 | 93,875 |
| 2 | 501 to 750 | 156,375 |
| 3 | 751 to 1,000 | 218,875 |

The main thread joins all four and adds: 31,375 + 93,875 + 156,375 + 218,875 = **500,500**. The formula 1,000 × 1,001 / 2 gives the same.

Is it faster? No. Creating a thread costs tens of microseconds or more, and 1,000 additions take about one microsecond. Now take work of 400 ms that splits perfectly. With four threads on four free cores it takes about 100 ms, and less than 1 ms for the creation does not matter. **The work per thread must be much larger than the cost of the thread.**

## In code
Real threads. Each one keeps a private sum, and writes it once into its own place in a shared array. Only the main thread prints, after the join, so the output is always the same.

```python
import threading

THREADS, LAST = 4, 1000
result = [0] * THREADS                  # shared: every thread sees this list

def add(i):
    size = LAST // THREADS
    total = 0                           # private: a local variable of this thread
    for n in range(i * size + 1, (i + 1) * size + 1):
        total += n
    result[i] = total                   # its own place, so no lock is needed

threads = [threading.Thread(target=add, args=(i,)) for i in range(THREADS)]
for t in threads:
    t.start()
for t in threads:
    t.join()                            # after this, the result is safe to read
for i, r in enumerate(result):
    print(f"thread {i}: {r}")
print("total:", sum(result))
```

```java
import java.util.Arrays;

public class Main {
    static final int THREADS = 4, LAST = 1000;
    static final int[] result = new int[THREADS];     // shared: every thread sees this array

    static void add(int i) {
        int size = LAST / THREADS;
        int total = 0;                                // private: lives on the stack
        for (int n = i * size + 1; n <= (i + 1) * size; n++) total += n;
        result[i] = total;                            // its own place, so no lock is needed
    }

    public static void main(String[] args) throws InterruptedException {
        var threads = new Thread[THREADS];
        for (int i = 0; i < THREADS; i++) {
            int id = i;                               // a lambda needs a value that never changes
            threads[i] = new Thread(() -> add(id));
            threads[i].start();
        }
        for (Thread t : threads) t.join();            // after this, the result is safe to read
        for (int i = 0; i < THREADS; i++) System.out.println("thread " + i + ": " + result[i]);
        System.out.println("total: " + Arrays.stream(result).sum());
    }
}
```

```cpp
#include <array>
#include <iostream>
#include <numeric>
#include <thread>
#include <vector>

constexpr int THREADS = 4, LAST = 1000;
std::array<int, THREADS> result{};               // shared: every thread sees this array

void add(int i) {
    int size = LAST / THREADS;
    int total = 0;                               // private: lives on the stack
    for (int n = i * size + 1; n <= (i + 1) * size; n++) total += n;
    result[i] = total;                           // its own place, so no lock is needed
}

int main() {
    std::vector<std::thread> threads;
    for (int i = 0; i < THREADS; i++) threads.emplace_back(add, i);
    for (auto& t : threads) t.join();            // after this, the result is safe to read
    for (int i = 0; i < THREADS; i++) std::cout << "thread " << i << ": " << result[i] << "\n";
    std::cout << "total: " << std::accumulate(result.begin(), result.end(), 0) << "\n";
}
```

```go
package main

import (
	"fmt"
	"sync"
)

const workers, last = 4, 1000

var result [workers]int // shared: every goroutine sees this array

func add(i int) {
	size := last / workers
	total := 0 // private: a local variable
	for n := i*size + 1; n <= (i+1)*size; n++ {
		total += n
	}
	result[i] = total // its own place, so no lock is needed
}

func main() {
	var wg sync.WaitGroup
	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			add(i)
		}()
	}
	wg.Wait() // the join: after this, the result is safe to read
	sum := 0
	for i, r := range result {
		fmt.Printf("thread %d: %d\n", i, r)
		sum += r
	}
	fmt.Println("total:", sum)
}
```

```js
const { Worker, isMainThread, workerData } = require('node:worker_threads');
const THREADS = 4, LAST = 1000;

function add(i, result) {
  const size = LAST / THREADS;
  let total = 0;                               // private: a local variable
  for (let n = i * size + 1; n <= (i + 1) * size; n++) total += n;
  result[i] = total;                           // its own place, so no lock is needed
}

async function main() {
  const memory = new SharedArrayBuffer(4 * THREADS); // the only thing that is shared
  const ends = [];
  for (let id = 0; id < THREADS; id++) {
    const w = new Worker(__filename, { workerData: { id, memory } });
    ends.push(new Promise((ok, fail) => w.on('exit', ok).on('error', fail)));
  }
  await Promise.all(ends);                     // the join: now the result is safe to read
  const result = new Int32Array(memory);
  result.forEach((r, i) => console.log(`thread ${i}: ${r}`));
  console.log('total:', result.reduce((a, b) => a + b));
}

if (isMainThread) main();
else add(workerData.id, new Int32Array(workerData.memory));
```

```output
thread 0: 31375
thread 1: 93875
thread 2: 156375
thread 3: 218875
total: 500500
```

**What differs between the languages.** Python threads are real OS threads, but in the default build the [[gil|GIL]] lets only one run Python code at a time, so they help with waiting and not with computing. Java and C++ use one OS thread each. Go starts goroutines, and its runtime spreads them over a few OS threads. When `main` returns, a Go program ends at once and does not wait for them. A Node worker has its own JavaScript heap: only a `SharedArrayBuffer` is shared, and other data is normally copied.

## What goes wrong
- **Two threads change the same data.** The result depends on timing. This is a [[race-condition]]. Do not share the data, or protect it with a [[mutex|mutex]].
- **One thread per request without a limit.** A burst of 20,000 slow requests creates 20,000 threads, until memory or a system limit ends. Use a [[thread-pool]] with a bounded queue.
- **One thread kills all.** A bad pointer in any thread ends the whole process. Put risky code into its own process.
- **The program never ends.** In Java and Python, normal threads keep the process alive after `main` is done. Give each thread a way to stop, then join it.
- **A C++ program aborts at the end of a block.** A `std::thread` that is still joinable calls `std::terminate` in its destructor. Use `std::jthread`, which joins by itself.

## One level deeper
Linux has no separate object for threads. Process and thread are both a **task**. The flags of `clone` say what the new task shares: `CLONE_VM` for memory, `CLONE_FILES` for open files, `CLONE_THREAD` for the same process ID as seen from outside. What `getpid` returns is really the ID of the thread group.

**Stacks are reserved, not used.** With glibc the default is normally 8 MB per thread, taken from `ulimit -s`. HotSpot Java uses 1 MB on Linux with an x86-64 CPU, and about 2 MB on ARM64. This is only address space. Real memory arrives page by page at the first touch. Below the stack lies a **guard page** without access rights, so a stack that grows too far normally causes a fault, and does not silently damage the neighbour.

**Limits are easy to forget.** "Cannot create thread" often does not mean that RAM is full. Look at `pids.max` of the container, at `ulimit -u` and at `kernel.pid_max`: each thread uses one number.

The very good answer names the model. One language thread per OS thread is **1:1**. Many cheap threads on few OS threads is **M:N**, as in Go and in Java's [[virtual-thread|virtual threads]]. M:N makes *waiting* cheap. It does not make computing faster, because the number of cores stays the same.

## Check yourself
? What do two threads of one process share, and what not?
! They share code, heap, global variables and open files. Each has its own registers, stack and thread-local variables.

? Why does the program above need no lock?
! Each thread writes only its own place in the array. The main thread reads only after the join, and the join guarantees that it sees the finished writes.

? A job computes for 10 seconds on one thread. With 8 Python threads it still needs 10 seconds. Why?
! In the default build of Python, the GIL lets one thread at a time run Python code. Use several processes, a library that releases the GIL while it computes, or the free-threaded build.

? A service reports "cannot create native thread", but half of the RAM is free. Where do you look?
! At the limits on the number of tasks: `pids.max` of the container, `ulimit -u`, `kernel.pid_max`. Then ask why there are so many threads. Often a pool is created again for each request, or threads wait forever for a call without a timeout.
