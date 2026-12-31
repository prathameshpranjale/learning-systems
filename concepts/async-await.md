short: async marks a function that can pause. await pauses it until a result is there and lets other work use the thread. You write waiting code from top to bottom, without callbacks and without blocking a thread.
lessons: concurrency/13, python/12, concurrency/12, java/13
---
## In plain words
You order food at a counter and get a small buzzer. The buzzer is not the food. It is a promise that the food will come. You can order at a second counter too and get a second buzzer. When you have nothing else to do, you sit down until the buzzer rings. In the meantime the cook serves other people.

Calling an **async function** gives you such a buzzer: an object that stands for a result which may not exist yet. It is called a **promise**, **future** or **task**. (In Python you get it only when you start the function as a task.) The word `await` means "pause this function until the result is there, and let others use the thread".

## Why it exists
An [[event-loop]] needs code that never blocks. The first solution was the callback: "start this query, and call this function with the answer". Three queries that depend on each other look like this:

```js
getUser(id, (err, user) => {
  if (err) return fail(err);
  getOrders(user, (err, orders) => {
    if (err) return fail(err);
    getInvoice(orders[0], (err, invoice) => { /* and so on */ });
  });
});
```

The order of the steps is hidden in the nesting. Each level needs its own error check. A loop or a `try` around all three is not possible.

With `await` the same work is three normal lines in one `try` block. The thread is still free during each wait. The computer does the same as before, but the human can read it.

## How it works
Two parts work together. The [[coroutine]] can pause and keep its variables. The future connects the pause with the event that ends it.

```seq
Loop -> Function: run the first step
Function -> Socket: send a query
Function -> Future: await, "wake me"
Function --> Loop: paused, the thread is free
note: The loop runs other tasks
Socket -> Loop: the answer has arrived
Loop -> Future: set the result
Future -> Loop: put the function into the ready queue
Loop -> Function: continue after the await
```

1. The function runs like any other until it reaches an `await`.
2. If the result is already there, Python continues at once. JavaScript always takes a short trip through its queue first.
3. If not, the function stores its position in the frame, writes itself into the waiting list of the future, and returns control to the loop.
4. When the event happens, the loop puts the result or an error into the future. All who wait become ready.
5. The loop resumes the function. `await` gives the result as its value, or **raises the error** at this line. So `try` works as usual.

### Start and wait are two actions
`await f()` starts `f` and waits at once. If you want two calls at the same time, start both first, then wait for both. In Python, `create_task` or a `TaskGroup` starts them. In JavaScript the call itself starts the work.

## Worked example
A page needs five calls. The invoice needs the orders. Everything needs the login.

| Call | Needs | Time |
|---|---|---|
| login | | 40 ms |
| profile | login | 60 ms |
| orders | login | 90 ms |
| invoice | orders | 50 ms |
| news | login | 120 ms |

**One `await` after another:** `40 + 60 + 90 + 50 + 120 = 360 ms`.

**All that is possible together:** after the login, three things start at the same time.

```timeline
unit ms
login: 0-40 login
profile: 40-100 profile
orders, invoice: 40-130 orders; 130-180 invoice
news: 40-160 news
```

The page is ready after `40 + max(60, 90 + 50, 120) = 180 ms`. That is half of the time, and the CPU did not work more. The longest chain of calls that need each other is the **critical path**. Here it is login, orders, invoice. If news becomes faster, the page does not. If orders becomes 20 ms faster, the page also becomes 20 ms faster, but no more, because then news is just as long: `40 + 120 = 160`.

## In code
The program asks for the temperature of three cities, first one by one, then together. It counts how many requests are on the way at the same time. The third part shows that an error arrives at the `await`. The network is simulated. Go has no `async`, so a goroutine and a channel do the job of a future. In Go and C++, "on the way" means started, but not yet awaited.

