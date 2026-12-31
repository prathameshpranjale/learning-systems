short: Tail latency is the time of the slowest few requests, such as the slowest 1%. It matters because one page waits for many calls. A hedged request sends a second copy when the first one is late.
lessons: distributed-systems/1, system-design/24, microservices/17
---
## In plain words
A group of 20 friends wants to leave for a trip together. Each friend is on time on 99 of 100 days. But the bus waits for the last person, and with 20 people somebody is late almost every fifth time.

**Tail latency** is the response time of the slowest small part of all requests, usually written as p99 or p99.9. When one answer needs many parts, the slowest part decides, so rare delays become common ones.

A **hedged request** is one cure: if the answer is late, ask a second server too, and take whichever answer comes first.

## Why it exists
For one server alone, the tail seems harmless. Its median is 10 ms, and 1 request in 100 takes 500 ms. Who cares about 1%?

But modern pages are made of many calls. A search asks 50 shards at the same time. A shop page asks for the price, the stock, the reviews and ten more things. This is called **fan-out**. The page is ready when the *last* answer arrives.

You also cannot simply remove the slow cases. They come from many small causes:

- The program pauses for garbage collection (a [[gc-pause]]).
- The request waits in a queue behind a large one.
- A packet is lost, and Linux waits at least 200 ms by default before it sends it again on a timer. See [[retransmission]].
- The database runs [[compaction]] or a checkpoint, or another container uses the same disk.

You can make each cause rarer, but never zero. So a large system must be fast although some of its parts are slow at any moment.

## How it works
### The tail grows with the fan-out
If a call is fast with probability p, and the calls are independent, all n calls are fast with probability p^n:

```
P(page is slow) = 1 - p^n
```

### The hedge
```seq
Page -> Replica 1: read key 7
note: 25 ms pass without an answer
Page -> Replica 2: read key 7 (hedge)
Replica 2 --> Page: value, after 8 ms
Page -> Replica 1: cancel
note: Page has the value after 33 ms
```

1. Send the request to one replica.
2. Wait for a delay that most answers beat, for example the p95 of this call.
3. If nothing has come, send the **same** request to a **different** replica.
4. Use the first answer. Cancel the other call.

Now the call is slow only if *both* copies are slow. If the delays are independent, 1% becomes 1% × 1% = 0.01%.

### Why wait before the second copy?
Sending two copies at once would be a little faster, and would double the load. If you wait until the p95, only about 5% of the calls need a second copy.

## Worked example
How many pages contain at least one slow call?

| Fan-out | Each call has 1% slow | Each call has 0.1% slow | 1% slow, with hedge (0.01%) |
|---|---|---|---|
| 1 | 1.0% | 0.1% | 0.01% |
| 5 | 4.9% | 0.5% | 0.05% |
| 20 | 18.2% | 2.0% | 0.2% |
| 50 | 39.5% | 4.9% | 0.5% |

For example 20 calls: 0.99^20 = 0.818, so 18.2% are slow.

Now turn the question around. A page makes 50 calls, and 99% of the pages must be fast. Each call must then be fast with probability 0.99^(1/50) = 0.9998. So the team behind the call must watch its **p99.98**, not its p99.

The hedge also has a price in time. A call that needs its hedge takes the delay plus a normal call: 25 ms + 8 ms = 33 ms. Not 500 ms.

## In code
A simulation of 10,000 pages. A call takes 5 to 24 ms, but 1 in 100 takes 500 ms. The hedge starts after 25 ms. In the last line both replicas are slow for the same reason, for example because they wait for the same lock. A small generator makes the random numbers equal in all languages.

