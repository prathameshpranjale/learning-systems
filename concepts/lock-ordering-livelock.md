short: Four ways to make little or no progress without a deadlock: threads that only react to each other, a thread that is never chosen, a queue at a lock that never empties, and an important thread that waits for an unimportant one.
lessons: concurrency/7, concurrency/1, concurrency/8, cpu-memory/12
---
## In plain words
Two people meet in a narrow corridor. Both step to the left, then both to the right, again and again. That is a **livelock**: threads are busy reacting to each other, but no work gets done.

You stand at a counter where people with a red ticket always go first. New red tickets keep coming, so your turn never comes. That is **starvation**: others make progress, one thread does not.

A director waits for a file that an assistant has. The assistant cannot bring it, because a group of guests keeps him busy. So less important people delay the director. That is **priority inversion**.

## Why it exists
A [[deadlock]] is easy to recognise: everything sleeps, for ever. The problems here are harder to see, because something still moves. Often a cure for another problem creates them:

- You replace `lock` by "try, give back, try again" to avoid a deadlock. You can get a **livelock**.
- You give important work a higher priority, or let readers pass writers. You can get **starvation**.
- You give threads different priorities, and they share a [[mutex]]. You can get **priority inversion**.
- You protect a very small piece of work with one popular lock. You can get a **lock convoy**: a queue at the lock that does not go away.

The [[cpu-scheduler]] knows which threads are ready. It does not know which waiting thread needs which running one, unless the lock tells it.

## How it works
### Livelock
Thread 1 takes A and tries B. Thread 2 takes B and tries A. Both fail, both give their lock back, and both wait the same time. Then they do the same again.

```timeline
unit ms
Thread 1: 0-2 has A, B is busy; 2-3 pause; 3-5 has A, B is busy; 5-6 pause; 6-8 has A, B is busy
Thread 2: 0-2 has B, A is busy; 2-3 pause; 3-5 has B, A is busy; 5-6 pause; 6-8 has B, A is busy
```

The cause is **symmetry**. The cure is to break it: a random pause that grows after each failure ([[retry-backoff]]), or a fixed order of the locks, so that no thread must give anything back.

### Starvation
The rule for "who is next" ignores how long somebody has waited. Cures: serve in the order of arrival, or use **ageing**, where the priority of a waiting job grows with time.

### Lock convoy
Many threads need the same lock very often. Once a queue has formed, each unlock hands the lock to a sleeping thread. That thread must first wake up, which takes some microseconds. During this time the lock belongs to a thread that does not run. Each short piece of work costs one [[context-switch]].

### Priority inversion
Three threads are needed: Low, Medium and High. Low holds a lock. High wants it and sleeps. Medium needs no lock, but it has a higher priority than Low, so it takes the core. Low cannot finish, cannot unlock, and High waits for as long as Medium wants to run.

With **priority inheritance**, Low gets the priority of High for as long as High waits for its lock. Medium can no longer push it away.

## Worked example
One core. Low takes the lock at 1 ms and needs it for 4 ms of work. High arrives at 2 ms, asks for the lock at once, and then needs 2 ms. Medium arrives at 3 ms and computes for 20 ms. Switching costs nothing.

**Without inheritance**

```timeline
unit ms
Low: 0-1 runs; 1-3 holds the lock; 3-23! has the lock, no core; 23-25 finishes
Medium: 3-23 computes
High: 2-25! waits for the lock; 25-27 runs
```

**With inheritance**

```timeline
unit ms
Low: 0-1 runs; 1-5 holds the lock, raised at 2
Medium: 3-7 ready, must wait; 7-27 computes
High: 2-5! waits for the lock; 5-7 runs
```

| | High is finished at | High waited |
|---|---|---|
| Without | 27 ms | 23 ms |
| With | 7 ms | 3 ms |

The 3 ms are the rest of the work under the lock, and nothing can avoid them. The other 20 ms are the length of Medium. If Medium ran for a minute, High would wait for a minute. This is called **unbounded** priority inversion.

## In code
A small simulation without threads, so that every run gives the same result. In part one, two clients need both locks for 2 ticks. If they start less than 2 ticks apart, they block each other, and both must pause and try again. Part two is a job queue on one worker. One unimportant job arrives first, and a new important job arrives at each tick.

