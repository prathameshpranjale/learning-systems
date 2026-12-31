short: The heap is memory that a program requests at run time and that lives until it is given back. An allocator such as malloc cuts large pieces from the kernel into the small blocks that you ask for.
lessons: c-cpp/4, c-cpp/5, java/2, python/3
---
## In plain words
A wholesaler rents out only whole warehouses. You need one shelf. So a middleman rents a warehouse, divides it with tape, and gives you a shelf of the size that you want. He notes which parts are taken. When you return your shelf, he does not end the contract for the warehouse. He keeps the shelf for the next customer.

The kernel is the wholesaler, and the middleman is the **allocator**, for example `malloc`. The **heap** is the memory that it manages: blocks whose size and lifetime are decided while the program runs. It has nothing to do with the [[heap-structure|heap in the sense of a priority queue]], only the name is the same.

## Why it exists
Data on the [[stack-memory|stack]] disappears when its function returns, and its size should be small and known early. Many things do not fit: a request body of unknown length, a cache that lives for days, an object that one function creates and another one uses.

The kernel can give a process more memory, but only in whole pages, usually 4 KB, and each request is a [[system-call]]. A program that creates a million small objects per second cannot ask the kernel for each one, and it cannot waste a page on 20 bytes. The allocator sits between the two. It is ordinary code inside your process.

## How it works
```graph
node program 0 0 user
node thread cache 1 0
node shared free lists 2 0
node kernel 3 0 store
node block in use 0 1
program -> thread cache: malloc
thread cache -> shared free lists: empty
shared free lists -> kernel: no block fits
thread cache --> block in use: address
```

### malloc(n)
1. Round `n` up to a size that the allocator manages. In glibc on 64-bit Linux this is a multiple of 16, with 8 bytes for its own notes included.
2. Look in a small list of free blocks that belongs only to this thread. No lock is needed. Most requests end here.
3. If it is empty, lock a shared area and search its free lists. A block that is too large is **split**.
4. If nothing fits, ask the kernel for more pages (`brk` or `mmap` on Linux).

The kernel gives only a range of [[virtual-memory|virtual addresses]]. Physical memory arrives at the first write to each page, through a [[page-fault]].

### free(p)
You pass only an address. The allocator must find the size by itself. glibc stores it directly in front of the block. Then the block goes back into a free list. If its neighbour is free too, both can be joined into one larger block (**coalescing**). Small blocks usually skip this step at first: glibc puts them into the list of the thread, unjoined, because the next request probably wants the same size.

Normally nothing goes back to the kernel at this moment. The memory stays in your process, ready for the next `malloc`. Large blocks are the exception. From 128 KB on, glibc by default asks the kernel for a separate region with `mmap`, and `free` returns it at once. This limit rises by itself when a program frees such blocks.

### Fragmentation
- **Internal**: you asked for 20 bytes and got a block with more. The rest is unused.
- **External**: enough memory is free in total, but it lies in pieces that are too small.

## Worked example
glibc adds 8 bytes, rounds up to a multiple of 16, and uses at least 32 bytes.

| You ask for | Calculation | Block |
|---|---|---|
| 16 | 16 + 8 = 24, minimum 32 | 32 |
| 24 | 24 + 8 = 32 | 32 |
| 60 | 60 + 8 = 68, next multiple | 80 |
| 100 | 100 + 8 = 108, next multiple | 112 |

A linked list with a million `int` values has nodes of 16 bytes: 4 for the number, 4 unused, 8 for the pointer. In the heap this is 1,000,000 × 32 = **32 MB**. The same numbers in one array need 4 MB.

Now the return of memory. A page of 4,096 bytes holds 36 blocks of 112 bytes, if no block crosses the border of a page. A program fills 100 pages with 3,600 such blocks. Then it frees all except one block in each page.

- Still used: 100 × 112 = 11,200 bytes.
- Held from the kernel: 100 × 4,096 = 409,600 bytes.

Less than 3% is in use, but no page is empty, so none can be returned. The monitoring shows high memory use, and there is no leak.

## In code
A small allocator in every language, as a simulation on a heap of 100 bytes. It takes the first block that fits, splits it, and joins free neighbours. Watch the request for 40 bytes: it fails although 50 bytes are free.

```python
class Heap:
    def __init__(self, size):
        self.blocks = [[0, size, False]]            # start, size, used

    def alloc(self, n):
        for i, (start, size, used) in enumerate(self.blocks):
            if not used and size >= n:              # first fit
                self.blocks[i] = [start, n, True]
                if size > n:                        # split: the rest stays free
                    self.blocks.insert(i + 1, [start + n, size - n, False])
                return start
        return -1

    def free(self, start):
        i = next(i for i, b in enumerate(self.blocks) if b[0] == start)
        self.blocks[i][2] = False
        if i + 1 < len(self.blocks) and not self.blocks[i + 1][2]:   # join with the next
            self.blocks[i][1] += self.blocks.pop(i + 1)[1]
        if i > 0 and not self.blocks[i - 1][2]:                      # join with the previous
            self.blocks[i - 1][1] += self.blocks.pop(i)[1]

    def show(self, step):
        print(f"{step}:", *[("used" if u else "free") + str(s) for _, s, u in self.blocks])

h = Heap(100)
a, b, c = h.alloc(30), h.alloc(20), h.alloc(30)
print("addresses:", a, b, c)
h.show("three blocks")
h.free(a)
h.show("free a")
print("alloc 40:", h.alloc(40))
h.free(b)
h.show("free b")
print("alloc 40:", h.alloc(40))
h.show("end")
```

