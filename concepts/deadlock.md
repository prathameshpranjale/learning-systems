short: A circle of threads in which each one holds something that the next one needs. All of them wait forever. The usual cure is one fixed order in which everybody takes the locks.
lessons: concurrency/7, storage-engines/11, concurrency/8, concurrency/20
---
## In plain words
A narrow kitchen has one knife and one cutting board. Ana takes the knife and reaches for the board. Ben has already taken the board and reaches for the knife. Neither will put anything down before the salad is ready, so nobody ever eats.

A **deadlock** is a group of threads that wait for each other in a circle: each one holds a resource that the next one needs, and none gives its resource back while it waits. The program does not crash. It stops and stays silent.

## Why it exists
A single [[mutex]] cannot cause this problem between two threads, if every owner releases it. The trouble starts when an operation must hold **two** things at the same time.

Moving stock from one warehouse to another is such an operation. If you lock only one shelf at a time, another thread can see a moment in which the boxes are in neither place. So you hold both locks. Each function looks correct alone. The error is in the combination: one function locks A and then B, another locks B and then A.

The threads must meet in a window that may be only microseconds long. So the code can pass all tests and stop in production after three weeks.

## How it works
Four conditions must be true **at the same time**. They are named after Edward Coffman, who described them with two colleagues in 1971.

| Condition | Meaning | How to break it |
|---|---|---|
| Mutual exclusion | Only one thread can own the resource | Share immutable data, or copy it |
| Hold and wait | A thread keeps one resource and waits for another | Take all at once, or none |
| No preemption | Nobody can take the resource away | Give up after a failed try, let a database cancel one side |
| Circular wait | The waiting forms a closed circle | One fixed order for all locks |

Remove **one** of them, and a deadlock is impossible.

### The wait-for graph
Draw a box for each thread, and an arrow from each waiting thread to the thread that owns what it wants. A circle of arrows is a deadlock.

```graph
node Thread 1 0 0
node Thread 2 2 0
node Thread 3 1 1
node Thread 4 3 1
Thread 1 -> Thread 2: wants B
Thread 2 -> Thread 3: wants C
Thread 3 -> Thread 1: wants A
Thread 4 --> Thread 2: wants B
```

Threads 1, 2 and 3 form the circle. Thread 4 is not part of it, but it waits forever too.

### Why a fixed order works
Give every lock a number. The rule is: while you hold a lock, you may only ask for a **higher** number. This is **lock ordering**. In a circle, each thread waits for a lock with a higher number than all that it holds. Follow the arrows: the numbers must rise at every step, and yet end where they began. That cannot happen.

The number can be anything that never changes, such as an account ID or a primary key.

## Worked example
Lock numbers are A = 1, B = 2, C = 3. First, each thread takes its locks in the order of its own needs.

| Step | Event | Owners |
|---|---|---|
| 1 | T1 takes A | A: T1 |
| 2 | T2 takes B | A: T1, B: T2 |
| 3 | T3 takes C | A: T1, B: T2, C: T3 |
| 4 | T1 wants B, sleeps | the same |
| 5 | T2 wants C, sleeps | the same |
| 6 | T3 wants A, sleeps | the same, forever |

Now with the rule "lower number first". Only T3 changes: it needs C and A, so it must start with A.

| Step | Event | Owners |
|---|---|---|
| 1 | T1 takes A | A: T1 |
| 2 | T2 takes B | A: T1, B: T2 |
| 3 | T3 wants A, sleeps, and holds **nothing** | the same |
| 4 | T1 wants B, sleeps | the same |
| 5 | T2 takes C, works, releases B and C | A: T1 |
| 6 | T1 takes B, works, releases both | none |
| 7 | T3 takes A, then C, works | A: T3, C: T3 |

Threads still wait, but the one with the highest lock can always continue.

## In code
Part one builds the dangerous situation without hanging. Each thread takes its first lock, and both meet. Then each one **tries** the second lock and reports the result. A normal lock call would hang here. Part two moves stock in both directions 20,000 times with one fixed order.

