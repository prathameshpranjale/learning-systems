short: A cache line cannot go to any place in the cache. Its address selects one small group of places, called a set. This makes the search fast, but lines that share a set can push each other out while the rest is empty.
lessons: cpu-memory/3, cpu-memory/2, cpu-memory/6
---
## In plain words
A cloakroom has 800 hooks. If coats could hang anywhere, the attendant would have to look at all of them to find yours. So there is a rule: the last two digits of your ticket choose one of 100 rails, and each rail has 8 hooks. Now the search is quick. But if nine guests have tickets for the same rail, one coat must go, even when all other rails are empty.

A **set-associative cache** works like this. A part of the address chooses a **set**, and the line may take any of the few places in it. These places are called **ways**. A cache with 8 places per set is "8-way set associative".

## Why it exists
A cache holds copies of [[cache-line|cache lines]] from all over the memory. On each load it must answer in about a nanosecond: do I have this line, and where?

There are two extreme designs:

- **Fully associative**: a line may go anywhere. No place is wasted, but the hardware must compare the address with every entry at the same time. For 512 lines, that means 512 comparisons per load. This costs too much power and time. Only very small structures, such as some first-level TLBs, can do it.
- **Direct mapped**: each line has exactly one possible place. One comparison is enough. But two busy lines with the same place remove each other on every access.

A set-associative cache is the compromise: few comparisons, but some choice.

## How it works
The hardware cuts the address into three parts. This is the split for an L1 cache of 32 KB with 8 ways and lines of 64 bytes:

```fields
Tag (all bits above):36, Set index:6, Offset:6
```

The sizes follow from the cache: 32,768 bytes / 64 bytes per line = 512 lines. 512 lines / 8 ways = 64 sets. Then 64 bytes need 6 offset bits, and 64 sets need 6 index bits.

### A lookup
1. The **set index** selects one of the 64 sets.
2. The hardware compares the **tag** of the address with the 8 tags in this set, all at the same time.
3. If one is equal and the entry is valid, it is a hit. The **offset** says which bytes of the line to return.
4. If none is equal, it is a miss. The line comes from the next level and must go into this set. If all 8 ways are full, one line of this set is removed.

```flow
Address > Index selects set 25 > Compare 8 tags at once > Equal: hit, use the offset
Address > Index selects set 25 > Compare 8 tags at once > None equal: miss, replace one of the 8
```

The victim is always from the same set. A much older line in another set stays, because the new line may not go there.

### Three names for a miss
- **Cold miss**: the first use of a line. No cache can avoid it without loading ahead.
- **Capacity miss**: the program uses more lines than the whole cache has.
- **Conflict miss**: there is room elsewhere, but the set is full. Only this one is caused by the mapping.

## Worked example
Take the cache from above. Offset and index have 12 bits together, which are exactly the last three hexadecimal digits of an address.

| Address | Last 12 bits | Set index | Offset | Tag |
|---|---|---|---|---|
| 0x12345678 | 011001 111000 | 25 | 56 | 0x12345 |
| 0x12346678 | 011001 111000 | 25 | 56 | 0x12346 |
| 0x123456B8 | 011010 111000 | 26 | 56 | 0x12345 |

The first two addresses are 0x1000 = 4,096 bytes apart. They land in the **same set**. The third is only 64 bytes after the first and lands in the next set. Neighbours spread out, and lines at a distance of 4,096 bytes collide.

Now a program reads nine lines, each 4,096 bytes after the one before, again and again. All nine want one set with 8 ways. If the cache removes the least recently used line, the ninth line removes the first, then the first comes back and removes the second, and so on. **Every access misses**, although nine lines are only 576 bytes and the cache has 32 KB.

## In code
This is a simulation of a 32 KB cache with [[lru]] replacement in each set. It walks 100 times over a group of lines. "512 ways" means one single set, so it is the fully associative version.

```python
from collections import OrderedDict

LINE, TOTAL_LINES = 64, 512                     # 512 lines of 64 bytes = 32 KB

def hits(ways, lines, distance):
    sets = [OrderedDict() for _ in range(TOTAL_LINES // ways)]
    found = 0
    for _ in range(100):
        for i in range(lines):
            block = i * distance // LINE
            chosen, tag = sets[block % len(sets)], block // len(sets)
            if tag in chosen:
                found += 1
            elif len(chosen) == ways:
                chosen.popitem(last=False)      # the victim comes from this set only
            chosen[tag] = True
            chosen.move_to_end(tag)
    return found

for ways, lines, distance in [(8, 8, 4096), (8, 9, 4096), (8, 9, 4160), (512, 9, 4096),
                              (8, 520, 64), (512, 520, 64)]:
    print(f"{ways} ways, {lines} lines, {distance} bytes apart: "
          f"{hits(ways, lines, distance)} hits of {lines * 100}")
```

