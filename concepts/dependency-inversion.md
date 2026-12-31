short: Business rules should not depend on technical details. Both depend on an interface that the business side owns, and the finished detail is passed in from outside. So you can swap or fake the detail without touching the rule.
lessons: lld-patterns/2, lld-patterns/16, java/15
---
## In plain words
A lamp does not know the power station. It has a plug, and the wall has a socket. Both follow the same standard. Behind the socket there may be a power station, a solar panel or a test bench. The lamp works with each of them, and nobody opens the lamp to change the source.

**Dependency inversion** is the rule for such a socket in code: important rules and technical details both depend on an interface, and the interface is written for the needs of the rules. **Dependency injection** is the act of plugging in: an object receives its helpers from outside and does not create them itself.

## Why it exists
Take a rule of a shop: "when fewer than 10 pieces are left, order more". The first version creates a fax client inside the rule and calls it. Now the rule depends on the fax code, and that has consequences:

- You cannot test the rule without sending a fax.
- When the supplier moves to a web service, you must edit the file that holds the business rule.

The rule may live for ten years, the fax client for two. Changes should flow from the stable part to the unstable part, not back.

## How it works
Two arrows are easy to confuse. The **call** goes from the rule to the fax at run time. The **source dependency** says which file must know the name of the other. Without an interface both arrows point the same way. With an interface that belongs to the rule, the second one turns around for the detail. This is the inversion.

```graph
node Main 0 1
node LowStockRule 1.5 0
node Ordering 3 0
node FaxOrdering 3 1
node FaxMachine 3 2 store
Main -> LowStockRule: creates
Main -> FaxOrdering: creates
Main -> FaxMachine: creates
LowStockRule -> Ordering: uses
FaxOrdering --> Ordering: implements
FaxOrdering -> FaxMachine: calls
```

1. The rule says what it needs, in its own words: `order(item, quantity)`. This interface, `Ordering`, lies in the package of the rule. An interface that one side defines for its need is often called a **port**.
2. A small class, `FaxOrdering`, implements the port and translates the call for the technical library. This is an adapter, see [[decorator-pattern]].
3. The rule receives an `Ordering` in its constructor. It never names a concrete class.
4. One place at the start of the program, usually `main`, creates the concrete objects and connects them. It is called the **composition root**. It is the only code that knows everything.

**Who owns the interface** decides whether anything was inverted. If the interface has the method `sendFax(number, pages)`, the rule still depends on fax, only through one more file. The port should be small and shaped by its caller. That is [[interface-segregation]] applied to this border. When the port is right, a new detail is a new class and no edit of the rule, which is [[open-closed]].

## Worked example
The rule: below 10 pieces, order up to 20. The stock is tea 3, rice 10, salt 0.

| Item | Left | Below 10? | Call on the port |
|---|---|---|---|
| tea | 3 | yes | order(tea, 17) |
| rice | 10 | no | none |
| salt | 0 | yes | order(salt, 20) |

A test with a fake port compares two calls. It also covers the border case: exactly 10 does not order.

Suppose the project has 40 such tests. With a real test server at 250 ms per test, they need 40 x 250 ms = 10 seconds. With a fake in memory at 1 ms, they need 0.04 seconds. You can run the second kind after each save.

Now the supplier changes from fax to a web service:

| File | Detail created in the rule | Detail behind a port |
|---|---|---|
| LowStockRule | edit, test again | no change |
| Tests of the rule | edit | no change |
| Adapter | does not exist | one new class |
| main | no change | one line |

## In code
The same rule runs twice: once with the fax adapter, once with a fake that only records. `FaxMachine` plays the part of a vendor library, and it prints in place of sending.

```python
from typing import Protocol

class Ordering(Protocol):                      # the port: owned by the rule, in its words
    def order(self, item: str, quantity: int) -> None: ...

class LowStockRule:
    def __init__(self, ordering: Ordering):    # injected, never created here
        self.ordering = ordering
    def check(self, stock):
        for item, left in stock:
            if left < 10:
                self.ordering.order(item, 20 - left)

class FaxMachine:                              # the detail, with its own vocabulary
    def transmit(self, number, text):
        print(f"fax {number}: {text}")

class FaxOrdering:                             # the adapter knows both sides
    def __init__(self, machine, number):
        self.machine, self.number = machine, number
    def order(self, item, quantity):
        self.machine.transmit(self.number, f"please send {quantity} x {item}")

class RecordingOrdering:                       # the fake for tests
    def __init__(self):
        self.calls = []
    def order(self, item, quantity):
        self.calls.append(f"{item} {quantity}")

stock = [("tea", 3), ("rice", 10), ("salt", 0)]
LowStockRule(FaxOrdering(FaxMachine(), 100)).check(stock)
fake = RecordingOrdering()
LowStockRule(fake).check(stock)
print("recorded:", ", ".join(fake.calls))
```

