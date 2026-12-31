short: A stack gives back the newest item first, a queue the oldest. A ring buffer is a fixed array whose end is joined to its start, and it makes a fast queue with no moves and no allocations.
lessons: dsa/4, concurrency/8, java/9, python/4
---
## In plain words
A pile of plates is a **stack**: you put a plate on top and take one from the top. The newest leaves first. This is called LIFO: last in, first out. People at a ticket counter are a **queue**: the first one is served first. This is FIFO: first in, first out.

A **ring buffer** is a way to build a queue. Picture a round table with a fixed number of seats. New guests sit down behind the last guest, and guests leave at the front. Nobody changes seats. Freed seats are used again when the row comes around.

A stack and a queue differ in **who leaves next**. A ring buffer is one way to store a queue.

## Why it exists
Often the order of leaving is the whole idea of a program. A function that was called last must return first, so calls need a stack. See [[stack-memory]]. Undo and matching brackets are the same: the newest open thing is closed first. Requests, print jobs and network packets need a queue, because it is fair: nobody waits for ever while later ones are served.

A stack is easy to build. A [[dynamic-array]] adds and removes at its end in O(1).

A queue is harder, because it works at **two** ends. If you remove the first item of an array, all others must move one place. With 100,000 waiting items this is 100,000 moves for each removal. A [[linked-list]] avoids the moves, but it needs a pointer and usually an allocation per item, and its nodes are spread over memory.

The ring buffer has neither problem. It moves the **start**, not the items.

## How it works
A ring buffer has an array of fixed size and two numbers: `head` is the place of the oldest item, and `count` is the number of items.

```cells
Item: [0] 5, [1] 6, *[2] 3 (head), [3] 4
```

The place stands in brackets. The queue contains 3, 4, 5, 6 in this order. It starts at place 2, runs to the end of the array and continues at place 0.

### Add an item
1. If `count` equals the capacity, the ring is full. Reject the item, wait, or get a larger array.
2. Write the item at `(head + count) % capacity`.
3. Add 1 to `count`.

### Remove an item
1. If `count` is 0, the ring is empty.
2. Read the item at `head`.
3. Set `head = (head + 1) % capacity` and subtract 1 from `count`.

The remainder `%` is what joins the end to the start: after place 3 comes place 4 % 4 = 0. Both operations are O(1), and no item ever moves.

### Full or empty?
Many designs store `head` and `tail`, the next free place, and no count. Then there is a trap. In an empty ring, `head == tail`. In a full ring, `tail` has gone all the way around, and again `head == tail`. There are three usual solutions:

- **Store the count**, as above. But both sides change this number.
- **Leave one place empty.** Full now means `(tail + 1) % capacity == head`. Java's `ArrayDeque` always keeps at least one empty place.
- **Let both numbers grow for ever**, and take the remainder only to find the place. Then `tail - head` is the count. The Linux `kfifo` does this.

A **deque** (double-ended queue) adds and removes at both ends. A ring can do that too: adding at the front moves `head` one place back.

## Worked example
A ring with 4 places. A dot is a free place.

| Step | Place 0 to 3 | head | count | Note |
|---|---|---|---|---|
| add 1, 2, 3, 4 | 1 2 3 4 | 0 | 4 | full |
| add 5 | 1 2 3 4 | 0 | 4 | rejected |
| remove, gives 1 | . 2 3 4 | 1 | 3 | |
| remove, gives 2 | . . 3 4 | 2 | 2 | |
| add 5 | 5 . 3 4 | 2 | 3 | (2 + 2) % 4 = 0 |
| add 6 | 5 6 3 4 | 2 | 4 | (2 + 3) % 4 = 1 |
| remove four times | . . . . | 2 | 0 | gives 3, 4, 5, 6 |

The order of leaving is 1, 2, 3, 4, 5, 6, although 5 lies **before** 3 in memory.

A stack that gets 1, 2, 3, 4 gives them back as 4, 3, 2, 1.

## In code
First a normal stack, then the ring of the table.

```python
class Ring:
    def __init__(self, capacity):
        self.items, self.head, self.count = [0] * capacity, 0, 0

    def add(self, x):
        if self.count == len(self.items):
            return False                      # full: the caller must decide
        self.items[(self.head + self.count) % len(self.items)] = x
        self.count += 1
        return True

    def remove(self):
        if self.count == 0:
            raise IndexError("empty")
        x = self.items[self.head]
        self.head = (self.head + 1) % len(self.items)
        self.count -= 1
        return x

stack, ring = [], Ring(4)
for i in range(1, 5):
    stack.append(i)
    ring.add(i)
print("stack gives:", *[stack.pop() for _ in range(4)])

print("add 5:", "ok" if ring.add(5) else "full")
print("ring gives:", ring.remove(), ring.remove())
ring.add(5)
ring.add(6)
print("places:", *ring.items, "| head", ring.head)
print("ring gives:", *[ring.remove() for _ in range(4)])
```

