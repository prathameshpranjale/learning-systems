short: A timeout limits how long a caller waits for an answer. A deadline is a fixed end time for the whole request, passed on to every service behind it, so nobody works on an answer that nobody awaits.
lessons: distributed-systems/1, microservices/3, tcp-udp/10, http-https/21
---
## In plain words
You call a restaurant to reserve a table. Nobody answers. After ten rings you hang up and call another one. "Ten rings" is your **timeout**: the longest time you wait for one thing.

Now you must catch a train at 18:00. This is a **deadline**: a fixed moment. Everything you do before it, the taxi, the ticket, the coffee, shares the time that is left. If there are four minutes left, you do not start something that needs ten.

A program needs both ideas. Without them, one silent partner can make it wait for ever.

## Why it exists
A network gives no sign when an answer will never come. The server may have crashed, the cable may be cut, or the program may be stuck. For the caller, all of this looks the same: silence. A very slow answer looks like this too.

Waiting is not free. Each waiting [[http-request]] holds a thread or some memory, and a connection. A **slow** service is therefore more dangerous than a dead one: a dead one often refuses at once, a slow one collects all your threads.

Many defaults do not help. `http.Client` in Go, `HttpClient` in Java and `requests` in Python wait for the answer without a limit if you set nothing. So the limit is your job, for every remote call.

## How it works
### The parts of one call
| Timeout | Limits | Typical value inside a data centre |
|---|---|---|
| Pool timeout | The wait for a free connection | Below 1 second |
| **Connect timeout** | The [[tcp-connection]] setup | Below 1 second |
| **Read timeout** | The silence between two pieces of data | A little above the slowest normal answer |
| Total timeout | Everything together | What the caller can afford |

The connect timeout can be short, because a setup needs only one round trip (see [[latency-bandwidth]]). But Linux repeats a lost first packet only after 1 second, so with a shorter limit one lost packet means a failed try. If you set no limit, the operating system decides: on Linux about two minutes.

The read timeout has a trap. In most libraries it starts again with **each piece of data**. A server that sends one byte per second never reaches a read timeout of 2 seconds. Only a total timeout stops it.

### Deadline propagation
A request often passes through several services. With a fixed timeout at each hop, nobody knows about the others. With **deadline propagation**, the first service sets a budget, and each one passes on **the time that is left**:

```seq
Gateway -> Orders: budget 1000 ms
note: Orders works for 300 ms
Orders -> Prices: budget 700 ms
note: Prices works for 500 ms
Prices -> Tax: budget 200 ms
note: Tax sees 200 ms and can refuse if it needs more
```

1. The first service computes `end = now + budget`.
2. Before each step, it computes `left = end - now`. If nothing is left, it stops.
3. It uses `left` as the timeout of the next call, and sends the value along.
4. When the time is over, everybody stops working, not only the first caller.

## Worked example
A web server has 50 threads. 20 requests per second need the rating service. One day this service hangs: it accepts calls and never answers.

The number of waiting threads is the arrival rate times the waiting time ([[littles-law]]):

| Timeout | Waiting threads | Result |
|---|---|---|
| None | Grows by 20 per second | All 50 are used after 2.5 seconds. The whole site stands still |
| 5 s | 20 x 5 = 100 | More than 50: the site stands still too |
| 1 s | 20 x 1 = 20 | 30 threads stay free. Pages appear without ratings |

So a timeout must fit your own capacity, not only the other service. "5 seconds" sounds careful, but it is as bad as none here.

Now add retries: 3 tries of 1 second each. The wait is up to 3 seconds, so 60 threads are needed, and the site stands still again. Tries must share one deadline. See [[retry-backoff]].

## In code
A simulation with its own clock in milliseconds, so the output is always the same. A request has four steps. The user leaves after 1,000 ms. First each call has a fixed timeout of 1,000 ms, then all calls share one deadline.

```python
BUDGET = 1000                                  # the user leaves after this time
NAMES = ["login", "profile", "prices", "report"]

def run(title, times, propagate):
    print(title)
    now = 0
    for name, needs in zip(NAMES, times):
        limit = BUDGET - now if propagate else BUDGET
        if limit <= 0:
            print(f"  {name}: not started")
            continue
        now += min(needs, limit)               # wait for the answer or for the limit
        word = "done" if needs <= limit else "stopped"
        print(f"  {name}: limit {limit}, {word} at {now}")
    print(f"  work after the user left: {max(0, now - BUDGET)} ms")

slow = [300, 500, 400, 300]
run("normal day, one deadline", [100, 200, 150, 100], True)
run("slow day, fixed timeout per call", slow, False)
run("slow day, one deadline", slow, True)
```

