short: The Liskov substitution principle says that code written for a type must also work with every subtype, without knowing which one it got. A subtype must keep the promises of its parent, not only its method names.
lessons: lld-patterns/2, lld-patterns/16
---
## In plain words
You order a taxi with an app. Any car may come: small, large, electric. You do not care, because each one keeps the promise "it brings you to the address". One day a car comes that drives only on motorways. It is a car, and it has a taxi sign. But your trip fails, because you relied on the promise and not on the sign.

The **Liskov substitution principle** (LSP) says: if a program works with objects of a type, it must stay correct when you replace them by objects of a subtype.

## Why it exists
[[polymorphism|Polymorphism]] lets one function work with types that did not exist when it was written. This only helps if the function can *trust* them.

The compiler checks a part of this: the method exists, and the parameter types fit. It cannot check meaning. A method `add` that throws the item away has a perfect signature.

If one subtype breaks a promise, the callers protect themselves. They write `if (bag instanceof UniqueBag)`. Then each caller knows each type, and the advantage of the interface is gone. The [[open-closed]] principle falls with it, because a new subtype now forces edits in old code.

Barbara Liskov described the idea in a conference talk in 1987. With Jeannette Wing she gave it an exact form in the 1994 paper "A Behavioral Notion of Subtyping". The word *behavioral* is the point: a subtype is defined by what it does.

## How it works
The promises of a type are its **contract**. A contract has four parts, and each has a rule for the subtype.

| Part | Meaning | Rule for the subtype |
|---|---|---|
| Precondition | What the caller must ensure before the call | May ask for the same or less, never for more |
| Postcondition | What the method guarantees after the call | Must give the same or more, never less |
| Invariant | What is always true about the object | Must stay true |
| History | Which changes over time are possible | No new kind of change |

The first two rules sound opposite, but they follow from one picture. The caller knows only the parent's contract:

```seq
Caller -> Subtype: input allowed by the parent
note: The subtype must accept it, so it cannot ask for more
Subtype --> Caller: result
note: The caller expects what the parent promised, so less is an error
```

The history rule is less known. Suppose that `Point` promises never to change after creation. A subtype `MovingPoint` adds a method `move()`. All old methods still work. But a caller who kept the point as a fixed value now sees it change. So a mutable class cannot be a proper subtype of an immutable one.

### How to check a subtype
1. Write down the contract of the parent in short sentences, from the documentation and from what callers rely on.
2. Turn each sentence into a test that receives *any* object of the parent type.
3. Run this same test with every subtype. This is a **contract test**.

## Worked example
A `Bag` collects items. Its contract:

- P1: `add(item)` accepts every item.
- P2: after `add`, `size()` is exactly one larger.

A program counts votes for a class trip. It adds each vote to a bag and reads the size. The votes are: lake, zoo, lake, lake.

| Step | `ListBag` size | `UniqueBag` size (drops repeats) | `SmallBag` size (limit 3) |
|---|---|---|---|
| add lake | 1 | 1 | 1 |
| add zoo | 2 | 2 | 2 |
| add lake | 3 | 2 | 3 |
| add lake | 4 | 2 | error |

`UniqueBag` breaks P2, a postcondition. The program prints 2 votes, and no error appears. This is the worst kind of failure. `SmallBag` breaks P1: it asks for more than the parent, namely "there must be room". The program stops, which is at least visible.

Both classes are useful. They are only not `Bag`s in the sense of *this* contract.

## In code
One contract test runs against three types that all satisfy the compiler. It returns the first promise that is broken.

```python
class ListBag:
    def __init__(self):
        self.items = []
    def add(self, item):
        self.items.append(item)
    def size(self):
        return len(self.items)

class UniqueBag(ListBag):                # gives less than promised
    def add(self, item):
        if item not in self.items:
            super().add(item)

class SmallBag(ListBag):                 # asks for more than allowed
    def add(self, item):
        if len(self.items) == 3:
            raise OverflowError("full")
        super().add(item)

def check_contract(make):                # knows only the promises, not the types
    bag = make()
    for vote in ["lake", "zoo", "lake", "lake"]:
        before = bag.size()
        try:
            bag.add(vote)
        except OverflowError:
            return f"P1 broken: add refused {vote} at size {before}"
        if bag.size() != before + 1:
            return f"P2 broken: size {before} -> {bag.size()} after add {vote}"
    return "keeps the contract"

for make in (ListBag, UniqueBag, SmallBag):
    print(f"{make.__name__}: {check_contract(make)}")
```

