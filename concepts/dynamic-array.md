short: A dynamic array keeps its items side by side in one block of memory and moves to a larger block when it is full. Reading by index is O(1), and adding at the end is O(1) on average.
lessons: python/4, c-cpp/10, java/9
---
## In plain words
You rent a row of 4 lockers, all next to each other. Locker number 3 is easy to find: you count from the first. When a fifth item comes, the neighbour locker already belongs to somebody else. So you rent a new row of 8 lockers, carry the 4 items over, and give the old row back. The next three items need no move at all.

A **dynamic array** is a block of memory with places of equal size, plus two numbers: the **size** (places in use) and the **capacity** (places that exist). When the size reaches the capacity, the array moves to a larger block. Python calls it `list`, Java `ArrayList`, C++ `vector`, Go a slice, and JavaScript `Array`.

## Why it exists
A plain array has a fixed length. You must know the number of items before you read them. You cannot simply use the bytes behind the block, because they may belong to another object.

The first alternative is a [[linked-list]]. It grows by one node at a time and never moves anything. But item 5,000 is 5,000 steps away, each node needs extra pointers, and the nodes lie anywhere in memory.

The second alternative is to make the block larger by one place for each new item. Then every append copies everything: about 5 billion copies for 100,000 items.

The dynamic array keeps the fast index and makes growth cheap. The trick is to grow by a **factor**, not by a fixed amount.

## How it works
```cells
size 3, capacity 4: 7, 2, 9, *free
```

### Reading an item
The address of item `i` is `start + i × size of one place`. This is one multiplication and one addition, so the length does not matter.

### Adding at the end
```flow
append > is a place free? > yes: write the item, size + 1
append > is a place free? > no: get a larger block > copy all items > release the old block > write the item, size + 1
```

1. Compare the size with the capacity.
2. **A place is free:** write the item there and add 1 to the size. This is the usual case.
3. **The block is full:** allocate a new block, for example of double size. Copy all items, release the old block, then continue as in step 2.

### Adding or removing in the middle
The items must stay side by side. So an insert at position `i` first moves all later items one place to the right, and a removal moves them to the left. The cost is O(n). At the front it is the worst: everything moves.

### What "amortised" means
A single append can cost O(n). But expensive appends become rarer as the array grows. **Amortised O(1)** means: any sequence of n appends costs O(n) in total, so each one costs a constant amount on average. See [[big-o]].

## Worked example
Start with capacity 2 and double when full. Append 9 items.

| Append | Items copied | Capacity afterwards | Copies so far |
|---|---|---|---|
| 1, 2 | 0 | 2 | 0 |
| 3 | 2 | 4 | 2 |
| 4 | 0 | 4 | 2 |
| 5 | 4 | 8 | 6 |
| 6, 7, 8 | 0 | 8 | 6 |
| 9 | 8 | 16 | 14 |

The total is 9 writes and 14 copies, or 23 steps for 9 items. That is about 2.6 per item.

Why does the average never explode? Think of a savings account. Each append pays 3 coins: 1 for its own write, and 2 that it saves. When a block of 8 is full, the last 4 items have saved 8 coins. That pays exactly for the 8 copies.

Now grow by 10 places each time, starting at 10. For 1,000 items the array moves 99 times and copies 10 + 20 + ... + 990 = **49,500** items. For 10,000 items it copies 4,995,000. Ten times more items cost a hundred times more copies. That is O(n²).

## In code
A small dynamic array on top of a fixed block. It counts its own copies, once with doubling and once with 10 more places each time.

```python
class DynArray:
    def __init__(self, capacity, grow):
        self.block = [None] * capacity      # used as a fixed block: we never call append
        self.size, self.grow = 0, grow
        self.copies = self.moves = 0

    def append(self, item):
        if self.size == len(self.block):
            bigger = [None] * self.grow(len(self.block))
            for i in range(self.size):
                bigger[i] = self.block[i]
            self.copies += self.size
            self.moves += 1
            self.block = bigger
        self.block[self.size] = item
        self.size += 1

    def get(self, i):
        if not 0 <= i < self.size:          # a free place is not an item
            raise IndexError(i)
        return self.block[i]

def test(name, n, capacity, grow):
    a = DynArray(capacity, grow)
    for i in range(n):
        a.append(i * i)
    print(f"{name} n={n}: moves={a.moves} copies={a.copies} "
          f"capacity={len(a.block)} last={a.get(n - 1)}")

for n in (100, 1000, 10000):
    test("double", n, 4, lambda c: c * 2)
    test("add 10", n, 10, lambda c: c + 10)
```

