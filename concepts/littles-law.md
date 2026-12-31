short: Items in a system = arrival rate × time each one stays. With this one line you size thread pools and connection pools, turn a queue length into a delay, and see why a nearly full server becomes slow.
lessons: system-design/1, system-design/11, concurrency/10, concurrency/17
---
## In plain words
A small museum lets in 60 visitors per hour. Each visitor stays for half an hour. How many people are inside? About 30. If visitors start to stay for a whole hour, there will be 60, although not one more person per hour comes in.

**Little's law** says this for every system that is stable: `L = λ × W`. **L** is the average number of items inside, **λ** (lambda) is the average number of arrivals per second, and **W** is the average time that one item stays inside.

## Why it exists
"How many threads do we need?" "There are 50,000 messages in the queue, is that bad?" Without a rule, people copy a number from another project, or raise the limit until the errors stop.

A server with 1,000 requests per second can have 5 of them in progress, or 5,000. The missing part is the **time**. Little's law connects all three, so two of them give you the third.

## How it works
Draw a border around any part of the system.

```graph
node Arrivals 0 0 user
node Queue 1 0 queue
node Workers 2 0
node Done 3 0
Arrivals -> Queue: λ per second
Queue -> Workers: when one is free
Workers -> Done
```

| Border around | L is | W is |
|---|---|---|
| Only the workers | Busy workers | Work time, without waiting |
| Only the queue | Waiting items | Waiting time |
| Both | All items | Waiting plus work |

Do not mix the rows. The typical mistake is to use the full response time and call the result "busy threads".

### What it needs
1. **Averages** over a time that is long compared with W.
2. **Stability**: about as many items leave as arrive. If the queue grows all the time, no average exists.

It does **not** need a special pattern of arrivals or a special order of work.

### Utilization: where the waiting comes from
**Utilization** is the busy share of the workers: `arrival rate × work time / number of workers`. Items do not arrive in an even rhythm. Two come together, one waits. Free time lets the system catch up. Near 100% there is none, so each small burst stays in the queue for long.

For one worker with random arrivals and random work times (the M/M/1 model), the average time inside is `work time / (1 - utilization)`:

```bars
50% busy: 2 times the work time
80% busy: 5 times the work time
90% busy: 10 times the work time
95% busy: 20 times the work time
```

This formula is a model of one special case.

## Worked example
A booking service gets 120 requests per second. Each takes 250 ms, and for 40 ms of that it holds a database connection. The [[connection-pool]] has 10 connections.

| Question | Calculation | Result |
|---|---|---|
| Requests in progress | 120 × 0.25 | 30 |
| Busy connections | 120 × 0.04 | 4.8 |
| Utilization of the pool | 4.8 / 10 | 48% |

Then an index is lost, and the database part takes 90 ms.

| Question | Calculation | Result |
|---|---|---|
| Connections needed | 120 × 0.09 | 10.8, but only 10 exist |
| Most that the pool can do | 10 / 0.09 | 111 per second |
| Growth of the queue | 120 - 111.11 | 8.89 per second |
| Waiting after one minute | 8.89 × 60 | 533 |
| Wait for a new request | 533 / 111.1 | 4.8 s |

A query became 50 ms slower, and a minute later users wait almost five seconds. The repair is the index, not a larger pool.

## In code
A simulation of one worker with a queue, in steps of 1 ms. A job needs 1 to 19 ms, on average 10. The program measures both sides of the law in independent ways: it counts the jobs inside at each step, and it adds up the time of each job.

```python
from collections import deque

seed = 42

def rnd(n):                          # our own generator: the same numbers in every language
    global seed
    seed = seed * 16807 % 2147483647
    return seed % n

def simulate(arrivals_per_1000):
    queue = deque()                  # arrival times, the first one is in work
    left = now = jobs = inside = stayed = 0
    while now < 300_000 or queue:    # after 300 s no new jobs, finish the rest
        if now < 300_000 and rnd(1000) < arrivals_per_1000:
            queue.append(now)
        if queue and left == 0:
            left = 1 + rnd(19)       # the worker starts the next job
        inside += len(queue)         # side 1: look inside once per ms
        now += 1
        if queue:
            left -= 1
            if left == 0:
                stayed += now - queue.popleft()   # side 2: time of this job
                jobs += 1
    print(f"{arrivals_per_1000} jobs/s: counted {inside}, added {stayed}, "
          f"L = {inside / now:.1f}, W = {stayed // jobs} ms")

for rate in (50, 80, 95):
    simulate(rate)
```