```java
import java.util.*;

public class Main {
    static class Ring {
        final int[] items; int head = 0, count = 0;
        Ring(int capacity) { items = new int[capacity]; }

        boolean add(int x) {
            if (count == items.length) return false;      // full: the caller must decide
            items[(head + count) % items.length] = x;
            count++;
            return true;
        }
        int remove() {
            if (count == 0) throw new NoSuchElementException("empty");
            int x = items[head];
            head = (head + 1) % items.length;
            count--;
            return x;
        }
    }

    public static void main(String[] args) {
        Deque<Integer> stack = new ArrayDeque<>();        // not the old java.util.Stack
        Ring ring = new Ring(4);
        for (int i = 1; i <= 4; i++) { stack.push(i); ring.add(i); }
        System.out.print("stack gives:");
        while (!stack.isEmpty()) System.out.print(" " + stack.pop());

        System.out.println("\nadd 5: " + (ring.add(5) ? "ok" : "full"));
        System.out.println("ring gives: " + ring.remove() + " " + ring.remove());
        ring.add(5);
        ring.add(6);
        System.out.print("places:");
        for (int x : ring.items) System.out.print(" " + x);
        System.out.print(" | head " + ring.head + "\nring gives:");
        while (ring.count > 0) System.out.print(" " + ring.remove());
        System.out.println();
    }
}
```

```cpp
#include <array>
#include <iostream>
#include <stack>
#include <stdexcept>

template <std::size_t N>
struct Ring {
    std::array<int, N> items{};
    std::size_t head = 0, count = 0;

    bool add(int x) {
        if (count == N) return false;                     // full: the caller must decide
        items[(head + count) % N] = x;
        ++count;
        return true;
    }
    int remove() {
        if (count == 0) throw std::out_of_range("empty");
        const int x = items[head];
        head = (head + 1) % N;
        --count;
        return x;
    }
};

int main() {
    std::stack<int> stack;
    Ring<4> ring;
    for (int i = 1; i <= 4; ++i) { stack.push(i); ring.add(i); }
    std::cout << "stack gives:";
    for (; !stack.empty(); stack.pop()) std::cout << " " << stack.top();

    std::cout << "\nadd 5: " << (ring.add(5) ? "ok" : "full") << "\nring gives:";
    for (int i = 0; i < 2; ++i) std::cout << " " << ring.remove();
    ring.add(5);
    ring.add(6);
    std::cout << "\nplaces:";
    for (int x : ring.items) std::cout << " " << x;
    std::cout << " | head " << ring.head << "\nring gives:";
    while (ring.count > 0) std::cout << " " << ring.remove();
    std::cout << "\n";
}
```

```go
package main

import "fmt"

type Ring struct {
	items       []int
	head, count int
}

func (r *Ring) Add(x int) bool {
	if r.count == len(r.items) {
		return false // full: the caller must decide
	}
	r.items[(r.head+r.count)%len(r.items)] = x
	r.count++
	return true
}

func (r *Ring) Remove() int {
	if r.count == 0 {
		panic("empty")
	}
	x := r.items[r.head]
	r.head = (r.head + 1) % len(r.items)
	r.count--
	return x
}

func main() {
	var stack []int
	ring := &Ring{items: make([]int, 4)}
	for i := 1; i <= 4; i++ {
		stack = append(stack, i)
		ring.Add(i)
	}
	fmt.Print("stack gives:")
	for ; len(stack) > 0; stack = stack[:len(stack)-1] {
		fmt.Print(" ", stack[len(stack)-1])
	}
	answer := map[bool]string{true: "ok", false: "full"}
	fmt.Println("\nadd 5:", answer[ring.Add(5)])
	fmt.Println("ring gives:", ring.Remove(), ring.Remove())
	ring.Add(5)
	ring.Add(6)
	fmt.Print("places:")
	for _, x := range ring.items {
		fmt.Print(" ", x)
	}
	fmt.Print(" | head ", ring.head, "\nring gives:")
	for ring.count > 0 {
		fmt.Print(" ", ring.Remove())
	}
	fmt.Println()
}
```