```java
import java.util.*;

public class Main {
    static class ListBag {
        protected final List<String> items = new ArrayList<>();
        void add(String item) { items.add(item); }
        int size() { return items.size(); }
    }
    static class UniqueBag extends ListBag {             // gives less than promised
        @Override void add(String item) { if (!items.contains(item)) super.add(item); }
    }
    static class SmallBag extends ListBag {              // asks for more than allowed
        @Override void add(String item) {
            if (items.size() == 3) throw new IllegalStateException("full");
            super.add(item);
        }
    }

    static String checkContract(ListBag bag) {           // knows only the promises, not the types
        for (String vote : List.of("lake", "zoo", "lake", "lake")) {
            int before = bag.size();
            try {
                bag.add(vote);
            } catch (IllegalStateException e) {
                return "P1 broken: add refused " + vote + " at size " + before;
            }
            if (bag.size() != before + 1)
                return "P2 broken: size " + before + " -> " + bag.size() + " after add " + vote;
        }
        return "keeps the contract";
    }

    public static void main(String[] args) {
        for (ListBag bag : List.of(new ListBag(), new UniqueBag(), new SmallBag()))
            System.out.println(bag.getClass().getSimpleName() + ": " + checkContract(bag));
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>

class ListBag {
protected:
    std::vector<std::string> items;
public:
    virtual ~ListBag() = default;
    virtual void add(const std::string& item) { items.push_back(item); }
    int size() const { return static_cast<int>(items.size()); }
};
class UniqueBag : public ListBag {                   // gives less than promised
public:
    void add(const std::string& item) override {
        if (std::ranges::find(items, item) == items.end()) ListBag::add(item);
    }
};
class SmallBag : public ListBag {                    // asks for more than allowed
public:
    void add(const std::string& item) override {
        if (items.size() == 3) throw std::length_error("full");
        ListBag::add(item);
    }
};

std::string check_contract(ListBag& bag) {           // knows only the promises, not the types
    for (const std::string vote : {"lake", "zoo", "lake", "lake"}) {
        const int before = bag.size();
        try {
            bag.add(vote);
        } catch (const std::length_error&) {
            return "P1 broken: add refused " + vote + " at size " + std::to_string(before);
        }
        if (bag.size() != before + 1)
            return "P2 broken: size " + std::to_string(before) + " -> "
                 + std::to_string(bag.size()) + " after add " + vote;
    }
    return "keeps the contract";
}

int main() {
    ListBag list;
    UniqueBag unique;
    SmallBag small_bag;
    std::cout << "ListBag: " << check_contract(list) << "\n";
    std::cout << "UniqueBag: " << check_contract(unique) << "\n";
    std::cout << "SmallBag: " << check_contract(small_bag) << "\n";
}
```

```go
package main

import (
	"errors"
	"fmt"
	"slices"
)

type Bag interface {
	Add(item string) error // contract: always nil, and Size grows by one
	Size() int
}

type ListBag struct{ items []string }
type UniqueBag struct{ ListBag } // gives less than promised
type SmallBag struct{ ListBag }  // asks for more than allowed

func (b *ListBag) Size() int { return len(b.items) }
func (b *ListBag) Add(item string) error {
	b.items = append(b.items, item)
	return nil
}
func (b *UniqueBag) Add(item string) error {
	if slices.Contains(b.items, item) {
		return nil
	}
	return b.ListBag.Add(item)
}
func (b *SmallBag) Add(item string) error {
	if len(b.items) == 3 {
		return errors.New("full")
	}
	return b.ListBag.Add(item)
}

func checkContract(bag Bag) string { // knows only the promises, not the types
	for _, vote := range []string{"lake", "zoo", "lake", "lake"} {
		before := bag.Size()
		if err := bag.Add(vote); err != nil {
			return fmt.Sprintf("P1 broken: add refused %s at size %d", vote, before)
		}
		if bag.Size() != before+1 {
			return fmt.Sprintf("P2 broken: size %d -> %d after add %s", before, bag.Size(), vote)
		}
	}
	return "keeps the contract"
}

func main() {
	fmt.Println("ListBag:", checkContract(&ListBag{}))
	fmt.Println("UniqueBag:", checkContract(&UniqueBag{}))
	fmt.Println("SmallBag:", checkContract(&SmallBag{}))
}
```

