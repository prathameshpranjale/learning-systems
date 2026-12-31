short: Generics let you write a class or function once and use it with many types, while the compiler still checks each use. Java keeps one version at run time, C++ templates produce separate code for each type.
lessons: java/7, c-cpp/9, python/10
---
## In plain words
A warehouse uses one design of box for everything. On each box is a label: "only cups" or "only books". The worker at the entrance reads the label and refuses a book for the cup box. So whoever opens the cup box later can take out a cup without looking first.

**Generics** are this label for code. A class or function gets a **type parameter**, written `T`, and works for any type that you put in its place. The worker at the entrance is the compiler: it checks before the program runs that only the right type goes in, and it knows what comes out.

## Why it exists
Think of a list. The code for "append" and "grow" is the same for numbers, texts and orders. Without generics there are two bad choices:

- **Copy the class** for each type: `IntList`, `StringList`, `OrderList`. A bug must then be fixed in all of them.
- **Use the most general type.** Before 2004, a Java list held `Object`. You could put an `Integer` into a list of names, and nobody complained. The line `String s = (String) list.get(0)` crashed later, perhaps in another part of the program.

Generics combine one copy of the code with a check for each use. The mistake moves from a crash in production to a red line in the editor. This is a third kind of [[polymorphism]]: one piece of code, many types, chosen by a parameter and not by inheritance.

## How it works
`class History<T>` declares the parameter. `History<String>` fills it in. Inside the class, `T` is a type about which almost nothing is known. You can store it and return it. If you want to compare values, you must ask for that ability with a **bound**: `<T extends Comparable<T>>` means "any T that can be compared with itself".

What happens to `T` after the check? Languages answer differently.

```graph
node One source 1 0
node Java 0 1
node C++ 1 1
node Go 2 1
node One shared version 0 2
node One version per type 1 2
node One per memory shape 2 2
One source -> Java
One source -> C++
One source -> Go
Java -> One shared version: erasure
C++ -> One version per type: templates
Go -> One per memory shape: shapes
```

### Java: erasure
1. The compiler checks all uses with the full types.
2. Then it **erases** them. `T` becomes its bound, or `Object` if there is none.
3. Where you read a value, it adds a cast. In [[bytecode]] this is the instruction `checkcast`.

So `List<String>` and `List<Integer>` are the same class at run time. Java chose this in 2004 so that old compiled libraries and new code could work together.

### C++: templates
A **template** is a pattern, not finished code. For each type that you use, the compiler writes a separate class. This is called **instantiation**. `vector<int>` holds plain integers next to each other, and calls can be inlined. The price is build time and program size.

### Go: shapes
Go produces one version for each **shape**: types that look the same in memory. All pointer types share one version, and `int` and `string` get their own. A shared version receives a hidden table, the dictionary, with the details of the real type.

### Variance: is a list of cats a list of animals?
An `Integer` is a `Number`, but a `List<Integer>` is **not** a `List<Number>`. If it were, this would be legal:

```graph
node List of Integer 0 0 store
node Same list as Number 1 0
node add 3.14 2 0 bad
node Integer i = get 3 0 bad
List of Integer -> Same list as Number: if allowed
Same list as Number -> add 3.14: legal for Number
add 3.14 -> Integer i = get: crash
```

A **wildcard** opens one direction and closes the other. `List<? extends Number>` is some list of numbers: you can read a `Number`, but you cannot add one. `List<? super Integer>` is a list that accepts integers: you can add, but you read only `Object`. The memory aid is **PECS**: producer extends, consumer super.

## Worked example
Which calls compile? `ints` is a `List<Integer>`, `nums` a `List<Number>`, `objs` a `List<Object>`.

| Parameter of the method | ints | nums | objs | Inside you can |
|---|---|---|---|---|
| `List<Number>` | no | yes | no | read and add Number |
| `List<? extends Number>` | yes | yes | no | read Number |
| `List<? super Integer>` | yes | yes | yes | add Integer |

Now the memory for 1,000,000 different numbers. Java generics work only with objects, so each `int` is **boxed** into an `Integer`:

| Container | Per element | Total |
|---|---|---|
| Java `int[]` | 4 bytes | about 4 MB |
| C++ `vector<int>` | 4 bytes | about 4 MB |
| Java `ArrayList<Integer>` | 4 bytes reference + 16 bytes object | about 20 MB |

Five times the memory, and each read follows a reference. That is the price of one shared version. The 4 bytes assume a heap below about 32 GB, where Java uses short references.

## In code
A history keeps the last n values of any type. `largest` works for every type that can be compared. `map_to` turns a history of one type into a history of another.

