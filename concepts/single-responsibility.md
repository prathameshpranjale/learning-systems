short: The single responsibility principle says that a class should have one reason to change. Code that changes for different groups of people goes into different classes, so one request cannot break another.
lessons: lld-patterns/1, lld-patterns/16, lld-patterns/8
---
## In plain words
Two families share one kitchen notebook. One family changes "a cup" to mean 300 ml, because they bought bigger cups. The next cake of the other family fails. Nobody made a mistake in their own recipe. The problem is that one page served two families.

The **single responsibility principle** (SRP) says: a class should have only one reason to change. A "reason" is a person or a group that asks for changes, such as the finance team. If two groups can ask for changes in the same class, split it.

## Why it exists
Most code is correct on the day it is written. It breaks later, when somebody changes it. So the question is not "how much does this class do?" but "who can force me to edit it?"

A class that serves several groups has three costs:

- **Surprise.** A change for one group alters the result of another group. The person who made the change does not know that the other group exists.
- **Waiting.** Two teams edit one file. They get merge conflicts, and they must release together.
- **Heavy tests.** To test a small price rule you must also create a database connection, because the same class saves data.

Robert C. Martin made the rule popular. In 2014 he wrote about it again: "This principle is about people." He also points to a paper by David Parnas from 1972, which says that each module should hide one decision that is likely to change.

## How it works
Take a parcel company. One class `Shipment` has a method `roundedKg()`. Two other methods use it: `price()` for finance, and `vanLoad()` for the warehouse.

```graph
node Finance 0 0 user
node Warehouse 2 0 user
node Shipment 1 1
node roundedKg 1 2
Finance -> Shipment: price rules
Warehouse -> Shipment: safety rules
Shipment -> roundedKg: both use it
```

The two groups never meet, but their rules do, in `roundedKg()`. After the split, each group has its own path:

```graph
node Finance 0 0 user
node Warehouse 2 0 user
node BillingRule 0 1
node LoadRule 2 1
node Parcel data 1 2 store
Finance -> BillingRule: asks change
Warehouse -> LoadRule: asks change
BillingRule -> Parcel data: reads grams
LoadRule -> Parcel data: reads grams
```

### How to find the split
1. Write down who asks for changes to this class. Use roles, not names: finance, warehouse, the design team, the database team.
2. Mark each method with the role that owns it.
3. Look at the private helpers. A helper that is used by two roles is the dangerous place.
4. Move the methods of each role into a class of its own. The shared **facts** (grams) stay in one simple data class. The **decisions** (how to round) move with their owner.
5. If callers liked the single entry point, keep a thin class that only passes calls on.

## Worked example
Three parcels weigh 1,200 g, 3,400 g and 6,100 g. The real total is 10.7 kg. A small van may carry 15 kg. One rounded kilogram costs 100 cents.

At first both groups round each parcel up to a full kilogram. Then finance asks for a new rule: round up to the next 5 kg.

| | 1,200 g | 3,400 g | 6,100 g | Sum |
|---|---|---|---|---|
| Rounded to 1 kg | 2 | 4 | 7 | 13 |
| Rounded to 5 kg | 5 | 5 | 10 | 20 |

| Situation | Price | Van load | Van |
|---|---|---|---|
| Before the change | 1300 | 13 of 15 | ok |
| Changed in the shared helper | 2000 | 20 of 15 | too heavy |
| Changed after the split | 2000 | 13 of 15 | ok |

In the second row the price is what finance wanted. The van is refused, although not one gram was added. The tests of finance are green, so the error appears the next morning in the warehouse.

## In code
First the class with the shared helper, before and after the request of finance. Then the split version with the same request.

```python
GRAMS = [1200, 3400, 6100]
LIMIT_KG = 15

def round_up(grams, step_kg):            # pure arithmetic, no business decision
    step = step_kg * 1000
    return (grams + step - 1) // step * step_kg

def show(title, price, load):
    state = "ok" if load <= LIMIT_KG else "too heavy"
    print(f"{title}: price {price}, load {load} of {LIMIT_KG}, {state}")

class Shipment:                          # two owners, one helper
    def __init__(self, grams, step_kg):
        self.grams, self.step_kg = grams, step_kg
    def rounded_kg(self):
        return sum(round_up(g, self.step_kg) for g in self.grams)
    def price(self):                     # finance
        return self.rounded_kg() * 100
    def van_load(self):                  # warehouse
        return self.rounded_kg()

class BillingRule:                       # only finance changes this
    STEP_KG = 5
    def price(self, grams):
        return sum(round_up(g, self.STEP_KG) for g in grams) * 100

class LoadRule:                          # only the warehouse changes this
    STEP_KG = 1
    def van_load(self, grams):
        return sum(round_up(g, self.STEP_KG) for g in grams)

old, new = Shipment(GRAMS, 1), Shipment(GRAMS, 5)
show("before", old.price(), old.van_load())
show("shared", new.price(), new.van_load())
show("split", BillingRule().price(GRAMS), LoadRule().van_load(GRAMS))
```