```python
import threading

class Shelf:
    def __init__(self, number, boxes):
        self.number, self.boxes, self.lock = number, boxes, threading.Lock()

a, b = Shelf(1, 100_000), Shelf(2, 100_000)
meet, answers = threading.Barrier(2), {}

def opposite(name, first, second):
    with first.lock:
        meet.wait()                                  # now each thread holds one lock
        got = second.lock.acquire(blocking=False)    # a normal acquire would hang here
        if got: second.lock.release()
        answers[name] = "yes" if got else "no"
        meet.wait()                                  # keep the first lock until both have tried

def move(source, target, count):
    if source is target: return                      # the same lock twice would hang too
    low, high = sorted((source, target), key=lambda s: s.number)
    with low.lock, high.lock:                        # one order for everybody
        source.boxes -= count
        target.boxes += count

def many(source, target, count):
    for _ in range(10_000): move(source, target, count)

def run(*jobs):
    threads = [threading.Thread(target=f, args=args) for f, *args in jobs]
    for t in threads: t.start()
    for t in threads: t.join()

run((opposite, 1, a, b), (opposite, 2, b, a))
print("thread 1 holds A, can take B:", answers[1])
print("thread 2 holds B, can take A:", answers[2])
run((many, a, b, 3), (many, b, a, 2))
print("20000 moves finished, A:", a.boxes, "B:", b.boxes)
```

```java
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.locks.ReentrantLock;

public class Main {
    static class Shelf {
        final int number;
        int boxes;
        final ReentrantLock lock = new ReentrantLock();
        Shelf(int number, int boxes) { this.number = number; this.boxes = boxes; }
    }

    static final CyclicBarrier meet = new CyclicBarrier(2);
    static final String[] answers = new String[2];

    static void opposite(int name, Shelf first, Shelf second) {
        first.lock.lock();
        try {
            meet.await();                            // now each thread holds one lock
            boolean got = second.lock.tryLock();     // a normal lock() would hang here
            if (got) second.lock.unlock();
            answers[name] = got ? "yes" : "no";
            meet.await();                            // keep the first lock until both have tried
        } catch (Exception e) { throw new IllegalStateException(e); }
        finally { first.lock.unlock(); }
    }

    static void move(Shelf source, Shelf target, int count) {
        if (source == target) return;
        Shelf low = source.number < target.number ? source : target;
        Shelf high = low == source ? target : source;
        low.lock.lock();                             // one order for everybody
        try {
            high.lock.lock();
            try { source.boxes -= count; target.boxes += count; } finally { high.lock.unlock(); }
        } finally { low.lock.unlock(); }
    }

    static void run(Runnable x, Runnable y) throws InterruptedException {
        Thread s = new Thread(x), t = new Thread(y);
        s.start(); t.start();
        s.join(); t.join();
    }

    public static void main(String[] args) throws InterruptedException {
        Shelf a = new Shelf(1, 100_000), b = new Shelf(2, 100_000);
        run(() -> opposite(0, a, b), () -> opposite(1, b, a));
        System.out.println("thread 1 holds A, can take B: " + answers[0]);
        System.out.println("thread 2 holds B, can take A: " + answers[1]);
        run(() -> { for (int i = 0; i < 10_000; i++) move(a, b, 3); },
            () -> { for (int i = 0; i < 10_000; i++) move(b, a, 2); });
        System.out.println("20000 moves finished, A: " + a.boxes + " B: " + b.boxes);
    }
}
```

```cpp
#include <barrier>
#include <iostream>
#include <mutex>
#include <string>
#include <thread>

struct Shelf {
    int number, boxes;
    std::mutex lock{};
};

std::barrier meet(2);
std::string answers[2];

void opposite(int name, Shelf& first, Shelf& second) {
    std::lock_guard hold(first.lock);
    meet.arrive_and_wait();                          // now each thread holds one lock
    bool got = second.lock.try_lock();               // a normal lock() would hang here
    if (got) second.lock.unlock();
    answers[name] = got ? "yes" : "no";
    meet.arrive_and_wait();                          // keep the first lock until both have tried
}

void move_boxes(Shelf& source, Shelf& target, int count) {
    if (&source == &target) return;                  // the same lock twice would hang too
    Shelf& low = source.number < target.number ? source : target;
    Shelf& high = &low == &source ? target : source;
    std::lock_guard first(low.lock);                 // one order for everybody
    std::lock_guard second(high.lock);
    source.boxes -= count;
    target.boxes += count;
}

int main() {
    Shelf a{1, 100'000}, b{2, 100'000};
    {
        std::jthread t1([&] { opposite(0, a, b); }), t2([&] { opposite(1, b, a); });
    }                                                // a jthread joins here
    std::cout << "thread 1 holds A, can take B: " << answers[0] << "\n"
              << "thread 2 holds B, can take A: " << answers[1] << "\n";
    {
        std::jthread t1([&] { for (int i = 0; i < 10'000; i++) move_boxes(a, b, 3); });
        std::jthread t2([&] { for (int i = 0; i < 10'000; i++) move_boxes(b, a, 2); });
    }
    std::cout << "20000 moves finished, A: " << a.boxes << " B: " << b.boxes << "\n";
}
```

