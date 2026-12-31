short: One counter that everybody changes is a queue in disguise. A sharded counter splits it into parts: each thread adds to its own part, and a reader adds the parts together.
lessons: concurrency/6, java/11, cpu-memory/8, case-studies/22
---
## In plain words
A stadium wants to know how many people came in. With one person who counts at one gate, everybody must pass that gate, and a long line forms. So the stadium opens eight gates. At each one, a person counts with their own clicker. Whoever wants the total walks around and adds eight numbers.

A **sharded counter** does the same. The logical value is one number, but it is stored in several parts, called shards, slots or stripes. A writer changes only one part, so writers seldom meet. A reader must visit all parts. Writing becomes cheap, and reading becomes more expensive and a little less exact.

## Why it exists
A counter is the simplest shared data, and still it can stop a program from growing.

With a [[mutex]], all threads wait for the same lock. An atomic addition or a [[compare-and-swap]] loop has no lock, but the hardware still needs the [[cache-line]] of the counter in one core at a time. The line travels from core to core for each write. Many cores may hold a copy to read, but only one at a time may write. So more cores do not give more additions per second.

Look at who uses the number. A request counter is changed 100,000 times per second and read once every 10 seconds by a dashboard. The single counter pays on each write to keep the total ready at all times, and nobody looks at it. Sharding moves the work from the many writes to the few reads.

## How it works
```graph
node Thread 1 0 0
node Thread 2 0 1
node Thread 3 0 2
node Slot 0 1 0 store
node Slot 1 1 1 store
node Slot 2 1 2 store
node Reader 2 1
Thread 1 -> Slot 0: add
Thread 2 -> Slot 1: add
Thread 3 -> Slot 2: add
Slot 0 --> Reader
Slot 1 --> Reader: sum
Slot 2 --> Reader
```

1. Create N slots, all 0. Place each one in its own cache line. Otherwise [[false-sharing]] brings the old problem back, although the variables are different.
2. A writer chooses a slot and adds to it with an atomic addition.
3. A reader loads all slots one after the other and returns the sum.

### Which slot does a writer take?
- **By thread.** A fixed slot per thread has no contention at all. It fits when you know your threads.
- **By hash.** `hash(thread id) % N` works for any number of threads, but two threads can get the same slot.
- **By core.** The kernel can do this, because it knows on which core it runs.
- **At random.** This is usual in databases, where a "slot" is a row.

The addition must stay atomic if two writers can share a slot.

### Why the sum is right
Addition does not care about the order. It makes no difference in which slot a 1 lands. So the idea also works for maximum, minimum and sum. It does not work for "set the value to 7".

## Worked example
**The sum is not a photo of one moment.** Two slots, both 0. A reader and two writers work at the same time:

| Step | Slot 0 | Slot 1 | True total | Reader |
|---|---|---|---|---|
| 1. Reader loads slot 0 | 0 | 0 | 0 | has 0 |
| 2. Writer adds 5 to slot 0 | 5 | 0 | 5 | has 0 |
| 3. Writer adds 3 to slot 1 | 5 | 3 | 8 | has 0 |
| 4. Reader loads slot 1 | 5 | 3 | 8 | returns **3** |

The true total was 0, 5 or 8, but never 3. For a graph this does not matter. The 5 is not lost either: the next read returns 8.

**The same idea in a database.** Each like of a post runs `UPDATE posts SET likes = likes + 1`, and the transaction holds the row lock for 4 ms. One row allows 1000 / 4 = 250 likes per second. A famous post needs 3,000 per second. So at least 3,000 / 250 = 12 rows are needed. A random choice is never perfectly even, so take 24. Each row then sees about 125 per second, half of its limit. A read adds 24 rows.

## In code
Four threads add 10,000 each. Every thread has its own slot at a distance of 64 bytes, where the language allows it. The second part plays the four steps from the table.

```python
import threading

class ShardedCounter:
    def __init__(self, slots):
        self.slots = [0] * slots

    def add(self, slot, n):
        self.slots[slot] += n            # safe only because each slot has one writer

    def total(self):
        return sum(self.slots)

THREADS, ROUNDS = 4, 10_000
c = ShardedCounter(THREADS)

def work(slot):
    for _ in range(ROUNDS):
        c.add(slot, 1)

threads = [threading.Thread(target=work, args=(t,)) for t in range(THREADS)]
for t in threads: t.start()
for t in threads: t.join()
print("slots:", *c.slots)
print("total:", c.total())

c = ShardedCounter(2)
seen = c.slots[0]                        # the reader starts
c.add(0, 5)                              # two writers are active in the middle of the read
c.add(1, 3)
seen += c.slots[1]                       # the reader ends
print(f"during writes: {seen}, afterwards: {c.total()}")
```

