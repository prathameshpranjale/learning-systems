short: A CPU limit is a budget of CPU time for each period of 100 ms. When a container has used it up, all its threads stop until the next period. The program does not fail, but some requests become strangely slow.
lessons: containers/5, containers/7, microservices/8
---
## In plain words
A family allows 10 minutes of game time per hour. Now four children share the 10 minutes and play at the same time on four screens. The budget is gone after two and a half minutes. Then all four wait for the rest of the hour.

**CPU throttling** is this wait. A container has a limit such as "1 CPU". The kernel turns it into a budget: 100 ms of CPU time in every period of 100 ms, summed over all threads. When the budget is empty, no thread of the container runs until the next period begins.

## Why it exists
A server runs containers of many teams. Without a rule, one busy program can take all processors. A weight in the [[cgroup]] already gives a fair share when everybody is busy. But a weight is no fixed size: at night the program gets 16 CPUs, at noon it gets one.

Sometimes you want a hard limit:

- A customer pays for 2 CPUs and should get 2, not 16.
- A load test should give the same result today and tomorrow.
- A batch job must never disturb its neighbours, even for a moment.

A processor cannot run at "half a CPU". It runs a thread or it does not. So the kernel limits **time**. It lets the group run at full speed and then stops it.

## How it works
The limit is in the file `cpu.max`. It holds two numbers in microseconds: the quota and the period. `50000 100000` means 50 ms in every 100 ms, which is half a CPU.

1. At the start of a period, the budget of the group is filled up to the quota.
2. Each CPU that runs a thread of the group fetches a **slice** of the budget, 5 ms by default, and uses it.
3. When nothing is left, the scheduler takes the threads of the group off their CPUs. `nr_throttled` in `cpu.stat` grows by one.
4. A timer starts the next period. The budget is full again, and the threads go on.

```flow
period starts > budget is full > threads run and use it > budget is empty > all threads wait > next period
```

The important word is **sum**. Four running threads use four milliseconds of budget in each millisecond of real time. The time until the wall is:

`time until throttled = quota / running threads`

With a limit of 1 CPU, one thread never hits the wall, because it can use at most 100 ms in 100 ms. Four threads hit it after 25 ms, and ten threads after 10 ms. Then they stand still for 90 ms. (The slices shift these times a little.)

## Worked example
A container has a limit of 1 CPU, so a budget of 100 ms per period. The host has many free CPUs. A request starts 4 threads, and each needs 60 ms of CPU: 240 ms in total.

| Period | What happens | Budget used | Work done |
|---|---|---|---|
| 0 to 100 ms | 4 threads run for 25 ms, then wait 75 ms | 100 ms | 100 of 240 |
| 100 to 200 ms | the same | 100 ms | 200 of 240 |
| 200 to 210 ms | 4 threads run for 10 ms | 40 ms | 240 of 240 |

```timeline
unit ms
4 threads: 0-25 run; 25-100! throttled; 100-125 run; 125-200! throttled; 200-210 run
Health check: 30-100! waits; 100-102 runs
```

The request takes **210 ms**. Without the limit it takes 60 ms.

Now look at the second row. At 30 ms a small [[health-check]] arrives. It needs only 2 ms of CPU. But the budget is already empty, so it waits for 70 ms and is ready at 102 ms. Its latency is **72 ms** in place of 2 ms.

What if the same 240 ms of work run in **one** thread? The work needs 240 ms, a little longer than before. But the long gaps are gone, and the health check is ready after 2 ms, because the budget still has room. (Together they want 102 ms in the first period, so the big thread pauses for the last 2 ms.) Fewer threads did not make the big request faster. They removed the gaps that hurt everybody else.

## In code
A simulation with steps of 1 ms. It assumes that the host always has a free CPU, and it ignores the slices of 5 ms. Each case runs twice: once alone for the request time and the throttled periods, and once with a health check that arrives at 30 ms.

