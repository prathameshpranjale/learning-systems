short: A value changes from A to B and back to A. A compare-and-swap sees A and succeeds, although the world around the value has changed. This breaks lock-free lists and stacks.
lessons: concurrency/6, c-cpp/16
---
## In plain words
You leave your suitcase next to a bench, a black one. You look away for five minutes. When you look back, a black suitcase stands there. You take it and go. But in the meantime somebody took yours, and another traveller put down a similar one. Your check "is there still a black suitcase?" was correct, and it was the wrong question.

In a program, a thread reads the value A and is paused. Others change it to B and later back to A. The thread continues, and its [[compare-and-swap]] succeeds, because it compares only the value. The **ABA problem** means: the same value does not prove that nothing happened.

## Why it exists
A CAS loop has a simple plan: read a value, prepare the next one, and swap only if nothing changed. The hardware cannot answer "did anything change?". It can only answer "are these bits the same?".

Often this is enough. In a counter, 5 is 5. It does not matter whether somebody added one and took it away again.

It is not enough when the value **stands for something else**. A pointer or an index is only an address. The thread also read data behind it, for example the next element of a list. The address can be the same while that data is new.

And equal addresses are not rare at all. A memory allocator likes to return the block that was freed last, because it is still in the cache. Object pools and free lists do the same on purpose. So A comes back quickly.

## How it works
A program keeps a pool of buffers. The free ones form a stack: `top` holds the number of the first free buffer, and `next[i]` holds the one below buffer `i`. To take a buffer, a thread does three steps:

1. Read `top`. Call it `old`.
2. Read `next[old]`.
3. `CAS(top, old, next[old])`.

The gap is between steps 2 and 3. The free buffers are 0, 1 and 2:

```seq
Thread 1 -> Free list: read top = 0 and next = 1
note: Thread 1 is paused here
Thread 2 -> Free list: take buffer 0
Thread 2 -> Free list: take buffer 1, and keep it
Thread 2 -> Free list: give buffer 0 back
Thread 1 -> Free list: CAS from 0 to 1
Free list --> Thread 1: success
note: top is now 1, but thread 2 still uses buffer 1
```

`top` is 0 again, so the CAS works. But the "next" value in the hands of thread 1 is old. After buffer 0 now comes 2, not 1. Buffer 1 is back in the free list while it is in use.

### The usual repair: a version
Store a counter next to the index and raise it with **every** change. Both parts must sit in one machine word, so that a single CAS compares both.

```fields
Version:56, Buffer number:8
```

Now thread 1 expects "buffer 0, version 0" and finds "buffer 0, version 3". The CAS fails, thread 1 reads again, and all is well.

## Worked example
The same story with both variants. A pair such as (0, v3) means buffer 0, version 3.

| Step | Free buffers | top without version | top with version |
|---|---|---|---|
| Start, thread 1 reads top and next = 1 | 0, 1, 2 | 0 | (0, v0) |
| Thread 2 takes 0 | 1, 2 | 1 | (1, v1) |
| Thread 2 takes 1 | 2 | 2 | (2, v2) |
| Thread 2 returns 0 | 0, 2 | 0 | (0, v3) |
| Thread 1 does its CAS | | expects 0: **works** | expects (0, v0): **fails** |
| Afterwards | | 1, 2 in the list. Wrong | thread 1 retries, takes 0, list is 2 |

**How large must the version be?** It must not come back to the same number during one pause. Take 10 million changes per second:

| Bits | Different versions | Time until it repeats |
|---|---|---|
| 16 | 65,536 | about 6.6 ms, shorter than many pauses |
| 32 | about 4.3 billion | about 7 minutes |
| 56 | about 7.2 × 10^16 | about 228 years |

## In code
Real threads would show the error only now and then. So the program writes the bad order down step by step, in one thread, and it happens each time. The first run never raises the version, the second one does. At the end, a third thread takes a buffer. To stay short, `take` does not check for an empty pool. Real code must do that before it reads `next`.

