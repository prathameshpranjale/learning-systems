short: A heap keeps the smallest (or largest) element at the front of an array. Reading it is O(1), adding or removing is O(log n). It is the usual way to build a priority queue.
lessons: dsa/9, java/9, dsa/13
---
## In plain words
In a hospital emergency room, patients do not wait in the order of arrival. The next patient is always the most urgent one. Nobody sorts the complete waiting room for that. The nurse only has to know who is first, and must find the next one quickly when somebody leaves.

A **priority queue** is a collection with this behaviour: you add elements in any order, and you always remove the one with the best priority. A **binary heap** is the usual way to build it. It is a tree, stored in an array, in which no element is smaller than its parent. So the smallest element is always at the top. This is a **min-heap**. A max-heap turns the rule around.

## Why it exists
Two simple solutions are easy to find, and each has one slow side:

| Structure | Add | Remove the smallest |
|---|---|---|
| Unsorted array | O(1) | O(n), search everything |
| Sorted array | O(n), move elements | O(1) at the end |
| Heap | O(log n) | O(log n) |

A balanced [[tree-traversal|search tree]] also has O(log n) for both. But it does too much: it keeps **all** elements in order, and it needs a node with links for each of them. A heap keeps just enough order, and it needs no links at all.

The name has nothing to do with [[heap-memory|heap memory]], the memory region of a program.

## How it works
A heap follows two rules:

- **Shape.** All levels are full, except the last one, which is filled from the left. So the height is always about log2(n). It can never become a chain.
- **Order.** Each parent is smaller than or equal to its children. Nothing is said about left and right.

Because of the shape, a [[dynamic-array]] is enough. The tree is read row by row into the array, and the positions can be computed:

```graph
node 2 at 0 1.5 0
node 4 at 1 0.5 1
node 3 at 2 2.5 1
node 9 at 3 0 2
node 5 at 4 1 2
node 8 at 5 2 2
node 7 at 6 3 2
2 at 0 -> 4 at 1
2 at 0 -> 3 at 2
4 at 1 -> 9 at 3
4 at 1 -> 5 at 4
3 at 2 -> 8 at 5
3 at 2 -> 7 at 6
```

```cells
Index: 0, 1, 2, 3, 4, 5, 6
Value: *2, 4, 3, 9, 5, 8, 7
```

For position `i`, the children are at `2i + 1` and `2i + 2`, and the parent is at `(i - 1) / 2`, rounded down.

### Add: sift up
1. Append the new element at the end. The shape is correct.
2. While it is smaller than its parent, swap the two.

### Remove the smallest: sift down
1. Take the element at index 0. This is the answer.
2. Move the **last** element to index 0. The shape is correct again.
3. While it is larger than its smaller child, swap it with that child.

It must be the **smaller** child. If the larger one moved up, it would stand above its smaller sibling, and the rule would be broken again.

### Build from n elements
You could add n elements one by one. **Heapify** is better: put all elements into the array, start at the last parent, and sift each parent down, back to index 0.

## Worked example
Start with the heap of the picture and remove the smallest.

| Step | Array |
|---|---|
| Start | 2, 4, 3, 9, 5, 8, 7 |
| Take 2, move the last element 7 to the top | 7, 4, 3, 9, 5, 8 |
| Children 4 and 3. The smaller one is 3, swap | 3, 4, 7, 9, 5, 8 |
| 7 is at index 2, its only child is 8. Stop | 3, 4, 7, 9, 5, 8 |

Now add 1.

| Step | Array |
|---|---|
| Append 1 at index 6 | 3, 4, 7, 9, 5, 8, 1 |
| Parent is index 2 with 7, swap | 3, 4, 1, 9, 5, 8, 7 |
| Parent is index 0 with 3, swap | 1, 4, 3, 9, 5, 8, 7 |

Each operation needed at most two swaps for seven elements. With a million elements, the limit is 19.

## In code
A min-heap written by hand, with a counter for the swaps. First it shows the array after each `push`. Then it builds a heap from 15, 14, ... 1 in both ways. This order is the worst case for a min-heap, because each element is smaller than all before it.