```java
import java.util.ArrayDeque;
import java.util.Locale;

public class Main {
    static long seed = 42;

    static int rnd(int n) {              // our own generator: the same numbers in every language
        seed = seed * 16807 % 2147483647;
        return (int) (seed % n);
    }

    static void simulate(int arrivalsPer1000) {
        var queue = new ArrayDeque<Long>();   // arrival times, the first one is in work
        long now = 0, jobs = 0, inside = 0, stayed = 0;
        int left = 0;
        while (now < 300_000 || !queue.isEmpty()) {  // after 300 s: finish the rest
            if (now < 300_000 && rnd(1000) < arrivalsPer1000) queue.add(now);
            if (!queue.isEmpty() && left == 0) left = 1 + rnd(19);   // start the next job
            inside += queue.size();      // side 1: look inside once per ms
            now++;
            if (!queue.isEmpty() && --left == 0) {
                stayed += now - queue.poll();        // side 2: time of this job
                jobs++;
            }
        }
        System.out.printf(Locale.ROOT, "%d jobs/s: counted %d, added %d, L = %.1f, W = %d ms%n",
                arrivalsPer1000, inside, stayed, (double) inside / now, stayed / jobs);
    }

    public static void main(String[] args) {
        for (int rate : new int[]{50, 80, 95}) simulate(rate);
    }
}
```

```cpp
#include <iomanip>
#include <iostream>
#include <queue>

long long seed = 42;

int rnd(int n) {                     // our own generator: the same numbers in every language
    seed = seed * 16807 % 2147483647;
    return static_cast<int>(seed % n);
}

void simulate(int arrivals_per_1000) {
    std::queue<long long> queue;     // arrival times, the first one is in work
    long long now = 0, jobs = 0, inside = 0, stayed = 0;
    int left = 0;
    while (now < 300'000 || !queue.empty()) {    // after 300 s no new jobs, finish the rest
        if (now < 300'000 && rnd(1000) < arrivals_per_1000) queue.push(now);
        if (!queue.empty() && left == 0) left = 1 + rnd(19);   // start the next job
        inside += static_cast<long long>(queue.size());        // side 1: look inside
        now++;
        if (!queue.empty() && --left == 0) {
            stayed += now - queue.front();       // side 2: time of this job
            queue.pop();
            jobs++;
        }
    }
    std::cout << std::fixed << std::setprecision(1) << arrivals_per_1000 << " jobs/s: counted "
              << inside << ", added " << stayed << ", L = " << static_cast<double>(inside) / now
              << ", W = " << stayed / jobs << " ms\n";
}

int main() {
    for (int rate : {50, 80, 95}) simulate(rate);
}
```

```go
package main

import "fmt"

var seed = 42

func rnd(n int) int { // our own generator: the same numbers in every language
	seed = seed * 16807 % 2147483647
	return seed % n
}

func simulate(arrivalsPer1000 int) {
	var queue []int // arrival times, the first one is in work
	left, now, jobs, inside, stayed := 0, 0, 0, 0, 0
	for now < 300_000 || len(queue) > 0 { // after 300 s no new jobs, finish the rest
		if now < 300_000 && rnd(1000) < arrivalsPer1000 {
			queue = append(queue, now)
		}
		if len(queue) > 0 && left == 0 {
			left = 1 + rnd(19) // the worker starts the next job
		}
		inside += len(queue) // side 1: look inside once per ms
		now++
		if len(queue) > 0 {
			left--
			if left == 0 {
				stayed += now - queue[0] // side 2: time of this job
				queue = queue[1:]
				jobs++
			}
		}
	}
	fmt.Printf("%d jobs/s: counted %d, added %d, L = %.1f, W = %d ms\n",
		arrivalsPer1000, inside, stayed, float64(inside)/float64(now), stayed/jobs)
}

func main() {
	for _, rate := range []int{50, 80, 95} {
		simulate(rate)
	}
}
```

```js
let seed = 42;
function rnd(n) {                    // our own generator: the same numbers in every language
  seed = seed * 16807 % 2147483647;  // stays below 2^53, so a normal number is exact
  return seed % n;
}

function simulate(arrivalsPer1000) {
  const queue = [];                  // arrival times, the first one is in work
  let left = 0, now = 0, jobs = 0, inside = 0, stayed = 0;
  while (now < 300000 || queue.length) {   // after 300 s no new jobs, finish the rest
    if (now < 300000 && rnd(1000) < arrivalsPer1000) queue.push(now);
    if (queue.length && left === 0) left = 1 + rnd(19); // the worker starts the next job
    inside += queue.length;          // side 1: look inside once per ms
    now++;
    if (queue.length && --left === 0) {
      stayed += now - queue.shift(); // side 2: time of this job
      jobs++;
    }
  }
  const L = (inside / now).toFixed(1), W = Math.floor(stayed / jobs);
  console.log(`${arrivalsPer1000} jobs/s: counted ${inside}, added ${stayed}, ` +
    `L = ${L}, W = ${W} ms`);
}

for (const rate of [50, 80, 95]) simulate(rate);
```