```java
import java.util.*;

public class Main {
    static class Block {
        int start, size;
        boolean used;
        Block(int start, int size, boolean used) {
            this.start = start; this.size = size; this.used = used;
        }
    }

    static final List<Block> blocks = new ArrayList<>(List.of(new Block(0, 100, false)));

    static int alloc(int n) {
        for (int i = 0; i < blocks.size(); i++) {
            Block b = blocks.get(i);
            if (b.used || b.size < n) continue;     // first fit
            if (b.size > n)                         // split: the rest stays free
                blocks.add(i + 1, new Block(b.start + n, b.size - n, false));
            b.size = n;
            b.used = true;
            return b.start;
        }
        return -1;
    }

    static void free(int start) {
        int i = 0;
        while (blocks.get(i).start != start) i++;
        blocks.get(i).used = false;
        if (i + 1 < blocks.size() && !blocks.get(i + 1).used)    // join with the next
            blocks.get(i).size += blocks.remove(i + 1).size;
        if (i > 0 && !blocks.get(i - 1).used)                    // join with the previous
            blocks.get(i - 1).size += blocks.remove(i).size;
    }

    static void show(String step) {
        var line = new StringBuilder(step + ":");
        for (Block b : blocks) line.append(b.used ? " used" : " free").append(b.size);
        System.out.println(line);
    }

    public static void main(String[] args) {
        int a = alloc(30), b = alloc(20), c = alloc(30);
        System.out.println("addresses: " + a + " " + b + " " + c);
        show("three blocks");
        free(a);
        show("free a");
        System.out.println("alloc 40: " + alloc(40));
        free(b);
        show("free b");
        System.out.println("alloc 40: " + alloc(40));
        show("end");
    }
}
```

```cpp
#include <iostream>
#include <list>
#include <string>

struct Block { int start, size; bool used; };

class Heap {
    std::list<Block> blocks;
public:
    explicit Heap(int size) : blocks{{0, size, false}} {}

    int alloc(int n) {
        for (auto b = blocks.begin(); b != blocks.end(); ++b) {
            if (b->used || b->size < n) continue;     // first fit
            if (b->size > n)                          // split: the rest stays free
                blocks.insert(std::next(b), {b->start + n, b->size - n, false});
            b->size = n;
            b->used = true;
            return b->start;
        }
        return -1;
    }
    void free(int start) {
        auto b = blocks.begin();
        while (b->start != start) ++b;
        b->used = false;
        auto next = std::next(b);
        if (next != blocks.end() && !next->used) {    // join with the next
            b->size += next->size;
            blocks.erase(next);
        }
        if (b == blocks.begin() || std::prev(b)->used) return;
        std::prev(b)->size += b->size;                // join with the previous
        blocks.erase(b);
    }
    void show(const std::string& step) const {
        std::cout << step << ":";
        for (auto& b : blocks) std::cout << (b.used ? " used" : " free") << b.size;
        std::cout << "\n";
    }
};

int main() {
    Heap h(100);
    int a = h.alloc(30), b = h.alloc(20), c = h.alloc(30);
    std::cout << "addresses: " << a << " " << b << " " << c << "\n";
    h.show("three blocks");
    h.free(a);
    h.show("free a");
    std::cout << "alloc 40: " << h.alloc(40) << "\n";
    h.free(b);
    h.show("free b");
    std::cout << "alloc 40: " << h.alloc(40) << "\n";
    h.show("end");
}
```

```go
package main

import (
	"fmt"
	"slices"
)

type block struct {
	start, size int
	used        bool
}

var blocks = []block{{0, 100, false}}

func alloc(n int) int {
	i := slices.IndexFunc(blocks, func(b block) bool { return !b.used && b.size >= n }) // first fit
	if i < 0 {
		return -1
	}
	b := blocks[i]
	blocks[i] = block{b.start, n, true}
	if b.size > n { // split: the rest stays free
		blocks = slices.Insert(blocks, i+1, block{b.start + n, b.size - n, false})
	}
	return b.start
}

func free(step string, start int) {
	blocks[slices.IndexFunc(blocks, func(b block) bool { return b.start == start })].used = false
	for i := len(blocks) - 2; i >= 0; i-- { // join free neighbours
		if !blocks[i].used && !blocks[i+1].used {
			blocks[i].size += blocks[i+1].size
			blocks = slices.Delete(blocks, i+1, i+2)
		}
	}
	show(step)
}

func show(step string) {
	fmt.Print(step, ":")
	for _, b := range blocks {
		fmt.Print(map[bool]string{true: " used", false: " free"}[b.used], b.size)
	}
	fmt.Println()
}

func main() {
	fmt.Println("addresses:", alloc(30), alloc(20), alloc(30)) // a, b, c
	show("three blocks")
	free("free a", 0)
	fmt.Println("alloc 40:", alloc(40))
	free("free b", 30)
	fmt.Println("alloc 40:", alloc(40))
	show("end")
}
```

