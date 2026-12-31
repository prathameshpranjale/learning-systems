short: A rate limiter counts how much each caller has used and refuses what goes over an agreed limit. It keeps one client from taking the capacity that all clients share.
lessons: distributed-systems/14, case-studies/1, api-design/3, api-design/17
---
## In plain words
A gym gives you a card with room for four stamps. Each visit costs one stamp. Every two days you get one stamp back, but never more than four. After a holiday you may come four times in one day, but over a year the average stays at one visit every two days.

This is a **token bucket**, the most common form of **rate limiting**: a rule that says how many requests one caller may send in a period of time, and a program that refuses the rest. The *size* of the bucket decides how large a burst may be. The *refill rate* decides the long-term average.

## Why it exists
Many callers share one service. One of them has a loop with a mistake, tries a million passwords, or has a very large job. Without a limit, this one caller takes the threads and database connections of everybody else.

You need a rule per caller, checked **before** the expensive work starts. The same counter has other uses: plans with different prices, protection of login pages, and respect for the limit of a partner whose API you call.

## How it works
The limiter usually sits in the [[api-gateway]] or in the first middleware of a service.

```graph
node Request 0 0 user
node Limiter 1 0
node Counter per caller 1 1 store
node Service 2 0
node 429, try later 2 1
Request -> Limiter
Limiter -> Counter per caller: take one
Limiter -> Service: allowed
Limiter -> 429, try later: refused
```

1. **Find the key.** Who is counted: an API key, a user, an IP address?
2. **Read and update the counter** for this key, in one step.
3. **Allow or refuse.** A refusal has the [[http-status|status code]] 429 and, if possible, a `Retry-After` header with the wait in seconds.

### The token bucket needs no timer
It would be wasteful to add tokens to a million buckets every second. So the limiter stores two values, the number of tokens and the time of the last update. It calculates the refill only when a request arrives:

```
tokens = min(size, tokens + time since last update * rate)
if tokens >= 1: tokens = tokens - 1, allow
else:           refuse, wait = (1 - tokens) / rate
```

### The other algorithms
- **Fixed window**: one counter per clock minute. It is simple, but a burst across the border of two windows can pass twice the limit.
- **Sliding log**: the time of every request. Exact, but it needs the most memory.
- **Sliding window counter**: the current window plus a weighted part of the last one. A good estimate with two counters.
- **Leaky bucket**: requests leave at an even speed, like water through a hole. Used as a queue, it smooths bursts.

## Worked example
Both rules allow 2 requests per second on average. The fixed window allows 8 per 4 seconds. The token bucket has size 4, gets one token every 500 ms, and starts full.

| Time | Sent | Fixed window | Tokens before | Bucket allows | Tokens after |
|---|---|---|---|---|---|
| 0 ms | 1 | 1 | 4 | 1 | 3 |
| 3,900 ms | 8 | 7 | min(4, 3 + 7.8) = 4 | 4 | 0 |
| 4,000 ms | 8 | 8 (new window) | 0.2 | 0 | 0.2 |
| 5,000 ms | 2 | 0 | 2.2 | 2 | 0.2 |
| 6,000 ms | 2 | 0 | 2.2 | 2 | 0.2 |
| 7,000 ms | 2 | 0 | 2.2 | 2 | 0.2 |

The fixed window lets 15 requests through within 100 ms. Then it refuses a caller who now sends exactly the agreed 2 per second.

The bucket passes at most its size at once. After the refusal at 4,000 ms, the caller must wait (1 - 0.2) / 2 = 0.4 seconds. `Retry-After` knows only whole seconds, so the limiter rounds up and sends 1.

## In code
The table as a program. The time is a parameter, and tokens are whole thousandths, so no rounding error can appear. The third limiter, GCRA, stores only **one** number and gives the same answers as the bucket. See the last section.

