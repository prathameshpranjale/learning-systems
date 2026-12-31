short: A mutex is a lock that only one thread can hold at a time. It protects data that must change as one unit. A futex is the Linux tool that lets waiting threads sleep, while a free lock costs no system call.
lessons: concurrency/3, concurrency/7, concurrency/21, c-cpp/11
---
## In plain words
A small café has one toilet and one key on a hook. If the key is there, you take it, go in, and hang it back afterwards. If the hook is empty, you wait. The key does not know what you do inside. It only makes sure that nobody else is inside at the same time. And it works only if everybody uses the key.

A **mutex** (from "mutual exclusion") is this key: an object with the two operations **lock** and **unlock**. Between them, a thread is the only owner. All other threads that call lock must wait until the owner calls unlock.

## Why it exists
A [[race-condition]] appears when a thread sees data in the middle of a change by another thread. An atomic operation repairs this for **one** number. But often several values belong together: the head and the length of a list, or two bank accounts whose sum must stay the same. No CPU instruction changes all of them as one step.

A mutex solves the general case. You mark a **critical section**, a piece of code that only one thread may run at a time. Inside it, the data may be inconsistent for a moment, because nobody else can look.

The hard part is waiting. A thread that asks again and again wastes a whole core. A thread that always asks the kernel pays for a [[system-call]] even if the lock is free. The **futex** exists to avoid both.

## How it works
The lock is one integer in normal memory. It has three values.

```graph
node 0 free 0 0
node 1 locked 2 0
node 2 locked, sleepers 1 1
0 free -> 1 locked: lock
1 locked -> 0 free: unlock
1 locked -> 2 locked, sleepers: another waits
2 locked, sleepers -> 0 free: unlock, wake one
```

One arrow is missing: a woken thread that gets the lock goes from 0 directly to 2.

### The fast path: nobody else is there
1. **lock** changes 0 to 1 with one atomic [[compare-and-swap]].
2. **unlock** changes 1 back to 0 with one atomic exchange.

The kernel knows nothing about it. This takes about 10 to 25 ns, and in healthy programs it is the normal case.

### The slow path: somebody has the lock
1. The compare-and-swap fails. The thread writes 2 ("somebody waits") with an atomic exchange, which also returns the old value. If this was 0, the lock was free a moment ago: the thread now owns it and stops here.
2. If not, it calls `futex(FUTEX_WAIT, address, 2)`. This means: let me sleep, **if** the value is still 2.
3. The owner calls unlock. It writes 0, sees that the old value was 2, and calls `futex(FUTEX_WAKE, address, 1)`.
4. One sleeper wakes up and repeats step 1. It writes 2, not 1, because others may still sleep.

The condition in step 2 is the heart of the design. The owner may unlock just before the thread falls asleep. Then the wake-up comes too early and finds nobody. Without the check, the thread would sleep forever. With it, the kernel sees that the value is not 2 any more, and returns at once.

### What a lock also promises
Everything that a thread wrote before unlock is visible to the next thread after its lock. A mutex is therefore also a rule about [[memory-ordering]], not only about turns.

## Worked example
Accounts X and Y have 1,000 each. The rule that must always hold is **X + Y = 2,000**. Thread A moves 100 from X to Y. Thread B computes the sum for a report.

| Time | Without a lock | With a lock |
|---|---|---|
| 1 | A: X = 900 | A locks, X = 900 |
| 2 | B: reads X = 900 | B calls lock and waits |
| 3 | B: reads Y = 1,000 | A: Y = 1,100, then unlocks |
| 4 | A: Y = 1,100 | B reads 900 and 1,100 |
| Report | **1,900**, wrong | **2,000**, right |

B only reads, and still it needs the lock.

Now the limit. A critical section takes 2 µs, and each request enters it once. At most 1 s / 2 µs = 500,000 requests per second can pass, with any number of cores. If somebody puts a database call of 2 ms inside the lock, the limit falls to 1 s / 2 ms = **500** per second.

## In code
Four threads make 20,000 transfers each, two in each direction. Before each transfer, the thread checks the rule and counts every violation. Python, Java, C++ and Go use their mutex. JavaScript has none that blocks a worker, so its version builds the three-state lock from above.