```java
import java.util.function.IntUnaryOperator;

public class Main {
    static class DynArray {
        int[] block;                        // a Java array can never change its length
        int size, moves;
        long copies;
        final IntUnaryOperator grow;

        DynArray(int capacity, IntUnaryOperator grow) {
            block = new int[capacity];
            this.grow = grow;
        }
        void append(int item) {
            if (size == block.length) {
                int[] bigger = new int[grow.applyAsInt(block.length)];
                System.arraycopy(block, 0, bigger, 0, size);
                copies += size;
                moves++;
                block = bigger;
            }
            block[size++] = item;
        }
        int get(int i) {
            if (i < 0 || i >= size) throw new IndexOutOfBoundsException(i); // free is not an item
            return block[i];
        }
    }

    static void test(String name, int n, int capacity, IntUnaryOperator grow) {
        var a = new DynArray(capacity, grow);
        for (int i = 0; i < n; i++) a.append(i * i);
        System.out.println(name + " n=" + n + ": moves=" + a.moves + " copies=" + a.copies
            + " capacity=" + a.block.length + " last=" + a.get(n - 1));
    }

    public static void main(String[] args) {
        for (int n : new int[] {100, 1000, 10000}) {
            test("double", n, 4, c -> c * 2);
            test("add 10", n, 10, c -> c + 10);
        }
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <memory>
#include <stdexcept>
#include <string>

template <class Grow>
class DynArray {
    std::unique_ptr<int[]> block;
    Grow grow;
public:
    size_t size = 0, capacity, moves = 0, copies = 0;

    DynArray(size_t n, Grow g) : block(new int[n]), grow(g), capacity(n) {}

    void append(int item) {
        if (size == capacity) {
            capacity = grow(capacity);
            std::unique_ptr<int[]> bigger(new int[capacity]);
            std::copy_n(block.get(), size, bigger.get());
            copies += size;
            moves++;
            block = std::move(bigger);      // releases the old block
        }
        block[size++] = item;
    }
    int get(size_t i) const {
        if (i >= size) throw std::out_of_range("index");   // a free place is not an item
        return block[i];
    }
};

template <class Grow>
void test(const std::string& name, int n, size_t capacity, Grow grow) {
    DynArray<Grow> a(capacity, grow);
    for (int i = 0; i < n; i++) a.append(i * i);
    std::cout << name << " n=" << n << ": moves=" << a.moves << " copies=" << a.copies
              << " capacity=" << a.capacity << " last=" << a.get(n - 1) << "\n";
}

int main() {
    for (int n : {100, 1000, 10000}) {
        test("double", n, 4, [](size_t c) { return c * 2; });
        test("add 10", n, 10, [](size_t c) { return c + 10; });
    }
}
```

```go
package main

import "fmt"

type DynArray struct {
	block               []int // used as a fixed block: we never call append
	size, moves, copies int
	grow                func(int) int
}

func (a *DynArray) Append(item int) {
	if a.size == len(a.block) {
		bigger := make([]int, a.grow(len(a.block)))
		copy(bigger, a.block)
		a.copies += a.size
		a.moves++
		a.block = bigger
	}
	a.block[a.size] = item
	a.size++
}

func (a *DynArray) Get(i int) int {
	return a.block[:a.size][i] // the limit is the size: a free place is not an item
}

func test(name string, n, capacity int, grow func(int) int) {
	a := &DynArray{block: make([]int, capacity), grow: grow}
	for i := range n {
		a.Append(i * i)
	}
	fmt.Printf("%s n=%d: moves=%d copies=%d capacity=%d last=%d\n",
		name, n, a.moves, a.copies, len(a.block), a.Get(n-1))
}

func main() {
	for _, n := range []int{100, 1000, 10000} {
		test("double", n, 4, func(c int) int { return c * 2 })
		test("add 10", n, 10, func(c int) int { return c + 10 })
	}
}
```

```js
class DynArray {
  constructor(capacity, grow) {
    this.block = new Int32Array(capacity);  // a typed array has a fixed length
    this.grow = grow;
    this.size = this.moves = this.copies = 0;
  }
  append(item) {
    if (this.size === this.block.length) {
      const bigger = new Int32Array(this.grow(this.block.length));
      bigger.set(this.block);
      this.copies += this.size;
      this.moves++;
      this.block = bigger;
    }
    this.block[this.size++] = item;
  }
  get(i) {
    if (!(i >= 0 && i < this.size)) throw new RangeError(`index ${i}`); // free is not an item
    return this.block[i];
  }
}

function test(name, n, capacity, grow) {
  const a = new DynArray(capacity, grow);
  for (let i = 0; i < n; i++) a.append(i * i);
  console.log(`${name} n=${n}: moves=${a.moves} copies=${a.copies} ` +
    `capacity=${a.block.length} last=${a.get(n - 1)}`);
}

for (const n of [100, 1000, 10000]) {
  test('double', n, 4, c => c * 2);
  test('add 10', n, 10, c => c + 10);
}
```

