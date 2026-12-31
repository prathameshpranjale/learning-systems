short: Send a failed request again, but wait longer after each failure and add a random part to the wait. This hides short faults from users without crushing a service that is already in trouble.
lessons: microservices/3, distributed-systems/15, api-design/12, distributed-systems/11
---
## In plain words
You call a friend and the line is busy. You do not press the button again every second. You wait one minute, then two, then four. After a few tries you give up.

Now imagine that a hundred people call the same friend and all wait exactly one minute. They all collide again. It works better if each person picks a random moment.

That is a **retry with exponential backoff and jitter**: after a temporary failure the client sends the request again, the longest possible wait doubles each time (*backoff*), the real wait is a random part of it (*jitter*), and the number of attempts is limited.

## Why it exists
Many faults in a network are short. A packet is lost, a server restarts, a load balancer sends the request to a machine that is just leaving. A second try a moment later succeeds. Without retries, each of these small faults becomes an error on a user's screen.

The simple loop "on error, send again" has a dark side. Suppose a service fails *because* it has too much work. If every client sends each request three times, the service now gets up to three times the traffic, at its weakest moment. This is a **retry storm**. It can keep a service down long after the first cause has gone, which is called a [[metastable-failure]].

## How it works
```graph
node Send request 0 0
node Done 2 0 store
node Temporary and safe? 0 1
node Give up 2 1
node Attempts and time left? 0 2
node Random wait 2 2 queue
Send request -> Done: success
Send request -> Temporary and safe?: error or timeout
Temporary and safe? -> Give up: no
Temporary and safe? -> Attempts and time left?: yes
Attempts and time left? -> Give up: no
Attempts and time left? -> Random wait: yes
```

After the random wait, the client goes back to the first step.

1. **Send with a [[timeout]].** Without one, a hanging call never fails, so it is never repeated.
2. **Is the error temporary?** A lost connection, a timeout, and the [[http-status|status codes]] 429, 502, 503 and 504 usually are. 400, 403 and 404 are not: the same request gets the same answer. 500 is unclear, because it is often a bug that fails again.
3. **Is it safe to repeat?** After a timeout you do not know if the server did the work. Repeat only when the operation has [[idempotency]]: doing it twice has the same effect as doing it once. A payment needs an idempotency key.
4. **Is there an attempt and enough time left?** The user's deadline covers all attempts and all waits.
5. **Wait, then go back to step 1.** With *full jitter* the formula is:

```
wait = random(0, min(cap, base * 2^n))      n = 0 for the first retry
```

Each part has its own job. `2^n` lowers the load of one client when the fault lasts. `cap` keeps the wait useful: nobody wants to wait an hour. `random` spreads the clients over time. If the server sends a `Retry-After` header, wait at least that long.

## Worked example
A client asks for a price. Timeout 300 ms per attempt, `base` 100 ms, `cap` 1,000 ms, at most 4 attempts.

| Attempt | Starts | Result | Ends | Longest wait | Random wait |
|---|---|---|---|---|---|
| 1 | 0 ms | timeout | 300 ms | 100 ms | 40 ms |
| 2 | 340 ms | timeout | 640 ms | 200 ms | 140 ms |
| 3 | 780 ms | 503 after 20 ms | 800 ms | 400 ms | 100 ms |
| 4 | 900 ms | 200 after 50 ms | 950 ms | | |

The user sees a slow answer instead of an error.

Now the worst case, which you must check against the user's deadline: 4 timeouts and the 3 longest waits are 4 × 300 + 100 + 200 + 400 = **1,900 ms**. If the caller gives up after 1,000 ms, attempts 3 and 4 can be work for nobody. Then choose 2 attempts: 2 × 300 + 100 = 700 ms.

## In code
A simulation with a counter as clock. 100 clients call at the same moment. The server can answer 10 calls per tick and refuses the rest at once. Three rules for the wait are compared, with a base of 4 ticks and a cap of 32 ticks. The small generator makes the random numbers the same in every language.

```python
CLIENTS, CAPACITY, BASE, CAP = 100, 10, 4, 32
seed = 1

def rnd(n):                                  # 1 to n, always the same sequence
    global seed
    seed = seed * 48271 % 2147483647
    return seed % n + 1

def simulate(name, wait):
    due = [0] * CLIENTS                      # tick of the next call, -1 = answered
    failures = [0] * CLIENTS
    calls = crowd = tick = 0
    left = CLIENTS
    while left:
        now = 0                              # calls that arrive in this tick
        for c in range(CLIENTS):
            if due[c] != tick:
                continue
            now += 1
            if now <= CAPACITY:
                due[c] = -1
                left -= 1
            else:
                due[c] = tick + wait(failures[c])
                failures[c] += 1
        calls += now
        if tick > 0:
            crowd = max(crowd, now)          # the first tick is the same for all
        tick += 1
    print(f"{name}: {calls} calls, largest retry wave {crowd}, done after {tick} ticks")

def longest(n):
    return min(CAP, BASE * 2 ** n)

simulate("always 1 tick   ", lambda n: 1)
simulate("backoff         ", longest)
simulate("backoff + jitter", lambda n: rnd(longest(n)))
```

