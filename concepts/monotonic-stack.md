short: A monotonic stack keeps only the items that can still matter, in sorted order. It finds the next larger or smaller item for every place of an array in O(n) steps in total.
lessons: dsa/4, dsa/3
---
## In plain words
People stand in a line, and each one looks to the right for the first taller person. The short ones wait. When a tall person arrives, all shorter ones who still wait get their answer at once and go home.

A **monotonic stack** is a [[queue-stack|stack]] whose values always stay in order, only falling or only rising. Equal values may stand next to each other. Before you push a new item, you pop all items that would break the order. The new item is the answer for each popped one.

## Why it exists
Many tasks ask the same question for **every** item: where is the next larger one? Examples are the next day with a higher price, or the first lower bar beside a bar in a chart.

The simple way starts at each item and walks right until it finds the answer. For a falling array such as 9, 8, 7, 6 no walk finds anything, so each one goes to the end. For n items these are about n²/2 steps. With 100,000 items that is 5 billion.

Most of this work is repeated.

## How it works
We look for the next larger value. The stack holds the **places** of items that still wait. Their values never rise from bottom to top.

```flow
new item x > top is smaller than x > pop it: x is its answer > look at the new top
new item x > top is not smaller, or empty > push the place of x
```

1. Take the next item x.
2. While the value on top of the stack is smaller than x: pop it, and write x as its answer.
3. Push the place of x. Now x waits too.
4. At the end, whoever is still in the stack has no larger item on its right.

**Why only the top?** The top is the smallest waiting value. If x is not larger than the top, it is not larger than anything below. So one comparison is enough to stop.

**Why is nothing lost?** A popped item has its answer. It also cannot be the answer for an item further left that still waits: x is larger, and those items are not smaller than the popped one.

**Why O(n)?** There is a loop inside a loop, and this looks like n². But count the pushes and pops. Each item is pushed once and popped at most once. So there are at most 2n of them for the **whole** run. One single step can pop many items, but only items that earlier steps have pushed. In [[big-o]] terms each step is amortised O(1): cheap on average over the whole run.

### The order decides the question
| Stack from bottom to top | A pop happens when the new item is | The popped item finds |
|---|---|---|
| Falling | larger | its next larger item |
| Rising | smaller | its next smaller item |

The same run gives a second answer for free. After the pops, look at the top before you push x. It is the nearest item on the **left** that is larger than or equal to x. If the stack is empty, there is none.

### The monotonic deque
"The maximum of each window of k items" needs one change. Items also become too old, and the oldest one is at the bottom. So use a deque, which can remove at both ends:

1. At the **front**, remove the item that has left the window.
2. At the **back**, remove all items that are not larger than x. They are older **and** not larger, so they can never be the maximum again.
3. Add x at the back. The front is the maximum of the window.

## Worked example
The array is 4, 2, 2, 3, 5, 1, 3. We look for the next larger value.

| Place | x | Popped | Stack afterwards (values) |
|---|---|---|---|
| 0 | 4 | | 4 |
| 1 | 2 | | 4, 2 |
| 2 | 2 | | 4, 2, 2 |
| 3 | 3 | 2 and 2 get answer 3 | 4, 3 |
| 4 | 5 | 3 and 4 get answer 5 | 5 |
| 5 | 1 | | 5, 1 |
| 6 | 3 | 1 gets answer 3 | 5, 3 |

The answers are 5, 3, 3, 5, none, 3, none. That is 7 pushes and 5 pops. At place 2, the equal value does not pop, because 2 is not larger than 2.

Now the maximum of each window with k = 3 on the same array. The deque holds places, written here with their values:

| Place | Leaves at the front | Leaves at the back | Deque | Maximum |
|---|---|---|---|---|
| 0 | | | 4 | |
| 1 | | | 4, 2 | |
| 2 | | 2 | 4, 2 | 4 |
| 3 | 4 is too old | 2 | 3 | 3 |
| 4 | | 3 | 5 | 5 |
| 5 | | | 5, 1 | 5 |
| 6 | | 1 | 5, 3 | 5 |

## In code
Both programs of the example. The first one counts its pushes and pops.

