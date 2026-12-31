short: Big O says how the cost of a program grows when the input grows. It ignores constant factors, so you can compare two ideas before you write or measure them.
lessons: dsa/0, dsa/20, python/4, java/9
---
## In plain words
You look for a name in a printed phone book. Person A reads every name from page 1. Person B opens the book in the middle, decides which half is right, and repeats. Now the book becomes twice as thick. Person A needs twice as long. Person B needs one more step.

**Big O** describes exactly this: how the number of steps grows with the size of the input, called **n**. Person A is O(n), person B is O(log n). It does not say how many seconds a step takes. It says what happens to the time when n becomes 10 or 1,000 times larger.

## Why it exists
A measurement is true for one machine, one language and one input. A test with 100 rows takes 1 ms and looks perfect. With 100,000 rows in production, the same code may take 1 second or 17 minutes.

So we need a statement about the **shape** of the growth, one that stays true on a faster computer. With an O(n²) program, a machine with 10 times the speed only allows an input about 3 times larger.

The same language works for memory. **Time complexity** counts steps. **Space complexity** counts the extra memory that the algorithm needs.

## How it works
### From code to a formula
1. **Say what n is.** The length of a list, the number of users, the digits of a number. With two inputs, use two letters.
2. **Count the steps** as a formula in n. One step is work that does not depend on n, such as an addition or reading `a[i]`.
3. **Keep only the term that grows fastest.** In 3n² + 20n + 500, the first term is over 99% of the total at n = 10,000.
4. **Drop the constant factor.** What remains is O(n²).

The exact meaning: the steps are at most a constant times n², from some n onwards.

### Rules for reading code
- Two blocks one after another: add. O(n) + O(n²) is O(n²).
- A loop inside a loop: multiply, if the inner loop really runs again from the start each time.
- The input is halved in each step: O(log n). A billion items need about 30 halvings.
- Halve the input, and do n steps of work on every level: **O(n log n)**. This is merge sort.
- A call inside a loop has its own cost. `x in list` in Python hides a loop.

### The usual classes
Steps for n = 1,000,000 (logarithmic scale):

```bars
log
log n: 20 steps
n: 1000000 steps
n log n: 20000000 steps
n²: 1000000000000 steps
```

| Class | If n doubles, the steps | Example |
|---|---|---|
| O(1) | stay the same | Read `a[i]`; on average a lookup in a [[hash-table]] |
| O(log n) | grow by one more step | [[binary-search]] |
| O(n) | double | Read a list once |
| O(n log n) | a little more than double | Good general [[sorting]] |
| O(n²) | become 4 times as many | Compare all pairs |
| O(2ⁿ) | are squared | Try all subsets |

## Worked example
Task: does a list contain the same number twice? Here are three correct ideas.

**All pairs.** Compare item 1 with all later items, then item 2, and so on. For 5 items these are 4 + 3 + 2 + 1 = 10 comparisons. In general it is n × (n - 1) / 2, which is n²/2 - n/2. Drop the smaller term and the factor: O(n²).

**Sort first.** Equal numbers become neighbours. Sorting costs O(n log n), then one pass costs O(n). The larger one wins: O(n log n).

**A set.** Put each item in a set and ask first if it is there. This is O(n) on average, but it needs O(n) extra memory.

Take 100 million simple steps per second as a rough speed:

| n | All pairs | Sort, n × log₂ n | Set |
|---|---|---|---|
| 1,000 | 499,500 | about 10,000 | 1,000 |
| 100,000 | about 5 billion | about 1.7 million | 100,000 |
| Time for 100,000 | 50 seconds | 17 ms | 1 ms |

From the first row to the second, n grows by 100. The pairs grow by 100² = 10,000. The real set is slower than 1 ms, because a step in a hash table costs more than a comparison. The order stays the same.

## In code
The program counts steps, not time, so the result is the same on every machine. It runs four algorithms with n = 1,024 and n = 2,048 and shows the factor between the two.

