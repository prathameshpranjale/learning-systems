short: Compilers and processors may change the order of memory accesses. Memory ordering is the set of rules that says when another thread must see your writes, and in which order.
lessons: concurrency/5, cpu-memory/8, java/11, c-cpp/11
---
## In plain words
You put a letter into a mailbox and then raise a small flag. Your neighbour sees the flag and opens the box. This works only if two things are true. The letter was in the box before the flag went up. And the neighbour looked at the flag first, and into the box second.

Between threads, neither is automatic. The compiler and the processor may swap steps if one thread alone cannot notice. **Memory ordering** is the set of rules that forbids such swaps at chosen places. If a thread sees the flag, it must also see the letter.

## Why it exists
A processor can do a lot of work in the time of one access to main memory. So it does not wait. It puts a write into a small private queue, the **store buffer**, and continues with the next instruction. It also starts later reads early. The compiler helps too: it keeps values in registers, joins writes and moves them.

All this is invisible inside one thread, and it makes programs much faster. The trouble starts when a second thread watches. It can see the flag before the data.

[[cache-coherence]] does not solve this. It promises that all cores agree about **one** address. It says nothing about the order of writes to **two** addresses.

Forbidding every swap would solve it, but most data is private to one thread, and all of it would become slower. So the language asks you to mark the few accesses where order matters. Without the marks, two threads use the same data at the same time, and at least one of them writes. That is a **data race**. It is related to a [[race-condition]], but not the same: a program can have either one without the other.

## How it works
Thread 1 writes `data`, then `ready`. Thread 2 reads `ready`, then `data`. The marks go on `ready`:

```seq
Thread 1 -> Memory: data = 42, a plain write
Thread 1 -> Memory: ready = 1, with release
Memory --> Thread 2: ready is 1, read with acquire
Memory --> Thread 2: data is 42, guaranteed
```

- **Release** belongs to a write. Reads and writes that stand before it may not move behind it.
- **Acquire** belongs to a read. Reads and writes that stand after it may not move in front of it.

They work as a pair and on the **same** variable. If the acquire read sees the value of the release write, everything that thread 1 did before the release is visible to thread 2. This relation is called **happens-before**.

### You already use it
A [[mutex]] contains both halves. Unlock is a release, and the next lock of the same mutex is an acquire. That is why normal variables are safe inside a lock. Starting a thread, joining it, and passing an object through a concurrent queue create the same relation.

### The levels
| Level | What it adds |
|---|---|
| Relaxed | The access itself is atomic. No order for other variables |
| Acquire and release | The pair above |
| Sequentially consistent | In addition, all such operations have one single order that every thread agrees on |

The last level is the default in C++ and the easiest one.

## Worked example
Assume that thread 1 has **no** release, and that the two writes were swapped. Thread 2 reads in the right order. At the start, `data` and `ready` are 0. There are six ways to mix the four steps:

| Order of the steps | Thread 2 sees ready | Thread 2 sees data | |
|---|---|---|---|
| write ready, write data, read ready, read data | 1 | 42 | fine |
| write ready, read ready, write data, read data | 1 | 42 | fine, by luck |
| write ready, read ready, read data, write data | 1 | 0 | **wrong** |
| read ready, write ready, write data, read data | 0 | 42 | fine, data is ignored |
| read ready, write ready, read data, write data | 0 | 0 | fine, not ready |
| read ready, read data, write ready, write data | 0 | 0 | fine, not ready |

One of six orders is wrong. In a real program it is rare, because thread 2 must do both reads in the tiny gap between two writes. This is why such a bug can pass all tests and appear once in some million messages.

With a release, the writes cannot swap, and the wrong row disappears.

The reader can break it too. Now the writes stay in order, but thread 2 swaps its reads: read data (0), write data, write ready, read ready (1). It sees the flag and has the old data. So the reader needs its acquire.

## In code
A real test would depend on the hardware and on luck. So this is a small simulation: it tries **every** order that the rules allow, and counts the runs in which the reader sees `ready = 1` but old data. A missing release allows swapped writes, a missing acquire allows swapped reads.

```python
def orders(steps, fixed):
    return [steps] if fixed else [steps, steps[::-1]]   # not fixed: a swap is allowed

def is_stale(writer, reader, mask):
    memory = {"data": 0, "ready": 0}
    seen, w, r = {}, 0, 0
    for step in range(4):
        if mask >> step & 1:                 # this step belongs to the writer
            memory[writer[w]] = 42 if writer[w] == "data" else 1
            w += 1
        else:
            seen[reader[r]] = memory[reader[r]]
            r += 1
    return seen["ready"] == 1 and seen["data"] == 0

def check(name, release, acquire):
    runs = stale = 0
    for writer in orders(["data", "ready"], release):
        for reader in orders(["ready", "data"], acquire):
            for mask in range(16):
                if mask.bit_count() == 2:    # two of the four steps are writes
                    runs += 1
                    stale += is_stale(writer, reader, mask)
    print(f"{name}: {runs} runs, {stale} with old data")

check("no ordering", False, False)
check("release only", True, False)
check("acquire only", False, True)
check("release and acquire", True, True)
```

