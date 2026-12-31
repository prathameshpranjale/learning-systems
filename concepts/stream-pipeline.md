short: A lazy pipeline describes steps such as filter and map, and does nothing until a result is needed. Then the elements go through all steps one by one, and the work stops as soon as the result is complete.
lessons: java/10, python/8, java/22
---
## In plain words
In a kitchen you want two good apple slices. One way: wash all 50 apples, then peel all 50, then cut all 50, and take two slices. The other way: take one apple, wash it, peel it, cut it. If you have your two slices after three apples, you stop. The other 47 stay in the basket.

A **lazy pipeline** is the second way for data. You chain steps, each step is a small function, and the last step pulls elements through the chain one at a time. **Lazy** means: nothing is calculated before somebody needs it.

## Why it exists
Loops that filter, change and add up data mix two things: *what* you want and *how* to walk through the data. After the third condition, the reader must run the loop in the head to understand it.

Three functions name the usual parts:

- **filter** keeps the elements that pass a test.
- **map** replaces each element by the result of a function.
- **reduce** combines all elements into one value, such as a sum.

The simple version of these functions is **eager**: each one walks over the full list and returns a new list. That is easy to read, but it has two costs. It builds lists that nobody keeps, and it cannot stop early. For a log file of 40 GB, the first intermediate list already fills the memory.

A lazy pipeline keeps the readable form and works like the single loop.

## How it works
A pipeline has three parts.

```flow
source: list, file, range > intermediate steps: filter, map, limit > terminal step: sum, collect, first
```

1. **Build.** `filter(f)` does not run `f`. It returns a small object that remembers the step before it and the function. This function is often a [[closure]].
2. **Start.** The terminal step asks the last object for an element.
3. **Pull.** That object asks the one before it, and so on, until the source hands out one element.
4. **Return.** The element travels forward. `filter` may drop it and ask for the next one. `map` changes it and passes it on.
5. **Stop.** When `limit(2)` has given out two elements, it says "end". The source is not asked again. This is called **short-circuiting**.

```seq
sum -> limit: next?
limit -> map: next?
map -> filter: next?
filter -> source: next?
source --> filter: 300, dropped
filter -> source: next?
source --> filter: 1250, kept
filter --> map: 1250
map --> limit: 1125
limit --> sum: 1125
```

A [[generator]] in Python works exactly like this. Java streams turn the direction around: the source **pushes** each element into the chain, and asks before each one whether anybody still wants more. The visible result is the same.

### Two kinds of steps
**Stateless** steps look at one element and forget it: `filter`, `map`. **Stateful** steps must remember something. `sorted` is the extreme case: the smallest element may come last, so it must read everything before it can pass on the first element. It breaks the flow into two parts and needs memory for all elements.

## Worked example
Prices in cents: 300, 1250, 900, 2000, 700. Keep those above 800, take off 10%, use the first two, add them.

| Element | filter > 800 | map x 0.9 | limit 2 | Sum |
|---|---|---|---|---|
| 300 | dropped | | | 0 |
| 1250 | kept | 1125 | first | 1125 |
| 900 | kept | 810 | second, full | 1935 |
| 2000 | never looked at | | | |
| 700 | never looked at | | | |

Count the function calls:

| | filter | map | Extra lists |
|---|---|---|---|
| Eager | 5 | 3 | 3, one per step |
| Lazy | 3 | 2 | 0 |

With five elements this does not matter. With ten million prices, eager still means ten million tests.

The order of the steps matters too. Put `map` before `filter`, and `map` runs for each element that is read, also for those that are dropped later. Filter first when you can.

## In code
The pipeline from the table. Each step prints when it runs, so you can see the order. Note that "built" comes first: building the chain runs nothing.

```python
from itertools import islice

def above(limit):
    def test(price):
        print("test", price)
        return price > limit
    return test

def discount(price):
    print("  cut", price)
    return price * 9 // 10

prices = [300, 1250, 900, 2000, 700]
source = iter(prices)
chain = islice(map(discount, filter(above(800), source)), 2)
print("built")
print("sum:", sum(chain))                    # sum pulls, one element at a time
print("not touched:", *source)               # the source stands where we stopped
print("second run:", sum(chain))             # an iterator is empty after one use
```