```java
import java.util.*;

public class Main {
    static final int LINE = 64, TOTAL_LINES = 512;          // 512 lines of 64 bytes = 32 KB

    static int hits(int ways, int lines, int distance) {
        int setCount = TOTAL_LINES / ways, found = 0;
        var sets = new ArrayList<LinkedHashSet<Integer>>();
        for (int i = 0; i < setCount; i++) sets.add(new LinkedHashSet<>());
        for (int round = 0; round < 100; round++) {
            for (int i = 0; i < lines; i++) {
                int block = i * distance / LINE, tag = block / setCount;
                var chosen = sets.get(block % setCount);
                if (chosen.remove(tag)) found++;
                else if (chosen.size() == ways) chosen.removeFirst(); // only from this set
                chosen.add(tag);                                       // the last one is the newest
            }
        }
        return found;
    }

    public static void main(String[] args) {
        int[][] cases = {{8, 8, 4096}, {8, 9, 4096}, {8, 9, 4160}, {512, 9, 4096},
                {8, 520, 64}, {512, 520, 64}};
        for (int[] c : cases)
            System.out.printf("%d ways, %d lines, %d bytes apart: %d hits of %d%n",
                    c[0], c[1], c[2], hits(c[0], c[1], c[2]), c[1] * 100);
    }
}
```

```cpp
#include <algorithm>
#include <deque>
#include <iostream>
#include <vector>

constexpr size_t LINE = 64, TOTAL_LINES = 512;            // 512 lines of 64 bytes = 32 KB

size_t hits(size_t ways, size_t lines, size_t distance) {
    std::vector<std::deque<size_t>> sets(TOTAL_LINES / ways);   // front = newest
    size_t found = 0;
    for (int round = 0; round < 100; round++) {
        for (size_t i = 0; i < lines; i++) {
            size_t block = i * distance / LINE, tag = block / sets.size();
            auto& chosen = sets[block % sets.size()];
            auto it = std::ranges::find(chosen, tag);
            if (it != chosen.end()) {
                found++;
                chosen.erase(it);
            } else if (chosen.size() == ways) {
                chosen.pop_back();                        // the victim comes from this set only
            }
            chosen.push_front(tag);
        }
    }
    return found;
}

int main() {
    struct Case { size_t ways, lines, distance; };
    for (auto [ways, lines, distance] : std::vector<Case>{
             {8, 8, 4096}, {8, 9, 4096}, {8, 9, 4160}, {512, 9, 4096},
             {8, 520, 64}, {512, 520, 64}})
        std::cout << ways << " ways, " << lines << " lines, " << distance << " bytes apart: "
                  << hits(ways, lines, distance) << " hits of " << lines * 100 << "\n";
}
```

```go
package main

import (
	"fmt"
	"slices"
)

const line, totalLines = 64, 512 // 512 lines of 64 bytes = 32 KB

func hits(ways, lines, distance int) int {
	sets := make([][]int, totalLines/ways) // in each set, the last tag is the newest
	found := 0
	for round := 0; round < 100; round++ {
		for i := 0; i < lines; i++ {
			block := i * distance / line
			index, tag := block%len(sets), block/len(sets)
			chosen := sets[index]
			if at := slices.Index(chosen, tag); at >= 0 {
				found++
				chosen = slices.Delete(chosen, at, at+1)
			} else if len(chosen) == ways {
				chosen = chosen[1:] // the victim comes from this set only
			}
			sets[index] = append(chosen, tag)
		}
	}
	return found
}

func main() {
	cases := [][3]int{{8, 8, 4096}, {8, 9, 4096}, {8, 9, 4160}, {512, 9, 4096},
		{8, 520, 64}, {512, 520, 64}}
	for _, c := range cases {
		fmt.Printf("%d ways, %d lines, %d bytes apart: %d hits of %d\n",
			c[0], c[1], c[2], hits(c[0], c[1], c[2]), c[1]*100)
	}
}
```

