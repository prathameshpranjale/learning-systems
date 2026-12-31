short: A hash map that many threads may use at the same time. Readers take no lock, and writers lock only one small part, so threads with different keys rarely wait for each other.
lessons: java/8, concurrency/6, java/20
---
## In plain words
A post office has a wall of letter boxes. With one key for the whole wall, only one person can use it at a time, even if the others want different boxes. Now give each box its own lock. Two people meet only if they want the same box. And looking through a glass door needs no key at all.

A **concurrent hash map** is such a wall. It is a hash map that stays correct when many threads read and write it together, and it locks only the small part that a writer changes. The best known one is `ConcurrentHashMap` in Java.

## Why it exists
A normal [[hash-table]] is built for one thread. If two threads insert at the same moment, both may read the same end of a chain and both attach their entry there. One entry is lost. Often there is no error message. Go is an exception: its runtime tries to detect this and stops the program.

The simple repair is one [[mutex]] around the whole map. The result is correct, but every operation waits for every other one. With 32 threads that use the map all the time, 31 wait. Even two readers block each other, although neither changes anything.

Most programs read a map far more often than they write, and different threads usually want different keys.

## How it works
`ConcurrentHashMap` is an array of buckets, like `HashMap`. What changes is how threads enter a bucket.

```graph
node Thread A 0 0 user
node Thread B 0 1 user
node Thread C 0 2 user
node Empty bucket 1 0
node Bucket with chain 1 1
node Another chain 1 2
Thread A -> Empty bucket: put, CAS
Thread B -> Bucket with chain: put, lock this one
Thread C -> Another chain: get, no lock
```

### Reading
`get` computes the bucket and walks along the chain. It takes no lock. This is safe because the fields `val` and `next` of a node are `volatile`, and the array slot is read in a similar ordered way: a reader that sees a new node also sees its complete content. See [[memory-ordering]].

### Writing
1. The bucket is **empty**: put the first node in with one [[compare-and-swap]]. No lock. If another thread was faster, start again.
2. The bucket has nodes: lock the **first node** of this bucket with `synchronized`, then search and change. All other buckets stay free.
3. The bucket was **already moved** to a larger table: help with the move, then try again.

### Growing together
At 75% load, the table doubles. No thread stops the others. A writer that meets a moved bucket takes a group of at least 16 buckets and moves them. A finished bucket gets a **forwarding node**, which says "look in the new table". So readers find each key at any moment.

### Counting
One shared counter for the size would be a new meeting point for all writers. The map uses a [[sharded-counter]] for it. This is why `size()` is only an estimate while others write.

### Steps that belong together
Each method that changes one key is atomic. Two calls in a row are not, and neither is `putAll` or `clear`. For "read, change, write", the map offers methods that do all of it as one step: `merge`, `compute`, `computeIfAbsent`, `putIfAbsent`.

## Worked example
**How often do writers meet?** Eight threads each write to a random bucket at the same moment. What is the chance that at least two of them need the same one?

| Locks | Chance that all eight are different | At least two meet |
|---|---|---|
| 1 | 0 | 100% |
| 16 | 16/16 × 15/16 × ... × 9/16 = 0.12 | 88% |
| 1,024 | 1024/1024 × 1023/1024 × ... × 1017/1024 = 0.97 | 3% |

A lock per bucket has a second advantage: the number of locks grows with the table.

**The bug that remains.** Two threads count visits to one page. The map is thread safe, but the code uses two calls:

| Step | Thread A | Thread B | Value in the map |
|---|---|---|---|
| 1 | `get` returns 10 | | 10 |
| 2 | | `get` returns 10 | 10 |
| 3 | `put` 11 | | 11 |
| 4 | | `put` 11 | 11 |

Two visits, but the counter rose by one. This is a [[race-condition]] in **your** code, not in the map. With `merge(page, 1, Integer::sum)` the result is 12.

