short: A race condition is a bug where the result depends on which thread or request is faster. Each one alone is correct, but one of them acts on a value that another has changed in the meantime.
lessons: concurrency/2, concurrency/21, concurrency/16, api-design/2
---
## In plain words
Two flatmates share a fridge. Anna sees that there is no milk and goes to the shop. Ten minutes later, Ben sees that there is no milk and goes too. Now there are two bottles. Nobody made a mistake: both looked, and both decided correctly. The problem is the time between looking and acting. Ben could not see that Anna was already on the way.

A **race condition** is a bug where the result depends on the order in time of two or more [[thread|threads]], processes or requests. Some orders give the right result, others do not, and the program does nothing to forbid the wrong ones.

## Why it exists
We run things at the same time because it is faster. Then two facts meet:

- **A step in your code is not one step in the machine.** `total += 5` is a read, an addition and a write. "If free, then book" is a question and an action.
- **You do not control the order.** The [[cpu-scheduler|CPU scheduler]] can stop a thread between any two instructions, and on several cores both really run at once.

This makes the bug hard to find. With two threads there are many possible orders, and perhaps one in a million is wrong. The test on your laptop is green 1,000 times. In production, with 5,000 operations per second, one in a million happens about every 200 seconds. A debugger or an extra log line changes the timing, and the bug disappears while you look.

## How it works
Most races have the same shape: **read, decide, write**. Between the read and the write there is a window. If another thread writes in this window, the decision stands on an old value.

```seq
Thread A -> Balance: read
Balance --> Thread A: 100
Thread B -> Balance: read
Balance --> Thread B: 100
note: Both think: 100 is enough for 80
Thread A -> Balance: subtract 80
Thread B -> Balance: subtract 80
note: The balance is -60
```

The part of the code from the first read to the last write is the **critical section**. The rule for a repair is short: *no other thread may change the data between the read and the write that depends on it.* There are four ways to get this:

1. **Do not share.** Give each thread its own data and combine it at the end.
2. **One at a time.** A [[mutex|mutex]] around the whole critical section.
3. **One step.** An atomic operation of the hardware, such as fetch-and-add.
4. **Check again while writing.** [[compare-and-swap|Compare-and-swap]] writes only if the value is still the old one. With a database this is [[optimistic-locking|optimistic locking]].

### Data race is a different word
A **data race** is a rule of the language: two threads access the same memory location, at least one writes, at least one access is not atomic, and nothing orders them. A race *condition* is an error in the logic. You can remove every data race and still have a race condition. The program below shows exactly this.

## Worked example
How many orders are wrong? Two threads each do `x = x + 1` on a shared `x = 0`. Each does a read (R) and a write (W). A's R comes before A's W, and the same for B. So there are 4! / (2! × 2!) = 6 possible orders.

| Order | A reads | B reads | Final x | Right? |
|---|---|---|---|---|
| RA WA RB WB | 0 | 1 | 2 | yes |
| RB WB RA WA | 1 | 0 | 2 | yes |
| RA RB WA WB | 0 | 0 | 1 | no |
| RA RB WB WA | 0 | 0 | 1 | no |
| RB RA WA WB | 0 | 0 | 1 | no |
| RB RA WB WA | 0 | 0 | 1 | no |

Four of six orders are wrong. With one increment per thread, the wrong orders are rare in a real run, because the window is only about a nanosecond wide. But if there is a network call between R and W, the window is milliseconds wide, and the wrong orders become normal.

## In code
An account has 100. Two threads want to take out 80 each. To make the bug happen **every time**, a *barrier* holds both threads between the check and the action until both have checked. Each single access is safe, so there is no data race. The second version makes check and action one unit.

```python
import threading

lock = threading.Lock()
both_checked = threading.Barrier(2)
balance = paid = 0

def careless(amount):
    global balance, paid
    with lock:
        enough = balance >= amount       # safe alone
    both_checked.wait()                  # the bad moment, on purpose
    if enough:
        with lock:                       # safe alone, but the answer above is old
            balance -= amount
            paid += 1

def correct(amount):
    global balance, paid
    with lock:                           # one lock from the check to the change
        if balance >= amount:
            balance -= amount
            paid += 1

def run(name, withdraw):
    global balance, paid
    balance, paid = 100, 0
    threads = [threading.Thread(target=withdraw, args=(80,)) for _ in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    print(f"{name}: paid {paid} times, balance {balance}")

run("careless", careless)
run("correct", correct)
```