```js
const LINE = 64, TOTAL_LINES = 512;                 // 512 lines of 64 bytes = 32 KB

function hits(ways, lines, distance) {
  const sets = Array.from({ length: TOTAL_LINES / ways }, () => new Set());
  let found = 0;
  for (let round = 0; round < 100; round++) {
    for (let i = 0; i < lines; i++) {
      const block = Math.floor(i * distance / LINE);
      const tag = Math.floor(block / sets.length), chosen = sets[block % sets.length];
      if (chosen.delete(tag)) found++;
      else if (chosen.size === ways) {
        chosen.delete(chosen.values().next().value); // the victim comes from this set only
      }
      chosen.add(tag);                               // the last one is the newest
    }
  }
  return found;
}

const cases = [[8, 8, 4096], [8, 9, 4096], [8, 9, 4160], [512, 9, 4096],
  [8, 520, 64], [512, 520, 64]];
for (const [ways, lines, distance] of cases) {
  console.log(`${ways} ways, ${lines} lines, ${distance} bytes apart: ` +
    `${hits(ways, lines, distance)} hits of ${lines * 100}`);
}
```

```output
8 ways, 8 lines, 4096 bytes apart: 792 hits of 800
8 ways, 9 lines, 4096 bytes apart: 0 hits of 900
8 ways, 9 lines, 4160 bytes apart: 891 hits of 900
512 ways, 9 lines, 4096 bytes apart: 891 hits of 900
8 ways, 520 lines, 64 bytes apart: 44352 hits of 52000
512 ways, 520 lines, 64 bytes apart: 0 hits of 52000
```

Lines 1 to 3 show the sharp step: one more line in the same set, and all hits are gone. A distance of 4,160 bytes puts each line into another set, and the hits return. Line 4 proves that these were conflict misses. The last two lines are explained below.

**What differs between the languages.** You control distances only where you control the layout: in C, C++ and Go with arrays and padding, in Java and JavaScript with arrays of numbers. Separate objects in Java, Python and JavaScript are placed by the runtime, so you cannot plan their sets.

## What goes wrong
- **A size that is a power of two is slow.** In a matrix with 1,024 columns of 4 bytes, each row has 4,096 bytes, so a whole column falls into one L1 set. Add some unused columns, for example 16.
- **Several large arrays are read together.** If more than 8 arrays start at the same offset in a page, then `a[i]`, `b[i]`, `c[i]` and so on want the same L1 set at every step. Shift each array by a few lines, or join them into one array of records.
- **"The data is smaller than the cache, so it fits."** This is true only if the lines are spread over the sets.
- **The same mistake in software.** A cache built as `table[hash(key) % 1024]` with one entry per slot is direct mapped. Two busy keys can remove each other for ever. Give each slot 4 or 8 entries.

## One level deeper
**Why 32 KB with 8 ways, or 48 KB with 12?** Programs use virtual addresses, but the tags are physical. The translation changes only the bits above the page offset, and a 4 KB page has 12 offset bits. If index and offset fit into these 12 bits, the cache can read the set while the translation still runs. Then one way can hold at most 4 KB, and a larger L1 needs more ways: 8 × 4 = 32 KB (AMD Zen 4), 12 × 4 = 48 KB (Intel Golden Cove). See [[virtual-memory]].

**L2 and L3 use physical addresses.** Their index has more bits than the page offset, so it depends on which physical page the operating system gave you. Intel also spreads addresses over the parts of its L3 with a hash that it does not document.

**Real replacement is not exact LRU.** Many designs approximate it with a few bits per set. The step from 8 to 9 lines is then less extreme than in the simulation.

**Ways can be shared out.** With Intel's Cache Allocation Technology, an administrator can reserve some L3 ways for a group of processes, on Linux through `resctrl`.

The subtle point is in the last two output lines. More freedom is not always better. A loop over 520 lines is slightly too large for 512 places. The fully associative LRU cache always removes exactly the line that is needed next, so it never hits. With 64 sets, only 8 sets get nine lines and fail. The other 56 sets hold their 8 lines and always hit after the first round. Conflict misses come from the mapping, but the replacement rule can do more damage.

## Check yourself
? What do the three parts of an address do in a cache?
! The offset selects the bytes inside the line. The index selects the set. The tag is stored with the line and is compared, to know which line is really there.

? A cache has 256 KB, lines of 64 bytes and 4 ways. How many sets, and how many index bits?
! 262,144 / 64 = 4,096 lines. 4,096 / 4 = 1,024 sets. 2 to the power of 10 is 1,024, so 10 bits.

? How do you tell a conflict miss from a capacity miss?
! Ask whether a fully associative cache of the same size would hit. If yes, it was a conflict. In practice, change the distance between the data a little. If the misses disappear, it was a conflict.

? An image filter that works down the columns is three times slower for a width of 4,096 pixels than for 4,160. Why?
! With 1 or 4 bytes per pixel, the rows are a multiple of 4,096 bytes apart. All pixels of one column then share one L1 set, and lines are removed before they are used again. Add padding to each row, or process the image in small blocks.