```python
END = 255                                    # marks the end of the list

class FreeList:
    def __init__(self, bump):
        self.bump = bump                     # 1: raise the version, 0: do not
        self.next = [1, 2, END]
        self.top = 0                         # version * 256 + buffer number

    def cas(self, expected, new):            # one step here: only one thread runs
        if self.top != expected:
            return False
        self.top = new
        return True

    def after(self, old, buffer):            # the next word: version and buffer number
        return (old // 256 + self.bump) * 256 + buffer

    def take(self):
        while True:
            old = self.top
            buffer = old % 256
            if self.cas(old, self.after(old, self.next[buffer])):
                return buffer

    def give(self, buffer):
        while True:
            old = self.top
            self.next[buffer] = old % 256
            if self.cas(old, self.after(old, buffer)):
                return

def story(name, bump):
    free = FreeList(bump)
    old = free.top                           # thread 1 reads top and next, then it is paused
    new = free.after(old, free.next[old % 256])
    first = free.take()                      # thread 2 works
    second = free.take()
    free.give(first)
    ok = free.cas(old, new)                  # thread 1 continues
    mine = old % 256 if ok else free.take()
    print(f"{name}: CAS {'worked' if ok else 'failed'}")
    print(f"  thread 1 has {mine}, thread 2 has {second}, thread 3 gets {free.take()}")

story("number only", 0)
story("number and version", 1)
```

```java
import java.util.concurrent.atomic.AtomicIntegerArray;
import java.util.concurrent.atomic.AtomicLong;

public class Main {
    static final int END = 255;                       // marks the end of the list

    static class FreeList {
        final int bump;                               // 1: raise the version, 0: do not
        final AtomicIntegerArray next = new AtomicIntegerArray(new int[]{1, 2, END});
        final AtomicLong top = new AtomicLong(0);     // version * 256 + buffer number

        FreeList(int bump) { this.bump = bump; }

        long after(long old, int buffer) {            // the next word: version and buffer number
            return (old / 256 + bump) * 256 + buffer;
        }

        int take() {
            while (true) {
                long old = top.get();
                int buffer = (int) (old % 256);
                if (top.compareAndSet(old, after(old, next.get(buffer)))) return buffer;
            }
        }

        void give(int buffer) {
            while (true) {
                long old = top.get();
                next.set(buffer, (int) (old % 256));
                if (top.compareAndSet(old, after(old, buffer))) return;
            }
        }
    }

    static void story(String name, int bump) {
        var free = new FreeList(bump);
        long old = free.top.get();                    // thread 1 reads top and next, then a pause
        long next = free.after(old, free.next.get((int) (old % 256)));
        int first = free.take();                      // thread 2 works
        int second = free.take();
        free.give(first);
        boolean ok = free.top.compareAndSet(old, next);   // thread 1 continues
        int mine = ok ? (int) (old % 256) : free.take();
        System.out.println(name + ": CAS " + (ok ? "worked" : "failed"));
        System.out.println("  thread 1 has " + mine + ", thread 2 has " + second
            + ", thread 3 gets " + free.take());
    }

    public static void main(String[] args) {
        story("number only", 0);
        story("number and version", 1);
    }
}
```

```cpp
#include <array>
#include <atomic>
#include <cstdint>
#include <iostream>
#include <string>

constexpr int END = 255;                          // marks the end of the list
using Word = std::uint64_t;                       // version * 256 + buffer number

struct FreeList {
    Word bump;                                    // 1: raise the version, 0: do not
    std::array<std::atomic<int>, 3> next{1, 2, END};
    std::atomic<Word> top{0};

    explicit FreeList(Word b) : bump(b) {}

    Word after(Word old, int buffer) const {      // the next word: version and buffer number
        return (old / 256 + bump) * 256 + static_cast<Word>(buffer);
    }
    static int number(Word w) { return static_cast<int>(w % 256); }

    int take() {
        Word old = top.load();
        while (!top.compare_exchange_weak(old, after(old, next[number(old)]))) {}
        return number(old);
    }
    void give(int buffer) {
        Word old = top.load();
        do next[buffer] = number(old);
        while (!top.compare_exchange_weak(old, after(old, buffer)));
    }
};

void story(const std::string& name, Word bump) {
    FreeList free(bump);
    Word seen = free.top.load();                  // thread 1 reads top and next, then a pause
    Word wanted = free.after(seen, free.next[FreeList::number(seen)]);
    int mine = FreeList::number(seen);
    int first = free.take();                      // thread 2 works
    int second = free.take();
    free.give(first);
    bool ok = free.top.compare_exchange_strong(seen, wanted);   // thread 1 continues
    if (!ok) mine = free.take();
    std::cout << name << ": CAS " << (ok ? "worked" : "failed") << "\n";
    std::cout << "  thread 1 has " << mine << ", thread 2 has " << second;
    std::cout << ", thread 3 gets " << free.take() << "\n";
}

int main() {
    story("number only", 0);
    story("number and version", 1);
}
```