```java
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.IntConsumer;

public class Main {
    static final Object lock = new Object();
    static final CyclicBarrier bothChecked = new CyclicBarrier(2);
    static final AtomicInteger balance = new AtomicInteger(), paid = new AtomicInteger();

    static void careless(int amount) {
        boolean enough = balance.get() >= amount;   // safe alone
        try {
            bothChecked.await();                    // the bad moment, on purpose
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
        if (enough) {
            balance.addAndGet(-amount);             // safe alone, but the answer above is old
            paid.incrementAndGet();
        }
    }

    static void correct(int amount) {
        synchronized (lock) {                       // one lock from the check to the change
            if (balance.get() >= amount) {
                balance.addAndGet(-amount);
                paid.incrementAndGet();
            }
        }
    }

    static void run(String name, IntConsumer withdraw) throws InterruptedException {
        balance.set(100);
        paid.set(0);
        Thread a = new Thread(() -> withdraw.accept(80)), b = new Thread(() -> withdraw.accept(80));
        a.start();
        b.start();
        a.join();
        b.join();
        System.out.println(name + ": paid " + paid + " times, balance " + balance);
    }

    public static void main(String[] args) throws InterruptedException {
        run("careless", Main::careless);
        run("correct", Main::correct);
    }
}
```

```cpp
#include <atomic>
#include <barrier>
#include <iostream>
#include <mutex>
#include <string>
#include <thread>

std::mutex m;
std::barrier both_checked(2);
std::atomic<int> balance, paid;

void careless(int amount) {
    bool enough = balance.load() >= amount;       // safe alone
    both_checked.arrive_and_wait();               // the bad moment, on purpose
    if (enough) {
        balance.fetch_sub(amount);                // safe alone, but the answer above is old
        paid++;
    }
}

void correct(int amount) {
    std::lock_guard guard(m);                     // one lock from the check to the change
    if (balance >= amount) {
        balance -= amount;
        paid++;
    }
}

void run(const std::string& name, void (*withdraw)(int)) {
    balance = 100;
    paid = 0;
    std::thread a(withdraw, 80), b(withdraw, 80);
    a.join();
    b.join();
    std::cout << name << ": paid " << paid << " times, balance " << balance << "\n";
}

int main() {
    run("careless", careless);
    run("correct", correct);
}
```

```go
package main

import (
	"fmt"
	"sync"
	"sync/atomic"
)

var mu sync.Mutex
var checked sync.WaitGroup // used as a barrier for two goroutines
var balance, paid atomic.Int32

func careless(amount int32) {
	enough := balance.Load() >= amount // safe alone
	checked.Done()
	checked.Wait() // the bad moment, on purpose
	if enough {
		balance.Add(-amount) // safe alone, but the answer above is old
		paid.Add(1)
	}
}

func correct(amount int32) {
	mu.Lock() // one lock from the check to the change
	defer mu.Unlock()
	if balance.Load() >= amount {
		balance.Add(-amount)
		paid.Add(1)
	}
}

func run(name string, withdraw func(int32)) {
	balance.Store(100)
	paid.Store(0)
	var wg sync.WaitGroup
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			withdraw(80)
		}()
	}
	wg.Wait()
	fmt.Printf("%s: paid %d times, balance %d\n", name, paid.Load(), balance.Load())
}

func main() {
	checked.Add(2)
	run("careless", careless)
	run("correct", correct)
}
```

