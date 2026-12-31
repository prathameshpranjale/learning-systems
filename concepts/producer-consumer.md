short: Some threads create work, others process it, and a queue with a fixed limit stands between them. Both sides run at their own speed, and the fast side waits when it gets too far ahead.
lessons: concurrency/8, concurrency/20, concurrency/19, concurrency/14
---
## In plain words
In a restaurant kitchen, cooks put finished plates on a shelf, and waiters carry them away. A cook does not need a free waiter, only a free place on the shelf. If the shelf is full, the cooks stop. If it is empty, the waiters stop.

That is **producer and consumer**: producers put items into a shared queue, consumers take them out, and a full or empty queue puts the right side to sleep. A queue with a limit is a **bounded queue**. If its `put` and `take` can make a thread sleep, it is a **blocking queue**.

## Why it exists
Take a web server that makes a thumbnail for each uploaded photo. If the request [[thread]] does it, the user waits for the whole calculation. If each upload starts its own thread, 5,000 uploads start 5,000 threads, and the machine spends its time on switching and memory.

A queue separates the two sides. This gives three things:

- **Different speeds.** A burst of 200 uploads waits in the queue while eight workers continue at a steady pace.
- **Different numbers.** You choose the number of workers by the cores you have, not by the number of requests.
- **One place to be safe.** Only the queue needs a lock. Producers and consumers share nothing else.

If producers are faster for long enough, a queue without a limit grows until the memory is gone. A full queue that makes producers wait sends the pressure back to the source. This is called [[backpressure]].

## How it works
The items live in an ordinary first-in, first-out queue (see [[queue-stack]]), often an array used as a ring. One [[mutex]] protects it. There are two reasons to sleep, so there are two waiting rooms, each a [[condition-variable]] on the same mutex:

- **not full**: here producers sleep.
- **not empty**: here consumers sleep.

```graph
node Producer 1 0 0 user
node Producer 2 0 2 user
node Queue limit 4 1 1 queue
node Consumer 1 2 0
node Consumer 2 2 2
Producer 1 -> Queue limit 4: put
Producer 2 -> Queue limit 4: put
Queue limit 4 -> Consumer 1: take
Queue limit 4 -> Consumer 2: take
```

### put
1. Lock the mutex.
2. While the queue is full, wait on "not full". The wait releases the mutex.
3. Append the item.
4. Signal "not empty", because one more consumer can continue now. Unlock.

### take
1. Lock the mutex.
2. While the queue is empty, wait on "not empty".
3. Remove the oldest item.
4. Signal "not full". Unlock, and process the item **after** the unlock.

Each side wakes the other side, never its own. One item helps one consumer, so one signal is enough.

### Stopping
A consumer that sleeps in `take` does not notice that the work is over. With a **poison pill**, you put one special item per consumer into the queue after the last real one. With a **close** operation, you set a flag and wake everybody. Consumers then empty the queue and leave.

## Worked example
One producer creates an item every 10 ms, the first at 10 ms. One consumer needs 30 ms per item. The limit is 2. An item that is being processed is no longer in the queue.

| Time | Producer | Queue after it | Consumer |
|---|---|---|---|
| 10 ms | puts 1 | empty | starts 1 |
| 20 ms | puts 2 | 2 | busy with 1 |
| 30 ms | puts 3 | 2, 3 | busy with 1 |
| 40 ms | puts 4 | 3, 4 | takes 2 first, starts it |
| 50 ms | wants to put 5, full, sleeps | 3, 4 | busy with 2 |
| 70 ms | wakes up, puts 5 | 4, 5 | takes 3 |
| 80 ms | wants to put 6, sleeps | 4, 5 | busy with 3 |
| 100 ms | wakes up, puts 6 | 5, 6 | takes 4 |

From now on the producer puts one item every 30 ms. It has the speed of the consumer. A larger limit only moves this moment: in 300 ms the producer makes 30 items and the consumer finishes 10, so a limit of 100 is full after about 1.5 seconds.

The waiting time grows with the limit too. An item that enters a full queue of 2 waits up to 60 ms. In a full queue of 100 it waits about 3 seconds.

