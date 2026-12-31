short: An event loop is one thread that waits for many sockets and timers at once and runs a small piece of code for each event. It serves thousands of mostly idle connections without one thread per connection.
lessons: concurrency/12, python/12, concurrency/11, concurrency/17
---
## In plain words
Think of a doctor's receptionist with one phone and a waiting room. She does not stand next to one patient until the blood test is back. She takes the next piece of work: a form to stamp, a call to answer, a result that has just arrived. Each piece takes a few seconds. If nothing is waiting, she rests until the bell rings.

An **event loop** is one thread that repeats three steps: wait until something is ready, run the short function that belongs to it, then look again. Such a function is called a **callback**. If one patient keeps the receptionist busy for an hour, everybody else waits for an hour.

## Why it exists
The simple way to write a server is one [[thread]] per connection. The thread calls `read()` and sleeps until data arrives. For a few hundred connections this is a good design.

Now take a chat server with 50,000 open connections. Most of them say nothing for minutes. Fifty thousand threads would sleep, and each one needs a stack and kernel structures. Every short message also costs a [[context-switch]] to wake its thread.

The thread is not needed for the waiting. It is needed only for the few microseconds of work after the data has arrived. Since the kernel can watch many sockets for one thread, with [[epoll]] on Linux, one thread is enough to wait for all of them.

There is a second benefit. Only one callback runs at a time, so most code needs no [[mutex|lock]].

## How it works
The loop owns three things: a queue of callbacks that can run now, a list of timers sorted by time, and the set of sockets that the kernel watches.

```graph
node Kernel 0 0
node Timers 0 1 store
node Ready queue 1 0.5 queue
node Loop thread 2 0.5
node Your callback 3 0.5
Kernel -> Ready queue: socket ready
Timers -> Ready queue: time is over
Ready queue -> Loop thread: next one
Loop thread -> Your callback: call
```

### One turn
1. The loop decides how long it may sleep. If a callback is ready, the limit is 0. If not, it is the time until the next timer.
2. It calls `epoll_wait` with this limit. While nothing happens, the thread sleeps in the kernel and uses no CPU.
3. The kernel wakes it because a socket is ready or the limit is over. The callbacks of ready sockets go into the ready queue.
4. The callbacks of all due timers go into the ready queue too.
5. The loop calls the callbacks one after another. Each one runs until it returns. Then the next turn begins.

Two details follow from these steps. First, a callback must never wait. It registers interest ("call me when this socket has data") and returns. Second, a timer is a promise of "not earlier than". `setTimeout(f, 10)` means that `f` runs after 10 ms **or later**, when the loop is free.

### The rule of cooperation
The operating system can take the CPU away from a thread at any time. The loop cannot do this with a callback. It gets control back only when the callback returns. This is **cooperative** scheduling, and it is the reason for almost every problem with event loops.

## Worked example
A service receives 1,000 requests per second, so one per millisecond. Each needs 0.2 ms of CPU. The loop is busy 20% of the time, and a request almost never waits.

Now one callback builds a report and computes for 300 ms.

| Moment | What happens |
|---|---|
| 0 ms | The report starts |
| 300 ms | The report ends. 300 requests are waiting |
| from 300 ms | The loop finishes 5 requests per ms, and 1 new one arrives. The queue shrinks by 4 per ms |
| 375 ms | The queue is empty, because `300 / 4 = 75` |

All requests that arrived in these 375 ms had to wait: 375 of them. The first waited 300 ms, the last almost nothing. The average is about 150 ms, for work that needs 0.2 ms.

One such report per minute hits 375 of 60,000 requests, or 0.6%. The median does not change, but the [[metrics-percentiles|99.9th percentile]] becomes terrible: the slowest 0.1% of requests now wait more than 250 ms. A blocked loop usually looks like this from outside.

## In code
This is a simulation of a loop with an artificial clock, so the result is the same every time. In place of the kernel there is a list of socket events with fixed times. `work` moves the clock, as real computation would.

```python
import heapq
from collections import deque

now = seq = worst = 0
timers, sockets, ready = [], [], deque()

def add(heap, due, name, callback):
    global seq
    seq += 1                              # equal times: first come, first served
    heapq.heappush(heap, (due, seq, name, callback))

def work(ms):                             # a callback uses the only thread
    global now
    now += ms

def tick(n):                              # a timer that starts itself again
    if n < 3:
        add(timers, now + 10, f"tick {n + 1}", lambda: tick(n + 1))

def run():
    global now, worst
    while timers or sockets:
        first = min(h[0][0] for h in (sockets, timers) if h)
        now = max(now, first)             # epoll_wait sleeps until the first event
        for heap in (sockets, timers):
            while heap and heap[0][0] <= now:
                ready.append(heapq.heappop(heap))
        while ready:
            due, _, name, callback = ready.popleft()
            worst = max(worst, now - due)
            print(f"{now} ms: {name}, waited {now - due} ms")
            callback()                    # nothing can interrupt this call

add(sockets, 4, "request A", lambda: work(1))
add(sockets, 12, "big export", lambda: work(35))
add(sockets, 15, "request B", lambda: work(1))
add(timers, 10, "tick 1", lambda: tick(1))
run()
print(f"longest wait {worst} ms")
```