```python
HOLD = 2                                         # ticks that one attempt keeps its lock

def generator(seed):                             # a tiny fixed generator, same in all languages
    def below(limit):
        nonlocal seed
        seed = (seed * 75 + 74) % 65537
        return seed % limit
    return below

def race(pause):
    start = [0, 0]                               # when each client begins its next attempt
    for attempt in range(1, 11):
        if abs(start[0] - start[1]) >= HOLD:     # they no longer overlap
            return f"both done in attempt {attempt}"
        for i in range(2):
            start[i] += HOLD + pause(i, attempt)
    return "no progress in 10 attempts"

def low_job(ageing):
    jobs = [(1, 0, "low")]                       # priority, arrival, name
    for tick in range(100):
        jobs.append((5, tick, "high"))
        best = max(jobs, key=lambda j: j[0] + ageing * (tick - j[1]))
        jobs.remove(best)
        if best[2] == "low":
            return f"runs at tick {tick}"
    return "never runs in 100 ticks"

rng = [generator(1), generator(2)]
print("same pause:", race(lambda i, attempt: 1))
print("random, growing pause:", race(lambda i, attempt: rng[i](2 ** attempt)))
print("low job, strict priority:", low_job(0))
print("low job, with ageing:", low_job(1))
```

```java
import java.util.*;
import java.util.function.IntBinaryOperator;

public class Main {
    static final int HOLD = 2;                       // ticks that one attempt keeps its lock
    static final int[] seed = {1, 2};                // one tiny fixed generator per client

    static int below(int i, int limit) {
        seed[i] = (seed[i] * 75 + 74) % 65537;
        return seed[i] % limit;
    }

    static String race(IntBinaryOperator pause) {
        int[] start = {0, 0};                        // when each client begins its next attempt
        for (int attempt = 1; attempt <= 10; attempt++) {
            if (Math.abs(start[0] - start[1]) >= HOLD)   // they no longer overlap
                return "both done in attempt " + attempt;
            for (int i = 0; i < 2; i++) start[i] += HOLD + pause.applyAsInt(i, attempt);
        }
        return "no progress in 10 attempts";
    }

    record Job(int priority, int arrival, String name) {}

    static String lowJob(int ageing) {
        var jobs = new ArrayList<>(List.of(new Job(1, 0, "low")));
        for (int t = 0; t < 100; t++) {
            final int tick = t;
            jobs.add(new Job(5, tick, "high"));
            Job best = Collections.max(jobs, Comparator.comparingInt(
                j -> j.priority() + ageing * (tick - j.arrival())));
            jobs.remove(best);
            if (best.name().equals("low")) return "runs at tick " + tick;
        }
        return "never runs in 100 ticks";
    }

    public static void main(String[] args) {
        System.out.println("same pause: " + race((i, attempt) -> 1));
        System.out.println("random, growing pause: " + race((i, n) -> below(i, 1 << n)));
        System.out.println("low job, strict priority: " + lowJob(0));
        System.out.println("low job, with ageing: " + lowJob(1));
    }
}
```

```cpp
#include <algorithm>
#include <cstdlib>
#include <functional>
#include <iostream>
#include <string>
#include <vector>

constexpr int HOLD = 2;                              // ticks that one attempt keeps its lock
int seed[2] = {1, 2};                                // one tiny fixed generator per client

int below(int i, int limit) {
    seed[i] = (seed[i] * 75 + 74) % 65537;
    return seed[i] % limit;
}

std::string race(const std::function<int(int, int)>& pause) {
    int start[2] = {0, 0};                           // when each client begins its next attempt
    for (int attempt = 1; attempt <= 10; attempt++) {
        if (std::abs(start[0] - start[1]) >= HOLD)   // they no longer overlap
            return "both done in attempt " + std::to_string(attempt);
        for (int i = 0; i < 2; i++) start[i] += HOLD + pause(i, attempt);
    }
    return "no progress in 10 attempts";
}

struct Job { int priority, arrival; bool low; };

std::string low_job(int ageing) {
    std::vector<Job> jobs{{1, 0, true}};
    for (int tick = 0; tick < 100; tick++) {
        jobs.push_back({5, tick, false});
        auto now = [&](const Job& j) { return j.priority + ageing * (tick - j.arrival); };
        auto best = std::max_element(jobs.begin(), jobs.end(),
            [&](const Job& x, const Job& y) { return now(x) < now(y); });
        bool low = best->low;
        jobs.erase(best);
        if (low) return "runs at tick " + std::to_string(tick);
    }
    return "never runs in 100 ticks";
}

int main() {
    std::cout << "same pause: " << race([](int, int) { return 1; }) << "\n"
              << "random, growing pause: "
              << race([](int i, int attempt) { return below(i, 1 << attempt); }) << "\n"
              << "low job, strict priority: " << low_job(0) << "\n"
              << "low job, with ageing: " << low_job(1) << "\n";
}
```

