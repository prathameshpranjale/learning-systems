short: A virtual thread is a thread that the JVM manages, not the operating system. While it waits it gives its OS thread back, so simple blocking code can serve many thousands of requests at once.
lessons: java/13, concurrency/17, java/12, concurrency/0
---
## In plain words
A small post office has four counters. A customer who must fill in a form does not stay at the counter. He steps aside, the next customer comes forward, and later he goes to any counter that is free. Four counters can serve hundreds of people in this way, because most of them are writing and not talking.

The counters are OS threads. The customers are virtual threads. A **virtual thread** is a normal `java.lang.Thread` object that uses an OS thread only while it calculates, and leaves it as soon as it has to wait.

## Why it exists
Most server code waits: for a database, for another service, for a disk. The simplest style is one [[thread]] per request, with calls that **block**, which means that the next line runs only when the answer is there. This code is easy to read, and a stack trace shows the whole story of a request.

But an OS thread is a costly place to wait in. It reserves about 1 MB of addresses for its stack in Java on 64-bit Linux, and the kernel must manage it. So servers use a [[thread-pool]] with a limit, for example 200 in Tomcat. When all 200 wait, request 201 stands in a queue although the CPU has nothing to do.

The older cure was asynchronous code: callbacks, `CompletableFuture`, reactive libraries. It needs few threads, but it cuts a simple method into pieces, and stack traces lose their meaning. Virtual threads, final since Java 21, keep the simple style and remove the high price of waiting.

## How it works
A virtual thread is close to a [[coroutine]] with its own stack. The JVM runs it on a **carrier**, an OS thread from a special pool. By default this pool has as many carriers as the machine has CPUs.

```seq
Thread A -> Carrier: mount, run Java code
Thread A -> JDK: read from a socket, no data
JDK -> Heap: save the stack frames of A
JDK -> Carrier: A is unmounted, take thread B
note: B runs on the same OS thread
JDK -> Scheduler: data for A is here, A is ready
Scheduler -> Carrier: mount A on any free carrier
```

1. **Mount.** The scheduler puts the virtual thread on a free carrier. Its code runs there at normal speed.
2. **Block.** The code calls a waiting method of the JDK: a socket read, `Thread.sleep`, `lock()`, `queue.take()`. The JDK sees a virtual thread and does not block the carrier.
3. **Unmount.** The used stack frames move to the heap. A shallow stack is some hundred bytes, a deep one many KB. The carrier takes the next ready thread.
4. **Continue.** For sockets, the JDK asks the kernel which ones are ready, with [[epoll]] on Linux. When the data arrives, the thread goes into the queue of the scheduler and is mounted again.

```timeline
unit ms
Carrier: 0-2 A; 2-4 B; 4-6 C; 10-12 A; 12-14 B
A waits: 2-10 in the heap
B waits: 4-12 in the heap
```

One thing is missing in this picture: **no clock takes the carrier away**. The kernel interrupts an OS thread after its time slice. The JVM scheduler does not do this for virtual threads. They leave only when they wait or end.

## Worked example
A service has 4 CPUs. Each request calculates for 1 ms and waits 199 ms for a database. By [[littles-law]], requests in progress = requests per second x time.

| Question | 200 OS threads | Virtual threads |
|---|---|---|
| Time per request | 200 ms | 200 ms |
| Limit by threads | 200 / 0.2 s = 1,000 per second | none |
| Limit by CPU | 4 x 1,000 = 4,000 per second | 4,000 per second |
| Real limit | 1,000 per second | near 4,000 per second |
| In progress at the limit | 200 | 4,000 x 0.2 s = 800 |
| CPU in use at the limit | 25% | near 100% |

No single request became faster. There is only room for more of them. And if a request calculated for 200 ms and never waited, both columns would end at 4 / 0.2 s = 20 per second.

But the database now gets four times as many questions. Can it answer them?

## In code
Part one starts 10,000 tasks that all wait at a closed gate. The gate opens only when every task has arrived. A pool with 200 threads would hang forever here. Part two sends 10,000 tasks through a semaphore with 50 permits and counts how often more than 50 are inside. Java and Go use their real light threads, Python and JavaScript use tasks on an [[event-loop]], and C++ simulates the scheduler with coroutines and a queue.

```python
import asyncio

N, LIMIT = 10_000, 50

class Count:
    waiting = finished = inside = too_many = done = 0

async def at_gate(c, all_here, gate):
    c.waiting += 1
    if c.waiting == N:
        all_here.set()
    await gate.wait()                  # the task is parked, the OS thread is free
    c.finished += 1

async def with_limit(c, permits):
    async with permits:
        c.inside += 1
        c.too_many += c.inside > LIMIT
        await asyncio.sleep(0)         # let others run while we hold the permit
        c.inside -= 1
    c.done += 1

async def main():
    c, all_here, gate = Count(), asyncio.Event(), asyncio.Event()
    async with asyncio.TaskGroup() as group:
        for _ in range(N):
            group.create_task(at_gate(c, all_here, gate))
        await all_here.wait()
        print("waiting at the same time:", c.waiting)
        gate.set()
    print("finished:", c.finished)
    permits = asyncio.Semaphore(LIMIT)
    async with asyncio.TaskGroup() as group:
        for _ in range(N):
            group.create_task(with_limit(c, permits))
    print("done with a limit:", c.done)
    print("times over the limit:", c.too_many)

asyncio.run(main())
```

