short: The CPU scheduler is the part of the kernel that decides which thread runs on which core, and for how long. It gives many threads a fair share of few cores and lets urgent ones run soon.
lessons: concurrency/1, linux/11, linux/4
---
## In plain words
A doctor has one room and many patients. If each patient could stay as long as they like, one long case would block everybody. So a nurse at the door watches the clock. After a few minutes, she asks the patient to go back to the waiting room, and calls the one who has had the least time so far. A patient who waits for a lab result does not sit in the queue at all.

The room is a CPU core, the patients are [[thread|threads]], and the nurse is the **CPU scheduler**: the kernel code that chooses the next thread for each core, and takes the core back when its time is over.

## Why it exists
A laptop has perhaps 8 cores and more than 1,000 threads. Most of them sleep, but often more threads want to run than there are cores.

Early desktop systems used **cooperative** scheduling: a program kept the CPU until it gave it back. One endless loop froze the whole machine. Modern kernels use **preemption**: a timer interrupt brings the kernel back into control, and it can stop a thread at any instruction.

Preemption creates a new question: who is next? Two wishes conflict. For a fast reaction, change threads often. For much work per second, change rarely, because each [[context-switch]] costs time.

## How it works
Every core has a **run queue** with the threads that are ready. The scheduler looks only at this queue. Sleeping threads are not in the competition.

```graph
node Sleeping 1 1
node Run queue 0 0 queue
node Core 2 0
node Finished 3 1
Sleeping -> Run queue: event arrives
Run queue -> Core: chosen
Core --> Run queue: preempted
Core -> Sleeping: waits
Core -> Finished: exits
```

The kernel decides at four moments: a thread goes to sleep, a thread wakes up, a thread ends, or the timer finds that the **time slice** is used up.

### The fair rule
Linux gives normal threads a fair share with one idea, the **virtual runtime**. It is a clock per thread that runs while the thread uses the CPU.

1. Each thread has a **weight** from its nice value. Nice 0 has weight 1024. Each nice step changes the weight by a factor of about 1.25, so nice 5 has 335.
2. When a thread runs, its clock grows by *real time × 1024 / weight*. The clock of a light thread runs fast.
3. The scheduler prefers the thread whose clock is behind.

The trace and the program below use the simplest form: the smallest clock always runs. Linux worked in nearly this way until 6.5. Newer kernels keep the clocks and add deadlines, see "One level deeper".

If all clocks stay close together, each thread gets CPU time in proportion to its weight. No thread can starve, because a waiting clock stands still while the others move on.

### Classes come first
Real-time threads (`SCHED_FIFO`, `SCHED_RR`) run before all normal ones. Deadline threads (`SCHED_DEADLINE`) run even before those. The fair rule only divides what they leave.

## Worked example
Threads A and B have nice 0. Thread C has nice 5. All want the CPU all the time. The slice is 3 ms. For A and B, one slice adds 3 to the clock. For C, it adds 3 × 1024 / 335 = 9.17. If clocks are equal, the first in the alphabet runs.

| Slice | Clocks before (A, B, C) | Runs | Its new clock |
|---|---|---|---|
| 1 | 0, 0, 0 | A | 3 |
| 2 | 3, 0, 0 | B | 3 |
| 3 | 3, 3, 0 | C | 9.17 |
| 4, 5 | 3, 3, 9.17 | A, B | 6 |
| 6, 7 | 6, 6, 9.17 | A, B | 9 |
| 8, 9 | 9, 9, 9.17 | A, B | 12 |
| 10 | 12, 12, 9.17 | C | 18.34 |

```timeline
unit ms
Core: 0-3 A; 3-6 B; 6-9 C; 9-12 A; 12-15 B; 15-18 A; 18-21 B; 21-24 A; 24-27 B; 27-30 C
```

In the long run, A gets 1024 / (1024 + 1024 + 335) = 43%, B also 43%, and C 14%. And if A and B go to sleep? Then C gets 100%. A weight is a share in a competition, not a limit.

## In code
This is a **simulation** of the fair rule with whole microseconds. The second part shows a detail: a thread that slept for a long time has a very old clock. What happens when it wakes up?

```python
SLICE = 3000                                   # microseconds

class Task:
    def __init__(self, name, weight, clock=0):
        self.name, self.weight, self.clock, self.slices = name, weight, clock, 0

def run_next(queue):
    t = min(queue, key=lambda t: t.clock)      # the first one wins if clocks are equal
    t.clock += SLICE * 1024 // t.weight        # a light thread has a fast clock
    t.slices += 1
    return t

queue = [Task("A", 1024), Task("B", 1024), Task("C", 335)]
print("order:", *(run_next(queue).name for _ in range(10)))
while sum(t.slices for t in queue) < 10000:
    run_next(queue)
for t in queue:
    print(f"{t.name}: {t.slices * 100 / 10000:.0f}%")

def wake(name, corrected):
    others = [Task("A", 1024, 900000), Task("B", 1024, 900000)]
    clock = min(t.clock for t in others) if corrected else 0
    sleeper = Task("S", 1024, clock)           # it slept while the others used the CPU
    streak = 0
    while run_next([sleeper] + others) is sleeper:
        streak += 1
    print(f"{name}: sleeper runs {streak} slices in a row")

wake("old clock", False)
wake("corrected clock", True)
```

