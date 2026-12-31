short: Backpressure means that a slow receiver can slow down or stop a fast sender. It keeps queues short, so that a system under load does not run out of memory or answer minutes too late.
lessons: system-design/11, concurrency/13, concurrency/8, tcp-udp/6
---
## In plain words
Two people wash dishes. One washes, one dries, and between them is a small rack with room for ten plates. If drying is slow, the rack fills up, and the washer must pause. The full rack says "slow down" without any words.

**Backpressure** is this signal in a program: a receiver that cannot keep up makes the sender wait, send less, or hear a clear "no".

## Why it exists
Two connected programs almost never have the same speed. A disk can be slower than the network, a phone is slower than a server, and a database is slower than the web servers in front of it.

If the sender is faster, the difference must go somewhere. Without a rule it goes into memory: a list, a queue, a buffer.

The result is bad in two ways. Memory grows until the process is killed, and all waiting work is lost at once. Before that, everything becomes late. By [[littles-law]], the waiting time is the length of the queue divided by the throughput. A long queue is a long delay, and after some time the server works on requests whose users have already left.

A queue is good for a **short burst**. It cannot repair a receiver that is always too slow.

## How it works
Between two steps stands a queue, as in [[producer-consumer]]. Each queue gets a limit. When the limit is reached, the step before it must react. There are four common reactions.

| Reaction | Meaning | Good for |
|---|---|---|
| Wait | The sender stops until there is room | Batch jobs, pipelines, file copies |
| Refuse | The sender gets an error at once | User requests: "try again later" |
| Drop | Old or new items are thrown away | Live positions, metrics, video |
| Add capacity | More receivers | Load that stays high |

### The signal travels backwards
```seq
Client -> Web server: request
Web server -> Queue: put
Queue -> Worker: take
Worker -> Database: write
note: The database becomes slow. The worker takes nothing new
Web server -> Queue: put, until the queue is full
Queue --> Web server: full
Web server --> Client: 503, try later
```

The web server may wait a very short time before it refuses. The client then tries again later, with a growing pause (see [[retry-backoff]]).

The chain works only if **every** link has a limit. One unlimited list in the middle hides the signal: all steps before it believe that everything is fine.

### Push and pull
In a **push** design, the sender decides when to send, so it needs a signal to stop. In a **pull** design, the receiver asks for the next items when it is ready. Pull has backpressure built in. Reactive Streams, in Java the interfaces inside `java.util.concurrent.Flow`, mix both: the receiver calls `request(n)`, and the sender may push at most `n` items.

## Worked example
A service receives 1,500 messages per second during a peak of 60 seconds. One message has 2 KB. The receiver handles 1,000 per second. In total 90,000 messages arrive.

| | No limit | Limit 1,000, sender waits | Limit 1,000, refuse |
|---|---|---|---|
| Queue is full after | never | 2 s | 2 s |
| Longest queue | 30,000 | 1,000 | 1,000 |
| Memory for it | 60 MB | 2 MB | 2 MB |
| Longest wait in the queue | 30 s | 1 s | 1 s |
| Sender finishes after | 60 s | about 89 s | 60 s |
| Everything handled after | 90 s | 90 s | 61 s |
| Messages refused | 0 | 0 | 29,000 |

The arithmetic: the queue grows by `1,500 - 1,000 = 500` per second. After 60 seconds these are 30,000 messages, and the last one waits `30,000 / 1,000 = 30 s`. With the limit, the queue is full after `1,000 / 500 = 2 s`.

Compare the first two columns. Both end after 90 seconds. The unlimited queue did not make anything faster. It only moved the waiting from the sender into the memory of the server, where nobody sees it.

## In code
A queue in three situations. First without a limit while the receiver sleeps. Then with a limit of 3 and a sender that does not wait. At last with a limit of 3 and a sender that waits, while a receiver takes all 100 numbers.

```python
import queue, threading

unlimited = queue.Queue()                  # the default has no limit
for i in range(1000):
    unlimited.put(i)
print(f"no limit, reader sleeps: {unlimited.qsize()} waiting")

small = queue.Queue(maxsize=3)
accepted = refused = 0
for i in range(5):
    try:
        small.put_nowait(i)                # do not wait: an error is the signal
        accepted += 1
    except queue.Full:
        refused += 1
print(f"limit 3, refuse: {accepted} accepted, {refused} refused")

q = queue.Queue(maxsize=3)
def send():
    for i in range(1, 101):
        q.put(i)                           # waits here while the queue is full
    q.put(None)                            # the end

threading.Thread(target=send).start()
received = total = longest = 0
while True:
    longest = max(longest, q.qsize())
    item = q.get()
    if item is None:
        break
    received += 1
    total += item
kept = "true" if longest <= 3 else "false"
print(f"limit 3, wait: {received} received, sum {total}, never above 3: {kept}")
```

