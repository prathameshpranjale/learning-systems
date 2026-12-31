short: SQL says which rows belong together, not how to find them. Nested loop, hash join and merge join are the three methods a database can choose from, and the choice can change the run time from hours to seconds.
lessons: sql/11, sql/18, storage-engines/12, sql/9
---
## In plain words
You have a pile of letters and a pile of envelopes, and each letter has the number of its envelope. You can do the job in three ways.

You take one letter and search the envelopes for its number, then take the next letter. That is a **nested loop**. Or you first put all envelopes into numbered boxes, and then each letter goes straight to its box. That is a **hash join**. Or you sort both piles by number and walk through them side by side. That is a **merge join**.

A join algorithm is the method that the database uses to find the matching row pairs of a [[sql-join|join]]. All three give the same rows. Only the cost differs.

## Why it exists
The simplest method compares every row with every row. For 100,000 customers and 1,000,000 orders this is 100 billion comparisons. At 100 million per second, this takes 17 minutes.

No single better method wins everywhere:

- If you need the orders of **one** customer, it is a waste to read a million rows. A few index lookups are enough.
- If you need the orders of **all** customers, a million index lookups are a waste. Reading each table once is cheaper.

SQL describes only the result. So the [[query-planner]] can look at table sizes, indexes and memory, and choose a method for each query.

## How it works
### Nested loop
For each row of the **outer** input, find the matches in the **inner** input. Without an index, this reads the inner input again and again. With a [[db-index]] on the join column, each search needs only a few pages.

### Hash join
It has two phases, and it is a direct use of a [[hash-table]].

1. **Build:** read the smaller input and put each row into a hash table in memory. The join column is the key.
2. **Probe:** read the larger input once. For each row, look up its key and return every match.

```graph
node Customers small 0 0 store
node Hash table 1 0
node Matching pairs 2 0
node Orders large 1 1 store
Customers small -> Hash table: 1 build
Orders large -> Hash table: 2 probe
Hash table -> Matching pairs: rows out
```

### Merge join
Both inputs must be in the order of the join column. An index can deliver this order, or the database sorts first.

1. Put one finger on the first row of each input.
2. If the keys differ, move the finger at the smaller key. That key can have no partner later.
3. If they are equal, take **all** rows with this key on both sides, return every combination, and move both fingers past the group.

| | Needs | Cost with n and m rows |
|---|---|---|
| Nested loop | Nothing | n x m |
| Nested loop with index | Index on the inner side | n x one lookup |
| Hash join | An `=` condition, memory for one side | n + m |
| Merge join | An `=` condition, both sides sorted | n + m, plus the sorts |

## Worked example
`customers` has 100,000 rows in 1,000 pages. `orders` has 1,000,000 rows in 10,000 pages. An index on `orders.customer_id` costs about 4 page reads per lookup, if the few orders of a customer lie close together.

The filter on `customers` has no index, so both methods first read that table: 1,000 pages. A hash join then reads all orders: 1,000 + 10,000 = **11,000 pages**, whatever the filter is. The nested loop does one lookup for each customer that is left after the `WHERE`:

| Customers left | Nested loop with index | Hash join | Cheaper |
|---|---|---|---|
| 50 | 1,000 + 50 x 4 = 1,200 | 11,000 | Nested loop |
| 2,500 | 1,000 + 2,500 x 4 = 11,000 | 11,000 | Equal |
| 100,000 | 1,000 + 100,000 x 4 = 401,000 | 11,000 | Hash join |

The real limit comes earlier. PostgreSQL counts a random page as 4 times the price of a sequential one (`random_page_cost` is 4, `seq_page_cost` is 1). One lookup then costs 4 x 4 = 16, and the two methods are equal at 10,000 / 16 = **625 customers**, less than 1% of the table. This explains why a database ignores your index when many rows match.

## In code
The three methods join the same two small lists of keys and count their work. Keys 2 and 3 have duplicates, so the last line shows what happens when a merge join forgets the groups.