```java
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

public class Main {
    static final int N = 10_000, LIMIT = 50;

    public static void main(String[] args) throws InterruptedException {
        var allHere = new CountDownLatch(N);
        var gate = new CountDownLatch(1);
        var finished = new AtomicInteger();
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {  // no pool, no limit
            for (int i = 0; i < N; i++) {
                executor.submit(() -> {
                    allHere.countDown();
                    gate.await();                   // unmounts, the carrier is free
                    return finished.incrementAndGet();
                });
            }
            allHere.await();
            System.out.println("waiting at the same time: " + (N - finished.get()));
            gate.countDown();
        }                                           // close() waits for all tasks
        System.out.println("finished: " + finished);

        var permits = new Semaphore(LIMIT);         // the limit is explicit now
        AtomicInteger inside = new AtomicInteger(), tooMany = new AtomicInteger();
        var done = new AtomicInteger();
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            for (int i = 0; i < N; i++) {
                executor.submit(() -> {
                    permits.acquire();
                    try {
                        if (inside.incrementAndGet() > LIMIT) tooMany.incrementAndGet();
                        Thread.yield();             // let others run while we hold the permit
                        inside.decrementAndGet();
                    } finally {
                        permits.release();
                    }
                    return done.incrementAndGet();
                });
            }
        }
        System.out.println("done with a limit: " + done);
        System.out.println("times over the limit: " + tooMany);
    }
}
```

```cpp
#include <coroutine>
#include <deque>
#include <exception>
#include <iostream>
#include <vector>

using Handle = std::coroutine_handle<>;
std::deque<Handle> ready;                         // the queue of the scheduler
void run() {                                      // one carrier: resume until nobody is ready
    while (!ready.empty()) { Handle h = ready.front(); ready.pop_front(); h.resume(); }
}
struct Task {                                     // starts at once, frees its frame at the end
    struct promise_type {
        Task get_return_object() { return {}; }
        std::suspend_never initial_suspend() noexcept { return {}; }
        std::suspend_never final_suspend() noexcept { return {}; }
        void return_void() {}
        void unhandled_exception() { std::terminate(); }
    };
};
struct Yield {
    bool await_ready() { return false; }
    void await_suspend(Handle h) { ready.push_back(h); }
    void await_resume() {}
};
struct Semaphore {
    int permits;
    std::deque<Handle> parked{};
    bool await_ready() { if (permits == 0) return false; permits--; return true; }
    void await_suspend(Handle h) { parked.push_back(h); }
    void await_resume() {}
    void release() {                              // hand the permit to the first parked task
        if (parked.empty()) { permits++; return; }
        ready.push_back(parked.front());
        parked.pop_front();
    }
};
const int N = 10000, LIMIT = 50;
int finished = 0, inside = 0, too_many = 0, done = 0;

Task at_gate(Semaphore& gate) { co_await gate; finished++; }
Task with_limit(Semaphore& permits) {
    co_await permits;
    if (++inside > LIMIT) too_many++;
    co_await Yield{};                             // let others run while we hold the permit
    inside--;
    permits.release();
    done++;
}
int main() {
    Semaphore gate{0}, permits{LIMIT};            // a gate is a semaphore without permits
    for (int i = 0; i < N; i++) at_gate(gate);
    std::cout << "waiting at the same time: " << gate.parked.size() << "\n";
    while (!gate.parked.empty()) gate.release();
    run();
    std::cout << "finished: " << finished << "\n";
    for (int i = 0; i < N; i++) with_limit(permits);
    run();
    std::cout << "done with a limit: " << done << "\ntimes over the limit: " << too_many << "\n";
}
```

```go
package main

import (
	"fmt"
	"runtime"
	"sync"
	"sync/atomic"
)

const N, limit = 10000, 50

func main() {
	var allHere, all sync.WaitGroup
	var finished, inside, tooMany, done atomic.Int64
	gate := make(chan struct{})
	allHere.Add(N)
	for range N {
		all.Go(func() {
			allHere.Done()
			<-gate // the goroutine is parked, the OS thread is free
			finished.Add(1)
		})
	}
	allHere.Wait()
	fmt.Println("waiting at the same time:", N-finished.Load())
	close(gate)
	all.Wait()
	fmt.Println("finished:", finished.Load())

	permits := make(chan struct{}, limit) // a channel with room for 50 is a semaphore
	for range N {
		all.Go(func() {
			permits <- struct{}{}
			if inside.Add(1) > limit {
				tooMany.Add(1)
			}
			runtime.Gosched() // let others run while we hold the permit
			inside.Add(-1)
			<-permits
			done.Add(1)
		})
	}
	all.Wait()
	fmt.Println("done with a limit:", done.Load())
	fmt.Println("times over the limit:", tooMany.Load())
}
```

