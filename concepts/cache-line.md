short: A CPU cache never loads single bytes. It loads blocks of 64 bytes, called cache lines. Data that lies together arrives together, so the layout of your data decides how often the core must wait.
lessons: cpu-memory/2, cpu-memory/9, cpu-memory/13, cpu-memory/14
---
## In plain words
You need one egg. The shop sells eggs only in boxes of ten. You carry the box home, and the next nine eggs cost you no trip at all. If you need one egg, one apple and one candle, each from another shop, you walk three times and carry home a lot that you never use.

A **cache line** is such a box: a block of neighbouring bytes, 64 on most processors, that always moves between main memory and the caches as one piece. When a program reads one byte, the other 63 come with it. Good code uses them.

## Why it exists
A load from main memory takes about 100 ns, and most of that time is the way there and back. It does not matter much whether one byte or 64 bytes travel. So hardware brings more than you asked for and hopes that you need the rest soon. This works because programs have **locality**:

- **Spatial locality**: data next to the last access is probably used soon. Examples are the next array element and the next field of an object.
- **Temporal locality**: data that was used now is probably used again soon. Examples are a loop counter and the root of a tree.

Lines serve the first habit. Keeping lines in the [[memory-hierarchy]] serves the second.

There is also a cost reason. A cache must store for each entry which address it came from. This **tag** and some state bits need roughly 6 bytes. For an entry of 4 bytes, the label would be larger than the content. For 64 bytes, it adds about 9%.

## How it works
Memory is divided into fixed blocks. Line 0 holds the bytes 0 to 63, line 1 the bytes 64 to 127, and so on. The borders never move. To find the line of an address, divide by 64 and drop the rest.

```cells
Line 0: *byte 0, 1, 2, ... , 62, 63
Line 1: *byte 64, 65, 66, ... , 126, 127
Line 2: *byte 128, 129, 130, ... , 190, 191
```

What happens at `x = a[0]`, if `a` is an array of 4-byte integers that starts at a line border:

```seq
Core -> L1 cache: give me 4 bytes at address 4096
L1 cache -> Memory: miss, send line 64
Memory --> L1 cache: all bytes from 4096 to 4159
L1 cache --> Core: 4 bytes
Core -> L1 cache: give me 4 bytes at address 4100
L1 cache --> Core: hit, the line is already here
```

1. The first element misses. The whole line is loaded, with 16 integers in it.
2. The next 15 elements hit. So a walk through the array misses once per 16 reads.
3. A write works on the line too. The line is loaded first, then changed in the cache, marked as **dirty**, and written back later as a whole.

If you read only every 16th integer, each read needs a new line. You do 1/16 of the work, but you load the same number of lines.

## Worked example
A record has 24 bytes. An array of them starts at address 0. Which records cross a line border?

| Record | Bytes | Lines |
|---|---|---|
| 0 | 0 to 23 | 0 |
| 1 | 24 to 47 | 0 |
| 2 | 48 to 71 | **0 and 1** |
| 3 | 72 to 95 | 1 |
| 4 | 96 to 119 | 1 |
| 5 | 120 to 143 | **1 and 2** |
| 6 | 144 to 167 | 2 |
| 7 | 168 to 191 | 2 |

Then the pattern repeats: 8 records use 3 lines, and 2 of 8 records need two lines.

Should you add 8 unused bytes, so that a record has 32 bytes and never crosses a border?

| | 24 bytes | 32 bytes |
|---|---|---|
| Lines to scan 8 records | 3 | 4 |
| Average lines to read one random record | 10 / 8 = 1.25 | 1 |

The smaller record wins for scans, the padded one wins for random lookups. There is no best layout without knowing the access pattern.

## In code
This is a simulation. It counts how many lines are loaded into a tiny cache of 8 lines, while a program reads two 8-byte fields from each of 1,000 orders. A full order has 96 bytes. The last two cases keep the two fields in an array of their own, 16 bytes per order.

```python
from collections import OrderedDict

LINE, CACHE_LINES, ORDERS = 64, 8, 1000

def report(name, addresses):
    cache, loads = OrderedDict(), 0
    for address in addresses:
        line = address // LINE
        if line not in cache:
            loads += 1
            if len(cache) == CACHE_LINES:
                cache.popitem(last=False)       # remove the least recently used line
        cache[line] = True
        cache.move_to_end(line)
    used = len(addresses) * 8 * 100 // (loads * LINE)
    print(f"{name}: {loads} lines loaded, {used}% of the bytes used")

def visit(record_size, second_field, step=1):
    result = []
    for i in range(ORDERS):
        start = i * step % ORDERS * record_size # step 617 visits every order once, but jumps
        result += [start, start + second_field]
    return result

report("fields far apart", visit(96, 80))
report("fields side by side", visit(96, 8))
report("own array", visit(16, 8))
report("own array, jumping", visit(16, 8, 617))
```