```python
def merge_sort(a):
    """Returns the sorted list and how many items were written."""
    if len(a) < 2:
        return a, 0
    mid = len(a) // 2
    left, s1 = merge_sort(a[:mid])
    right, s2 = merge_sort(a[mid:])
    out, i, j = [], 0, 0
    while len(out) < len(a):
        if j == len(right) or (i < len(left) and left[i] <= right[j]):
            out.append(left[i]); i += 1
        else:
            out.append(right[j]); j += 1
    return out, s1 + s2 + len(out)

def binary_search(a, x):
    lo, hi, steps = 0, len(a), 0
    while lo < hi:
        steps += 1
        mid = (lo + hi) // 2
        if a[mid] < x:
            lo = mid + 1
        else:
            hi = mid
    return steps

def all_pairs(a):
    steps = 0
    for i in range(len(a)):
        for j in range(i + 1, len(a)):
            steps += 1               # here a[i] and a[j] would be compared
    return steps

def measure(n):
    a = [i * 7 % n for i in range(n)]            # 0 to n-1 in mixed order
    ordered, sort_steps = merge_sort(a)
    scan = 0
    while scan < n and a[scan] != n:             # n is not in the list: go to the end
        scan += 1
    return binary_search(ordered, n), scan, sort_steps, all_pairs(a)

names = ["log n", "n", "n log n", "n^2"]
for name, x, y in zip(names, measure(1024), measure(2048)):
    print(f"{name}: {x} -> {y}, factor {y / x:.2f}")
```

```java
import java.util.*;

public class Main {
    static int written;

    static int[] mergeSort(int[] a) {
        if (a.length < 2) return a;
        int mid = a.length / 2, i = 0, j = 0;
        int[] left = mergeSort(Arrays.copyOfRange(a, 0, mid));
        int[] right = mergeSort(Arrays.copyOfRange(a, mid, a.length));
        int[] out = new int[a.length];
        for (int k = 0; k < out.length; k++, written++) {
            boolean takeLeft = j == right.length || (i < left.length && left[i] <= right[j]);
            out[k] = takeLeft ? left[i++] : right[j++];
        }
        return out;
    }

    static int binarySearch(int[] a, int x) {
        int lo = 0, hi = a.length, steps = 0;
        while (lo < hi) {
            steps++;
            int mid = (lo + hi) >>> 1;
            if (a[mid] < x) lo = mid + 1; else hi = mid;
        }
        return steps;
    }

    static int allPairs(int[] a) {
        int steps = 0;
        for (int i = 0; i < a.length; i++)
            for (int j = i + 1; j < a.length; j++) steps++;  // would compare a[i] and a[j]
        return steps;
    }

    static int[] measure(int n) {
        int[] a = new int[n];
        for (int i = 0; i < n; i++) a[i] = i * 7 % n;        // 0 to n-1 in mixed order
        written = 0;
        int[] ordered = mergeSort(a);
        int scan = 0;
        while (scan < n && a[scan] != n) scan++;             // n is not there: go to the end
        return new int[]{binarySearch(ordered, n), scan, written, allPairs(a)};
    }

    public static void main(String[] args) {
        String[] names = {"log n", "n", "n log n", "n^2"};
        int[] x = measure(1024), y = measure(2048);
        for (int i = 0; i < names.length; i++)
            System.out.printf(Locale.ROOT, "%s: %d -> %d, factor %.2f%n",
                names[i], x[i], y[i], (double) y[i] / x[i]);
    }
}
```

