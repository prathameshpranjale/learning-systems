short: Two positions move through a list and never go back. Each move rules out many pairs or parts at once, so O(n) steps replace O(n²). A sliding window uses the same idea for contiguous parts.
lessons: dsa/2, dsa/3, sql/11
---
## In plain words
You have a row of parcels, sorted by weight, and want two that weigh exactly 10 kilos together. Put your left hand on the lightest and your right hand on the heaviest. Too heavy? Then the heaviest parcel is out, because even the lightest partner is too much. Move the right hand. Too light? Move the left hand.

**Two pointers** means: two indexes walk through the data, and each only moves in one direction. A **sliding window** is the form where both move to the right. The items between them are the window, a contiguous part of the list.

## Why it exists
A list of n items has about n²/2 pairs, and also about n²/2 contiguous parts. The simple solution looks at all of them with two nested loops. For 100,000 items these are 5 billion checks (see [[big-o]]).

A [[hash-table]] can find a pair with a given sum in O(n), but it needs O(n) extra memory. And it does not help with "the closest sum" or "the shortest part with at least 100".

Two pointers need no extra memory. They are fast because one comparison can prove something about **many** candidates.

## How it works
### From both ends
The list is sorted, and we look for a pair with the sum T.

1. Put `left` on the first item and `right` on the last.
2. The sum is too large: move `right` one step to the left.
3. The sum is too small: move `left` one step to the right.
4. Equal: found. If the two meet: no such pair exists.

Why is step 2 safe? The item at `right` is too large together with the **smallest** item that is left. So it is too large with every other one too. All its pairs are out.

### Reader and writer
Both start on the left. The reader looks at each item. The writer marks the place for the next item to keep. This removes items from an array in place.

```cells
before: 2, 2, 3, 5, 5, 5, 8
after: *2, *3, *5, *8, old, old, old
```

### Sliding window
We look for the shortest part with a sum of at least T. All numbers are positive.

```flow
move right, add the item > sum large enough? > note the length > remove the left item, move left > ask again
```

1. Move `right` by one and add the new item to the sum.
2. **While** the sum is at least T: note the length, then subtract the item at `left` and move `left`.
3. Repeat until `right` has reached the end.

Why does `left` never go back? If the part from `left` to `right` is already large enough, a longer part with the same start cannot be a better answer. So this start is finished.

### Why a loop in a loop is still O(n)
Do not multiply the loops. Count the moves. `right` moves n times. `left` only moves forward and never passes `right`, so it also moves at most n times, **in total**. Together that is at most 2n.

## Worked example
**A pair with the sum 10** in 1, 3, 4, 6, 8, 11. There are 15 pairs.

| Left | Right | Sum | Move | Pairs ruled out |
|---|---|---|---|---|
| 1 | 11 | 12 | right | 5, all pairs with 11 |
| 1 | 8 | 9 | left | 4, all others with 1 |
| 3 | 8 | 11 | right | 3, all others with 8 |
| 3 | 6 | 9 | left | 2, all others with 3 |
| 4 | 6 | 10 | found | |

Five comparisons decided about all 15 pairs: 5 + 4 + 3 + 2 + 1.

**The shortest part with a sum of at least 9** in 2, 1, 4, 3, 2, 5, 6, 1:

| New item | Sum | Good windows while shrinking | Sum after it | Best |
|---|---|---|---|---|
| 2, 1, 4 | 7 | none | 7 | none |
| 3 | 10 | 2 1 4 3 | 8 | 4 |
| 2 | 10 | 1 4 3 2, then 4 3 2 | 5 | 3 |
| 5 | 10 | 3 2 5 | 7 | 3 |
| 6 | 13 | 2 5 6, then 5 6 | 6 | **2** |
| 1 | 7 | none | 7 | 2 |

`right` moved 8 times and `left` 6 times. The list has 36 parts.

## In code
All three forms with the numbers from above. At the end, a search without a result in 2,000 even numbers counts the comparisons: an odd sum is impossible, so nothing can stop early.

