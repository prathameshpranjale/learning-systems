short: An iterator gives you one item each time you ask. A generator is a function that pauses at each yield, so you can write an iterator as a normal loop and handle huge or endless data with little memory.
lessons: python/8, python/20, python/21
---
## In plain words
A cook can prepare 100 pancakes, put them on a table, and then call the guests. The first guest waits for the last pancake. Or the cook makes one pancake each time a guest asks. If the guests leave after five, the cook stops after five.

An **iterator** is the second cook: an object with one operation, "give me the next item", and a signal for "there are no more". A **generator** is the easiest way to write one. It is a function that hands out a value with `yield`, pauses there, and continues from the same line at the next request.

## Why it exists
A log file has 10 million lines, and you want the first 5 errors. The simple program works in full steps: read all lines into a list, filter the list, take 5. One line as a Python string needs perhaps 200 bytes, so the list needs about 2 GB. And you read the whole file, although the fifth error may be near the start.

One large loop that reads, tests, counts and stops saves memory, but it mixes the steps.

You can also write an iterator class by hand. Then the loop is turned inside out. All local variables become fields, and each call must find out where the last one stopped. For a walk through a tree this is tedious. (A generator does it with `yield from`, which passes on all items of another generator.)

A generator gives you all three: small memory, separate steps, and a normal loop.

## How it works
### The iterator protocol
A `for` loop in Python uses two operations. `iter(x)` asks the object for an iterator. `next(it)` asks the iterator for one item, and the exception `StopIteration` means "finished". Something that can give you an iterator is called **iterable**. A list is iterable, and each loop gets a new iterator. A generator is its own iterator, so it works **once**.

### The paused function
1. You call a function that contains `yield`. **Nothing in the body runs.** You get a generator object.
2. The first `next()` starts the body. It runs until the first `yield value`.
3. The function pauses. Its local variables and its position stay in the generator object on the heap. The caller gets the value.
4. The next `next()` continues directly after the `yield`.
5. When the function returns, the caller gets `StopIteration`.

A normal function loses its frame, the memory for its local variables, when it returns. A generator keeps it between the calls. This works like the captured variables of a [[closure]], but the position in the code is saved too.

### A chain
One generator can read from another. The request goes from the end to the start, and one item comes back. This filter lets even numbers pass and multiplies them by 10.

```seq
loop -> filter: next
filter -> source: next
source --> filter: 1
note: 1 does not pass the filter, so the filter asks again
filter -> source: next
source --> filter: 2
filter --> loop: 2 × 10 = 20
```

This is **lazy evaluation**: a value is calculated only when somebody needs it. The consumer sets the speed. If it stops, the whole chain stands still.

## Worked example
The input is 5, 12, 7, 20, 30. Keep numbers above 10, double them, and take the first two.

| Request | Source gives | Filter | Double | Result |
|---|---|---|---|---|
| 1st | 5 | drops it, asks again | | |
| | 12 | passes | 24 | 24 |
| 2nd | 7 | drops it, asks again | | |
| | 20 | passes | 40 | 40 |
| none | 30 is never read | | | finished |

With lists, the program reads 5 items and builds three lists with 5 + 3 + 3 = 11 places. The lazy chain reads 4 items and holds only one at a time.

Now the log file. Assume that every hundredth line is an error. The lazy chain reads about 500 lines, not 10 million. It holds one line at a time, not 2 GB. If you need **all** errors, it must read all lines too, and you save only memory.

## In code
A source of one million rows, a filter for even numbers that also multiplies by 10, and a loop that stops after two results. The trace shows who runs when.

```python
from contextlib import closing

def rows(limit):
    try:
        for n in range(1, limit + 1):
            print("read", n)
            yield n                     # pause here until the next request
    finally:
        print("source closed")          # runs even if the consumer stops early

def evens(source):
    with closing(source):               # closing this generator closes its source too
        for n in source:
            if n % 2 == 0:
                yield n * 10

chain = evens(rows(1_000_000))
print("chain built, nothing read yet")

total = taken = 0
with closing(chain):
    for value in chain:
        print("got", value)
        total += value
        taken += 1
        if taken == 2:
            break
print("total", total)
```