```python
from collections.abc import Callable
from typing import Any, Protocol, Self

class Ordered(Protocol):                      # the bound: a type that knows "<"
    def __lt__(self, other: Self, /) -> bool: ...

class History[T]:                             # this syntax needs Python 3.12
    def __init__(self, limit: int) -> None:
        self.limit = limit
        self.items: list[T] = []

    def add(self, item: T) -> None:
        self.items.append(item)
        if len(self.items) > self.limit:
            self.items.pop(0)

    def map_to[R](self, change: Callable[[T], R]) -> "History[R]":
        result = History[R](self.limit)
        for item in self.items:
            result.add(change(item))
        return result

def largest[T: Ordered](history: History[T]) -> T:
    best = history.items[0]
    for item in history.items:
        if best < item:
            best = item
    return best

def show(name: str, history: History[Any]) -> None:
    print(f"{name}:", *history.items, "| largest:", largest(history))

numbers = History[int](3)
for n in (99, 7, 12, 5):
    numbers.add(n)
words = History[str](3)
for w in ("fig", "banana", "kiwi"):
    words.add(w)
show("numbers", numbers)
show("words", words)
show("lengths", words.map_to(len))            # len: str -> int, so R is int
```

```java
import java.util.*;
import java.util.function.Function;

public class Main {
    static class History<T> {
        private final int limit;
        private final List<T> items = new ArrayList<>();

        History(int limit) { this.limit = limit; }

        void add(T item) {
            items.add(item);
            if (items.size() > limit) items.removeFirst();
        }
        <R> History<R> mapTo(Function<? super T, ? extends R> change) {   // consumer, producer
            var result = new History<R>(limit);
            for (T item : items) result.add(change.apply(item));
            return result;
        }
    }

    // The bound allows compareTo. Without it, T could only be used as an Object.
    static <T extends Comparable<? super T>> T largest(History<? extends T> history) {
        T best = history.items.getFirst();
        for (T item : history.items) if (best.compareTo(item) < 0) best = item;
        return best;
    }

    static <T extends Comparable<? super T>> void show(String name, History<T> history) {
        System.out.print(name + ":");
        for (T item : history.items) System.out.print(" " + item);
        System.out.println(" | largest: " + largest(history));
    }

    public static void main(String[] args) {
        var numbers = new History<Integer>(3);
        for (int n : new int[] {99, 7, 12, 5}) numbers.add(n);    // boxed here
        var words = new History<String>(3);
        for (String w : List.of("fig", "banana", "kiwi")) words.add(w);
        show("numbers", numbers);
        show("words", words);
        show("lengths", words.mapTo(String::length));             // R is Integer
    }
}
```

```cpp
#include <concepts>
#include <deque>
#include <iostream>
#include <string>
#include <utility>

template <class T>
class History {
    size_t limit;
public:
    std::deque<T> items;
    explicit History(size_t n) : limit(n) {}

    void add(T item) {
        items.push_back(std::move(item));
        if (items.size() > limit) items.pop_front();
    }
    template <class F>
    auto map_to(F change) const {
        History<decltype(change(items.front()))> result(limit);   // R is worked out here
        for (const T& item : items) result.add(change(item));
        return result;
    }
};

template <std::totally_ordered T>                  // the bound, called a concept
const T& largest(const History<T>& history) {
    const T* best = &history.items.front();
    for (const T& item : history.items) if (*best < item) best = &item;
    return *best;
}

template <class T>
void show(const std::string& name, const History<T>& history) {
    std::cout << name << ":";
    for (const T& item : history.items) std::cout << " " << item;
    std::cout << " | largest: " << largest(history) << "\n";
}

int main() {
    History<int> numbers(3);                       // the compiler writes History<int> now
    for (int n : {99, 7, 12, 5}) numbers.add(n);
    History<std::string> words(3);                 // and a second, separate class
    for (const char* w : {"fig", "banana", "kiwi"}) words.add(w);
    show("numbers", numbers);
    show("words", words);
    show("lengths", words.map_to([](const std::string& s) { return s.size(); }));
}
```

```go
package main

import (
	"cmp"
	"fmt"
)

type History[T any] struct {
	limit int
	items []T
}

func (h *History[T]) Add(item T) {
	h.items = append(h.items, item)
	if len(h.items) > h.limit {
		h.items = h.items[1:]
	}
}

// A function and not a method: methods with own type parameters need Go 1.27.
func MapTo[T, R any](h *History[T], change func(T) R) *History[R] {
	result := &History[R]{limit: h.limit}
	for _, item := range h.items {
		result.Add(change(item))
	}
	return result
}

// cmp.Ordered is the bound: all types that know "<"
func Largest[T cmp.Ordered](h *History[T]) T {
	best := h.items[0]
	for _, item := range h.items {
		best = max(best, item)
	}
	return best
}

func show[T cmp.Ordered](name string, h *History[T]) {
	fmt.Print(name, ":")
	for _, item := range h.items {
		fmt.Print(" ", item)
	}
	fmt.Println(" | largest:", Largest(h))
}

func main() {
	numbers := &History[int]{limit: 3}
	for _, n := range []int{99, 7, 12, 5} {
		numbers.Add(n)
	}
	words := &History[string]{limit: 3}
	for _, w := range []string{"fig", "banana", "kiwi"} {
		words.Add(w)
	}
	show("numbers", numbers)
	show("words", words)
	show("lengths", MapTo(words, func(s string) int { return len(s) }))
}
```