## In code
Four threads count 40,000 sales of four products. Java uses its own map. Python, C++ and Go build a smaller relative: a map with 16 **stripes**, each with its own lock. Their `get` must lock too: the ordinary map inside is not safe to read during a write. JavaScript workers cannot share a `Map`, so that version is a small fixed table in shared memory, with compare-and-swap for new keys. At the end, one thread plays the bad order from the table above.

```python
import threading

class StripedMap:
    def __init__(self, stripes=16):
        self.parts = [(threading.Lock(), {}) for _ in range(stripes)]

    def part(self, key):
        return self.parts[hash(key) % len(self.parts)]

    def get(self, key):
        lock, data = self.part(key)
        with lock:
            return data.get(key, 0)

    def put(self, key, value):
        lock, data = self.part(key)
        with lock:
            data[key] = value

    def merge(self, key, n):             # read, add and write under one lock
        lock, data = self.part(key)
        with lock:
            data[key] = data.get(key, 0) + n

sold = StripedMap()

def sell():
    for i in range(10_000):
        sold.merge(101 + i % 4, 1)

threads = [threading.Thread(target=sell) for _ in range(4)]
for t in threads: t.start()
for t in threads: t.join()
counts = [sold.get(product) for product in range(101, 105)]
print("counts:", *counts)
print("total:", sum(counts))

a = sold.get(200)                        # two threads read before one of them writes
b = sold.get(200)
sold.put(200, a + 1)
sold.put(200, b + 1)
print("get and put:", sold.get(200))
sold.merge(201, 1)
sold.merge(201, 1)
print("merge:", sold.get(201))
```

```java
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.IntStream;

public class Main {
    public static void main(String[] args) throws InterruptedException {
        var sold = new ConcurrentHashMap<Integer, Integer>();
        Runnable sell = () -> {
            for (int i = 0; i < 10_000; i++) {
                sold.merge(101 + i % 4, 1, Integer::sum);   // one atomic step per key
            }
        };
        var threads = new Thread[4];
        for (int t = 0; t < threads.length; t++) {
            threads[t] = new Thread(sell);
            threads[t].start();
        }
        for (var t : threads) t.join();
        int[] counts = IntStream.range(101, 105).map(sold::get).toArray();
        System.out.printf("counts: %d %d %d %d%n", counts[0], counts[1], counts[2], counts[3]);
        System.out.println("total: " + IntStream.of(counts).sum());

        int a = sold.getOrDefault(200, 0);      // two threads read before one of them writes
        int b = sold.getOrDefault(200, 0);
        sold.put(200, a + 1);
        sold.put(200, b + 1);
        System.out.println("get and put: " + sold.get(200));
        sold.merge(201, 1, Integer::sum);
        sold.merge(201, 1, Integer::sum);
        System.out.println("merge: " + sold.get(201));
    }
}
```

```cpp
#include <array>
#include <iostream>
#include <mutex>
#include <thread>
#include <unordered_map>
#include <vector>

class StripedMap {
    struct Part { std::mutex lock; std::unordered_map<int, int> data; };
    std::array<Part, 16> parts;
    Part& part(int key) { return parts[std::hash<int>{}(key) % parts.size()]; }
public:
    int get(int key) {
        auto& p = part(key);
        std::scoped_lock hold(p.lock);
        auto it = p.data.find(key);
        return it == p.data.end() ? 0 : it->second;
    }
    void put(int key, int value) {
        auto& p = part(key);
        std::scoped_lock hold(p.lock);
        p.data[key] = value;
    }
    void merge(int key, int n) {                 // read, add and write under one lock
        auto& p = part(key);
        std::scoped_lock hold(p.lock);
        p.data[key] += n;
    }
};

int main() {
    StripedMap sold;
    {
        std::vector<std::jthread> threads;
        for (int t = 0; t < 4; t++)
            threads.emplace_back([&] {
                for (int i = 0; i < 10'000; i++) sold.merge(101 + i % 4, 1);
            });
    }                                            // a jthread joins when it is destroyed
    int total = 0;
    std::cout << "counts:";
    for (int product = 101; product < 105; product++) {
        std::cout << " " << sold.get(product);
        total += sold.get(product);
    }
    std::cout << "\ntotal: " << total << "\n";

    int a = sold.get(200), b = sold.get(200);    // two threads read before one of them writes
    sold.put(200, a + 1);
    sold.put(200, b + 1);
    std::cout << "get and put: " << sold.get(200) << "\n";
    sold.merge(201, 1);
    sold.merge(201, 1);
    std::cout << "merge: " << sold.get(201) << "\n";
}
```