```python
def find_pair(a, target):                # a must be sorted
    left, right, steps = 0, len(a) - 1, 0
    while left < right:
        steps += 1
        total = a[left] + a[right]
        if total == target:
            return f"{a[left]} + {a[right]}", steps
        if total > target:
            right -= 1                   # too large even with the smallest partner
        else:
            left += 1                    # too small even with the largest partner
    return "none", steps

def remove_repeats(a):                   # a must be sorted. Returns the new length
    write = 0
    for x in a:
        if write == 0 or a[write - 1] != x:
            a[write] = x                 # never ahead of the reader
            write += 1
    return write

def shortest_part(a, target):            # all numbers must be positive
    left = total = moves = 0
    best = len(a) + 1
    for right, x in enumerate(a):
        total += x
        moves += 1
        while total >= target:           # still good: note it, then try a shorter one
            best = min(best, right - left + 1)
            total -= a[left]
            left += 1
            moves += 1
    return (best if best <= len(a) else 0), moves

print("pair: %s, comparisons: %d" % find_pair([1, 3, 4, 6, 8, 11], 10))
a = [2, 2, 3, 5, 5, 5, 8]
print("without repeats:", *a[:remove_repeats(a)])
print("shortest part: %d, moves: %d" % shortest_part([2, 1, 4, 3, 2, 5, 6, 1], 9))
even = [2 * i for i in range(2000)]
print("large list: %s, comparisons: %d" % find_pair(even, 2001), "of", 2000 * 1999 // 2)
```

```java
import java.util.*;
import java.util.stream.*;

public class Main {
    static String findPair(int[] a, int target) {            // a must be sorted
        int left = 0, right = a.length - 1, steps = 0;
        String found = "none";
        while (left < right) {
            steps++;
            long total = (long) a[left] + a[right];          // two ints may not fit in an int
            if (total == target) { found = a[left] + " + " + a[right]; break; }
            if (total > target) right--;                     // too large even with the smallest
            else left++;                                     // too small even with the largest
        }
        return found + ", comparisons: " + steps;
    }

    static int removeRepeats(int[] a) {                      // a must be sorted
        int write = 0;
        for (int x : a)
            if (write == 0 || a[write - 1] != x) a[write++] = x;  // never ahead of the reader
        return write;                                        // the new length
    }

    static String shortestPart(int[] a, int target) {        // all numbers must be positive
        int left = 0, moves = 0, best = a.length + 1;
        long total = 0;
        for (int right = 0; right < a.length; right++) {
            total += a[right];
            moves++;
            while (total >= target) {                        // good: note it, then try shorter
                best = Math.min(best, right - left + 1);
                total -= a[left++];
                moves++;
            }
        }
        return (best <= a.length ? best : 0) + ", moves: " + moves;
    }

    public static void main(String[] args) {
        System.out.println("pair: " + findPair(new int[]{1, 3, 4, 6, 8, 11}, 10));
        int[] a = {2, 2, 3, 5, 5, 5, 8};
        System.out.println("without repeats: " + Arrays.stream(a, 0, removeRepeats(a))
            .mapToObj(Integer::toString).collect(Collectors.joining(" ")));
        System.out.println("shortest part: " + shortestPart(new int[]{2, 1, 4, 3, 2, 5, 6, 1}, 9));
        int[] even = IntStream.range(0, 2000).map(i -> 2 * i).toArray();
        System.out.println("large list: " + findPair(even, 2001) + " of " + 2000 * 1999 / 2);
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <string>
#include <vector>
using Ints = std::vector<int>;

std::string find_pair(const Ints& a, int target) {           // a must be sorted
    int left = 0, right = static_cast<int>(a.size()) - 1, steps = 0;
    std::string found = "none";
    while (left < right) {
        ++steps;
        long long total = 0LL + a[left] + a[right];          // two ints may not fit in an int
        if (total == target) {
            found = std::to_string(a[left]) + " + " + std::to_string(a[right]);
            break;
        }
        if (total > target) --right;                         // too large even with the smallest
        else ++left;                                         // too small even with the largest
    }
    return found + ", comparisons: " + std::to_string(steps);
}

void shortest_part(const Ints& a, int target) {              // all numbers must be positive
    const int n = static_cast<int>(a.size());
    int left = 0, moves = 0, best = n + 1;
    long long total = 0;
    for (int right = 0; right < n; ++right) {
        total += a[right];
        ++moves;
        while (total >= target) {                            // good: note it, then try shorter
            best = std::min(best, right - left + 1);
            total -= a[left++];
            ++moves;
        }
    }
    std::cout << "shortest part: " << (best <= n ? best : 0) << ", moves: " << moves << "\n";
}

int main() {
    std::cout << "pair: " << find_pair({1, 3, 4, 6, 8, 11}, 10) << "\n";
    Ints a{2, 2, 3, 5, 5, 5, 8};
    size_t write = 0;
    for (int x : a)
        if (write == 0 || a[write - 1] != x) a[write++] = x; // never ahead of the reader
    a.resize(write);
    std::cout << "without repeats:";
    for (int x : a) std::cout << " " << x;
    std::cout << "\n";
    shortest_part({2, 1, 4, 3, 2, 5, 6, 1}, 9);
    Ints even;
    for (int i = 0; i < 2000; ++i) even.push_back(2 * i);
    std::cout << "large list: " << find_pair(even, 2001) << " of " << 2000 * 1999 / 2 << "\n";
}
```

