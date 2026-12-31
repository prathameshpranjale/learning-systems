short: Binary search finds the border between "no" and "yes" in an ordered row of candidates. It looks at the middle and drops half of the row, so a billion candidates need about 30 looks.
lessons: dsa/5, python/4
---
## In plain words
A friend thinks of a number from 1 to 100. You may ask "is it at least 50?". One answer removes about half of the numbers. You ask about the middle of what is left, and again, and after seven questions only one number remains.

**Binary search** does the same with a row of candidates whose answers to one yes-or-no question change only once, from no to yes. It asks the middle candidate, throws away the half that cannot contain the change, and repeats until one place is left.

A sorted array is the most common example: "is this value at least 30?" is no for the small values and yes for all later ones.

## Why it exists
The simple search looks at each item from the start. For a million items this is a million looks in the worst case, because "not this one" removes only one candidate.

If the items are sorted, a look says much more. When the middle value is too small, everything before it is too small as well. One comparison removes half of the row.

The cost therefore grows with the number of halvings, which is the logarithm of n. In [[big-o]] terms this is O(log n):

| Candidates | One by one, worst case | Halving, worst case |
|---|---|---|
| 1,000 | 1,000 | 10 |
| 1,000,000 | 1,000,000 | 20 |
| 1,000,000,000 | 1,000,000,000 | 30 |

The price is the order: somebody must sort the data first and keep it sorted.

## How it works
Many people learn "find the value x". A better question is: **where is the first yes?** It also works for duplicates, for missing values, and for problems without an array.

Keep two borders, `lo` and `hi`. They follow a rule that is true before and after each step. Such a rule is called an **invariant**:

- Everything before `lo` is known to be **no**.
- Everything from `hi` on is known to be **yes**.
- Only the places from `lo` to `hi - 1` are unknown.

```cells
Answers: no, no, no, *? (lo), ?, ?, ?, *yes (hi), yes
```

At the start nothing is known, so `lo = 0` and `hi = n`. The value `n` is one place behind the end. It is the answer when no item says yes.

```flow
ask the middle > yes > the first yes is here or before > hi = mid
ask the middle > no > the first yes is after this place > lo = mid + 1
```

1. While `lo < hi`, compute `mid = lo + (hi - lo) / 2`, rounded down.
2. If `mid` says yes, set `hi = mid`. It may be the first yes.
3. If `mid` says no, set `lo = mid + 1`.
4. When `lo == hi`, nothing is unknown. That place is the answer.

**Why it stops:** `mid` is rounded down, so it is always smaller than `hi`. Both branches make the unknown part smaller by at least one place.

**Why it is right:** each branch keeps the invariant true. At the end the two known parts touch, and `lo` is the border.

## Worked example
Eleven sorted values, with some duplicates. The index stands in brackets:

```cells
Value: [0] 2, [1] 4, [2] 4, [3] 4, [4] 9, [5] 13, [6] 21, *[7] 30, *[8] 30, [9] 41, [10] 57
```

Find the first value that is at least 30.

| lo | hi | mid | Value | At least 30? | Then |
|---|---|---|---|---|---|
| 0 | 11 | 5 | 13 | no | lo = 6 |
| 6 | 11 | 8 | 30 | yes | hi = 8 |
| 6 | 8 | 7 | 30 | yes | hi = 7 |
| 6 | 7 | 6 | 21 | no | lo = 7 |

The answer is index 7, after 4 looks. Step 2 already saw a 30, but did not stop. So it finds the **first** 30 and not just any.

Three more results come from the same search:

- **How many 30s?** The first value above 30 is at index 9. So there are 9 - 7 = 2.
- **Is 10 in the array?** The first value of at least 10 is at index 5, and it is 13. So 10 is missing, and index 5 is the place where you would insert it.
- **Is 99 in the array?** The search returns 11, behind the end. Check this before you read the item.

## In code
The first part repeats the table. The second part has no array: one billion software builds, and all of them are bad from number 617,283,945 on. The program finds that build and counts its questions.