```go
package main

import (
	"fmt"
	"sync"
)

type part struct {
	sync.Mutex
	data map[int]int
}

type StripedMap [16]part

// with runs f while the one stripe of this key is locked
func (m *StripedMap) with(key int, f func(data map[int]int)) {
	p := &m[key%len(m)]
	p.Lock()
	defer p.Unlock()
	if p.data == nil {
		p.data = map[int]int{}
	}
	f(p.data)
}

func (m *StripedMap) Get(key int) (v int) {
	m.with(key, func(data map[int]int) { v = data[key] })
	return v
}
func (m *StripedMap) Put(key, v int)   { m.with(key, func(data map[int]int) { data[key] = v }) }
func (m *StripedMap) Merge(key, n int) { m.with(key, func(data map[int]int) { data[key] += n }) }

func main() {
	var sold StripedMap
	var wg sync.WaitGroup
	for range 4 {
		wg.Go(func() {
			for i := range 10_000 {
				sold.Merge(101+i%4, 1)
			}
		})
	}
	wg.Wait()
	c := []int{sold.Get(101), sold.Get(102), sold.Get(103), sold.Get(104)}
	fmt.Println("counts:", c[0], c[1], c[2], c[3])
	fmt.Println("total:", c[0]+c[1]+c[2]+c[3])
	a, b := sold.Get(200), sold.Get(200) // two threads read before one of them writes
	sold.Put(200, a+1)
	sold.Put(200, b+1)
	fmt.Println("get and put:", sold.Get(200))
	for range 2 {
		sold.Merge(201, 1)
	}
	fmt.Println("merge:", sold.Get(201))
}
```

```js
const { Worker, isMainThread, workerData } = require('node:worker_threads');
const SIZE = 16;                         // places, each with a key and a value; key 0 = empty

class SharedMap {                        // fixed size: this table cannot grow
  constructor(cells = new Int32Array(new SharedArrayBuffer(SIZE * 2 * 4))) { this.cells = cells; }

  place(key) {
    for (let i = key % SIZE, tries = 0; tries < SIZE; i = (i + 1) % SIZE, tries++) {
      const seen = Atomics.compareExchange(this.cells, i * 2, 0, key);  // take an empty place
      if (seen === 0 || seen === key) return i * 2 + 1;                 // ours, or there already
    }
    throw new Error('table is full');
  }
  // simple version: reading a missing key also takes a place
  get(key) { return Atomics.load(this.cells, this.place(key)); }
  put(key, value) { Atomics.store(this.cells, this.place(key), value); }
  merge(key, n) { Atomics.add(this.cells, this.place(key), n); }        // one atomic step
}

async function main() {
  const sold = new SharedMap();
  await Promise.all(Array.from({ length: 4 }, () => new Promise((ok, fail) => {
    new Worker(__filename, { workerData: sold.cells }).on('exit', ok).on('error', fail);
  })));
  const counts = [101, 102, 103, 104].map(product => sold.get(product));
  console.log('counts:', ...counts);
  console.log('total:', counts.reduce((a, b) => a + b, 0));

  const a = sold.get(200), b = sold.get(200);   // two threads read before one of them writes
  sold.put(200, a + 1);
  sold.put(200, b + 1);
  console.log('get and put:', sold.get(200));
  sold.merge(201, 1);
  sold.merge(201, 1);
  console.log('merge:', sold.get(201));
}

if (isMainThread) main();
else {
  const sold = new SharedMap(workerData);
  for (let i = 0; i < 10_000; i++) sold.merge(101 + i % 4, 1);
}
```