```java
import java.util.*;
import java.util.stream.*;

public class Main {
    static boolean above800(int price) {
        System.out.println("test " + price);
        return price > 800;
    }

    static int discount(int price) {
        System.out.println("  cut " + price);
        return price * 9 / 10;
    }

    public static void main(String[] args) {
        Iterator<Integer> source = List.of(300, 1250, 900, 2000, 700).iterator();
        var elements = Spliterators.spliteratorUnknownSize(source, Spliterator.ORDERED);
        IntStream chain = StreamSupport.stream(elements, false)    // reads from our iterator
                .mapToInt(Integer::intValue)               // int from here on, no boxing
                .filter(Main::above800)
                .map(Main::discount)
                .limit(2);
        System.out.println("built");
        System.out.println("sum: " + chain.sum());         // the terminal step starts everything

        var rest = new StringJoiner(" ");
        source.forEachRemaining(price -> rest.add(price.toString()));
        System.out.println("not touched: " + rest);
        int again;
        try { again = chain.sum(); }
        catch (IllegalStateException usedBefore) { again = 0; }    // Java refuses a second use
        System.out.println("second run: " + again);
    }
}
```

```cpp
#include <functional>
#include <iostream>
#include <optional>
#include <vector>

using Pull = std::function<std::optional<int>()>;      // gives the next value, or nothing

Pull filter(Pull before, std::function<bool(int)> test) {
    return [=]() -> std::optional<int> {
        while (auto v = before()) if (test(*v)) return v;
        return std::nullopt;
    };
}
Pull map(Pull before, std::function<int(int)> change) {
    return [=]() -> std::optional<int> {
        if (auto v = before()) return change(*v);
        return std::nullopt;
    };
}
Pull limit(Pull before, int left) {
    return [=]() mutable -> std::optional<int> {
        if (left == 0) return std::nullopt;            // does not ask the step before
        left--;
        return before();
    };
}
int sum(Pull& chain) {
    int total = 0;
    while (auto v = chain()) total += *v;
    return total;
}

int main() {
    std::vector<int> prices{300, 1250, 900, 2000, 700};
    size_t at = 0;
    Pull source = [&]() -> std::optional<int> {
        if (at == prices.size()) return std::nullopt;
        return prices[at++];
    };
    auto above = [](int p) { std::cout << "test " << p << "\n"; return p > 800; };
    auto discount = [](int p) { std::cout << "  cut " << p << "\n"; return p * 9 / 10; };

    Pull chain = limit(map(filter(source, above), discount), 2);
    std::cout << "built\n";
    int total = sum(chain);
    std::cout << "sum: " << total << "\nnot touched:";
    while (auto v = source()) std::cout << " " << *v;
    std::cout << "\nsecond run: " << sum(chain) << "\n";
}
```

```go
package main

import "fmt"

// Pull gives the next value, or false at the end.
type Pull func() (int, bool)

func filter(before Pull, test func(int) bool) Pull {
	return func() (int, bool) {
		for {
			v, ok := before()
			if !ok || test(v) {
				return v, ok
			}
		}
	}
}

func mapTo(before Pull, change func(int) int) Pull {
	return func() (int, bool) {
		v, ok := before()
		if !ok {
			return 0, false
		}
		return change(v), true
	}
}

func limit(before Pull, left int) Pull {
	return func() (int, bool) {
		if left == 0 { // does not ask the step before
			return 0, false
		}
		left--
		return before()
	}
}

func sum(chain Pull) (total int) {
	for v, ok := chain(); ok; v, ok = chain() {
		total += v
	}
	return total
}

func main() {
	prices := []int{300, 1250, 900, 2000, 700}
	source := func() (int, bool) {
		if len(prices) == 0 {
			return 0, false
		}
		v := prices[0]
		prices = prices[1:]
		return v, true
	}
	above := func(p int) bool { fmt.Println("test", p); return p > 800 }
	discount := func(p int) int { fmt.Println("  cut", p); return p * 9 / 10 }

	chain := limit(mapTo(filter(source, above), discount), 2)
	fmt.Println("built")
	fmt.Println("sum:", sum(chain))
	fmt.Print("not touched:")
	for v, ok := source(); ok; v, ok = source() {
		fmt.Print(" ", v)
	}
	fmt.Println("\nsecond run:", sum(chain))
}
```

```js
// Generator functions: the body runs only while somebody pulls.
function* filter(before, test) { for (const v of before) if (test(v)) yield v; }
function* map(before, change) { for (const v of before) yield change(v); }
function* limit(before, left) {
  while (left-- > 0) {                 // when full, do not ask the step before
    const { value, done } = before.next();
    if (done) return;
    yield value;
  }
}
const sum = chain => { let total = 0; for (const v of chain) total += v; return total; };

const prices = [300, 1250, 900, 2000, 700];
const source = prices.values();        // an iterator, it remembers its position
const above = p => { console.log('test', p); return p > 800; };
const discount = p => { console.log('  cut', p); return Math.floor(p * 9 / 10); };

const chain = limit(map(filter(source, above), discount), 2);
console.log('built');
console.log('sum:', sum(chain));
console.log('not touched:', ...source);
console.log('second run:', sum(chain));
```

