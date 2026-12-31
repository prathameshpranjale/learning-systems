short: Structured concurrency ties parallel subtasks to a block of code. The block ends only when all of them have ended, and if one fails, the others are told to stop. So no task is lost, forgotten or left running.
lessons: java/13, concurrency/13, python/12
---
## In plain words
A teacher takes three groups to a museum and sends them to different rooms. The rule is simple: the bus leaves only when all three groups are back. If one child is hurt, the teacher calls the other groups back at once, because the visit is over. Nobody stays behind in the museum.

**Structured concurrency** is this rule for code. Subtasks are started inside a block, and the block cannot end before all of them have ended. **Cancellation** is the call to come back: a request to a running task to stop early, because nobody needs its result any more.

## Why it exists
With a normal thread pool you write `submit`, and the task runs somewhere. The code that started it can return, fail or forget it. Three bugs follow:

- **The lost error.** The task throws, but nobody calls `get()` on its future. The error is never seen.
- **The orphan.** The request has failed and the user has the error page. Its other subtasks still run, hold connections and write data.
- **The late error.** You wait for task 1, which needs 10 seconds. Task 2 failed after 10 milliseconds, but you notice it only when task 1 is done.

Normal code does not have these problems. When a function returns, everything that it called has returned too, and an error goes up to the caller. In 1968 Dijkstra argued that `goto` breaks this clear structure. "Start a thread and go on" breaks it in the same way. Structured concurrency gives parallel code the shape of a function call back.

## How it works
The block is called a **scope**, a task group or a nursery. The task that opens it is the parent.

```seq
Parent -> Scope: open
Parent -> Hotel: fork
Parent -> Car: fork
Parent -> Scope: join, wait for all
Hotel --> Scope: failed
Scope -> Car: please stop
Car --> Scope: cleaned up and ended
Scope --> Parent: throws the error of Hotel
```

1. The parent opens the scope and **forks** subtasks. Each runs in its own light thread or [[async-await|async task]].
2. The parent **joins**: it waits for all of them.
3. If all succeed, the parent reads the results. They are certainly there.
4. If one fails, the scope remembers the first error and cancels the others.
5. The scope waits until the cancelled ones have really ended. Only then does the error continue to the parent.

Step 5 is the one that people forget. Without it, a cancelled task could still use a file that the parent has already closed.

Scopes nest. A subtask can open its own scope, so the running tasks form a tree, and a cancelled parent cancels everything below it:

```tree
request
  user profile
  trip
    hotel
    car
```

### Cancellation is a request
No modern language kills a thread from outside, because it could hold a lock or stand in the middle of a change. Java removed the danger step by step: `Thread.stop()` was deprecated in 1998 and stopped working in Java 20. Now the caller sets a signal, and the task reacts at a safe place.

| Language | The signal | Where the task notices it |
|---|---|---|
| Java | interrupt flag | `sleep`, `take`, `join` and others throw `InterruptedException` |
| Python asyncio | `CancelledError` | at an `await` that waits |
| Go | `ctx.Done()` is closed | where the code selects on it, and in calls that take the context |
| C++20 | `std::stop_token` | where the code asks, or waits with the token |
| JavaScript | `AbortSignal` | where the code listens, and in `fetch` |

This is **cooperative**. A loop that only calculates must ask for the signal itself, or it does not stop.

## Worked example
A travel page asks three services. The hotel service fails after 30 ms. The car service needs 400 ms.

```timeline
unit ms
flight: 0-20 done
hotel: 0-30! fails
car with scope: 0-30 works; 30-32! cancelled
car without scope: 0-400 works for nobody
```

| | Futures, read in the order car, hotel | Scope |
|---|---|---|
| The user sees the error after | 400 ms | about 32 ms |
| Car service is busy for | 400 ms | about 32 ms |
| Waste at 100 failing requests per second | 100 x 0.4 s = 40 calls always running | 100 x 0.032 s = about 3 |

The 40 calls come from [[littles-law]]: rate x time.

