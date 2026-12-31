short: A small state machine in front of a remote call. When too many calls fail, it refuses new ones at once for a while, then lets a few test calls through to see if the service is healthy again.
lessons: microservices/10, microservices/3, distributed-systems/15, api-design/12
---
## In plain words
In a house, a faulty machine can draw so much current that the cables get hot. A fuse box prevents the fire: the switch jumps to "off", and the rest of the house is safe. You repair the machine and push the switch back.

A **circuit breaker** in software does the same for calls to another service. It counts how many calls fail. When the share of failures is too high, it *opens*: new calls get an error at once, and nothing is sent. After a pause it lets a few test calls through. If they work, it closes again and normal traffic continues.

## Why it exists
A process that has crashed is easy to live with: its machine refuses the connection within milliseconds. A service that is **slow** is the dangerous one. Each caller holds a thread, a connection and memory until its [[timeout]] ends.

Suppose Orders calls Payments 200 times per second, and Payments hangs. With a timeout of 2 seconds, 200 × 2 = 400 calls of Orders are waiting at any moment. Many servers have a pool of about 200 threads. So Orders stops answering too, even for requests that need no payment. This is a cascading failure.

The timeout limits how long *one* call waits. But it has no memory: call number 5,000 waits the full 2 seconds, although 4,999 calls before it have failed. A [[retry-backoff|retry]] makes it worse, because it adds calls. The breaker is the memory that is missing.

## How it works
```graph
node Closed 0 0
node Open 2 0
node Half-open 1 1
Closed -> Open: failure rate too high
Open -> Half-open: pause is over
Half-open -> Open: a test call fails
Half-open -> Closed: test calls succeed
```

As in electricity, *closed* means that the current flows. Closed is the normal state.

1. **Closed.** Every call goes through. The breaker writes each result into a sliding window, for example the last 100 calls. It calculates the failure rate, but only after a minimum number of calls. One failure out of one call is not a useful 100%.
2. **Open.** When the rate reaches the threshold, for example 50%, the breaker opens and remembers the time. Every call now fails immediately, without network traffic. This saves the caller's threads and gives the sick service a rest.
3. **Half-open.** After the pause, for example 30 seconds, a few test calls may pass. All others are still refused. If the test calls succeed, the breaker closes with an empty window. If they fail, the pause starts again.

**What counts as a failure?** Timeouts, connection errors and 5xx answers. A 404 or a 422 is a correct answer to a wrong question.

**What does the caller get?** The breaker only says "no" quickly. Your code decides what follows: an older value from a cache, a page without that part, an order that is stored as "payment pending", or an honest error.

## Worked example
Orders calls Payments 200 times per second. At second 0, Payments hangs for 60 seconds. The timeout is 2 s, the window holds 100 calls, the threshold is 50%, the pause is 10 s, and 5 test calls are allowed.

| Time | What happens | Calls waiting |
|---|---|---|
| 0.00 s | Payments hangs. The window contains 100 good results | 0 |
| 2.00 s | The first timeouts arrive, 200 per second | 400 |
| 2.25 s | 50 of the last 100 results are failures: **open** | 400 |
| 4.25 s | The last old call has timed out | 0 |
| 12.25 s | Half-open: 5 test calls | 5 |
| 14.25 s | They time out: open again | 0 |
| 60.25 s | The fifth group of test calls succeeds: closed | normal |

Test groups run at 12.25, 24.25, 36.25 and 48.25 s, and all four fail. So Orders sends 200 × 2.25 + 4 × 5 = **470** calls into the dead service. Without a breaker it would send 200 × 60 = **12,000**, and 400 would be waiting for the whole minute.

The breaker did not help in the first 2.25 seconds, because a timeout must end before it can count. And it notices the recovery only at the next test, here after 0.25 s. The bad case is about 12 s: a test starts just before the recovery, and 2 s of timeout and 10 s of pause follow.

## In code
A breaker with a window of 5 results. It opens at 50% failures when it has at least 4 results, waits 10 seconds, and needs 2 good test calls to close. The clock is a parameter, and the payment service is simulated: it is broken from second 3 until second 20.

