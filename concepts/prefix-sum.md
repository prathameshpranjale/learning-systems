short: A prefix sum array stores the running total before each place. After one pass, the sum of any range is a single subtraction. The reverse idea, the difference array, changes a whole range in two steps.
lessons: dsa/1, dsa/17, dsa/3
---
## In plain words
Signs on a motorway show the distance from the start of the road. You enter at kilometre 120 and leave at kilometre 185. You drove 185 - 120 = 65 kilometres. Nobody had to measure your part of the road. The signs were put up once and answer this question for every pair of exits.

A **prefix** is a beginning of a list. The **prefix sum** at place i is the sum of all items before place i. The sum of any part of the list is then the total at its end minus the total at its start.

## Why it exists
A shop has one number per day: its sales. A dashboard asks for "day 40 to day 90", then for "day 10 to day 300", and so on. The direct way adds up the days each time. That costs O(n) per question. See [[big-o]] for the notation.

With 10,000 days and 1,000 questions of 5,000 days each, these are 5 million additions. Most of them repeat earlier work, because the ranges overlap.

You could store the answer for each possible range. But 10,000 days have about 50 million ranges. Prefix sums store only 10,001 numbers, and still answer each of the 50 million questions with one subtraction.

## How it works
### Build
Start with 0. Then add one item after the other and write down each total. For n items you get **n + 1** totals.

```cells
items: 3, 1, 4, 1, 5, 9, 2, 6
totals: 0, 3, *4, 8, 9, *14, 23, 25, 31
```

`p[i]` is the sum of the first i items. The first total is 0, the sum of no items.

### Ask
The sum of the items from place `l` up to, but not including, place `r` is:

`p[r] - p[l]`

For places 2, 3 and 4 we have l = 2 and r = 5: 14 - 4 = 10. Check: 4 + 1 + 5 = 10. Everything before place 2 is in both totals and cancels.

A range that includes its start and excludes its end is called **half-open**. It fits here for two reasons. The length is simply r - l, and the 0 at the front means that a range from place 0 needs no special case.

### The reverse: a difference array
Now the task is turned around. Many updates say "add v to every item from l to r", and you read the list only at the end. Do not touch every item. Write two notes in an array `d`:

1. `d[l] += v`: from here on, everything is v higher.
2. `d[r] -= v`: from here on, no longer.

At the end, the running total of `d` gives the real values. So the difference array and the prefix sum undo each other.

```flow
values > subtract neighbours > differences > running total > values
```

### Together with a hash table
To **count** parts with a wanted sum k, walk through the list and keep the earlier totals in a [[hash-table]]. At each total p, ask how often p - k appeared before. Then store p. Start with the total 0, seen once, or you miss the parts that begin at place 0.

Items 3, -1, 2, 2 and k = 4:

| Item | Total p | Look for p - 4 | Found | Totals stored afterwards |
|---|---|---|---|---|
| 3 | 3 | -1 | no | 0, 3 |
| -1 | 2 | -2 | no | 0, 3, 2 |
| 2 | 4 | 0 | yes: 3, -1, 2 | 0, 3, 2, 4 |
| 2 | 6 | 2 | yes: 2, 2 | 0, 3, 2, 4, 6 |

There are two such parts. This works with negative numbers, where a sliding window fails.

## Worked example
A small hotel has 8 nights, numbered 0 to 7. Three groups book. The second number is the day they leave, so that night does not count.

| Booking | Note 1 | Note 2 |
|---|---|---|
| 2 rooms, nights 1 to 5 | d[1] + 2 | d[5] - 2 |
| 3 rooms, nights 3 to 7 | d[3] + 3 | d[7] - 3 |
| 1 room, nights 0 to 2 | d[0] + 1 | d[2] - 1 |

Now one pass from left to right:

| Night | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|---|
| d | 1 | 2 | -1 | 3 | 0 | -2 | 0 | -3 |
| Rooms in use | 1 | 3 | 2 | 5 | 5 | 3 | 3 | 0 |

The hotel needs 5 rooms, in nights 3 and 4. The bookings cost 6 small changes and one pass, not one change per night and booking. With a million bookings of 100 nights, that is 2 million changes in place of 100 million.