```go
package main

import (
	"fmt"
	"strings"
)

func findPair(a []int, target int) string { // a must be sorted
	left, right, steps := 0, len(a)-1, 1
	for ; left < right; steps++ {
		switch total := a[left] + a[right]; {
		case total == target:
			return fmt.Sprintf("%d + %d, comparisons: %d", a[left], a[right], steps)
		case total > target:
			right-- // too large even with the smallest partner
		default:
			left++ // too small even with the largest partner
		}
	}
	return fmt.Sprint("none, comparisons: ", steps-1)
}
func removeRepeats(a []int) []int { // a must be sorted
	kept := a[:0] // the same memory, length 0: append is the writer
	for _, x := range a {
		if len(kept) == 0 || kept[len(kept)-1] != x {
			kept = append(kept, x)
		}
	}
	return kept
}
func shortestPart(a []int, target int) (best, moves int) { // all numbers must be positive
	left, total := 0, 0
	for right, x := range a {
		total += x
		moves++
		for total >= target { // still good: note it, then try a shorter one
			if size := right - left + 1; best == 0 || size < best {
				best = size
			}
			total -= a[left]
			left++
			moves++
		}
	}
	return
}

func main() {
	fmt.Println("pair:", findPair([]int{1, 3, 4, 6, 8, 11}, 10))
	kept := removeRepeats([]int{2, 2, 3, 5, 5, 5, 8})
	fmt.Println("without repeats:", strings.Trim(fmt.Sprint(kept), "[]"))
	best, moves := shortestPart([]int{2, 1, 4, 3, 2, 5, 6, 1}, 9)
	fmt.Printf("shortest part: %d, moves: %d\n", best, moves)
	even := make([]int, 2000)
	for i := range even {
		even[i] = 2 * i
	}
	fmt.Println("large list:", findPair(even, 2001), "of", 2000*1999/2)
}
```

```js
function findPair(a, target) { // a must be sorted
  let left = 0, right = a.length - 1, steps = 0;
  while (left < right) {
    steps++;
    const total = a[left] + a[right];
    if (total === target) return `${a[left]} + ${a[right]}, comparisons: ${steps}`;
    if (total > target) right--; // too large even with the smallest partner
    else left++; // too small even with the largest partner
  }
  return `none, comparisons: ${steps}`;
}

function removeRepeats(a) { // a must be sorted
  let write = 0;
  for (const x of a) {
    if (write === 0 || a[write - 1] !== x) a[write++] = x; // never ahead of the reader
  }
  a.length = write; // cut off the rest
  return a;
}

function shortestPart(a, target) { // all numbers must be positive
  let left = 0, total = 0, moves = 0, best = Infinity;
  for (let right = 0; right < a.length; right++) {
    total += a[right];
    moves++;
    while (total >= target) { // still good: note it, then try a shorter one
      best = Math.min(best, right - left + 1);
      total -= a[left++];
      moves++;
    }
  }
  return `${best === Infinity ? 0 : best}, moves: ${moves}`;
}

console.log('pair:', findPair([1, 3, 4, 6, 8, 11], 10));
console.log('without repeats:', ...removeRepeats([2, 2, 3, 5, 5, 5, 8]));
console.log('shortest part:', shortestPart([2, 1, 4, 3, 2, 5, 6, 1], 9));
const even = Array.from({ length: 2000 }, (_, i) => 2 * i);
console.log('large list:', findPair(even, 2001), 'of', (2000 * 1999) / 2);
```

