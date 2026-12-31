short: Load shedding means that an overloaded service refuses a part of the work early and cheaply. The rest still finishes in time, so the useful output stays high instead of falling to zero.
lessons: distributed-systems/15, system-design/11
---
## In plain words
A restaurant has 40 seats and a queue at the door. The host sees that new guests would wait two hours. He says so at the door: "Sorry, we are full tonight." That is unpleasant, but the guest can go somewhere else at once. The guests inside get their food.

A host who lets everybody in helps nobody. The kitchen cooks for people who left an hour ago.

**Load shedding** is the host in a program: when a service has more work than it can finish in time, it refuses some requests immediately, so that the accepted ones succeed.

## Why it exists
A server that can do 1,000 requests per second gets 1,500. One would expect that 1,000 succeed and 500 fail. Without protection, something worse happens: soon **almost all** fail.

The reason is the queue. It grows by 500 every second, and each new request waits behind all the others. By [[littles-law]], the wait is the queue length divided by the throughput. When the wait is longer than the client's [[timeout]], the client has left before its turn comes. The server does not know this. It is 100% busy with answers that nobody reads.

So we need two words. **Throughput** is all work that is finished per second. **Goodput** is the work that was finished in time to be useful. Load shedding protects goodput.

[[autoscaling|Autoscaling]] helps too, but new servers need minutes. The queue needs seconds to become too long.

## How it works
```graph
node Requests 0 0 user
node Room and time left? 1 0
node Short queue 2 0 queue
node Workers 3 0
node 503 at once 1 1
Requests -> Room and time left?
Room and time left? -> Short queue: yes
Room and time left? -> 503 at once: no
Short queue -> Workers: check time again
```

1. **Measure the load** directly: requests in progress, or the time that requests spend in the queue. CPU alone is a weak signal, because threads that wait for a database use none.
2. **Decide at the door**, before parsing a large body, before the login check in the database. A refusal must cost much less than the work.
3. **Limit the queue by time.** If a request may wait 200 ms and the service does 1,000 per second, the limit is 200 places, not 10,000.
4. **Look at the deadline again** when a worker takes the request. If the client has left, drop it.
5. **Answer clearly**: status 503, perhaps with `Retry-After`. The client must use [[retry-backoff]], or the refused requests come straight back.

### Who is refused first?
Sort the requests into a few classes before the bad day comes. Google's SRE book describes four: `CRITICAL_PLUS`, `CRITICAL`, `SHEDDABLE_PLUS` and `SHEDDABLE`. A shop could refuse crawlers and background jobs first, then recommendations, then search, and checkout last. The class is set once at the edge and travels with all calls that follow.

## Worked example
Capacity 1,000 per second, 1,500 arrive, and clients wait 1 second at most. The queue is first in, first out, and starts empty.

| After | Queue | Wait for a new request | Result for it |
|---|---|---|---|
| 1 s | 500 | 0.5 s | In time |
| 2 s | 1,000 | 1.0 s | Just in time |
| 3 s | 1,500 | 1.5 s | Too late |
| 10 s | 5,000 | 5.0 s | Too late |

Requests that arrive after second 2 are all too late. They reach the workers from second 3 on, and from then on goodput is **0**, with a throughput of 1,000.

Now the queue is limited to 200. It is full after 0.4 seconds. From then on 500 per second are refused, and 1,000 per second succeed with a wait of 0.2 seconds. Two thirds succeed instead of none.

## In code
A simulation of 60 ticks. Each tick, 15 requests arrive and the server can finish 10. A client waits 10 ticks. Four rules get the same load. In this model, refusing and dropping cost nothing.

```python
from collections import deque

TICKS, ARRIVE, CAPACITY, PATIENCE = 60, 15, 10, 10

def simulate(name, limit=None, check=False, newest_first=False):
    queue = deque()                       # the arrival tick of each request
    useful = wasted = refused = dropped = longest = 0
    for tick in range(TICKS):
        for _ in range(ARRIVE):
            if limit is not None and len(queue) >= limit:
                refused += 1              # a cheap "no" at the door
            else:
                queue.append(tick)
        work = CAPACITY
        while work and queue:
            waited = tick - (queue.pop() if newest_first else queue.popleft())
            if check and waited > PATIENCE:
                dropped += 1              # nobody waits for it: no work spent
                continue
            work -= 1
            if waited <= PATIENCE:
                useful += 1
                longest = max(longest, waited)
            else:
                wasted += 1               # full work for a client that has left
    print(f"{name}: useful {useful}, wasted {wasted}, refused {refused}, "
          f"dropped {dropped}, queued {len(queue)}, longest useful wait {longest}")

simulate("no limit      ")
simulate("limit 30      ", limit=30)
simulate("check deadline", check=True)
simulate("newest first  ", check=True, newest_first=True)
```