```python
from collections import deque

WINDOW, MIN_CALLS, PAUSE, TESTS = 5, 4, 10, 2

class Breaker:
    def __init__(self):
        self.state, self.results = "CLOSED", deque(maxlen=WINDOW)
        self.opened_at = self.good_tests = 0

    def _open(self, now):
        self.state, self.opened_at = "OPEN", now

    def run(self, now, call):
        if self.state == "OPEN":
            if now - self.opened_at < PAUSE:
                return "refused"                 # the service is not called
            self.state, self.good_tests = "HALF_OPEN", 0
        ok = call()
        if self.state == "HALF_OPEN":
            self.good_tests += ok
            if not ok:
                self._open(now)
            elif self.good_tests == TESTS:
                self.state = "CLOSED"
                self.results.clear()             # forget the bad times
        else:
            self.results.append(ok)              # the oldest result falls out
            failed = self.results.count(False)
            if len(self.results) >= MIN_CALLS and failed * 2 >= len(self.results):
                self._open(now)
        return "paid" if ok else "failed"

breaker, sent = Breaker(), 0
for t in (0, 1, 2, 3, 4, 5, 6, 9, 15, 20, 25, 26, 27):
    def pay():
        global sent
        sent += 1
        return t < 3 or t >= 20
    answer = breaker.run(t, pay)
    print(f"{t:2} s: {answer:7} -> {breaker.state}")
print("calls that reached the service:", sent, "of 13")
```

```java
import java.util.ArrayDeque;
import java.util.function.BooleanSupplier;

public class Main {
    static final int WINDOW = 5, MIN_CALLS = 4, PAUSE = 10, TESTS = 2;
    enum State { CLOSED, OPEN, HALF_OPEN }

    static class Breaker {
        State state = State.CLOSED;
        final ArrayDeque<Boolean> results = new ArrayDeque<>();
        int openedAt, goodTests;

        void open(int now) { state = State.OPEN; openedAt = now; }

        String run(int now, BooleanSupplier call) {
            if (state == State.OPEN) {
                if (now - openedAt < PAUSE) return "refused";   // the service is not called
                state = State.HALF_OPEN;
                goodTests = 0;
            }
            boolean ok = call.getAsBoolean();
            if (state == State.HALF_OPEN) {
                if (!ok) open(now);
                else if (++goodTests == TESTS) {
                    state = State.CLOSED;
                    results.clear();                            // forget the bad times
                }
            } else {
                results.add(ok);
                if (results.size() > WINDOW) results.remove();  // the oldest result falls out
                long failed = results.stream().filter(r -> !r).count();
                if (results.size() >= MIN_CALLS && failed * 2 >= results.size()) open(now);
            }
            return ok ? "paid" : "failed";
        }
    }

    public static void main(String[] args) {
        var breaker = new Breaker();
        int[] sent = {0};
        for (int t : new int[] {0, 1, 2, 3, 4, 5, 6, 9, 15, 20, 25, 26, 27}) {
            String answer = breaker.run(t, () -> { sent[0]++; return t < 3 || t >= 20; });
            System.out.printf("%2d s: %-7s -> %s%n", t, answer, breaker.state);
        }
        System.out.println("calls that reached the service: " + sent[0] + " of 13");
    }
}
```