```python
PAGES, SLOW, HEDGE_AFTER = 10_000, 500, 25
seed = 1

def rnd(n):                              # 0 to n-1, always the same sequence
    global seed
    seed = seed * 48271 % 2147483647
    return seed % n

def one_call():
    slow = rnd(100) == 0                 # always draw both numbers, in this order
    normal = 5 + rnd(20)
    return SLOW if slow else normal

def simulate(name, fanout, hedge, shared_cause=False):
    pages, extra = [], 0
    for _ in range(PAGES):
        page = 0
        for _ in range(fanout):
            ms = one_call()
            if hedge and ms > HEDGE_AFTER:
                extra += 1
                second = SLOW if shared_cause else one_call()
                ms = min(ms, HEDGE_AFTER + second)   # the first answer wins
            page = max(page, ms)         # the page waits for its slowest call
        pages.append(page)
    pages.sort()
    slow = sum(ms >= SLOW for ms in pages)
    print(f"{name}: {slow} slow pages, p50 {pages[PAGES // 2 - 1]} ms, "
          f"p99 {pages[PAGES * 99 // 100 - 1]} ms, {extra} extra calls")

simulate("1 call              ", 1, False)
simulate("20 calls            ", 20, False)
simulate("20 calls, hedged    ", 20, True)
simulate("hedged, shared cause", 20, True, True)
```

```java
import java.util.Arrays;

public class Main {
    static final int PAGES = 10_000, SLOW = 500, HEDGE_AFTER = 25;
    static long seed = 1;

    static int rnd(int n) {                  // 0 to n-1, always the same sequence
        seed = seed * 48271 % 2147483647;
        return (int) (seed % n);
    }

    static int oneCall() {
        boolean slow = rnd(100) == 0;        // always draw both numbers, in this order
        int normal = 5 + rnd(20);
        return slow ? SLOW : normal;
    }

    static void simulate(String name, int fanout, boolean hedge, boolean sharedCause) {
        int[] pages = new int[PAGES];
        int extra = 0;
        for (int p = 0; p < PAGES; p++) {
            for (int c = 0; c < fanout; c++) {
                int ms = oneCall();
                if (hedge && ms > HEDGE_AFTER) {
                    extra++;
                    int second = sharedCause ? SLOW : oneCall();
                    ms = Math.min(ms, HEDGE_AFTER + second);   // the first answer wins
                }
                pages[p] = Math.max(pages[p], ms);   // the page waits for its slowest call
            }
        }
        Arrays.sort(pages);
        long slow = Arrays.stream(pages).filter(ms -> ms >= SLOW).count();
        System.out.printf("%s: %d slow pages, p50 %d ms, p99 %d ms, %d extra calls%n",
                name, slow, pages[PAGES / 2 - 1], pages[PAGES * 99 / 100 - 1], extra);
    }

    public static void main(String[] args) {
        simulate("1 call              ", 1, false, false);
        simulate("20 calls            ", 20, false, false);
        simulate("20 calls, hedged    ", 20, true, false);
        simulate("hedged, shared cause", 20, true, true);
    }
}
```

```cpp
#include <algorithm>
#include <cstdint>
#include <cstdio>
#include <vector>

constexpr int PAGES = 10'000, SLOW = 500, HEDGE_AFTER = 25;
std::int64_t seed = 1;

int rnd(int n) {                             // 0 to n-1, always the same sequence
    seed = seed * 48271 % 2147483647;
    return static_cast<int>(seed % n);
}

int one_call() {
    bool slow = rnd(100) == 0;               // always draw both numbers, in this order
    int normal = 5 + rnd(20);
    return slow ? SLOW : normal;
}

void simulate(const char* name, int fanout, bool hedge, bool shared_cause = false) {
    std::vector<int> pages(PAGES, 0);
    int extra = 0;
    for (int& page : pages) {
        for (int c = 0; c < fanout; ++c) {
            int ms = one_call();
            if (hedge && ms > HEDGE_AFTER) {
                ++extra;
                int second = shared_cause ? SLOW : one_call();
                ms = std::min(ms, HEDGE_AFTER + second);   // the first answer wins
            }
            page = std::max(page, ms);       // the page waits for its slowest call
        }
    }
    std::ranges::sort(pages);
    auto slow = std::ranges::count_if(pages, [](int ms) { return ms >= SLOW; });
    std::printf("%s: %d slow pages, p50 %d ms, p99 %d ms, %d extra calls\n", name,
                static_cast<int>(slow), pages[PAGES / 2 - 1], pages[PAGES * 99 / 100 - 1], extra);
}

int main() {
    simulate("1 call              ", 1, false);
    simulate("20 calls            ", 20, false);
    simulate("20 calls, hedged    ", 20, true);
    simulate("hedged, shared cause", 20, true, true);
}
```