```js
// JavaScript has no static types. The comments are JSDoc: editors and the
// TypeScript checker read them, but Node ignores them.
/** @template T */
class History {
  /** @param {number} limit */
  constructor(limit) { this.limit = limit; /** @type {T[]} */ this.items = []; }

  /** @param {T} item */
  add(item) {
    this.items.push(item);
    if (this.items.length > this.limit) this.items.shift();
  }
  /** @template R @param {(item: T) => R} change @returns {History<R>} */
  mapTo(change) {
    const result = new History(this.limit);
    for (const item of this.items) result.add(change(item));
    return result;
  }
}

/** @template {number | string} T @param {History<T>} history @returns {T} */
function largest(history) {
  return history.items.reduce((best, item) => (best < item ? item : best));
}

function show(name, history) {
  console.log(`${name}:`, ...history.items, '| largest:', largest(history));
}

/** @type {History<number>} */
const numbers = new History(3);
for (const n of [99, 7, 12, 5]) numbers.add(n);
/** @type {History<string>} */
const words = new History(3);
for (const w of ['fig', 'banana', 'kiwi']) words.add(w);
show('numbers', numbers);
show('words', words);
show('lengths', words.mapTo(w => w.length));
```

```output
numbers: 7 12 5 | largest: 12
words: fig banana kiwi | largest: kiwi
lengths: 3 6 4 | largest: 6
```

**What differs between the languages.** Java, C++ and Go refuse `numbers.add("x")` at compile time. Python and JavaScript run it without a word: there the types are notes for a separate checker such as mypy or TypeScript. The missing bound also shows up at different times. Java and Go complain inside `largest` itself. A C++ template without a concept complains only when somebody uses it with a wrong type.

## What goes wrong
- **Raw types.** `List list = names;` switches the check off, and a number can enter a list of names. The `ClassCastException` comes later, at an innocent line that only reads. This is **heap pollution**. Treat each "unchecked" warning as a possible bug.
- **Asking for T at run time.** `new T()` and, for an `Object x`, `x instanceof T` do not compile in Java, because T is gone. Pass a `Class<T>` or a `Supplier<T>` as a parameter.
- **Two overloads with the same erasure.** `save(List<String>)` and `save(List<Integer>)` cannot be in one class. Give them different names.
- **Wildcards in return types.** A method that returns `List<? extends Order>` forces the wildcard on every caller. Use wildcards for parameters, and exact types for results.

| Choose | When |
|---|---|
| Generics | The same steps for many types, and the caller needs the exact type back |
| An interface as the type | Different behaviour behind one name, mixed objects in one list |
| Both, as a bound | The same steps, but each type must offer an ability |

## One level deeper
**Bridge methods.** `class Version implements Comparable<Version>` has the method `compareTo(Version)`. After erasure, the interface asks for `compareTo(Object)`. So `javac` adds a hidden second method that casts and calls yours. You can see it in `javap` and sometimes in a stack trace.

**Not everything is erased.** The class file still stores the generic types of fields, method signatures and superclasses. JSON libraries use this. `new TypeReference<List<Order>>() {}` in Jackson creates a small subclass, only because the type of a superclass can be read at run time.

**Arrays are the opposite.** A `String[]` is an `Object[]` in Java, and it remembers its element type. A wrong write throws `ArrayStoreException` at run time. Lists refuse it at compile time. The two do not fit together, so `new List<String>[10]` is forbidden.

**Speed.** C++ decides at compile time which function a template calls, so it needs no [[vtable]]. In Java, the shared code makes a virtual call for `compareTo`. The [[jit]] can still inline it when it has seen only one or two types at this place. Go's shared pointer version calls through the dictionary, so generic code is not always faster there than an interface.

**The subtle point.** Erasure is a decision about compatibility, not a missing feature. C# came to generics with a new version of its runtime and keeps the types: `List<int>` holds plain integers there. The price was a second set of collection classes next to the old ones.

## Check yourself
? What do generics give you that a list of `Object` does not?
! The compiler checks what goes in and knows the type of what comes out. You need no casts, and a wrong type is an error at build time and not a crash at run time.

? What does type erasure mean?
! The Java compiler checks the type parameters and then removes them from the running code. `T` becomes its bound or `Object`, and casts are added where values are read. At run time, `List<String>` and `List<Integer>` have the same class.

? Why can you not add an `Integer` to a `List<? extends Number>`?
! The list could be a `List<Double>`. The compiler knows only that the elements are some kind of `Number`, so it can promise safe reading but no safe adding.

? A `ClassCastException` appears at `String s = names.get(0);`. The line has no cast. Explain.
! The compiler added a hidden cast there. Some other code put a wrong object into the list, through a raw type or an unchecked cast. Look for "unchecked" warnings at the places that fill the list.
