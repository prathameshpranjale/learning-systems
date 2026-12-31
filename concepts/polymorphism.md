short: An interface names what an object can do. Polymorphism means that one call through this interface runs different code for each type of object. The caller does not change when a new type appears.
lessons: lld-patterns/0, lld-patterns/15
---
## In plain words
Every wall socket in your home has the same shape. A lamp, a phone charger and a kettle all fit. The socket does not know what you plug in, and it does not need to. Each device does something different with the same electricity.

In code, the shape of the socket is an **interface**: a list of methods without saying how they work. **Polymorphism** ("many forms") means that a call through this interface runs the method of the object that is really there. The choice happens while the program runs.

## Why it exists
Imagine a shop that asks three carriers for a price. Without polymorphism, the code must ask for the type first:

`if type is bike ... else if type is truck ... else if type is drone ...`

One such chain is fine. But the shop also prints labels, estimates the arrival and tracks parcels. Each of these functions gets its own chain. A fourth carrier means that you search for all of them. If you forget one, the program still runs and gives a wrong answer.

C programmers solve this with a table of function pointers. Java, C++ and Go build such a table for you, and the compiler checks that no method is missing.

The second reason is **encapsulation**: an object keeps its data private and protects the rules about it. Callers of an interface see only methods, so the truck can change how it stores its fuel price.

## How it works
```graph
node Shop code 1 0 user
node Carrier 1 1
node Bike 0 2
node Truck 1 2
node Drone 2 2
Shop code -> Carrier: cost()
Bike --> Carrier: implements
Truck --> Carrier: implements
Drone --> Carrier: implements
```

Two types are involved in every call, and most confusion comes from mixing them up:

- The **static type** is the type of the variable, written in the source. The compiler knows it.
- The **dynamic type** is the type of the object that the variable points to. It is known only at run time.

### What happens at the call `c.cost(5, 4)`
1. The compiler looks at the static type `Carrier`. Does it have a method `cost` that takes two numbers? If not, the program does not compile.
2. At run time, the program follows `c` to the object.
3. The object leads to the information about its real class, for example `Truck`.
4. There the program finds the address of `Truck.cost` and jumps to it.

Steps 2 to 4 are called **dynamic dispatch**. In Java and C++ the usual tool is a table of method addresses for each class. The page about the [[vtable]] shows it in memory. In Go, the interface value itself holds two pointers: one to the type with its method table, one to the data. Python and JavaScript have no compiler that does step 1. They look up the name `cost` in the object and then in its class.

### Two words that sound alike
**Overriding** means that a subtype supplies its own version of a method. It is chosen by the dynamic type. **Overloading** means several methods with the same name and different parameters. It is chosen by the compiler, from the static types of the arguments. Java and C++ have it. Go, Python and JavaScript do not.

## Worked example
This Java fragment has all cases in four lines. Predict each result first.

```java
class Carrier { String kind = "carrier"; String id() { return "C"; } }
class Truck extends Carrier { String kind = "truck"; @Override String id() { return "T"; } }

static String label(Carrier c) { return "any"; }     // two overloads
static String label(Truck t)   { return "heavy"; }

Carrier c = new Truck();                             // static: Carrier, dynamic: Truck
```

| Expression | Chosen by | Result |
|---|---|---|
| `c.id()` | dynamic type, Truck | T |
| `label(c)` | static type, Carrier | any |
| `label((Truck) c)` | static type after the cast, Truck | heavy |
| `c.kind` | static type, Carrier | carrier |

Only the first row is polymorphism. Java never overrides fields, so the last row reads the field of `Carrier`.

## In code
The function `cheapest` knows only the interface. Prices are in cents. For 5 km and 4 kg the bike costs 300 + 5 × 50 = 550. For 30 km the truck wins with 900 + 30 × 20 + 4 × 5 = 1520.

```python
from typing import Protocol

class Carrier(Protocol):                 # for the type checker only
    name: str
    def cost(self, km: int, kg: int) -> int: ...

class Bike:                              # does not mention Carrier at all
    name = "bike"
    def cost(self, km, kg):
        return 300 + 50 * km

class Truck:
    name = "truck"
    def cost(self, km, kg):
        return 900 + 20 * km + 5 * kg

class Drone:
    name = "drone"
    def cost(self, km, kg):
        return 200 + 80 * km

def cheapest(carriers: list[Carrier], km: int, kg: int) -> Carrier:
    best = carriers[0]
    for c in carriers:                   # no question about the type
        if c.cost(km, kg) < best.cost(km, kg):
            best = c
    return best

fleet = [Truck(), Bike(), Drone()]
for c in fleet:
    print(c.name, c.cost(5, 4))
for km in (5, 30):
    print(f"{km} km: {cheapest(fleet, km, 4).name}")
```