```js
const { Worker, isMainThread, workerData } = require('node:worker_threads');
const BALANCE = 0, PAID = 1, CHECKED = 2;          // places in the shared array

function careless(s, amount) {
  const enough = Atomics.load(s, BALANCE) >= amount; // safe alone
  if (Atomics.add(s, CHECKED, 1) === 1) Atomics.notify(s, CHECKED);
  else Atomics.wait(s, CHECKED, 1);                // the bad moment, on purpose
  if (enough) {
    Atomics.sub(s, BALANCE, amount);               // safe alone, but the answer above is old
    Atomics.add(s, PAID, 1);
  }
}

function correct(s, amount) {
  for (;;) {
    const seen = Atomics.load(s, BALANCE);
    if (seen < amount) return;
    // Write only if the balance is still the one that we checked.
    if (Atomics.compareExchange(s, BALANCE, seen, seen - amount) === seen) break;
  }
  Atomics.add(s, PAID, 1);
}

async function run(name) {
  const s = new Int32Array(new SharedArrayBuffer(12));
  s[BALANCE] = 100;
  await Promise.all([1, 2].map(() => new Promise((ok, fail) => {
    new Worker(__filename, { workerData: { name, s } }).on('exit', ok).on('error', fail);
  })));
  console.log(`${name}: paid ${s[PAID]} times, balance ${s[BALANCE]}`);
}

if (isMainThread) run('careless').then(() => run('correct'));
else ({ careless, correct })[workerData.name](workerData.s, 80);
```

```output
careless: paid 2 times, balance -60
correct: paid 1 times, balance 20
```

**What differs between the languages.** Java, C++, Go and JavaScript use atomic variables for the single steps. Python has none in the standard library, so a short lock makes each step safe. JavaScript has no mutex that blocks a worker. (Node has had `locks` in `worker_threads` since 24.5, but it is experimental and works with promises.) So its correct version uses compare-and-swap: try, and repeat if somebody was faster. Without atomics, the C++ program would also have a data race, which is undefined behaviour.

## What goes wrong
| Mistake | Why it fails | Fix |
|---|---|---|
| Lock around the read, another lock around the write | The window between them stays open | One lock from the check to the change |
| `if not exists(path): create(path)` | Another process creates the file in between | Open with `O_CREAT` and `O_EXCL`, and handle the error |
| Read a row, compute, `UPDATE` with the result | Two requests overwrite each other | `UPDATE ... SET n = n - 1 WHERE n > 0`, or a version column |
| Add `sleep(100)` until the test is green | The window moves, it does not close | Find the shared data and protect it |
| A mutex, but the service has three servers | Each server has its own mutex | A rule in the database, for example a unique index |

## One level deeper
**One thread is not enough protection.** In [[async-await]] code, only one callback runs at a time. But every `await` is a place where others can run. `const n = await read(); await write(n + 1)` has the same window as two threads. The [[gil|GIL]] of Python does not help either: it protects the interpreter, not your sequence of steps.

**The compiler takes part.** For C++, a data race is undefined behaviour, so the compiler may assume that there is none. A loop `while (!done) {}` on a plain variable can be compiled to an endless loop, because "nobody else changes it". See [[memory-ordering]].

**Tools find data races, not logic.** ThreadSanitizer (`-fsanitize=thread`) and `go test -race` record which accesses are ordered by locks and other synchronisation. They report a pair without order, even if this run gave the right result. But they see only code that really runs, and they make it several times slower. They stay silent about our careless version, because all its accesses are atomic.

**Databases have the same problem.** At the default level of PostgreSQL, Read Committed, two transactions can both read 100 and both write a value computed from it. `SELECT ... FOR UPDATE` makes the second one wait. At the level Repeatable Read, the second one fails with an error, and the program must repeat it. See [[isolation-levels]].

The very good answer names the **invariant**, the sentence that must always be true: "the balance is never negative". Then it shows that one lock, one atomic step or one constraint covers every place that could break it.

## Check yourself
? Why is `x = x + 1` not safe with two threads?
! It is a read, an addition and a write. Both threads can read the same old value, and then one of the two updates is lost.

? What is the difference between a data race and a race condition?
! A data race is unordered access to the same memory with at least one write and without atomics. A race condition is a logic error that depends on timing. Code with only atomic or locked accesses can still have a race condition.

? A function `getOrCreate(key)` uses a thread-safe map, first `containsKey`, then `put`. Is it correct?
! No. Each call is safe, but the pair is not. Two threads can both see that the key is missing and create two objects. Use one operation, such as `computeIfAbsent` or `putIfAbsent`.

? A shop sells 101 of 100 tickets about once per week, always during a big sale. Where do you look first?
! For a read of the stock, a decision and a later write. Load makes overlapping requests likely. Repair it with one conditional `UPDATE` that checks `stock > 0`, and test the number of changed rows. A constraint `CHECK (stock >= 0)` is a second safety net.
