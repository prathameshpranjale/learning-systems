short: A computer has several memories: small and fast ones next to the core, large and slow ones further away. Caches keep recently used data close, so that most loads do not wait for main memory.
lessons: cpu-memory/1, cpu-memory/17, cpu-memory/4
---
## In plain words
You cook dinner. Salt and oil stand next to the stove. Other things are in the kitchen cupboard, more are in the cellar, and the rest is in the shop across town. You could keep everything next to the stove only if you cooked with five things. So you keep there what you use all the time, and you walk for the rest.

The **memory hierarchy** is the same idea in a computer: a row of storage levels, from tiny and very fast to huge and slow, where each faster level holds copies of the data that was used recently. A program sees one large memory. It feels fast as long as most of its data is found near the core.

## Why it exists
A core at 3 GHz can add two numbers in one cycle, about 0.33 ns. Main memory needs about 100 ns to deliver a number, which is 300 cycles. Without anything in between, a loop that reads one value per step would wait for more than 99% of the time.

Why not build all memory fast? There are two reasons:

- **Price and space.** Caches use SRAM, with about six transistors per bit. Main memory uses DRAM, with one transistor and one tiny capacitor per bit. DRAM is far denser and cheaper, but slower to read.
- **Distance and size.** A larger memory has longer wires and more entries to choose from. Even SRAM becomes slower when it grows. A cache of several gigabytes could not answer in five cycles.

So nobody can sell you one memory that is large, fast and cheap. But programs help: they use the same data again soon, and they use neighbours of that data. This habit is called locality, see [[cache-line]]. A small fast memory can therefore serve most of the loads.

## How it works
Rounded teaching numbers for a 3 GHz server core. The time is the total time if the data is found at that level.

```layers
Registers | 16 to 31 values with a name, 0 extra cycles
L1 cache | 32 to 64 KB for data, per core, about 5 cycles
L2 cache | 0.5 to 2 MB, per core, about 15 cycles
L3 cache | 10 MB to several 100 MB, shared by many cores, about 60 cycles
DRAM | gigabytes to terabytes, the whole machine, about 300 cycles
SSD | terabytes, about 100 µs, which is 300000 cycles
```

### One load, step by step
1. The core asks L1. If the data is there, this is a **hit**, and the load is finished after about 5 cycles.
2. On a **miss**, the request goes to L2, then to L3, then to the memory controller and the DRAM chips.
3. The data comes back as a whole block of 64 bytes (128 on some ARM chips), not as a single value.
4. In the simplest design, the block is stored in every cache on the way. To make room, each full cache removes an old block, often one that was not used for a long time. See [[lru]].

The hardware does all of this alone. Your program needs no instruction for it. That is different below DRAM: the operating system decides which file data stays in memory (the [[page-cache]]), and a load instruction never reads an SSD directly.

### The working set
The **working set** is the data that a program uses again and again during some period. Its size decides which level serves the program. The time per load does not grow smoothly with the size. It jumps each time the working set no longer fits into a level.

## Worked example
A program does 10,000 loads. We count where each one finds its data.

| Found in | Loads | Cycles each | Total cycles | Share of the time |
|---|---|---|---|---|
| L1 | 9,000 | 5 | 45,000 | 46% |
| L2 | 700 | 15 | 10,500 | 11% |
| L3 | 200 | 60 | 12,000 | 12% |
| DRAM | 100 | 300 | 30,000 | 31% |
| Sum | 10,000 | | 97,500 | 100% |

The average is 97,500 / 10,000 = **9.75 cycles** per load. Only 1% of the loads reach DRAM, but they take 31% of the time.

Now compare two improvements:

- **A faster L1**, 4 cycles in place of 5. This saves 9,000 cycles. The average is 8.85.
- **Half as many DRAM loads.** 50 loads are now found in L3. This saves 50 × (300 - 60) = 12,000 cycles. The average is 8.55.

A change to 0.5% of the loads beats a faster cache for 90% of them.

## In code
This is a simulation, not a measurement. It has three small caches with 4, 16 and 64 blocks, and it walks over a working set 100 times. The costs are 5, 15, 60 and 300 cycles.

```python
from collections import OrderedDict

SIZES, COST = [4, 16, 64], [5, 15, 60, 300]

def access(levels, block):
    found = 3                                   # 3 = main memory
    for i, level in enumerate(levels):
        if block in level:
            found = i
            break
    for i in range(min(found + 1, 3)):          # keep a copy on the way back
        levels[i][block] = True
        levels[i].move_to_end(block)
        if len(levels[i]) > SIZES[i]:
            levels[i].popitem(last=False)       # remove the least recently used
    return found

for blocks in (4, 12, 50, 100):
    levels = [OrderedDict() for _ in SIZES]
    hits = [0, 0, 0, 0]
    for _ in range(100):
        for block in range(blocks):
            hits[access(levels, block)] += 1
    loads = blocks * 100
    cycles = sum(h * c for h, c in zip(hits, COST))
    print(f"{blocks} blocks: L1 {hits[0]}, L2 {hits[1]}, L3 {hits[2]}, DRAM {hits[3]}, "
          f"about {(cycles + loads // 2) // loads} cycles per load")
```

