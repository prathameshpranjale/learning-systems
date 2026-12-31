short: Give each dependency its own small, fixed share of threads, connections or permits. When one dependency becomes slow, it can fill only its own share, and the rest of the service keeps working.
lessons: microservices/3, distributed-systems/15, microservices/10
---
## In plain words
A ship is divided into sections by strong walls, called bulkheads. If a rock makes a hole, one section fills with water. The walls keep the water there, and the ship stays afloat. Without walls, the same small hole would sink it.

In a service, the water is waiting calls. A **bulkhead** is a fixed limit on how many calls to one dependency may run at the same time. If that dependency hangs, its few places fill up, and further calls to it are refused at once. All other work still has its own places. The failure does not get smaller, but it stays in one section.

## Why it exists
A server has shared resources: a [[thread-pool]], a [[connection-pool]], memory. Sharing is efficient while everything is fast. But sharing also means that every part can take everything.

Take a product page that calls Stock, Prices and Reviews. Nobody needs reviews to buy something. One day Reviews needs 10 seconds per call instead of 25 milliseconds. Each such call keeps a thread. The calls arrive faster than they finish, so after a few seconds *all* threads wait for Reviews. Now Stock and Prices cannot be called either. The least important dependency has stopped the most important page.

Notice that nothing is broken in Stock or Prices, and the CPU is almost idle. The service has only run out of places to wait.

## How it works
```graph
node Requests 0 0.5 user
node 10 places 1 0 queue
node 190 places 1 1 queue
node Reviews 2 0
node Stock and Prices 2 1
Requests -> 10 places
Requests -> 190 places
10 places -> Reviews: slow
190 places -> Stock and Prices: still fast
```

1. Each dependency gets a counter with a maximum, for example 10 for Reviews.
2. Before a call, the code tries to take a place. If one is free, the counter goes up and the call starts.
3. If no place is free, the call is refused **immediately**, or after a very short wait. The caller shows the page without reviews.
4. When the call ends, the place is given back. This must also happen after an error, so it belongs in `finally`, `defer` or a destructor.

One pool for all, and then the same number of threads with a bulkhead. `R` is a thread that waits for Reviews:

```cells
Shared pool: *R, *R, *R, *R, *R, *R, *R, *R, *R, *R
Reviews, at most 4: *R, *R, *R, *R
Other work: free, free, free, free, free, free
```

### Two ways to build it
- **A semaphore**: a counter of permits. The call runs in the caller's own thread. It is cheap, but the caller is stuck for as long as the call takes. You still need a [[timeout]].
- **A separate thread pool** with a small, bounded queue. The caller hands the work over and can stop waiting at any time. It costs more threads and a switch between threads for each call, and data tied to the thread, such as a trace ID, must be passed on by hand.