```js
const blocks = [{ start: 0, size: 100, used: false }];

function alloc(n) {
  const i = blocks.findIndex((b) => !b.used && b.size >= n);   // first fit
  if (i < 0) return -1;
  const { start, size } = blocks[i];
  blocks[i] = { start, size: n, used: true };
  if (size > n) {                         // split: the rest stays free
    blocks.splice(i + 1, 0, { start: start + n, size: size - n, used: false });
  }
  return start;
}

function free(start) {
  const i = blocks.findIndex((b) => b.start === start);
  blocks[i].used = false;
  if (i + 1 < blocks.length && !blocks[i + 1].used) {          // join with the next
    blocks[i].size += blocks.splice(i + 1, 1)[0].size;
  }
  if (i > 0 && !blocks[i - 1].used) {                          // join with the previous
    blocks[i - 1].size += blocks.splice(i, 1)[0].size;
  }
}

const show = (step) =>
  console.log(`${step}:`, ...blocks.map((b) => (b.used ? 'used' : 'free') + b.size));

const a = alloc(30), b = alloc(20), c = alloc(30);
console.log('addresses:', a, b, c);
show('three blocks');
free(a);
show('free a');
console.log('alloc 40:', alloc(40));
free(b);
show('free b');
console.log('alloc 40:', alloc(40));
show('end');
```

```output
addresses: 0 30 50
three blocks: used30 used20 used30 free20
free a: free30 used20 used30 free20
alloc 40: -1
free b: free50 used30 free20
alloc 40: 0
end: used40 free10 used30 free20
```

**What differs between the languages.** Only C and C++ make you return memory yourself. In C++ you seldom write `new` and `delete`: `std::vector`, `std::string` and a [[smart-pointer]] do it. Java, Go and JavaScript use [[garbage-collection]]. CPython counts references and frees most objects at once. All of them have an allocator below, so fragmentation and high memory after a peak exist there too.

## What goes wrong
- **Leak.** The last pointer to a block is lost, or a map grows forever. Memory rises for days. Compare heap profiles from two moments.
- **Use after free and double free.** The block already belongs to somebody else. See [[memory-bugs]].
- **Allocation in a hot loop.** Many small `malloc` calls cost time and spread data over memory. Reserve once (`vector.reserve`) or reuse a buffer.
- **Memory stays high after a peak.** Free blocks are kept, or live blocks hold their pages. Plan for the peak. For long-running servers, try jemalloc, or limit the number of separate heaps that glibc creates for threads (`MALLOC_ARENA_MAX`).

| Choose | When |
|---|---|
| General `malloc` | Sizes and lifetimes are mixed. The default |
| Pool of equal blocks | Very many objects of one size. No external fragmentation inside the pool |
| Arena: one big piece and an offset | All objects die together, for example at the end of a request |

## One level deeper
**Size classes.** jemalloc, tcmalloc and the Go runtime do not search for a fitting block. They round each request to one of a few dozen fixed sizes and keep a page run per size. This wastes some bytes inside each block, but finding a free one is immediate. jemalloc and tcmalloc also need no header in front of a block.

**A garbage collector can allocate faster than malloc.** In the JVM each thread owns a piece of the young generation, a TLAB. Allocation only moves an offset, as on a stack. This works because the collector moves live objects together and so produces large empty areas. A C allocator can never move a block, because it does not know who holds its address.

**`malloc` rarely says no on Linux.** By default the kernel promises more memory than it has (*overcommit*). `malloc` returns a valid address, and the trouble comes later, when the pages are touched: the [[oom-killer]] ends a process. A check for `NULL` is still correct, but it does not protect you from this.

**Ownership between threads matters.** If one thread allocates and another one frees, blocks collect in the wrong thread's cache and must be moved back. Pipelines with a producer and a consumer thread meet this often, and allocators differ a lot in how well they handle it.

## Check yourself
? Why does `free(p)` not need the size?
! The allocator stored it. glibc writes it in front of the block. Other allocators find it from the address, because all blocks in one page run have the same size.

? What is the difference between internal and external fragmentation?
! Internal: unused bytes inside a block that was rounded up. External: free memory between used blocks, split into pieces that are too small for a request.

? A service had a traffic peak. The live data is back at 300 MB, but the process still shows 1.5 GB. Is this a leak?
! Not necessarily. The allocator may keep free blocks, and single live blocks may hold whole pages. Compare "bytes allocated" with "bytes resident" from the allocator's statistics. If the first is low, it is fragmentation or caching. If it grows with each peak, look for a leak.

? Why can an arena be faster and safer than single `malloc` and `free` calls?
! Allocation only moves an offset. All objects are released with one step, so none can be forgotten. The price is that nothing can be released earlier.