```output
built
test 300
test 1250
  cut 1250
test 900
  cut 900
sum: 1935
not touched: 2000 700
second run: 0
```

**What differs between the languages.** On a second use, Java throws `IllegalStateException`, while the other four silently give nothing. The silent version is the more dangerous one. JavaScript arrays have `filter` and `map` too, but those are eager. The lazy ones are on iterators: `prices.values().filter(...)`, in Node since version 22. C++20 has lazy `std::views`, with a trap: `transform` followed by `filter` can call the function twice for one element, because a view stores no results.

## What goes wrong
- **Used twice.** In Python, `rows = map(parse, lines)` followed by `len(list(rows))` and then a loop over `rows`: the loop sees nothing. Store a list if you need the data twice.
- **The error comes late.** A bad element throws in the terminal step, not where the `map` is written. If you return a lazy chain from a function, the error can appear in another file, and the source, such as a file, may be closed already.
- **Side effects in steps.** A `map` that also saves to a database saves only the elements that are pulled. In Java, `peek` may be skipped completely if the result does not need it: `count()` on a list with `peek` prints nothing since Java 9.
- **An endless source with a step that needs everything.** `Stream.iterate(1, n -> n + 1).sorted().limit(5)` never gives a result. Put `limit` before `sorted`, if that is what you mean.
- **A parallel stream that waits.** `parallel()` uses the common pool, which the whole JVM shares. HTTP calls in there block everybody else. Use a [[virtual-thread]] per call for waiting.

| Choose | When |
|---|---|
| Lazy pipeline | Large or endless data, early stop, several clear steps |
| Eager list | Small data that you use more than once |
| Plain loop | Several results at once, complex exits, or a measured hot spot |

## One level deeper
**Java** fuses the steps. At the terminal step, each stage wraps the next one in a `Sink`, an object with the method `accept`. The source then calls the outermost sink once per element. The source is a `Spliterator`, which can also **split** itself in two. That is the basis of parallel streams: split, work on the halves, and combine them.

This is why `reduce` needs an **associative** function: `(a + b) + c` must equal `a + (b + c)`. A sum of integers is fine. Subtraction is not, and a parallel run gives another result: (10 - 3) - 2 = 5, but 10 - (3 - 2) = 9. The start value must be neutral too, because each part uses it. With the start value 100, a sum in four parts is 300 too high.

**The cost.** Each step is a call through an interface. The [[jit]] can inline a short chain, but in a program with hundreds of different streams it often cannot. For simple number loops, a plain loop is often faster. In code that waits for a database, the difference disappears.

**The same idea elsewhere.** Many databases run a query as a tree of nodes that pull rows from each other. In PostgreSQL, `LIMIT 10` over an index can therefore stop after ten rows, while a sort below it must read everything first. Apache Spark builds a plan and starts it only at an action. See also [[stream-processing]] for data that never ends.

**The subtle point.** Laziness separates the place where work is described from the place where it runs. That gives early stops, and it also moves errors, cost and side effects to a line that looks innocent.

## Check yourself
? What does an intermediate step such as `filter` do when you call it?
! It returns an object that remembers the function and the step before. It does not touch any element. The work starts with the terminal step.

? In which order does a lazy chain of `filter` and `map` handle the elements 1, 2, 3?
! Element by element: 1 goes through filter and map, then 2, then 3. An eager version would filter all three first and then map the rest.

? Why does `limit(5)` after `sorted()` not save much?
! `sorted` must read and store all elements before it knows the smallest. The limit only shortens what comes after it. For a few smallest values from large data, keep a small heap, see [[heap-structure]].

? A function opens a file, returns `(parse(line) for line in f)` and closes the file with `with`. The caller gets "I/O operation on closed file". Why?
! The generator is lazy. No line was read inside the function. When the caller pulls the first line, the `with` block has already closed the file. Return a list, or let the caller own the open file.

? A sum with `reduce` is right with a normal stream and wrong with a parallel one. What do you check?
! Whether the function is associative and the start value is neutral. A parallel stream splits the data, uses the start value in each part and combines the parts in groups.