```python
left = [3, 1, 2, 2, 5, 7]
right = [2, 4, 2, 1, 3, 3, 2, 9]

def nested_loop(a, b):
    pairs = steps = 0
    for x in a:
        for y in b:
            steps += 1
            pairs += x == y
    return pairs, steps

def hash_join(small, large):
    table, pairs = {}, 0
    for x in small:                             # build
        table.setdefault(x, []).append(x)
    for y in large:                             # probe
        pairs += len(table.get(y, []))
    return pairs, len(small) + len(large)

def merge_join(a, b, groups):
    a, b = sorted(a), sorted(b)
    i = j = pairs = steps = 0
    while i < len(a) and j < len(b):
        steps += 1
        if a[i] < b[j]:
            i += 1
        elif a[i] > b[j]:
            j += 1
        else:
            key, i0, j0 = a[i], i, j
            i, j = i + 1, j + 1
            while groups and i < len(a) and a[i] == key:
                i += 1
            while groups and j < len(b) and b[j] == key:
                j += 1
            pairs += (i - i0) * (j - j0)        # every combination in the group
    return pairs, steps

print("nested loop: %d pairs, %d comparisons" % nested_loop(left, right))
print("hash join: %d pairs, %d rows read" % hash_join(left, right))
print("merge join: %d pairs, %d steps after sorting" % merge_join(left, right, True))
print("merge join without groups: %d pairs, wrong" % merge_join(left, right, False)[0])
```

```java
import java.util.*;

public class Main {
    record Result(int pairs, int steps) {}

    static Result nestedLoop(int[] a, int[] b) {
        int pairs = 0, steps = 0;
        for (int x : a) for (int y : b) { steps++; if (x == y) pairs++; }
        return new Result(pairs, steps);
    }

    static Result hashJoin(int[] small, int[] large) {
        var table = new HashMap<Integer, List<Integer>>();
        int pairs = 0;
        for (int x : small) table.computeIfAbsent(x, k -> new ArrayList<>()).add(x);  // build
        for (int y : large) pairs += table.getOrDefault(y, List.of()).size();         // probe
        return new Result(pairs, small.length + large.length);
    }

    static Result mergeJoin(int[] left, int[] right, boolean groups) {
        int[] a = left.clone(), b = right.clone();
        Arrays.sort(a);
        Arrays.sort(b);
        int i = 0, j = 0, pairs = 0, steps = 0;
        while (i < a.length && j < b.length) {
            steps++;
            if (a[i] < b[j]) i++;
            else if (a[i] > b[j]) j++;
            else {
                int key = a[i], i0 = i++, j0 = j++;
                while (groups && i < a.length && a[i] == key) i++;
                while (groups && j < b.length && b[j] == key) j++;
                pairs += (i - i0) * (j - j0);      // every combination in the group
            }
        }
        return new Result(pairs, steps);
    }

    public static void main(String[] args) {
        int[] l = {3, 1, 2, 2, 5, 7}, r = {2, 4, 2, 1, 3, 3, 2, 9};
        Result n = nestedLoop(l, r), h = hashJoin(l, r), m = mergeJoin(l, r, true);
        System.out.printf("nested loop: %d pairs, %d comparisons%n", n.pairs, n.steps);
        System.out.printf("hash join: %d pairs, %d rows read%n", h.pairs, h.steps);
        System.out.printf("merge join: %d pairs, %d steps after sorting%n", m.pairs, m.steps);
        System.out.printf("merge join without groups: %d pairs, wrong%n",
                mergeJoin(l, r, false).pairs);
    }
}
```