```java
public class Main {
    static final int BUDGET = 1000;            // the user leaves after this time
    static final String[] NAMES = {"login", "profile", "prices", "report"};

    static void run(String title, int[] times, boolean propagate) {
        System.out.println(title);
        int now = 0;
        for (int i = 0; i < NAMES.length; i++) {
            int limit = propagate ? BUDGET - now : BUDGET;
            if (limit <= 0) {
                System.out.printf("  %s: not started%n", NAMES[i]);
                continue;
            }
            now += Math.min(times[i], limit);  // wait for the answer or for the limit
            String word = times[i] <= limit ? "done" : "stopped";
            System.out.printf("  %s: limit %d, %s at %d%n", NAMES[i], limit, word, now);
        }
        System.out.printf("  work after the user left: %d ms%n", Math.max(0, now - BUDGET));
    }

    public static void main(String[] args) {
        int[] slow = {300, 500, 400, 300};
        run("normal day, one deadline", new int[] {100, 200, 150, 100}, true);
        run("slow day, fixed timeout per call", slow, false);
        run("slow day, one deadline", slow, true);
    }
}
```

```cpp
#include <algorithm>
#include <array>
#include <iostream>
#include <string>

constexpr int BUDGET = 1000;                   // the user leaves after this time
const std::array<std::string, 4> NAMES = {"login", "profile", "prices", "report"};

void run(const std::string& title, const std::array<int, 4>& times, bool propagate) {
    std::cout << title << "\n";
    int now = 0;
    for (size_t i = 0; i < NAMES.size(); i++) {
        int limit = propagate ? BUDGET - now : BUDGET;
        std::cout << "  " << NAMES[i] << ": ";
        if (limit <= 0) {
            std::cout << "not started\n";
            continue;
        }
        now += std::min(times[i], limit);      // wait for the answer or for the limit
        std::cout << "limit " << limit << ", " << (times[i] <= limit ? "done" : "stopped")
                  << " at " << now << "\n";
    }
    std::cout << "  work after the user left: " << std::max(0, now - BUDGET) << " ms\n";
}

int main() {
    const std::array<int, 4> slow = {300, 500, 400, 300};
    run("normal day, one deadline", {100, 200, 150, 100}, true);
    run("slow day, fixed timeout per call", slow, false);
    run("slow day, one deadline", slow, true);
}
```

```go
package main

import "fmt"

const budget = 1000 // the user leaves after this time

var names = []string{"login", "profile", "prices", "report"}

func run(title string, times []int, propagate bool) {
	fmt.Println(title)
	now := 0
	for i, name := range names {
		limit := budget
		if propagate {
			limit = budget - now
		}
		if limit <= 0 {
			fmt.Printf("  %s: not started\n", name)
			continue
		}
		word := "done"
		if times[i] > limit {
			word = "stopped"
		}
		now += min(times[i], limit) // wait for the answer or for the limit
		fmt.Printf("  %s: limit %d, %s at %d\n", name, limit, word, now)
	}
	fmt.Printf("  work after the user left: %d ms\n", max(0, now-budget))
}

func main() {
	slow := []int{300, 500, 400, 300}
	run("normal day, one deadline", []int{100, 200, 150, 100}, true)
	run("slow day, fixed timeout per call", slow, false)
	run("slow day, one deadline", slow, true)
}
```

```js
const BUDGET = 1000;                           // the user leaves after this time
const NAMES = ['login', 'profile', 'prices', 'report'];

function run(title, times, propagate) {
  console.log(title);
  let now = 0;
  NAMES.forEach((name, i) => {
    const limit = propagate ? BUDGET - now : BUDGET;
    if (limit <= 0) {
      console.log(`  ${name}: not started`);
      return;
    }
    now += Math.min(times[i], limit);          // wait for the answer or for the limit
    const word = times[i] <= limit ? 'done' : 'stopped';
    console.log(`  ${name}: limit ${limit}, ${word} at ${now}`);
  });
  console.log(`  work after the user left: ${Math.max(0, now - BUDGET)} ms`);
}

const slow = [300, 500, 400, 300];
run('normal day, one deadline', [100, 200, 150, 100], true);
run('slow day, fixed timeout per call', slow, false);
run('slow day, one deadline', slow, true);
```