```java
import java.util.*;

public class Main {
    static final int LINE = 64, CACHE_LINES = 8, ORDERS = 1000;

    static void report(String name, int[] addresses) {
        var cache = new LinkedHashSet<Integer>();
        int loads = 0;
        for (int address : addresses) {
            int line = address / LINE;
            if (!cache.remove(line)) {
                loads++;
                if (cache.size() == CACHE_LINES) cache.removeFirst();   // the least recently used
            }
            cache.add(line);                           // the last one is the newest
        }
        int used = addresses.length * 8 * 100 / (loads * LINE);
        System.out.println(name + ": " + loads + " lines loaded, " + used + "% of the bytes used");
    }

    static int[] visit(int recordSize, int secondField, int step) {
        int[] result = new int[ORDERS * 2];
        for (int i = 0; i < ORDERS; i++) {
            int start = i * step % ORDERS * recordSize;   // step 617 visits all orders, but jumps
            result[2 * i] = start;
            result[2 * i + 1] = start + secondField;
        }
        return result;
    }

    public static void main(String[] args) {
        report("fields far apart", visit(96, 80, 1));
        report("fields side by side", visit(96, 8, 1));
        report("own array", visit(16, 8, 1));
        report("own array, jumping", visit(16, 8, 617));
    }
}
```

```cpp
#include <algorithm>
#include <deque>
#include <iostream>
#include <string>
#include <vector>

constexpr size_t LINE = 64, CACHE_LINES = 8, ORDERS = 1000;

void report(const std::string& name, const std::vector<size_t>& addresses) {
    std::deque<size_t> cache;                             // front = newest
    size_t loads = 0;
    for (size_t address : addresses) {
        size_t line = address / LINE;
        auto it = std::ranges::find(cache, line);
        if (it != cache.end()) {
            cache.erase(it);
        } else {
            loads++;
            if (cache.size() == CACHE_LINES) cache.pop_back();   // the least recently used
        }
        cache.push_front(line);
    }
    size_t used = addresses.size() * 8 * 100 / (loads * LINE);
    std::cout << name << ": " << loads << " lines loaded, " << used << "% of the bytes used\n";
}

std::vector<size_t> visit(size_t record_size, size_t second_field, size_t step = 1) {
    std::vector<size_t> result;
    for (size_t i = 0; i < ORDERS; i++) {
        size_t start = i * step % ORDERS * record_size;   // step 617 visits all orders, but jumps
        result.push_back(start);
        result.push_back(start + second_field);
    }
    return result;
}

int main() {
    report("fields far apart", visit(96, 80));
    report("fields side by side", visit(96, 8));
    report("own array", visit(16, 8));
    report("own array, jumping", visit(16, 8, 617));
}
```

```go
package main

import (
	"fmt"
	"slices"
)

const (
	line       = 64
	cacheLines = 8
	orders     = 1000
)

func report(name string, addresses []int) {
	var cache []int // the last entry is the newest
	loads := 0
	for _, address := range addresses {
		l := address / line
		if at := slices.Index(cache, l); at >= 0 {
			cache = slices.Delete(cache, at, at+1)
		} else {
			loads++
			if len(cache) == cacheLines {
				cache = cache[1:] // remove the least recently used line
			}
		}
		cache = append(cache, l)
	}
	used := len(addresses) * 8 * 100 / (loads * line)
	fmt.Printf("%s: %d lines loaded, %d%% of the bytes used\n", name, loads, used)
}

func visit(recordSize, secondField, step int) []int {
	var result []int
	for i := 0; i < orders; i++ {
		start := i * step % orders * recordSize // step 617 visits every order once, but jumps
		result = append(result, start, start+secondField)
	}
	return result
}

func main() {
	report("fields far apart", visit(96, 80, 1))
	report("fields side by side", visit(96, 8, 1))
	report("own array", visit(16, 8, 1))
	report("own array, jumping", visit(16, 8, 617))
}
```