```python
import asyncio

DATA = {"Oslo": 3, "Rome": 19, "Cairo": 31}
flying = peak = 0

async def fetch(city):
    global flying, peak
    flying += 1
    peak = max(peak, flying)
    await asyncio.sleep(0.01)               # stands for the network; others can run now
    flying -= 1
    if city not in DATA:
        raise LookupError(f"no data for {city}")
    return DATA[city]

async def main():
    global peak
    a = await fetch("Oslo")                 # the next line starts after this answer
    b = await fetch("Rome")
    c = await fetch("Cairo")
    print(f"one by one: sum {a + b + c}, at most {peak} on the way")

    peak = 0
    tasks = [asyncio.create_task(fetch(city)) for city in DATA]   # start all first
    total = sum([await t for t in tasks])                         # then wait
    print(f"together: sum {total}, at most {peak} on the way")

    try:
        await fetch("Atlantis")
    except LookupError as e:                # the error comes out of the await
        print("caught:", e.args[0])

asyncio.run(main())
```

```java
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

public class Main {
    static final Map<String, Integer> DATA = Map.of("Oslo", 3, "Rome", 19, "Cairo", 31);
    static final AtomicInteger flying = new AtomicInteger(), peak = new AtomicInteger();

    // The simulated answers come when all requests of this round are on the way.
    static int fetch(String city, CountDownLatch round) {
        peak.accumulateAndGet(flying.incrementAndGet(), Math::max);
        round.countDown();
        try { round.await(); } catch (InterruptedException e) { throw new CancellationException(); }
        flying.decrementAndGet();
        if (!DATA.containsKey(city)) throw new NoSuchElementException("no data for " + city);
        return DATA.get(city);
    }

    public static void main(String[] args) {
        var cities = List.of("Oslo", "Rome", "Cairo");
        try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
            int sum = 0;
            for (String city : cities)                       // start one, wait, start the next
                sum += CompletableFuture
                    .supplyAsync(() -> fetch(city, new CountDownLatch(1)), pool).join();
            System.out.println("one by one: sum " + sum + ", at most " + peak + " on the way");

            peak.set(0);
            var round = new CountDownLatch(3);
            var futures = cities.stream()                    // toList() starts all of them
                .map(c -> CompletableFuture.supplyAsync(() -> fetch(c, round), pool)).toList();
            sum = 0;
            for (var f : futures) sum += f.join();           // then wait
            System.out.println("together: sum " + sum + ", at most " + peak + " on the way");

            try {
                CompletableFuture
                    .supplyAsync(() -> fetch("Atlantis", new CountDownLatch(1)), pool).join();
            } catch (CompletionException e) {                // join() wraps the real error
                System.out.println("caught: " + e.getCause().getMessage());
            }
        }
    }
}
```

```cpp
#include <algorithm>
#include <future>
#include <iostream>
#include <map>
#include <stdexcept>
#include <string>
#include <vector>

const std::map<std::string, int> DATA{{"Oslo", 3}, {"Rome", 19}, {"Cairo", 31}};
int flying = 0, peak = 0;                       // only the main thread uses them

std::future<int> fetch(std::string city) {      // starts the work, returns the future
    peak = std::max(peak, ++flying);
    return std::async(std::launch::async, [city] {
        if (!DATA.count(city)) throw std::runtime_error("no data for " + city);
        return DATA.at(city);
    });
}

int await(std::future<int> f) {                 // blocks this thread until the result is there
    f.wait();
    --flying;
    return f.get();                             // gives the value or throws the error
}

int main() {
    int sum = 0;
    for (auto& [city, _] : DATA)
        sum += await(fetch(city));              // start one, wait, start the next
    std::cout << "one by one: sum " << sum << ", at most " << peak << " on the way\n";

    peak = sum = 0;
    std::vector<std::future<int>> futures;
    for (auto& [city, _] : DATA) futures.push_back(fetch(city));   // start all first
    for (auto& f : futures) sum += await(std::move(f));            // then wait
    std::cout << "together: sum " << sum << ", at most " << peak << " on the way\n";

    try {
        await(fetch("Atlantis"));
    } catch (const std::runtime_error& e) {     // the error comes out of the wait
        std::cout << "caught: " << e.what() << "\n";
    }
}
```