```output
double n=100: moves=5 copies=124 capacity=128 last=9801
add 10 n=100: moves=9 copies=450 capacity=100 last=9801
double n=1000: moves=8 copies=1020 capacity=1024 last=998001
add 10 n=1000: moves=99 copies=49500 capacity=1000 last=998001
double n=10000: moves=12 copies=16380 capacity=16384 last=99980001
add 10 n=10000: moves=999 copies=4995000 capacity=10000 last=99980001
```

**What differs between the languages.** What lies in the block is more important than the growth rule. A C++ `vector<int>` and a Go `[]int` hold the numbers themselves. A Python `list` and a Java `ArrayList<Integer>` hold pointers, and the objects are elsewhere. To see the capacity, use `capacity()` in C++ and `cap()` in Go. Python, Java and JavaScript do not offer a method for it.

## What goes wrong
- **Pointers into the old block.** In C++, `int& first = v[0]; v.push_back(5);` can leave `first` pointing to released memory. This is one of the classic [[memory-bugs]]. Keep an index, or call `reserve` before you take the reference.
- **Two Go slices share one block.** After `b := a[:2]`, the call `append(b, 9)` overwrites `a[2]` if capacity is left. Write `a[:2:2]` to limit the capacity. Then `append` must move to a new block.
- **A quadratic loop.** `items = items + [x]` in Python builds a new list in every round. Use `append`. In C++, `v.reserve(v.size() + 1)` before each `push_back` has the same effect in common libraries, because it removes the spare places.
- **A queue on an array.** `pop(0)` or `remove(0)` moves all other items. Use a ring buffer such as `deque` or `ArrayDeque`.
- **Memory that stays.** After `clear()`, a C++ `vector` keeps its block. Ask for less with `shrink_to_fit()` (a request, not a promise), or `trimToSize()` in Java.

| Choose | When |
|---|---|
| Dynamic array | The default: add at the end, read by index, loop over all |
| Ring buffer (`deque`) | Add and remove at both ends |
| [[hash-table]] | Find by key, or test if something is contained |
| Linked list | You already hold the node and must unlink it, as in [[lru]] |

## One level deeper
Each library chose its own growth rule:

| Implementation | New capacity |
|---|---|
| CPython `list` | About 1/8 more, plus a few places |
| Java `ArrayList` | 1/2 more. The first block has 10 places |
| C++ `vector` | Double in libstdc++ and libc++, 1/2 more in Microsoft's library |
| Go slice | Double below 256 places, then slowly down to 1/4 more |

**Any factor above 1 gives O(1) on average.** The factor only trades memory for copies. With doubling, almost half of the block is empty right after a move, and the total is 1 to 2 copies per item. With 1/8 more, little is empty, but the total is about 8 to 9 copies per item. CPython softens this with `realloc`, which can sometimes extend the block in place. A C++ `vector` always takes a new block. It moves its items there only if their move cannot throw (`noexcept`), and otherwise copies them if it can. See [[move-semantics]].

**Shrinking needs a gap.** Suppose an array doubles when full and halves as soon as it is half empty. At 8 of 8 places, one append moves to 16. One pop moves back to 8. Alternating between the two copies 8 items every time. So shrink later than you grow, for example at one quarter.

**The subtle point: average is not worst case.** One append to a list of 100 million pointers may copy 800 MB. In a game this is a visible pause. Reserve the size early, or use a structure that grows in pieces. During the move both blocks exist: with doubling, that is three times the space of the items. A [[hash-table]] has the same problem, and Redis therefore moves its entries in small steps.

**Why arrays win in practice.** A [[cache-line]] has 64 bytes on most processors, so one load from memory brings 16 numbers of 4 bytes. The processor also notices the regular pattern and loads the next lines early.

## Check yourself
? Why is reading `a[i]` O(1)?
! All places have the same size and lie side by side. The address is the start plus `i` times the size of one place. No search is needed.

? What is the difference between size and capacity?
! The size is the number of items in use. The capacity is the number of places in the block. An append is cheap as long as the size is smaller than the capacity.

? Appending is amortised O(1). Prove it for doubling in two sentences.
! The copies are 2 + 4 + 8 + ... up to a last block that is smaller than n, so their sum is below 2n. Together with the n writes this is less than 3n steps, which is a constant amount per item.

? A service adds events to a list in memory. The median append takes well under a microsecond, but every now and then one takes 200 ms. What happens, and what can you do?
! The list is full, so this one append gets a larger block and copies everything. Reserve the expected size at the start, write the events in blocks of a fixed size, or send them away earlier so that the list stays small.
