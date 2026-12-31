short: No caller should depend on methods that it does not use. Split a wide interface into small ones, cut by what each caller needs, so that a change or a missing ability reaches only the code it concerns.
lessons: lld-patterns/2, lld-patterns/16, lld-patterns/15
---
## In plain words
A hotel gives each person a key card. The guest's card opens one room. The cleaner's card opens the rooms on one floor. The cook's card opens the kitchen. It is one building with one lock system, but nobody carries a card for doors that are not their business.

An interface is such a card: it is the list of things that a caller may ask for. **Interface segregation** says that no caller should be forced to depend on methods that it does not use. One class may still offer many abilities. Each caller sees only the small interface that it needs.

## Why it exists
A wide interface usually grows one method at a time. A warehouse class starts with `count`. Then the checkout needs `reserve`, the loading dock needs `restock`, and the accountants need `audit`. All of it goes into one interface, `Stock`, because it is "about stock". Three costs follow.

- **False promises.** A partner's warehouse joins. You may count and reserve there, but you may not restock it. Its class must still have a `restock` method, so somebody writes one that throws an error. This breaks [[liskov]]: the type says "yes", the object says "no".
- **Changes hit the wrong people.** A new parameter for `restock` changes the interface that the checkout uses too. In C++ the checkout must be compiled again, and Java build tools often do the same. Perhaps it is also tested and released again, for a method it never calls.
- **Heavy tests.** A fake for the checkout test needs every method of `Stock`, although the test uses two.

Robert C. Martin wrote about the rule in 1996. The usual story behind it comes from his work for Xerox: one large `Job` class served all tasks of a printer system, so the stapling code knew the methods for printing.

## How it works
1. List the **callers**, not the methods.
2. For each caller, write down the methods that it really calls.
3. Methods that are always used together form one interface. Name it after the role: `Reserving`, `Counting`.
4. Let each class implement the roles that it can honestly keep.
5. Let each caller ask for the smallest role that is enough.

```graph
node Checkout 0 0
node Report 1 0
node LoadingDock 2 0
node Reserving 0 1
node Counting 1 1
node Restocking 2 1
node PartnerStock 0.5 2 store
node LocalStock 1.5 2 store
Checkout -> Reserving
Report -> Counting
LoadingDock -> Restocking
PartnerStock --> Reserving
PartnerStock --> Counting
LocalStock --> Counting
LocalStock --> Restocking
```

A solid arrow means "uses", a dashed one "implements". `LocalStock` also implements `Reserving`; that arrow is left out to keep the picture clear. `PartnerStock` has no arrow to `Restocking`. The missing ability is now visible in the types, before the program runs.

The object is not split. `LocalStock` stays one class with one state. Only the **views** of it are split. This is the difference from [[single-responsibility]], which asks whether the class itself does too many jobs.

## Worked example
The wide interface has five methods: `count`, `reserve`, `release`, `restock`, `audit`. Four callers use it.

| Caller | Really calls | Used | Unused |
|---|---|---|---|
| Checkout | reserve, release | 2 | 3 |
| Report | count | 1 | 4 |
| Loading dock | restock | 1 | 4 |
| Year-end check | count, audit | 2 | 3 |
| **Sum** | | **6** | **14** |

The callers depend on 4 x 5 = 20 methods and use 6. If each caller has its own fake for tests, you write 20 methods in place of 6.

Now `restock(item, n)` gets a third parameter, the supplier.

| | Wide interface | Four small interfaces |
|---|---|---|
| Callers whose interface changes | 4 | 1 (loading dock) |
| Classes to edit | 2 (local, partner) | 1 (local) |

The four interfaces are `Counting`, `Reserving` (reserve and release), `Restocking` and `Auditing`. `reserve` and `release` stay together, because each caller that reserves must also be able to release. The year-end check takes two interfaces. That is normal.

## In code
Three callers, three small interfaces, two classes. The local stock has all abilities. The partner's stock can only count and reserve. `LocalStock` inherits from `PartnerStock` only to keep the program short. The callers do not see this.

```python
from typing import Protocol

class Counting(Protocol):
    name: str
    def count(self) -> int: ...

class Reserving(Protocol):
    name: str
    def reserve(self, n: int) -> bool: ...

class Restocking(Protocol):
    def restock(self, n: int) -> None: ...

class PartnerStock:                       # names no interface: the right methods are enough
    def __init__(self, name, items):
        self.name, self.items = name, items
    def count(self):
        return self.items
    def reserve(self, n):
        if n > self.items:
            return False
        self.items -= n
        return True

class LocalStock(PartnerStock):           # the same abilities and one more
    def restock(self, n):
        self.items += n

def checkout(stock: Reserving, n: int):   # cannot see count or restock
    print(f"checkout {stock.name}: {n} {'reserved' if stock.reserve(n) else 'refused'}")

def unload(stock: Restocking, n: int):
    stock.restock(n)
    print("unload:", n)

def report(stocks: list[Counting]):
    print("report:", ", ".join(f"{s.name} {s.count()}" for s in stocks))

local, partner = LocalStock("local", 2), PartnerStock("partner", 5)
checkout(local, 2)
checkout(local, 1)
unload(local, 10)
checkout(partner, 1)
report([local, partner])
# unload(partner, 1): a type checker such as mypy refuses this line
```