```java
import java.util.concurrent.*;

public class Main {
    public static void main(String[] args) throws InterruptedException {
        var unlimited = new LinkedBlockingQueue<Integer>();   // the limit is about 2 billion
        for (int i = 0; i < 1000; i++) unlimited.put(i);
        System.out.println("no limit, reader sleeps: " + unlimited.size() + " waiting");

        var small = new ArrayBlockingQueue<Integer>(3);
        int accepted = 0, refused = 0;
        for (int i = 0; i < 5; i++) {
            if (small.offer(i)) accepted++;                   // does not wait: false is the signal
            else refused++;
        }
        System.out.println(
            "limit 3, refuse: " + accepted + " accepted, " + refused + " refused");

        var q = new ArrayBlockingQueue<Integer>(3);
        final int end = -1;
        Thread.startVirtualThread(() -> {
            try {
                for (int i = 1; i <= 100; i++) q.put(i);      // waits while the queue is full
                q.put(end);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        });
        int received = 0, total = 0, longest = 0;
        while (true) {
            longest = Math.max(longest, q.size());
            int item = q.take();
            if (item == end) break;
            received++;
            total += item;
        }
        System.out.println("limit 3, wait: " + received + " received, sum " + total
            + ", never above 3: " + (longest <= 3));
    }
}
```

```cpp
#include <condition_variable>
#include <iostream>
#include <mutex>
#include <queue>
#include <thread>

class Queue {
    std::mutex m;
    std::condition_variable changed;
    std::queue<int> items;
    size_t limit;
public:
    explicit Queue(size_t n) : limit(n) {}
    void put(int item) {                            // waits while the queue is full
        std::unique_lock g(m);
        changed.wait(g, [&] { return items.size() < limit; });
        items.push(item);
        changed.notify_all();
    }
    bool try_put(int item) {                        // does not wait: false is the signal
        std::lock_guard g(m);
        if (items.size() < limit) items.push(item);
        else return false;
        changed.notify_all();
        return true;
    }
    int take() {
        std::unique_lock g(m);
        changed.wait(g, [&] { return !items.empty(); });
        int item = items.front();
        items.pop();
        changed.notify_all();                       // wake a waiting sender
        return item;
    }
    size_t size() { std::lock_guard g(m); return items.size(); }
};

int main() {
    Queue unlimited(1'000'000'000);         // in practice no limit
    for (int i = 0; i < 1000; i++) unlimited.put(i);
    std::cout << "no limit, reader sleeps: " << unlimited.size() << " waiting\n";

    Queue small(3);
    int accepted = 0, refused = 0;
    for (int i = 0; i < 5; i++) (small.try_put(i) ? accepted : refused)++;
    std::cout << "limit 3, refuse: " << accepted << " accepted, " << refused << " refused\n";

    Queue q(3);
    std::jthread sender([&q] { for (int i = 1; i <= 100; i++) q.put(i); });
    int received = 0, total = 0;
    bool kept = true;
    for (; received < 100; received++) {
        if (q.size() > 3) kept = false;
        total += q.take();
    }
    std::cout << "limit 3, wait: " << received << " received, sum " << total
              << ", never above 3: " << (kept ? "true" : "false") << "\n";
}
```

```go
package main

import "fmt"

func main() {
	var unlimited []int // a channel always has a limit, so this is a slice
	for i := 0; i < 1000; i++ {
		unlimited = append(unlimited, i)
	}
	fmt.Printf("no limit, reader sleeps: %d waiting\n", len(unlimited))

	small := make(chan int, 3)
	accepted, refused := 0, 0
	for i := 0; i < 5; i++ {
		select {
		case small <- i:
			accepted++
		default: // full: do not wait
			refused++
		}
	}
	fmt.Printf("limit 3, refuse: %d accepted, %d refused\n", accepted, refused)

	q := make(chan int, 3)
	go func() {
		for i := 1; i <= 100; i++ {
			q <- i // waits here while the channel is full
		}
		close(q)
	}()
	received, total, longest := 0, 0, 0
	for item := range q {
		longest = max(longest, len(q))
		received++
		total += item
	}
	fmt.Printf("limit 3, wait: %d received, sum %d, never above 3: %t\n",
		received, total, longest <= 3)
}
```