```go
package main

import (
	"fmt"
	"slices"
)

const hold = 2 // ticks that one attempt keeps its lock

var seed = [2]int{1, 2} // one tiny fixed generator per client

func below(i, limit int) int {
	seed[i] = (seed[i]*75 + 74) % 65537
	return seed[i] % limit
}

func race(pause func(i, attempt int) int) string {
	start := [2]int{} // when each client begins its next attempt
	for attempt := 1; attempt <= 10; attempt++ {
		if d := start[0] - start[1]; d >= hold || d <= -hold { // they no longer overlap
			return fmt.Sprint("both done in attempt ", attempt)
		}
		for i := range start {
			start[i] += hold + pause(i, attempt)
		}
	}
	return "no progress in 10 attempts"
}

type job struct {
	priority, arrival int
	name              string
}

func lowJob(ageing int) string {
	jobs := []job{{1, 0, "low"}}
	for tick := 0; tick < 100; tick++ {
		jobs = append(jobs, job{5, tick, "high"})
		now := func(j job) int { return j.priority + ageing*(tick-j.arrival) }
		best := slices.MaxFunc(jobs, func(x, y job) int { return now(x) - now(y) })
		if best.name == "low" {
			return fmt.Sprint("runs at tick ", tick)
		}
		i := slices.Index(jobs, best)
		jobs = slices.Delete(jobs, i, i+1)
	}
	return "never runs in 100 ticks"
}

func main() {
	fmt.Println("same pause:", race(func(i, attempt int) int { return 1 }))
	fmt.Println("random, growing pause:",
		race(func(i, attempt int) int { return below(i, 1<<attempt) }))
	fmt.Println("low job, strict priority:", lowJob(0))
	fmt.Println("low job, with ageing:", lowJob(1))
}
```

```js
const HOLD = 2;                                  // ticks that one attempt keeps its lock
const seed = [1, 2];                             // one tiny fixed generator per client

function below(i, limit) {
  seed[i] = (seed[i] * 75 + 74) % 65537;
  return seed[i] % limit;
}

function race(pause) {
  const start = [0, 0];                          // when each client begins its next attempt
  for (let attempt = 1; attempt <= 10; attempt++) {
    if (Math.abs(start[0] - start[1]) >= HOLD) { // they no longer overlap
      return `both done in attempt ${attempt}`;
    }
    for (const i of [0, 1]) start[i] += HOLD + pause(i, attempt);
  }
  return 'no progress in 10 attempts';
}

function lowJob(ageing) {
  const jobs = [{ priority: 1, arrival: 0, name: 'low' }];
  for (let tick = 0; tick < 100; tick++) {
    jobs.push({ priority: 5, arrival: tick, name: 'high' });
    const now = j => j.priority + ageing * (tick - j.arrival);
    const best = jobs.reduce((x, y) => (now(y) > now(x) ? y : x));
    jobs.splice(jobs.indexOf(best), 1);
    if (best.name === 'low') return `runs at tick ${tick}`;
  }
  return 'never runs in 100 ticks';
}

console.log('same pause:', race(() => 1));
console.log('random, growing pause:', race((i, attempt) => below(i, 2 ** attempt)));
console.log('low job, strict priority:', lowJob(0));
console.log('low job, with ageing:', lowJob(1));
```