```java
import java.util.concurrent.atomic.AtomicLongArray;
import java.util.stream.*;

public class Main {
    static class ShardedCounter {
        static final int STEP = 8;                  // 8 longs = 64 bytes from slot to slot
        final AtomicLongArray cells;
        final int slots;

        ShardedCounter(int slots) {
            this.slots = slots;
            cells = new AtomicLongArray(slots * STEP);
        }
        void add(int slot, long n) { cells.getAndAdd(slot * STEP, n); }
        long get(int slot) { return cells.get(slot * STEP); }
        long total() { return IntStream.range(0, slots).mapToLong(this::get).sum(); }
    }

    public static void main(String[] args) throws InterruptedException {
        final int threads = 4, rounds = 10_000;
        var c = new ShardedCounter(threads);
        var all = new Thread[threads];
        for (int t = 0; t < threads; t++) {
            int slot = t;
            all[t] = new Thread(() -> {
                for (int i = 0; i < rounds; i++) c.add(slot, 1);
            });
            all[t].start();
        }
        for (var t : all) t.join();
        System.out.println("slots: " + IntStream.range(0, threads)
            .mapToObj(i -> "" + c.get(i)).collect(Collectors.joining(" ")));
        System.out.println("total: " + c.total());

        var d = new ShardedCounter(2);
        long seen = d.get(0);                       // the reader starts
        d.add(0, 5);                                // two writers are active during the read
        d.add(1, 3);
        seen += d.get(1);                           // the reader ends
        System.out.println("during writes: " + seen + ", afterwards: " + d.total());
    }
}
```

```cpp
#include <atomic>
#include <iostream>
#include <thread>
#include <vector>

class ShardedCounter {
    struct alignas(64) Slot { std::atomic<long long> value{0}; };   // one cache line each
    std::vector<Slot> slots;
public:
    explicit ShardedCounter(size_t n) : slots(n) {}

    void add(size_t slot, long long n) {
        slots[slot].value.fetch_add(n, std::memory_order_relaxed);  // only the number matters
    }
    long long get(size_t slot) const {
        return slots[slot].value.load(std::memory_order_relaxed);
    }
    long long total() const {
        long long sum = 0;
        for (size_t i = 0; i < slots.size(); i++) sum += get(i);
        return sum;
    }
};

int main() {
    constexpr size_t THREADS = 4;
    constexpr int ROUNDS = 10'000;
    ShardedCounter c(THREADS);
    {
        std::vector<std::jthread> threads;
        for (size_t t = 0; t < THREADS; t++)
            threads.emplace_back([&c, t] { for (int i = 0; i < ROUNDS; i++) c.add(t, 1); });
    }                                                // a jthread joins when it is destroyed
    std::cout << "slots:";
    for (size_t t = 0; t < THREADS; t++) std::cout << " " << c.get(t);
    std::cout << "\ntotal: " << c.total() << "\n";

    ShardedCounter d(2);
    long long seen = d.get(0);                       // the reader starts
    d.add(0, 5);                                     // two writers are active during the read
    d.add(1, 3);
    seen += d.get(1);                                // the reader ends
    std::cout << "during writes: " << seen << ", afterwards: " << d.total() << "\n";
}
```

```go
package main

import (
	"fmt"
	"sync"
	"sync/atomic"
)

type slot struct {
	value atomic.Int64
	_     [56]byte // 8 + 56 = 64 bytes from slot to slot
}

type ShardedCounter struct{ slots []slot }

func NewCounter(n int) *ShardedCounter { return &ShardedCounter{make([]slot, n)} }

func (c *ShardedCounter) Add(i int, n int64) { c.slots[i].value.Add(n) }
func (c *ShardedCounter) Get(i int) int64    { return c.slots[i].value.Load() }

func (c *ShardedCounter) Total() int64 {
	var sum int64
	for i := range c.slots {
		sum += c.Get(i)
	}
	return sum
}

func main() {
	const threads, rounds = 4, 10_000
	c := NewCounter(threads)
	var wg sync.WaitGroup
	for t := 0; t < threads; t++ {
		wg.Add(1)
		go func(t int) {
			defer wg.Done()
			for i := 0; i < rounds; i++ {
				c.Add(t, 1)
			}
		}(t)
	}
	wg.Wait()
	fmt.Println("slots:", c.Get(0), c.Get(1), c.Get(2), c.Get(3))
	fmt.Println("total:", c.Total())

	d := NewCounter(2)
	seen := d.Get(0) // the reader starts
	d.Add(0, 5)      // two writers are active in the middle of the read
	d.Add(1, 3)
	seen += d.Get(1) // the reader ends
	fmt.Printf("during writes: %d, afterwards: %d\n", seen, d.Total())
}
```

