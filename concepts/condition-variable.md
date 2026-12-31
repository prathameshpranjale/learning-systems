short: Two tools that let a thread sleep until something is true. A condition variable is a waiting room next to a mutex and remembers nothing. A semaphore is a counter of permits and remembers every release.
lessons: concurrency/4, concurrency/8, concurrency/21, java/11
---
## In plain words
You wait for a table in a full restaurant. You sit down in the waiting area until somebody calls you. When you are called, you still look at the table, because another guest may have taken it. That is a **condition variable**: a place where threads sleep until another thread says "look again".

A car park works in another way. A display counts the free places. Each car that enters takes one, and each car that leaves gives one back. At zero, you wait at the gate. That is a **semaphore**: a counter of permits, where a thread that finds zero sleeps until a permit comes back.

## Why it exists
A [[mutex]] answers one question: "may I touch this data now?". Threads often have a second question: "is there something for me to do yet?". A worker waits for a job. A main [[thread]] waits for a result.

With only a mutex, the worker must look again and again. Without a pause this burns a whole core. With `sleep(10 ms)` between two looks it wakes up 100 times per second for nothing, and still reacts 5 ms late on average.

"Unlock the mutex, then sleep" sounds like the answer, but it has a hole. Between the two steps another thread can add the job and send its signal. Nobody sleeps yet, so the signal wakes nobody. Then the worker falls asleep, although a job is there. This is the **lost wake-up**. Unlocking and going to sleep must be one step that no signal can slip through, and a program cannot build that from a mutex alone.

## How it works
### Condition variable
It always belongs to a mutex and to some ordinary data, such as a flag or a list. The data is the **condition**. The variable itself is only a list of sleeping threads.

- `wait`: join the list, unlock the mutex and sleep, as one atomic step. After the wake-up, lock the mutex again, and only then return.
- `notify_one` (also `signal`): wake one sleeper. If there is none, nothing happens.
- `notify_all` (also `broadcast`): wake all sleepers. They still get the mutex one after another.

```seq
Worker -> Mutex: lock
note: The worker checks the data. There is no job.
Worker -> Waiting room: wait (joins the list, unlocks, sleeps)
Boss -> Mutex: lock
note: The boss adds a job to the data
Boss -> Waiting room: notify_one
Boss -> Mutex: unlock
Waiting room --> Worker: wake up
Worker -> Mutex: lock again
note: The worker checks the data again and takes the job
```

The check always stands in a loop: `while no job: wait`. A notification means "something may have changed", not "the condition is true for you".

### Semaphore
It holds one number. `acquire` takes 1 away, or sleeps if the number is 0. `release` adds 1 and wakes a sleeper. A release that comes too early is simply counted.

### Monitor
A **monitor** is an object that keeps its data private and runs its methods under one mutex, with condition variables inside. A blocking queue is a typical one. In Java, every object has a built-in lock and one waiting room (`synchronized`, `wait`, `notifyAll`).

## Worked example
Two workers, W1 and W2, share a list of jobs. The mutex protects the list. The boss adds **one** job, and W2 arrives at a bad moment.

| Step | Event | Jobs | Sleeping | Holds the mutex |
|---|---|---|---|---|
| 1 | W1 locks, finds no job, calls `wait` | 0 | W1 | nobody |
| 2 | The boss locks and adds a job | 1 | W1 | boss |
| 3 | The boss calls `notify_one` and unlocks | 1 | nobody | nobody |
| 4 | W2 arrives and locks before W1 does | 1 | nobody | W2 |
| 5 | W2 takes the job and unlocks | 0 | nobody | nobody |
| 6 | W1 gets the mutex, and `wait` returns | 0 | nobody | W1 |

With `if`, W1 now takes a job from an empty list and crashes. With `while`, it checks again, sees 0 and goes back to sleep. No thread did anything wrong. The state changed between "wake up" and "own the mutex".

## In code
The program builds a semaphore from a mutex and a condition variable. Then it uses it in three ways: an early signal, a limit of two workers at a time, and a count of finished workers.