```java
import java.util.*;

public class Main {
    static final int SLICE = 3000;                       // microseconds

    static class Task {
        final String name; final int weight; int clock, slices;
        Task(String name, int weight, int clock) {
            this.name = name; this.weight = weight; this.clock = clock;
        }
    }

    static Task runNext(List<Task> queue) {
        Task best = queue.get(0);
        for (Task t : queue) if (t.clock < best.clock) best = t; // equal clocks: the first wins
        best.clock += SLICE * 1024 / best.weight;        // a light thread has a fast clock
        best.slices++;
        return best;
    }

    static void wake(String name, boolean corrected) {
        Task a = new Task("A", 1024, 900000), b = new Task("B", 1024, 900000);
        int clock = corrected ? Math.min(a.clock, b.clock) : 0;
        Task sleeper = new Task("S", 1024, clock);       // it slept while the others ran
        int streak = 0;
        while (runNext(List.of(sleeper, a, b)) == sleeper) streak++;
        System.out.println(name + ": sleeper runs " + streak + " slices in a row");
    }

    public static void main(String[] args) {
        var queue = List.of(new Task("A", 1024, 0), new Task("B", 1024, 0), new Task("C", 335, 0));
        var order = new StringBuilder("order:");
        for (int i = 0; i < 10; i++) order.append(" ").append(runNext(queue).name);
        System.out.println(order);
        for (int i = 10; i < 10000; i++) runNext(queue);
        for (Task t : queue) System.out.println(t.name + ": " + Math.round(t.slices / 100.0) + "%");
        wake("old clock", false);
        wake("corrected clock", true);
    }
}
```

```cpp
#include <algorithm>
#include <cmath>
#include <iostream>
#include <string>
#include <vector>

constexpr int SLICE = 3000;                              // microseconds

struct Task {
    std::string name;
    int weight, clock = 0, slices = 0;
};

Task& run_next(std::vector<Task>& queue) {
    auto t = std::min_element(queue.begin(), queue.end(),   // equal clocks: the first wins
        [](const Task& a, const Task& b) { return a.clock < b.clock; });
    t->clock += SLICE * 1024 / t->weight;                // a light thread has a fast clock
    t->slices++;
    return *t;
}

void wake(const std::string& name, bool corrected) {
    int clock = corrected ? 900000 : 0;                  // the smallest clock of the others
    std::vector<Task> queue{{"S", 1024, clock}, {"A", 1024, 900000}, {"B", 1024, 900000}};
    int streak = 0;                                      // S slept while the others ran
    while (run_next(queue).name == "S") streak++;
    std::cout << name << ": sleeper runs " << streak << " slices in a row\n";
}

int main() {
    std::vector<Task> queue{{"A", 1024}, {"B", 1024}, {"C", 335}};
    std::cout << "order:";
    for (int i = 0; i < 10; i++) std::cout << " " << run_next(queue).name;
    std::cout << "\n";
    for (int i = 10; i < 10000; i++) run_next(queue);
    for (auto& t : queue) std::cout << t.name << ": " << std::lround(t.slices / 100.0) << "%\n";
    wake("old clock", false);
    wake("corrected clock", true);
}
```

```go
package main

import "fmt"

const slice = 3000 // microseconds

type task struct {
	name                  string
	weight, clock, slices int
}

func runNext(queue []*task) *task {
	best := queue[0]
	for _, t := range queue {
		if t.clock < best.clock { // equal clocks: the first wins
			best = t
		}
	}
	best.clock += slice * 1024 / best.weight // a light thread has a fast clock
	best.slices++
	return best
}

func wake(name string, corrected bool) {
	a, b := &task{"A", 1024, 900000, 0}, &task{"B", 1024, 900000, 0}
	sleeper := &task{"S", 1024, 0, 0} // it slept while the others ran
	if corrected {
		sleeper.clock = min(a.clock, b.clock)
	}
	streak := 0
	for runNext([]*task{sleeper, a, b}) == sleeper {
		streak++
	}
	fmt.Printf("%s: sleeper runs %d slices in a row\n", name, streak)
}

func main() {
	queue := []*task{{"A", 1024, 0, 0}, {"B", 1024, 0, 0}, {"C", 335, 0, 0}}
	fmt.Print("order:")
	for i := 0; i < 10; i++ {
		fmt.Print(" ", runNext(queue).name)
	}
	fmt.Println()
	for i := 10; i < 10000; i++ {
		runNext(queue)
	}
	for _, t := range queue {
		fmt.Printf("%s: %.0f%%\n", t.name, float64(t.slices)/100)
	}
	wake("old clock", false)
	wake("corrected clock", true)
}
```