```java
import java.util.Arrays;
import java.util.function.IntUnaryOperator;

public class Main {
    static final int CLIENTS = 100, CAPACITY = 10, BASE = 4, CAP = 32;
    static long seed = 1;

    static int rnd(int n) {                      // 1 to n, always the same sequence
        seed = seed * 48271 % 2147483647;
        return (int) (seed % n) + 1;
    }

    static int longest(int n) { return Math.min(CAP, BASE << Math.min(n, 20)); }

    static void simulate(String name, IntUnaryOperator wait) {
        int[] due = new int[CLIENTS];            // tick of the next call, -1 = answered
        int[] failures = new int[CLIENTS];
        int calls = 0, crowd = 0, tick = 0;
        while (Arrays.stream(due).anyMatch(d -> d >= 0)) {
            int now = 0;                         // calls that arrive in this tick
            for (int c = 0; c < CLIENTS; c++) {
                if (due[c] != tick) continue;
                now++;
                if (now <= CAPACITY) due[c] = -1;
                else due[c] = tick + wait.applyAsInt(failures[c]++);
            }
            calls += now;
            if (tick > 0) crowd = Math.max(crowd, now);   // the first tick is the same for all
            tick++;
        }
        System.out.printf("%s: %d calls, largest retry wave %d, done after %d ticks%n",
                name, calls, crowd, tick);
    }

    public static void main(String[] args) {
        simulate("always 1 tick   ", n -> 1);
        simulate("backoff         ", Main::longest);
        simulate("backoff + jitter", n -> rnd(longest(n)));
    }
}
```

```cpp
#include <algorithm>
#include <functional>
#include <iostream>
#include <string>
#include <vector>

constexpr int CLIENTS = 100, CAPACITY = 10, BASE = 4, CAP = 32;
long long seed = 1;

int rnd(int n) {                                 // 1 to n, always the same sequence
    seed = seed * 48271 % 2147483647;
    return static_cast<int>(seed % n) + 1;
}

int longest(int n) { return std::min(CAP, BASE << std::min(n, 20)); }

void simulate(const std::string& name, const std::function<int(int)>& wait) {
    std::vector<int> due(CLIENTS, 0);            // tick of the next call, -1 = answered
    std::vector<int> failures(CLIENTS, 0);
    int calls = 0, crowd = 0, tick = 0, left = CLIENTS;
    while (left > 0) {
        int now = 0;                             // calls that arrive in this tick
        for (int c = 0; c < CLIENTS; c++) {
            if (due[c] != tick) continue;
            if (++now <= CAPACITY) {
                due[c] = -1;
                left--;
            } else {
                due[c] = tick + wait(failures[c]++);
            }
        }
        calls += now;
        if (tick > 0) crowd = std::max(crowd, now);   // the first tick is the same for all
        tick++;
    }
    std::cout << name << ": " << calls << " calls, largest retry wave " << crowd
              << ", done after " << tick << " ticks\n";
}

int main() {
    simulate("always 1 tick   ", [](int) { return 1; });
    simulate("backoff         ", longest);
    simulate("backoff + jitter", [](int n) { return rnd(longest(n)); });
}
```

```go
package main

import "fmt"

const clients, capacity, base, maxWait = 100, 10, 4, 32

var seed int64 = 1

func rnd(n int) int { // 1 to n, always the same sequence
	seed = seed * 48271 % 2147483647
	return int(seed%int64(n)) + 1
}

func longest(n int) int { return min(maxWait, base<<min(n, 20)) }

func simulate(name string, wait func(int) int) {
	var due, failures [clients]int // due = tick of the next call, -1 = answered
	calls, crowd, tick, left := 0, 0, 0, clients
	for left > 0 {
		now := 0 // calls that arrive in this tick
		for c := range due {
			if due[c] != tick {
				continue
			}
			now++
			if now <= capacity {
				due[c] = -1
				left--
			} else {
				due[c] = tick + wait(failures[c])
				failures[c]++
			}
		}
		calls += now
		if tick > 0 { // the first tick is the same for all
			crowd = max(crowd, now)
		}
		tick++
	}
	fmt.Printf("%s: %d calls, largest retry wave %d, done after %d ticks\n",
		name, calls, crowd, tick)
}

func main() {
	simulate("always 1 tick   ", func(int) int { return 1 })
	simulate("backoff         ", longest)
	simulate("backoff + jitter", func(n int) int { return rnd(longest(n)) })
}
```