```go
package main

import (
	"fmt"
	"sync/atomic"
)

const end = 255 // marks the end of the list

type FreeList struct {
	bump uint64 // 1: raise the version, 0: do not
	next [3]atomic.Uint64
	top  atomic.Uint64 // version * 256 + buffer number
}

func newFreeList(bump uint64) *FreeList {
	f := &FreeList{bump: bump}
	for i, n := range []uint64{1, 2, end} {
		f.next[i].Store(n)
	}
	return f
}

// after builds the next word: version and buffer number
func (f *FreeList) after(old, buffer uint64) uint64 {
	return (old/256+f.bump)*256 + buffer
}

func (f *FreeList) Take() uint64 {
	for {
		old := f.top.Load()
		buffer := old % 256
		if f.top.CompareAndSwap(old, f.after(old, f.next[buffer].Load())) {
			return buffer
		}
	}
}

func (f *FreeList) Give(buffer uint64) {
	for {
		old := f.top.Load()
		f.next[buffer].Store(old % 256)
		if f.top.CompareAndSwap(old, f.after(old, buffer)) {
			return
		}
	}
}

func story(name string, bump uint64) {
	free := newFreeList(bump)
	old := free.top.Load() // thread 1 reads top and next, then it is paused
	next := free.after(old, free.next[old%256].Load())
	first := free.Take() // thread 2 works
	second := free.Take()
	free.Give(first)
	mine, result := old%256, "worked"
	if !free.top.CompareAndSwap(old, next) { // thread 1 continues
		mine, result = free.Take(), "failed"
	}
	fmt.Printf("%s: CAS %s\n", name, result)
	fmt.Printf("  thread 1 has %d, thread 2 has %d, thread 3 gets %d\n", mine, second, free.Take())
}

func main() {
	story("number only", 0)
	story("number and version", 1)
}
```

```js
const END = 255n;                             // marks the end of the list

class FreeList {
  constructor(bump) {
    this.bump = bump;                         // 1n: raise the version, 0n: do not
    this.next = new BigInt64Array(new SharedArrayBuffer(24));
    this.next.set([1n, 2n, END]);
    this.top = new BigInt64Array(new SharedArrayBuffer(8)); // version * 256 + buffer number
  }
  read() { return Atomics.load(this.top, 0); }
  cas(expected, next) {
    return Atomics.compareExchange(this.top, 0, expected, next) === expected;
  }
  after(old, buffer) {                        // the next word: version and buffer number
    return (old / 256n + this.bump) * 256n + buffer;
  }
  take() {
    while (true) {
      const old = this.read(), buffer = old % 256n;
      if (this.cas(old, this.after(old, Atomics.load(this.next, Number(buffer))))) return buffer;
    }
  }
  give(buffer) {
    while (true) {
      const old = this.read();
      Atomics.store(this.next, Number(buffer), old % 256n);
      if (this.cas(old, this.after(old, buffer))) return;
    }
  }
}

function story(name, bump) {
  const free = new FreeList(bump);
  const old = free.read();                    // thread 1 reads top and next, then it is paused
  const next = free.after(old, free.next[Number(old % 256n)]);
  const first = free.take();                  // thread 2 works
  const second = free.take();
  free.give(first);
  const ok = free.cas(old, next);             // thread 1 continues
  const mine = ok ? old % 256n : free.take();
  console.log(`${name}: CAS ${ok ? 'worked' : 'failed'}`);
  console.log(`  thread 1 has ${mine}, thread 2 has ${second}, thread 3 gets ${free.take()}`);
}

story('number only', 0n);
story('number and version', 1n);
```