```java
import java.util.List;
import java.util.stream.Collectors;

public class Main {
    interface Named { String name(); }
    interface Counting extends Named { int count(); }
    interface Reserving extends Named { boolean reserve(int n); }
    interface Restocking { void restock(int n); }

    static class PartnerStock implements Counting, Reserving {
        private final String name;
        protected int items;
        PartnerStock(String name, int items) { this.name = name; this.items = items; }
        public String name() { return name; }
        public int count() { return items; }
        public boolean reserve(int n) {
            if (n > items) return false;
            items -= n;
            return true;
        }
    }
    static class LocalStock extends PartnerStock implements Restocking {
        LocalStock(String name, int items) { super(name, items); }
        public void restock(int n) { items += n; }
    }

    static void checkout(Reserving stock, int n) {          // cannot see count or restock
        String result = stock.reserve(n) ? "reserved" : "refused";
        System.out.println("checkout " + stock.name() + ": " + n + " " + result);
    }
    static void unload(Restocking stock, int n) {
        stock.restock(n);
        System.out.println("unload: " + n);
    }
    static void report(List<Counting> stocks) {
        System.out.println("report: " + stocks.stream()
            .map(s -> s.name() + " " + s.count()).collect(Collectors.joining(", ")));
    }

    public static void main(String[] args) {
        var local = new LocalStock("local", 2);
        var partner = new PartnerStock("partner", 5);
        checkout(local, 2);
        checkout(local, 1);
        unload(local, 10);
        checkout(partner, 1);
        report(List.of(local, partner));
        // unload(partner, 1) does not compile: PartnerStock is not Restocking
    }
}
```

```cpp
#include <iostream>
#include <string>
#include <utility>
#include <vector>

struct Named { virtual ~Named() = default; virtual std::string name() const = 0; };
struct Counting : virtual Named { virtual int count() const = 0; };
struct Reserving : virtual Named { virtual bool reserve(int n) = 0; };
struct Restocking { virtual ~Restocking() = default; virtual void restock(int n) = 0; };

class PartnerStock : public Counting, public Reserving {
    std::string label;
protected:
    int items;
public:
    PartnerStock(std::string l, int n) : label(std::move(l)), items(n) {}
    std::string name() const override { return label; }
    int count() const override { return items; }
    bool reserve(int n) override {
        if (n > items) return false;
        items -= n;
        return true;
    }
};
class LocalStock : public PartnerStock, public Restocking {
public:
    using PartnerStock::PartnerStock;
    void restock(int n) override { items += n; }
};

void checkout(Reserving& stock, int n) {              // cannot see count or restock
    const char* result = stock.reserve(n) ? "reserved" : "refused";
    std::cout << "checkout " << stock.name() << ": " << n << " " << result << "\n";
}
void unload(Restocking& stock, int n) {
    stock.restock(n);
    std::cout << "unload: " << n << "\n";
}
void report(const std::vector<const Counting*>& stocks) {
    std::string sep = "report: ";
    for (auto* s : stocks) { std::cout << sep << s->name() << " " << s->count(); sep = ", "; }
    std::cout << "\n";
}

int main() {
    LocalStock local("local", 2);
    PartnerStock partner("partner", 5);
    checkout(local, 2);
    checkout(local, 1);
    unload(local, 10);
    checkout(partner, 1);
    report({&local, &partner});
    // unload(partner, 1) does not compile: PartnerStock is not Restocking
}
```

```go
package main

import "fmt"

type Reserving interface { // each interface stands next to the function that needs it
	Name() string
	Reserve(n int) bool
}

func checkout(s Reserving, n int) { // cannot see Count or Restock
	result := "refused"
	if s.Reserve(n) {
		result = "reserved"
	}
	fmt.Printf("checkout %s: %d %s\n", s.Name(), n, result)
}

type Restocking interface{ Restock(n int) }

func unload(s Restocking, n int) { s.Restock(n); fmt.Println("unload:", n) }

type Counting interface {
	Name() string
	Count() int
}

func report(a, b Counting) {
	fmt.Printf("report: %s %d, %s %d\n", a.Name(), a.Count(), b.Name(), b.Count())
}

type PartnerStock struct { // names no interface: the right methods are enough
	name  string
	items int
}

func (p *PartnerStock) Name() string { return p.name }
func (p *PartnerStock) Count() int   { return p.items }
func (p *PartnerStock) Reserve(n int) bool {
	ok := n <= p.items
	if ok {
		p.items -= n
	}
	return ok
}

type LocalStock struct{ PartnerStock } // embedding: the same abilities and one more
func (l *LocalStock) Restock(n int)    { l.items += n }

func main() {
	local, partner := &LocalStock{PartnerStock{"local", 2}}, &PartnerStock{"partner", 5}
	checkout(local, 2)
	checkout(local, 1)
	unload(local, 10)
	checkout(partner, 1)
	report(local, partner) // unload(partner, 1) does not compile
}
```