## In code
First, with no consumer running, the program offers 6 items to a queue with 4 places. Then three producers add 1,000 items each, and two consumers add up what they receive. Python, Java and C++ show the lock and both conditions. In Go the channel is this queue. JavaScript runs the same steps with async tasks on one thread, where waiting means `await`.

```python
import threading
from collections import deque

class BoundedQueue:
    def __init__(self, limit):
        self.items, self.limit = deque(), limit
        lock = threading.Lock()
        self.not_full = threading.Condition(lock)
        self.not_empty = threading.Condition(lock)   # same lock, second waiting room

    def offer(self, item):                           # never waits
        with self.not_full:
            if len(self.items) == self.limit:
                return False
            self.items.append(item)
            self.not_empty.notify()
            return True

    def put(self, item):
        with self.not_full:
            while len(self.items) == self.limit:
                self.not_full.wait()
            self.items.append(item)
            self.not_empty.notify()

    def take(self):
        with self.not_empty:
            while not self.items:
                self.not_empty.wait()
            item = self.items.popleft()
            self.not_full.notify()
            return item

STOP = None                                          # the poison pill
q, results = BoundedQueue(4), []
print("accepted with no consumer:", sum(q.offer(i) for i in range(1, 7)), "of 6")

def produce():
    for i in range(1, 1001):
        q.put(i)

def consume():
    count = total = 0
    while (item := q.take()) is not STOP:
        count, total = count + 1, total + item
    results.append((count, total))

consumers = [threading.Thread(target=consume) for _ in range(2)]
producers = [threading.Thread(target=produce) for _ in range(3)]
for t in consumers + producers: t.start()
for t in producers: t.join()
for _ in consumers: q.put(STOP)                      # only after the last real item
for t in consumers: t.join()
print("consumed:", sum(r[0] for r in results), "sum:", sum(r[1] for r in results))
print("left in the queue:", len(q.items))
```

```java
import java.util.*;
import java.util.concurrent.atomic.LongAdder;
import java.util.concurrent.locks.*;

public class Main {
    static class BoundedQueue {
        final int limit;
        final Deque<Integer> items = new ArrayDeque<>();
        final Lock lock = new ReentrantLock();
        final Condition notFull = lock.newCondition(), notEmpty = lock.newCondition();
        BoundedQueue(int limit) { this.limit = limit; }
        boolean offer(int item) {                       // never waits
            lock.lock();
            try { return items.size() < limit && add(item); } finally { lock.unlock(); }
        }
        void put(int item) {
            lock.lock();
            try {
                while (items.size() == limit) notFull.awaitUninterruptibly();
                add(item);
            } finally { lock.unlock(); }
        }
        int take() {
            lock.lock();
            try {
                while (items.isEmpty()) notEmpty.awaitUninterruptibly();
                notFull.signal();                       // it gets the lock after our unlock
                return items.removeFirst();
            } finally { lock.unlock(); }
        }
        private boolean add(int item) { items.addLast(item); notEmpty.signal(); return true; }
    }

    static final int STOP = -1;                         // the poison pill

    public static void main(String[] args) throws InterruptedException {
        var q = new BoundedQueue(4);
        int accepted = 0;
        for (int i = 1; i <= 6; i++) if (q.offer(i)) accepted++;
        System.out.println("accepted with no consumer: " + accepted + " of 6");

        LongAdder count = new LongAdder(), sum = new LongAdder();
        Runnable produce = () -> { for (int i = 1; i <= 1000; i++) q.put(i); };
        Runnable consume = () -> {
            for (int i; (i = q.take()) != STOP; ) { count.increment(); sum.add(i); } };
        var consumers = List.of(new Thread(consume), new Thread(consume));
        var producers = List.of(new Thread(produce), new Thread(produce), new Thread(produce));
        for (var group : List.of(consumers, producers)) group.forEach(Thread::start);
        for (var t : producers) t.join();
        for (var t : consumers) q.put(STOP);            // only after the last real item
        for (var t : consumers) t.join();
        System.out.println("consumed: " + count + " sum: " + sum);
        System.out.println("left in the queue: " + q.items.size());
    }
}
```