```go
package main

import "fmt"

var data = map[string]int{"Oslo": 3, "Rome": 19, "Cairo": 31}
var flying, peak int // only the main goroutine uses them

type answer struct {
	value int
	err   error
}

// fetch starts the work and returns a channel: this is the future.
func fetch(city string) <-chan answer {
	flying++
	peak = max(peak, flying)
	result := make(chan answer, 1) // room for one: the goroutine never gets stuck
	go func() {
		if v, ok := data[city]; ok {
			result <- answer{value: v}
		} else {
			result <- answer{err: fmt.Errorf("no data for %s", city)}
		}
	}()
	return result
}

func await(future <-chan answer) (int, error) {
	a := <-future // parks this goroutine until the answer is there
	flying--
	return a.value, a.err
}

func main() {
	cities := []string{"Oslo", "Rome", "Cairo"}
	sum := 0
	for _, city := range cities {
		v, _ := await(fetch(city)) // start one, wait, start the next
		sum += v
	}
	fmt.Printf("one by one: sum %d, at most %d on the way\n", sum, peak)

	peak, sum = 0, 0
	var futures []<-chan answer
	for _, city := range cities {
		futures = append(futures, fetch(city)) // start all first
	}
	for _, f := range futures {
		v, _ := await(f) // then wait
		sum += v
	}
	fmt.Printf("together: sum %d, at most %d on the way\n", sum, peak)

	if _, err := await(fetch("Atlantis")); err != nil { // an error is a value
		fmt.Println("caught:", err)
	}
}
```

```js
const DATA = { Oslo: 3, Rome: 19, Cairo: 31 };
let flying = 0, peak = 0;
const network = () => new Promise(resolve => setTimeout(resolve, 10));

async function fetchTemp(city) {
  flying++;
  peak = Math.max(peak, flying);
  await network();                          // others can run now
  flying--;
  if (!(city in DATA)) throw new Error(`no data for ${city}`);
  return DATA[city];
}

async function main() {
  const a = await fetchTemp('Oslo');        // the next line starts after this answer
  const b = await fetchTemp('Rome');
  const c = await fetchTemp('Cairo');
  console.log(`one by one: sum ${a + b + c}, at most ${peak} on the way`);

  peak = 0;
  const promises = Object.keys(DATA).map(fetchTemp);   // the calls start all of them
  const values = await Promise.all(promises);          // then wait
  const sum = values.reduce((x, y) => x + y);
  console.log(`together: sum ${sum}, at most ${peak} on the way`);

  try {
    await fetchTemp('Atlantis');
  } catch (e) {                             // the error comes out of the await
    console.log('caught:', e.message);
  }
}

main();
```

```output
one by one: sum 53, at most 1 on the way
together: sum 53, at most 3 on the way
caught: no data for Atlantis
```

**What differs between the languages.** In JavaScript a call runs at once until the first `await`. In Python the call only creates an object, and nothing happens until you await it or make it a task. C++20 has `co_await`, but no ready task type and no loop, so real projects take them from a library. The version here uses `std::async` and blocks an OS thread while it waits. Go has no `await`: `<-` parks a light goroutine, which is cheap and needs no special functions. `join()` in Java blocks its thread too, so call it from a [[virtual-thread]].