```output
same pause: no progress in 10 attempts
random, growing pause: both done in attempt 4
low job, strict priority: never runs in 100 ticks
low job, with ageing: runs at tick 4
```

At tick 4 the old job has 1 + 4 = 5 points, the same as the new important job. The older one wins the tie.

**What differs between the languages.** The programs are the same, but the real locks are not. `synchronized` and `ReentrantLock` in Java are unfair by default, and `new ReentrantLock(true)` serves threads in order of arrival. Go's `sync.Mutex` switches to a fair mode when a waiter has waited for more than 1 ms. C++ promises nothing about the order. In Node, a loop of promises that never ends starves all timers and network events.

## What goes wrong
- **Retry without randomness.** A server restarts, and 5,000 clients reconnect after exactly 1 second, all together. The server falls over again. Add a random part to every pause.
- **Two queues with strict priority.** Free users wait behind paying users. Give each queue a share, for example 9 to 1, not absolute priority.
- **A popular lock for a tiny task.** Every request locks a shared counter or a log buffer. Throughput falls when you add threads. Collect locally and lock once per 100 items.
- **A background thread with low priority holds a shared lock.** Now requests wait for it. Do not share a lock between priorities, or keep the locked part very short.

| | CPU use | Who makes progress | Typical sign |
|---|---|---|---|
| Deadlock | Near zero | Nobody in the circle | Two dumps show the same stacks |
| Livelock | Often high | Nobody | Retry counters rise, results do not |
| Starvation | Normal | Everybody else | A very bad maximum, a good average |
| Convoy | Low | All, slowly | Very many context switches |
| Priority inversion | Normal | The unimportant work | The important task is late at times |

## One level deeper
**Fair locks are slow locks.** A fair lock always goes to the thread that has waited longest, and that thread is asleep. Everybody waits for its wake-up. An unfair lock lets a running thread take it in the meantime (**barging**), which gives much more throughput but can starve a sleeper. Go combines both. Its mutex is normally unfair. After a wait of more than 1 ms, ownership goes straight to the first waiter, until the queue is empty or a waiter had to wait for less than 1 ms.

**Inheritance needs an owner.** The kernel must know whose priority to raise. Linux has special futex operations for this. The futex word contains the thread ID of the owner, and `pthread_mutexattr_setprotocol` with `PTHREAD_PRIO_INHERIT` switches it on. A semaphore or a [[condition-variable]] has no owner, so nobody can inherit.

**Runaway real-time threads.** One in an endless loop would starve every normal thread on its core. Linux has long limited real-time threads to 950 ms of each second by default (`sched_rt_runtime_us`). Since version 6.12, normal threads can also get a small reserved budget of their own.

**Inversion without priorities.** The pattern needs only a lock holder that cannot run. In a container with a CPU limit, the kernel may pause a process for the rest of its 100 ms period (see [[cpu-throttling]]). If one of its threads holds a row lock in a shared database, all other services wait too.

**Lock-free is not starvation-free.** A [[compare-and-swap]] loop guarantees that **some** thread succeeds. One unlucky thread can fail again and again. Only **wait-free** algorithms promise an end for each thread.

## Check yourself
? What is the difference between a deadlock and a livelock?
! In both, no work gets done. In a deadlock the threads sleep and their state never changes. In a livelock they run, change their state and react to each other, so CPU use is often high.

? Why does a random pause help against a livelock, when a longer fixed pause does not?
! With the same fixed pause, both threads come back at the same moment and collide again. A random pause makes it likely that one comes first and finishes before the other starts.

? Why does priority inversion need a third thread to become dangerous?
! With only Low and High, High waits until Low leaves the locked part, which is short. Medium can push Low off the core for as long as it likes, so the wait has no limit.

? The average response time is 20 ms, but one type of request sometimes takes minutes. CPU use is normal, and there are no errors. What do you suspect?
! Starvation. This type of request probably loses at a queue or lock that prefers others, for example a writer behind a stream of readers, or a job with low priority. Measure the waiting time per type. Then use ageing, a fair lock, or a queue of its own with a fixed share.