```java
public class Main {
    static final int[] GRAMS = {1200, 3400, 6100};
    static final int LIMIT_KG = 15;

    static int roundUp(int[] grams, int stepKg) {      // pure arithmetic, no business decision
        int step = stepKg * 1000, sum = 0;
        for (int g : grams) sum += (g + step - 1) / step * stepKg;
        return sum;
    }

    record Shipment(int[] grams, int stepKg) {         // two owners, one helper
        private int roundedKg() { return roundUp(grams, stepKg); }
        int price() { return roundedKg() * 100; }      // finance
        int vanLoad() { return roundedKg(); }          // warehouse
    }

    static class BillingRule {                         // only finance changes this
        static final int STEP_KG = 5;
        int price(int[] grams) { return roundUp(grams, STEP_KG) * 100; }
    }
    static class LoadRule {                            // only the warehouse changes this
        static final int STEP_KG = 1;
        int vanLoad(int[] grams) { return roundUp(grams, STEP_KG); }
    }

    static void show(String title, int price, int load) {
        String state = load <= LIMIT_KG ? "ok" : "too heavy";
        System.out.printf("%s: price %d, load %d of %d, %s%n", title, price, load, LIMIT_KG, state);
    }

    public static void main(String[] args) {
        var before = new Shipment(GRAMS, 1);
        var after = new Shipment(GRAMS, 5);
        show("before", before.price(), before.vanLoad());
        show("shared", after.price(), after.vanLoad());
        show("split", new BillingRule().price(GRAMS), new LoadRule().vanLoad(GRAMS));
    }
}
```

```cpp
#include <iostream>
#include <string>
#include <utility>
#include <vector>

using Grams = std::vector<int>;
constexpr int LIMIT_KG = 15;

int round_up(const Grams& grams, int step_kg) {    // pure arithmetic, no business decision
    int step = step_kg * 1000, sum = 0;
    for (int g : grams) sum += (g + step - 1) / step * step_kg;
    return sum;
}

class Shipment {                                   // two owners, one helper
    Grams grams;
    int step_kg;
    int rounded_kg() const { return round_up(grams, step_kg); }
public:
    Shipment(Grams g, int step) : grams(std::move(g)), step_kg(step) {}
    int price() const { return rounded_kg() * 100; }   // finance
    int van_load() const { return rounded_kg(); }      // warehouse
};

struct BillingRule {                               // only finance changes this
    static constexpr int STEP_KG = 5;
    int price(const Grams& grams) const { return round_up(grams, STEP_KG) * 100; }
};
struct LoadRule {                                  // only the warehouse changes this
    static constexpr int STEP_KG = 1;
    int van_load(const Grams& grams) const { return round_up(grams, STEP_KG); }
};

void show(const std::string& title, int price, int load) {
    std::cout << title << ": price " << price << ", load " << load << " of " << LIMIT_KG
              << ", " << (load <= LIMIT_KG ? "ok" : "too heavy") << "\n";
}

int main() {
    const Grams grams{1200, 3400, 6100};
    Shipment before(grams, 1), after(grams, 5);
    show("before", before.price(), before.van_load());
    show("shared", after.price(), after.van_load());
    show("split", BillingRule{}.price(grams), LoadRule{}.van_load(grams));
}
```

```go
package main

import "fmt"

const limitKg = 15

func roundUp(grams []int, stepKg int) int { // pure arithmetic, no business decision
	step, sum := stepKg*1000, 0
	for _, g := range grams {
		sum += (g + step - 1) / step * stepKg
	}
	return sum
}

type Shipment struct { // two owners, one helper
	grams  []int
	stepKg int
}

func (s Shipment) roundedKg() int { return roundUp(s.grams, s.stepKg) }
func (s Shipment) Price() int     { return s.roundedKg() * 100 } // finance
func (s Shipment) VanLoad() int   { return s.roundedKg() }       // warehouse

const billingStepKg = 5 // only finance changes this
const loadStepKg = 1    // only the warehouse changes this

type BillingRule struct{}
type LoadRule struct{}

func (BillingRule) Price(grams []int) int { return roundUp(grams, billingStepKg) * 100 }
func (LoadRule) VanLoad(grams []int) int  { return roundUp(grams, loadStepKg) }

func show(title string, price, load int) {
	state := "ok"
	if load > limitKg {
		state = "too heavy"
	}
	fmt.Printf("%s: price %d, load %d of %d, %s\n", title, price, load, limitKg, state)
}

func main() {
	grams := []int{1200, 3400, 6100}
	before, after := Shipment{grams, 1}, Shipment{grams, 5}
	show("before", before.Price(), before.VanLoad())
	show("shared", after.Price(), after.VanLoad())
	show("split", BillingRule{}.Price(grams), LoadRule{}.VanLoad(grams))
}
```