```python
from collections import deque

def next_larger(a):
    answer, waiting, pops = ["-"] * len(a), [], 0
    for i, x in enumerate(a):
        while waiting and a[waiting[-1]] < x:   # x is the answer for the top
            answer[waiting.pop()] = x
            pops += 1
        waiting.append(i)
    print("next larger:", *answer)
    print(f"pushes {len(a)}, pops {pops}, still waiting {len(waiting)}")

def window_max(a, k):
    best, d = [], deque()                       # places; the values fall
    for i, x in enumerate(a):
        if d and d[0] <= i - k:                 # too old
            d.popleft()
        while d and a[d[-1]] <= x:              # older and not larger: useless
            d.pop()
        d.append(i)
        if i >= k - 1:
            best.append(a[d[0]])
    print("window maximum:", *best)

data = [4, 2, 2, 3, 5, 1, 3]
next_larger(data)
window_max(data, 3)
```

```java
import java.util.*;

public class Main {
    static void nextLarger(int[] a) {
        String[] answer = new String[a.length];
        Arrays.fill(answer, "-");
        Deque<Integer> waiting = new ArrayDeque<>();
        int pops = 0;
        for (int i = 0; i < a.length; i++) {
            while (!waiting.isEmpty() && a[waiting.peek()] < a[i]) {  // a[i] answers the top
                answer[waiting.pop()] = String.valueOf(a[i]);
                pops++;
            }
            waiting.push(i);
        }
        System.out.println("next larger: " + String.join(" ", answer));
        System.out.println("pushes " + a.length + ", pops " + pops
                + ", still waiting " + waiting.size());
    }

    static void windowMax(int[] a, int k) {
        var best = new StringJoiner(" ");
        Deque<Integer> d = new ArrayDeque<>();                        // places; the values fall
        for (int i = 0; i < a.length; i++) {
            if (!d.isEmpty() && d.peekFirst() <= i - k) d.pollFirst();       // too old
            while (!d.isEmpty() && a[d.peekLast()] <= a[i]) d.pollLast();    // useless
            d.addLast(i);
            if (i >= k - 1) best.add(String.valueOf(a[d.peekFirst()]));
        }
        System.out.println("window maximum: " + best);
    }

    public static void main(String[] args) {
        int[] data = {4, 2, 2, 3, 5, 1, 3};
        nextLarger(data);
        windowMax(data, 3);
    }
}
```

```cpp
#include <deque>
#include <iostream>
#include <string>
#include <vector>

void next_larger(const std::vector<int>& a) {
    std::vector<std::string> answer(a.size(), "-");
    std::vector<std::size_t> waiting;                 // a vector is a good stack
    int pops = 0;
    for (std::size_t i = 0; i < a.size(); ++i) {
        while (!waiting.empty() && a[waiting.back()] < a[i]) {   // a[i] answers the top
            answer[waiting.back()] = std::to_string(a[i]);
            waiting.pop_back();
            ++pops;
        }
        waiting.push_back(i);
    }
    std::cout << "next larger:";
    for (const auto& s : answer) std::cout << " " << s;
    std::cout << "\npushes " << a.size() << ", pops " << pops
              << ", still waiting " << waiting.size() << "\n";
}

void window_max(const std::vector<int>& a, std::size_t k) {
    std::deque<std::size_t> d;                        // places; the values fall
    std::cout << "window maximum:";
    for (std::size_t i = 0; i < a.size(); ++i) {
        if (!d.empty() && d.front() + k <= i) d.pop_front();     // too old
        while (!d.empty() && a[d.back()] <= a[i]) d.pop_back();  // older and not larger
        d.push_back(i);
        if (i + 1 >= k) std::cout << " " << a[d.front()];
    }
    std::cout << "\n";
}

int main() {
    const std::vector<int> data{4, 2, 2, 3, 5, 1, 3};
    next_larger(data);
    window_max(data, 3);
}
```

```go
package main

import (
	"fmt"
	"strconv"
	"strings"
)

func nextLarger(a []int) {
	answer := make([]string, len(a))
	var waiting []int
	pops := 0
	for i, x := range a {
		answer[i] = "-"
		for len(waiting) > 0 && a[waiting[len(waiting)-1]] < x { // x answers the top
			answer[waiting[len(waiting)-1]] = strconv.Itoa(x)
			waiting = waiting[:len(waiting)-1]
			pops++
		}
		waiting = append(waiting, i)
	}
	fmt.Println("next larger:", strings.Join(answer, " "))
	fmt.Printf("pushes %d, pops %d, still waiting %d\n", len(a), pops, len(waiting))
}

func windowMax(a []int, k int) {
	var d []int // places; the values fall
	fmt.Print("window maximum:")
	for i, x := range a {
		if len(d) > 0 && d[0] <= i-k { // too old
			d = d[1:]
		}
		for len(d) > 0 && a[d[len(d)-1]] <= x { // older and not larger: useless
			d = d[:len(d)-1]
		}
		d = append(d, i)
		if i >= k-1 {
			fmt.Print(" ", a[d[0]])
		}
	}
	fmt.Println()
}

func main() {
	data := []int{4, 2, 2, 3, 5, 1, 3}
	nextLarger(data)
	windowMax(data, 3)
}
```