```java
import java.util.*;

public class Main {
    record Event(int due, int seq, String name, Runnable callback) {}

    static int now, seq, worst;
    static final Comparator<Event> ORDER =
        Comparator.comparingInt(Event::due).thenComparingInt(Event::seq); // equal times: in order
    static final PriorityQueue<Event> timers = new PriorityQueue<>(ORDER);
    static final PriorityQueue<Event> sockets = new PriorityQueue<>(ORDER);

    static void add(PriorityQueue<Event> heap, int due, String name, Runnable callback) {
        heap.add(new Event(due, seq++, name, callback));
    }
    static void work(int ms) { now += ms; }          // a callback uses the only thread

    static void tick(int n) {                        // a timer that starts itself again
        if (n < 3) add(timers, now + 10, "tick " + (n + 1), () -> tick(n + 1));
    }
    static void run() {
        var ready = new ArrayDeque<Event>();
        while (!timers.isEmpty() || !sockets.isEmpty()) {
            int first = Integer.MAX_VALUE;
            for (var heap : List.of(sockets, timers))
                if (!heap.isEmpty()) first = Math.min(first, heap.peek().due());
            now = Math.max(now, first);              // epoll_wait sleeps until the first event
            for (var heap : List.of(sockets, timers))
                while (!heap.isEmpty() && heap.peek().due() <= now) ready.add(heap.poll());
            while (!ready.isEmpty()) {
                Event e = ready.poll();
                int waited = now - e.due();
                worst = Math.max(worst, waited);
                System.out.println(now + " ms: " + e.name() + ", waited " + waited + " ms");
                e.callback().run();                  // nothing can interrupt this call
            }
        }
    }
    public static void main(String[] args) {
        add(sockets, 4, "request A", () -> work(1));
        add(sockets, 12, "big export", () -> work(35));
        add(sockets, 15, "request B", () -> work(1));
        add(timers, 10, "tick 1", () -> tick(1));
        run();
        System.out.println("longest wait " + worst + " ms");
    }
}
```

```cpp
#include <algorithm>
#include <cstdint>
#include <deque>
#include <functional>
#include <iostream>
#include <map>
#include <string>

struct Event { std::string name; std::function<void()> callback; };
using Heap = std::multimap<int, Event>;    // sorted by time; equal times keep their order

int now = 0, worst = 0;
Heap timers, sockets;

void work(int ms) { now += ms; }           // a callback uses the only thread

void tick(int n) {                         // a timer that starts itself again
    if (n < 3)
        timers.insert({now + 10, {"tick " + std::to_string(n + 1), [n] { tick(n + 1); }}});
}

void run() {
    std::deque<std::pair<int, Event>> ready;
    while (!timers.empty() || !sockets.empty()) {
        int first = INT32_MAX;
        for (Heap* h : {&sockets, &timers})
            if (!h->empty()) first = std::min(first, h->begin()->first);
        now = std::max(now, first);        // epoll_wait sleeps until the first event
        for (Heap* h : {&sockets, &timers})
            while (!h->empty() && h->begin()->first <= now) {
                ready.emplace_back(*h->begin());
                h->erase(h->begin());
            }
        while (!ready.empty()) {
            auto [due, e] = ready.front();
            ready.pop_front();
            worst = std::max(worst, now - due);
            std::cout << now << " ms: " << e.name << ", waited " << now - due << " ms\n";
            e.callback();                  // nothing can interrupt this call
        }
    }
}

int main() {
    sockets.insert({4, {"request A", [] { work(1); }}});
    sockets.insert({12, {"big export", [] { work(35); }}});
    sockets.insert({15, {"request B", [] { work(1); }}});
    timers.insert({10, {"tick 1", [] { tick(1); }}});
    run();
    std::cout << "longest wait " << worst << " ms\n";
}
```

```go
package main

import (
	"fmt"
	"math"
	"slices"
)

type event struct {
	due      int
	name     string
	callback func()
}

var now, worst int
var timers, sockets []event

func add(list *[]event, due int, name string, callback func()) {
	*list = append(*list, event{due, name, callback})
	slices.SortStableFunc(*list, func(a, b event) int { return a.due - b.due })
}

func work(ms int) { now += ms } // a callback uses the only thread

func tick(n int) { // a timer that starts itself again
	if n < 3 {
		add(&timers, now+10, fmt.Sprint("tick ", n+1), func() { tick(n + 1) })
	}
}

func main() {
	add(&sockets, 4, "request A", func() { work(1) })
	add(&sockets, 12, "big export", func() { work(35) })
	add(&sockets, 15, "request B", func() { work(1) })
	add(&timers, 10, "tick 1", func() { tick(1) })

	for len(timers)+len(sockets) > 0 {
		first := math.MaxInt
		for _, e := range slices.Concat(sockets, timers) {
			first = min(first, e.due)
		}
		now = max(now, first) // epoll_wait sleeps until the first event
		var ready []event
		for _, list := range []*[]event{&sockets, &timers} {
			for len(*list) > 0 && (*list)[0].due <= now {
				ready = append(ready, (*list)[0])
				*list = (*list)[1:]
			}
		}
		for _, e := range ready {
			worst = max(worst, now-e.due)
			fmt.Printf("%d ms: %s, waited %d ms\n", now, e.name, now-e.due)
			e.callback() // nothing can interrupt this call
		}
	}
	fmt.Printf("longest wait %d ms\n", worst)
}
```