```js
const CLIENTS = 100, CAPACITY = 10, BASE = 4, CAP = 32;
let seed = 1;

function rnd(n) {                              // 1 to n, always the same sequence
  seed = seed * 48271 % 2147483647;            // stays below 2^53, so it is exact
  return seed % n + 1;
}

const longest = n => Math.min(CAP, BASE * 2 ** n);

function simulate(name, wait) {
  const due = Array(CLIENTS).fill(0);          // tick of the next call, -1 = answered
  const failures = Array(CLIENTS).fill(0);
  let calls = 0, crowd = 0, tick = 0, left = CLIENTS;
  while (left > 0) {
    let now = 0;                               // calls that arrive in this tick
    for (let c = 0; c < CLIENTS; c++) {
      if (due[c] !== tick) continue;
      if (++now <= CAPACITY) {
        due[c] = -1;
        left--;
      } else {
        due[c] = tick + wait(failures[c]++);
      }
    }
    calls += now;
    if (tick > 0) crowd = Math.max(crowd, now); // the first tick is the same for all
    tick++;
  }
  console.log(`${name}: ${calls} calls, largest retry wave ${crowd}, done after ${tick} ticks`);
}

simulate('always 1 tick   ', () => 1);
simulate('backoff         ', longest);
simulate('backoff + jitter', n => rnd(longest(n)));
```

```output
always 1 tick   : 550 calls, largest retry wave 90, done after 10 ticks
backoff         : 550 calls, largest retry wave 90, done after 221 ticks
backoff + jitter: 250 calls, largest retry wave 37, done after 20 ticks
```

Backoff alone does not help here: the clients wait longer, but they still arrive as one group, so 90 of them collide again. Only the random part separates them. The first line finishes early because in this simulation a refusal costs the server nothing.

**What differs between the languages.** The shift `1 << n` overflows in Java, C++ and Go when `n` grows, so limit `n` before you shift. JavaScript has the same problem with `<<`, so the code uses `2 ** n`. Python integers never overflow. In a real client, the waiting itself matters most: `time.sleep`, `Thread.sleep` and `std::this_thread::sleep_for` block a thread, while `await asyncio.sleep` in Python and a promise with `setTimeout` in JavaScript leave the thread free. In Go, wait with `select` on a timer and `ctx.Done()`, so that a cancelled request stops waiting.

## What goes wrong
- **Every layer retries.** Four layers with 3 attempts each turn one click into 3 × 3 × 3 × 3 = 81 calls at the bottom. Retry in one layer only, usually the one directly above the call that fails.
- **A payment runs twice.** The answer was lost, not the request. Send the same idempotency key with every attempt, and create it *before* the first one.
- **Backoff without jitter.** After a short outage the graph shows sharp peaks with quiet gaps between them. The clients still move as one group. Add the random part.
- **Retrying a permanent error.** A client repeats a 400 or an expired login for hours. Keep a list of the errors that may be repeated, and give up on everything else.
- **An endless loop in a queue worker.** One bad message is tried for ever and blocks the others. Limit the attempts, then move it to a [[dead-letter-queue]].

| Situation | What to do |
|---|---|
| A user waits, short fault | 1 or 2 retries, small base, inside the deadline |
| A background job | Many attempts, cap of minutes |
| 429 with `Retry-After` | Wait at least that long, plus jitter |
| Most calls fail for many seconds | Stop retrying: retry budget or [[circuit-breaker]] |

## One level deeper
**Backoff protects against many clients only for a short time.** One client with 3 attempts sends at most 3 calls, however long it waits between them. If new users arrive all the time, backoff only moves those extra calls a little later. The total load is still up to three times higher. The real limit is a **retry budget**: retries may be only a small share of the traffic.

- **gRPC** keeps a token count per server name. A failed call costs 1 token, a success adds a small `tokenRatio`. When the count is at half of the maximum or below, retries stop.
- **Envoy**, a widely used proxy, allows 3 parallel retries per target cluster by default. With a retry budget configured, the default is 20% of the active requests.
- **AWS SDKs** use 3 attempts in total in standard mode, and a bucket of 500 tokens that retries use up.

**The same idea lives below your code.** TCP doubles its [[retransmission]] timer after each loss. The kubelet in Kubernetes restarts a crashing container after 10, 20, 40 seconds and so on, up to 5 minutes by default.

**Jitter comes in kinds.** Full jitter picks from 0 to the maximum, so it spreads best, but a wait can be almost zero. *Equal jitter* keeps half of the wait fixed and randomises the other half. gRPC changes the calculated wait by only 20% up or down.

## Check yourself
? What does backoff solve, and what does jitter solve?
! Backoff lowers how often one client asks while a fault lasts. Jitter separates clients that failed at the same moment, so they do not return together. You need both.

? A `POST /payments` ends with a timeout. May you send it again?
! Only if the server can recognise the repeat. The first request may have succeeded, with only the answer lost. With the same idempotency key in both attempts, the server returns the stored result instead of charging twice.

? A service is healthy again after a 30 second outage, but traffic stays at three times the normal level and it fails again. What do you suspect?
! A retry storm. The failures cause retries, and the retries cause the failures. Cut the traffic or switch off the retries, let the service recover, and raise the load slowly. Afterwards add a retry budget and make sure that only one layer retries.

? Why is a limit of 3 attempts per request not enough to protect a service?
! It still allows three times the load when everything fails, because every new request brings its own 3 attempts. A budget looks at all requests of a client together and allows, for example, only 10% extra.
