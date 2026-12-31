short: Compare-and-swap (CAS) is one indivisible step of the processor: write a new value only if the old value is still the one I expect. Lock-free code and most locks are built on it.
lessons: concurrency/6, concurrency/3, c-cpp/11, java/11
---
## In plain words
A price list hangs on a wall. You note the price 10, go to your desk and work out a new one. Back at the wall, you look again. If the list still says 10, you replace it. If somebody changed it to 12, your calculation is old. You take the 12 and start again.

**Compare-and-swap** does the last step for one value in memory. `CAS(address, expected, new)` compares the value at the address with `expected`. If they are equal, it writes `new` and reports success. If not, it changes nothing and reports failure. No other thread can come between the comparison and the write.

## Why it exists
Threads often change a shared value based on its old value: `x = f(x)`. This is a read, a calculation and a write. If another thread writes in between, its change is lost. That is a [[race-condition]].

A [[mutex]] fixes this, but it has a price. If the owner of the lock is paused by the scheduler, everybody waits for a thread that does nothing. And a signal handler must not wait for a lock at all, because the interrupted code may be the owner.

There is also a question of beginning: how is the mutex itself built? "If the lock is free, take it" is again a read and a write. Somewhere there must be one step that cannot be divided. The hardware provides it.

Processors have special instructions for simple cases, such as an atomic addition. CAS is the general one. With it you can build **any** change of one value: a maximum, a limit, a new head of a list.

## How it works
### The instruction
On x86-64 it is `lock cmpxchg`. The core brings the [[cache-line]] into its own cache as the only owner. It keeps the line until the comparison and the write are done. Requests from other cores wait for this short time. So the rule of [[cache-coherence]] "one writer at a time" now covers the whole step.

### The loop
One CAS can fail, so code puts it into a loop:

```graph
node Read the value 0 0
node Compute the new one 1 0
node CAS 2 0
node Done 3 0
node Another thread won 2 1
Read the value -> Compute the new one: seen
Compute the new one -> CAS: seen, new
CAS -> Done: success
CAS -> Another thread won: failure
Another thread won -> Read the value: start again
```

1. Read the current value into `seen`.
2. Compute the new value from `seen`. This part must have no side effects, because it may run several times.
3. `CAS(address, seen, new)`. On success, you are done.
4. On failure, somebody else changed the value. Take the current value as `seen` and go back to step 2.

A failure means that another thread was successful. So the group always makes progress, even if one thread is paused at the worst moment. This property is called **lock-free**.

### Order for other data
A successful CAS usually also acts as acquire and release. The writes you did before it are visible to a thread that reads the new value. See [[memory-ordering]].

## Worked example
A server records the slowest request so far, in milliseconds. `peak` is 10. Thread A measured 30, thread B measured 20.

| Step | Thread A | Thread B | peak |
|---|---|---|---|
| 1 | reads 10 | | 10 |
| 2 | | reads 10 | 10 |
| 3 | | CAS(10, 20) works | 20 |
| 4 | CAS(10, 30) fails, sees 20 | | 20 |
| 5 | 30 is more than 20: CAS(20, 30) works | | 30 |

With plain writes, this order is possible: both read 10, A writes 30, B writes 20. The peak is then 20, and the slowest request is forgotten.

**The cost of a crowd.** Assume that 8 threads read the same value at the same moment, and in each round only one CAS wins. The tries are 8 + 7 + 6 + 5 + 4 + 3 + 2 + 1 = **36** for 8 changes, so 28 were useless. With 32 threads it is 32 × 33 / 2 = 528 tries for 32 changes. Each try also needs the cache line, which must travel between the cores.

## In code
First, one failure is forced: another thread is played by a simple write between the read and the CAS. Then four real threads run 5,000 rounds each. Every round updates a maximum and a counter with the same CAS loop. The number of retries differs from run to run, but the final values do not.

```python
import threading

class Cell:
    """Python has no public CAS. This class plays the hardware: the lock makes one step of it."""
    def __init__(self, value):
        self.value, self._step = value, threading.Lock()

    def cas(self, expected, new):
        with self._step:
            if self.value != expected:
                return False
            self.value = new
            return True

def update(cell, f):
    while True:
        seen = cell.value
        if cell.cas(seen, f(seen)):
            return                       # nobody was faster

cell = Cell(10)
seen = cell.value
cell.value = 20                          # another thread is faster
print("first try:", cell.cas(seen, 30), "value", cell.value)
seen = cell.value
print("second try:", cell.cas(seen, 30), "value", cell.value)

THREADS, ROUNDS = 4, 5000
peak, count = Cell(0), Cell(0)

def work(t):
    for i in range(ROUNDS):
        x = i * THREADS + t + 1
        update(peak, lambda v: max(v, x))
        update(count, lambda v: v + 1)

threads = [threading.Thread(target=work, args=(t,)) for t in range(THREADS)]
for t in threads: t.start()
for t in threads: t.join()
print("peak", peak.value, "count", count.value)
```