```python
class Heap:
    def __init__(self, items=()):
        self.a, self.swaps = list(items), 0
        for i in reversed(range(len(self.a) // 2)):     # heapify: from the last parent to 0
            self.sift_down(i)

    def swap(self, i, j):
        self.a[i], self.a[j] = self.a[j], self.a[i]
        self.swaps += 1

    def push(self, x):
        self.a.append(x)
        i = len(self.a) - 1
        while i > 0 and self.a[i] < self.a[(i - 1) // 2]:
            self.swap(i, (i - 1) // 2)
            i = (i - 1) // 2

    def pop(self):
        top, last = self.a[0], self.a.pop()
        if self.a:
            self.a[0] = last
            self.sift_down(0)
        return top

    def sift_down(self, i):
        while True:
            child = 2 * i + 1
            if child + 1 < len(self.a) and self.a[child + 1] < self.a[child]:
                child += 1                              # the smaller of the two children
            if child >= len(self.a) or self.a[i] <= self.a[child]:
                return
            self.swap(i, child)
            i = child

h = Heap()
for x in [5, 2, 8, 1, 9, 3]:
    h.push(x)
    print(f"push {x}:", *h.a)
print("pop order:", *[h.pop() for _ in range(6)])
one_by_one = Heap()
for x in range(15, 0, -1):
    one_by_one.push(x)
print("15 pushes:", one_by_one.swaps, "swaps")
print("heapify:", Heap(range(15, 0, -1)).swaps, "swaps")
```

```java
import java.util.*;
import java.util.stream.*;

public class Main {
    static class Heap {
        final List<Integer> a;
        int swaps;
        Heap(List<Integer> items) {
            a = new ArrayList<>(items);
            for (int i = a.size() / 2 - 1; i >= 0; i--) siftDown(i);   // from the last parent to 0
        }
        void swap(int i, int j) { Collections.swap(a, i, j); swaps++; }
        void push(int x) {
            a.add(x);
            for (int i = a.size() - 1; i > 0 && a.get(i) < a.get((i - 1) / 2); i = (i - 1) / 2)
                swap(i, (i - 1) / 2);
        }
        int pop() {
            int top = a.getFirst(), last = a.removeLast();
            if (!a.isEmpty()) {
                a.set(0, last);
                siftDown(0);
            }
            return top;
        }
        void siftDown(int i) {
            while (true) {
                int child = 2 * i + 1;
                if (child + 1 < a.size() && a.get(child + 1) < a.get(child))
                    child++;                                // the smaller of the two children
                if (child >= a.size() || a.get(i) <= a.get(child)) return;
                swap(i, child);
                i = child;
            }
        }
        @Override public String toString() {
            return a.stream().map(String::valueOf).collect(Collectors.joining(" "));
        }
    }

    public static void main(String[] args) {
        var h = new Heap(List.of());
        for (int x : new int[]{5, 2, 8, 1, 9, 3}) {
            h.push(x);
            System.out.println("push " + x + ": " + h);
        }
        System.out.print("pop order:");
        while (!h.a.isEmpty()) System.out.print(" " + h.pop());
        var down = IntStream.rangeClosed(1, 15).mapToObj(i -> 16 - i).toList();
        var oneByOne = new Heap(List.of());
        down.forEach(oneByOne::push);
        System.out.println("\n15 pushes: " + oneByOne.swaps + " swaps");
        System.out.println("heapify: " + new Heap(down).swaps + " swaps");
    }
}
```