```cpp
#include <algorithm>
#include <cstdio>
#include <deque>
#include <string>

constexpr int WINDOW = 5, MIN_CALLS = 4, PAUSE = 10, TESTS = 2;

class Breaker {
    std::deque<bool> results;
    int opened_at = 0, good_tests = 0;
    void open(int now) { state = "OPEN"; opened_at = now; }
public:
    std::string state = "CLOSED";

    template <class Call>
    std::string run(int now, Call call) {
        if (state == "OPEN") {
            if (now - opened_at < PAUSE) return "refused";      // the service is not called
            state = "HALF_OPEN";
            good_tests = 0;
        }
        const bool ok = call();
        if (state == "HALF_OPEN") {
            if (!ok) {
                open(now);
            } else if (++good_tests == TESTS) {
                state = "CLOSED";
                results.clear();                                // forget the bad times
            }
        } else {
            results.push_back(ok);
            if (results.size() > WINDOW) results.pop_front();   // the oldest result falls out
            const auto failed = std::count(results.begin(), results.end(), false);
            const auto size = static_cast<long>(results.size());
            if (size >= MIN_CALLS && failed * 2 >= size) open(now);
        }
        return ok ? "paid" : "failed";
    }
};

int main() {
    Breaker breaker;
    int sent = 0;
    for (int t : {0, 1, 2, 3, 4, 5, 6, 9, 15, 20, 25, 26, 27}) {
        const auto answer = breaker.run(t, [&] { sent++; return t < 3 || t >= 20; });
        std::printf("%2d s: %-7s -> %s\n", t, answer.c_str(), breaker.state.c_str());
    }
    std::printf("calls that reached the service: %d of 13\n", sent);
}
```

```go
package main

import "fmt"

const window, minCalls, pause, tests = 5, 4, 10, 2

type Breaker struct {
	state               string
	results             []bool
	openedAt, goodTests int
}

func (b *Breaker) open(now int) { b.state, b.openedAt = "OPEN", now }

func (b *Breaker) Run(now int, call func() bool) string {
	if b.state == "OPEN" {
		if now-b.openedAt < pause {
			return "refused" // the service is not called
		}
		b.state, b.goodTests = "HALF_OPEN", 0
	}
	ok := call()
	if b.state == "HALF_OPEN" {
		if !ok {
			b.open(now)
		} else if b.goodTests++; b.goodTests == tests {
			b.state, b.results = "CLOSED", nil // forget the bad times
		}
	} else {
		b.results = append(b.results, ok)
		if len(b.results) > window {
			b.results = b.results[1:] // the oldest result falls out
		}
		failed := 0
		for _, r := range b.results {
			if !r {
				failed++
			}
		}
		if len(b.results) >= minCalls && failed*2 >= len(b.results) {
			b.open(now)
		}
	}
	return map[bool]string{true: "paid", false: "failed"}[ok]
}

func main() {
	b, sent := &Breaker{state: "CLOSED"}, 0
	for _, t := range []int{0, 1, 2, 3, 4, 5, 6, 9, 15, 20, 25, 26, 27} {
		answer := b.Run(t, func() bool { sent++; return t < 3 || t >= 20 })
		fmt.Printf("%2d s: %-7s -> %s\n", t, answer, b.state)
	}
	fmt.Println("calls that reached the service:", sent, "of 13")
}
```

```js
const WINDOW = 5, MIN_CALLS = 4, PAUSE = 10, TESTS = 2;

class Breaker {
  state = 'CLOSED';
  results = [];
  openedAt = 0;
  goodTests = 0;

  open(now) { this.state = 'OPEN'; this.openedAt = now; }

  run(now, call) {
    if (this.state === 'OPEN') {
      if (now - this.openedAt < PAUSE) return 'refused';      // the service is not called
      this.state = 'HALF_OPEN';
      this.goodTests = 0;
    }
    const ok = call();
    if (this.state === 'HALF_OPEN') {
      if (!ok) this.open(now);
      else if (++this.goodTests === TESTS) {
        this.state = 'CLOSED';
        this.results = [];                                    // forget the bad times
      }
    } else {
      this.results.push(ok);
      if (this.results.length > WINDOW) this.results.shift(); // the oldest result falls out
      const failed = this.results.filter(r => !r).length;
      if (this.results.length >= MIN_CALLS && failed * 2 >= this.results.length) this.open(now);
    }
    return ok ? 'paid' : 'failed';
  }
}

const breaker = new Breaker();
let sent = 0;
for (const t of [0, 1, 2, 3, 4, 5, 6, 9, 15, 20, 25, 26, 27]) {
  const answer = breaker.run(t, () => { sent++; return t < 3 || t >= 20; });
  console.log(`${String(t).padStart(2)} s: ${answer.padEnd(7)} -> ${breaker.state}`);
}
console.log('calls that reached the service:', sent, 'of 13');
```

