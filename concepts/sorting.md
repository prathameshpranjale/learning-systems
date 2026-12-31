short: Sorting puts data in order so that searching, grouping and joining become cheap. In memory it costs O(n log n). An external sort handles data larger than memory: sorted pieces on disk, then a merge.
lessons: storage-engines/12, dsa/17, python/4, c-cpp/10
---
## In plain words
You have a box with 1,000 exam papers and a small desk. You cannot spread out all papers at once. So you take 50 papers, put them in order, and lay them aside as one pile. After 20 rounds you have 20 ordered piles. Now you look only at the **top** paper of each pile, take the smallest one, and repeat.

**Sorting** means to put items into an order defined by a **key** and a comparison. An **external sort** is the method with the piles, for data that does not fit into memory.

## Why it exists
Order makes other work cheap. In sorted data, a [[binary-search]] finds one of a million entries in about 20 steps. Equal values stand next to each other, so grouping and removing duplicates need one pass. Two sorted lists can be joined by walking through both once (see [[join-algorithms]]).

The simple ways to sort compare a large part of all pairs. Insertion sort needs about n²/4 comparisons on random data. For 1,000,000 items that is 250 billion. A good algorithm needs about 20 million.

The second problem is place. A database must sort 100 GB with 1 GB of memory. An algorithm that jumps around in the data would wait for the disk at nearly every step.

## How it works
### Merge sort
1. Split the list into two halves.
2. Sort each half in the same way ([[recursion]]). A list with one item is sorted.
3. **Merge**: compare the first items of both halves, take the smaller one, repeat.

Halving gives log₂ n levels, and each level moves n items. So the cost is always O(n log n) (see [[big-o]]). It needs a second array of size n.

### Quicksort
1. Choose one item as the **pivot**.
2. **Partition**: walk through the list once, and move smaller items to the left and larger ones to the right.
3. Sort both sides in the same way.

It works inside the array and reads memory in order, so it is fast in practice. But if the pivot is always the smallest or largest item, one side is empty. Then there are n levels and O(n²) steps.

### External sort
1. Read as much as fits into memory, sort it, write it to disk. This piece is called a **run**.
2. Repeat until all input is read.
3. Open many runs at once, keep one small buffer for each, and merge them into the result.

```graph
node Input 0 1 store
node Sort in memory 1 1
node Run 1 2 0 store
node Run 2 2 1 store
node Run 3 2 2 store
node Merge 3 1
node Sorted result 4 1 store
Input -> Sort in memory: parts
Sort in memory -> Run 1
Sort in memory -> Run 2
Sort in memory -> Run 3
Run 1 -> Merge
Run 2 -> Merge
Run 3 -> Merge
Merge -> Sorted result
```

The disk sees only long sequential reads and writes, which is what disks do best. To find the smallest of k first items, real systems use a [[heap-structure|min-heap]] or a similar tree: about log₂ k steps per item in place of k.

### Stable or not
A sort is **stable** if items with equal keys keep their old order. Merge sort is stable if the merge takes from the left side on a tie. Quicksort swaps over long distances, so it is not stable.

## Worked example
**A merge.** The key is the digit. The letter shows which item with this digit came first in the input.

| Left run | Right run | Take |
|---|---|---|
| **2a**, 5a, 9a | **1a**, 5b, 7a | 1a, because 1 < 2 |
| **2a**, 5a, 9a | **5b**, 7a | 2a |
| **5a**, 9a | **5b**, 7a | 5a: a tie, so take the left one |
| **9a** | **5b**, 7a | 5b |
| **9a** | **7a** | 7a |
| **9a** | empty | 9a, no comparison needed |

Six items, five comparisons.

**An external sort in numbers.** 100 GB of data, 1 GB of memory. The first phase writes 100 runs of 1 GB. The merge opens all 100 runs, with a buffer of about 10 MB each. One pass is enough. In total, 100 GB is read twice and written twice, so 400 GB move. At 500 MB per second, that is 800 seconds, about 13 minutes, for the disk alone.

## In code
A small external sort. The "disk" is only a list, so this is a simulation. Memory holds 3 records. So the first phase makes runs of 3, and the merge can join only 2 runs at a time: two input records and one output record. A real merge joins many runs at once, such as the 100 above.