```java
import java.util.*;

public class Main {
    interface Source extends Iterator<Integer>, AutoCloseable {
        @Override void close();
    }

    static class Rows implements Source {
        final int limit;
        int n = 0;                      // what a generator keeps in its frame is a field here
        Rows(int limit) { this.limit = limit; }

        @Override public boolean hasNext() { return n < limit; }
        @Override public Integer next() {
            if (!hasNext()) throw new NoSuchElementException();
            System.out.println("read " + ++n);
            return n;
        }
        @Override public void close() { System.out.println("source closed"); }
    }
    static class Evens implements Source {
        final Source source;
        Integer ready;                  // hasNext must look ahead, so the item waits here
        Evens(Source source) { this.source = source; }

        @Override public boolean hasNext() {
            while (ready == null && source.hasNext()) {
                int n = source.next();
                if (n % 2 == 0) ready = n * 10;
            }
            return ready != null;
        }
        @Override public Integer next() {
            if (!hasNext()) throw new NoSuchElementException();
            Integer value = ready;
            ready = null;
            return value;
        }
        @Override public void close() { source.close(); }
    }

    public static void main(String[] args) {
        int total = 0, taken = 0;
        try (Source chain = new Evens(new Rows(1_000_000))) {
            System.out.println("chain built, nothing read yet");
            while (taken < 2 && chain.hasNext()) {
                int value = chain.next();
                System.out.println("got " + value);
                total += value;
                taken++;
            }
        }
        System.out.println("total " + total);
    }
}
```

```cpp
#include <coroutine>
#include <exception>
#include <iostream>
#include <utility>

class Gen {                             // C++23 has std::generator; this is a small one for C++20
public:
    struct promise_type {
        int value = 0;
        Gen get_return_object() { return Gen(Handle::from_promise(*this)); }
        std::suspend_always initial_suspend() { return {}; }   // the body does not start yet
        std::suspend_always final_suspend() noexcept { return {}; }
        std::suspend_always yield_value(int v) { value = v; return {}; }
        void return_void() {}
        void unhandled_exception() { std::terminate(); }
    };
    using Handle = std::coroutine_handle<promise_type>;
    explicit Gen(Handle h) : frame(h) {}
    Gen(Gen&& other) noexcept : frame(std::exchange(other.frame, nullptr)) {}
    ~Gen() { if (frame) frame.destroy(); }   // also destroys the locals of a paused body

    bool next() { frame.resume(); return !frame.done(); }
    int value() const { return frame.promise().value; }
private:
    Handle frame;
};

struct Closer { ~Closer() { std::cout << "source closed\n"; } };

Gen rows(int limit) {
    Closer closer;
    for (int n = 1; n <= limit; n++) {
        std::cout << "read " << n << "\n";
        co_yield n;                     // pause here until the next request
    }
}

Gen evens(Gen source) {                 // the source now lives in the frame of this coroutine
    while (source.next())
        if (source.value() % 2 == 0) co_yield source.value() * 10;
}

int main() {
    int total = 0, taken = 0;
    {
        Gen chain = evens(rows(1'000'000));
        std::cout << "chain built, nothing read yet\n";
        while (taken < 2 && chain.next()) {
            std::cout << "got " << chain.value() << "\n";
            total += chain.value();
            taken++;
        }
    }                                   // chain is destroyed here, and the source with it
    std::cout << "total " << total << "\n";
}
```

```go
package main

import (
	"fmt"
	"iter"
)

func rows(limit int) iter.Seq[int] {
	return func(yield func(int) bool) {
		defer fmt.Println("source closed")
		for n := 1; n <= limit; n++ {
			fmt.Println("read", n)
			if !yield(n) { // false means: the consumer has left its loop
				return
			}
		}
	}
}

func evens(source iter.Seq[int]) iter.Seq[int] {
	return func(yield func(int) bool) {
		for n := range source {
			if n%2 == 0 && !yield(n*10) {
				return
			}
		}
	}
}

func main() {
	chain := evens(rows(1_000_000))
	fmt.Println("chain built, nothing read yet")

	total, taken := 0, 0
	for value := range chain {
		fmt.Println("got", value)
		total += value
		taken++
		if taken == 2 {
			break
		}
	}
	fmt.Println("total", total)
}
```

