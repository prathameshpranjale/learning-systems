short: A cache stampede happens when a popular entry disappears and many requests miss at the same moment. All of them start the same expensive work, and the database can fall over. The cure is to let one request do the work.
lessons: caching/7, caching/9, system-design/2
---
## In plain words
An office has one coffee machine, and somebody always keeps the pot full. One morning the pot is empty. Thirty people see this in the same minute, and each of them starts to make a new pot. There is one kitchen, so they stand in each other's way, and nobody gets coffee for half an hour. One person could have done it while the others waited two minutes.

A **cache stampede** is the same thing in software: a popular entry is gone, many requests miss together, and every one of them computes the same value again. Other names are **thundering herd** and **dogpile**.

## Why it exists
With [[cache-aside]], each request decides alone: "the key is not there, so I load it". For one request this is right. But the load takes time, and until it finishes, the key is still missing. Every request that arrives in this time makes the same decision.

The size of the problem follows from two numbers:

> Extra queries = requests per second for this key × time to rebuild it in seconds.

The average hit ratio does not appear in this formula. A cache with 99.9% hits can still have a stampede, because the few misses all come in the same moment.

An entry can disappear for several reasons: its TTL ended, a write deleted it, the cache was full and evicted it, or the cache server restarted.

## How it works
```seq
Request 1 -> Cache: GET home, a miss
Request 2 -> Cache: GET home, a miss
Request 1 -> Database: the slow query
Request 3 -> Cache: GET home, a miss
Request 2 -> Database: the same slow query
Request 3 -> Database: the same slow query
note: The value exists only after the first query ends
Request 1 -> Cache: SET home
```

It can also feed itself. Many equal queries make the database slower. A slower rebuild leaves the key missing for longer. So even more requests miss. If this circle does not stop when the traffic is normal again, you have a [[metastable-failure]].

### Four defences
1. **Single flight.** Inside one process, requests for the same key share one running load. The first is the **leader** and does the work. The others wait for its result.
2. **A lock for all servers.** The leader takes a short lock in Redis, for example `SET lock:home 7f3a NX PX 5000`. `NX` means "only if the key does not exist", so exactly one server succeeds. `PX 5000` lets the lock expire after 5,000 ms, or a crashed leader blocks the key for ever. `7f3a` is a random token that says whose lock it is. The other servers wait a few milliseconds and look into the cache again.
3. **Serve the old value.** The entry has a *soft* end ("please refresh") and a later *hard* end ("do not use"). Between the two, one request refreshes, and all others get the old value at once.
4. **Refresh early.** A job or a random request renews the entry before it ends, so nobody sees a miss.

## Worked example
The home page of a news site gets 1,200 requests per second. The query behind it takes 250 ms. The TTL is 60 seconds. The database can run 40 queries at the same time.

- Requests in one TTL: 1,200 × 60 = 72,000.
- Misses after each expiry: 1,200 × 0.25 = **300**.
- Hit ratio: 1 - 300 / 72,000 = 99.6%. The graph looks perfect.
- The database runs 40 of the 300 at a time. That makes 8 rounds of 250 ms, so **2 seconds** of work.

After 250 ms the first query stores the value, and new requests hit again. But the 300 queries are already in the queue. For two seconds, every other query of the site, such as a login, waits behind them. So a stampede on one page shows up as slowness on *other* pages.

| Defence | Queries per expiry, with 12 servers | Who waits? |
|---|---|---|
| None | 300 | All 300, up to 2 s |
| Single flight, one process per server | At most 12 | All 300, up to 250 ms |
| Single flight plus a shared lock | 1 | All 300, a little over 250 ms at most |
| Shared lock plus the old value | 1 | Nobody, if the refresh runs in the background |

## In code
50 callers ask for the same missing key. In the first run, all callers look into the cache before the first load ends, as in a real stampede. In the second run they use single flight. The program forces the worst case: a load finishes only when all 50 callers have arrived. So the counts are the same on every run. In a real program, `load` also stores the value in the cache.

```python
import threading
from concurrent.futures import Future

N = 50

class SingleFlight:
    def __init__(self):
        self.lock, self.calls, self.joined = threading.Lock(), {}, 0
        self.all_here = threading.Event()   # only for the demonstration

    def do(self, key, load):
        with self.lock:                     # look and register in one step
            call = self.calls.get(key)
            leader = call is None
            if leader:
                call = self.calls[key] = Future()
            self.joined += 1
            if self.joined == N:
                self.all_here.set()
        if leader:
            try:
                call.set_result(load())
            except Exception as error:
                call.set_exception(error)   # everybody gets the error
            finally:
                with self.lock:
                    del self.calls[key]     # the next miss starts a new load
        return call.result()                # the others wait here

def run(name, caller):
    results = []                            # append is safe between threads
    threads = [threading.Thread(target=lambda: results.append(caller())) for _ in range(N)]
    for t in threads: t.start()
    for t in threads: t.join()
    print(f"{name}: {len(loads)} queries, {results.count('page')} answers")

loads = []
barrier = threading.Barrier(N)

def plain():
    barrier.wait()                          # everybody has seen the miss
    loads.append(1)
    return "page"

run("no defence", plain)

loads.clear()
flight = SingleFlight()

def slow_load():
    flight.all_here.wait()                  # a slow query: all others arrive meanwhile
    loads.append(1)
    return "page"

run("single flight", lambda: flight.do("home", slow_load))
```