```python
def first_true(lo, hi, ok):
    while lo < hi:
        mid = lo + (hi - lo) // 2
        if ok(mid):
            hi = mid          # mid may be the first yes: keep it
        else:
            lo = mid + 1      # mid is a no: drop it
    return lo

a = [2, 4, 4, 4, 9, 13, 21, 30, 30, 41, 57]

def at_least_30(i):
    print(f"look at {i}: {a[i]}")
    return a[i] >= 30

first = first_true(0, len(a), at_least_30)
after = first_true(0, len(a), lambda i: a[i] > 30)
print(f"first 30 at {first}, count {after - first}")
print("place for 10:", first_true(0, len(a), lambda i: a[i] >= 10))

questions = 0
def is_bad(build):
    global questions
    questions += 1
    return build >= 617283945

print("first bad build:", first_true(0, 1_000_000_000, is_bad))
print("questions:", questions)
```

```java
import java.util.function.IntPredicate;

public class Main {
    static int questions = 0;

    static int firstTrue(int lo, int hi, IntPredicate ok) {
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;   // lo + hi could be too large for an int
            if (ok.test(mid)) hi = mid;     // mid may be the first yes: keep it
            else lo = mid + 1;              // mid is a no: drop it
        }
        return lo;
    }

    public static void main(String[] args) {
        int[] a = {2, 4, 4, 4, 9, 13, 21, 30, 30, 41, 57};
        int first = firstTrue(0, a.length, i -> {
            System.out.println("look at " + i + ": " + a[i]);
            return a[i] >= 30;
        });
        int after = firstTrue(0, a.length, i -> a[i] > 30);
        System.out.println("first 30 at " + first + ", count " + (after - first));
        System.out.println("place for 10: " + firstTrue(0, a.length, i -> a[i] >= 10));

        int bad = firstTrue(0, 1_000_000_000, build -> {
            questions++;
            return build >= 617283945;
        });
        System.out.println("first bad build: " + bad);
        System.out.println("questions: " + questions);
    }
}
```

```cpp
#include <iostream>
#include <vector>

template <class Pred>
int first_true(int lo, int hi, Pred ok) {
    while (lo < hi) {
        const int mid = lo + (hi - lo) / 2;   // lo + hi could be too large for an int
        if (ok(mid)) hi = mid;                // mid may be the first yes: keep it
        else lo = mid + 1;                    // mid is a no: drop it
    }
    return lo;
}

int main() {
    const std::vector<int> a{2, 4, 4, 4, 9, 13, 21, 30, 30, 41, 57};
    const int n = static_cast<int>(a.size());
    const int first = first_true(0, n, [&](int i) {
        std::cout << "look at " << i << ": " << a[i] << "\n";
        return a[i] >= 30;
    });
    const int after = first_true(0, n, [&](int i) { return a[i] > 30; });
    std::cout << "first 30 at " << first << ", count " << after - first << "\n";
    std::cout << "place for 10: " << first_true(0, n, [&](int i) { return a[i] >= 10; }) << "\n";

    int questions = 0;
    const int bad = first_true(0, 1'000'000'000, [&](int build) {
        ++questions;
        return build >= 617283945;
    });
    std::cout << "first bad build: " << bad << "\nquestions: " << questions << "\n";
}
```

```go
package main

import "fmt"

func firstTrue(lo, hi int, ok func(int) bool) int {
	for lo < hi {
		mid := lo + (hi-lo)/2
		if ok(mid) {
			hi = mid // mid may be the first yes: keep it
		} else {
			lo = mid + 1 // mid is a no: drop it
		}
	}
	return lo
}

func main() {
	a := []int{2, 4, 4, 4, 9, 13, 21, 30, 30, 41, 57}
	first := firstTrue(0, len(a), func(i int) bool {
		fmt.Printf("look at %d: %d\n", i, a[i])
		return a[i] >= 30
	})
	after := firstTrue(0, len(a), func(i int) bool { return a[i] > 30 })
	fmt.Printf("first 30 at %d, count %d\n", first, after-first)
	fmt.Println("place for 10:", firstTrue(0, len(a), func(i int) bool { return a[i] >= 10 }))

	questions := 0
	bad := firstTrue(0, 1_000_000_000, func(build int) bool {
		questions++
		return build >= 617283945
	})
	fmt.Println("first bad build:", bad)
	fmt.Println("questions:", questions)
}
```