```python
MEMORY = 3                                    # records that fit into memory
FAN_IN = MEMORY - 1                           # one place is needed for the output

def merge(runs):
    at, out = [0] * len(runs), []
    while True:
        best = None
        for r, run in enumerate(runs):
            if at[r] < len(run) and (best is None or run[at[r]][0] < runs[best][at[best]][0]):
                best = r                      # only "<": on a tie the earlier run wins
        if best is None:
            return out
        out.append(runs[best][at[best]])
        at[best] += 1

def show(title, runs):
    print(f"{title}:", " | ".join(" ".join(run) for run in runs))

data = "5a 2a 9a 5b 1a 7a 2b 8a 5c 3a 1b 6a".split()
runs = [sorted(data[i:i + MEMORY], key=lambda x: x[0]) for i in range(0, len(data), MEMORY)]
written, passes = len(data), 0
show("runs", runs)
while len(runs) > 1:
    runs = [merge(runs[i:i + FAN_IN]) for i in range(0, len(runs), FAN_IN)]
    written += len(data)
    passes += 1
    show(f"pass {passes}", runs)
print("records written:", written)
```

```java
import java.util.*;
import java.util.stream.Collectors;

public class Main {
    static final int MEMORY = 3;                  // records that fit into memory
    static final int FAN_IN = MEMORY - 1;         // one place is needed for the output

    static List<String> merge(List<List<String>> runs) {
        int[] at = new int[runs.size()];
        var out = new ArrayList<String>();
        while (true) {
            int best = -1;
            for (int r = 0; r < at.length; r++) {
                if (at[r] == runs.get(r).size()) continue;
                if (best < 0 || runs.get(r).get(at[r]).charAt(0)
                              < runs.get(best).get(at[best]).charAt(0))
                    best = r;                     // only "<": on a tie the earlier run wins
            }
            if (best < 0) return out;
            out.add(runs.get(best).get(at[best]++));
        }
    }

    static void show(String title, List<List<String>> runs) {
        System.out.println(title + ": " + runs.stream().map(r -> String.join(" ", r))
            .collect(Collectors.joining(" | ")));
    }

    public static void main(String[] args) {
        var data = List.of("5a 2a 9a 5b 1a 7a 2b 8a 5c 3a 1b 6a".split(" "));
        List<List<String>> runs = new ArrayList<>();
        for (int i = 0; i < data.size(); i += MEMORY) {
            var part = new ArrayList<>(data.subList(i, Math.min(i + MEMORY, data.size())));
            part.sort(Comparator.comparing(x -> x.charAt(0)));       // stable for objects
            runs.add(part);
        }
        int written = data.size();
        show("runs", runs);
        for (int pass = 1; runs.size() > 1; pass++) {
            List<List<String>> next = new ArrayList<>();
            for (int i = 0; i < runs.size(); i += FAN_IN)
                next.add(merge(runs.subList(i, Math.min(i + FAN_IN, runs.size()))));
            runs = next;
            written += data.size();
            show("pass " + pass, runs);
        }
        System.out.println("records written: " + written);
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <span>
#include <string>
#include <vector>

using Run = std::vector<std::string>;
constexpr size_t MEMORY = 3;                      // records that fit into memory
constexpr size_t FAN_IN = MEMORY - 1;             // one place is needed for the output

Run merge_runs(std::span<const Run> runs) {
    std::vector<size_t> at(runs.size());
    Run out;
    while (true) {
        size_t best = runs.size();                // "none"
        for (size_t r = 0; r < runs.size(); ++r) {
            if (at[r] == runs[r].size()) continue;
            if (best == runs.size() || runs[r][at[r]][0] < runs[best][at[best]][0])
                best = r;                         // only "<": on a tie the earlier run wins
        }
        if (best == runs.size()) return out;
        out.push_back(runs[best][at[best]++]);
    }
}

void show(const std::string& title, const std::vector<Run>& runs) {
    std::cout << title << ":";
    for (size_t r = 0; r < runs.size(); ++r) {
        if (r) std::cout << " |";
        for (const auto& x : runs[r]) std::cout << " " << x;
    }
    std::cout << "\n";
}

int main() {
    const Run data{"5a", "2a", "9a", "5b", "1a", "7a", "2b", "8a", "5c", "3a", "1b", "6a"};
    std::vector<Run> runs;
    for (size_t i = 0; i < data.size(); i += MEMORY) {
        Run part(data.begin() + i, data.begin() + std::min(i + MEMORY, data.size()));
        std::ranges::stable_sort(part, {}, [](const std::string& x) { return x[0]; });
        runs.push_back(part);
    }
    size_t written = data.size();
    show("runs", runs);
    for (int pass = 1; runs.size() > 1; ++pass) {
        std::vector<Run> next;
        for (size_t i = 0; i < runs.size(); i += FAN_IN) {
            const size_t count = std::min(FAN_IN, runs.size() - i);
            next.push_back(merge_runs(std::span(runs).subspan(i, count)));
        }
        runs = next;
        written += data.size();
        show("pass " + std::to_string(pass), runs);
    }
    std::cout << "records written: " << written << "\n";
}
```