```python
PERIOD = 100
ARRIVAL, CHECK_WORK = 30, 2                  # the health check

def simulate(quota, threads, work, with_check):
    left = [CHECK_WORK if with_check else 0] + [work] * threads   # CPU ms still to do
    now = budget = throttled = check_done = 0
    marked = False
    while any(left):
        if now % PERIOD == 0:
            budget, marked = quota, False    # a new period fills the budget
        for i in range(len(left)):
            if left[i] == 0 or (i == 0 and now < ARRIVAL):
                continue                     # finished, or not here yet
            if budget == 0:                  # it wants to run and may not
                throttled += not marked      # count each period only once
                marked = True
                continue
            left[i] -= 1
            budget -= 1
            if i == 0 and left[i] == 0:
                check_done = now + 1
        now += 1
    return now, throttled, check_done - ARRIVAL

CASES = [(100, 4, 60), (100, 2, 120), (100, 1, 240), (200, 4, 60), (400, 4, 60)]
for quota, threads, work in CASES:
    total, throttled, _ = simulate(quota, threads, work, False)
    _, _, latency = simulate(quota, threads, work, True)
    print(f"quota {quota}, {threads} x {work} ms: request {total} ms, "
          f"throttled {throttled}, health check {latency} ms")
```

```java
import java.util.*;

public class Main {
    static final int PERIOD = 100, ARRIVAL = 30, CHECK_WORK = 2; // the health check

    record Result(int total, int throttled, int latency) {}

    static Result simulate(int quota, int threads, int work, boolean withCheck) {
        int[] left = new int[threads + 1];              // CPU ms still to do
        Arrays.fill(left, work);
        left[0] = withCheck ? CHECK_WORK : 0;
        int now = 0, budget = 0, throttled = 0, checkDone = 0;
        boolean marked = false;
        for (; Arrays.stream(left).sum() > 0; now++) {
            if (now % PERIOD == 0) { budget = quota; marked = false; } // a new period
            for (int i = 0; i < left.length; i++) {
                if (left[i] == 0 || (i == 0 && now < ARRIVAL)) continue; // done, or not here yet
                if (budget == 0) {                      // it wants to run and may not
                    if (!marked) throttled++;           // count each period only once
                    marked = true;
                    continue;
                }
                left[i]--;
                budget--;
                if (i == 0 && left[i] == 0) checkDone = now + 1;
            }
        }
        return new Result(now, throttled, checkDone - ARRIVAL);
    }

    public static void main(String[] args) {
        int[][] cases = {{100, 4, 60}, {100, 2, 120}, {100, 1, 240}, {200, 4, 60}, {400, 4, 60}};
        for (int[] c : cases) {
            Result alone = simulate(c[0], c[1], c[2], false);
            Result both = simulate(c[0], c[1], c[2], true);
            System.out.printf("quota %d, %d x %d ms: request %d ms, "
                    + "throttled %d, health check %d ms%n",
                    c[0], c[1], c[2], alone.total, alone.throttled, both.latency);
        }
    }
}
```

```cpp
#include <iostream>
#include <numeric>
#include <vector>

constexpr int PERIOD = 100, ARRIVAL = 30, CHECK_WORK = 2;   // the health check

struct Result { int total, throttled, latency; };

Result simulate(int quota, int threads, int work, bool with_check) {
    std::vector<int> left(static_cast<size_t>(threads) + 1, work);   // CPU ms still to do
    left[0] = with_check ? CHECK_WORK : 0;
    int now = 0, budget = 0, throttled = 0, check_done = 0;
    bool marked = false;
    for (; std::accumulate(left.begin(), left.end(), 0) > 0; ++now) {
        if (now % PERIOD == 0) { budget = quota; marked = false; }   // a new period
        for (size_t i = 0; i < left.size(); ++i) {
            if (left[i] == 0 || (i == 0 && now < ARRIVAL)) continue; // done, or not here yet
            if (budget == 0) {                       // it wants to run and may not
                if (!marked) ++throttled;            // count each period only once
                marked = true;
                continue;
            }
            --left[i];
            --budget;
            if (i == 0 && left[i] == 0) check_done = now + 1;
        }
    }
    return {now, throttled, check_done - ARRIVAL};
}

int main() {
    const int cases[][3] = {{100, 4, 60}, {100, 2, 120}, {100, 1, 240}, {200, 4, 60}, {400, 4, 60}};
    for (auto& [quota, threads, work] : cases) {
        auto alone = simulate(quota, threads, work, false);
        auto both = simulate(quota, threads, work, true);
        std::cout << "quota " << quota << ", " << threads << " x " << work << " ms: request "
                  << alone.total << " ms, throttled " << alone.throttled
                  << ", health check " << both.latency << " ms\n";
    }
}
```