```js
const { Worker, isMainThread, workerData } = require('worker_threads');
const THREADS = 4, ROUNDS = 10_000;
const STEP = 16;                          // 16 numbers of 4 bytes = 64 bytes from slot to slot

class ShardedCounter {
  constructor(slots, cells = new Int32Array(new SharedArrayBuffer(slots * STEP * 4))) {
    this.slots = slots;
    this.cells = cells;
  }
  add(slot, n) { Atomics.add(this.cells, slot * STEP, n); }
  get(slot) { return Atomics.load(this.cells, slot * STEP); }
  all() { return Array.from({ length: this.slots }, (_, i) => this.get(i)); }
  total() { return this.all().reduce((a, b) => a + b, 0); }
}

async function main() {
  const c = new ShardedCounter(THREADS);
  await Promise.all(c.all().map((_, slot) => new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: { cells: c.cells, slot } });
    worker.on('exit', resolve).on('error', reject);
  })));
  console.log('slots:', ...c.all());
  console.log('total:', c.total());

  const d = new ShardedCounter(2);
  let seen = d.get(0);                    // the reader starts
  d.add(0, 5);                            // two writers are active in the middle of the read
  d.add(1, 3);
  seen += d.get(1);                       // the reader ends
  console.log(`during writes: ${seen}, afterwards: ${d.total()}`);
}

if (isMainThread) main();
else {
  const c = new ShardedCounter(THREADS, workerData.cells);
  for (let i = 0; i < ROUNDS; i++) c.add(workerData.slot, 1);
}
```

```output
slots: 10000 10000 10000 10000
total: 40000
during writes: 3, afterwards: 8
```

**What differs between the languages.** In a Java project, use the ready-made `LongAdder` and do not write your own. Go, C++ and JavaScript have nothing like it in the standard library. In normal Python the [[gil]] lets only one thread run at a time, so shards bring no speed there. They are still useful between processes, or when each thread returns its own sum at the end.

## What goes wrong
- **Slots side by side.** An array of plain 8-byte counters puts eight slots into one line. The code looks sharded, and the hardware still has one hot line.
- **The sum as a limit.** "If total is below 100, sell one more." Two buyers can both see 99, and the sum itself may be old. Give each shard its own share of the 100, or use one exact counter.
- **Reset loses counts.** Read the sum, then set all slots to 0: additions between the two steps disappear. Swap each slot with 0 in one atomic step and add up the old values. Or never reset, and let the reader compute the difference.
- **Shards for everything.** A map with 100,000 keys and 64 slots of 64 bytes per key needs about 410 MB for numbers. Shard only the few hot keys.

| Choose | When |
|---|---|
| One atomic counter | Few threads, or the exact value is needed after each change |
| Local sum, added once at the end | A job with a clear end |
| Sharded counter | Many writers all the time, few readers |

## One level deeper
**`LongAdder` grows only when needed.** It begins with a single field, `base`. Only when a CAS on it fails, which proves contention, does it create a table with 2 cells. Under more contention the table doubles, up to the first power of two that is at least the number of processors. A thread that meets another one in its cell tries a different cell. This matters: with 8 threads and 16 slots, a fixed hash puts all threads into different slots in only about 12% of cases. `ConcurrentHashMap` counts its entries in the same way, so its `size()` is also only a momentary estimate during writes.

**The Linux kernel** has `percpu_counter`. Each core collects changes in a small local number. When this reaches a limit, the batch, the core adds it to a shared total. The default batch is 32 or twice the number of cores, whichever is larger. A fast read looks only at the shared total and accepts an error of about batch × cores. With 64 cores, the batch is 128 and the error can reach about 8,192. A slow read adds the local parts too. This is a useful middle way: cheap writes, cheap reads and a known error.

**64 bytes are not always enough.** Many Intel cores fetch the neighbour of a line too, so two slots in neighbouring lines can still disturb each other. Some ARM processors, such as Apple's, have lines of 128 bytes. This is why the JVM puts 128 bytes of space around fields marked `@Contended`, its own tool against false sharing.

**Lock striping** applies the idea to a lock. Instead of one lock for a table, take 16, and choose by the hash of the key. Threads with different keys rarely meet.

**The common pattern.** A sharded counter, [[sharding]] of a database and one log file per writer make the same trade. They remove a meeting point for writers, and the reader pays by merging.

## Check yourself
? What becomes cheaper in a sharded counter, and what becomes more expensive?
! Writing becomes cheaper, because writers use different slots. Reading becomes more expensive, because all slots must be added, and the result is not a snapshot of one moment.

? Why must every slot have its own cache line?
! The hardware moves whole lines. If two slots share a line, two cores still take it from each other on each write, although they use different variables.

? Can the sum be a value that the counter never had?
! Yes. The reader may load slot 0 before one addition and slot 1 after a later one. The sum then contains the later change but not the earlier one.

? A team replaced an atomic counter with an array of 16 counters. With 16 threads it is hardly faster. What do you check?
! First, the distance between the slots: 16 numbers of 8 bytes fill only two lines. Second, how the slot is chosen: many threads may land in the same one. Third, how often somebody reads the sum, because every read takes the lines away from the writers.