```js
let now = 0, worst = 0;
const timers = [], sockets = [];

function add(list, due, name, callback) {
  list.push({ due, name, callback });
  list.sort((a, b) => a.due - b.due);      // stable: equal times keep their order
}
const work = ms => { now += ms; };         // a callback uses the only thread

function tick(n) {                         // a timer that starts itself again
  if (n < 3) add(timers, now + 10, `tick ${n + 1}`, () => tick(n + 1));
}

function run() {
  while (timers.length || sockets.length) {
    const first = Math.min(...[sockets, timers].filter(l => l.length).map(l => l[0].due));
    now = Math.max(now, first);            // epoll_wait sleeps until the first event
    const ready = [];
    for (const list of [sockets, timers])
      while (list.length && list[0].due <= now) ready.push(list.shift());
    for (const { due, name, callback } of ready) {
      worst = Math.max(worst, now - due);
      console.log(`${now} ms: ${name}, waited ${now - due} ms`);
      callback();                          // nothing can interrupt this call
    }
  }
}

add(sockets, 4, 'request A', () => work(1));
add(sockets, 12, 'big export', () => work(35));
add(sockets, 15, 'request B', () => work(1));
add(timers, 10, 'tick 1', () => tick(1));
run();
console.log(`longest wait ${worst} ms`);
```

```output
4 ms: request A, waited 0 ms
10 ms: tick 1, waited 0 ms
12 ms: big export, waited 0 ms
47 ms: request B, waited 32 ms
48 ms: tick 2, waited 28 ms
58 ms: tick 3, waited 0 ms
longest wait 32 ms
```

**What differs between the languages.** JavaScript has the loop built in: your program ends when the loop has nothing left to wait for. Python has one in `asyncio`, and you start it with `asyncio.run`. Java and C++ use libraries for it, for example Netty and Boost.Asio. In Go the runtime hides one below normal blocking code.

## What goes wrong
- **A blocking call in a callback.** `time.sleep`, a normal database driver or `fs.readFileSync` stops all connections, not only one. Use the asynchronous version, or move the call to a [[thread-pool]].
- **A long computation.** Large JSON, compression or a regular expression with heavy backtracking blocks in the same way. Send it to a worker thread or process, or cut it into small parts and give control back between them.
- **The health check fails although the process lives.** The check runs on the same loop. A block of some seconds makes the platform restart a server that was only busy.
- **State changes between two callbacks.** One callback checks a balance and starts a query. Before the answer arrives, another callback changes the balance. This is a [[race-condition]] without any second thread. Check and change in the same callback, or let the database do it in one step.

| Choose | When |
|---|---|
| Event loop | Many connections that mostly wait: proxy, chat, gateway |
| Threads | Some hundred requests at once, blocking libraries |
| Worker processes or threads | The time goes into computation |

## One level deeper
**Node.js** has several queues, not one. Its library libuv goes through phases, among them timers, poll (sockets) and check (`setImmediate`). Between callbacks, Node first empties the `process.nextTick` queue and then the queue of finished promises. A function that adds a new `nextTick` each time therefore starves the loop: no socket is ever read again.

**File reads are different.** `epoll` accepts sockets, but refuses normal files on a disk. Linux treats a file as always ready, although a slow disk still makes the read wait. So libuv sends file work to a small thread pool with 4 threads by default. "Node has only one thread" is true for your JavaScript, not for the process.

**Several loops.** One loop uses one CPU core. nginx starts several worker processes, usually one per core, each with its own loop. Netty runs several loops in one process. A connection stays with one loop, so its state still needs no lock.

**The subtle point: fairness.** If one client always has data ready, its callback could read in an endless loop and starve the others. Good servers limit the bytes or messages per callback, then return to the loop and continue in the next turn.

To see problems, measure the **loop lag**: set a timer for 100 ms and record how late it fires. CPU usage does not show blocking, this number does.

The next step after callbacks is [[async-await]], which lets you write the same steps as normal code from top to bottom.

## Check yourself
? How can one thread serve 10,000 connections?
! The connections mostly wait, and waiting needs no thread. The kernel watches all sockets. The thread sleeps in one call and wakes up when any of them is ready. It then does a short piece of work for each.

? A timer is set to 50 ms, but fires after 400 ms. The machine is not overloaded. Why?
! Another callback kept the thread busy until about 350 ms after the timer was due. A timer only puts its callback into the ready queue. The loop can call it only when the callback before it returns.

? In a Node service, half of the requests need less than 3 ms, but one in 1,000 needs more than 900 ms. The database is fast. What do you check?
! The loop lag. Something blocks the loop now and then, for example a large JSON, a synchronous file call or a slow regular expression. All requests that arrive during the block wait. A CPU profile of the main thread shows the function.