```cpp
#include <array>
#include <cstdio>
#include <vector>
using Ints = std::vector<int>;

// Sorts a and returns how many items were written
int merge_sort(Ints& a) {
    if (a.size() < 2) return 0;
    auto mid = a.begin() + static_cast<long>(a.size() / 2);
    Ints left(a.begin(), mid), right(mid, a.end());
    int steps = merge_sort(left) + merge_sort(right);
    size_t i = 0, j = 0;
    for (int& place : a) {
        bool take_left = j == right.size() || (i < left.size() && left[i] <= right[j]);
        place = take_left ? left[i++] : right[j++];
        ++steps;
    }
    return steps;
}

int binary_search(const Ints& a, int x) {
    size_t lo = 0, hi = a.size();
    int steps = 0;
    while (lo < hi) {
        ++steps;
        size_t mid = lo + (hi - lo) / 2;
        if (a[mid] < x) lo = mid + 1; else hi = mid;
    }
    return steps;
}

int all_pairs(const Ints& a) {
    int steps = 0;
    for (size_t i = 0; i < a.size(); ++i)
        for (size_t j = i + 1; j < a.size(); ++j) ++steps;   // would compare a[i] and a[j]
    return steps;
}

std::array<int, 4> measure(int n) {
    Ints a;
    for (int i = 0; i < n; ++i) a.push_back(i * 7 % n);      // 0 to n-1 in mixed order
    Ints ordered = a;
    int written = merge_sort(ordered), scan = 0;
    for (int item : a) { ++scan; if (item == n) break; }     // n is not there: go to the end
    return {binary_search(ordered, n), scan, written, all_pairs(a)};
}

int main() {
    const char* names[] = {"log n", "n", "n log n", "n^2"};
    auto x = measure(1024), y = measure(2048);
    for (size_t i = 0; i < x.size(); ++i)
        std::printf("%s: %d -> %d, factor %.2f\n", names[i], x[i], y[i], double(y[i]) / x[i]);
}
```

```go
package main

import "fmt"

func mergeSort(a []int) ([]int, int) { // sorted slice, number of items written
	if len(a) < 2 {
		return a, 0
	}
	left, s1 := mergeSort(a[:len(a)/2])
	right, s2 := mergeSort(a[len(a)/2:])
	out, i, j := make([]int, 0, len(a)), 0, 0
	for len(out) < len(a) {
		if j == len(right) || (i < len(left) && left[i] <= right[j]) {
			out, i = append(out, left[i]), i+1
		} else {
			out, j = append(out, right[j]), j+1
		}
	}
	return out, s1 + s2 + len(out)
}

func binarySearch(a []int, x int) (steps int) {
	for lo, hi := 0, len(a); lo < hi; steps++ {
		if mid := (lo + hi) / 2; a[mid] < x {
			lo = mid + 1
		} else {
			hi = mid
		}
	}
	return
}

func measure(n int) [4]int {
	a, scan, pairs := make([]int, n), 0, 0
	for i := range a {
		a[i] = i * 7 % n // 0 to n-1 in mixed order
	}
	ordered, written := mergeSort(a)
	for scan < n && a[scan] != n { // n is not in the list: go to the end
		scan++
	}
	for i := range a {
		for range a[i+1:] { // here a[i] would be compared with each later item
			pairs++
		}
	}
	return [4]int{binarySearch(ordered, n), scan, written, pairs}
}

func main() {
	x, y := measure(1024), measure(2048)
	for i, name := range []string{"log n", "n", "n log n", "n^2"} {
		fmt.Printf("%s: %d -> %d, factor %.2f\n", name, x[i], y[i], float64(y[i])/float64(x[i]))
	}
}
```

```js
let written = 0;
function mergeSort(a) {
  if (a.length < 2) return a;
  const mid = a.length >> 1, out = [];
  const left = mergeSort(a.slice(0, mid)), right = mergeSort(a.slice(mid));
  let i = 0, j = 0;
  while (out.length < a.length) {
    const takeLeft = j === right.length || (i < left.length && left[i] <= right[j]);
    out.push(takeLeft ? left[i++] : right[j++]);
    written++;
  }
  return out;
}

function binarySearch(a, x) {
  let lo = 0, hi = a.length, steps = 0;
  while (lo < hi) {
    steps++;
    const mid = (lo + hi) >> 1;
    if (a[mid] < x) lo = mid + 1; else hi = mid;
  }
  return steps;
}

function allPairs(a) {
  let steps = 0;
  for (let i = 0; i < a.length; i++)
    for (let j = i + 1; j < a.length; j++) steps++; // here a[i] and a[j] would be compared
  return steps;
}

function measure(n) {
  const a = Array.from({ length: n }, (_, i) => i * 7 % n); // 0 to n-1 in mixed order
  written = 0;
  const ordered = mergeSort(a);
  let scan = 0;
  while (scan < n && a[scan] !== n) scan++; // n is not in the list: go to the end
  return [binarySearch(ordered, n), scan, written, allPairs(a)];
}

const x = measure(1024), y = measure(2048);
['log n', 'n', 'n log n', 'n^2'].forEach((name, i) =>
  console.log(`${name}: ${x[i]} -> ${y[i]}, factor ${(y[i] / x[i]).toFixed(2)}`));
```