```java
import java.util.*;

public class Main {
    static final int DATA = 0, READY = 1;

    static List<int[]> orders(int first, int second, boolean fixed) {
        var all = new ArrayList<int[]>(List.of(new int[]{first, second}));
        if (!fixed) all.add(new int[]{second, first});      // not fixed: a swap is allowed
        return all;
    }

    static boolean isStale(int[] writer, int[] reader, int mask) {
        int[] memory = new int[2], seen = new int[2];
        int w = 0, r = 0;
        for (int step = 0; step < 4; step++) {
            if ((mask >> step & 1) == 1) {                  // this step belongs to the writer
                int x = writer[w++];
                memory[x] = x == DATA ? 42 : 1;
            } else {
                int x = reader[r++];
                seen[x] = memory[x];
            }
        }
        return seen[READY] == 1 && seen[DATA] == 0;
    }

    static void check(String name, boolean release, boolean acquire) {
        int runs = 0, stale = 0;
        for (int[] writer : orders(DATA, READY, release))
            for (int[] reader : orders(READY, DATA, acquire))
                for (int mask = 0; mask < 16; mask++)
                    if (Integer.bitCount(mask) == 2) {      // two of the four steps are writes
                        runs++;
                        if (isStale(writer, reader, mask)) stale++;
                    }
        System.out.println(name + ": " + runs + " runs, " + stale + " with old data");
    }

    public static void main(String[] args) {
        check("no ordering", false, false);
        check("release only", true, false);
        check("acquire only", false, true);
        check("release and acquire", true, true);
    }
}
```

```cpp
#include <array>
#include <bit>
#include <iostream>
#include <string>
#include <vector>

enum { DATA, READY };
using Steps = std::array<int, 2>;

std::vector<Steps> orders(int first, int second, bool fixed) {
    if (fixed) return {Steps{first, second}};
    return {Steps{first, second}, Steps{second, first}};   // not fixed: a swap is allowed
}

bool is_stale(const Steps& writer, const Steps& reader, unsigned mask) {
    std::array<int, 2> memory{}, seen{};
    int w = 0, r = 0;
    for (int step = 0; step < 4; step++) {
        if (mask >> step & 1) {                            // this step belongs to the writer
            int x = writer[w++];
            memory[x] = x == DATA ? 42 : 1;
        } else {
            int x = reader[r++];
            seen[x] = memory[x];
        }
    }
    return seen[READY] == 1 && seen[DATA] == 0;
}

void check(const std::string& name, bool release, bool acquire) {
    int runs = 0, stale = 0;
    for (auto& writer : orders(DATA, READY, release))
        for (auto& reader : orders(READY, DATA, acquire))
            for (unsigned mask = 0; mask < 16; mask++)
                if (std::popcount(mask) == 2) {            // two of the four steps are writes
                    runs++;
                    stale += is_stale(writer, reader, mask);
                }
    std::cout << name << ": " << runs << " runs, " << stale << " with old data\n";
}

int main() {
    check("no ordering", false, false);
    check("release only", true, false);
    check("acquire only", false, true);
    check("release and acquire", true, true);
}
```

```go
package main

import (
	"fmt"
	"math/bits"
)

const (
	data = iota
	ready
)

func orders(first, second int, fixed bool) [][2]int {
	if fixed {
		return [][2]int{{first, second}}
	}
	return [][2]int{{first, second}, {second, first}} // not fixed: a swap is allowed
}

func isStale(writer, reader [2]int, mask uint) bool {
	var memory, seen [2]int
	value := [2]int{42, 1}
	w, r := 0, 0
	for step := 0; step < 4; step++ {
		if mask>>step&1 == 1 { // this step belongs to the writer
			memory[writer[w]] = value[writer[w]]
			w++
		} else {
			seen[reader[r]] = memory[reader[r]]
			r++
		}
	}
	return seen[ready] == 1 && seen[data] == 0
}

func check(name string, release, acquire bool) {
	runs, stale := 0, 0
	for _, writer := range orders(data, ready, release) {
		for _, reader := range orders(ready, data, acquire) {
			for mask := uint(0); mask < 16; mask++ {
				if bits.OnesCount(mask) != 2 { // two of the four steps are writes
					continue
				}
				runs++
				if isStale(writer, reader, mask) {
					stale++
				}
			}
		}
	}
	fmt.Printf("%s: %d runs, %d with old data\n", name, runs, stale)
}

func main() {
	check("no ordering", false, false)
	check("release only", true, false)
	check("acquire only", false, true)
	check("release and acquire", true, true)
}
```