```java
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;

public class Main {
    static final int N = 50;
    static final AtomicInteger loads = new AtomicInteger();
    static final CountDownLatch allHere = new CountDownLatch(N);     // only for the demonstration
    static final ConcurrentHashMap<String, CompletableFuture<String>> calls =
        new ConcurrentHashMap<>();

    static String singleFlight(String key, Supplier<String> load) {
        var mine = new CompletableFuture<String>();
        var running = calls.putIfAbsent(key, mine);  // look and register in one step
        allHere.countDown();
        if (running != null) return running.join();  // the others wait here
        try {
            mine.complete(load.get());
        } catch (RuntimeException e) {
            mine.completeExceptionally(e);           // everybody gets the error
        } finally {
            calls.remove(key, mine);                 // the next miss starts a new load
        }
        return mine.join();
    }
    static void await(CountDownLatch latch) {
        try { latch.await(); } catch (InterruptedException e) { throw new RuntimeException(e); }
    }
    static void run(String name, Supplier<String> caller) throws InterruptedException {
        var answers = new AtomicInteger();
        var threads = new Thread[N];
        for (int i = 0; i < N; i++)
            threads[i] = Thread.ofPlatform().start(() -> {
                if (caller.get().equals("page")) answers.incrementAndGet();
            });
        for (Thread t : threads) t.join();
        System.out.println(name + ": " + loads.getAndSet(0) + " queries, " + answers + " answers");
    }
    public static void main(String[] args) throws InterruptedException {
        var allMissed = new CountDownLatch(N);
        run("no defence", () -> {
            allMissed.countDown();
            await(allMissed);                        // everybody has seen the miss
            loads.incrementAndGet();
            return "page";
        });
        run("single flight", () -> singleFlight("home", () -> {
            await(allHere);                          // a slow query: all others arrive meanwhile
            loads.incrementAndGet();
            return "page";
        }));
    }
}
```

```cpp
#include <atomic>
#include <functional>
#include <future>
#include <iostream>
#include <latch>
#include <map>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

constexpr int N = 50;
std::atomic<int> loads{0};
std::latch all_missed(N), all_here(N);      // only for the demonstration
std::mutex m;
std::map<std::string, std::shared_future<std::string>> calls;

std::string single_flight(const std::string& key, const std::function<std::string()>& load) {
    std::promise<std::string> mine;
    std::shared_future<std::string> result;
    bool leader = false;
    {
        std::lock_guard lock(m);            // look and register in one step
        auto it = calls.find(key);
        leader = it == calls.end();
        result = leader ? (calls[key] = mine.get_future().share()) : it->second;
    }
    all_here.count_down();
    if (leader) {
        try { mine.set_value(load()); }
        catch (...) { mine.set_exception(std::current_exception()); }
        std::lock_guard lock(m);
        calls.erase(key);                   // the next miss starts a new load
    }
    return result.get();                    // the others wait here
}

void run(const std::string& name, const std::function<std::string()>& caller) {
    std::atomic<int> answers{0};
    std::vector<std::jthread> threads;
    for (int i = 0; i < N; i++)
        threads.emplace_back([&] { if (caller() == "page") answers++; });
    threads.clear();                        // joins all threads
    std::cout << name << ": " << loads.exchange(0) << " queries, " << answers << " answers\n";
}

int main() {
    run("no defence", [] {
        all_missed.arrive_and_wait();       // everybody has seen the miss
        loads++;
        return std::string("page");
    });
    auto slow_load = [] { all_here.wait(); loads++; return std::string("page"); };
    run("single flight", [&] { return single_flight("home", slow_load); });
}
```

```go
package main

import (
	"fmt"
	"sync"
	"sync/atomic"
)

const N = 50

var (
	loads   atomic.Int64
	mu      sync.Mutex
	calls   = map[string]func() string{}
	allHere sync.WaitGroup // only for the demonstration
)

func singleFlight(key string, load func() string) string {
	mu.Lock() // look and register in one step
	call, running := calls[key]
	if !running {
		call = sync.OnceValue(load) // runs load once, all callers get its result
		calls[key] = call
	}
	mu.Unlock()
	allHere.Done()
	if !running {
		defer func() { // runs even if load panics
			mu.Lock()
			delete(calls, key) // the next miss starts a new load
			mu.Unlock()
		}()
	}
	return call() // the first call runs load, the others wait here
}

func run(name string, caller func() string) {
	var wg sync.WaitGroup
	answers := make(chan string, N)
	for i := 0; i < N; i++ {
		wg.Add(1)
		go func() { defer wg.Done(); answers <- caller() }()
	}
	wg.Wait()
	fmt.Printf("%s: %d queries, %d answers\n", name, loads.Swap(0), len(answers))
}

func main() {
	var allMissed sync.WaitGroup
	allMissed.Add(N)
	allHere.Add(N)
	page := func() string { loads.Add(1); return "page" }
	run("no defence", func() string { allMissed.Done(); allMissed.Wait(); return page() })
	slowLoad := func() string { allHere.Wait(); return page() }
	run("single flight", func() string { return singleFlight("home", slowLoad) })
}
```