```js
class Queue {
  constructor(limit) { this.limit = limit; this.items = []; this.wake = []; }

  tryPut(item) {                          // does not wait: false is the signal
    if (this.items.length >= this.limit) return false;
    this.items.push(item);
    this.changed();
    return true;
  }
  async put(item) {                       // waits while the queue is full
    while (!this.tryPut(item)) await this.change();
  }
  async take() {
    while (this.items.length === 0) await this.change();
    const item = this.items.shift();
    this.changed();
    return item;
  }
  change() { return new Promise(resolve => this.wake.push(resolve)); }
  changed() { for (const resolve of this.wake.splice(0)) resolve(); }
}

async function main() {
  const unlimited = new Queue(Infinity);
  for (let i = 0; i < 1000; i++) unlimited.tryPut(i);
  console.log(`no limit, reader sleeps: ${unlimited.items.length} waiting`);

  const small = new Queue(3);
  let accepted = 0, refused = 0;
  for (let i = 0; i < 5; i++) small.tryPut(i) ? accepted++ : refused++;
  console.log(`limit 3, refuse: ${accepted} accepted, ${refused} refused`);

  const q = new Queue(3);
  const send = async () => { for (let i = 1; i <= 100; i++) await q.put(i); };
  const sending = send();
  let received = 0, total = 0, longest = 0;
  while (received < 100) {
    longest = Math.max(longest, q.items.length);
    total += await q.take();
    received++;
  }
  await sending;
  console.log(`limit 3, wait: ${received} received, sum ${total}, never above 3: ${longest <= 3}`);
}

main();
```

```output
no limit, reader sleeps: 1000 waiting
limit 3, refuse: 3 accepted, 2 refused
limit 3, wait: 100 received, sum 5050, never above 3: true
```

**What differs between the languages.** Look at the defaults. In Python `Queue()` has no limit, and in Java `LinkedBlockingQueue()` has a limit of about 2 billion, which is none in practice. Go makes you choose: a channel always has a fixed size. In JavaScript the main code must not block its only thread, so waiting means `await`, and a forgotten `await` before `put` removes the backpressure without an error.

## What goes wrong
- **The hidden unlimited queue.** `Executors.newFixedThreadPool(10)` in Java limits the threads, but not the tasks that wait for them. Create a `ThreadPoolExecutor` with an `ArrayBlockingQueue` and a rule for a full queue.
- **Ignoring the signal.** In Node, `stream.write()` returns `false` when its buffer is over the limit. It still accepts the data. Code that ignores the answer keeps everything in memory. Use `pipeline()`, which stops and continues for you. In Python's `asyncio`, call `await writer.drain()` after `write()`.
- **A limit that is far too large.** A queue for 1,000,000 items and 100 items per second is almost three hours of waiting. Choose the limit from the time: accepted wait multiplied by throughput.
- **Waiting in the wrong place.** If a web server waits for room in a queue, its request threads fill up, and pages that do not need the queue stop too. At the edge to the user, refuse quickly. This is [[load-shedding]].

## One level deeper
**TCP** has backpressure built in. The receiver reports its free buffer space with every confirmation. If the program does not read, the space falls to zero, and in the end `send()` blocks on the other side. See [[flow-control]]. HTTP/2 repeats this for each stream, so that one slow stream does not stop the others.

**The signal is lost at the border of your program.** TCP protects the kernel buffers. If your code reads quickly from the socket and puts everything into a list, the kernel sees a fast reader. The backpressure ends exactly there. So read from the socket only when you have room for the data.

**Message brokers** move the problem. [[event-log|Kafka]] consumers pull, so a slow consumer does not break. The backlog waits on disk, and you watch it as consumer lag. But old data is deleted after the retention time, seven days by default. RabbitMQ pushes messages to consumers. The **prefetch** value limits how many unconfirmed messages one consumer may hold. If neither the client nor the server sets a value, a classic queue pushes without a limit, so always set one.

**High and low mark.** A sender that stops at 100% and starts again at 99% switches all the time. So many systems use two marks. Python's `asyncio` pauses a writer above 64 KB and lets it continue at 16 KB.

**The subtle point:** backpressure does not remove overload. It moves the decision to a place that can make it. A file reader can simply read more slowly. A human who clicks cannot be slowed down. So every chain that begins with users ends in a decision to refuse or to drop, and a good design makes this decision on purpose, early and cheaply.

## Check yourself
? What is the difference between a queue and backpressure?
! A queue stores the difference between two speeds for a while. Backpressure tells the sender about the difference. A queue without a limit gives no signal, so it hides the problem until memory or patience ends.

? Your receiver handles 200 items per second, and an item may wait 5 seconds at most. Which limit do you choose?
! `200 x 5 = 1,000` items. A longer queue would only contain items that will be too late.

? A Node server sends a 4 GB file from a fast disk to slow clients. Memory rises to several GB. Why?
! The code reads the file and calls `write()` without looking at the result. The data for the slow client collects in the buffer of the stream. With `pipeline(file, response)` the file is read only as fast as the client takes the data.

? A live map sends the positions of 500 cars to browsers. One browser is slow. Should the server wait, refuse or drop?
! Drop. Only the newest position of each car matters. Keep one place per car and overwrite it. The slow browser gets fewer updates, but always fresh ones, and the server needs a fixed amount of memory for it.