```python
import threading

class Semaphore:
    def __init__(self, permits):
        self.permits = permits
        self.changed = threading.Condition()       # contains its own lock

    def acquire(self):
        with self.changed:
            while self.permits == 0:               # a loop: the permit may be gone again
                self.changed.wait()                # unlock + sleep, later lock again
            self.permits -= 1

    def release(self):
        with self.changed:
            self.permits += 1                      # change the data under the lock
            self.changed.notify()

early = Semaphore(0)
early.release()                                    # nobody is waiting yet
early.acquire()                                    # does not hang: the permit was counted
print("early signal remembered: yes")

limit, finished, stats = Semaphore(2), Semaphore(0), threading.Lock()
inside = jobs = 0
too_many = False

def worker():
    global inside, jobs, too_many
    for _ in range(100):
        limit.acquire()
        with stats:
            inside += 1
            too_many = too_many or inside > 2
        with stats:
            inside -= 1
            jobs += 1
        limit.release()
    finished.release()

for _ in range(6):
    threading.Thread(target=worker).start()
for _ in range(6):
    finished.acquire()                             # one permit per finished worker
print("jobs done:", jobs)
print("more than 2 inside:", "yes" if too_many else "never")
print("free permits at the end:", limit.permits)
```

```java
public class Main {
    static class Semaphore {
        private int permits;                         // guarded by this
        Semaphore(int permits) { this.permits = permits; }

        synchronized void acquire() throws InterruptedException {
            while (permits == 0) wait();             // unlock + sleep, later lock again
            permits--;
        }
        synchronized void release() { permits++; notify(); }
        synchronized int free() { return permits; }
    }

    static final Object stats = new Object();
    static int inside = 0, jobs = 0;
    static boolean tooMany = false;

    public static void main(String[] args) throws InterruptedException {
        var early = new Semaphore(0);
        early.release();                             // nobody is waiting yet
        early.acquire();                             // does not hang: the permit was counted
        System.out.println("early signal remembered: yes");

        var limit = new Semaphore(2);
        var finished = new Semaphore(0);
        for (int i = 0; i < 6; i++) new Thread(() -> {
            try {
                for (int k = 0; k < 100; k++) {
                    limit.acquire();
                    synchronized (stats) { inside++; tooMany |= inside > 2; }
                    synchronized (stats) { inside--; jobs++; }
                    limit.release();
                }
            } catch (InterruptedException e) { return; }
            finished.release();
        }).start();
        for (int i = 0; i < 6; i++) finished.acquire();   // one permit per finished worker
        System.out.println("jobs done: " + jobs);
        System.out.println("more than 2 inside: " + (tooMany ? "yes" : "never"));
        System.out.println("free permits at the end: " + limit.free());
    }
}
```

```cpp
#include <condition_variable>
#include <iostream>
#include <mutex>
#include <thread>
#include <vector>

class Semaphore {
    std::mutex m;
    std::condition_variable changed;
    int permits;                                     // guarded by m
public:
    explicit Semaphore(int n) : permits(n) {}
    void acquire() {
        std::unique_lock lock(m);
        changed.wait(lock, [&] { return permits > 0; });   // this form contains the loop
        permits--;
    }
    void release() {
        std::lock_guard lock(m);
        permits++;
        changed.notify_one();
    }
    int free() { std::lock_guard lock(m); return permits; }
};

int main() {
    Semaphore early(0);
    early.release();                                 // nobody is waiting yet
    early.acquire();                                 // does not hang: the permit was counted
    std::cout << "early signal remembered: yes\n";

    Semaphore limit(2), finished(0);
    std::mutex stats;
    int inside = 0, jobs = 0;
    bool too_many = false;
    std::vector<std::jthread> workers;               // a jthread joins by itself at the end
    for (int i = 0; i < 6; i++) workers.emplace_back([&] {
        for (int k = 0; k < 100; k++) {
            limit.acquire();
            { std::lock_guard g(stats); inside++; too_many |= inside > 2; }
            { std::lock_guard g(stats); inside--; jobs++; }
            limit.release();
        }
        finished.release();
    });
    for (int i = 0; i < 6; i++) finished.acquire();  // one permit per finished worker
    std::cout << "jobs done: " << jobs << "\n"
              << "more than 2 inside: " << (too_many ? "yes" : "never") << "\n"
              << "free permits at the end: " << limit.free() << "\n";
}
```