```java
import java.util.ArrayDeque;

public class Main {
    static final int TICKS = 60, ARRIVE = 15, CAPACITY = 10, PATIENCE = 10;

    static void simulate(String name, int limit, boolean check, boolean newestFirst) {
        var queue = new ArrayDeque<Integer>();    // the arrival tick of each request
        int useful = 0, wasted = 0, refused = 0, dropped = 0, longest = 0;
        for (int tick = 0; tick < TICKS; tick++) {
            for (int i = 0; i < ARRIVE; i++) {
                if (queue.size() >= limit) refused++;   // a cheap "no" at the door
                else queue.addLast(tick);
            }
            int work = CAPACITY;
            while (work > 0 && !queue.isEmpty()) {
                int waited = tick - (newestFirst ? queue.pollLast() : queue.pollFirst());
                if (check && waited > PATIENCE) {
                    dropped++;                    // nobody waits for it: no work spent
                    continue;
                }
                work--;
                if (waited <= PATIENCE) {
                    useful++;
                    longest = Math.max(longest, waited);
                } else {
                    wasted++;                     // full work for a client that has left
                }
            }
        }
        System.out.printf("%s: useful %d, wasted %d, refused %d, dropped %d, queued %d, "
                + "longest useful wait %d%n",
                name, useful, wasted, refused, dropped, queue.size(), longest);
    }

    public static void main(String[] args) {
        int none = Integer.MAX_VALUE;
        simulate("no limit      ", none, false, false);
        simulate("limit 30      ", 30, false, false);
        simulate("check deadline", none, true, false);
        simulate("newest first  ", none, true, true);
    }
}
```

```cpp
#include <algorithm>
#include <climits>
#include <cstdio>
#include <deque>

constexpr int TICKS = 60, ARRIVE = 15, CAPACITY = 10, PATIENCE = 10;

struct Rule { size_t limit = INT_MAX; bool check = false, newest_first = false; };

void simulate(const char* name, Rule rule) {
    std::deque<int> queue;                        // the arrival tick of each request
    int useful = 0, wasted = 0, refused = 0, dropped = 0, longest = 0;
    for (int tick = 0; tick < TICKS; ++tick) {
        for (int i = 0; i < ARRIVE; ++i) {
            if (queue.size() >= rule.limit) ++refused;   // a cheap "no" at the door
            else queue.push_back(tick);
        }
        int work = CAPACITY;
        while (work > 0 && !queue.empty()) {
            int waited = tick - (rule.newest_first ? queue.back() : queue.front());
            if (rule.newest_first) queue.pop_back(); else queue.pop_front();
            if (rule.check && waited > PATIENCE) {
                ++dropped;                        // nobody waits for it: no work spent
                continue;
            }
            --work;
            if (waited <= PATIENCE) {
                ++useful;
                longest = std::max(longest, waited);
            } else {
                ++wasted;                         // full work for a client that has left
            }
        }
    }
    std::printf("%s: useful %d, wasted %d, refused %d, dropped %d, queued %zu, "
                "longest useful wait %d\n",
                name, useful, wasted, refused, dropped, queue.size(), longest);
}

int main() {
    simulate("no limit      ", {});
    simulate("limit 30      ", {.limit = 30});
    simulate("check deadline", {.check = true});
    simulate("newest first  ", {.check = true, .newest_first = true});
}
```

```go
package main

import "fmt"

const ticks, arrive, capacity, patience = 60, 15, 10, 10

func simulate(name string, limit int, check, newestFirst bool) {
	var queue []int // the arrival tick of each request
	useful, wasted, refused, dropped, longest := 0, 0, 0, 0, 0
	for tick := range ticks {
		for range arrive {
			if limit > 0 && len(queue) >= limit {
				refused++ // a cheap "no" at the door
			} else {
				queue = append(queue, tick)
			}
		}
		for work := capacity; work > 0 && len(queue) > 0; {
			waited, last := 0, len(queue)-1
			if newestFirst {
				waited, queue = tick-queue[last], queue[:last]
			} else {
				waited, queue = tick-queue[0], queue[1:]
			}
			if check && waited > patience {
				dropped++ // nobody waits for it: no work spent
				continue
			}
			work--
			if waited <= patience {
				useful++
				longest = max(longest, waited)
			} else {
				wasted++ // full work for a client that has left
			}
		}
	}
	fmt.Printf("%s: useful %d, wasted %d, refused %d, dropped %d, queued %d, "+
		"longest useful wait %d\n",
		name, useful, wasted, refused, dropped, len(queue), longest)
}

func main() {
	simulate("no limit      ", 0, false, false)
	simulate("limit 30      ", 30, false, false)
	simulate("check deadline", 0, true, false)
	simulate("newest first  ", 0, true, true)
}
```