```go
package main

import (
	"fmt"
	"slices"
)

const pageCount, slowMs, hedgeAfter = 10_000, 500, 25

var seed = 1

func rnd(n int) int { // 0 to n-1, always the same sequence
	seed = seed * 48271 % 2147483647
	return seed % n
}

func oneCall() int {
	slow := rnd(100) == 0 // always draw both numbers, in this order
	normal := 5 + rnd(20)
	if slow {
		return slowMs
	}
	return normal
}

func simulate(name string, fanout int, hedge, sharedCause bool) {
	pages, extra, slow := make([]int, pageCount), 0, 0
	for p := range pages {
		for range fanout {
			ms := oneCall()
			if hedge && ms > hedgeAfter {
				extra++
				second := slowMs
				if !sharedCause {
					second = oneCall()
				}
				ms = min(ms, hedgeAfter+second) // the first answer wins
			}
			pages[p] = max(pages[p], ms) // the page waits for its slowest call
		}
		if pages[p] >= slowMs {
			slow++
		}
	}
	slices.Sort(pages)
	fmt.Printf("%s: %d slow pages, p50 %d ms, p99 %d ms, %d extra calls\n",
		name, slow, pages[pageCount/2-1], pages[pageCount*99/100-1], extra)
}

func main() {
	simulate("1 call              ", 1, false, false)
	simulate("20 calls            ", 20, false, false)
	simulate("20 calls, hedged    ", 20, true, false)
	simulate("hedged, shared cause", 20, true, true)
}
```

```js
const PAGES = 10_000, SLOW = 500, HEDGE_AFTER = 25;
let seed = 1;

function rnd(n) {                          // 0 to n-1, always the same sequence
  seed = (seed * 48271) % 2147483647;      // stays below 2^53, so it is exact
  return seed % n;
}

function oneCall() {
  const slow = rnd(100) === 0;             // always draw both numbers, in this order
  const normal = 5 + rnd(20);
  return slow ? SLOW : normal;
}

function simulate(name, fanout, hedge, sharedCause = false) {
  const pages = [];
  let extra = 0;
  for (let p = 0; p < PAGES; p++) {
    let page = 0;
    for (let c = 0; c < fanout; c++) {
      let ms = oneCall();
      if (hedge && ms > HEDGE_AFTER) {
        extra++;
        const second = sharedCause ? SLOW : oneCall();
        ms = Math.min(ms, HEDGE_AFTER + second);   // the first answer wins
      }
      page = Math.max(page, ms);           // the page waits for its slowest call
    }
    pages.push(page);
  }
  pages.sort((a, b) => a - b);
  const slow = pages.filter((ms) => ms >= SLOW).length;
  console.log(`${name}: ${slow} slow pages, p50 ${pages[PAGES / 2 - 1]} ms, ` +
    `p99 ${pages[PAGES * 99 / 100 - 1]} ms, ${extra} extra calls`);
}

simulate('1 call              ', 1, false);
simulate('20 calls            ', 20, false);
simulate('20 calls, hedged    ', 20, true);
simulate('hedged, shared cause', 20, true, true);
```

```output
1 call              : 95 slow pages, p50 15 ms, p99 24 ms, 0 extra calls
20 calls            : 1781 slow pages, p50 24 ms, p99 500 ms, 0 extra calls
20 calls, hedged    : 26 slow pages, p50 24 ms, p99 49 ms, 1982 extra calls
hedged, shared cause: 1827 slow pages, p50 24 ms, p99 500 ms, 2027 extra calls
```