```cpp
#include <iostream>
#include <utility>
#include <vector>

struct Heap {
    std::vector<int> a;
    int swaps = 0;

    explicit Heap(std::vector<int> items = {}) : a(std::move(items)) {
        for (size_t i = a.size() / 2; i-- > 0;) sift_down(i);   // from the last parent to 0
    }
    void swap(size_t i, size_t j) { std::swap(a[i], a[j]); swaps++; }

    void push(int x) {
        a.push_back(x);
        for (size_t i = a.size() - 1; i > 0 && a[i] < a[(i - 1) / 2]; i = (i - 1) / 2)
            swap(i, (i - 1) / 2);
    }
    int pop() {
        int top = a.front();
        a.front() = a.back();
        a.pop_back();
        sift_down(0);
        return top;
    }
    void sift_down(size_t i) {
        while (true) {
            size_t child = 2 * i + 1;
            if (child + 1 < a.size() && a[child + 1] < a[child]) child++;   // the smaller child
            if (child >= a.size() || a[i] <= a[child]) return;
            swap(i, child);
            i = child;
        }
    }
};

int main() {
    Heap h;
    for (int x : {5, 2, 8, 1, 9, 3}) {
        h.push(x);
        std::cout << "push " << x << ":";
        for (int v : h.a) std::cout << " " << v;
        std::cout << "\n";
    }
    std::cout << "pop order:";
    while (!h.a.empty()) std::cout << " " << h.pop();
    std::vector<int> down;
    for (int x = 15; x > 0; x--) down.push_back(x);
    Heap one_by_one;
    for (int x : down) one_by_one.push(x);
    std::cout << "\n15 pushes: " << one_by_one.swaps << " swaps\n";
    std::cout << "heapify: " << Heap(down).swaps << " swaps\n";
}
```

```go
package main

import "fmt"
import "strings"

type Heap struct {
	a     []int
	swaps int
}

func (h *Heap) swap(i, j int) {
	h.a[i], h.a[j] = h.a[j], h.a[i]
	h.swaps++
}

func (h *Heap) push(x int) {
	h.a = append(h.a, x)
	for i := len(h.a) - 1; i > 0 && h.a[i] < h.a[(i-1)/2]; i = (i - 1) / 2 {
		h.swap(i, (i-1)/2)
	}
}

func (h *Heap) pop() int {
	top, last := h.a[0], len(h.a)-1
	h.a[0] = h.a[last]
	h.a = h.a[:last]
	h.siftDown(0)
	return top
}

func (h *Heap) siftDown(i int) {
	for {
		child := 2*i + 1
		if child+1 < len(h.a) && h.a[child+1] < h.a[child] {
			child++ // the smaller of the two children
		}
		if child >= len(h.a) || h.a[i] <= h.a[child] {
			return
		}
		h.swap(i, child)
		i = child
	}
}

func main() {
	h, oneByOne, built := &Heap{}, &Heap{}, &Heap{}
	for _, x := range []int{5, 2, 8, 1, 9, 3} {
		h.push(x)
		fmt.Printf("push %d: %s\n", x, strings.Trim(fmt.Sprint(h.a), "[]"))
	}
	fmt.Print("pop order:")
	for len(h.a) > 0 {
		fmt.Print(" ", h.pop())
	}
	for x := 15; x > 0; x-- {
		oneByOne.push(x)
		built.a = append(built.a, x) // no order yet
	}
	for i := len(built.a)/2 - 1; i >= 0; i-- { // heapify: from the last parent to 0
		built.siftDown(i)
	}
	fmt.Printf("\n15 pushes: %d swaps\nheapify: %d swaps\n", oneByOne.swaps, built.swaps)
}
```

```js
class Heap {
  constructor(items = []) {
    this.a = [...items];
    this.swaps = 0;
    // heapify: from the last parent to index 0
    for (let i = (this.a.length >> 1) - 1; i >= 0; i--) this.siftDown(i);
  }
  swap(i, j) {
    [this.a[i], this.a[j]] = [this.a[j], this.a[i]];
    this.swaps++;
  }
  push(x) {
    this.a.push(x);
    for (let i = this.a.length - 1, p; i > 0; i = p) {
      p = (i - 1) >> 1;                       // the parent
      if (this.a[i] >= this.a[p]) return;
      this.swap(i, p);
    }
  }
  pop() {
    const top = this.a[0], last = this.a.pop();
    if (this.a.length) {
      this.a[0] = last;
      this.siftDown(0);
    }
    return top;
  }
  siftDown(i) {
    const a = this.a;
    while (true) {
      let child = 2 * i + 1;
      if (child + 1 < a.length && a[child + 1] < a[child]) child++;   // the smaller child
      if (child >= a.length || a[i] <= a[child]) return;
      this.swap(i, child);
      i = child;
    }
  }
}

const h = new Heap();
for (const x of [5, 2, 8, 1, 9, 3]) {
  h.push(x);
  console.log(`push ${x}:`, ...h.a);
}
console.log('pop order:', ...Array.from({ length: 6 }, () => h.pop()));
const down = Array.from({ length: 15 }, (_, i) => 15 - i);
const oneByOne = new Heap();
down.forEach(x => oneByOne.push(x));
console.log('15 pushes:', oneByOne.swaps, 'swaps');
console.log('heapify:', new Heap(down).swaps, 'swaps');
```

