short: Page reclaim is how Linux gets memory back when RAM runs low. Swap is the place on disk where it can put program data that has no file behind it, so that idle data can leave RAM.
lessons: linux/21, linux/11, linux/22
---
## In plain words
Your desk is full, and you need room for a new paper. A printed page of a book can go into the bin, because the book is on the shelf. Your own handwritten notes cannot: they exist only once. If you have a drawer, you can put old notes there and take them out later. Without a drawer, they stay on the desk for ever.

**Page reclaim** is the clearing of the desk: the kernel frees pages of RAM for new use. The handwritten notes are the data of your programs. **Swap** is the drawer: an area on disk for pages that have no file to go back to.

## Why it exists
RAM holds two kinds of pages, and they leave in different ways:

- **File pages** are copies of data on disk. They form the [[page-cache]] and also contain the code of programs. A clean one can be dropped at once. A changed one, called dirty, must be written to its file first.
- **Anonymous pages** are the heap, the stacks and other data that a program made itself. No file contains them.

Without swap, the kernel can only take file pages. Imagine a service that reads 2 GB of settings at the start and then never looks at them. These 2 GB block RAM for months, while files that are read each second are thrown out for lack of space. Swap lets the idle data leave, so that RAM holds what is in use.

Swap is not extra RAM. An SSD needs about 0.1 ms for a random read, and RAM about 0.0001 ms. A program whose **active** data lives in swap is about a thousand times slower at these points.

## How it works
### When does reclaim start?
The kernel keeps a small reserve of free pages, with three marks: high, low and min.

1. Free memory falls below **low**. The kernel thread `kswapd` wakes up and frees pages in the background, until the **high** mark is reached.
2. Free memory falls to **min**. Now the program that asks for a page must help to free pages before it goes on. This is **direct reclaim**. A request can suddenly take many milliseconds longer.
3. Nothing more can be freed. The [[oom-killer]] ends a process.

### Which page goes?
The kernel keeps separate lists for anonymous and file pages, sorted roughly by their last use. This is an approximation of [[lru]]. The last section shows how the kernel can know the use at all.

```graph
node Full RAM 0 1
node Clean file page 1 0
node Dirty file page 1 1
node Anonymous page 1 2
node Free page 3 0 store
node File on disk 3 1 store
node Swap area 3 2 store
Full RAM -> Clean file page
Full RAM -> Dirty file page
Full RAM -> Anonymous page
Clean file page -> Free page: drop
Dirty file page -> File on disk: write, then drop
Anonymous page -> Swap area: write, then drop
```

### The way back
The page table remembers the place in the swap area. When the program touches the page again, a [[page-fault]] occurs. The kernel finds a free page, reads the data back, and the program goes on. Because a disk is involved, this is a **major** fault.

### Swappiness
**Swappiness** (`vm.swappiness`, 0 to 200, default 60) tells the kernel how costly swap is compared with reading a file again. At 100, both cost the same. A lower value makes the kernel prefer file pages. It is **not** "start to swap at 60% memory use".

## Worked example
RAM has room for 6 pages. A program fills 3 pages of its heap (A1, A2, A3) and does not use them again. Then it reads the same 4 pages of a file (F1 to F4) in a loop, 5 times, so 20 reads.

**Without swap.** The heap pages cannot leave. Only 3 places remain for 4 file pages.

| Read | Action | File pages in RAM |
|---|---|---|
| F1, F2, F3 | 3 disk reads | F1 F2 F3 |
| F4 | disk read, F1 is dropped | F2 F3 F4 |
| F1 | disk read, F2 is dropped | F3 F4 F1 |
| F2 | disk read, F3 is dropped | F4 F1 F2 |

Each page is dropped just before it is needed. All 20 reads go to the disk.

**With swap.** At the first read of F4, the page that was idle longest is A1. It is written to swap once, and all four file pages fit. The other 16 reads need no disk. Total: 4 file reads + 1 swap write = **5** disk operations and not 20.