## In code
Three parts: range sums for the list above, the hotel, and a count of the work for the 1,000 questions of the dashboard. "Wrong" counts questions where the two methods disagree.

```python
def prefix_sums(items):
    p = [0]                              # the sum of no items
    for x in items:
        p.append(p[-1] + x)
    return p

items = [3, 1, 4, 1, 5, 9, 2, 6]
p = prefix_sums(items)
print("totals:", *p)
for l, r in [(2, 5), (0, 8), (3, 3)]:
    print(f"sum of [{l}, {r}): {p[r] - p[l]}")

d = [0] * 9                              # one more place, for ranges that end at the end
for l, r, rooms in [(1, 5, 2), (3, 7, 3), (0, 2, 1)]:
    d[l] += rooms
    d[r] -= rooms
used = prefix_sums(d)[1:9]               # used[i] includes the change at i
print("rooms:", *used, "max:", max(used))

sales = [day % 10 for day in range(10_000)]
p = prefix_sums(sales)
direct_steps, prefix_steps, wrong = 0, len(sales), 0
for q in range(1000):
    l = q * 37 % 5000
    r = l + 5000
    total = 0
    for day in range(l, r):
        total += sales[day]
        direct_steps += 1
    prefix_steps += 1
    wrong += total != p[r] - p[l]
print(f"direct: {direct_steps} steps, prefix: {prefix_steps} steps, wrong: {wrong}")
```

```java
import java.util.*;
import java.util.stream.*;

public class Main {
    static long[] prefixSums(int[] items) {
        long[] p = new long[items.length + 1];       // p[0] = 0. long: totals outgrow int
        for (int i = 0; i < items.length; i++) p[i + 1] = p[i] + items[i];
        return p;
    }

    static String text(long[] numbers) {
        return LongStream.of(numbers).mapToObj(Long::toString).collect(Collectors.joining(" "));
    }

    public static void main(String[] args) {
        long[] p = prefixSums(new int[]{3, 1, 4, 1, 5, 9, 2, 6});
        System.out.println("totals: " + text(p));
        for (int[] q : new int[][]{{2, 5}, {0, 8}, {3, 3}})
            System.out.printf("sum of [%d, %d): %d%n", q[0], q[1], p[q[1]] - p[q[0]]);

        int[] d = new int[9];                        // one more place, for ranges to the end
        for (int[] b : new int[][]{{1, 5, 2}, {3, 7, 3}, {0, 2, 1}}) {
            d[b[0]] += b[2];
            d[b[1]] -= b[2];
        }
        long[] used = Arrays.copyOfRange(prefixSums(d), 1, 9);  // includes the change at i
        long max = LongStream.of(used).max().getAsLong();
        System.out.println("rooms: " + text(used) + " max: " + max);

        int[] sales = IntStream.range(0, 10_000).map(day -> day % 10).toArray();
        p = prefixSums(sales);
        int directSteps = 0, prefixSteps = sales.length, wrong = 0;
        for (int q = 0; q < 1000; q++) {
            int l = q * 37 % 5000, r = l + 5000;
            long total = 0;
            for (int day = l; day < r; day++, directSteps++) total += sales[day];
            prefixSteps++;
            if (total != p[r] - p[l]) wrong++;
        }
        System.out.printf("direct: %d steps, prefix: %d steps, wrong: %d%n",
            directSteps, prefixSteps, wrong);
    }
}
```