## In code
Three subtasks start. The flight ends well. The hotel fails, but only after the flight is done and the car is waiting, so the output is always the same. The car would wait forever without the cancel signal. The parent prints only after the block has ended.

```python
import asyncio

async def main():
    state, flight_done, car_waits = {}, asyncio.Event(), asyncio.Event()

    async def flight():
        state["flight"] = "done"
        flight_done.set()

    async def hotel():
        await flight_done.wait()
        await car_waits.wait()
        state["hotel"] = "failed"
        raise RuntimeError("no rooms left")

    async def car():
        try:
            car_waits.set()
            await asyncio.Event().wait()     # an answer that never comes
        except asyncio.CancelledError:
            state["car"] = "cancelled"       # clean up here
            raise                            # and let the signal go on

    error = None
    try:
        async with asyncio.TaskGroup() as group:
            for work in (flight, hotel, car):
                group.create_task(work())
    except* RuntimeError as failed:
        error = failed.exceptions[0]
    for name in ("flight", "hotel", "car"):
        print(f"{name}: {state[name]}")
    print("error:", error)
    print("still running:", len(asyncio.all_tasks()) - 1)     # main itself is a task

asyncio.run(main())
```

```java
import java.util.*;
import java.util.concurrent.*;

public class Main {
    interface Work { void run() throws Exception; }

    static class Scope implements AutoCloseable {
        private final List<Thread> children = new ArrayList<>();
        private Throwable first;                          // guarded by this

        synchronized void fork(Work work) {
            if (first != null) return;                    // already failed, start nothing new
            children.add(Thread.startVirtualThread(() -> {
                try { work.run(); } catch (Throwable e) { fail(e); }
            }));
        }
        private synchronized void fail(Throwable e) {
            if (first != null) return;                    // only the first error counts
            first = e;
            children.forEach(Thread::interrupt);          // ask all others to stop
        }
        void join() throws Exception {
            for (Thread t : children) t.join();           // also waits for the cancelled ones
            synchronized (this) { if (first != null) throw new ExecutionException(first); }
        }
        long running() { return children.stream().filter(Thread::isAlive).count(); }

        @Override public void close() {                   // the parent left early: stop everything
            children.forEach(Thread::interrupt);
            boolean interrupted = false;
            for (Thread t : children) while (t.isAlive())
                try { t.join(); } catch (InterruptedException e) { interrupted = true; }
            if (interrupted) Thread.currentThread().interrupt();
        }
    }

    public static void main(String[] args) throws Exception {
        var state = new ConcurrentHashMap<String, String>();
        CountDownLatch flightDone = new CountDownLatch(1), carWaits = new CountDownLatch(1);
        String error = "none";
        long running;
        try (var scope = new Scope()) {
            scope.fork(() -> { state.put("flight", "done"); flightDone.countDown(); });
            scope.fork(() -> {
                flightDone.await();
                carWaits.await();
                state.put("hotel", "failed");
                throw new IllegalStateException("no rooms left");
            });
            scope.fork(() -> {
                try {
                    carWaits.countDown();
                    new CountDownLatch(1).await();        // an answer that never comes
                } catch (InterruptedException e) { state.put("car", "cancelled"); throw e; }
            });
            try { scope.join(); }
            catch (ExecutionException e) { error = e.getCause().getMessage(); }
            running = scope.running();
        }
        for (String name : List.of("flight", "hotel", "car"))
            System.out.println(name + ": " + state.get(name));
        System.out.println("error: " + error);
        System.out.println("still running: " + running);
    }
}
```