So swap made this program faster. Now the opposite: the program uses 8 heap pages in a loop, and RAM still has 6. Each page is in swap when its turn comes. Every step costs a write and a read. This is **thrashing**: much movement, hardly any work.

## In code
A simulation of both cases and of the thrashing loop. It uses one exact LRU list, and it writes a heap page to swap every time that it leaves. The real kernel has separate lists and can skip the write if swap still has an unchanged copy.

```python
from collections import OrderedDict

FRAMES = 6

def run(title, pages, swap_on):
    ram, swapped = OrderedDict(), set()             # ram: the oldest page comes first
    count = {"file reads": 0, "swap out": 0, "swap in": 0}
    for page in pages:
        if page in ram:
            ram.move_to_end(page)
            continue
        if len(ram) == FRAMES:                      # reclaim: the oldest page that may leave
            victim = next(p for p in ram if swap_on or p[0] == "F")
            del ram[victim]
            if victim[0] == "A":                    # no file behind it, so it must be saved
                swapped.add(victim)
                count["swap out"] += 1
        if page[0] == "F":
            count["file reads"] += 1
        elif page in swapped:
            swapped.remove(page)
            count["swap in"] += 1
        ram[page] = True
    print(f"{title}:", ", ".join(f"{k} {v}" for k, v in count.items()))

idle_heap = ["A1", "A2", "A3"] + ["F1", "F2", "F3", "F4"] * 5
large_heap = [f"A{i}" for i in range(1, 9)] * 5
run("idle heap, no swap", idle_heap, False)
run("idle heap, swap", idle_heap, True)
run("heap too large, swap", large_heap, True)
```

```java
import java.util.*;

public class Main {
    static final int FRAMES = 6;

    static void run(String title, List<String> pages, boolean swapOn) {
        var ram = new LinkedHashSet<String>();      // the oldest page comes first
        var swapped = new HashSet<String>();
        int fileReads = 0, swapOut = 0, swapIn = 0;
        for (String page : pages) {
            if (ram.remove(page)) {                 // a hit: it becomes the newest
                ram.add(page);
                continue;
            }
            if (ram.size() == FRAMES) {             // reclaim: the oldest that may leave
                String victim = ram.stream()
                    .filter(p -> swapOn || p.startsWith("F")).findFirst().orElseThrow();
                ram.remove(victim);
                if (victim.startsWith("A")) {       // no file behind it: save it
                    swapped.add(victim);
                    swapOut++;
                }
            }
            if (page.startsWith("F")) fileReads++;
            else if (swapped.remove(page)) swapIn++;
            ram.add(page);
        }
        System.out.printf("%s: file reads %d, swap out %d, swap in %d\n",
            title, fileReads, swapOut, swapIn);
    }

    public static void main(String[] args) {
        var idleHeap = new ArrayList<>(List.of("A1", "A2", "A3"));
        var largeHeap = new ArrayList<String>();
        for (int round = 0; round < 5; round++) {
            idleHeap.addAll(List.of("F1", "F2", "F3", "F4"));
            for (int i = 1; i <= 8; i++) largeHeap.add("A" + i);
        }
        run("idle heap, no swap", idleHeap, false);
        run("idle heap, swap", idleHeap, true);
        run("heap too large, swap", largeHeap, true);
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <list>
#include <set>
#include <string>
#include <vector>

constexpr size_t frames = 6;

void run(const std::string& title, const std::vector<std::string>& pages, bool swap_on) {
    std::list<std::string> ram;                      // the oldest page is at the front
    std::set<std::string> swapped;
    int file_reads = 0, swap_out = 0, swap_in = 0;
    for (const auto& page : pages) {
        if (auto it = std::find(ram.begin(), ram.end(), page); it != ram.end()) {
            ram.splice(ram.end(), ram, it);          // a hit: it becomes the newest
            continue;
        }
        if (ram.size() == frames) {                  // reclaim: the oldest that may leave
            auto victim = std::find_if(ram.begin(), ram.end(),
                [&](const auto& p) { return swap_on || p[0] == 'F'; });
            if ((*victim)[0] == 'A') {               // no file behind it: save it
                swapped.insert(*victim);
                ++swap_out;
            }
            ram.erase(victim);
        }
        if (page[0] == 'F') ++file_reads;
        else if (swapped.erase(page)) ++swap_in;
        ram.push_back(page);
    }
    std::cout << title << ": file reads " << file_reads << ", swap out " << swap_out
              << ", swap in " << swap_in << "\n";
}

int main() {
    std::vector<std::string> idle_heap{"A1", "A2", "A3"}, large_heap;
    for (int round = 0; round < 5; round++) {
        for (int i = 1; i <= 4; i++) idle_heap.push_back("F" + std::to_string(i));
        for (int i = 1; i <= 8; i++) large_heap.push_back("A" + std::to_string(i));
    }
    run("idle heap, no swap", idle_heap, false);
    run("idle heap, swap", idle_heap, true);
    run("heap too large, swap", large_heap, true);
}
```