```java
import java.util.*;

public class Main {
    interface Ordering { void order(String item, int quantity); }  // the port: owned by the rule
    record Level(String item, int left) {}

    static class LowStockRule {
        private final Ordering ordering;
        LowStockRule(Ordering ordering) { this.ordering = ordering; } // injected, not created here
        void check(List<Level> stock) {
            for (Level l : stock)
                if (l.left() < 10) ordering.order(l.item(), 20 - l.left());
        }
    }

    static class FaxMachine {                              // the detail, with its own vocabulary
        void transmit(int number, String text) {
            System.out.println("fax " + number + ": " + text);
        }
    }
    record FaxOrdering(FaxMachine machine, int number) implements Ordering { // adapter
        public void order(String item, int quantity) {
            machine.transmit(number, "please send " + quantity + " x " + item);
        }
    }

    public static void main(String[] args) {                   // the composition root
        var stock = List.of(new Level("tea", 3), new Level("rice", 10), new Level("salt", 0));
        new LowStockRule(new FaxOrdering(new FaxMachine(), 100)).check(stock);

        var calls = new ArrayList<String>();                   // one method: a lambda is the fake
        new LowStockRule((item, quantity) -> calls.add(item + " " + quantity)).check(stock);
        System.out.println("recorded: " + String.join(", ", calls));
    }
}
```

```cpp
#include <iostream>
#include <string>
#include <utility>
#include <vector>

struct Ordering {                                  // the port: owned by the rule, in its words
    virtual ~Ordering() = default;
    virtual void order(const std::string& item, int quantity) = 0;
};
using Stock = std::vector<std::pair<std::string, int>>;

class LowStockRule {
    Ordering& ordering;                            // borrowed: main must keep it alive
public:
    explicit LowStockRule(Ordering& o) : ordering(o) {}
    void check(const Stock& stock) {
        for (const auto& [item, left] : stock)
            if (left < 10) ordering.order(item, 20 - left);
    }
};

struct FaxMachine {                                // the detail, with its own vocabulary
    void transmit(int number, const std::string& text) {
        std::cout << "fax " << number << ": " << text << "\n";
    }
};
class FaxOrdering : public Ordering {              // the adapter knows both sides
    FaxMachine& machine;
    int number;
public:
    FaxOrdering(FaxMachine& m, int n) : machine(m), number(n) {}
    void order(const std::string& item, int quantity) override {
        machine.transmit(number, "please send " + std::to_string(quantity) + " x " + item);
    }
};
struct RecordingOrdering : Ordering {              // the fake for tests
    std::string calls;
    void order(const std::string& item, int quantity) override {
        calls += (calls.empty() ? "" : ", ") + item + " " + std::to_string(quantity);
    }
};

int main() {                                       // the composition root
    const Stock stock{{"tea", 3}, {"rice", 10}, {"salt", 0}};
    FaxMachine machine;
    FaxOrdering fax(machine, 100);
    LowStockRule(fax).check(stock);
    RecordingOrdering fake;
    LowStockRule(fake).check(stock);
    std::cout << "recorded: " << fake.calls << "\n";
}
```

```go
package main

import (
	"fmt"
	"strings"
)

type Ordering interface { // the port: owned by the rule, in its words
	Order(item string, quantity int)
}
type Level struct {
	item string
	left int
}

type LowStockRule struct{ ordering Ordering } // injected, never created here

func (r LowStockRule) Check(stock []Level) {
	for _, l := range stock {
		if l.left < 10 {
			r.ordering.Order(l.item, 20-l.left)
		}
	}
}

type FaxMachine struct{} // the detail, with its own vocabulary

func (FaxMachine) Transmit(number int, text string) { fmt.Printf("fax %d: %s\n", number, text) }

type FaxOrdering struct { // the adapter knows both sides
	machine FaxMachine
	number  int
}

func (f FaxOrdering) Order(item string, quantity int) {
	f.machine.Transmit(f.number, fmt.Sprintf("please send %d x %s", quantity, item))
}

type RecordingOrdering struct{ calls []string } // the fake for tests

func (r *RecordingOrdering) Order(item string, quantity int) {
	r.calls = append(r.calls, fmt.Sprintf("%s %d", item, quantity))
}

func main() { // the composition root
	stock := []Level{{"tea", 3}, {"rice", 10}, {"salt", 0}}
	LowStockRule{FaxOrdering{FaxMachine{}, 100}}.Check(stock)
	fake := &RecordingOrdering{}
	LowStockRule{fake}.Check(stock)
	fmt.Println("recorded:", strings.Join(fake.calls, ", "))
}
```