```output
number only: CAS worked
  thread 1 has 0, thread 2 has 1, thread 3 gets 1
number and version: CAS failed
  thread 1 has 0, thread 2 has 1, thread 3 gets 2
```

**What differs between the languages.** In the first story, threads 2 and 3 write into the same buffer. This happens in all five languages, because the program reuses numbers by itself, and a [[garbage-collection|garbage collector]] knows nothing about that. For pointers, Java has `AtomicStampedReference`, a reference plus an `int` version. C++ programmers put a version into the word or delay the freeing. Python has no public CAS, so its version only plays the steps.

## What goes wrong
- **"We have a garbage collector, so we are safe."** True for nodes that are created new for every push: as long as thread 1 holds a reference to A, no new object can get its address. False as soon as you reuse nodes from a pool, or push the same node again.
- **A path that resets the version.** A function that refills the pool stores buffer 0 with version 0 again. The old pair is back, and an old CAS can work. Every path must carry the version on. Strictly, this stack is safe if only `take` raises it, because a number must be taken before it can come back. Raising it on every change is easier to check.
- **Version in a second variable.** Index and version in two atomics are changed in two steps, and a thread can come in between. They belong in one word, or in one immutable object.
- **Boxed numbers in Java.** `AtomicStampedReference<Integer>` compares references, not numbers. Above 127, two equal `Integer` objects are often different objects, and the CAS fails again and again. Use an `AtomicLong` with a packed version.

| Choose | When |
|---|---|
| A mutex or a library queue | Nearly always |
| Index and version in 64 bits | A pool of fixed size |
| New nodes and a garbage collector | Java or Go, and no reuse |
| Hazard pointers or epochs | C or C++ with nodes that are really freed |

## One level deeper
**There are two problems, not one.** In C++, thread 1 reads `next` from node A. If thread 2 has freed A, this read already touches freed memory, before any CAS. A version makes the CAS fail, but it does not make that read legal. So a version alone is enough only if the nodes are never given back to the system, as in the pool above.

**Hazard pointers** solve both. Before a thread uses a node, it publishes the address in a list that all can see, and checks that `top` still points there. A thread that wants to free a node looks at these lists first. While A is announced, it is not freed and not reused, so it cannot come back. This holds only if every removed node goes through this check. A thread that pushes the same node again directly brings ABA back. The C++26 standard library contains them in the header `<hazard_pointer>`. **Epochs** and RCU follow the same thought with groups of readers instead of single nodes.

**Wide CAS.** A 64-bit pointer leaves little room for a version. On most systems today, programs use 47 or 48 bits of it. The other 16 give only 65,536 versions, the bad first row of the table above. x86-64 has `cmpxchg16b`, which compares 16 bytes, so a pointer and a 64-bit version fit.

**Another kind of hardware.** ARM's pair `ldxr` and `stxr` does not compare values. The second instruction fails if anybody **wrote** to the address after the first one. A loop built directly from this pair has no ABA problem on that address. But C++ and Java offer you only a CAS, so you cannot rely on it.

**In databases.** [[optimistic-locking]] with `WHERE status = 'open'` has the same weakness: the status can go to "closed" and back to "open". With a version column that only grows, it cannot happen.

## Check yourself
? Why does the CAS succeed although something changed?
! It compares only the bits of one word. If the word has its old value again, the CAS cannot know that it was different in between.

? Is an atomic counter in danger?
! No. The next value depends only on the number itself. ABA hurts when the value refers to other data that can change, such as a node or a buffer.

? Does garbage collection solve the problem?
! For new nodes, yes: a node that somebody still refers to is not reused. With an object pool or indices, no. The program itself brings the old value back.

? About once a week, a lock-free buffer pool gives the same buffer to two requests. What do you suspect, and how do you fix it?
! A thread was paused between its reads and its CAS. Meanwhile the first buffer was taken, the second one too, and the first one came back. I would put a version into the same word and raise it with every change, or replace the pool with one that uses a mutex.