```js
const SLICE = 3000;                                      // microseconds
const task = (name, weight, clock = 0) => ({ name, weight, clock, slices: 0 });

function runNext(queue) {
  let best = queue[0];
  for (const t of queue) if (t.clock < best.clock) best = t; // equal clocks: the first wins
  best.clock += Math.floor(SLICE * 1024 / best.weight);  // a light thread has a fast clock
  best.slices++;
  return best;
}

function wake(name, corrected) {
  const others = [task('A', 1024, 900000), task('B', 1024, 900000)];
  const clock = corrected ? Math.min(...others.map((t) => t.clock)) : 0;
  const sleeper = task('S', 1024, clock);                // it slept while the others ran
  let streak = 0;
  while (runNext([sleeper, ...others]) === sleeper) streak++;
  console.log(`${name}: sleeper runs ${streak} slices in a row`);
}

const queue = [task('A', 1024), task('B', 1024), task('C', 335)];
const order = [];
for (let i = 0; i < 10; i++) order.push(runNext(queue).name);
console.log('order:', ...order);
for (let i = 10; i < 10000; i++) runNext(queue);
for (const t of queue) console.log(`${t.name}: ${Math.round(t.slices / 100)}%`);
wake('old clock', false);
wake('corrected clock', true);
```

```output
order: A B C A B A B A B C
A: 43%
B: 43%
C: 14%
old clock: sleeper runs 301 slices in a row
corrected clock: sleeper runs 1 slices in a row
```

**What differs between the languages.** The rule is the same, but the languages use the kernel scheduler differently. Threads of Python, Java and C++ are scheduled directly by the kernel. Go has a second scheduler in its runtime, which puts goroutines on OS threads and preempts them after about 10 ms. Java does the same for [[virtual-thread|virtual threads]], but without time slices. JavaScript code on the [[event-loop]] is cooperative: a long loop blocks all other callbacks.

## What goes wrong
| Symptom | Cause | Fix |
|---|---|---|
| Everything is slow, `r` in `vmstat` is far above the number of cores | Too many busy threads | A [[thread-pool]] with about one thread per core for computing |
| A nightly job slows the API | Both have the same weight | A lower `cpu.weight` for the [[cgroup\|cgroup]] of the job. `nice -n 10` helps only against threads in the same group |
| A container stops for tens of milliseconds, although its average CPU use is low | Its time budget is used up | See [[cpu-throttling\|CPU throttling]] |
| A real-time thread with an endless loop takes nearly a whole core | Its class is always first. By default, Linux keeps only about 5% for normal threads | Do not use real-time classes for normal work |

## One level deeper
The simulation shows why a sleeper needs care. With its old clock, it would keep the core for 301 slices, nearly a second. So the kernel corrects the clock when the thread wakes up. Sleep does not build up a large credit.

**CFS**, the Linux scheduler from 2.6.23, kept the threads in a red-black tree sorted by virtual runtime and took the smallest. **EEVDF** began to replace it in 6.6. It uses the same weighted clocks, but it adds a second question: *how soon?*

- **Lag** is the CPU time that a thread should have received minus what it got. Only a thread with a lag of zero or more is **eligible**.
- Among these, the one with the earliest **virtual deadline** runs. The deadline is the start of its request plus the slice divided by its weight. A shorter slice gives an earlier deadline, so the thread reacts sooner without getting more CPU time in total.

Since kernel 6.12, a program can ask for its own slice with `sched_setattr`, from 0.1 to 100 ms. The same version refined sleep: a thread that used too much cannot clear its debt with a short nap.

**Many cores** add another problem. One shared queue would need one lock, so each core has its own queue. A **load balancer** in the kernel moves threads from busy to idle cores from time to time. A move is not free: the thread leaves its warm caches behind. This is why some databases pin threads to cores, above all on [[numa|NUMA]] machines.

The subtle point: CPU use of 70% on average does not mean "no waiting". If 40 threads become ready in the same millisecond on 8 cores, most of them wait in the queue. On Linux, `/proc/pressure/cpu` shows this waiting time directly.

## Check yourself
? What is preemption, and what makes it possible?
! The kernel takes the core from a running thread that did not ask to stop. The timer interrupt makes it possible: it brings the kernel back into control even if the thread never calls it.

? Does `nice -n 19` limit a program to a small part of the CPU?
! No. It gives the program a small weight. If nobody else wants the core, it gets all of it. For a hard limit, use a [[cgroup|cgroup]] with `cpu.max`.

? Two threads have nice 0 and one core. A third with nice 0 starts. How do the shares change?
! From 1/2 each to 1/3 each, because all weights are equal. Only the threads that want to run count.

? Why not simply use a slice of 0.01 ms, so that everybody reacts at once?
! Each change costs a few microseconds and cools the caches. With 10 µs of work per slice, a large part of the CPU time would go into switching.