```go
package main

import (
	"fmt"
	"slices"
)

const frames = 6

func run(title string, pages []string, swapOn bool) {
	var ram []string // the oldest page comes first
	swapped := map[string]bool{}
	fileReads, swapOut, swapIn := 0, 0, 0
	for _, page := range pages {
		if i := slices.Index(ram, page); i >= 0 { // a hit: it becomes the newest
			ram = append(slices.Delete(ram, i, i+1), page)
			continue
		}
		if len(ram) == frames { // reclaim: the oldest page that may leave
			i := slices.IndexFunc(ram, func(p string) bool { return swapOn || p[0] == 'F' })
			if victim := ram[i]; victim[0] == 'A' { // no file behind it: save it
				swapped[victim] = true
				swapOut++
			}
			ram = slices.Delete(ram, i, i+1)
		}
		if page[0] == 'F' {
			fileReads++
		} else if swapped[page] {
			delete(swapped, page)
			swapIn++
		}
		ram = append(ram, page)
	}
	fmt.Printf("%s: file reads %d, swap out %d, swap in %d\n",
		title, fileReads, swapOut, swapIn)
}

func main() {
	idleHeap, largeHeap := []string{"A1", "A2", "A3"}, []string{}
	for round := 0; round < 5; round++ {
		idleHeap = append(idleHeap, "F1", "F2", "F3", "F4")
		for i := 1; i <= 8; i++ {
			largeHeap = append(largeHeap, fmt.Sprint("A", i))
		}
	}
	run("idle heap, no swap", idleHeap, false)
	run("idle heap, swap", idleHeap, true)
	run("heap too large, swap", largeHeap, true)
}
```

```js
const FRAMES = 6;

function run(title, pages, swapOn) {
  const ram = new Set();                 // keeps insertion order: the oldest comes first
  const swapped = new Set();
  let fileReads = 0, swapOut = 0, swapIn = 0;
  for (const page of pages) {
    if (ram.delete(page)) {              // a hit: it becomes the newest
      ram.add(page);
      continue;
    }
    if (ram.size === FRAMES) {           // reclaim: the oldest page that may leave
      const victim = [...ram].find((p) => swapOn || p[0] === 'F');
      ram.delete(victim);
      if (victim[0] === 'A') {           // no file behind it: save it
        swapped.add(victim);
        swapOut++;
      }
    }
    if (page[0] === 'F') fileReads++;
    else if (swapped.delete(page)) swapIn++;
    ram.add(page);
  }
  console.log(`${title}: file reads ${fileReads}, swap out ${swapOut}, swap in ${swapIn}`);
}

const idleHeap = ['A1', 'A2', 'A3'];
const largeHeap = [];
for (let round = 0; round < 5; round++) {
  idleHeap.push('F1', 'F2', 'F3', 'F4');
  for (let i = 1; i <= 8; i++) largeHeap.push('A' + i);
}
run('idle heap, no swap', idleHeap, false);
run('idle heap, swap', idleHeap, true);
run('heap too large, swap', largeHeap, true);
```