```js
function nextLarger(a) {
  const answer = new Array(a.length).fill('-'), waiting = [];
  let pops = 0;
  a.forEach((x, i) => {
    while (waiting.length && a[waiting.at(-1)] < x) { // x is the answer for the top
      answer[waiting.pop()] = x;
      pops++;
    }
    waiting.push(i);
  });
  console.log('next larger:', answer.join(' '));
  console.log(`pushes ${a.length}, pops ${pops}, still waiting ${waiting.length}`);
}

function windowMax(a, k) {
  const best = [], d = []; // places; the values fall
  let front = 0;           // moves forward instead of shift(), which may move all items
  a.forEach((x, i) => {
    if (front < d.length && d[front] <= i - k) front++;             // too old
    while (d.length > front && a[d.at(-1)] <= x) d.pop();           // useless
    d.push(i);
    if (i >= k - 1) best.push(a[d[front]]);
  });
  console.log('window maximum:', best.join(' '));
}

const data = [4, 2, 2, 3, 5, 1, 3];
nextLarger(data);
windowMax(data, 3);
```

```output
next larger: 5 3 3 5 - 3 -
pushes 7, pops 5, still waiting 2
window maximum: 4 3 5 5 5
```

**What differs between the languages.** The algorithm is the same, but the deque is not. Python, Java and C++ have a real one. In Go, `d = d[1:]` is cheap, and the old places stay in memory only until `append` moves to a new array. JavaScript has no deque, so the code moves a `front` number. Its array can therefore grow to n items instead of k.

## What goes wrong
- **Values instead of places.** A value cannot tell you how far away it is or whether it has left the window. Store the place. It gives you both.
- **The wrong comparison for equal values.** With `<`, an equal item does not pop, and you find the next **larger** one. With `<=` you find the next **larger or equal** one. Decide this before you write, and test with 2, 2.
- **Items that are never popped.** They have no answer. Fill the result with a default first, or add one very large item at the end.
- **The wrong tool.** The stack finds the **nearest** larger item. It does not find the largest item in any range you ask for. That needs a [[fenwick-segment-tree|segment tree]].

| Choose | When |
|---|---|
| Monotonic stack | The nearest larger or smaller item, for every place |
| Monotonic deque | The maximum or minimum of a window that only moves forward |
| [[heap-structure]] | The maximum of a set without a window. Only the top leaves cheaply: mark other removed items and skip them later |

## One level deeper
**Equal values in sums.** Some tasks ask for the sum of the minimum of all subarrays. For each item you count the subarrays in which it is the minimum: choices on the left times choices on the right. Take the array 2, 2. It has three subarrays, each with minimum 2, so the sum is 6. If equal items stop **neither** side, both items claim the whole array, and you get 8. If they stop **both** sides, nobody claims it, and you get 4. Be strict on one side only. Then each subarray has exactly one owner.

**A database does not always do this.** PostgreSQL can move a window frame for `sum` over integers cheaply: it subtracts the value that leaves. A maximum has no such inverse. When the maximum leaves, its value does not tell you the next largest. The built-in `max` therefore starts again whenever the start of the frame moves, and the cost is about rows times frame length. The deque avoids this, because it has kept the second largest. See [[window-functions]].

**The kernel makes it even smaller.** The congestion control BBR in Linux needs the highest delivery rate of the last 10 round trips (BBR version 1). The kernel helper `win_minmax` keeps only the best three, with their times. The cost per update is constant, and the result is almost always exact.

**The subtle point.** O(n) is a statement about the sum. In a live stream, one new item can still pop a million old ones, and this single step is slow. If each step has a time limit, amortised cost is not enough.

## Check yourself
? What does "monotonic" mean here?
! The values in the stack are always in order: from bottom to top they only fall or only rise, and equal neighbours are allowed.

? There is a while loop inside a for loop. Why is the cost still O(n)?
! Each item is pushed exactly once and popped at most once. So all inner loops together make at most n pops.

? Why may the deque throw away an older item that is not larger than the new one?
! The new item stays in the window longer and is at least as large. From now on, every window with the old item also contains the new one, so the old one is never needed as the maximum.

? Your next-larger program is right for most inputs, but wrong when the array contains equal values. Where do you look?
! At the comparison in the while loop. With `<=` instead of `<`, an equal value pops the top and becomes its answer, although it is not larger.