```cpp
#include <atomic>
#include <condition_variable>
#include <deque>
#include <iostream>
#include <mutex>
#include <thread>
#include <vector>

struct BoundedQueue {
    std::deque<int> items;
    size_t limit;
    std::mutex m;
    std::condition_variable not_full, not_empty;
    explicit BoundedQueue(size_t n) : limit(n) {}
    bool offer(int item) {                           // never waits
        std::lock_guard lock(m);
        if (items.size() == limit) return false;
        return add(item);
    }
    void put(int item) {
        std::unique_lock lock(m);
        not_full.wait(lock, [&] { return items.size() < limit; });
        add(item);
    }
    int take() {
        std::unique_lock lock(m);
        not_empty.wait(lock, [&] { return !items.empty(); });
        int item = items.front();
        items.pop_front();
        not_full.notify_one();
        return item;
    }
    bool add(int item) { items.push_back(item); not_empty.notify_one(); return true; }
};

int main() {
    constexpr int STOP = -1;                         // the poison pill
    BoundedQueue q(4);
    int accepted = 0;
    for (int i = 1; i <= 6; i++) accepted += q.offer(i);
    std::cout << "accepted with no consumer: " << accepted << " of 6\n";

    std::atomic<long> count = 0, sum = 0;
    std::vector<std::thread> producers, consumers;
    for (int c = 0; c < 2; c++) consumers.emplace_back([&] {
        for (int item; (item = q.take()) != STOP; ) { count++; sum += item; }
    });
    for (int p = 0; p < 3; p++)
        producers.emplace_back([&] { for (int i = 1; i <= 1000; i++) q.put(i); });
    for (auto& t : producers) t.join();
    for (size_t i = 0; i < consumers.size(); i++) q.put(STOP);   // after the last real item
    for (auto& t : consumers) t.join();
    std::cout << "consumed: " << count << " sum: " << sum << "\n"
              << "left in the queue: " << q.items.size() << "\n";
}
```

```go
package main

import (
	"fmt"
	"sync"
	"sync/atomic"
)

func main() {
	q := make(chan int, 4) // the bounded queue
	accepted := 0
	for i := 1; i <= 6; i++ {
		select {
		case q <- i:
			accepted++
		default: // full: do not wait
		}
	}
	fmt.Println("accepted with no consumer:", accepted, "of 6")

	var count, sum atomic.Int64
	var producers, consumers sync.WaitGroup
	for range 2 {
		consumers.Go(func() {
			for item := range q { // ends when q is closed and empty
				count.Add(1)
				sum.Add(int64(item))
			}
		})
	}
	for range 3 {
		producers.Go(func() {
			for i := 1; i <= 1000; i++ {
				q <- i // sleeps while the queue is full
			}
		})
	}
	producers.Wait()
	close(q) // only after the last real item
	consumers.Wait()
	fmt.Println("consumed:", count.Load(), "sum:", sum.Load())
	fmt.Println("left in the queue:", len(q))
}
```

```js
class BoundedQueue {
  constructor(limit) { this.items = []; this.limit = limit; this.notFull = []; this.notEmpty = []; }

  sleep(room) { return new Promise(wake => room.push(wake)); }
  signal(room) { room.shift()?.(); }               // wake the first sleeper, if there is one

  offer(item) {                                    // never waits
    if (this.items.length === this.limit) return false;
    this.items.push(item);
    this.signal(this.notEmpty);
    return true;
  }
  async put(item) {
    while (!this.offer(item)) await this.sleep(this.notFull);
  }
  async take() {
    while (this.items.length === 0) await this.sleep(this.notEmpty);
    const item = this.items.shift();
    this.signal(this.notFull);
    return item;
  }
}

const STOP = null;                                 // the poison pill
const q = new BoundedQueue(4);
let count = 0, sum = 0;

async function produce() { for (let i = 1; i <= 1000; i++) await q.put(i); }
async function consume() {
  for (let item; (item = await q.take()) !== STOP; ) { count++; sum += item; }
}

async function main() {
  const accepted = [1, 2, 3, 4, 5, 6].filter(i => q.offer(i)).length;
  console.log('accepted with no consumer:', accepted, 'of 6');
  const consumers = [consume(), consume()];
  await Promise.all([produce(), produce(), produce()]);
  for (const _ of consumers) await q.put(STOP);    // only after the last real item
  await Promise.all(consumers);
  console.log('consumed:', count, 'sum:', sum);
  console.log('left in the queue:', q.items.length);
}
main();
```