The 200,000 calls of the second line give 17.8% slow pages, close to the calculated 18.2%. The hedge removes almost all of them for about 1% more calls. In the last line it only adds load. (1827 is a little more than 1781 only because the random numbers differ.) In the first line the p99 is still 24 ms, because only 95 of 10,000 calls are slow. A p99 can hide the slow calls completely.

**What differs between the languages.** The hard part in real code is the cancelling. In Go, both calls share a `context`, and `cancel()` stops the loser. In JavaScript use `Promise.any` with an `AbortController`. In Python, `asyncio.wait` with `FIRST_COMPLETED` leaves the loser running until you call `cancel()` on it. Java's `CompletableFuture.cancel` does not interrupt the thread that does the work.

## What goes wrong
- **Hedging a write.** Two copies of "pay 50 euros" may both succeed, and cancelling is only a request, not a guarantee. Hedge only reads, or calls with [[idempotency]].
- **Hedging during overload.** If the whole service is slow, every call passes the delay, and the load doubles at the worst moment. Set a budget: for example, at most 5% extra calls, then no more hedges.
- **The second copy meets the same problem.** Same server, same shard leader, same lock. Send it to another replica, if possible in another zone.
- **The delay is a fixed number.** It was the p95 last year. Today it is the median, and half of all calls are sent twice. Calculate the delay from recent measurements.
- **Averaging the p99 of ten servers.** Percentiles cannot be averaged. Add up histogram buckets instead, see [[metrics-percentiles]].

| Cure | Good for |
|---|---|
| Hedged requests | Reads with several replicas, rare and independent delays |
| Separate pools for long and short jobs | Short requests that wait behind reports |
| Answer without the last shards | Search, where 98% of the results are good enough |
| Fewer calls per page | Always worth checking first |

## One level deeper
**Real systems.** Cassandra has the table option `speculative_retry` with the default `99PERCENTILE`: if a replica is slower than the usual p99, the coordinator asks another one. gRPC can hedge through its service config: `maxAttempts` (values above 5 count as 5), `hedgingDelay`, and a throttle that stops hedging when too many calls fail. Check your language first: the gRPC guide has an example for Java, but says that C++ and Go do not support hedging yet.

**Tied requests.** The article "The Tail at Scale" by Dean and Barroso (2013) describes a step further. The client sends the request to two servers at almost the same time, and each copy names the other server. The one that starts first tells the other to drop its copy. This removes waiting time in queues with very little double work.

**Queues make tails.** In the simplest model (one worker, random arrivals, random working times), the p99 at 90% load is five times as high as at 50% load. Running at a lower load is often the simplest cure. See [[littles-law]].

**The subtle point: your load test may hide the tail.** A simple test client sends a request, waits for the answer, and sends the next. If the server stops for 2 seconds, this client records **one** slow request. Real users would have sent hundreds in this time, all slow. The effect is called *coordinated omission*. Use a tool that sends at a constant rate and measures from the planned start time, such as `wrk2`.

## Check yourself
? What does p99 = 300 ms mean?
! 99% of the requests took 300 ms or less, and about 1% took longer.

? A page makes 10 independent calls, each with 1% slow answers. How many pages are slow?
! 1 - 0.99^10 = 9.6%, so almost every tenth page.

? Why is the hedge sent after the p95 and not at once?
! At once means double load for all calls. After the p95, only about 5% of the calls get a second copy, and these are exactly the ones that may be slow.

? A team turned on hedging. The p99 did not change, but the load rose by 8%. What do you suspect?
! The delays are not independent. Both copies wait for the same thing, such as one hot row, one lock or one slow shard. The load also tells you that 8% of the calls pass the delay, so the delay is below the p95. Find the shared cause first.

? Every service in a chain reports a good p99, but users complain. How can both be true?
! Users wait for many calls, so they meet the rare slow case of at least one part often. Measure the time of the complete page at the edge, and look at p99.9 for the parts. [[distributed-tracing]] shows which call was the last one.