```python
import threading

THREADS, ROUNDS = 4, 20000
lock = threading.Lock()          # protects x, y, moves and broken; the rule: x + y == 2000
x = y = 1000
moves = broken = 0

def transfer(amount):
    global x, y, moves, broken
    for _ in range(ROUNDS):
        with lock:               # unlocks on every way out, also after an exception
            if x + y != 2000:
                broken += 1
            x -= amount          # here the rule is false for a moment
            y += amount
            moves += 1

threads = [threading.Thread(target=transfer, args=(1 if i % 2 == 0 else -1,))
           for i in range(THREADS)]
for t in threads:
    t.start()
for t in threads:
    t.join()
print(f"moves {moves}, broken views {broken}")
print(f"x {x}, y {y}, sum {x + y}")
```

```java
import java.util.concurrent.locks.ReentrantLock;

public class Main {
    static final int THREADS = 4, ROUNDS = 20000;
    static final ReentrantLock lock = new ReentrantLock(); // protects the four values below
    static int x = 1000, y = 1000;                         // the rule: x + y == 2000
    static int moves = 0, broken = 0;

    static void transfer(int amount) {
        for (int i = 0; i < ROUNDS; i++) {
            lock.lock();
            try {
                if (x + y != 2000) broken++;
                x -= amount;                               // the rule is false for a moment
                y += amount;
                moves++;
            } finally {
                lock.unlock();                             // on every way out
            }
        }
    }

    public static void main(String[] args) throws InterruptedException {
        var threads = new Thread[THREADS];
        for (int i = 0; i < THREADS; i++) {
            int amount = i % 2 == 0 ? 1 : -1;
            threads[i] = new Thread(() -> transfer(amount));
            threads[i].start();
        }
        for (Thread t : threads) t.join();
        System.out.println("moves " + moves + ", broken views " + broken);
        System.out.println("x " + x + ", y " + y + ", sum " + (x + y));
    }
}
```

```cpp
#include <iostream>
#include <mutex>
#include <thread>
#include <vector>

constexpr int THREADS = 4, ROUNDS = 20000;
std::mutex m;                        // protects the four values below
int x = 1000, y = 1000;              // the rule: x + y == 2000
int moves = 0, broken = 0;

void transfer(int amount) {
    for (int i = 0; i < ROUNDS; i++) {
        std::lock_guard guard(m);    // the destructor unlocks on every way out
        if (x + y != 2000) broken++;
        x -= amount;                 // here the rule is false for a moment
        y += amount;
        moves++;
    }
}

int main() {
    std::vector<std::thread> threads;
    for (int i = 0; i < THREADS; i++) threads.emplace_back(transfer, i % 2 == 0 ? 1 : -1);
    for (auto& t : threads) t.join();
    std::cout << "moves " << moves << ", broken views " << broken << "\n";
    std::cout << "x " << x << ", y " << y << ", sum " << x + y << "\n";
}
```

```go
package main

import (
	"fmt"
	"sync"
)

const workers, rounds = 4, 20000

var mu sync.Mutex     // protects the four values below
var x, y = 1000, 1000 // the rule: x + y == 2000
var moves, broken int

func transferOnce(amount int) {
	mu.Lock()
	defer mu.Unlock() // on every way out
	if x+y != 2000 {
		broken++
	}
	x -= amount // here the rule is false for a moment
	y += amount
	moves++
}

func main() {
	var wg sync.WaitGroup
	for i := 0; i < workers; i++ {
		amount := 1 - 2*(i%2) // 1 or -1
		wg.Add(1)
		go func() {
			defer wg.Done()
			for r := 0; r < rounds; r++ {
				transferOnce(amount)
			}
		}()
	}
	wg.Wait()
	fmt.Printf("moves %d, broken views %d\n", moves, broken)
	fmt.Printf("x %d, y %d, sum %d\n", x, y, x+y)
}
```