```go
package main

import (
	"cmp"
	"fmt"
	"slices"
	"strings"
)

const (
	memory = 3          // records that fit into memory
	fanIn  = memory - 1 // one place is needed for the output
)

func merge(runs [][]string) (out []string) {
	at := make([]int, len(runs))
	for {
		best := -1
		for r, run := range runs {
			if at[r] == len(run) {
				continue
			}
			if best < 0 || run[at[r]][0] < runs[best][at[best]][0] {
				best = r // only "<": on a tie the earlier run wins
			}
		}
		if best < 0 {
			return out
		}
		out = append(out, runs[best][at[best]])
		at[best]++
	}
}

func show(title string, runs [][]string) {
	var parts []string
	for _, run := range runs {
		parts = append(parts, strings.Join(run, " "))
	}
	fmt.Printf("%s: %s\n", title, strings.Join(parts, " | "))
}

func main() {
	data := strings.Fields("5a 2a 9a 5b 1a 7a 2b 8a 5c 3a 1b 6a")
	var runs [][]string
	for part := range slices.Chunk(slices.Clone(data), memory) {
		slices.SortStableFunc(part, func(a, b string) int { return cmp.Compare(a[0], b[0]) })
		runs = append(runs, part)
	}
	written := len(data)
	show("runs", runs)
	for pass := 1; len(runs) > 1; pass++ {
		var next [][]string
		for group := range slices.Chunk(runs, fanIn) {
			next = append(next, merge(group))
		}
		runs = next
		written += len(data)
		show(fmt.Sprint("pass ", pass), runs)
	}
	fmt.Println("records written:", written)
}
```

```js
const MEMORY = 3;                                 // records that fit into memory
const FAN_IN = MEMORY - 1;                        // one place is needed for the output

function merge(runs) {
  const at = runs.map(() => 0), out = [];
  for (;;) {
    let best = -1;
    runs.forEach((run, r) => {
      if (at[r] === run.length) return;
      if (best < 0 || run[at[r]][0] < runs[best][at[best]][0]) best = r; // tie: earlier run wins
    });
    if (best < 0) return out;
    out.push(runs[best][at[best]++]);
  }
}

function chunks(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}
const show = (title, runs) => console.log(`${title}: ${runs.map(r => r.join(' ')).join(' | ')}`);

const data = '5a 2a 9a 5b 1a 7a 2b 8a 5c 3a 1b 6a'.split(' ');
let runs = chunks(data, MEMORY).map(part => part.sort((a, b) => a[0] - b[0]));
let written = data.length;
show('runs', runs);
for (let pass = 1; runs.length > 1; pass++) {
  runs = chunks(runs, FAN_IN).map(merge);
  written += data.length;
  show(`pass ${pass}`, runs);
}
console.log('records written:', written);
```

```output
runs: 2a 5a 9a | 1a 5b 7a | 2b 5c 8a | 1b 3a 6a
pass 1: 1a 2a 5a 5b 7a 9a | 1b 2b 3a 5c 6a 8a
pass 2: 1a 1b 2a 2b 3a 5a 5b 5c 6a 7a 8a 9a
records written: 36
```