```cpp
#include <algorithm>
#include <cstdio>
#include <unordered_map>
#include <vector>

using Keys = std::vector<int>;
struct Result { size_t pairs = 0, steps = 0; };

Result nested_loop(const Keys& a, const Keys& b) {
    Result r;
    for (int x : a) for (int y : b) { r.steps++; r.pairs += x == y; }
    return r;
}

Result hash_join(const Keys& small, const Keys& large) {
    std::unordered_multimap<int, int> table;               // keeps duplicate keys
    Result r{0, small.size() + large.size()};
    for (int x : small) table.emplace(x, x);               // build
    for (int y : large) r.pairs += table.count(y);         // probe
    return r;
}

Result merge_join(Keys a, Keys b, bool groups) {           // copies, because it sorts them
    std::sort(a.begin(), a.end());
    std::sort(b.begin(), b.end());
    Result r;
    size_t i = 0, j = 0;
    while (i < a.size() && j < b.size()) {
        r.steps++;
        if (a[i] < b[j]) i++;
        else if (a[i] > b[j]) j++;
        else {
            int key = a[i];
            size_t i0 = i++, j0 = j++;
            while (groups && i < a.size() && a[i] == key) i++;
            while (groups && j < b.size() && b[j] == key) j++;
            r.pairs += (i - i0) * (j - j0);                // every combination in the group
        }
    }
    return r;
}

int main() {
    Keys l{3, 1, 2, 2, 5, 7}, r{2, 4, 2, 1, 3, 3, 2, 9};
    auto n = nested_loop(l, r), h = hash_join(l, r), m = merge_join(l, r, true);
    std::printf("nested loop: %d pairs, %d comparisons\n", int(n.pairs), int(n.steps));
    std::printf("hash join: %d pairs, %d rows read\n", int(h.pairs), int(h.steps));
    std::printf("merge join: %d pairs, %d steps after sorting\n", int(m.pairs), int(m.steps));
    std::printf("merge join without groups: %d pairs, wrong\n",
                int(merge_join(l, r, false).pairs));
}
```

```go
package main

import (
	"fmt"
	"slices"
)

func nestedLoop(a, b []int) (pairs, steps int) {
	for _, x := range a {
		for _, y := range b {
			steps++
			if x == y {
				pairs++
			}
		}
	}
	return
}

func hashJoin(small, large []int) (pairs, steps int) {
	table := map[int][]int{}
	for _, x := range small { // build
		table[x] = append(table[x], x)
	}
	for _, y := range large { // probe
		pairs += len(table[y])
	}
	return pairs, len(small) + len(large)
}

func mergeJoin(left, right []int, groups bool) (pairs, steps int) {
	a, b := slices.Sorted(slices.Values(left)), slices.Sorted(slices.Values(right))
	for i, j := 0, 0; i < len(a) && j < len(b); steps++ {
		if a[i] < b[j] {
			i++
		} else if a[i] > b[j] {
			j++
		} else {
			key, i0, j0 := a[i], i, j
			for i++; groups && i < len(a) && a[i] == key; i++ {
			}
			for j++; groups && j < len(b) && b[j] == key; j++ {
			}
			pairs += (i - i0) * (j - j0) // every combination in the group
		}
	}
	return
}

func main() {
	l, r := []int{3, 1, 2, 2, 5, 7}, []int{2, 4, 2, 1, 3, 3, 2, 9}
	both := func(n ...int) []any { return []any{n[0], n[1]} }
	fmt.Printf("nested loop: %d pairs, %d comparisons\n", both(nestedLoop(l, r))...)
	fmt.Printf("hash join: %d pairs, %d rows read\n", both(hashJoin(l, r))...)
	fmt.Printf("merge join: %d pairs, %d steps after sorting\n", both(mergeJoin(l, r, true))...)
	p, _ := mergeJoin(l, r, false)
	fmt.Printf("merge join without groups: %d pairs, wrong\n", p)
}
```

```js
const left = [3, 1, 2, 2, 5, 7];
const right = [2, 4, 2, 1, 3, 3, 2, 9];

function nestedLoop(a, b) {
  let pairs = 0, steps = 0;
  for (const x of a) for (const y of b) { steps++; if (x === y) pairs++; }
  return [pairs, steps];
}

function hashJoin(small, large) {
  const table = new Map();
  let pairs = 0;
  for (const x of small) {                       // build
    if (!table.has(x)) table.set(x, []);
    table.get(x).push(x);
  }
  for (const y of large) pairs += table.get(y)?.length ?? 0; // probe
  return [pairs, small.length + large.length];
}

function mergeJoin(l, r, groups) {
  const a = l.toSorted((x, y) => x - y), b = r.toSorted((x, y) => x - y);
  let i = 0, j = 0, pairs = 0, steps = 0;
  while (i < a.length && j < b.length) {
    steps++;
    if (a[i] < b[j]) i++;
    else if (a[i] > b[j]) j++;
    else {
      const key = a[i], i0 = i++, j0 = j++;
      while (groups && a[i] === key) i++;
      while (groups && b[j] === key) j++;
      pairs += (i - i0) * (j - j0);              // every combination in the group
    }
  }
  return [pairs, steps];
}

const [n, h, m] = [nestedLoop(left, right), hashJoin(left, right), mergeJoin(left, right, true)];
console.log(`nested loop: ${n[0]} pairs, ${n[1]} comparisons`);
console.log(`hash join: ${h[0]} pairs, ${h[1]} rows read`);
console.log(`merge join: ${m[0]} pairs, ${m[1]} steps after sorting`);
console.log(`merge join without groups: ${mergeJoin(left, right, false)[0]} pairs, wrong`);
```