```cpp
#include <atomic>
#include <condition_variable>
#include <exception>
#include <functional>
#include <iostream>
#include <latch>
#include <mutex>
#include <stdexcept>
#include <stop_token>
#include <string>
#include <thread>
#include <vector>

class Scope {
    std::stop_source stop;
    std::mutex m;
    std::exception_ptr first;
public:
    std::atomic<int> running = 0;
private:
    std::vector<std::jthread> children;               // last member: joined before the rest dies
public:
    void fork(std::function<void(std::stop_token)> work) {
        running++;
        children.emplace_back([this, work] {
            try { work(stop.get_token()); }
            catch (...) {
                { std::lock_guard g(m); if (!first) first = std::current_exception(); }
                stop.request_stop();                  // ask all others to stop
            }
            running--;
        });
    }
    void join() {
        for (auto& t : children) t.join();            // also waits for the cancelled ones
        if (first) std::rethrow_exception(first);
    }
    ~Scope() { stop.request_stop(); }                 // the parent left early: stop everything
};

int main() {
    std::string flight, hotel, car, error = "none";   // each is written by one task only
    std::latch flight_done(1), car_waits(1);
    Scope scope;
    scope.fork([&](std::stop_token) { flight = "done"; flight_done.count_down(); });
    scope.fork([&](std::stop_token) {
        flight_done.wait();
        car_waits.wait();
        hotel = "failed";
        throw std::runtime_error("no rooms left");
    });
    scope.fork([&](std::stop_token token) {
        std::mutex m;
        std::condition_variable_any answer;           // this kind can wait with a stop token
        std::unique_lock lock(m);
        car_waits.count_down();
        if (!answer.wait(lock, token, [] { return false; })) car = "cancelled";
    });
    try { scope.join(); } catch (const std::exception& e) { error = e.what(); }
    std::cout << "flight: " << flight << "\nhotel: " << hotel << "\ncar: " << car << "\n";
    std::cout << "error: " << error << "\nstill running: " << scope.running << "\n";
}
```

```go
package main

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"sync/atomic"
)

type Scope struct {
	ctx     context.Context
	cancel  context.CancelCauseFunc
	all     sync.WaitGroup
	running atomic.Int64
}

// NewScope makes a child of ctx: if the caller is cancelled, this scope is too.
func NewScope(ctx context.Context) *Scope {
	s := &Scope{}
	s.ctx, s.cancel = context.WithCancelCause(ctx)
	return s
}

func (s *Scope) Fork(work func(context.Context) error) {
	s.running.Add(1)
	s.all.Go(func() {
		defer s.running.Add(-1)
		if err := work(s.ctx); err != nil {
			s.cancel(err) // stops the others, only the first error is kept
		}
	})
}

func (s *Scope) Join() error {
	s.all.Wait() // also waits for the cancelled ones
	defer s.cancel(nil)
	return context.Cause(s.ctx)
}

func main() {
	s := NewScope(context.Background())
	var flight, hotel, car string // each is written by one task only
	flightDone, carWaits := make(chan struct{}), make(chan struct{})
	s.Fork(func(context.Context) error {
		flight = "done"
		close(flightDone)
		return nil
	})
	s.Fork(func(context.Context) error {
		<-flightDone
		<-carWaits
		hotel = "failed"
		return errors.New("no rooms left")
	})
	s.Fork(func(ctx context.Context) error {
		close(carWaits)
		<-ctx.Done() // a real call would select on its answer and on this
		car = "cancelled"
		return ctx.Err()
	})
	err := s.Join()
	fmt.Printf("flight: %s\nhotel: %s\ncar: %s\n", flight, hotel, car)
	fmt.Println("error:", err)
	fmt.Println("still running:", s.running.Load())
}
```

```js
class Scope {
  constructor() { this.stop = new AbortController(); this.children = []; this.running = 0; }

  fork(work) {
    this.running++;
    this.children.push(work(this.stop.signal)
      .catch(error => { this.stop.abort(error); }) // asks the others to stop, keeps the first error
      .finally(() => { this.running--; }));
  }
  async join() {
    await Promise.all(this.children);              // every child ends without an error here
    this.stop.signal.throwIfAborted();             // throws the first error
  }
}

async function main() {
  const state = {};
  const flightDone = Promise.withResolvers(), carWaits = Promise.withResolvers();
  const scope = new Scope();
  scope.fork(async () => { state.flight = 'done'; flightDone.resolve(); });
  scope.fork(async () => {
    await flightDone.promise;
    await carWaits.promise;
    state.hotel = 'failed';
    throw new Error('no rooms left');
  });
  scope.fork(signal => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => {       // nobody else would end this promise
      state.car = 'cancelled';
      reject(signal.reason);
    });
    carWaits.resolve();
  }));
  let error = 'none';
  try { await scope.join(); } catch (e) { error = e.message; }
  for (const name of ['flight', 'hotel', 'car']) console.log(`${name}: ${state[name]}`);
  console.log('error:', error);
  console.log('still running:', scope.running);
}
main();
```