```java
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.IntUnaryOperator;

public class Main {
    static final int THREADS = 4, ROUNDS = 5000;

    // The JDK has this method: AtomicInteger.updateAndGet
    static void update(AtomicInteger cell, IntUnaryOperator f) {
        while (true) {
            int seen = cell.get();
            if (cell.compareAndSet(seen, f.applyAsInt(seen))) return;   // nobody was faster
        }
    }

    public static void main(String[] args) throws InterruptedException {
        var cell = new AtomicInteger(10);
        int seen = cell.get();
        cell.set(20);                                                   // another thread is faster
        report("first try", cell.compareAndSet(seen, 30), cell);
        seen = cell.get();
        report("second try", cell.compareAndSet(seen, 30), cell);

        var peak = new AtomicInteger();
        var count = new AtomicInteger();
        var threads = new Thread[THREADS];
        for (int t = 0; t < THREADS; t++) {
            int id = t;
            threads[t] = new Thread(() -> {
                for (int i = 0; i < ROUNDS; i++) {
                    int x = i * THREADS + id + 1;
                    update(peak, v -> Math.max(v, x));
                    update(count, v -> v + 1);
                }
            });
            threads[t].start();
        }
        for (var t : threads) t.join();
        System.out.println("peak " + peak + " count " + count);
    }

    static void report(String name, boolean ok, AtomicInteger cell) {
        System.out.println(name + ": " + (ok ? "True" : "False") + " value " + cell);
    }
}
```

```cpp
#include <algorithm>
#include <atomic>
#include <iostream>
#include <thread>
#include <vector>

template <class F>
void update(std::atomic<int>& cell, F f) {
    int seen = cell.load();
    // On failure, compare_exchange writes the current value into seen
    while (!cell.compare_exchange_weak(seen, f(seen))) {}
}

void report(const char* name, bool ok, const std::atomic<int>& cell) {
    std::cout << name << ": " << (ok ? "True" : "False") << " value " << cell << "\n";
}

int main() {
    std::atomic<int> cell{10};
    int seen = cell.load();
    cell = 20;                                             // another thread is faster
    bool ok = cell.compare_exchange_strong(seen, 30);      // fails, and now seen is 20
    report("first try", ok, cell);
    ok = cell.compare_exchange_strong(seen, 30);
    report("second try", ok, cell);

    constexpr int THREADS = 4, ROUNDS = 5000;
    std::atomic<int> peak{0}, count{0};
    std::vector<std::jthread> threads;
    for (int t = 0; t < THREADS; t++)
        threads.emplace_back([&, t] {
            for (int i = 0; i < ROUNDS; i++) {
                int x = i * THREADS + t + 1;
                update(peak, [x](int v) { return std::max(v, x); });
                update(count, [](int v) { return v + 1; });
            }
        });
    threads.clear();                                       // a jthread joins when it is destroyed
    std::cout << "peak " << peak << " count " << count << "\n";
}
```

```go
package main

import (
	"fmt"
	"sync"
	"sync/atomic"
)

func update(cell *atomic.Int32, f func(int32) int32) {
	for {
		seen := cell.Load()
		if cell.CompareAndSwap(seen, f(seen)) {
			return // nobody was faster
		}
	}
}

func report(name string, ok bool, cell *atomic.Int32) {
	word := "False"
	if ok {
		word = "True"
	}
	fmt.Println(name+":", word, "value", cell.Load())
}

func main() {
	var cell atomic.Int32
	cell.Store(10)
	seen := cell.Load()
	cell.Store(20) // another goroutine is faster
	report("first try", cell.CompareAndSwap(seen, 30), &cell)
	seen = cell.Load()
	report("second try", cell.CompareAndSwap(seen, 30), &cell)

	const threads, rounds = 4, 5000
	var peak, count atomic.Int32
	var wg sync.WaitGroup
	for t := 0; t < threads; t++ {
		wg.Add(1)
		go func(t int) {
			defer wg.Done()
			for i := 0; i < rounds; i++ {
				x := int32(i*threads + t + 1)
				update(&peak, func(v int32) int32 { return max(v, x) })
				update(&count, func(v int32) int32 { return v + 1 })
			}
		}(t)
	}
	wg.Wait()
	fmt.Println("peak", peak.Load(), "count", count.Load())
}
```