```js
class Ring {
  constructor(capacity) { this.items = new Array(capacity).fill(0); this.head = 0; this.count = 0; }

  add(x) {
    if (this.count === this.items.length) return false; // full: the caller must decide
    this.items[(this.head + this.count) % this.items.length] = x;
    this.count++;
    return true;
  }
  remove() {
    if (this.count === 0) throw new Error('empty');
    const x = this.items[this.head];
    this.head = (this.head + 1) % this.items.length;
    this.count--;
    return x;
  }
}

const stack = [], ring = new Ring(4);
for (let i = 1; i <= 4; i++) { stack.push(i); ring.add(i); }
console.log('stack gives:', stack.pop(), stack.pop(), stack.pop(), stack.pop());

console.log('add 5:', ring.add(5) ? 'ok' : 'full');
console.log('ring gives:', ring.remove(), ring.remove());
ring.add(5);
ring.add(6);
console.log('places:', ...ring.items, '| head', ring.head);
console.log('ring gives:', ring.remove(), ring.remove(), ring.remove(), ring.remove());
```

```output
stack gives: 4 3 2 1
add 5: full
ring gives: 1 2
places: 5 6 3 4 | head 2
ring gives: 3 4 5 6
```

**What differs between the languages.** For real code, take `collections.deque` in Python, `ArrayDeque` in Java and `std::deque` or `std::queue` in C++. In Go, a buffered channel is a ring with a lock. JavaScript has no queue type. This `remove` leaves the old value in the array. If the items are objects, clear the place, or the garbage collector must keep them.

## What goes wrong
- **An array used as a queue.** Python's `list.pop(0)` moves all remaining items. JavaScript's `shift()` may do the same.
- **Growing a ring with a plain copy.** Copy `5 6 3 4` with head 2 into 8 places, and reading goes 3, 4, empty, empty. Copy in the order of the queue instead: 3, 4, 5, 6, and set head to 0.
- **A queue without a limit.** If items arrive faster than they leave, the queue grows until the memory is full. Every item also waits longer. Set a limit and decide what happens when it is reached. See [[backpressure]].
- **Deep recursion.** Each call uses the call stack, which is small, often 1 to 8 MB. For deep input, keep your own stack on the heap.
- **Two threads use one ring.** Both can read the same `count` and write to the same place. Use a [[producer-consumer]] queue with a lock.

| Choose | When |
|---|---|
| Stack | The newest open thing must be finished first: brackets, undo, depth-first search |
| Queue | Fair order, or level by level as in breadth-first search |
| Fixed ring | You know the limit, and allocation is too slow or not allowed |
| [[heap-structure]] | The most important item leaves first, not the oldest |

## One level deeper
**A power of two saves the division.** If the capacity is 2, 4, 8 and so on, then `i % capacity` equals `i & (capacity - 1)`, which is one cheap instruction. It also makes the ever-growing counters safe: when an unsigned 32-bit counter jumps from its maximum to 0, the places still follow each other without a gap. So `kfifo` rounds sizes to a power of two.

**One producer and one consumer need no lock.** If only the producer writes `tail` and only the consumer writes `head`, no number has two writers. The Linux `kfifo` documents exactly this rule. It still needs the right [[memory-ordering]]: the item must be visible before the new `tail` is. A shared `count` would destroy this property.

**Rings are everywhere at the border between fast parts.** A network card and its driver share rings of entries that point to packet buffers. In Go, each scheduler processor has a ring of 256 goroutines that are ready to run. When it is full, half of them move to a global queue.

**CPython's `deque` is not a ring.** It is a doubly linked list of blocks with 64 places each. It never copies items when it grows, but `d[i]` in the middle is O(n).

**The subtle point.** The data structure is the easy part. The important decision is what happens when it is **full**: reject the new item, drop the oldest, block the producer, or grow. A log buffer may drop the oldest line. A payment queue must not.

## Check yourself
? What is the difference between a stack and a queue?
! A stack gives back the newest item first (LIFO). A queue gives back the oldest item first (FIFO).

? A ring stores only `head` and `tail`, and they are equal. What do you know?
! The ring is either empty or full, and you cannot tell which. Store a count, always leave one place empty, or let the two numbers grow without the remainder.

? How do you build a queue from two stacks, and what does it cost?
! Push new items on the first stack. To remove, pop from the second one. If it is empty, first move everything from the first to the second, which reverses the order. Each item moves once, so the cost is amortised O(1): cheap over many calls, although one removal can cost O(n).

? A service stays up under load, but its memory grows and its answers become minutes old. What do you suspect?
! A queue without a limit between a fast producer and a slow consumer. The items wait longer than they are useful. Limit the queue, reject or slow down new work, and watch the age of the oldest item.