```python
WINDOW, LIMIT = 4000, 8            # fixed window: 8 per 4 s
SIZE, RATE = 4, 2                  # bucket: 4 tokens, 2 per second = 2 thousandths per ms
STEP = 1000 // RATE                # GCRA: one request "costs" 500 ms

class Fixed:
    window, count = 0, 0
    def allow(self, now):
        if now // WINDOW != self.window:
            self.window, self.count = now // WINDOW, 0
        if self.count == LIMIT:
            return False
        self.count += 1
        return True

class Bucket:
    milli, last = SIZE * 1000, 0
    def allow(self, now):
        self.milli = min(SIZE * 1000, self.milli + (now - self.last) * RATE)
        self.last = now            # the refill is calculated here, no timer is needed
        if self.milli < 1000:
            return False
        self.milli -= 1000
        return True
    def wait(self):
        return max(0, 1000 - self.milli) // RATE

class Gcra:
    paid_until = 0
    def allow(self, now):
        if self.paid_until - now > (SIZE - 1) * STEP:
            return False           # too far ahead of the clock
        self.paid_until = max(self.paid_until, now) + STEP
        return True

limiters = [Fixed(), Bucket(), Gcra()]
total = [0, 0, 0]
for now, sent in [(0, 1), (3900, 8), (4000, 8), (5000, 2), (6000, 2), (7000, 2)]:
    ok = [sum(l.allow(now) for _ in range(sent)) for l in limiters]
    total = [a + b for a, b in zip(total, ok)]
    print(f"{now} ms, {sent} sent: fixed {ok[0]}, bucket {ok[1]}, gcra {ok[2]}, "
          f"next token in {limiters[1].wait()} ms")
print("allowed of 23: fixed %d, bucket %d, gcra %d" % tuple(total))
```

```java
public class Main {
    static final long WINDOW = 4000, LIMIT = 8;   // fixed window: 8 per 4 s
    static final long SIZE = 4, RATE = 2;         // 2 per second = 2 thousandths per ms
    static final long STEP = 1000 / RATE;         // GCRA: one request "costs" 500 ms

    interface Limiter { boolean allow(long now); }

    static class Fixed implements Limiter {
        long window, count;
        public boolean allow(long now) {
            if (now / WINDOW != window) { window = now / WINDOW; count = 0; }
            if (count == LIMIT) return false;
            count++;
            return true;
        }
    }
    static class Bucket implements Limiter {
        long milli = SIZE * 1000, last;
        public boolean allow(long now) {
            milli = Math.min(SIZE * 1000, milli + (now - last) * RATE);
            last = now;                           // refill calculated here, no timer needed
            if (milli < 1000) return false;
            milli -= 1000;
            return true;
        }
        long waitMs() { return Math.max(0, 1000 - milli) / RATE; }
    }
    static class Gcra implements Limiter {
        long paidUntil;
        public boolean allow(long now) {
            if (paidUntil - now > (SIZE - 1) * STEP) return false; // too far ahead of the clock
            paidUntil = Math.max(paidUntil, now) + STEP;
            return true;
        }
    }

    public static void main(String[] args) {
        var bucket = new Bucket();
        Limiter[] limiters = { new Fixed(), bucket, new Gcra() };
        int[] total = new int[3];
        int[][] trace = { {0, 1}, {3900, 8}, {4000, 8}, {5000, 2}, {6000, 2}, {7000, 2} };
        for (int[] t : trace) {
            int[] ok = new int[3];
            for (int i = 0; i < 3; i++) {
                for (int n = 0; n < t[1]; n++) if (limiters[i].allow(t[0])) ok[i]++;
                total[i] += ok[i];
            }
            System.out.printf("%d ms, %d sent: fixed %d, bucket %d, gcra %d, next token in %d ms%n",
                    t[0], t[1], ok[0], ok[1], ok[2], bucket.waitMs());
        }
        System.out.printf("allowed of 23: fixed %d, bucket %d, gcra %d%n",
                total[0], total[1], total[2]);
    }
}
```

```cpp
#include <algorithm>
#include <cstdio>
#include <utility>

constexpr long WINDOW = 4000, LIMIT = 8;   // fixed window: 8 per 4 s
constexpr long SIZE = 4, RATE = 2;         // 2 per second = 2 thousandths per ms
constexpr long STEP = 1000 / RATE;         // GCRA: one request "costs" 500 ms

struct Fixed {
    long window = 0, count = 0;
    bool allow(long now) {
        if (now / WINDOW != window) { window = now / WINDOW; count = 0; }
        if (count == LIMIT) return false;
        ++count;
        return true;
    }
};
struct Bucket {
    long milli = SIZE * 1000, last = 0;
    bool allow(long now) {
        milli = std::min(SIZE * 1000, milli + (now - last) * RATE);
        last = now;                        // the refill is calculated here, no timer is needed
        if (milli < 1000) return false;
        milli -= 1000;
        return true;
    }
    long wait() const { return std::max(0L, 1000 - milli) / RATE; }
};
struct Gcra {
    long paid_until = 0;
    bool allow(long now) {
        if (paid_until - now > (SIZE - 1) * STEP) return false;   // too far ahead of the clock
        paid_until = std::max(paid_until, now) + STEP;
        return true;
    }
};

template <class L> int send(L& limiter, long now, int n) {
    int ok = 0;
    while (n--) ok += limiter.allow(now);
    return ok;
}

int main() {
    Fixed fixed; Bucket bucket; Gcra gcra; int f = 0, b = 0, g = 0;
    constexpr std::pair<long, int> trace[] = {
        {0, 1}, {3900, 8}, {4000, 8}, {5000, 2}, {6000, 2}, {7000, 2}};
    for (auto [now, n] : trace) {
        int x = send(fixed, now, n), y = send(bucket, now, n), z = send(gcra, now, n);
        f += x; b += y; g += z;
        std::printf("%ld ms, %d sent: fixed %d, bucket %d, gcra %d, next token in %ld ms\n",
                    now, n, x, y, z, bucket.wait());
    }
    std::printf("allowed of 23: fixed %d, bucket %d, gcra %d\n", f, b, g);
}
```