```java
import java.util.List;

public class Main {
    interface Carrier {
        String name();
        int cost(int km, int kg);
    }

    record Bike(String name) implements Carrier {
        public int cost(int km, int kg) { return 300 + 50 * km; }
    }
    record Truck(String name) implements Carrier {
        public int cost(int km, int kg) { return 900 + 20 * km + 5 * kg; }
    }
    record Drone(String name) implements Carrier {
        public int cost(int km, int kg) { return 200 + 80 * km; }
    }

    static Carrier cheapest(List<Carrier> carriers, int km, int kg) {
        Carrier best = carriers.get(0);
        for (Carrier c : carriers)               // no question about the type
            if (c.cost(km, kg) < best.cost(km, kg)) best = c;
        return best;
    }

    public static void main(String[] args) {
        List<Carrier> fleet = List.of(new Truck("truck"), new Bike("bike"), new Drone("drone"));
        for (Carrier c : fleet) System.out.println(c.name() + " " + c.cost(5, 4));
        for (int km : new int[] {5, 30})
            System.out.println(km + " km: " + cheapest(fleet, km, 4).name());
    }
}
```

```cpp
#include <iostream>
#include <memory>
#include <string>
#include <vector>

struct Carrier {
    virtual ~Carrier() = default;                    // needed: deleted through a base pointer
    virtual std::string name() const = 0;            // = 0 means: every subtype must supply it
    virtual int cost(int km, int kg) const = 0;
};
struct Bike : Carrier {
    std::string name() const override { return "bike"; }
    int cost(int km, int) const override { return 300 + 50 * km; }
};
struct Truck : Carrier {
    std::string name() const override { return "truck"; }
    int cost(int km, int kg) const override { return 900 + 20 * km + 5 * kg; }
};
struct Drone : Carrier {
    std::string name() const override { return "drone"; }
    int cost(int km, int) const override { return 200 + 80 * km; }
};

using Fleet = std::vector<std::unique_ptr<Carrier>>; // pointers, because the sizes may differ

const Carrier& cheapest(const Fleet& fleet, int km, int kg) {
    const Carrier* best = fleet.front().get();
    for (const auto& c : fleet)                      // no question about the type
        if (c->cost(km, kg) < best->cost(km, kg)) best = c.get();
    return *best;
}

int main() {
    Fleet fleet;
    fleet.push_back(std::make_unique<Truck>());
    fleet.push_back(std::make_unique<Bike>());
    fleet.push_back(std::make_unique<Drone>());
    for (const auto& c : fleet) std::cout << c->name() << " " << c->cost(5, 4) << "\n";
    for (int km : {5, 30}) std::cout << km << " km: " << cheapest(fleet, km, 4).name() << "\n";
}
```

```go
package main

import "fmt"

type Carrier interface {
	Name() string
	Cost(km, kg int) int
}

type Bike struct{} // does not mention Carrier: having the methods is enough
type Truck struct{}
type Drone struct{}

func (Bike) Name() string  { return "bike" }
func (Truck) Name() string { return "truck" }
func (Drone) Name() string { return "drone" }

func (Bike) Cost(km, kg int) int  { return 300 + 50*km }
func (Truck) Cost(km, kg int) int { return 900 + 20*km + 5*kg }
func (Drone) Cost(km, kg int) int { return 200 + 80*km }

func cheapest(carriers []Carrier, km, kg int) Carrier {
	best := carriers[0]
	for _, c := range carriers { // no question about the type
		if c.Cost(km, kg) < best.Cost(km, kg) {
			best = c
		}
	}
	return best
}

func main() {
	fleet := []Carrier{Truck{}, Bike{}, Drone{}}
	for _, c := range fleet {
		fmt.Println(c.Name(), c.Cost(5, 4))
	}
	for _, km := range []int{5, 30} {
		fmt.Printf("%d km: %s\n", km, cheapest(fleet, km, 4).Name())
	}
}
```