```output
nested loop: 9 pairs, 48 comparisons
hash join: 9 pairs, 14 rows read
merge join: 9 pairs, 6 steps after sorting
merge join without groups: 4 pairs, wrong
```

**What differs between the languages.** A hash join must keep all rows of one key. C++ has `unordered_multimap` for this. The other four use a map from the key to a list. In JavaScript, `toSorted()` without a compare function sorts numbers as text, so 10 comes before 9 and the merge gives a wrong result without any error.

## What goes wrong
- **A nested loop with a wrong estimate.** The planner expects 5 outer rows and gets 500,000. The query runs for an hour. In `EXPLAIN ANALYZE`, compare the estimated with the actual rows. Then run `ANALYZE`, or create extended statistics for columns that depend on each other.
- **The hash table does not fit.** The join writes parts of both inputs to disk. PostgreSQL shows this as `Batches: 8` in place of `Batches: 1`. Select fewer columns or raise `work_mem` for this one query.
- **Different types on the two sides.** Joining a text column with a number forces a cast on each row, and the index on that column cannot help. Use the same type for both columns.
- **A condition without `=`.** `ON a.start < b.end` has no key to hash. PostgreSQL falls back to a nested loop.

| Expect | When |
|---|---|
| Nested loop with index | Few outer rows, or `LIMIT 10`: the first pair comes at once |
| Hash join | Many rows, `=`, no useful order |
| Merge join | Both sides already sorted by an index, or the result must be sorted by the same key |

## One level deeper
**Memory.** In PostgreSQL, one hash table may use `work_mem` x `hash_mem_multiplier`. The defaults are 4 MB and 2.0 (since version 15), so 8 MB. If it needs more, the join splits both inputs by some bits of the hash into 2, 4, 8 or more **batches**. Rows with the same key always fall into the same batch, so it can join batch after batch. This costs extra reads and writes, but is still far from n x m.

**Skew** breaks this. If one key owns half of the build side, more batches do not help, because equal keys cannot be separated.

**Products differ.** PostgreSQL, Oracle and SQL Server have all three methods. MySQL has nested loops and, since version 8.0.18, hash joins, but no merge join. PostgreSQL 14 added **Memoize**, a small cache inside a nested loop for outer keys that repeat.

The subtle point: no algorithm is "the slow one". The mistake is almost always in the **row estimate** that led to it. Fix the estimate, and the plan follows.

## Check yourself
? Why does a hash join build its table from the smaller input?
! The table must stay in memory. The smaller input fits more often. The larger input is only read once, row by row, and needs no memory of its own.

? Can PostgreSQL use a hash join for `ON a.price < b.limit`?
! No. A hash tells you only whether two keys can be equal. It says nothing about their order. It uses a nested loop here, possibly with an index on one side.

? A report took 2 seconds yesterday and takes 40 minutes today. The plan shows a nested loop with `rows=3` estimated and 900,000 actual rows on the outer side. What happened?
! The planner thought that three index lookups would be enough, and did 900,000. Perhaps the statistics are old after a large import. Run `ANALYZE` on the table and look at the plan again. A hash join should appear.

? When is a merge join better than a hash join for two huge tables?
! When both sides already come in the right order, for example from indexes on the join key. Then there is no sort and no hash table, so it needs very little memory. Its result is also sorted.