```output
accepted with no consumer: 4 of 6
consumed: 3004 sum: 1501510
left in the queue: 0
```

Check the sum: 3 x 500,500 from the producers, plus 1 + 2 + 3 + 4 from the accepted offers.

**What differs between the languages.** At work, use the ready version: `queue.Queue(maxsize=4)` in Python, `ArrayBlockingQueue` in Java, a buffered channel in Go. The C++ standard library has no blocking queue. JavaScript needs no lock, because nothing else runs between two `await` points, but it still needs the loop. In Go, only the sending side may close a channel: a send on a closed channel is a panic.

## What goes wrong
- **No limit.** `queue.Queue()` in Python and `new LinkedBlockingQueue<>()` in Java are practically unlimited by default. Under load the process grows until it is killed, and every waiting item is lost. Always pass a number.
- **A limit that is far too large.** 100,000 waiting requests at 1,000 per second mean 100 seconds of waiting. Choose the limit from the waiting time you accept: rate x time, as in [[littles-law]].
- **The work happens inside the lock.** The consumer processes the item before it unlocks, so only one works at a time. Take, unlock, then process.
- **Consumers put into their own queue.** If all consumers wait in `put` on a full queue, nobody takes, and everything stands still. This is a [[deadlock]]. Use a second queue, or let the consumer do the extra work itself.
- **A consumer dies silently.** An error ends its thread, the queue fills up, and the producers hang. Catch errors per item.

| When the queue is full | Choose it when |
|---|---|
| Wait | The producer can slow down: reading a file, a pipeline |
| Wait with a time limit, then refuse | A user waits for the answer: return 503 quickly |
| Drop the oldest or newest | Old data loses its value: metrics, video frames |

## One level deeper
**One lock or two.** `ArrayBlockingQueue` uses one lock and two conditions, as shown above. `LinkedBlockingQueue` has a separate lock for each end, plus an atomic counter for the size. A `put` and a `take` can then overlap.

**Direct hand-over.** A Go channel is a ring buffer with a lock and two lists of sleeping goroutines. If a receiver already sleeps, the sender copies the value straight to it and skips the buffer. So no other goroutine can steal it.

**Batches.** Waking a thread costs microseconds, often more than the work on a small item. Fast consumers therefore take everything that is there under one lock (`drainTo` in Java) and process it as a group.

**One producer, one consumer.** With exactly one thread on each side, a ring buffer needs no lock. Each index has only one writer, and correct [[memory-ordering]] makes the item visible before the index.

**Beyond one process.** A queue in memory dies with its process. If the items must survive a crash, you need a [[message-queue]]. An item can then arrive twice.

## Check yourself
? What does the queue between producers and consumers give you?
! The two sides no longer need the same speed, the same number of threads or the same moment. Short bursts wait in the queue, and the number of workers can follow the number of cores.

? Why two condition variables and not one?
! There are two different reasons to wait. With one variable, a signal that means "there is an item" can wake a producer, which cannot use it and sleeps again. The consumer that should run stays asleep. With one variable you must wake everybody each time.

? The producers are twice as fast as the consumers, all day. Does a larger queue help?
! No. It is full a little later, and from then on every item waits longer. A queue helps with bursts, not with a permanent difference. Add consumers, make them faster, or reduce the input.

? A service with a full queue and eight workers stands still. The dump shows all eight workers in `put` on the queue that they read from. What happened?
! The workers create follow-up items for their own queue. It became full, all of them wait to add something, and nobody takes. Use a separate queue for the follow-up work, or process it in the same worker.