```cpp
#include <algorithm>
#include <array>
#include <cstdio>
#include <vector>

std::vector<long long> prefix_sums(const std::vector<int>& items) {
    std::vector<long long> p{0};                     // long long: totals outgrow int
    for (int x : items) p.push_back(p.back() + x);
    return p;
}

int main() {
    auto p = prefix_sums({3, 1, 4, 1, 5, 9, 2, 6});
    std::printf("totals:");
    for (long long x : p) std::printf(" %lld", x);
    std::printf("\n");
    for (auto [l, r] : {std::array{2, 5}, {0, 8}, {3, 3}})
        std::printf("sum of [%d, %d): %lld\n", l, r, p[r] - p[l]);

    std::vector<int> d(9);                           // one more place, for ranges to the end
    for (auto [l, r, rooms] : {std::array{1, 5, 2}, {3, 7, 3}, {0, 2, 1}}) {
        d[l] += rooms;
        d[r] -= rooms;
    }
    auto used = prefix_sums(d);                      // used[i + 1] includes the change at i
    std::printf("rooms:");
    for (int i = 1; i <= 8; ++i) std::printf(" %lld", used[i]);
    std::printf(" max: %lld\n", *std::max_element(used.begin(), used.end()));

    std::vector<int> sales(10'000);
    for (int day = 0; day < 10'000; ++day) sales[day] = day % 10;
    p = prefix_sums(sales);
    int direct_steps = 0, prefix_steps = 10'000, wrong = 0;
    for (int q = 0; q < 1000; ++q) {
        int l = q * 37 % 5000, r = l + 5000;
        long long total = 0;
        for (int day = l; day < r; ++day, ++direct_steps) total += sales[day];
        ++prefix_steps;
        if (total != p[r] - p[l]) ++wrong;
    }
    std::printf("direct: %d steps, prefix: %d steps, wrong: %d\n",
                direct_steps, prefix_steps, wrong);
}
```

```go
package main

import (
	"fmt"
	"slices"
	"strings"
)

func prefixSums(items []int) []int {
	p := make([]int, len(items)+1) // p[0] = 0. int has 64 bits on 64-bit systems
	for i, x := range items {
		p[i+1] = p[i] + x
	}
	return p
}

func text(numbers []int) string { return strings.Trim(fmt.Sprint(numbers), "[]") }

func main() {
	p := prefixSums([]int{3, 1, 4, 1, 5, 9, 2, 6})
	fmt.Println("totals:", text(p))
	for _, q := range [][2]int{{2, 5}, {0, 8}, {3, 3}} {
		fmt.Printf("sum of [%d, %d): %d\n", q[0], q[1], p[q[1]]-p[q[0]])
	}

	d := make([]int, 9) // one more place, for ranges that end at the end
	for _, b := range [][3]int{{1, 5, 2}, {3, 7, 3}, {0, 2, 1}} {
		d[b[0]] += b[2]
		d[b[1]] -= b[2]
	}
	used := prefixSums(d)[1:9] // used[i] includes the change at i
	fmt.Println("rooms:", text(used), "max:", slices.Max(used))

	sales := make([]int, 10_000)
	for day := range sales {
		sales[day] = day % 10
	}
	p = prefixSums(sales)
	directSteps, prefixSteps, wrong := 0, len(sales), 0
	for q := range 1000 {
		l, total := q*37%5000, 0
		for _, x := range sales[l : l+5000] {
			total += x
			directSteps++
		}
		prefixSteps++
		if total != p[l+5000]-p[l] {
			wrong++
		}
	}
	fmt.Printf("direct: %d steps, prefix: %d steps, wrong: %d\n", directSteps, prefixSteps, wrong)
}
```

```js
function prefixSums(items) {
  const p = [0]; // the sum of no items
  for (const x of items) p.push(p[p.length - 1] + x);
  return p;
}

let p = prefixSums([3, 1, 4, 1, 5, 9, 2, 6]);
console.log('totals:', ...p);
for (const [l, r] of [[2, 5], [0, 8], [3, 3]]) {
  console.log(`sum of [${l}, ${r}): ${p[r] - p[l]}`);
}

const d = new Array(9).fill(0); // one more place, for ranges that end at the end
for (const [l, r, rooms] of [[1, 5, 2], [3, 7, 3], [0, 2, 1]]) {
  d[l] += rooms;
  d[r] -= rooms;
}
const used = prefixSums(d).slice(1, 9); // used[i] includes the change at i
console.log('rooms:', ...used, 'max:', Math.max(...used));

const sales = Array.from({ length: 10_000 }, (_, day) => day % 10);
p = prefixSums(sales);
let directSteps = 0, prefixSteps = sales.length, wrong = 0;
for (let q = 0; q < 1000; q++) {
  const l = (q * 37) % 5000, r = l + 5000;
  let total = 0;
  for (let day = l; day < r; day++, directSteps++) total += sales[day];
  prefixSteps++;
  if (total !== p[r] - p[l]) wrong++;
}
console.log(`direct: ${directSteps} steps, prefix: ${prefixSteps} steps, wrong: ${wrong}`);
```