```js
function firstTrue(lo, hi, ok) {
  while (lo < hi) {
    const mid = lo + Math.floor((hi - lo) / 2); // without floor, mid can be 5.5
    if (ok(mid)) hi = mid;                      // mid may be the first yes: keep it
    else lo = mid + 1;                          // mid is a no: drop it
  }
  return lo;
}

const a = [2, 4, 4, 4, 9, 13, 21, 30, 30, 41, 57];
const first = firstTrue(0, a.length, i => {
  console.log(`look at ${i}: ${a[i]}`);
  return a[i] >= 30;
});
const after = firstTrue(0, a.length, i => a[i] > 30);
console.log(`first 30 at ${first}, count ${after - first}`);
console.log('place for 10:', firstTrue(0, a.length, i => a[i] >= 10));

let questions = 0;
const bad = firstTrue(0, 1_000_000_000, build => {
  questions++;
  return build >= 617283945;
});
console.log('first bad build:', bad);
console.log('questions:', questions);
```

```output
look at 5: 13
look at 8: 30
look at 7: 30
look at 6: 21
first 30 at 7, count 2
place for 10: 5
first bad build: 617283945
questions: 30
```

**What differs between the languages.** Python has `bisect_left`, C++ `std::lower_bound`: both find the first value of at least x. Go's `sort.Search(n, ok)` is the function above. Java's `Arrays.binarySearch` returns **any** index of x, or `-(insert place) - 1` if x is missing. JavaScript has nothing built in.

## What goes wrong
- **The data is not sorted, or is sorted in another way.** There is no error, only a wrong answer. Typical: the list was sorted ignoring upper and lower case, but the search compares exactly. Use the same comparison for both.
- **The loop never ends.** With `lo = mid`, the state `lo = 3, hi = 4` gives `mid = 3` for ever. If a branch keeps `mid`, it must be the `hi` branch when you round down.
- **`lo + hi` overflows.** An `int` ends at 2,147,483,647. With more than about a billion items the sum can become negative. The Java library had [this bug](https://research.google/blog/extra-extra-read-all-about-it-nearly-all-binary-searches-and-mergesorts-are-broken/) for about nine years. Write `lo + (hi - lo) / 2`.
- **The answers change more than once.** Yes, no, yes has no single border. A flaky test in `git bisect` creates exactly this, and the search ends at an innocent commit.

| Choose | When |
|---|---|
| Binary search | The data is sorted and seldom changes, or you search a range or a limit |
| [[hash-table]] | You only ask "is exactly this key there?" |
| A search tree | You need the order, and items come and go all the time |
| A simple scan | Only a few dozen items, or a single search in unsorted data |

## One level deeper
**A look is not always cheap.** Take 100 million sorted keys of 8 bytes, or 800 MB. A search needs 27 looks. They jump far, so in a single search most of them miss the processor's caches and wait for main memory, often about 100 ns each. Only the last few share a [[cache-line]], which holds 8 such keys. If you search again and again, the first middles are always the same and stay in the cache, but the later ones still miss. The direction is also hard to predict: if the program uses a normal branch, the processor guesses it wrong about half of the time.

**On a disk a look may be a page read.** This is the reason for the [[b-tree]]. PostgreSQL uses index pages of 8 kB, with room for hundreds of small keys. One page read leaves one part in some hundreds, not one half. Three or four levels are enough for many millions of rows. **Inside** each page, PostgreSQL does use binary search.

**Finding is not inserting.** The place is found in O(log n), but an insert into a sorted [[dynamic-array]] still moves all later items, which is O(n).

**The subtle point.** You do not need sorted data. You need a question whose answer changes once. "Is this load too much for 200 ms?" is such a question, if more load never makes the server faster. The highest safe load is one step before the first yes, and there is no array at all. In an interview, say the question first, then why the answer cannot change back.

## Check yourself
? What must be true before you can use binary search?
! There is a yes-or-no question whose answers over the candidates change at most once, from no to yes. A sorted array gives you that for "is the value at least x?".

? Why does `hi` start at n and not at n - 1?
! The answer may be "no item says yes". The place n, behind the last item, stands for that. With n - 1 the search would return the last item although it does not fit.

? `Arrays.binarySearch` in Java finds a value that occurs five times. Which index do you get?
! Any of the five, without a promise. If you need the first one or the count, search for the border yourself: the first value of at least x, and the first value above x.

? `git bisect` names a commit that only changed a comment. What happened?
! Probably one test answer was wrong, so the search dropped the half with the real change. If the bug shows only sometimes, run the test several times per commit and count the commit as bad if one run fails. If the test also fails at random on good commits, this rule is wrong: first repair the test, or compare how often it fails.