```js
class PartnerStock {
  constructor(name, items) { this.name = name; this.items = items; }
  count() { return this.items; }
  reserve(n) {
    if (n > this.items) return false;
    this.items -= n;
    return true;
  }
}
class LocalStock extends PartnerStock {
  restock(n) { this.items += n; }
}

// JavaScript has no interfaces. Taking only the needed members shows the need in the signature.
function checkout(stock, n) { // needs: name, reserve
  console.log(`checkout ${stock.name}: ${n} ${stock.reserve(n) ? 'reserved' : 'refused'}`);
}
function unload(stock, n) { // needs: restock
  if (typeof stock.restock !== 'function') throw new TypeError('this stock cannot be restocked');
  stock.restock(n);
  console.log('unload:', n);
}
function report(stocks) { // needs: name, count
  console.log('report:', stocks.map(s => `${s.name} ${s.count()}`).join(', '));
}

const local = new LocalStock('local', 2);
const partner = new PartnerStock('partner', 5);
checkout(local, 2);
checkout(local, 1);
unload(local, 10);
checkout(partner, 1);
report([local, partner]);
// unload(partner, 1) fails only when this line runs
```

```output
checkout local: 2 reserved
checkout local: 1 refused
unload: 10
checkout partner: 1 reserved
report: local 10, partner 4
```

**What differs between the languages.** In Java and C++ the class must name its interfaces, so you cannot add a small interface to a library class that you do not own. In Go and with Python's `Protocol` a class fits when its methods fit. A caller can therefore define its own small interface later, without touching the class. JavaScript finds a missing method only at run time. TypeScript adds the check of Go. In C++, both roles have the base `Named`. The word `virtual` before it makes sure that a stock contains this base once, not twice.

## What goes wrong
- **One interface per method.** Callers then need long lists of types, and nobody finds anything. Fix: cut along callers. If two methods are always used together, keep them together.
- **One interface per class.** `StockImpl` with an `IStock` that copies all its public methods is still a wide interface. The number of interfaces says nothing. Ask what each caller sees.
- **Asking for a role and casting to another.** `if (stock instanceof LocalStock)` inside the checkout brings the hidden dependency back. Fix: take the second role as a parameter.
- **Splitting something that must be one step.** If callers check `count` and then call `reserve`, another thread can come between the two calls. Keep one `reserve` that checks and changes together. See [[race-condition]].

| Choose | When |
|---|---|
| Split now | A class must throw or do nothing in a method, or callers use clearly different parts |
| Leave it | All callers use nearly all methods, or there is one caller |

## One level deeper
**Go** lives by this rule. `io.Reader` and `io.Writer` have one method each, and files, sockets, buffers and gzip streams all fit. Larger roles are combined from them: `io.ReadWriter` is only the two together.

**Java** chose the other way for collections. `List.of(1, 2).add(3)` compiles and throws `UnsupportedOperationException`. The designers accepted "optional operations", because an interface for each mix of abilities (fixed size, read-only, append-only) would have produced too many types. So the rule has a price, and a large library may decide against it on purpose.

**Small interfaces get lost in wrappers.** This is the subtle point. In Go, an `http.ResponseWriter` may also be an `http.Flusher`. Code finds out with a check at run time. If a logging wrapper holds the writer and offers only the three basic methods, the check fails and streaming stops working, although the real object can flush. Go 1.20 added `http.ResponseController`, which looks through wrappers that have an `Unwrap` method. The same happens to a Java [[decorator-pattern]]: it hides each role that it does not implement itself.

**Cost.** In C++, each additional base class with virtual functions usually adds one more hidden pointer to every object, 8 bytes on a 64-bit machine. See [[vtable]]. In Java the interfaces belong to the class, so objects do not grow.

The next step is to ask who should own the small interface. The answer, the caller's side, is [[dependency-inversion]].

## Check yourself
? What does interface segregation say, in one sentence?
! No caller should be forced to depend on methods that it does not use. So interfaces are cut by the needs of the callers.

? How is it different from single responsibility?
! Single responsibility is about the class: does it have one reason to change? Interface segregation is about what callers see. One class with one job can still offer two interfaces to two kinds of callers.

? A class implements `restock` with "throw not supported". Which two rules are involved?
! Liskov substitution is broken, because the object does not keep the promise of its type. The cause is often a wide interface. Split it, and the class no longer has to make the promise.

? After you add a logging wrapper around a response object, live updates arrive in one block at the end. Why?
! The server code asks at run time whether the object can flush. The wrapper does not offer that ability, so the data stays in the buffer. Let the wrapper pass the ability on, or give access to the wrapped object.