```output
idle heap, no swap: file reads 20, swap out 0, swap in 0
idle heap, swap: file reads 4, swap out 1, swap in 0
heap too large, swap: file reads 0, swap out 34, swap in 32
```

**What differs between the languages.** Garbage collection makes swap more dangerous. A full collection in Java, Go or Node.js visits the live objects of the heap, also those that the program has not used for hours. If they are in swap, they must come back, and a collection of milliseconds can take seconds. C++ touches only what your code touches.

## What goes wrong
- **"Swap is used, so we have a problem."** Used swap can be idle data that left weeks ago. Look at the **movement**: `si` and `so` in `vmstat 1`. If both stay above zero, active data does not fit into RAM.
- **The machine thrashes.** Everything is slow, SSH hardly answers, and CPU use is low. Stop or limit the memory user, and run fewer jobs in parallel.
- **"We turned swap off, so it cannot thrash."** It can. The kernel then drops file pages, also the code of running programs, and reads them again and again. You see many disk reads, but `si` and `so` are zero.
- **The first request in the morning takes seconds.** The heap was idle at night and moved to swap. For a service that must answer fast, limit swap for its [[cgroup]] with `memory.swap.max`, or use a lower swappiness.

| Choose | When |
|---|---|
| A little swap | General servers: idle data can leave, and you get time to react |
| Little swap, low swappiness | Databases that manage their own [[buffer-pool]] |
| No swap | A fast kill and a restart elsewhere are better than a slow machine |

## One level deeper
**How the kernel knows what is idle.** It does not see each memory access. The processor sets an **accessed bit** in the page table entry when a program touches a page. In the classic design, each kind of page has an **active** and an **inactive** list. Reclaim looks at the end of the inactive list, reads the bit and clears it. A page that was used gets another round, and with repeated use it moves to the active list. A page without the mark leaves. Since Linux 6.1 there is also **MGLRU**, which sorts pages into several generations by age. Whether it is on depends on how your kernel was built.

**What swappiness does.** It is a weight. With 60, the kernel starts from a ratio of 60 to 140 between anonymous and file pages. Then it corrects this ratio by what it observes: if dropped file pages are soon needed again, it takes more from the heap. The value 0 does not turn swap off for the whole machine. The kernel can still swap when hardly any file pages are left. Kernels before 5.8 allowed only 0 to 100.

**Swap in memory.** `zram` is a swap device in RAM that compresses pages. `zswap` is a compressed store in front of a real swap device. If pages shrink to a third, 3 GB of idle data need only 1 GB. This is faster than a disk, so a swappiness above 100 can make sense.

**Reading in groups.** By default, the kernel reads up to 8 neighbouring pages from swap at once (`vm.page-cluster` = 3). On a hard disk they are neighbours in the swap area, so they left RAM at about the same time. If no swap device is a hard disk, the kernel takes neighbours in the address space of the program. For `zram`, 0 is a common choice.

**Measure the pain.** `/proc/pressure/memory` shows the share of time that tasks lose because memory is short. It rises with thrashing with or without swap, so it is a better alert than "swap used".

## Check yourself
? Which pages can the kernel free without swap?
! File pages: clean ones at once, dirty ones after writing them to their file. The heap and the stacks must stay, because no file contains them.

? What does `vm.swappiness = 60` mean?
! It is a relative cost, not a limit in percent. It says that swap is more expensive than reading files again, so the kernel prefers to drop file pages.

? A server shows 1.5 GB of used swap, and `si` and `so` are 0 for hours. Do you act?
! No. Idle pages were moved out at some time, and nobody needs them.

? A server has no swap. Free memory is almost zero, the disk reads all the time, and all programs are slow. Nothing was killed. Explain it.
! The heap cannot leave, so the kernel drops file pages, including program code. The programs need them at once and read them again. The kernel does free pages in each round, so it sees progress and the OOM killer does not act. Reduce memory use, and set an alert on memory pressure.