```java
import java.util.*;

public class Main {
    static final int[] SIZES = {4, 16, 64}, COST = {5, 15, 60, 300};

    static int access(List<LinkedHashSet<Integer>> levels, int block) {
        int found = 0;
        while (found < 3 && !levels.get(found).contains(block)) found++;   // 3 = main memory
        for (int i = 0; i < Math.min(found + 1, 3); i++) {     // keep a copy on the way back
            var level = levels.get(i);
            level.remove(block);
            level.add(block);                                  // the last entry is the newest
            if (level.size() > SIZES[i]) level.removeFirst();  // the least recently used
        }
        return found;
    }

    public static void main(String[] args) {
        for (int blocks : new int[]{4, 12, 50, 100}) {
            var levels = new ArrayList<LinkedHashSet<Integer>>();
            for (int i = 0; i < 3; i++) levels.add(new LinkedHashSet<>());
            int[] hits = new int[4];
            for (int round = 0; round < 100; round++)
                for (int block = 0; block < blocks; block++) hits[access(levels, block)]++;
            int loads = blocks * 100, cycles = 0;
            for (int i = 0; i < 4; i++) cycles += hits[i] * COST[i];
            System.out.printf("%d blocks: L1 %d, L2 %d, L3 %d, DRAM %d, about %d cycles per load%n",
                    blocks, hits[0], hits[1], hits[2], hits[3], (cycles + loads / 2) / loads);
        }
    }
}
```

```cpp
#include <algorithm>
#include <array>
#include <deque>
#include <iostream>

constexpr std::array<size_t, 3> SIZES{4, 16, 64};
constexpr std::array<int, 4> COST{5, 15, 60, 300};
using Levels = std::array<std::deque<int>, 3>;             // front = newest

size_t access(Levels& levels, int block) {
    size_t found = 0;                                      // 3 = main memory
    while (found < 3 && std::ranges::find(levels[found], block) == levels[found].end()) found++;
    for (size_t i = 0; i < std::min<size_t>(found + 1, 3); i++) {   // keep a copy on the way back
        auto& level = levels[i];
        auto old = std::ranges::find(level, block);
        if (old != level.end()) level.erase(old);
        level.push_front(block);
        if (level.size() > SIZES[i]) level.pop_back();     // the least recently used
    }
    return found;
}

int main() {
    for (int blocks : {4, 12, 50, 100}) {
        Levels levels;
        std::array<int, 4> hits{};
        for (int round = 0; round < 100; round++)
            for (int block = 0; block < blocks; block++) hits[access(levels, block)]++;
        int loads = blocks * 100, cycles = 0;
        for (size_t i = 0; i < 4; i++) cycles += hits[i] * COST[i];
        std::cout << blocks << " blocks: L1 " << hits[0] << ", L2 " << hits[1] << ", L3 "
                  << hits[2] << ", DRAM " << hits[3] << ", about "
                  << (cycles + loads / 2) / loads << " cycles per load\n";
    }
}
```

```go
package main

import (
	"fmt"
	"slices"
)

var sizes = [3]int{4, 16, 64}
var cost = [4]int{5, 15, 60, 300}

func access(levels *[3][]int, block int) int {
	found := 0 // 3 = main memory
	for found < 3 && !slices.Contains(levels[found], block) {
		found++
	}
	for i := 0; i < min(found+1, 3); i++ { // keep a copy on the way back
		if at := slices.Index(levels[i], block); at >= 0 {
			levels[i] = slices.Delete(levels[i], at, at+1)
		}
		levels[i] = append(levels[i], block) // the last entry is the newest
		if len(levels[i]) > sizes[i] {
			levels[i] = levels[i][1:] // remove the least recently used
		}
	}
	return found
}

func main() {
	for _, blocks := range []int{4, 12, 50, 100} {
		var levels [3][]int
		var hits [4]int
		for round := 0; round < 100; round++ {
			for block := 0; block < blocks; block++ {
				hits[access(&levels, block)]++
			}
		}
		loads, cycles := blocks*100, 0
		for i, h := range hits {
			cycles += h * cost[i]
		}
		fmt.Printf("%d blocks: L1 %d, L2 %d, L3 %d, DRAM %d, about %d cycles per load\n",
			blocks, hits[0], hits[1], hits[2], hits[3], (cycles+loads/2)/loads)
	}
}
```