```js
class ListBag {
  items = [];
  add(item) { this.items.push(item); }
  size() { return this.items.length; }
}
class UniqueBag extends ListBag {        // gives less than promised
  add(item) { if (!this.items.includes(item)) super.add(item); }
}
class SmallBag extends ListBag {         // asks for more than allowed
  add(item) {
    if (this.items.length === 3) throw new RangeError('full');
    super.add(item);
  }
}

function checkContract(bag) {            // knows only the promises, not the types
  for (const vote of ['lake', 'zoo', 'lake', 'lake']) {
    const before = bag.size();
    try {
      bag.add(vote);
    } catch (e) {
      if (!(e instanceof RangeError)) throw e;
      return `P1 broken: add refused ${vote} at size ${before}`;
    }
    if (bag.size() !== before + 1) {
      return `P2 broken: size ${before} -> ${bag.size()} after add ${vote}`;
    }
  }
  return 'keeps the contract';
}

for (const Type of [ListBag, UniqueBag, SmallBag]) {
  console.log(`${Type.name}: ${checkContract(new Type())}`);
}
```

```output
ListBag: keeps the contract
UniqueBag: P2 broken: size 2 -> 2 after add lake
SmallBag: P1 broken: add refused lake at size 3
```

**What differs between the languages.** Go has no class inheritance, but the principle applies to each type that satisfies an interface. Go types satisfy an interface without naming it, so a wrong match can even happen by accident. In Go the possible error is visible in the signature. Java shows only checked exceptions there: an override may not add a new checked exception, but `IllegalStateException` is unchecked and passes. Python and JavaScript check nothing in advance, so the contract test is the only guard.

## What goes wrong
- **"Not supported" methods.** A read-only class inherits `write()` and throws. Fix: split the interface, so that the class never promises to write. See [[interface-segregation]].
- **An empty override.** A method does nothing, to make the compiler happy. Callers believe that the work was done. Fix: the same split.
- **"Is a" from everyday language.** A square is a rectangle in geometry. As a class with `setWidth`, it changes the height too, and callers are surprised. Fix: compare promises, not words. Without setters the problem disappears.
- **Type checks in the caller.** `instanceof` before a call often means that one subtype lies. Fix: repair the type, not each caller.
- **Inheritance to reuse code.** Fix: hold the other object as a field, see [[composition]].

| You find | Do |
|---|---|
| The subtype cannot do one method | Split the interface |
| The promise is stricter than any caller needs | Weaken and document the contract |
| Only the code is shared | Use composition |

## One level deeper
**The contract decides, not the class.** Java's `Set` is a `Collection`, and it drops repeats just like `UniqueBag`. This is correct, because `Collection.add` promises something weaker: after the call the item is in the collection, and the result says whether the collection changed. Even the Java version of `SmallBag` would be allowed there, because the contract lists `IllegalStateException` for an item that cannot be added at this time. The same behaviour is an error under one contract and fine under another. So an answer without the words "which contract?" is incomplete.

**Java's library has a real violation.** `java.sql.Timestamp` extends `java.util.Date`. For the same moment, `date.equals(timestamp)` can be true while `timestamp.equals(date)` is always false. But `equals` must be symmetric, see [[equals-hashcode]]. The [documentation](https://docs.oracle.com/en/java/javase/21/docs/api/java.sql/java/sql/Timestamp.html) says that the relationship is "implementation inheritance, and not type inheritance".

**Arrays in Java.** A `String[]` can be used as an `Object[]`. Storing a number in it compiles, and then throws `ArrayStoreException`. The array accepts less than its static type says, which is a stronger precondition. [[generics|Generics]] avoid this: a `List<String>` is not a `List<Object>`.

**Rules for the types.** A safe override may return a more special type (covariant) and accept a more general one (contravariant). Java and C++ support the first. They do not support the second: in Java a method with another parameter type is an overload, not an override, and in C++ it hides the parent's method.

**Limits.** Callers may also rely on things that nobody wrote down, such as speed or order. No tool finds these. Good documentation says what is *not* promised.

## Check yourself
? Why does the compiler not find violations of this principle?
! It compares names and types. The principle is about behaviour: which inputs are accepted, what is true after the call. You need documentation and contract tests for this.

? The parent accepts amounts from 1 to 1000. One subtype accepts 1 to 500, another one 0 to 5000. Which one is allowed?
! The second. It accepts everything that the parent accepts, and more. The first refuses 700, which a caller of the parent may send. That is a stronger precondition.

? A report shows fewer items than the database, without any error, since a colleague passed in a new collection type. What do you suspect?
! The new type drops something, for example duplicates, while the report expects that each `add` increases the size. Check the contract of the parameter type. Then ask for a list in the signature, or change the report so that it does not rely on this.

? How do you make sure that the tenth implementation of an interface keeps the promises?
! Write one contract test that takes a function to create the object. Run it for each implementation in the build. A new implementation only adds one line to the list.