```js
const N = 50;
let loads = 0;
const calls = new Map();

// A promise that opens when it was called N times. Only for the demonstration.
function gate() {
  let count = 0, open;
  const opened = new Promise(resolve => { open = resolve; });
  return { arrive() { if (++count === N) open(); }, opened };
}

function singleFlight(key, load) {
  if (!calls.has(key)) {
    // no await between has() and set(), so nobody can come in between
    calls.set(key, load().finally(() => calls.delete(key))); // the next miss starts a new load
  }
  return calls.get(key);                  // everybody waits for the same promise
}

async function run(name, caller) {
  const results = await Promise.all(Array.from({ length: N }, () => caller()));
  const answers = results.filter(r => r === 'page').length;
  console.log(`${name}: ${loads} queries, ${answers} answers`);
  loads = 0;
}

async function main() {
  const allMissed = gate(), allHere = gate();
  await run('no defence', async () => {
    allMissed.arrive();
    await allMissed.opened;               // everybody has seen the miss
    loads++;
    return 'page';
  });
  const slowLoad = async () => { await allHere.opened; loads++; return 'page'; };
  await run('single flight', () => {
    const result = singleFlight('home', slowLoad);
    allHere.arrive();
    return result;
  });
}
main();
```

```output
no defence: 50 queries, 50 answers
single flight: 1 queries, 50 answers
```

**What differs between the languages.** The critical point is "look and register" in one step. Java has it in `putIfAbsent`. Python, C++ and Go need a [[mutex]]. Node.js needs no lock, because no other code runs between two lines without `await`. But one thread does not protect Node.js from the stampede itself: while one request waits for the database, the others run and miss too. For real projects, use Caffeine in Java and the package `golang.org/x/sync/singleflight` in Go.

## What goes wrong
- **The leader hangs.** Then all 300 requests hang with it. Give the load a [[timeout]], and give the waiting requests one too.
- **The lock has no expiry.** The leader's process is killed, and nobody ever refreshes the key again. Always set the lock with an expiry, and delete it only if it still holds your token. A small Lua script can compare and delete in one step. See [[lease-fencing]].
- **A write deletes a hot key.** Then no old value is left to serve. Mark the entry as "please refresh", or store the new value, but do not delete it.
- **The call is removed before the cache is filled.** A request that arrives in this gap misses again and starts a second load. Fill the cache first, then remove the call. A new leader should also look into the cache once more before it loads, because it may have missed just before the cache was filled.

| Choose | When |
|---|---|
| Single flight | Always. It is cheap and local |
| Lock plus old value | The rebuild is expensive and many servers run |
| Refresh by a job | A short, known list of hot keys |

## One level deeper
Caches that you use already contain these defences, but you must often switch them on. In nginx, `proxy_cache_lock` is off by default. With `on`, one request fills an entry and the others wait, and `proxy_cache_use_stale updating`, which serves the old copy meanwhile. HTTP has the same idea as `stale-while-revalidate`. See [[http-cache]].

A method without any lock is **early refresh by chance**, known as XFetch. Each request computes `now - delta × ln(random)`, where `delta` is the time of a rebuild and `random` lies between 0 and 1. If the result is later than the expiry, this request refreshes. One second before the end, with `delta` = 0.25 s, the chance is e^-4, about 1.8%. With 1,200 requests per second that is enough, and the refresh usually starts more than one second early. A few requests can decide this at the same time, because nobody coordinates them. That is a few queries, not 300. For a rarely used key it usually does not start at all, and there a normal miss does no harm.

Do not mix up two problems. In a stampede, *one* key is missing and many requests want it. In a cache avalanche, *many* keys are missing together. Single flight does not help there, because all queries are different. A [[hot-key]] is a third case: the key is present, and the cache node itself is too busy.

The subtle point is what single flight means for freshness. A request that arrives *after* a write can join a load that started *before* the write. It then gets the old value. If a user must see their own change, that read must not join an older load.

## Check yourself
? What is a cache stampede?
! A popular entry disappears, and many requests miss at the same time. Each one starts the same expensive load, so the database gets many copies of one query.

? A key gets 500 requests per second and takes 2 seconds to rebuild. How many queries start after it expires?
! About 500 × 2 = 1,000, if nothing stops them. In practice it can be more, because the many queries make the rebuild slower.

? You add single flight in the application. 30 servers run. How many queries can still start together?
! At most one per process, so 30 with one process per server. If this is too much, add a shared lock in Redis, or serve the old value while one server refreshes.

? Every 5 minutes all pages of a site are slow for 2 seconds, but the hit ratio is 99.5%. What do you check?
! Look for a popular key with a TTL of 5 minutes and an expensive query. In the database log, search for many copies of the same query that start together. The hit ratio hides them, because it is an average.