```js
class Bike {
  name = 'bike';
  cost(km, kg) { return 300 + 50 * km; }
}
class Truck {
  name = 'truck';
  cost(km, kg) { return 900 + 20 * km + 5 * kg; }
}
class Drone {
  name = 'drone';
  cost(km, kg) { return 200 + 80 * km; }
}

function cheapest(carriers, km, kg) {
  let best = carriers[0];
  for (const c of carriers) {            // no question about the type
    if (c.cost(km, kg) < best.cost(km, kg)) best = c;
  }
  return best;
}

const fleet = [new Truck(), new Bike(), new Drone()];
for (const c of fleet) console.log(c.name, c.cost(5, 4));
for (const km of [5, 30]) console.log(`${km} km: ${cheapest(fleet, km, 4).name}`);
```

```output
truck 1020
bike 550
drone 600
5 km: bike
30 km: truck
```

**What differs between the languages.** Java and C++ classes must name the interface. In Go a type fits as soon as it has the methods, and the compiler checks it where you assign the value. In Python and JavaScript any object with the right method works, which is called **duck typing**. A missing method shows up only when that line runs. In C++ a method is polymorphic only if the base declares it `virtual`. Without that word, the static type decides.

## What goes wrong
- **Slicing in C++.** You write `Carrier c = truck;` with a base class that is not abstract. Only the base part is copied, and the truck behaviour is gone. Fix: use a reference, a pointer or a [[smart-pointer|smart pointer]].
- **No virtual destructor in C++.** Deleting a `Truck` through a `Carrier*` is then [[undefined-behaviour]]. Fix: give the base `virtual ~Carrier() = default;`.
- **An overload in place of an override.** In Java you write `equals(Truck other)`. This is a new method, and collections still call `equals(Object)`. Fix: always write `@Override`, and `override` in C++. The compiler then reports the mistake.
- **A nil pointer inside a Go interface.** A function returns a `*MyError` that is nil as an `error`. The test `err != nil` is true, because the interface holds a type as well as a value. Fix: return a plain `nil`.

| Choose | When |
|---|---|
| Interface with several types | New types will appear, and callers should not care |
| A simple `if` or `switch` | Two or three fixed cases in one place |
| A function as a parameter | The interface would have only one method |

## One level deeper
**What does it cost?** The jump through a table is small. The bigger loss is that the compiler cannot copy the method body into the caller, which is called inlining. The [[jit]] compiler of the JVM wins this back. It records which classes really arrive at each call. HotSpot remembers two classes per call site by default. If it saw only one or two, it can inline them behind a quick type check. With more classes it inlines only one that receives about 90% of the calls or more. If no class is that common, each call goes through the table.

**The kernel does it too.** Linux is written in C, without classes. Each open file has a pointer to a `struct file_operations`, a table of function pointers for reading, writing and more. This is why `read()` works for a disk file, a pipe and a [[socket]].

**There is more than one kind.** Dynamic dispatch is *subtype* polymorphism. [[generics|Generics]] and C++ templates are *parametric* polymorphism: one piece of source code for many types, checked by the compiler. For a C++ template the compiler makes a separate copy for each type. This needs no table, but all types must be known at compile time.

**The subtle point.** The compiler checks that the method exists. It cannot check that the method does what callers expect. A `cost` that returns -1 for "I do not deliver there" compiles well, and `cheapest` will always choose it. That promise is the subject of [[liskov]].

## Check yourself
? What is the difference between overloading and overriding?
! Overloading is several methods with one name and different parameters. The compiler chooses from the static types. Overriding is a new version of an inherited method in a subtype. The program chooses at run time from the real type of the object.

? Why does the list in C++ hold pointers and not `Carrier` objects?
! `Carrier` is abstract, so no such object can exist. Even with a normal base class, copying a `Truck` into a `Carrier` place would cut off the truck part. A pointer leaves the object whole, and all pointers have the same size.

? A teammate adds a class `Boat`. The shop never chooses it, and no error appears. Java, everything compiles. Where do you look?
! First, is a `Boat` object ever put into the list? The interface does not find classes by itself. Then compare its price for some real routes, because it may simply never be the cheapest. A wrong signature is unlikely: `Boat` must implement all methods of the interface, or it would not compile.

? When is an interface a bad idea?
! When there is one implementation, no test needs a second one, and nobody expects one. Then it is an extra file and an extra jump for the reader. You can add the interface later, when the second case really arrives.