```js
const LINE = 64, CACHE_LINES = 8, ORDERS = 1000;

function report(name, addresses) {
  const cache = new Set();                            // the last entry is the newest
  let loads = 0;
  for (const address of addresses) {
    const line = Math.floor(address / LINE);
    if (!cache.delete(line)) {
      loads++;
      if (cache.size === CACHE_LINES) cache.delete(cache.values().next().value);
    }
    cache.add(line);
  }
  const used = Math.floor(addresses.length * 8 * 100 / (loads * LINE));
  console.log(`${name}: ${loads} lines loaded, ${used}% of the bytes used`);
}

function visit(recordSize, secondField, step = 1) {
  const result = [];
  for (let i = 0; i < ORDERS; i++) {
    const start = i * step % ORDERS * recordSize;     // step 617 visits every order once, but jumps
    result.push(start, start + secondField);
  }
  return result;
}

report('fields far apart', visit(96, 80));
report('fields side by side', visit(96, 8));
report('own array', visit(16, 8));
report('own array, jumping', visit(16, 8, 617));
```

```output
fields far apart: 1500 lines loaded, 16% of the bytes used
fields side by side: 1000 lines loaded, 25% of the bytes used
own array: 250 lines loaded, 100% of the bytes used
own array, jumping: 1000 lines loaded, 25% of the bytes used
```

The program reads the same 16,000 bytes in all four cases. Only the layout and the order change.

**What differs between the languages.** In C, C++ and Go, an array of structs is one block, and the fields stay in the order that you wrote. In Java, an `Order[]` holds references, each object lies elsewhere, and the JVM chooses the field order. Python lists and JavaScript arrays of objects also hold references. There, use number arrays instead: `array`, numpy or `Float64Array`.

## What goes wrong
- **Hot and cold fields are mixed.** Each request needs 3 of 30 fields, but they are spread over three lines. Put the hot fields next to each other, or move the cold ones into a second object. See [[struct-of-arrays]].
- **A matrix is read in the wrong direction.** In C, a row is stored in one piece. A loop down the columns needs a new line for each element. Swap the two loops.
- **Small objects behind pointers.** Each node of a [[linked-list]] can lie in its own line. You load 64 bytes to use 16, and the next address is unknown until the line is there. Prefer an array.
- **Two threads write to neighbours.** The variables are different, but the line is the same, so the cores take it from each other all the time. This is [[false-sharing]].

| Choose | When |
|---|---|
| Compact records | You scan many of them |
| Records padded to 32 or 64 bytes | You look up single records at random places |
| One array per field | Loops use few fields of many records |

## One level deeper
**The size is a compromise.** Larger lines need fewer tags and help sequential reads. They also waste bandwidth on random reads and make false sharing more likely. x86 and most ARM servers use 64 bytes, Apple's M chips 128. The value 64 also fits the memory chips: one burst of a DDR4 module delivers 8 × 8 = 64 bytes. On Linux, `getconf LEVEL1_DCACHE_LINESIZE` prints the size.

**The prefetcher hides part of the problem.** The core notices when you walk through lines in order and loads the next ones early. So a scan can be fast although every line comes from DRAM. For jumps there is no such help. That is why order matters even more than the count of lines suggests.

**Data structures are built around lines.** Modern hash tables keep a small group of one-byte hash hints together and compare them all at once. Go's `map` has worked this way since version 1.24, with groups of 8 slots. A [[b-tree]] in memory beats a binary tree for the same reason: one node holds many keys side by side, so fewer lines are touched per search.

**Aligned is not the same as fitting.** An 8-byte value at a multiple of 8 never crosses a border. A 24-byte struct can be correctly aligned and still cross one, as the table above shows. Only sizes that divide 64 are safe, and only if the array itself starts at a multiple of the size. In C++, `alignas(64)` asks for that.

The subtle point: big-O counts operations, but the machine pays for lines. Two O(n) loops over the same data can differ by a factor of ten or more, only because one uses whole lines in order and the other does not.

## Check yourself
? You read one `int` from memory. How many bytes does the hardware move?
! A whole line, 64 bytes on most machines. The other 60 bytes are free if you need them soon, and wasted if not.

? An array has 1,000 numbers of 8 bytes and starts at a line border. How many lines does a full walk load?
! 8,000 / 64 = 125 lines. One line holds 8 numbers, so 1 of 8 reads misses, if there is no prefetching.

? A loop reads every 16th `int` of a large array. A colleague changes it to every 8th. The loop does twice as many additions, but takes almost the same time. Why?
! 16 integers fill one line. With step 16 each line is used once, with step 8 twice. The number of loaded lines is the same, and loading lines is what takes the time.

? In the simulation, why does the array of its own lose its advantage when the program jumps?
! A line holds four orders. With jumps, the line is gone from the small cache before the other three are needed. Each visit loads a line again and uses only 16 of its 64 bytes.