```js
const N = 10000, LIMIT = 50;

class Semaphore {
  constructor(permits) { this.permits = permits; this.parked = []; this.next = 0; }
  async acquire() {
    if (this.permits > 0) { this.permits--; return; }
    await new Promise(wake => this.parked.push(wake));
  }
  release() { // hand the permit to the first parked task
    if (this.next < this.parked.length) this.parked[this.next++]();
    else this.permits++;
  }
}

async function main() {
  let waiting = 0, finished = 0, open;
  const gate = new Promise(resolve => { open = resolve; });
  const tasks = Array.from({ length: N }, async () => {
    waiting++;
    await gate;                       // only the frame of this function is kept
    finished++;
  });
  console.log('waiting at the same time:', waiting);
  open();
  await Promise.all(tasks);
  console.log('finished:', finished);

  const permits = new Semaphore(LIMIT);
  let inside = 0, tooMany = 0, done = 0;
  await Promise.all(Array.from({ length: N }, async () => {
    await permits.acquire();
    if (++inside > LIMIT) tooMany++;
    await null;                       // let others run while we hold the permit
    inside--;
    permits.release();
    done++;
  }));
  console.log('done with a limit:', done);
  console.log('times over the limit:', tooMany);
}
main();
```

```output
waiting at the same time: 10000
finished: 10000
done with a limit: 10000
times over the limit: 0
```

**What differs between the languages.** In Java and Go any normal function can wait, and the tasks run on several CPUs, so the counters must be atomic. In Python and JavaScript every waiting function must be `async`, and one OS thread runs all tasks. Go also interrupts a goroutine that calculates for about 10 ms or longer. Java never takes the carrier away from a virtual thread in this way.

## What goes wrong
- **The hidden limit disappears.** The pool of 200 also protected the database. After the change, 5,000 requests ask the [[connection-pool]] at once, and most of them time out. Put a `Semaphore` in front of each dependency.
- **Virtual threads in a pool.** A fixed pool of 200 virtual threads brings the old limit back and saves nothing. Create one per task and let it end.
- **Long calculation.** With 4 carriers, four image conversions of 2 s each stop all other virtual threads for 2 s. Send such work to a fixed pool of OS threads.
- **Pinning.** A pinned thread cannot leave its carrier while it waits. In Java 21 to 23 this happened on every wait inside `synchronized`. Java 24 removed that case (JEP 491). Rare cases remain: Java code that waits while native code is on its stack, or while a class is being initialized.
- **Heavy `ThreadLocal` values.** A buffer of 100 KB per thread costs 20 MB with 200 threads, and 1 GB with 10,000.

| Choose | When |
|---|---|
| Virtual threads | Many tasks that mostly wait, simple blocking code |
| Fixed pool of OS threads | Pure calculation, about one thread per CPU |
| Event loop or reactive code | You need streams with [[backpressure]], or the framework is built on it |

## One level deeper
**The scheduler** is a `ForkJoinPool` in first-in, first-out mode, separate from the common pool. `jdk.virtualThreadScheduler.parallelism` changes the number of carriers. Some operations, such as many file reads, still block the OS thread. The JDK can then add carriers for a short time, up to 256 by default (`jdk.virtualThreadScheduler.maxPoolSize`).

**The stack** lies in the heap as ordinary objects that the garbage collector can move and free. When a thread is mounted again, the JVM does not copy the whole stack back. It copies a few frames, and the rest only when the code returns into them. But 100,000 waiting threads with deep stacks are real heap memory, and `-Xmx` must have room for them.

**Tools** need a new habit. The classic thread dump does not list virtual threads. Use `jcmd <pid> Thread.dump_to_file -format=json out.json`. The JFR event `jdk.VirtualThreadPinned` shows where a thread was pinned.

**Daemon.** Virtual threads are always daemon threads. If `main` ends, the JVM stops and does not wait for them. The `try` block around the executor in the example does the waiting. [[structured-concurrency]] turns this habit into a rule.

The point of a very good answer: virtual threads raise the number of things that can **wait**. They never raise the capacity of what you wait for.

## Check yourself
? What happens to the OS thread when a virtual thread waits for a socket?
! The JVM saves the stack frames of the virtual thread in the heap and unmounts it. The OS thread, called the carrier, runs another virtual thread at once.

? Does a request finish faster on a virtual thread?
! No. The calculation runs at the same speed and the database needs the same time. Only the time in a queue for a free thread disappears, so the server can handle more requests at once.

? Why should you not put virtual threads into a pool?
! A pool exists to reuse something expensive. A virtual thread is cheap to create. A pool would only limit the number of tasks, and a semaphore says that more clearly.

? A service on Java 21 moves to virtual threads. Under load all requests stop, and the CPU is idle. What do you suspect?
! Pinning. Some code waits inside `synchronized`, so each waiting thread holds its carrier, and soon no carrier is free. Look for `jdk.VirtualThreadPinned` events. Move to Java 24 or later, or replace this lock with a `ReentrantLock`.

? After the move, the database reports too many connections or the pool reports timeouts. Why?
! The old thread pool limited the number of calls by accident. This limit is gone. Add an explicit limit per dependency and a short timeout for getting a permit.