```output
 0 s: paid    -> CLOSED
 1 s: paid    -> CLOSED
 2 s: paid    -> CLOSED
 3 s: failed  -> CLOSED
 4 s: failed  -> CLOSED
 5 s: failed  -> OPEN
 6 s: refused -> OPEN
 9 s: refused -> OPEN
15 s: failed  -> OPEN
20 s: refused -> OPEN
25 s: paid    -> HALF_OPEN
26 s: paid    -> CLOSED
27 s: paid    -> CLOSED
calls that reached the service: 10 of 13
```

Look at second 20. The service is healthy again, but the breaker does not know it yet and refuses the call.

**What differs between the languages.** This version is for one thread. With threads, in Python, Java, C++ or Go, you need a lock around the decision and around the counting, but never around the call itself, or the breaker lets only one call run at a time. In JavaScript and asyncio the code between two `await` points is not interrupted, but many calls can still be under way together. So a half-open breaker must also count the tests that have *started*, not only those that finished.

## What goes wrong
- **No timeout under the breaker.** A call that hangs for ever is never counted as a failure, so the breaker stays closed. Set the timeout first.
- **One breaker for many targets.** If one of 20 database shards is down, 5% of the calls fail and nothing opens. If the breaker does open, it cuts off 19 healthy shards. Use one breaker per target.
- **No minimum number of calls.** At night there are two calls per minute. One fails, the rate is 50%, and the breaker opens.
- **A fallback that hides the fault.** Customers get old prices for two days, and nobody knows. Send a metric and an alert whenever a breaker opens.

A breaker does not limit how many calls wait at the same time. That is the job of a [[bulkhead]].

## One level deeper
**Resilience4j**, the common library in Java, uses these defaults: a window of 100 calls, a minimum of 100 calls, a threshold of 50%, 60 seconds open, and 10 test calls. A quiet client with 5 calls per minute needs 20 minutes to collect 100 results, so these values must fit your traffic. In half-open it compares the failure rate of the 10 test calls with the same 50%. It can also count *slow* calls, because many services become slow before they return errors. By default "slow" means over 60 seconds, so set a lower value.

**Late results are a trap.** A call starts while the breaker is closed and ends after it has opened. A careful breaker gives each state a generation number and ignores results from an older one.

**The word has a second meaning in Envoy.** Its setting named "circuit breakers" limits connections and parallel requests, 1,024 each by default. That is closer to a bulkhead. The part that reacts to errors is *outlier detection*: after 5 server errors in a row, one host leaves the [[load-balancer|load balancing]] for 30 seconds, and longer each time it happens again.

**The state is local.** With 50 copies of Orders there are 50 breakers, and each learns alone. This is usually right: only one copy may have a broken network path.

**A breaker is a hard switch.** It turns 40% success into 0%. A retry budget or [[load-shedding]] reduces traffic step by step, so some teams prefer these for partial faults. In code it is a [[state-pattern]].

## Check yourself
? What does "open" mean, and what happens to a call in this state?
! Open means that the circuit is interrupted. The call is not sent. The caller immediately gets an error or a fallback value.

? You already have a timeout of 2 seconds. Why add a breaker?
! The timeout limits one call, but every new call still waits 2 seconds. At 200 calls per second that is 400 waiting calls. The breaker remembers the failures and refuses new calls at once, so threads stay free.

? Why does the breaker let only a few calls through in the half-open state?
! The service has perhaps just restarted, with empty caches and few connections. Full traffic could push it over again.

? Payments hangs, all threads of Orders are busy, but the breaker shows "closed". What do you check?
! First the timeout of the HTTP client: without one, no call ever ends, so nothing is counted. Then the minimum number of calls and the window: with low traffic the breaker may still wait for enough results. Last, check whether timeouts are in the list of errors that count.