```go
package main

import (
	"fmt"
	"sync"
)

type Semaphore struct {
	changed *sync.Cond // contains the mutex, as L
	permits int        // guarded by changed.L
}

func NewSemaphore(n int) *Semaphore {
	return &Semaphore{sync.NewCond(&sync.Mutex{}), n}
}

func (s *Semaphore) Acquire() {
	s.changed.L.Lock()
	defer s.changed.L.Unlock()
	for s.permits == 0 {
		s.changed.Wait() // unlock + sleep, later lock again
	}
	s.permits--
}

func (s *Semaphore) Release() {
	s.changed.L.Lock()
	defer s.changed.L.Unlock()
	s.permits++
	s.changed.Signal()
}

func main() {
	early := NewSemaphore(0)
	early.Release() // nobody is waiting yet
	early.Acquire() // does not hang: the permit was counted
	fmt.Println("early signal remembered: yes")

	limit, finished := NewSemaphore(2), NewSemaphore(0)
	var stats sync.Mutex
	inside, jobs, most := 0, 0, 0
	for range 6 {
		go func() {
			for range 100 {
				limit.Acquire()
				stats.Lock()
				inside++
				most = max(most, inside)
				stats.Unlock()
				stats.Lock()
				inside, jobs = inside-1, jobs+1
				stats.Unlock()
				limit.Release()
			}
			finished.Release()
		}()
	}
	for range 6 {
		finished.Acquire() // one permit per finished worker
	}
	fmt.Println("jobs done:", jobs)
	fmt.Println("more than 2 inside:", map[bool]string{true: "yes", false: "never"}[most > 2])
	fmt.Println("free permits at the end:", limit.permits)
}
```

```js
const { Worker, isMainThread, workerData } = require('worker_threads');

// Real threads. They share only this array of integers:
const LIMIT = 0, FINISHED = 1, INSIDE = 2, JOBS = 3, TOO_MANY = 4, EARLY = 5;
const a = isMainThread ? new Int32Array(new SharedArrayBuffer(6 * 4)) : workerData;

function acquire(i) {
  for (;;) {
    const n = Atomics.load(a, i);
    if (n === 0) Atomics.wait(a, i, 0);          // sleeps only if the value is still 0
    else if (Atomics.compareExchange(a, i, n, n - 1) === n) return;
  }
}
function release(i) { Atomics.add(a, i, 1); Atomics.notify(a, i, 1); }

if (isMainThread) {
  release(EARLY);                                // nobody is waiting yet
  acquire(EARLY);                                // does not hang: the permit was counted
  console.log('early signal remembered: yes');
  a[LIMIT] = 2;
  for (let i = 0; i < 6; i++) new Worker(__filename, { workerData: a });
  for (let i = 0; i < 6; i++) acquire(FINISHED); // one permit per finished worker
  console.log('jobs done:', Atomics.load(a, JOBS));
  console.log('more than 2 inside:', Atomics.load(a, TOO_MANY) ? 'yes' : 'never');
  console.log('free permits at the end:', Atomics.load(a, LIMIT));
} else {
  for (let k = 0; k < 100; k++) {
    acquire(LIMIT);
    if (Atomics.add(a, INSIDE, 1) + 1 > 2) Atomics.store(a, TOO_MANY, 1);
    Atomics.sub(a, INSIDE, 1);
    Atomics.add(a, JOBS, 1);
    release(LIMIT);
  }
  release(FINISHED);
}
```