```js
const { Worker, isMainThread, workerData } = require('worker_threads');
const THREADS = 4, ROUNDS = 5000;

// Atomics.compareExchange returns the OLD value. It worked if that is the expected one.
const cas = (cells, i, expected, next) =>
  Atomics.compareExchange(cells, i, expected, next) === expected;

function update(cells, i, f) {
  while (true) {
    const seen = Atomics.load(cells, i);
    if (cas(cells, i, seen, f(seen))) return;     // nobody was faster
  }
}

const report = (name, ok, cells) =>
  console.log(`${name}: ${ok ? 'True' : 'False'} value ${cells[0]}`);

async function main() {
  const cell = new Int32Array(new SharedArrayBuffer(4));
  cell[0] = 10;
  let seen = Atomics.load(cell, 0);
  Atomics.store(cell, 0, 20);                     // another thread is faster
  report('first try', cas(cell, 0, seen, 30), cell);
  seen = Atomics.load(cell, 0);
  report('second try', cas(cell, 0, seen, 30), cell);

  const shared = new Int32Array(new SharedArrayBuffer(8));   // [peak, count]
  await Promise.all(Array.from({ length: THREADS }, (_, t) => new Promise((resolve, reject) => {
    new Worker(__filename, { workerData: { shared, t } }).on('exit', resolve).on('error', reject);
  })));
  console.log(`peak ${shared[0]} count ${shared[1]}`);
}

if (isMainThread) main();
else {
  const { shared, t } = workerData;
  for (let i = 0; i < ROUNDS; i++) {
    const x = i * THREADS + t + 1;
    update(shared, 0, (v) => Math.max(v, x));
    update(shared, 1, (v) => v + 1);
  }
}
```

```output
first try: False value 20
second try: True value 30
peak 20000 count 20000
```

**What differs between the languages.** The result of a failed CAS is reported in different ways. Java's `compareAndSet` and Go's `CompareAndSwap` return only true or false, so you read again. Java also has `compareAndExchange`, which returns the value that it found. C++ writes the current value into `expected` for you. JavaScript returns the old value, and forgetting the comparison is a common bug. Python has no CAS for programs, so the class above imitates one with a lock.

## What goes wrong
- **Side effects inside the loop.** The function sends an e-mail or adds to a list, and a retry does it twice. Compute first, swap, and act after the success.
- **Reading twice.** `if (x.get() > 0) x.compareAndSet(x.get(), x.get() - 1)`. Another thread can change `x` between the reads, and the value falls below 0. Read once into a local variable and use only that.
- **Two variables.** A CAS protects one value. `balance` and `lastChange` in two atomics can disagree. Put both into one immutable object and swap the pointer, or use a mutex.
- **Same value, different world.** The value went from A to B and back to A, and the CAS does not notice. This is the [[aba-problem]].
- **High contention.** Many threads repeat in vain and burn CPU. Use a built-in atomic addition, split the value as in a [[sharded-counter]], or take a mutex.

| Choose | When |
|---|---|
| Atomic add | You only count |
| CAS loop | One value, a short calculation, few threads at the same time |
| Mutex | Several values must fit together, or the work is long |

## One level deeper
**Two kinds of hardware.** ARM traditionally has a pair of instructions: `ldxr` reads and marks the address, `stxr` writes only if the mark is still there. An interrupt can remove the mark, and then the write fails although the value is the same. This is why C++ has `compare_exchange_weak`, which may fail without a reason. In a loop that is fine, and it can be cheaper on ARM. Use `strong` if you try only once. ARMv8.1 added real `cas` instructions.

**A mutex starts with a CAS.** The fast path of a typical mutex on Linux is one CAS from "free" to "taken". Only if it fails does the thread ask the kernel to sleep. So "lock-free instead of a mutex" does not save the atomic instruction. It saves the second step, the unlock. A mutex without contention costs somewhat more than one atomic operation, but it is still cheap: some tens of nanoseconds.

**Lock-free is not wait-free.** The group makes progress, but one unlucky thread may lose every round. **Wait-free** means that each thread finishes in a limited number of steps. An atomic add on x86 is one instruction and never repeats.

**The same idea at another scale.** [[optimistic-locking]] in a database is a CAS on a row: `UPDATE ... WHERE id = 5 AND version = 7`. Zero changed rows means failure: read again and retry. HTTP does it with `If-Match` and an ETag.

## Check yourself
? What does a CAS do, in one sentence?
! In one indivisible step, it writes a new value only if the memory still holds the expected old value, and it reports whether it did.

? Why does a failed CAS not mean that something is wrong?
! It means that another thread changed the value first. You take the new value, compute again and retry. The group has made progress.

? Why must the calculation inside the loop have no side effects?
! It can run several times before one CAS succeeds. Each extra run would repeat the side effect.

? A service uses a CAS loop on one counter. With 4 threads it is fast. With 64 threads the CPU is at 100% and throughput falls. Why, and what do you do?
! Per round, only one thread wins and the others repeat. The cache line also travels between all cores. Use an atomic add, which never retries, or better a sharded counter. If the calculation is larger, a mutex lets the losers sleep.