```js
const orders = (steps, fixed) =>
  fixed ? [steps] : [steps, steps.toReversed()];   // not fixed: a swap is allowed

function isStale(writer, reader, writerSteps) {
  const memory = { data: 0, ready: 0 }, seen = {};
  let w = 0, r = 0;
  for (let step = 0; step < 4; step++) {
    if (writerSteps.includes(step)) {
      const x = writer[w++];
      memory[x] = x === 'data' ? 42 : 1;
    } else {
      const x = reader[r++];
      seen[x] = memory[x];
    }
  }
  return seen.ready === 1 && seen.data === 0;
}

// Two of the four steps are writes: six ways to place them
const PLACES = [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]];

function check(name, release, acquire) {
  let runs = 0, stale = 0;
  for (const writer of orders(['data', 'ready'], release)) {
    for (const reader of orders(['ready', 'data'], acquire)) {
      for (const places of PLACES) {
        runs++;
        if (isStale(writer, reader, places)) stale++;
      }
    }
  }
  console.log(`${name}: ${runs} runs, ${stale} with old data`);
}

check('no ordering', false, false);
check('release only', true, false);
check('acquire only', false, true);
check('release and acquire', true, true);
```

```output
no ordering: 24 runs, 6 with old data
release only: 12 runs, 1 with old data
acquire only: 12 runs, 1 with old data
release and acquire: 6 runs, 0 with old data
```

**What differs between the languages.** In real code you mark only `ready`. In C++ it is a `std::atomic<int>`. The writer calls `ready.store(1, std::memory_order_release)`, the reader calls `ready.load(std::memory_order_acquire)`. In Java, declare `volatile int ready`, which gives sequential consistency. `VarHandle` offers the weaker `setRelease` and `getAcquire`. In Go, `ready` is an `atomic.Int32` with `Store` and `Load`. JavaScript has `Atomics.store` and `Atomics.load` on shared memory. Both have only the strongest level. In Python, use a `Lock`, a `Queue` or an `Event`.

## What goes wrong
- **Only one side is marked.** The writer uses release, but the reader reads a plain variable. The output above shows that half a pair is not enough. Mark both.
- **The endless loop.** `while (!stop) {}` with a plain `stop`: the compiler may read it once and keep the value in a register. The thread never ends, often only in the optimised build. Make `stop` atomic, or `volatile` in Java.
- **`volatile` in C++.** There it is meant for hardware registers. It is not atomic and gives no order between threads. Use `std::atomic`.
- **"It works on my machine."** x86 keeps writes in order and reads in order. ARM may swap both. A missing release can stay hidden on Intel for years and fail on ARM.

| Choose | When |
|---|---|
| A lock or a queue | Nearly always. The order is built in |
| The default atomic level | One flag or one pointer is shared |
| Acquire and release | A profiler shows that the default costs too much |
| Relaxed | Only the number counts, such as a statistics counter |

## One level deeper
**What the hardware does.** On x86, every normal read already behaves like an acquire, and every normal write like a release. The marks then cost no extra instruction and only hold back the compiler. One swap remains on x86: a write followed by a read of **another** address, because the write still sits in the store buffer. To prevent it, the core must empty the store buffer before the read. The instruction `mfence` does this, and so does every atomic exchange such as `xchg`, which compilers use for a sequentially consistent write. ARM64 has special instructions for release and acquire, `stlr` and `ldar`.

**Where release and acquire are too weak.** Two threads each raise their own flag and then look at the flag of the other. "If the other flag is down, I may enter." Each side does a write and then a read of another variable. Release and acquire permit this swap: both flags still wait in the store buffers, both reads return 0, and both threads enter. This pattern needs sequential consistency.

**In the Linux kernel**, the pair is called `smp_store_release()` and `smp_load_acquire()`. Ring buffers use it: the producer fills a slot, then moves the head with a release.

**The very good answer.** A barrier does not "flush the cache to main memory". Caches are coherent. A barrier restricts the **order** in which accesses take effect. It also does not make a write arrive sooner. And order alone never makes `x++` safe. For that you need one indivisible step, such as [[compare-and-swap]].

## Check yourself
? What do release and acquire promise?
! If an acquire read sees the value that a release write stored, then everything the writing thread did before the release is visible after the acquire.

? Caches are coherent. Why can a thread still see `ready = 1` and old `data`?
! Coherence is about one address. `ready` and `data` are two. The compiler or the processor may swap the two writes, or the two reads, and coherence does not forbid that.

? Why are normal variables safe inside a mutex?
! The unlock is a release and the next lock of the same mutex is an acquire. So the next owner sees all writes of the previous one. The mutex also makes sure that only one thread is inside.

? A service ran for years on Intel servers. After a move to ARM, it reads half-filled objects about once a day. What do you suspect?
! A pointer or flag is published without a release, or read without an acquire. x86 kept the writes in order by itself, ARM does not. Use an atomic with the right order or a lock, and run the tests with a race detector such as ThreadSanitizer.