```go
package main

import (
	"fmt"
	"sync"
)

type Shelf struct {
	number, boxes int
	lock          sync.Mutex
}

var holds, tried sync.WaitGroup // both threads meet here

func opposite(answer *string, first, second *Shelf) {
	first.lock.Lock()
	defer first.lock.Unlock()
	holds.Done()
	holds.Wait() // now each goroutine holds one lock
	*answer = "no"
	if second.lock.TryLock() { // a normal Lock would hang here
		second.lock.Unlock()
		*answer = "yes"
	}
	tried.Done()
	tried.Wait() // keep the first lock until both have tried
}

func move(source, target *Shelf, count int) {
	if source == target {
		return // the same lock twice would hang too
	}
	low, high := source, target
	if low.number > high.number {
		low, high = high, low
	}
	low.lock.Lock() // one order for everybody
	defer low.lock.Unlock()
	high.lock.Lock()
	defer high.lock.Unlock()
	source.boxes -= count
	target.boxes += count
}

func run(times int, jobs ...func()) {
	var all sync.WaitGroup
	for _, job := range jobs {
		all.Go(func() {
			for range times {
				job()
			}
		})
	}
	all.Wait()
}

func main() {
	a, b := &Shelf{number: 1, boxes: 100_000}, &Shelf{number: 2, boxes: 100_000}
	holds.Add(2)
	tried.Add(2)
	var one, two string
	run(1, func() { opposite(&one, a, b) }, func() { opposite(&two, b, a) })
	fmt.Println("thread 1 holds A, can take B:", one)
	fmt.Println("thread 2 holds B, can take A:", two)
	run(10_000, func() { move(a, b, 3) }, func() { move(b, a, 2) })
	fmt.Println("20000 moves finished, A:", a.boxes, "B:", b.boxes)
}
```

```js
// One thread, but async tasks that keep a lock across an await can form the same circle.
class Lock {
  constructor() { this.taken = false; this.asleep = []; }
  tryLock() { return this.taken ? false : (this.taken = true); }
  async lock() { while (!this.tryLock()) await new Promise(wake => this.asleep.push(wake)); }
  unlock() { this.taken = false; this.asleep.shift()?.(); }
}
const pause = () => new Promise(setImmediate);       // lets the other task run
const a = { number: 1, boxes: 100_000, lock: new Lock() };
const b = { number: 2, boxes: 100_000, lock: new Lock() };

async function opposite(first, second) {
  await first.lock.lock();
  await pause();                                     // now each task holds one lock
  const got = second.lock.tryLock();                 // a normal lock() would hang here
  if (got) second.lock.unlock();
  await pause();                                     // keep the first lock until both have tried
  first.lock.unlock();
  return got ? 'yes' : 'no';
}

async function move(source, target, count) {
  if (source === target) return;                     // the same lock twice would hang too
  const [low, high] = source.number < target.number ? [source, target] : [target, source];
  await low.lock.lock();                             // one order for everybody
  await high.lock.lock();
  source.boxes -= count;
  target.boxes += count;
  high.lock.unlock();
  low.lock.unlock();
}

async function many(source, target, count) {
  for (let i = 0; i < 10_000; i++) await move(source, target, count);
}

async function main() {
  const [one, two] = await Promise.all([opposite(a, b), opposite(b, a)]);
  console.log('thread 1 holds A, can take B:', one);
  console.log('thread 2 holds B, can take A:', two);
  await Promise.all([many(a, b, 3), many(b, a, 2)]);
  console.log('20000 moves finished, A:', a.boxes, 'B:', b.boxes);
}
main();
```