```js
const GRAMS = [1200, 3400, 6100];
const LIMIT_KG = 15;

// pure arithmetic, no business decision
const roundUp = (grams, stepKg) =>
  grams.reduce((sum, g) => sum + Math.ceil(g / (stepKg * 1000)) * stepKg, 0);

class Shipment {                         // two owners, one helper
  constructor(grams, stepKg) { this.grams = grams; this.stepKg = stepKg; }
  #roundedKg() { return roundUp(this.grams, this.stepKg); }
  price() { return this.#roundedKg() * 100; }   // finance
  vanLoad() { return this.#roundedKg(); }       // warehouse
}

class BillingRule {                      // only finance changes this
  static STEP_KG = 5;
  price(grams) { return roundUp(grams, BillingRule.STEP_KG) * 100; }
}
class LoadRule {                         // only the warehouse changes this
  static STEP_KG = 1;
  vanLoad(grams) { return roundUp(grams, LoadRule.STEP_KG); }
}

function show(title, price, load) {
  const state = load <= LIMIT_KG ? 'ok' : 'too heavy';
  console.log(`${title}: price ${price}, load ${load} of ${LIMIT_KG}, ${state}`);
}

const before = new Shipment(GRAMS, 1), after = new Shipment(GRAMS, 5);
show('before', before.price(), before.vanLoad());
show('shared', after.price(), after.vanLoad());
show('split', new BillingRule().price(GRAMS), new LoadRule().vanLoad(GRAMS));
```

```output
before: price 1300, load 13 of 15, ok
shared: price 2000, load 20 of 15, too heavy
split: price 2000, load 13 of 15, ok
```

**What differs between the languages.** The idea is the same everywhere, but the unit is not always a class. In Python, Go and JavaScript a module or package with a few functions is often the natural home of one responsibility. Java and C++ code more often uses a small class. Note that `roundUp` is still shared. It is arithmetic, and no group owns it. The *step* is the decision, and each group has its own.

## What goes wrong
- **"One class, one method."** People split `Price` into a calculator, a validator, a formatter and a manager that always change together. Now one request touches four files. Fix: things that change together stay together. This is high cohesion, see [[coupling]].
- **Merging code because it looks equal.** Two rules are the same today by accident. Someone removes the "duplicate", and the example above begins. Fix: ask who owns each copy. The advice "do not repeat yourself" is about knowledge, not about equal lines.
- **The class called Manager, Helper or Utils.** The name says nothing, so everything fits in. Fix: name classes after the decision that they own.
- **The logic is spread over callers.** After a split, every caller must know the right order of five new classes. Fix: keep one class whose job is only the order of the steps.

| Split now | Wait |
|---|---|
| Two groups already asked for changes in this file | You only imagine a second group |
| A test of a rule needs a database or a network | The class is short and easy to test |
| One change broke something unrelated | Methods share the same data and the same owner |

## One level deeper
**It works at every size.** For functions, the rule separates calculating from doing: one function works out the result, another one saves it. For packages, Martin calls it the common closure principle: classes that change together belong in one package. For services, it asks which team owns the [[service-boundary]]. A shared database table between two teams is the same trap as `roundedKg()`, only bigger.

**Your repository knows the answer.** You do not have to guess who changes what. Look at the history of the file:

```bash
git log --since="1 year ago" --format="%an: %s" -- src/Shipment.java
```

If the messages speak about invoices, van safety and page layout, the class has three owners. A second signal is two files that appear in the same commits again and again. They may belong together.

**The split has a price.** You get more files and more names, and the reader must jump. The parts also need a connection: often small interfaces, so [[polymorphism]] and [[dependency-inversion]] come next. A good answer says which change you expect. A very good one also says which split you did *not* make, and why.

The rule is also the base for the [[open-closed]] principle. You can only extend a behaviour without editing the rest when that behaviour already has a place of its own.

## Check yourself
? What is a "reason to change"?
! A person or group that can ask for a change, with its own goals. Finance is one reason and the warehouse is another. It does not mean that the class may have only one method.

? A class reads a CSV file, checks each row and writes it to a database. Is that three responsibilities?
! It depends on who changes them. The file format may change with a supplier, the checks with the business, and the table with your own team. Then split it into three parts and one short function that calls them in order. For a script that runs once, leave it as it is.

? Finance changes a rounding rule. Its tests pass. The next day the warehouse reports wrong van loads. What is the cause, and what is the fix?
! Both groups use the same helper. Give each group its own rule, and share only the raw weights and the plain arithmetic. Add a test for the warehouse rule, because its absence let the error through.

? Two services contain the same ten lines of validation. Should you move them into a shared library?
! Only if both must always change together, for example because a law defines the rule. If each service may change its rule alone, the library ties them together, and ten repeated lines are cheaper.