```output
normal day, one deadline
  login: limit 1000, done at 100
  profile: limit 900, done at 300
  prices: limit 700, done at 450
  report: limit 550, done at 550
  work after the user left: 0 ms
slow day, fixed timeout per call
  login: limit 1000, done at 300
  profile: limit 1000, done at 800
  prices: limit 1000, done at 1200
  report: limit 1000, done at 1500
  work after the user left: 500 ms
slow day, one deadline
  login: limit 1000, done at 300
  profile: limit 700, done at 800
  prices: limit 200, stopped at 1000
  report: not started
  work after the user left: 0 ms
```

**What differs between the languages.** Ask one question of every timeout: does it stop the *work*, or only the *waiting*? In Go, `context.WithTimeout` reaches every function that takes the context, and the HTTP client and `database/sql` obey it. In Python, `asyncio.timeout` cancels the running coroutine, but `future.result(timeout=1)` on a thread only stops waiting. Java's `future.get(1, SECONDS)` and `wait_for` of a C++ future also only stop waiting. In JavaScript, `Promise.race` leaves the loser running. Pass `AbortSignal.timeout(1000)` to `fetch` to end the request itself.

## What goes wrong
- **The inner timeout is longer than the outer one.** The gateway gives up after 2 seconds, the service behind it works for 10. The user presses "reload", and the useless work doubles.
- **A timeout is read as "it failed".** The payment may have succeeded, and only the answer is missing. Repeat it only with [[idempotency]], or ask for the status.
- **The limit is too tight.** At a limit equal to the p99 (the time that 99% of the answers stay below), 1% of healthy calls fail. Under load, all answers get slower, and suddenly most of them fail.
- **Time is measured with the wall clock.** This clock can jump when it is corrected. Use the monotonic clock for durations. See [[clocks]].

| You see | It means |
|---|---|
| Connect timeout | The machine or the path is gone, or a firewall drops packets silently |
| "Connection refused" | The machine is there, but nothing listens on the port |
| Read timeout | Connected, but the program is slow or stuck |

## One level deeper
**How to choose a value.** Measure the answer times under normal load. Take a high percentile, such as p99.9, and add some room. Then check it against the caller's budget and against your threads, as in the table above. If they do not fit, the call is too slow for this place. Make it optional, or do it later through a queue.

**gRPC** has deadlines built in, but sets none by default. It sends the *remaining time*, not a clock time, because the clocks of two machines differ. Java and Go pass the deadline on to the next call automatically, in Go only if you hand on the same `ctx`. C++ needs a setting. Plain HTTP has no standard header for this, so teams define their own.

**Databases need their own limit.** If your program stops waiting, PostgreSQL may continue with the query and keep its locks. Set `statement_timeout`. It is 0 by default, which means no limit.

**Proxies** have limits too. `proxy_read_timeout` in nginx is 60 seconds between two reads, not for the whole answer.

**The subtle point: cancellation is cooperative.** No timeout can reach into another machine and stop it. The other side must check the deadline by itself, for example before each expensive step. A server under load can use the same check at the front of its queue: a request whose deadline has passed is thrown away unread. This is a cheap form of [[load-shedding]]. If a service times out again and again, stop calling it for a while with a [[circuit-breaker]].

## Check yourself
? What is the difference between a connect timeout and a read timeout?
! The connect timeout limits the setup of the connection. The read timeout limits the silence while you wait for data on an existing connection.

? What is the difference between a timeout and a deadline?
! A timeout is a length of time for one operation. A deadline is one moment for the whole request. All steps and all retries share the time until then.

? A client has a read timeout of 2 seconds, but some calls take 40 seconds. How is this possible?
! The read timeout starts again with each piece of data. A server that sends a few bytes every second never reaches it. A total timeout is missing.

? The rating service becomes slow, and the login page stops working, although login never uses ratings. Why?
! Both share the same threads or connections. Calls to the rating service hold all of them. Give the calls a short timeout, and limit how many may run at once, so that the rest stays free.