```js
// The port has no type in JavaScript, so it is written down as a comment:
// ordering = { order(item, quantity) }
class LowStockRule {
  constructor(ordering) { this.ordering = ordering; } // injected, never created here
  check(stock) {
    for (const [item, left] of stock) {
      if (left < 10) this.ordering.order(item, 20 - left);
    }
  }
}

class FaxMachine { // the detail, with its own vocabulary
  transmit(number, text) { console.log(`fax ${number}: ${text}`); }
}
class FaxOrdering { // the adapter knows both sides
  constructor(machine, number) { this.machine = machine; this.number = number; }
  order(item, quantity) {
    this.machine.transmit(this.number, `please send ${quantity} x ${item}`);
  }
}

// The composition root
const stock = [['tea', 3], ['rice', 10], ['salt', 0]];
new LowStockRule(new FaxOrdering(new FaxMachine(), 100)).check(stock);

const calls = []; // the fake for tests
new LowStockRule({ order: (item, quantity) => calls.push(`${item} ${quantity}`) }).check(stock);
console.log('recorded:', calls.join(', '));
```

```output
fax 100: please send 17 x tea
fax 100: please send 20 x salt
recorded: tea 17, salt 20
```

**What differs between the languages.** In Java a port with one method accepts a lambda, so the fake needs no class. In Go the adapter does not name the port, so it needs no import of the rule's package for that. C++ asks one more question: who owns the injected object? A reference means "borrowed", and the object must live longer than the rule. Take a `std::unique_ptr` if the rule should own it, see [[smart-pointer]].

## What goes wrong
- **The interface copies the vendor.** Methods such as `sendFax` or an exception type of the database driver appear in the port. Then a change of vendor still changes the rule. Fix: name the port after the need, and translate errors in the adapter.
- **An interface for everything.** A price formula with one implementation gets an interface, a class and a mock. Readers open three files for one line. Invert at the borders only: network, database, clock, random numbers, files.
- **The container is called everywhere.** `container.get(Ordering.class)` inside the rule hides what the rule needs. This is a **service locator**. Ask in the constructor.
- **Too many constructor parameters.** Nine injected objects show that the class does too much. Do not hide them with field injection. Split the class.

| Term | Meaning |
|---|---|
| Dependency inversion | A design rule about which side knows which |
| Dependency injection | A technique: pass the helper in |
| Inversion of control | The wider idea: a framework calls your code |
| Container | A tool that creates and connects the objects, see [[dependency-container]] |

## One level deeper
The rule does not need classes.

- **The Linux kernel** defines `struct file_operations`, a table of function pointers such as `read` and `write`. A driver fills the table and registers it. The core of the kernel calls the driver, but its source does not name it.
- **PostgreSQL** does the same for storage. A table access method hands the core a `TableAmRoutine` struct with callbacks. The core defines the struct, an extension fills it.
- **JDBC** puts the interfaces (`java.sql.Connection`) into the Java platform. Each database vendor writes the driver. Your code compiles without the driver, which must only be present at run time.

**What a fake cannot tell you.** A fake accepts everything. The real supplier has a limit of 50 pieces per order, times out, or receives a call twice. So keep a few tests against the real detail, and run one shared set of contract tests against the fake and the adapter.

**The hard part is hidden behaviour.** An interface shows names and types, but not cost or failure. A local call takes nanoseconds and does not get lost. A network call takes milliseconds and may succeed without an answer. If the port looks like a local list, the rule will call it in a loop. A good port makes this visible, for example with one method for many items and with an explicit result for "unknown".

**Cost at run time.** The extra call often goes through a table of function pointers, see [[vtable]]. That costs a few nanoseconds at most, which is nothing next to a database call.

## Check yourself
? What is the difference between dependency inversion and dependency injection?
! Inversion is a design rule: rules and details depend on an interface owned by the rules. Injection is a technique: the object gets its helpers from outside. You can inject a concrete MySQL class, and then you have injection without inversion.

? What exactly is inverted?
! The source dependency. At run time the rule still calls the detail. But the file of the detail now names the interface of the rule, and the rule does not name the detail.

? Is `new` forbidden in a business class?
! No. Values, lists and small helpers are fine. It is a problem for things outside the program, such as a database or a clock, because then you can neither replace nor test them.

? All unit tests are green, but production fails with "order too large" from the supplier. What was missing?
! The fake accepted a quantity that the real supplier rejects. Add a contract test that runs against the adapter and a test system, and let the fake follow the same limit.