```go
package main

import "fmt"

const (
	window, limit    = 4000, 8   // fixed window: 8 per 4 s
	size, rate, step = 4, 2, 500 // 2 per second: one token, or one GCRA step, per 500 ms
)

type Fixed struct{ window, count int }
type Bucket struct{ milli, last int }
type Gcra struct{ paidUntil int }

func (f *Fixed) Allow(now int) bool {
	if now/window != f.window {
		f.window, f.count = now/window, 0
	}
	f.count++
	return f.count <= limit
}

func (b *Bucket) Allow(now int) bool {
	b.milli = min(size*1000, b.milli+(now-b.last)*rate)
	b.last = now // the refill is calculated here, no timer is needed
	enough := b.milli >= 1000
	if enough {
		b.milli -= 1000
	}
	return enough
}

func (g *Gcra) Allow(now int) bool {
	if g.paidUntil-now > (size-1)*step {
		return false // too far ahead of the clock
	}
	g.paidUntil = max(g.paidUntil, now) + step
	return true
}

func main() {
	bucket := &Bucket{milli: size * 1000}
	limiters := []func(int) bool{new(Fixed).Allow, bucket.Allow, new(Gcra).Allow}
	var total [3]int
	for _, t := range [][2]int{{0, 1}, {3900, 8}, {4000, 8}, {5000, 2}, {6000, 2}, {7000, 2}} {
		var ok [3]int
		for i, allow := range limiters {
			for range t[1] {
				if allow(t[0]) {
					ok[i]++
					total[i]++
				}
			}
		}
		fmt.Printf("%d ms, %d sent: fixed %d, bucket %d, gcra %d, next token in %d ms\n",
			t[0], t[1], ok[0], ok[1], ok[2], max(0, 1000-bucket.milli)/rate)
	}
	fmt.Printf("allowed of 23: fixed %d, bucket %d, gcra %d\n", total[0], total[1], total[2])
}
```

```js
const WINDOW = 4000, LIMIT = 8;    // fixed window: 8 per 4 s
const SIZE = 4, RATE = 2;          // 2 per second = 2 thousandths per ms
const STEP = 1000 / RATE;          // GCRA: one request "costs" 500 ms

class Fixed {
  window = 0; count = 0;
  allow(now) {
    const w = Math.floor(now / WINDOW);
    if (w !== this.window) { this.window = w; this.count = 0; }
    if (this.count === LIMIT) return false;
    this.count++;
    return true;
  }
}
class Bucket {
  milli = SIZE * 1000; last = 0;
  allow(now) {
    this.milli = Math.min(SIZE * 1000, this.milli + (now - this.last) * RATE);
    this.last = now;               // the refill is calculated here, no timer is needed
    if (this.milli < 1000) return false;
    this.milli -= 1000;
    return true;
  }
  wait() { return Math.max(0, 1000 - this.milli) / RATE; }
}
class Gcra {
  paidUntil = 0;
  allow(now) {
    if (this.paidUntil - now > (SIZE - 1) * STEP) return false; // too far ahead of the clock
    this.paidUntil = Math.max(this.paidUntil, now) + STEP;
    return true;
  }
}

const limiters = [new Fixed(), new Bucket(), new Gcra()], total = [0, 0, 0];
for (const [now, sent] of [[0, 1], [3900, 8], [4000, 8], [5000, 2], [6000, 2], [7000, 2]]) {
  const ok = limiters.map((l) => {
    let n = 0;
    for (let i = 0; i < sent; i++) if (l.allow(now)) n++;
    return n;
  });
  ok.forEach((n, i) => { total[i] += n; });
  console.log(`${now} ms, ${sent} sent: fixed ${ok[0]}, bucket ${ok[1]}, gcra ${ok[2]}, ` +
    `next token in ${limiters[1].wait()} ms`);
}
console.log(`allowed of 23: fixed ${total[0]}, bucket ${total[1]}, gcra ${total[2]}`);
```