```output
flight: done
hotel: failed
car: cancelled
error: no rooms left
still running: 0
```

**What differs between the languages.** Python has the finished tool, `asyncio.TaskGroup`, since 3.11. The other four show a small scope built by hand. In real Java use `StructuredTaskScope`, and in Go the package `golang.org/x/sync/errgroup`. In JavaScript, `Promise.all` alone is not enough: it reports the first error, but it neither stops the other tasks nor waits for them.

## What goes wrong
- **The signal is swallowed.** Java clears the flag when it throws `InterruptedException`. After an empty `catch`, the signal is gone and the task runs on as if nothing had happened. End the task, or set the flag again with `Thread.currentThread().interrupt()`. In Python, do not catch `CancelledError` without `raise`.
- **The task never looks.** A loop over ten million rows does not wait anywhere, so it ignores the signal. Ask every few thousand rows. Because the scope waits for everybody, one deaf task holds up the whole block.
- **A new time limit per step.** Three calls with 2 s each can take 6 s. Give one deadline to the whole scope, see [[timeout]].
- **The connection goes back too early.** A cancelled query may still send its answer. The next user of the connection would read it. Close the connection, do not return it to the [[connection-pool]].
- **"Cancelled" is read as "did not happen".** Your side stopped waiting. The payment service may have finished the payment. A retry needs [[idempotency]].

| Choose | When |
|---|---|
| Scope, first error stops all | The result needs every part |
| Scope, first success stops all | Several sources can give the same answer |
| Scope, collect everything | Each part may fail alone, such as optional boxes on a page |
| Queue with workers | The work must outlive the request, such as sending a mail |

## One level deeper
**Java.** `StructuredTaskScope` was a preview from Java 21 to 27 and changed several times, so old articles show methods that no longer exist. JEP 543 makes it final in Java 28, planned for March 2027. A `Joiner` holds the policy, for example "all must succeed" or "any success is enough". Each fork is a [[virtual-thread]] by default. Two properties are hard to build by hand: only the thread that opened the scope may fork in it, and the children see the scoped values of the parent without a copy.

**Python.** `TaskGroup` raises an `ExceptionGroup`, because two tasks can fail before the cancel arrives. That is why the example uses `except*`.

**The subtle point.** Cancellation inside one process stops at the network. When you close an HTTP/1.1 connection, the other server often notices only when it writes the answer. gRPC sends the deadline and the cancel signal to the next service, but the handler there must look at its context too. A database also needs its own order: the PostgreSQL protocol opens a second connection to cancel a query. So a scope guarantees that *your* tasks have ended. It does not guarantee that the work on the other side has ended.

## Check yourself
? What is the one rule of structured concurrency?
! A block that starts subtasks does not end before all of them have ended. Errors go to the parent, and nothing keeps running in the background.

? One of three subtasks fails. Why does the scope wait for the other two after it has cancelled them?
! Cancellation is only a request. The tasks may still clean up or use shared objects. If the parent went on at once, it could close things that they still use.

? You cancel a task, and it goes on for 20 seconds. Name two possible reasons.
! It calculates in a loop and never asks for the signal, or it catches the signal and ignores it. A third one: it waits in a call that does not react to this signal, such as a native library.

? During an outage of one service, the load on your healthy services goes up, although the pages fail. How can that be?
! Failed requests leave their other subtasks running, and users press reload. Each failed page still causes full work elsewhere. Put the calls into a scope, so that the first failure stops the rest.

? When is structured concurrency the wrong tool?
! When the work must continue after the request, such as a mail or a report. Put it into a durable [[message-queue]]. Then it also survives a crash of the process.