```output
counts: 10000 10000 10000 10000
total: 40000
get and put: 1
merge: 2
```

**What differs between the languages.** Go has `sync.Map` for keys that are written once and read often, or for goroutines that use different keys. For other cases, a normal map with a mutex is the usual choice. The C++ standard library has no concurrent map, but libraries such as oneTBB do. In normal Python the [[gil]] protects a single `dict` operation, but not a read followed by a write, so you need a lock there too.

## What goes wrong
- **`get`, then `put`.** Updates are lost, as shown above. Fix: `merge` or `compute`.
- **Slow work inside `computeIfAbsent`.** The function can run while the bucket is locked. An HTTP call in it also blocks threads with other keys in this bucket. Fix: store a `CompletableFuture` and wait for it outside the map.
- **Changing the same map inside such a function.** Java forbids it. You may get `IllegalStateException: Recursive update`. Fix: compute first, then write.
- **`if (map.size() < 100) map.put(...)`.** Many threads pass the check together. Fix: a semaphore, or a cache with a limit.
- **A mutable value.** The map protects its entries, not the `ArrayList` that you store in one. Changing the list inside `compute` is not enough, because readers take no lock. Fix: store immutable values and replace them in `compute`, or use a thread-safe type.

| Choose | When |
|---|---|
| Normal map | One thread, or filled once before the threads start |
| Map with one lock | Few threads, or several keys must change together |
| Concurrent map | Many threads, independent keys |

## One level deeper
**Why `null` is forbidden.** In a `HashMap`, `get` may return `null` for "no entry" or for "the value is null", and `containsKey` tells you which. With several threads, the map can change between these two calls. So Java's concurrent map allows neither `null` keys nor `null` values.

**Why the table can move in pieces.** The size doubles, for example from 16 to 32. An entry in old bucket 5 can then go only to bucket 5 or to 5 + 16 = 21, and no other old bucket feeds these two. So a thread can lock bucket 5, split it, and leave a forwarding node, while others work on bucket 6.

**From segments to buckets.** Up to Java 7, the map had a fixed number of segments, 16 by default, each with its own lock. Since Java 8, the lock is per bucket.

**One hot key stays hot.** If all threads change the same key, they all need the same bucket. More buckets do not help. For counters, store a `LongAdder` as the value. See also [[hot-key]].

**Iteration is weakly consistent.** An iterator never throws because of a change. It may or may not show entries that were added after it started. For an exact picture of one moment, you need a lock around everything or an immutable copy that is replaced as a whole.

**The subtle point:** "thread safe" describes single steps on one key. Rules over several calls or several keys, such as "move 10 from A to B", are still your job.

## Check yourself
? Why is a concurrent map faster than a normal map with one lock?
! Readers take no lock, and writers lock only one bucket. Threads with different keys seldom wait for each other. With one lock, everybody waits for everybody.

? When does `put` in Java's map need no lock?
! When the bucket is empty. Then one compare-and-swap puts the first node in. If the bucket already has nodes, `put` locks the first one.

? Why can `size()` not be exact while other threads write?
! The count is spread over several cells, and they are added one after the other. Meanwhile other threads change them. The number may already be old when you get it.

? A service counts requests per customer in a `ConcurrentHashMap`. In busy hours, the sums are a few percent too low, and there is no error. What is the cause?
! Probably `get` and `put` as two calls. Two threads read the same old value, and one update is lost. Use `merge`, or `computeIfAbsent` with a `LongAdder` as the value.