```output
pair: 4 + 6, comparisons: 5
without repeats: 2 3 5 8
shortest part: 2, moves: 14
large list: none, comparisons: 1999 of 1999000
```

**What differs between the languages.** After the in-place step, the old items are still at the end of the array. Python, C++ and JavaScript can cut a list. A Java array keeps its length, so you must return the new one. Go returns a shorter slice of the same memory. If you still hold the old slice, you see a mix of new and old items. In JavaScript, `sort()` compares numbers as text: write `sort((x, y) => x - y)` before you use two pointers.

## What goes wrong
- **A window with negative numbers.** Shortest part with a sum of at least 6 in 3, -2, 6: the window grows to all three items (sum 7), drops the 3 (sum 4) and stops. It reports 3, but the item 6 alone is enough. Fix: [[prefix-sum|prefix sums]] with a map if you need an exact sum. For "at least T", keep the prefix sums in a deque, a queue that is open at both ends, in rising order.
- **The list is not sorted.** The proof for the pair search is gone, and pairs are missed without an error. Fix: sort first, or use a set.
- **The original positions are lost.** Sorting destroys them. Fix: sort pairs of value and index, or use a hash table.
- **`if` in place of `while`.** One new item can allow several steps on the left. With `if` the best answer is missed.
- **"Exactly k" in one window.** More items can make the condition true and false again. Fix: count "at most k" and subtract "at most k - 1".

| Choose | When |
|---|---|
| From both ends | Sorted, and you look for a pair |
| Sliding window | Contiguous part, and growing it changes the condition in one direction only |
| Prefix sums and a map | Contiguous part with an exact sum, any numbers |
| Hash table | A pair in an unsorted list, memory is available |

## One level deeper
**Databases join this way.** In a merge join, both inputs are sorted by the join key. One pointer runs through each, and the smaller key moves on. The hard part is duplicates: if three rows on the left and four on the right have the same key, the result has 12 rows. PostgreSQL remembers the start of the group on one side and jumps back to it for the next equal row. So here one pointer does go back, and with many duplicates the cost rises towards n × m. See [[join-algorithms]].

**Unequal lengths.** To find common items in a sorted list of 100 and one of 10 million, single steps are a waste. **Galloping** jumps 1, 2, 4, 8 places ahead and then uses [[binary-search]] inside the last jump. Python's sort does this when one of two runs wins many times in a row.

**A window needs an "undo".** A sum is easy: subtract the item that leaves. A maximum is not. If the maximum leaves, what is the second largest? A [[monotonic-stack|monotonic deque]] keeps the candidates in order, and each item enters and leaves once. So the total stays O(n).

**Decimal numbers drift.** Adding and subtracting [[floating-point]] values millions of times collects small rounding errors. Add whole numbers, or calculate the sum anew from time to time.

**What to say in an interview.** Name the proof, not the pattern: "I can drop this item, because it is too large even with the smallest partner."

## Check yourself
? Why must the list be sorted for the pair search?
! Only then is the left item the smallest and the right item the largest of the rest. The step rules out all pairs of one item, and the proof needs this order.

? The window code has a loop inside a loop. Why is it not O(n²)?
! The left index only moves forward and never passes the right one. Over the whole run it moves at most n times, so all steps together are at most 2n.

? Which method do you choose for "the longest part with a sum of exactly 0"?
! Such a part contains negative numbers or only zeros, so in general a window does not work. Store the first position of each prefix sum in a map, beginning with the sum 0 at the start. When the same sum comes again, the part between has the sum 0.

? A colleague's function finds the shortest part correctly in all tests, but after a new feature with refunds it sometimes returns too long parts. Why?
! Refunds are negative numbers. Shrinking stops as soon as the sum is too small, although a shorter part behind a negative number would be good. The assumption "all numbers are positive" is broken.