```output
thread 1 holds A, can take B: no
thread 2 holds B, can take A: no
20000 moves finished, A: 90000 B: 110000
```

Check: A loses 3 x 10,000 and gains 2 x 10,000, so 100,000 becomes 90,000.

**What differs between the languages.** In C++, `std::scoped_lock both(a.lock, b.lock)` locks several mutexes safely without any order of yours: it tries, and releases everything when one is busy. Go stops the program with "all goroutines are asleep - deadlock!", but only if **every** goroutine is stuck, which almost never happens in a server. In Java, `jstack` finds circles of `synchronized` and `ReentrantLock` and prints them. JavaScript stays silent: a Node process may simply end while its tasks still wait.

## What goes wrong
- **A callback under a lock.** Your class calls a listener while it holds its lock. The listener takes another lock, and elsewhere the order is reversed. Unlock first, then call the listeners.
- **Resources that are not locks.** Each request holds one database connection and asks the pool for a second one. With 10 connections and 10 such requests, all wait. The same happens to tasks in a [[thread-pool]] that wait for each other.
- **The same lock twice.** A method holds a lock and calls another method that takes it again. With `threading.Lock` or Go's `sync.Mutex`, the thread blocks itself, and no second thread is needed. In C++ this is undefined behaviour. Move the inner part into a private method that takes no lock.
- **A timeout as the only cure.** It turns "forever" into "an error after some seconds". Without a random pause, both sides collide again: a [[lock-ordering-livelock|livelock]].

| Choose | When |
|---|---|
| One lock for both objects | Traffic is low. It is simple and often fast enough |
| Fixed order | You know all locks before you start |
| Try, release all, pause, repeat | The second lock is known only after a look at the first |
| Detect and cancel | You run a database and cannot control the callers |

## One level deeper
**Databases** look for circles, because applications lock rows in any order.

- **PostgreSQL** waits first. If a lock is not granted within `deadlock_timeout` (1 second by default), the waiting process builds the wait-for graph and searches for a circle that contains itself. If it finds one, it cancels its own [[transaction]] with error code `40P01`.
- **InnoDB** in MySQL has active detection switched on by default. It tries to roll back the smaller transaction, measured by the rows it changed. If you turn detection off, only `innodb_lock_wait_timeout` (50 seconds by default) ends the wait. By default, that timeout undoes only the last statement. The transaction stays open and keeps its other locks until you roll it back.

After a deadlock error in either database, the application must be ready to run the whole transaction again.

**The Linux kernel proves the order.** A debugging tool called lockdep records which kinds of locks are taken while others are held. If it sees A before B and later B before A, it reports a possible deadlock, even if none happened. ThreadSanitizer can do this for C++ too. You find the error in a test, without the unlucky timing.

**Several machines.** In a [[two-phase-commit|distributed transaction]], no single server sees the whole circle. Distributed systems therefore mostly use time limits, or a rule based on age: an older transaction may wait for a younger one, but a younger one that meets an older one is cancelled (wait-die). All arrows then point from old to young, so no circle can close.

## Check yourself
? Name the four conditions. Which one do you normally remove in application code?
! Mutual exclusion, hold and wait, no preemption, circular wait. Normally you remove the circular wait, with one fixed order for all locks.

? Thread 1 locks A then B. Thread 2 locks B then C. Can they deadlock?
! Not these two alone. Thread 2 never waits for A, so there is no way back to thread 1, and the order A, B, C fits both. A third thread that holds C and wants A closes the circle.

? How do you tell a deadlock from an endless loop on a server that does not answer?
! Look at the CPU. A deadlock uses almost none, because all threads sleep. An endless loop keeps a core busy. In a deadlock, two stack dumps some seconds apart show the same threads at the same lock lines.

? Your log shows "deadlock detected" from PostgreSQL about ten times a day. The queries update several rows of one table. What do you do?
! The transactions lock the rows in different orders. Sort the rows by primary key before the updates, or lock them first with `SELECT ... ORDER BY id FOR UPDATE`. Keep a retry of the whole transaction with a random pause for the cases that remain.