## What goes wrong
- **Awaiting in a loop.** `for (const id of ids) await load(id)` makes 100 calls of 50 ms one after another: 5 seconds. Start them together, but with a limit such as 10 at a time.
- **The missing `await`.** In Python the function never runs, and you see the warning "coroutine was never awaited". In JavaScript it runs, but nobody waits for the end or sees the error. Since version 15, Node ends the process on such an unhandled rejection. Use a linter rule against it.
- **Blocking inside an async function.** The word `async` does not make `time.sleep` or a slow computation friendly. The loop stands still. Send such work to a [[thread-pool]].
- **Work without an owner.** A task that you start and forget can fail in silence or run after the request has ended. In Python it can even vanish, because the loop keeps only a weak reference to it, which does not protect it from the garbage collector. [[structured-concurrency]] ties tasks to a block.
- **A race over an `await`.** You read a value, await something, and then write the value back. Another task may have changed it in between. Treat every `await` as a place where the world can change.

| Situation | Python | JavaScript |
|---|---|---|
| All must succeed | `TaskGroup` | `Promise.all` |
| Take what works | `gather(..., return_exceptions=True)` | `Promise.allSettled` |
| Stop after some time | `asyncio.timeout` | `AbortSignal.timeout` |

## One level deeper
**What `await` really is.** It is a pause plus a small driver. You can build both from a [[generator]], and early JavaScript libraries did exactly this:

```js
function run(generator) {                  // what an async function does for you
  return new Promise((resolve, reject) => {
    function step(method, value) {
      let r;
      try { r = generator[method](value); }          // run until the next pause
      catch (error) { reject(error); return; }
      if (r.done) { resolve(r.value); return; }
      Promise.resolve(r.value).then(
        v => step('next', v),                        // later: continue with the value
        e => step('throw', e));                      // or raise the error at the pause
    }
    step('next');
  });
}

const page = () => run(function* () {      // async () => {
  const user = yield Promise.resolve('Asha');        //   await ...
  try { yield Promise.reject(new Error('no orders')); }
  catch (e) { return `${user}: ${e.message}`; }
}());
page().then(console.log);                  // Asha: no orders
```

No thread waits anywhere. `step` runs the function up to the next pause, asks the promise to call `step` again, and returns to the loop.

**What the compiler builds.** C#, Rust and C++ turn the function into a state machine: an object with the local variables and a state number. A driver or runtime resumes it in a similar way. Rust goes furthest. Its future does nothing until somebody polls it, and the compiler knows its exact size, so many futures need no heap memory of their own.

**Blocking on a future can deadlock.** Imagine a loop with one thread. A normal function on this thread calls "wait here until the future is done". The thread now blocks, but only this thread could finish the future. Older C# desktop and web code with `.Result` is famous for this. The rule: use `await` all the way up, or do not start with it.

**Cancellation differs.** In Python, cancelling a task raises `CancelledError` at its current `await`. A JavaScript promise cannot be cancelled. `Promise.race` with a timer only stops your waiting; the request goes on. You must pass an `AbortSignal`, a small "please stop" object, to the function that does the work.

**The subtle point:** `await` is a permission to pause, not a guarantee. A Python task that awaits only results that are already there never gives the loop a turn. A loop over a full buffer can therefore block others although it contains an `await`. `await asyncio.sleep(0)` forces a turn.

## Check yourself
? What happens to the thread during an `await`?
! It is free. The function has stored its position and returned control to the loop, which runs other tasks. The function continues when its result is there.

? Two calls take 80 ms and 100 ms and do not need each other. How long does the code take with two `await` lines, and how do you improve it?
! 180 ms, because the second starts after the first has ended. Start both, then wait for both. It then takes about 100 ms.

? `Promise.all` with ten calls fails after 20 ms because one call fails. What happens to the other nine?
! They continue. `Promise.all` only reports the first error and ignores the later results. Nothing is cancelled. Pass one `AbortSignal` to all calls and abort it when one fails.

? An async service handles 50 requests per second, and the CPU is at 5%. A test shows that requests run strictly one after another. What do you suspect?
! A blocking call inside an async function, for example a synchronous HTTP or database client that takes 20 ms. During the call the loop cannot start any other request, so the limit is `1,000 / 20 = 50` per second. Use an async client or a thread.