```output
0 ms, 1 sent: fixed 1, bucket 1, gcra 1, next token in 0 ms
3900 ms, 8 sent: fixed 7, bucket 4, gcra 4, next token in 500 ms
4000 ms, 8 sent: fixed 8, bucket 0, gcra 0, next token in 400 ms
5000 ms, 2 sent: fixed 0, bucket 2, gcra 2, next token in 400 ms
6000 ms, 2 sent: fixed 0, bucket 2, gcra 2, next token in 400 ms
7000 ms, 2 sent: fixed 0, bucket 2, gcra 2, next token in 400 ms
allowed of 23: fixed 16, bucket 11, gcra 11
```

**What differs between the languages.** `allow` reads and then writes, so with several threads it needs a lock in Python, Java, C++ and Go. In Node one process is safe, because no `await` stands between the two steps. In real Go code, use the token bucket in `golang.org/x/time/rate`. Inside one process, use a clock that never jumps back, such as `time.monotonic()` in Python. Such a clock cannot be compared between machines. With a shared store, take the time from the store, for example with the Redis command `TIME`.

## What goes wrong
- **Each server counts alone.** With 5 servers and a limit of 100 each, a caller can get 500. Use a shared store such as Redis, or give each server a part of the limit.
- **Read, calculate, write in three steps.** Two gateways both read "1 token left" and both allow. This is a [[race-condition]]. In Redis, put all steps into one Lua script.
- **The wrong key.** An office with 300 people has one public address because of [[nat]]. A limit per IP blocks them all. Prefer the user or API key.
- **The limiter takes the service down.** Redis hangs, and every request waits for it. Set a [[timeout]] of about 10 to 20 ms and decide in advance: *fail open* (allow) for normal pages, *fail closed* (refuse) for login codes.
- **Clients retry at once.** Refused clients that call again immediately make more traffic than before. Send `Retry-After`, and use [[retry-backoff]] on the client side.

| Choose | When |
|---|---|
| Token bucket | Default for APIs: short bursts are fine, the average is limited |
| Sliding window counter | The contract says "at most N per minute", and small errors are fine |
| Sliding log | The limit is small and must be exact, such as 5 login codes per hour |
| Leaky bucket as a queue | The receiver needs an even flow |

## One level deeper
**GCRA: a bucket in one number.** The generic cell rate algorithm stores a time, here called `paid_until`. Each request moves it forward by one step (500 ms). The check before a request allows at most size - 1 steps (1.5 seconds) ahead of the real clock. An accepted request then adds its own step. So 2 seconds ahead is the maximum, and it means the same as an empty bucket. One number is easy to update atomically, for example with [[compare-and-swap]].

**nginx** documents its `limit_req` as a leaky bucket. The default `burst` is 0, so with `rate=10r/s` a second request within 100 ms is refused. With `burst=20` the extra requests wait in a queue. With `nodelay` they pass at once, but their places become free only at the given rate. A refusal has the status 503 by default, so set `limit_req_status 429`.

**Hot callers.** The largest customer is also the busiest key in Redis. Gateways can fetch tokens in blocks of 50, or remember a refusal locally until the wait is over.

**The subtle point: a rate is not a load.** Ten requests per second are nothing if each takes 5 ms, and a disaster if each takes 30 seconds. By [[littles-law]], the second case means 300 requests in progress. So add a limit on *concurrent* requests, or let expensive calls cost more. And even when every caller respects the limit, all of them together can be too much. A rate limiter asks "is this caller fair?". [[load-shedding|Load shedding]] asks "can I still do this work?". You need both.

## Check yourself
? What do the size and the refill rate of a token bucket control?
! The size controls the largest burst. The rate controls the average over a long time. Size 100 with 10 per second allows 100 requests at once, and then 10 per second.

? How many requests can pass in the first 60 seconds with size 20 and a refill of 1 per second?
! About 80: the 20 tokens at the start and 60 refilled ones. If the contract says "at most 60 in any minute", you need a smaller bucket with a lower rate, or a sliding log.

? You have 8 gateways and one Redis. After a deployment, some callers get a little more than their limit, but only under heavy load. What do you check?
! Whether the update is atomic. A `GET` followed by a `SET` lets two gateways spend the same token, and this happens mostly under load. Move the logic into one Lua script. Also check if the limiter fails open when Redis is slow.

? No caller is over the limit, but the service is overloaded. How can that be?
! The limits are per caller. Their sum can be larger than the capacity, or the requests are more expensive than usual. Add a limit on concurrent requests, and load shedding.