```js
const { Worker, isMainThread, workerData } = require('node:worker_threads');
const THREADS = 4, ROUNDS = 20000;
const LOCK = 0, X = 1, Y = 2, MOVES = 3, BROKEN = 4;   // places in the shared array

function lock(s) {
  if (Atomics.compareExchange(s, LOCK, 0, 1) === 0) return;  // fast path: it was free
  while (Atomics.exchange(s, LOCK, 2) !== 0) {               // 2 = somebody waits
    Atomics.wait(s, LOCK, 2);                                // sleep only if it is still 2
  }
}

function unlock(s) {
  if (Atomics.exchange(s, LOCK, 0) === 2) Atomics.notify(s, LOCK, 1);
}

function transfer({ s, amount }) {
  for (let i = 0; i < ROUNDS; i++) {
    lock(s);                          // protects the other four places
    try {
      if (s[X] + s[Y] !== 2000) s[BROKEN]++;
      s[X] -= amount;                 // here the rule is false for a moment
      s[Y] += amount;
      s[MOVES]++;
    } finally {
      unlock(s);                      // on every way out
    }
  }
}

async function main() {
  const s = new Int32Array(new SharedArrayBuffer(20));
  s[X] = s[Y] = 1000;
  await Promise.all(Array.from({ length: THREADS }, (_, i) => new Promise((ok, fail) => {
    const amount = i % 2 === 0 ? 1 : -1;
    new Worker(__filename, { workerData: { s, amount } }).on('exit', ok).on('error', fail);
  })));
  console.log(`moves ${s[MOVES]}, broken views ${s[BROKEN]}`);
  console.log(`x ${s[X]}, y ${s[Y]}, sum ${s[X] + s[Y]}`);
}

if (isMainThread) main();
else transfer(workerData);
```

```output
moves 80000, broken views 0
x 1000, y 1000, sum 2000
```

**What differs between the languages.** The release after an error is the main difference: `with` in Python, a destructor in C++, `defer` in Go, `try/finally` in Java. Java's `ReentrantLock` and `synchronized` let the owner lock again. `threading.Lock`, `std::mutex` and `sync.Mutex` do not: Python waits forever, and in C++ it is undefined behaviour. In Go the goroutine waits forever too, and if no other goroutine can run, the program stops with a deadlock error. `Atomics.wait` and `Atomics.notify` in JavaScript are modelled on the futex. Node 24.5 added `locks` in `worker_threads`, but it is experimental and works with promises.

## What goes wrong
| Mistake | Result | Fix |
|---|---|---|
| Network or disk call inside the lock | All threads wait for the slowest call | Copy the data under the lock, unlock, then call |
| Return or exception before unlock | The lock stays closed forever | `with`, `defer`, `finally` or a guard object |
| Two locks in different order | [[deadlock]] | One fixed order for all code |
| Readers without the lock | They see half of a change | Every access takes the lock, also reads |
| A new lock object in each call | It protects nothing | One lock that lives as long as the data |

## One level deeper
**Spinlock.** A spinlock waits in a loop and never sleeps. The Linux kernel uses it where sleeping is forbidden, for very short sections. In a normal program it is risky: if the scheduler stops the owner, all others burn CPU for a whole time slice. Many mutexes combine both: spin for a moment, then sleep. This helps because a sleep and a wake-up cost two [[context-switch|context switches]], a few microseconds.

**Who is next?** Most mutexes are not fair. A running thread may take the lock just before the thread that was woken up. This is good for speed, but one thread can wait for a long time. Go changes the mode: if a goroutine waits for more than 1 ms, the lock is handed directly to the longest waiter.

**Priority inversion.** A low-priority thread holds the lock that a high-priority thread needs, and a thread in the middle keeps the CPU. Linux offers futexes with *priority inheritance*: the owner temporarily gets the priority of the most important waiter.

**The cost is competition, not the lock.** With one thread, lock and unlock are two cheap atomic operations. With many threads, the [[cache-line|cache line]] with the lock moves from core to core. So measure the waiting time first. Then make the section shorter, or use several locks, for example one per part of a hash table.

The subtle point: a mutex protects **data**, not code. Write next to each lock which values it protects and which rule holds when it is free. And it normally protects them only in one process. With two servers, the lock must live with the data, for example in the database. See [[lease-fencing|leases and fencing]].

## Check yourself
? What does a mutex guarantee?
! Only one thread at a time is between lock and unlock. And the next owner sees everything that the previous owner wrote.

? Why does an uncontended lock need no system call?
! The state is an integer in user memory, and an atomic operation changes it from 0 to 1. The kernel is needed only to put a thread to sleep or to wake one.

? Why does `FUTEX_WAIT` take the expected value as an argument?
! The lock can become free between the failed attempt and the sleep. The kernel compares the value again. If it has changed, the thread does not sleep and tries again. Otherwise it could miss the wake-up and sleep forever.

? A service has 32 cores, uses 10% CPU, and its latency rises with the load. A thread dump shows 60 threads at the same `lock()`. What do you do?
! Find the owner in the dump and see what it does inside the lock. Often it is a remote call, a log write or a large loop. Move this work out of the lock. If the section is already short, split the data into parts with one lock each.