```output
push 5: 5
push 2: 2 5
push 8: 2 5 8
push 1: 1 2 8 5
push 9: 1 2 8 5 9
push 3: 1 2 3 5 9 8
pop order: 1 2 3 5 8 9
15 pushes: 34 swaps
heapify: 11 swaps
```

**What differs between the languages.** In real code, use the library. Python has `heapq`, a set of functions that work on a plain list, smallest first. Since Python 3.14 there are also versions for a max-heap, such as `heappush_max`. Java has `PriorityQueue`, also smallest first. C++ has `std::priority_queue`, but its default is the **largest** first. Go has `container/heap`, where you supply `Len`, `Less`, `Swap`, `Push` and `Pop` yourself. JavaScript has nothing built in.

## What goes wrong
- **Reading the array as if it were sorted.** After the pushes above, it is 1 2 3 5 9 8. Only index 0 is guaranteed. The iterator and `toString` of Java's `PriorityQueue` show this inner order too. Remove elements one by one to get them sorted.
- **Changing a priority from outside.** The heap does not notice, and the element stays at the wrong place. Push a new entry and skip the old one when it comes out (**lazy deletion**), or store the position of each element and sift it.
- **Equal priorities come out in any order.** A heap is not stable. Two jobs with priority 5 may leave in the wrong order. Add a growing sequence number as the second part of the key.
- **Searching in a heap.** `remove(object)` in `PriorityQueue` is O(n), because the order rule does not tell where an element is.

| Choose | When |
|---|---|
| Heap | The best element again and again, with changes in between |
| Sort once | All data is there, and you need the complete order |
| Search tree or [[skip-list]] | Also ranges, neighbours, or deleting any element |

## One level deeper
**Why is heapify O(n)?** Half of the elements are leaves and do not move. A quarter can sink one level, an eighth two levels, and so on. The sum of all these heights is less than n. With pushes it is the other way round: half of the elements start on the lowest level, and each of them may climb all the way up. For 1,048,575 elements in the worst order, that is 18,874,370 swaps against 1,048,555. In random order, a push needs only a constant number of swaps on average.

**A pop costs more than a push.** The element that moves to the top comes from the bottom, so it is usually large and sinks almost all the way back. Python's `heapq` uses this. It first moves the hole down to a leaf without comparing the new element, and then lets the element climb a little. This saves comparisons.

**Wider heaps.** The timers in the Go runtime use a heap with four children per node. The tree has half as many levels, and the four children lie next to each other in memory, in one or two [[cache-line|cache lines]].

**Timers that are cancelled.** Most network timeouts never fire, because the answer arrives in time. A heap must then remove elements from the middle. Python's `asyncio` marks the timer as cancelled. It rebuilds the heap when there are more than 100 timers and over half of them are cancelled. Linux keeps its high-resolution timers in a red-black tree, where any element can be removed directly.

**The subtle point.** No priority queue that only compares elements can make both operations O(1). If it could, you would sort n elements in O(n), and comparison sorting needs about n · log2(n) steps. This is also the idea of heapsort: heapify, then remove n times.

## Check yourself
? What does a min-heap guarantee about its array?
! Each parent is not larger than its children, so index 0 holds the smallest element. Nothing is promised about the order of the others.

? Why does a heap need no pointers?
! All levels are full except the last one, which is filled from the left. So the places have no gaps, and the parent and the children of index i can be computed.

? You need the 100 largest of a billion numbers. Which heap do you use?
! A **min**-heap with 100 elements. Its top is the weakest of the current best. Each new number is compared with the top and replaces it only if it is larger. The memory stays at 100 elements.

? A job queue uses a heap. Memory grows all day, although most jobs are cancelled before they run. What is wrong?
! Cancelled jobs are only marked and stay in the heap until they reach the top. A job planned for next week stays for a week. Count the cancelled entries and rebuild the heap when they are the majority, or store positions and remove them directly.