```js
const SIZES = [4, 16, 64], COST = [5, 15, 60, 300];

function access(levels, block) {
  let found = levels.findIndex(level => level.has(block));
  if (found < 0) found = 3;                                // 3 = main memory
  for (let i = 0; i < Math.min(found + 1, 3); i++) {       // keep a copy on the way back
    const level = levels[i];
    level.delete(block);
    level.add(block);                                      // the last entry is the newest
    if (level.size > SIZES[i]) level.delete(level.values().next().value); // least recently used
  }
  return found;
}

for (const blocks of [4, 12, 50, 100]) {
  const levels = SIZES.map(() => new Set());
  const hits = [0, 0, 0, 0];
  for (let round = 0; round < 100; round++)
    for (let block = 0; block < blocks; block++) hits[access(levels, block)]++;
  const loads = blocks * 100;
  const cycles = hits.reduce((sum, h, i) => sum + h * COST[i], 0);
  console.log(`${blocks} blocks: L1 ${hits[0]}, L2 ${hits[1]}, L3 ${hits[2]}, DRAM ${hits[3]}, ` +
    `about ${Math.floor((cycles + loads / 2) / loads)} cycles per load`);
}
```

```output
4 blocks: L1 396, L2 0, L3 0, DRAM 4, about 8 cycles per load
12 blocks: L1 0, L2 1188, L3 0, DRAM 12, about 18 cycles per load
50 blocks: L1 0, L2 0, L3 4950, DRAM 50, about 62 cycles per load
100 blocks: L1 0, L2 0, L3 0, DRAM 10000, about 300 cycles per load
```

The first round always goes to DRAM. After it, each working set lives completely in the first level that is large enough.

**What differs between the languages.** The same million integers need very different amounts of cache. An `int[]` in Java, a `vector<int>` in C++ or an `Int32Array` in JavaScript takes 4 MB. A Python list takes 8 MB for the pointers alone, and the number objects need about 28 bytes each on top. The compact version may fit into L3 where the other does not.

## What goes wrong
- **The data grows a little and the speed falls a lot.** A table grows from 28 MB to 40 MB on a machine with 32 MB of L3. Loops over it now read from DRAM. Fix: smaller types, only the needed columns, or work in blocks that fit.
- **The benchmark is too small.** A test with 1,000 rows runs in L1 or L2. Production has 10 million rows. Test with the real size.
- **"The CPU is at 95%, so we need a faster CPU."** The tools count waiting for memory as busy time. Look at instructions per cycle first, see [[cpu-pipeline]].
- **Noisy neighbours.** L3 and the memory channels are shared. Another container that scans a lot of data can push your data out, although each container has its own cores.

On Linux, `lscpu --caches` prints the levels and sizes of your machine.

## One level deeper
**Latency is not the whole story.** If one load at a time takes 100 ns for 64 bytes, a core gets only 0.64 GB per second. A single DDR4-3200 channel can deliver 25.6 GB per second. To use all of it, 25.6 × 100 / 64 = 40 blocks must be on the way at the same time. This is [[littles-law]] in hardware. A plain loop over an array comes close, because the core and its **prefetcher** (a circuit that loads ahead) start many loads early. A linked list cannot, because each address is inside the block before it. See [[latency-bandwidth]].

**Levels are not always copies of each other.** An *inclusive* L3 holds everything that is in L1 and L2. An *exclusive* one holds only what the others do not have, so the sizes add up. Intel's server chips moved from inclusive to non-inclusive L3 with Skylake-SP in 2017. There, the L3 mostly receives the blocks that L2 throws out.

**Address translation has its own hierarchy.** Programs use virtual addresses. The results of the translation are cached in the TLB. A program that jumps over a huge area can miss there too, and pay for extra memory reads. See [[virtual-memory]].

**On large servers, DRAM is not one level.** With two processor sockets, memory at the other socket is clearly slower than your own. See [[numa]].

The point that makes an answer very good: the same pattern repeats at every scale. A database [[buffer-pool]] is to the SSD what L3 is to DRAM. Redis is to the database what L2 is to L3. The question is always the same: does the working set fit, and what does a miss cost?

## Check yourself
? Why does a computer have three levels of cache, and not one large one?
! A large cache is slow, because of longer wires and more entries. A small one misses often. Several levels give a fast answer for the hottest data, and a medium answer for most of the rest.

? 98% of the loads hit L1 at 5 cycles, and 2% go to DRAM at 300 cycles. What is the average?
! 0.98 × 5 + 0.02 × 300 = 4.9 + 6 = 10.9 cycles. The 2% take more than half of the time.

? A service becomes two times slower in one week. No code changed and the traffic is the same. What could it be?
! The working set may have grown past a cache size, for example a table that no longer fits into L3. Compare the table size with the cache size, and compare the cache misses with an older measurement. A noisy neighbour is the second suspect.

? Why can a loop over an array read much faster than 64 bytes per 100 ns?
! The loads do not depend on each other, and the pattern is easy to predict. Many blocks are on the way at once. The time for one block stays 100 ns, but they overlap.