```go
package main

import "fmt"

const (
	period    = 100
	arrival   = 30 // the health check comes at 30 ms
	checkWork = 2  // and needs 2 ms of CPU
)

func busy(left []int) bool {
	for _, x := range left {
		if x > 0 {
			return true
		}
	}
	return false
}

func simulate(quota, threads, work int, withCheck bool) (now, throttled, latency int) {
	left := make([]int, threads+1) // CPU ms still to do
	for i := 1; i <= threads; i++ {
		left[i] = work
	}
	if withCheck {
		left[0] = checkWork
	}
	budget, marked := 0, false
	for ; busy(left); now++ {
		if now%period == 0 {
			budget, marked = quota, false // a new period fills the budget
		}
		for i := range left {
			if left[i] == 0 || (i == 0 && now < arrival) {
				continue // finished, or not here yet
			}
			if budget == 0 { // it wants to run and may not
				if !marked {
					throttled++ // count each period only once
				}
				marked = true
				continue
			}
			left[i]--
			budget--
			if i == 0 && left[i] == 0 {
				latency = now + 1 - arrival
			}
		}
	}
	return
}

func main() {
	cases := [][3]int{{100, 4, 60}, {100, 2, 120}, {100, 1, 240}, {200, 4, 60}, {400, 4, 60}}
	for _, c := range cases {
		total, throttled, _ := simulate(c[0], c[1], c[2], false)
		_, _, latency := simulate(c[0], c[1], c[2], true)
		fmt.Printf("quota %d, %d x %d ms: request %d ms, throttled %d, health check %d ms\n",
			c[0], c[1], c[2], total, throttled, latency)
	}
}
```

```js
const PERIOD = 100;
const ARRIVAL = 30, CHECK_WORK = 2; // the health check

function simulate(quota, threads, work, withCheck) {
  const left = [withCheck ? CHECK_WORK : 0, ...Array(threads).fill(work)]; // CPU ms still to do
  let now = 0, budget = 0, throttled = 0, checkDone = 0, marked = false;
  for (; left.some(x => x > 0); now++) {
    if (now % PERIOD === 0) { budget = quota; marked = false; } // a new period fills the budget
    for (let i = 0; i < left.length; i++) {
      if (left[i] === 0 || (i === 0 && now < ARRIVAL)) continue; // finished, or not here yet
      if (budget === 0) {           // it wants to run and may not
        if (!marked) throttled++;   // count each period only once
        marked = true;
        continue;
      }
      left[i]--;
      budget--;
      if (i === 0 && left[i] === 0) checkDone = now + 1;
    }
  }
  return { total: now, throttled, latency: checkDone - ARRIVAL };
}

for (const c of [[100, 4, 60], [100, 2, 120], [100, 1, 240], [200, 4, 60], [400, 4, 60]]) {
  const alone = simulate(...c, false), both = simulate(...c, true);
  console.log(`quota ${c[0]}, ${c[1]} x ${c[2]} ms: request ${alone.total} ms, ` +
    `throttled ${alone.throttled}, health check ${both.latency} ms`);
}
```