```js
function* rows(limit) {
  try {
    for (let n = 1; n <= limit; n++) {
      console.log('read', n);
      yield n;                          // pause here until the next request
    }
  } finally {
    console.log('source closed');       // runs even if the consumer stops early
  }
}

function* evens(source) {
  for (const n of source) {             // leaving this loop closes the source
    if (n % 2 === 0) yield n * 10;
  }
}

const chain = evens(rows(1_000_000));
console.log('chain built, nothing read yet');

let total = 0, taken = 0;
for (const value of chain) {
  console.log('got', value);
  total += value;
  if (++taken === 2) break;             // break calls chain.return()
}
console.log('total', total);
```

```output
chain built, nothing read yet
read 1
read 2
got 20
read 3
read 4
got 40
source closed
total 60
```

**What differs between the languages.** Java has no generators, so the program shows what the others do for you: the state becomes fields. (A Java `Stream` is lazy too, but you cannot write one with a pausing loop.) Go works the other way round. The source runs its loop and **calls** the body of the consumer as the function `yield`. No function is paused, and `iter.Pull` converts it when you need a real `next`. JavaScript closes a generator when you leave `for...of`. Python does not. CPython closes a generator when its last reference goes away, but here `chain` still exists, hence `closing`.

## What goes wrong
- **The second loop is empty.** You pass a generator to a function that loops twice, for example first `sum(x)` and then `max(x)`. The second one finds nothing. Pass a list, or pass a function that creates a new generator.
- **The error comes late.** A generator function that checks its arguments does this in the body. So the error appears at the first `next()`, far from the wrong call. Check in a normal function that then returns the generator.
- **The resource is already closed.** A function opens a file in a `with` block and returns a generator expression over its lines. The block ends, the file closes, and the first request fails. Put the `with` block inside a generator function.
- **The resource stays open.** The consumer stops early and keeps the generator. The file or database cursor in the paused frame stays open. Close it as above.
- **One `list()` in the middle.** `sorted(rows)`, `list(rows)` or `len(list(rows))` loads everything, and the advantage is gone. Sorting always needs all items, so let the database sort.

| Choose | When |
|---|---|
| List | Small data, several passes, access by index, or you need the length |
| Generator | Large or endless data, one pass, or the consumer may stop early |

## One level deeper
**Databases work this way.** In PostgreSQL, a query plan is a tree of nodes. Each node has one main operation: give me the next row. The top node asks its child, and the child asks its own child. This is the **Volcano** or iterator model. It explains why `LIMIT 5` can be fast on a huge table, and why a full sort below the limit destroys the effect: it must read all its input before it gives the first row. See [[query-planner]].

**But the client may collect everything.** With the usual settings, psycopg for Python receives the complete result of a query at `execute`. The loop over the cursor only looks lazy. For real streaming, use a server-side cursor.

**One item at a time has a price.** Each item costs one resume per step of the chain. Columnar databases therefore pass blocks of about a thousand values, or more, between the nodes. In Python, `itertools.batched(rows, 1000)` groups items since version 3.12.

**A generator can receive values too.** `x = yield y` gives out `y` and waits, and `g.send(5)` continues with `x = 5`. A function that can pause and wait for an answer is a [[coroutine]], and Python built its first `asyncio` on generators.

**The subtle point: `StopIteration` inside a generator.** If a bare `next(it)` in the body finds an empty iterator, the exception would look like the normal end, and the data would be cut off silently. Since Python 3.7 it becomes a `RuntimeError`. Write `next(it, None)` or catch the exception.

## Check yourself
? What happens when you call a function that contains `yield`?
! You get a generator object. The body does not start. It runs only at the first `next()`, up to the first `yield`.

? What is the difference between an iterable and an iterator?
! An iterable can give you an iterator, and a list can do this many times. An iterator gives the next item, remembers its position, and is used up at the end.

? An export function yields rows from a generator, but the process still needs 3 GB. What do you check?
! Look for a step that collects: `list()`, `sorted()`, a join of all lines into one string, or a database driver that loads the full result at `execute`. Use a server-side cursor and write in blocks.

? A report shows the correct sum, but the average is always 0. The function gets a generator. What happened?
! The sum used up the generator. The second pass for the count found no items, and the code turned the empty case into 0. Count and add in one loop, or pass a list if the data is small.