```output
totals: 0 3 4 8 9 14 23 25 31
sum of [2, 5): 10
sum of [0, 8): 31
sum of [3, 3): 0
rooms: 1 3 2 5 5 3 3 0 max: 5
direct: 5000000 steps, prefix: 11000 steps, wrong: 0
```

**What differs between the languages.** The size of the total matters most. Python numbers grow as needed. In Java and C++, use 64 bits for the totals even if the items are `int`. JavaScript numbers are exact only up to 2⁵³. Most libraries have the pass ready: `itertools.accumulate` in Python, `Arrays.parallelPrefix` in Java, `std::partial_sum` in C++. By default, none of these three puts the 0 at the front.

## What goes wrong
- **Off by one.** The totals have n + 1 places, the items have n. If you leave out the first 0, every formula needs a special case for l = 0. Fix: always n + 1, always half-open ranges.
- **Overflow.** 100,000 items of 100,000 give 10¹⁰, but an `int` with 32 bits ends at about 2.1 × 10⁹. Fix: 64-bit totals.
- **One item changes.** Then all later totals are wrong, and the repair costs O(n). Fix: for frequent changes use a [[fenwick-segment-tree]].
- **Decimal numbers.** With [[floating-point]] totals, a small range far to the right is the difference of two large rounded numbers. For the items 10¹⁶ and 1, the range that holds only the 1 gives 0. Fix: add whole numbers, for example cents.

| Choose | When |
|---|---|
| Prefix sums | Many range questions, the data does not change |
| Difference array | Many range updates, you read once at the end |
| Fenwick or segment tree | Questions and updates are mixed |
| Sliding window ([[two-pointers]]) | One pass, no negative numbers |

## One level deeper
**It needs an operation that you can undo.** The trick removes the beginning by subtracting it. XOR works too, because x XOR x is 0. Maximum does not: if you know that the maximum of the first 10 items is 9 and of the first 5 is also 9, you only know that the items from 6 to 10 are at most 9. Their real maximum may be 9 or 2. For range maximum without changes, a **sparse table** stores the answer for each start and each length that is a power of two. Two overlapping blocks cover any range.

**Two dimensions.** Let `P[y][x]` be the sum of the first y rows, each cut after x columns. The rows y1 to y2 and columns x1 to x2, ends excluded, take four reads: `P[y2][x2] - P[y1][x2] - P[y2][x1] + P[y1][x1]`. The last term comes back because it was subtracted twice. Image processing calls this an **integral image**. The face detector of Viola and Jones (2001) uses it to add up boxes of any size at a constant cost.

**Counters in monitoring are prefix sums.** A Prometheus counter only stores "requests since the start". The number of requests between two times is a subtraction. When the process restarts, the counter falls to 0, so the query function `increase` must detect this.

**Overflow can be harmless.** With unsigned numbers of 32 bits, totals wrap around at 2³². The difference of two wrapped totals is still correct if the true range sum is below 2³². In C++ this is not true for signed `int`, where overflow is undefined behaviour.

**It can run in parallel.** Each total seems to need the one before it. Yet several cores can share the work: each block computes its own sum, one short pass adds up the block sums, and then each block fills in its totals. This costs about twice the additions, but the time drops with the number of cores. On graphics cards this step is called **scan**, and sorting and filtering build on it.

## Check yourself
? The totals are 0, 5, 7, 12, 20. What is the sum of the items at places 1 and 2?
! l = 1 and r = 3, so 12 - 5 = 7. The items are 5, 2, 5, 8, and 2 + 5 = 7.

? Why is there a 0 at the front?
! It is the sum of no items. A range that starts at place 0 can then use the same formula as all others.

? Can you use prefix products to get the product of a range by division?
! Only if no item is 0, because after a 0 all totals are 0 and you cannot divide. Large products also overflow quickly. Multiply prefixes from the left with prefixes from the right if you only need "everything except this item".

? The sales of 3 March were stored 500 too high, so all later totals are wrong too. Why are the sums for April still right?
! Both totals of the subtraction contain the same error, so it cancels. Only ranges that include 3 March are wrong.