```output
early signal remembered: yes
jobs done: 600
more than 2 inside: never
free permits at the end: 2
```

**What differs between the languages.** JavaScript has no condition variable. Its nearest tool is `Atomics.wait(array, index, expected)`, which sleeps only if the value is still the expected one. That comparison closes the lost wake-up hole, and it is what a Linux futex does. Browsers forbid `Atomics.wait` on the main thread of a page. The others have a ready semaphore: `threading.Semaphore`, `java.util.concurrent.Semaphore`, `std::counting_semaphore` (C++20). In Go, a buffered channel is the usual one.

## What goes wrong
- **`if` in place of `while`.** The program passes every test with one consumer and fails about once a week with several. Always loop, or use the form with a predicate (`wait_for` in Python, `cv.wait(lock, predicate)` in C++).
- **The flag is changed without the mutex.** The change can fall between the check and the sleep of the other thread, and the wake-up is lost. An atomic flag does not help. Change it while you hold the mutex.
- **`notify_one` with two kinds of waiters.** One variable serves "not full" and "not empty". The signal wakes a thread that cannot continue, that thread sleeps again, and the right one never wakes. Use one variable per condition, or `notify_all`.
- **A permit leaks.** An error between `acquire` and `release` skips the release. After N errors a semaphore of N is empty, and the service hangs with 0% CPU. Release in `finally`, `with`, `defer` or a destructor.

| Choose | When |
|---|---|
| Mutex | One thread at a time may touch the data |
| Condition variable | Wait for any condition on data that a mutex protects |
| Semaphore | "At most N at the same time", or count events |
| A blocking queue | Threads hand over work. It hides all of the above, see [[producer-consumer]] |

## One level deeper
**Inside Linux.** A simple condition variable is a **sequence number** plus a futex. The waiter reads the number while it holds the mutex, unlocks, and tells the kernel "sleep if the number is still 41". A signal first adds 1. If that happens before the sleep, the kernel sees 42 and returns at once. The real version in glibc is much more complex, because it must also decide which waiters may consume a signal. It had a rare lost wake-up of its own for years (bug 25847).

**Why spurious wake-ups are allowed.** A **spurious wake-up** is a return from `wait` without a notification. In the scheme above, any signal between the read and the sleep ends the wait, even if it was meant for another thread. The caller needs the loop anyway because of stolen conditions, so POSIX, C++ and Java permit it.

**Notify inside or outside the lock?** Both are correct if the data was changed under the lock. Inside, the woken thread may run straight into the closed mutex and sleep again. Outside can save that extra [[context-switch]], but there is a trap: once the mutex is free, the other thread may finish and destroy the object, and you then notify a dead variable. Inside is the safe default.

**Ownership.** A mutex has an owner, a semaphore has none. Any thread may release it. So it can signal between threads, but nobody notices a wrong release. The kernel also does not know which thread to speed up when an important one waits, so [[lock-ordering-livelock|priority inheritance]] is impossible.

## Check yourself
? What does `wait` do with the mutex, and why must it be one step?
! It releases the mutex and goes to sleep atomically, and it takes the mutex again before it returns. If the two were separate, a signal could arrive after the unlock and before the sleep. It would wake nobody, and the thread would sleep although the condition is true.

? Give two reasons for the loop around `wait`.
! Another thread can take the item between the wake-up and the moment when the woken thread gets the mutex. And the standards allow a wake-up without any signal. After `notify_all` there is a third: many threads wake up, but the change is enough for only one.

? What is the difference between a signal on a condition variable and a release of a semaphore, when nobody waits?
! The signal is lost, because the variable stores nothing. The release is counted, so the next `acquire` continues without sleeping.

? A service limits calls to a partner with a semaphore of 20. After some days it answers nothing, uses no CPU, and a dump shows all threads in `acquire`. What do you suspect?
! Leaked permits. Some path, often an exception or a timeout, leaves without `release`. Put the release into `finally`, and export the number of free permits as a metric, so that a slow decline is visible.