```output
log n: 10 -> 11, factor 1.10
n: 1024 -> 2048, factor 2.00
n log n: 10240 -> 22528, factor 2.20
n^2: 523776 -> 2096128, factor 4.00
```

**What differs between the languages.** The classes are the same, but equal-looking operations are not. Taking a part of a list or text copies it in Python (`a[1:]`), Java (`substring`), C++ (`substr`) and, for arrays, JavaScript (`slice`): O(n). In Go, `a[1:]` is only a new view: O(1). C++ has `string_view` for the same purpose. So a recursive function that passes "the rest of the list" can be O(n) in Go and O(n²) in Python.

## What goes wrong
- **A hidden loop.** `if x in seen` with a Python list, `list.contains` in Java or `includes` in JavaScript is O(n). Inside a loop it is O(n²). Fix: use a set.
- **Text built in a loop.** In Java, `s += part` copies the whole text each time, so n parts cost O(n²). Fix: `StringBuilder`, or `"".join(parts)` in Python.
- **Two sizes, one letter.** Comparing n users with m orders is O(n × m). If you call it O(n), you hide the larger number.
- **Average sold as a guarantee.** A hash lookup is O(1) on average and O(n) in the worst case. Say which one you mean.

| Choose | When |
|---|---|
| The better class | n can grow, or you do not know its limit |
| The simpler O(n²) code | n is fixed and small, such as 12 months |
| A measurement | Two ideas have the same class, or n is small |

## One level deeper
**Big O and worst case are two different things.** Best, average and worst case say **which input** you look at. Big O says **how you bound the growth** for it. Quicksort is O(n log n) on average and O(n²) in the worst case. Big O is an upper bound. Omega (Ω) is a lower bound, and Theta (Θ) means that both are the same. In interviews, people often say O and mean Θ.

**Amortised** is a third idea: a guarantee for a whole sequence of operations. One append to a [[dynamic-array]] may cost O(n), but n appends together cost O(n).

**Constants decide for small n.** Real sort functions use this. The C++ library of GCC sorts with quicksort steps, but it leaves parts of 16 or fewer items to insertion sort, which is O(n²). For so few items it is faster. If the quicksort steps go too deep, it changes to heapsort, so the whole sort stays O(n log n) even in the worst case.

**Memory access is not one step.** An access that is already in the processor cache takes about 1 ns. Main memory takes about 100 ns. So a scan through an array beats a walk through a [[linked-list]] of the same length, although both are O(n). See [[memory-hierarchy]].

**The stack counts too.** A recursion of depth n needs O(n) space, even if it creates no list. The merge sort above needs O(n) extra memory for its copies.

**Some limits are proven.** A sort that only compares items needs at least about n log₂ n comparisons in the worst case. The reason: n items have n! possible orders, and each comparison at best halves the orders that remain.

## Check yourself
? A loop over n items contains a second loop. Is it always O(n²)?
! No. Count the total steps of the inner loop. If it always runs 10 times, the total is O(n). If its position only moves forward and never starts again, as in a sliding window, it makes at most n steps in total, and the sum is O(n) too.

? A job takes 2 seconds for 10,000 rows and 8 seconds for 20,000 rows. What do you expect for 100,000 rows?
! Double the input, four times the time: this looks like O(n²). From 10,000 to 100,000 is a factor of 10, so expect 100 times as long, about 200 seconds. Look for a loop inside a loop or a hidden search.

? Your O(n) version is slower than the old O(n²) version in a test with 20 items. Is the analysis wrong?
! No. Big O says nothing about small inputs. Building a set may cost more than 190 cheap comparisons. Measure with the size that production really has.

? Why can no algorithm that only compares items sort in O(n)?
! It must tell n! different orders apart. Each comparison has two results, so k comparisons separate at most 2ᵏ orders. So k must be at least log₂(n!), and that grows like n log n.