## Worked example
The service has 200 threads. Threads in use = calls per second × seconds per call. This is [[littles-law|Little's law]].

| Dependency | Calls per second | Normal time | Threads, normal | Threads, Reviews at 10 s |
|---|---|---|---|---|
| Stock | 60 | 50 ms | 3 | 3 |
| Prices | 100 | 20 ms | 2 | 2 |
| Reviews | 80 | 25 ms | 2 | **800** |

800 is far more than 200. Of the 200 threads, 5 are busy with Stock and Prices, so 195 are left. Reviews takes 80 new threads each second and gives none back in the first 10 seconds. After 195 / 80 = **about 2.4 seconds** the whole service stands still.

Now a bulkhead of 10 for Reviews. The 10 places fill in 10 / 80 = 0.125 seconds. After that, only 10 calls finish every 10 seconds, so about 1 call per second gets in and 79 are refused at once. The other 190 threads are free for Stock and Prices, which need 5.

**Is 10 the right number?** The normal need is 2. With 10 places and 25 ms per call, up to 10 / 0.025 = 400 calls per second fit. That is five times the normal traffic, so healthy peaks pass, and a fault costs at most 5% of the threads.

## In code
A simulation in ticks, without real threads, so that the result is always the same. In each tick, 1 Reviews call and 2 Checkout calls arrive. A healthy call holds its place for 2 ticks, a slow Reviews call for 40. First both share 10 places, then Reviews gets 4 and Checkout 6.

```python
class Bulkhead:
    def __init__(self, places):
        self.free = places

    def try_enter(self):
        if self.free == 0:
            return False                     # refuse at once, never wait
        self.free -= 1
        return True

    def leave(self):
        self.free += 1

def simulate(name, reviews, checkout, slow):
    running = []                             # (tick when the call ends, its bulkhead)
    refused_reviews = refused_checkout = 0
    for tick in range(200):
        for end, room in running:
            if end == tick:
                room.leave()
        running = [r for r in running if r[0] > tick]
        if reviews.try_enter():
            running.append((tick + (40 if slow else 2), reviews))
        else:
            refused_reviews += 1
        for _ in range(2):
            if checkout.try_enter():
                running.append((tick + 2, checkout))
            else:
                refused_checkout += 1
    print(f"{name}: refused reviews {refused_reviews}/200, checkout {refused_checkout}/400")

for slow in (False, True):
    state = "slow   " if slow else "healthy"
    shared = Bulkhead(10)
    simulate(f"{state} shared 10     ", shared, shared, slow)
    simulate(f"{state} separate 4 + 6", Bulkhead(4), Bulkhead(6), slow)
```

```java
import java.util.ArrayList;
import java.util.List;

public class Main {
    static class Bulkhead {
        int free;
        Bulkhead(int places) { free = places; }

        boolean tryEnter() {
            if (free == 0) return false;     // refuse at once, never wait
            free--;
            return true;
        }
        void leave() { free++; }
    }

    record Call(int end, Bulkhead room) {}

    static void simulate(String name, Bulkhead reviews, Bulkhead checkout, boolean slow) {
        List<Call> running = new ArrayList<>();
        int refusedReviews = 0, refusedCheckout = 0;
        for (int tick = 0; tick < 200; tick++) {
            final int now = tick;
            for (Call c : running) if (c.end() == now) c.room().leave();
            running.removeIf(c -> c.end() == now);
            if (reviews.tryEnter()) running.add(new Call(now + (slow ? 40 : 2), reviews));
            else refusedReviews++;
            for (int i = 0; i < 2; i++) {
                if (checkout.tryEnter()) running.add(new Call(now + 2, checkout));
                else refusedCheckout++;
            }
        }
        System.out.printf("%s: refused reviews %d/200, checkout %d/400%n",
                name, refusedReviews, refusedCheckout);
    }

    public static void main(String[] args) {
        for (boolean slow : new boolean[] {false, true}) {
            String state = slow ? "slow   " : "healthy";
            var shared = new Bulkhead(10);
            simulate(state + " shared 10     ", shared, shared, slow);
            simulate(state + " separate 4 + 6", new Bulkhead(4), new Bulkhead(6), slow);
        }
    }
}
```

```cpp
#include <iostream>
#include <string>
#include <vector>

class Bulkhead {
    int free;
public:
    explicit Bulkhead(int places) : free(places) {}
    bool try_enter() {
        if (free == 0) return false;         // refuse at once, never wait
        free--;
        return true;
    }
    void leave() { free++; }
};

struct Call { int end; Bulkhead* room; };

void simulate(const std::string& name, Bulkhead& reviews, Bulkhead& checkout, bool slow) {
    std::vector<Call> running;
    int refused_reviews = 0, refused_checkout = 0;
    for (int tick = 0; tick < 200; tick++) {
        std::erase_if(running, [tick](const Call& c) {
            if (c.end != tick) return false;
            c.room->leave();
            return true;
        });
        if (reviews.try_enter()) running.push_back({tick + (slow ? 40 : 2), &reviews});
        else refused_reviews++;
        for (int i = 0; i < 2; i++) {
            if (checkout.try_enter()) running.push_back({tick + 2, &checkout});
            else refused_checkout++;
        }
    }
    std::cout << name << ": refused reviews " << refused_reviews << "/200, checkout "
              << refused_checkout << "/400\n";
}

int main() {
    for (bool slow : {false, true}) {
        const std::string state = slow ? "slow   " : "healthy";
        Bulkhead shared(10), four(4), six(6);
        simulate(state + " shared 10     ", shared, shared, slow);
        simulate(state + " separate 4 + 6", four, six, slow);
    }
}
```

```go
package main

import "fmt"

// A buffered channel is the usual bulkhead in Go: its capacity is the number of places.
type Bulkhead chan struct{}

func (b Bulkhead) TryEnter() bool {
	select {
	case b <- struct{}{}:
		return true
	default:
		return false // refuse at once, never wait
	}
}

func (b Bulkhead) Leave() { <-b }

func simulate(name string, reviews, checkout Bulkhead, slowTicks int) {
	ends := map[int][]Bulkhead{} // tick -> bulkheads of the calls that end then
	refusedReviews, refusedCheckout := 0, 0
	for tick := range 200 {
		for _, room := range ends[tick] {
			room.Leave()
		}
		if reviews.TryEnter() {
			ends[tick+slowTicks] = append(ends[tick+slowTicks], reviews)
		} else {
			refusedReviews++
		}
		for range 2 {
			if checkout.TryEnter() {
				ends[tick+2] = append(ends[tick+2], checkout)
			} else {
				refusedCheckout++
			}
		}
	}
	fmt.Printf("%s: refused reviews %d/200, checkout %d/400\n",
		name, refusedReviews, refusedCheckout)
}

func main() {
	for i, state := range []string{"healthy", "slow   "} {
		ticks, shared := []int{2, 40}[i], make(Bulkhead, 10)
		simulate(state+" shared 10     ", shared, shared, ticks)
		simulate(state+" separate 4 + 6", make(Bulkhead, 4), make(Bulkhead, 6), ticks)
	}
}
```

```js
class Bulkhead {
  constructor(places) { this.free = places; }

  tryEnter() {
    if (this.free === 0) return false;       // refuse at once, never wait
    this.free--;
    return true;
  }
  leave() { this.free++; }
}

function simulate(name, reviews, checkout, slow) {
  let running = [];                          // { end: tick when the call ends, room }
  let refusedReviews = 0, refusedCheckout = 0;
  for (let tick = 0; tick < 200; tick++) {
    for (const c of running) if (c.end === tick) c.room.leave();
    running = running.filter(c => c.end > tick);
    if (reviews.tryEnter()) running.push({ end: tick + (slow ? 40 : 2), room: reviews });
    else refusedReviews++;
    for (let i = 0; i < 2; i++) {
      if (checkout.tryEnter()) running.push({ end: tick + 2, room: checkout });
      else refusedCheckout++;
    }
  }
  console.log(`${name}: refused reviews ${refusedReviews}/200, checkout ${refusedCheckout}/400`);
}

for (const slow of [false, true]) {
  const state = slow ? 'slow   ' : 'healthy';
  const shared = new Bulkhead(10);
  simulate(`${state} shared 10     `, shared, shared, slow);
  simulate(`${state} separate 4 + 6`, new Bulkhead(4), new Bulkhead(6), slow);
}
```

```output
healthy shared 10     : refused reviews 0/200, checkout 0/400
healthy separate 4 + 6: refused reviews 0/200, checkout 0/400
slow    shared 10     : refused reviews 150/200, checkout 386/400
slow    separate 4 + 6: refused reviews 180/200, checkout 0/400
```

In the shared pool, a slow Reviews service causes the refusal of 386 of 400 checkouts, although Checkout itself is healthy. With separate places, Checkout loses nothing. Reviews gets a few more refusals than before. That is the price, and it is paid by the part that is ill.

**What differs between the languages.** With real threads you would use the ready-made semaphore, but be careful: its normal `acquire` *waits*. To refuse at once, use `acquire(blocking=False)` on `threading.BoundedSemaphore` in Python, `tryAcquire()` on `Semaphore` in Java, and `try_acquire()` on `std::counting_semaphore` in C++20. `asyncio.Semaphore` has no such call, so ask `locked()` first. Go needs nothing new: a buffered channel counts by itself. Node has one main thread, so nothing blocks, but a thousand waiting calls still use memory and sockets. There a plain counter like the one above is enough.

## What goes wrong
- **The limit has a long queue in front of it.** 10 threads with an unlimited queue refuse nobody. The calls wait in the queue, and memory grows. Keep the queue short or leave it out.
- **The walls end one level lower.** Two thread pools share one database connection pool. A slow report takes all connections, and both pools wait. Follow the call down and separate every resource that can run out.
- **A place is never given back.** An error skips the release. After ten such errors the bulkhead is full for ever, although the dependency is healthy. Release in `finally`.
- **The limit is too tight.** It was set to the average need. Each normal peak is now refused. Calculate with the peak rate and the slow calls (p99), and watch the number of refusals.
- **Too many small pools.** 30 pools of 10 threads each are 300 threads, mostly idle. Separate by importance first: critical work, and everything else.

## One level deeper
**Resilience4j** in Java offers both kinds. Its semaphore version allows 25 parallel calls by default and does not wait for a free place. Its thread pool version has a queue of 100 by default, which is long for a user who waits.

**Virtual threads make bulkheads more important, not less.** In Java 21 and later you can have a million waiting threads, so the thread pool no longer limits anything by accident. The pressure moves to the next scarce thing: database connections, memory, or the slow service itself. An explicit semaphore replaces the limit that you lost.

**Envoy** does this outside your code. It limits the connections and the parallel requests per target cluster, 1,024 each by default. It calls them "circuit breakers", but they count calls in progress and not errors.

**Bulkheads exist at every size.** A [[cgroup]] limits the memory of one container. A *cell* is a full copy of a system for a part of the customers, so a bad release hurts only this part.

**The subtle point is the price.** Separate pools waste capacity: a free place for Reviews cannot help Checkout in a peak. You exchange some efficiency for a smaller area of damage. A bulkhead also does not notice that a dependency is dead. Its few places keep trying. A [[circuit-breaker]] adds this memory, and the timeout frees the places. The three belong together.

## Check yourself
? What does a bulkhead limit?
! The number of calls to one dependency that are in progress at the same time. It does not limit calls per second. That is [[rate-limiting]].

? A dependency gets 50 calls per second and normally answers in 100 ms. What limit do you choose?
! The normal need is 50 × 0.1 = 5. Add room for peaks and slower calls, for example 15. Then check that losing 15 threads does not hurt the rest of the service.

? You use virtual threads. Do you still need bulkheads?
! Yes. Threads are cheap now, but database connections, memory and the capacity of the other service are not. Without a limit, thousands of calls would wait for the same slow target. Use a semaphore.

? Reviews is slow. Checkout has its own thread pool, but it hangs too. Why?
! They probably still share something: a database connection pool, a limit of the HTTP client, a lock, or a server behind both. Look at what the checkout threads are waiting for in a thread dump, then separate that resource too.