The letters stay in order for each digit: 5a, 5b, 5c. The sort is stable. Each pass writes all 12 records again. With r runs and k runs per merge, you need log r to the base k passes, rounded up. Here that is log₂ 4 = 2. With k = 4, one pass would do, and only 24 records would be written. So more memory helps twice: fewer runs, and more of them per merge.

**What differs between the languages.** The standard sorts do not promise the same thing.

| Language | Standard sort | Stable |
|---|---|---|
| Python | `sorted`, `list.sort`: Timsort family | yes |
| Java | Objects: TimSort. Primitives such as `int[]`: dual-pivot quicksort | yes for objects. Equal primitives look the same anyway |
| C++ | `std::sort`: introsort in the common libraries | no, use `std::stable_sort` |
| Go | `slices.Sort`, `slices.SortFunc`: pattern-defeating quicksort | no, use `SortStableFunc` |
| JavaScript | `sort`, `toSorted`: Timsort in V8 | yes, since ES2019 |

## What goes wrong
- **JavaScript sorts numbers as text.** `[10, 9, 1].sort()` gives 1, 10, 9. Pass `(a, b) => a - b`.
- **A comparison that contradicts itself.** `a <= b` in place of `a < b` in C++ is undefined behaviour and can crash. Java may throw "Comparison method violates its general contract!". A frequent cause is `a - b` with an overflow, or a key that changes during the sort.
- **Pages with missing rows.** `ORDER BY created_at LIMIT 20 OFFSET 20`: if several rows have the same time, their order may differ from query to query. Rows then appear twice or never. Add a unique column: `ORDER BY created_at, id`. See [[pagination]].
- **A query becomes slow suddenly.** The data grew a little over the memory limit, and the sort now goes to disk. In PostgreSQL, `EXPLAIN ANALYZE` then changes from `Sort Method: quicksort  Memory` to `external merge  Disk`.

| Choose | When |
|---|---|
| The library sort | Nearly always |
| Heap of size k | Only the first k items are needed |
| Counting or radix sort | Many small whole numbers |
| External sort | The data is larger than memory |

## One level deeper
**Why not faster than n log n?** n items can stand in n! orders. One comparison has two results, so it can at best halve the possible orders. You need at least log₂(n!) comparisons, about 18.5 million for a million items. Merge sort is close to that limit. Counting sort and radix sort are faster because they do not compare: they use the digits of the key as an address.

**Real library sorts are mixtures.** Introsort starts with quicksort. If the depth passes a limit of about 2·log₂ n, it changes to heapsort, which sorts with a [[heap-structure|heap]] and always costs O(n log n), so O(n²) cannot happen. Small parts go to insertion sort, which is fastest for about 16 items. Timsort looks for parts that are already in order and merges them. Sorted input costs only n - 1 comparisons. Since version 3.11, Python chooses the order of these merges by a rule called Powersort.

**Databases avoid sorts.** A [[b-tree]] index already holds the keys in order, so `ORDER BY` with a fitting index needs no sort step, and `LIMIT 10` can stop after ten rows. A sort is a **blocking** step: it must read all input before it returns the first row. One exception: if an index already delivers the first sort column in order, PostgreSQL (since version 13) can sort each group of equal values alone. This is an **incremental sort**. If a sort is necessary, PostgreSQL gives it `work_mem`, 4 MB by default, and that is per sort, not per server.

**The merge without the sort.** An [[lsm-tree]] writes small sorted files all the time and merges them in the background. This is the second half of an external sort that never ends.

## Check yourself
? What does "stable" mean, and when do you need it?
! Items with equal keys keep their earlier order. You need it when you sort by one column after another, for example first by name and then by city: inside each city the names stay sorted.

? Why is quicksort often faster than merge sort, although its worst case is worse?
! It works inside the array, needs no second one, and reads memory in order. With a good pivot rule the worst case is very rare, and introsort removes it completely.

? You must sort 50 GB with 2 GB of memory. Describe the steps and count the traffic.
! Write 25 sorted runs of 2 GB. Then merge all 25 at once, with a buffer for each. The data is read twice and written twice, about 200 GB in total.

? A report took 2 seconds for months and now takes 20. The number of rows grew by 5%. What do you check?
! The plan of the query. A sort or a hash table probably passed the memory limit and now writes temporary files. Look for `external merge  Disk`. An index in the right order helps, or more `work_mem` for this one query.