```output
50 jobs/s: counted 243262, added 243262, L = 0.8, W = 16 ms
80 jobs/s: counted 791133, added 791133, L = 2.6, W = 32 ms
95 jobs/s: counted 3245739, added 3245739, L = 10.8, W = 114 ms
```

**What differs between the languages.** Mainly the queue. `shift()` on a JavaScript array may move all elements, so it is slow for long queues. A Go slice that is cut at the front keeps the old memory until the next growth. Python, Java and C++ have a structure made for both ends.

## What goes wrong
- **The average as pool size.** L = 30 is an average, so the real number is often higher. Plan 60% to 70% utilization at the peak: here about 45 threads.
- **The law used on an unstable system.** First compare arrival rate and capacity. If arrivals win, no queue is long enough.
- **A bigger queue as the cure.** A queue only absorbs a burst. In a permanent overload it only adds waiting time. Limit the queue, and use [[backpressure]] or [[load-shedding]].
- **A bigger pool that moves the queue.** 200 connections to a database with 16 cores do not make it faster. The queue is now inside the database, where you cannot limit it.

| You know | You get |
|---|---|
| Rate and time | Needed threads or connections |
| Queue length and rate of the consumers | Delay of a new message: 50,000 / 2,000 per s = 25 s |

## One level deeper
**Why the law is always true.** The two sums in the output are equal, not only similar. Draw each job as a bar from its arrival to its end, one bar per row. Add the lengths of all bars: that is number of jobs × W. Or go along the time and count the bars at each millisecond: that is total time × L. Both measure the same area. Divide by the total time, and jobs / time is λ, so L = λ × W.

The sums are exactly equal because the simulation starts and ends empty. In a running system, some bars are cut off at the edges of the measurement. Over a long time this error becomes tiny, but only if the queue does not grow for ever. That is why the law needs stability.

**What it does not tell you.** The law is about averages. For the slow requests you need [[metrics-percentiles]].

**Variation costs as much as load.** For one worker, a good approximation (Kingman) is:

```
waiting time = u / (1 - u)  x  (variation of arrivals + variation of work) / 2  x  work time
```

`u` is the utilization, and a variation is the variance divided by the square of the average. It is 1 for random arrivals and random work. If all jobs take equally long, the second one is 0, and the waiting time falls to half. In the simulation the work time lies between 1 and 19 ms. It varies less than in the M/M/1 model, so 95% gives 114 ms and not 200. This also explains why a few 5-second reports between many 5 ms requests do so much harm. Give them their own pool, a [[bulkhead]].

**One queue for all workers.** Two workers at 80% with a queue each need 5 times the work time. The same two workers with one common queue need 1 / (1 - 0.8²) = 2.8 times, because no worker is idle while a job waits next to the other. A [[thread-pool]] uses this.

**The subtle point: open and closed systems.** On the public internet, users arrive no matter how slow you are. This is an open system, and its queue has no limit. In a load test with 50 virtual users, each waits for its answer before the next request. This closed system never has more than 50 inside. If the server gets slower, the test sends less. So it can look harmless where real traffic would not.

## Check yourself
? A service gets 400 requests per second, and each takes 50 ms. How many are in progress?
! 400 × 0.05 = 20 on average. Take about 30 workers, to have room for bursts.

? A queue holds 90,000 messages. The consumers process 1,500 per second, and 1,200 new ones arrive per second. How long does a new message wait, and when is the queue empty?
! A new message waits 90,000 / 1,500 = 60 s, if the order is first in, first out. The queue shrinks by 300 per second, so it is empty after 90,000 / 300 = 300 s.

? The traffic did not change, but the number of busy threads rose from 20 to 200. What happened?
! λ is the same and L is ten times higher, so W is ten times higher. Something that the requests wait for became slow: a database, another service, a lock. More threads would only wait there too. Look for it with [[distributed-tracing]] or a thread dump.

? CPU is at 92%, and the response time is eight times higher than at night. A colleague says: "8% is still free." What do you answer?
! Near 100%, the waiting time grows like 1 / (1 - utilization). At 92% that is about 12 times the work time in the simple model. Several workers bend later, but they bend too. Plan for about 60% at the peak.