```js
const TICKS = 60, ARRIVE = 15, CAPACITY = 10, PATIENCE = 10;

function simulate(name, { limit = Infinity, check = false, newestFirst = false } = {}) {
  const queue = [];                       // the arrival tick of each request
  let useful = 0, wasted = 0, refused = 0, dropped = 0, longest = 0;
  for (let tick = 0; tick < TICKS; tick++) {
    for (let i = 0; i < ARRIVE; i++) {
      if (queue.length >= limit) refused++;   // a cheap "no" at the door
      else queue.push(tick);
    }
    let work = CAPACITY;
    while (work > 0 && queue.length > 0) {
      const waited = tick - (newestFirst ? queue.pop() : queue.shift());
      if (check && waited > PATIENCE) {
        dropped++;                        // nobody waits for it: no work spent
        continue;
      }
      work--;
      if (waited <= PATIENCE) {
        useful++;
        longest = Math.max(longest, waited);
      } else {
        wasted++;                         // full work for a client that has left
      }
    }
  }
  console.log(`${name}: useful ${useful}, wasted ${wasted}, refused ${refused}, ` +
    `dropped ${dropped}, queued ${queue.length}, longest useful wait ${longest}`);
}

simulate('no limit      ');
simulate('limit 30      ', { limit: 30 });
simulate('check deadline', { check: true });
simulate('newest first  ', { check: true, newestFirst: true });
```

```output
no limit      : useful 315, wasted 285, refused 0, dropped 0, queued 300, longest useful wait 10
limit 30      : useful 600, wasted 0, refused 280, dropped 0, queued 20, longest useful wait 2
check deadline: useful 600, wasted 0, refused 0, dropped 145, queued 155, longest useful wait 10
newest first  : useful 600, wasted 0, refused 0, dropped 0, queued 300, longest useful wait 0
```

Each line adds up to 900 requests. With a check of the deadline only, all the work is useful, but users wait almost until their limit. The short queue gives fast answers and an early "no". Newest first is the fastest, but 300 old requests lie forgotten at the bottom of the queue. So combine it with a limit.

**What differs between the languages.** The rule is the same, but the default queues are not. Java's `Executors.newFixedThreadPool` and Python's `ThreadPoolExecutor` put an unlimited queue in front of the workers. In Go, a `select` with a `default` branch on a channel of fixed size refuses at once. In Node the hidden queue is the event loop itself: measure its delay with `monitorEventLoopDelay` from `perf_hooks`.

## What goes wrong
- **The health check is refused too.** The load balancer then removes the server, and the others get its traffic. They fall one by one. Give the [[health-check]] a reserved place.
- **The refusal is expensive.** The service first reads the body, checks the token in the database and writes a long log line, and then says no. Decide earlier.
- **Random refusals in a long chain.** A page needs 10 calls, and each service refuses 10% at random. Only 0.9^10 = 35% of the pages work. Decide per user request at the edge, and pass its class along.
- **The limit is a guess from last year.** The service became slower, and the limit is now too high. Repeat the load test regularly, or use an adaptive limit.

| Tool | Question that it answers |
|---|---|
| [[rate-limiting]] | Does this caller use more than its share? |
| Load shedding | Can I still finish this request in time? |
| [[circuit-breaker]] | Is the service that I call in trouble? |
| [[backpressure]] | Can the sender slow down? |

## One level deeper
**Refusing also costs work.** Let a refusal cost one tenth of a normal request. With capacity 1,000 and R requests per second, the server completes `(1,000 - 0.1 R) / 0.9`:

```bars
max 1000
1000 per second: 1000 served
2000 per second: 889 served
5000 per second: 556 served
10000 per second: 0 served
```

So shedding inside the server moves the wall. It does not remove it. Beyond that point, the load balancer, the CDN or the client itself must refuse.

**Adaptive limits.** A good limit changes when the code or the database changes. Libraries such as Netflix's `concurrency-limits` borrow the idea of [[congestion-control]] from TCP: allow a few more requests while the response time stays low, and fewer when it rises.

**Queue time as a signal.** CoDel, an algorithm from network routers (RFC 8289), does not look at the length of a queue. It looks at the shortest wait over an interval, 100 ms by default. If even the luckiest packet waited more than 5 ms, the queue is not a short burst but a lasting overload, and CoDel starts to drop. Facebook described the same idea for its services, together with newest first.

**The subtle point: first in, first out is fair, and wrong under overload.** It makes everybody wait equally long, which means that all are too late together. Newest first gives most users a fast answer and lets some fail completely. The program shows both. In normal times the queue is almost empty, and the order makes no difference.

## Check yourself
? What is the difference between throughput and goodput?
! Throughput counts all finished work. Goodput counts only the work that was finished while somebody still waited for it. In overload the first can be 100% while the second is 0.

? A service does 400 requests per second, and a request may wait 250 ms in the queue. How long may the queue be?
! 400 × 0.25 = 100 places. A longer queue only holds requests that will be too late.

? CPU is at 100%, the servers log thousands of successful requests per second, and users see only errors. What is happening?
! The queue is longer than the clients' timeout. The servers do full work for clients that have already left. Limit the queue by time and check the deadline before the work starts.

? You added shedding with 503. During the next overload the number of requests tripled. Why?
! The clients repeat each refused request at once, up to three attempts in total. Use backoff with jitter and a limit for the total number of retries. Without them, the overload can keep itself alive as a [[metastable-failure]].