```output
quota 100, 4 x 60 ms: request 210 ms, throttled 2, health check 72 ms
quota 100, 2 x 120 ms: request 220 ms, throttled 2, health check 2 ms
quota 100, 1 x 240 ms: request 240 ms, throttled 0, health check 2 ms
quota 200, 4 x 60 ms: request 110 ms, throttled 1, health check 2 ms
quota 400, 4 x 60 ms: request 60 ms, throttled 0, health check 2 ms
```

In the second line, the health check was only lucky. It arrived before the budget was empty at 50 ms. At 60 ms it would have waited too.

**What differs between the languages.** The danger is a runtime that counts the CPUs of the host and starts that many threads. The JVM reads the quota and rounds it up to whole CPUs. Go has set `GOMAXPROCS` from the quota since version 1.25. It rounds up too, but never goes below 2. C++ and Python see the CPUs of the host, so pass the number yourself. Node runs JavaScript in one thread, but its garbage collector uses helper threads, and they spend the same budget.

## What goes wrong
- **Average CPU is 25%, but slow requests are ten times slower.** Short bursts empty the budget, and a graph with one point per minute hides them. Look at `nr_throttled / nr_periods` in `cpu.stat`.
- **The service is slower on a bigger server.** A pool sized by the host's CPUs has more running threads there, so the budget is gone earlier. Set the pool size from the limit.
- **Garbage collection causes gaps.** Several collector threads run at once and burn the quota. Then the application waits, although the collection has ended. Limit the threads, for example with `-XX:ParallelGCThreads`.
- **Restarts under load.** A throttled container answers its liveness probe too late and is restarted. The other copies get more load and are throttled more.

| Choose | When |
|---|---|
| Fewer threads | More threads than the limit has CPUs. Try this first |
| A higher limit | The work really needs more CPU |
| No limit, only a request | Your own services on a shared cluster |
| Whole CPUs of its own (`cpuset`) | Databases and work that needs very even latency |

## One level deeper
**The slices.** The budget is one global pool per group. If each CPU had to lock it for every microsecond, it would be slow. So each CPU fetches 5 ms at a time. When all threads of the group on that CPU sleep, all but 1 ms may go back to the pool. The rest stays there. With many short tasks on many CPUs, some budget is therefore stranded, and a group can be throttled a little before it has used its full quota. Before Linux 5.4 these leftovers could also expire, which made it much worse.

**Burst.** `cpu.max.burst` lets a group save unused budget and spend it later. A service that sleeps most of the time can then finish a short peak without a stop. The default is 0, so nothing is saved.

**Limits are hierarchical.** A container is also stopped when the budget of its parent group is empty, although its own budget has room.

**A subtle point.** `throttled_usec` is added up over CPUs, so it can be larger than the real time that has passed. Use it to compare, not as "lost seconds". And few throttled periods do not prove that all is well: if they hit just the slow requests, they define your [[tail-latency]].

## Check yourself
? What happens to a program that reaches its CPU limit?
! It is stopped until the next period and then goes on. It is not killed and sees no error. Only time is missing. A memory limit is different: there, the process can be killed.

? A container has `cpu.max` set to `200000 100000` and runs 8 busy threads. How long do they run in each period?
! The budget is 200 ms. Eight threads use it up in 200 / 8 = 25 ms. Then they all wait for 75 ms.

? A service has 20% average CPU use, and its p99 latency jumps by about 80 ms. What do you suspect, and how do you prove it?
! Throttling by short bursts. I read `cpu.stat` twice and compare `nr_throttled` with `nr_periods` for that time. If the share is high, I count the running threads and compare them with the limit.

? Why might a team remove CPU limits but keep memory limits?
! CPU can be taken back at any moment. With requests, the weight still gives each service its share when the server is busy. Memory cannot be taken back without a kill. The price is less predictable speed, because services get used to spare CPU.
