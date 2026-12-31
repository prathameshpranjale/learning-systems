short: A vtable is a table of function addresses, one table per class. Each object carries a hidden pointer to the table of its class, so a virtual call finds the right function while the program runs.
lessons: c-cpp/9, lld-patterns/0, java/1
---
## In plain words
Every hotel room has a phone with the same buttons: 1 for reception, 2 for food. You press 2 without knowing who will answer. Here it is the kitchen, in another hotel a pizza shop. Each hotel has one list that says where each button leads.

A **vtable** (virtual function table) is that list for a class. Button 2 is a **slot**, a fixed place in the table. The slot holds the address of a function. Each object has a hidden pointer to the list of its own class. So the caller needs only the slot number, and the object leads to the right function. This is called **dynamic dispatch**.

## Why it exists
[[polymorphism|Polymorphism]] means that one call works for many types. When the compiler translates `device->status()`, it often cannot know which class the object has. It may even come from a plugin that was written later.

You could store a type number in each object and write a `switch` in each function. Every new type then changes every `switch`.

You could store function pointers in each object, as some C programs do. But an object with 10 such functions would carry 10 × 8 = 80 bytes of [[pointer|pointers]], and all objects of a class would hold the same 80 bytes. The vtable shares them: one table per class, and one pointer of 8 bytes per object.

## How it works
The compiler builds the tables. The hidden pointer in the object is called the **vptr**.

```graph
node Thermometer object 0 0
node Thermometer table 1 0 store
node Thermometer status 2 0
node Device label 2 1
node Device object 0 2
node Device table 1 2 store
node Device status 2 2
Thermometer object -> Thermometer table: vptr
Thermometer table -> Thermometer status: slot 1
Thermometer table -> Device label: slot 0
Device object -> Device table: vptr
Device table -> Device label: slot 0
Device table -> Device status: slot 1
```

### Building the table
1. The base class gets a slot for each virtual function, in the order of declaration.
2. A derived class starts with the same slots in the same places.
3. If it overrides a function, its own address goes into that slot. If not, the inherited address stays.
4. New virtual functions get new slots at the end.

So the slot number is the same in all derived classes. This is the whole trick: the caller was compiled with only the base class in view, and it always reads, for example, slot 1.

### The call `d->status()`
1. Load the vptr from the object.
2. Load the address in slot 1 of that table.
3. Jump to it, and pass `d` as the hidden parameter `this`.

### When the vptr is set
Each constructor sets it. While the constructor of the base class runs, the vptr points to the table of the **base**. Then the constructor of the derived class sets it to its own table. So a virtual call inside a base constructor reaches the base version. This protects the derived members, which do not exist yet. Destructors go the other way: derived first, then base.

## Worked example
Three classes. `Device` declares `label` and `status`. `Thermometer` overrides `status`. `Door` overrides both. In real C++ the first two look like this:

```cpp
struct Device {
    int id;
    virtual std::string label() const { return "device " + std::to_string(id); }
    virtual std::string status() const { return "ok"; }
    virtual ~Device() = default;           // gets slots too, left out below
};
struct Thermometer : Device {
    int degrees;
    std::string status() const override { return std::to_string(degrees) + " degrees"; }
};
```

The compiler builds these tables:

| Class | Slot 0: label | Slot 1: status |
|---|---|---|
| Device | Device::label | Device::status |
| Thermometer | Device::label | Thermometer::status |
| Door | Door::label | Door::status |

Follow `d->status()` for a thermometer. The addresses are invented.

| Step | Read from | Result |
|---|---|---|
| Load the vptr | object at 0x5000 | table at 0x9100 |
| Load slot 1 | 0x9100 + 1 × 8 = 0x9108 | function at 0x4200 |
| Call | 0x4200 | runs `Thermometer::status` |

Now the memory. With GCC or Clang on a 64-bit system, one million thermometers, each with two 4-byte numbers, need 8 MB for data and 8 MB for the vptrs. The table exists once. A small object pays the most: here its size doubles.

## In code
This program builds the tables **by hand**, to show what a compiler does. It then "constructs" a thermometer in two steps, and calls the same slot after each step.

```python
def device_label(o): return f"device {o['id']}"
def device_status(o): return "ok"
def thermo_status(o): return f"{o['value']} degrees"
def door_label(o): return f"door {o['id']}"
def door_status(o): return "open" if o["value"] else "closed"

LABEL, STATUS = 0, 1                              # slot numbers, equal in all tables

DEVICE = [device_label, device_status]
THERMO = [DEVICE[LABEL], thermo_status]           # inherits slot 0, overrides slot 1
DOOR = [door_label, door_status]

def show(o):                                      # knows slots, but no classes
    table = o["vptr"]
    print(f"{table[LABEL](o)}: {table[STATUS](o)}")

show({"vptr": DEVICE, "id": 1, "value": 0})
show({"vptr": THERMO, "id": 2, "value": 21})
show({"vptr": DOOR, "id": 3, "value": 1})

print("construct a thermometer")
t = {"vptr": DEVICE, "id": 4, "value": 0}         # the base constructor runs
show(t)
t["vptr"], t["value"] = THERMO, 19                # the derived constructor runs
show(t)
```

```java
public class Main {
    interface Fn { String call(Obj o); }

    static class Obj {
        Fn[] vptr;
        final int id;
        int value;
        Obj(Fn[] vptr, int id, int value) { this.vptr = vptr; this.id = id; this.value = value; }
    }

    static final int LABEL = 0, STATUS = 1;           // slot numbers, equal in all tables

    static final Fn[] DEVICE = { o -> "device " + o.id, o -> "ok" };
    static final Fn[] THERMO = { DEVICE[LABEL], o -> o.value + " degrees" };  // inherits slot 0
    static final Fn[] DOOR = { o -> "door " + o.id, o -> o.value != 0 ? "open" : "closed" };

    static void show(Obj o) {                         // knows slots, but no classes
        System.out.println(o.vptr[LABEL].call(o) + ": " + o.vptr[STATUS].call(o));
    }

    public static void main(String[] args) {
        show(new Obj(DEVICE, 1, 0));
        show(new Obj(THERMO, 2, 21));
        show(new Obj(DOOR, 3, 1));

        System.out.println("construct a thermometer");
        var t = new Obj(DEVICE, 4, 0);                // the base constructor runs
        show(t);
        t.vptr = THERMO;                              // the derived constructor runs
        t.value = 19;
        show(t);
    }
}
```

```cpp
#include <iostream>
#include <string>

struct Obj;
using Fn = std::string (*)(const Obj&);
struct Table { Fn slot[2]; };
struct Obj { const Table* vptr; int id; int value; };

enum { LABEL, STATUS };                               // slot numbers, equal in all tables

std::string device_label(const Obj& o) { return "device " + std::to_string(o.id); }
std::string device_status(const Obj&) { return "ok"; }
std::string thermo_status(const Obj& o) { return std::to_string(o.value) + " degrees"; }
std::string door_label(const Obj& o) { return "door " + std::to_string(o.id); }
std::string door_status(const Obj& o) { return o.value ? "open" : "closed"; }

const Table DEVICE{{device_label, device_status}};
const Table THERMO{{device_label, thermo_status}};    // inherits slot 0, overrides slot 1
const Table DOOR{{door_label, door_status}};

void show(const Obj& o) {                             // knows slots, but no classes
    std::cout << o.vptr->slot[LABEL](o) << ": " << o.vptr->slot[STATUS](o) << "\n";
}

int main() {
    show({&DEVICE, 1, 0});
    show({&THERMO, 2, 21});
    show({&DOOR, 3, 1});

    std::cout << "construct a thermometer\n";
    Obj t{&DEVICE, 4, 0};                             // the base constructor runs
    show(t);
    t.vptr = &THERMO;                                 // the derived constructor runs
    t.value = 19;
    show(t);
}
```

```go
package main

import "fmt"

type obj struct {
	vptr  *table
	id    int
	value int
}

type table [2]func(o *obj) string

const (
	label  = 0 // slot numbers, equal in all tables
	status = 1
)

func deviceLabel(o *obj) string  { return fmt.Sprint("device ", o.id) }
func deviceStatus(o *obj) string { return "ok" }
func thermoStatus(o *obj) string { return fmt.Sprint(o.value, " degrees") }
func doorLabel(o *obj) string    { return fmt.Sprint("door ", o.id) }
func doorStatus(o *obj) string {
	if o.value != 0 {
		return "open"
	}
	return "closed"
}

func show(o *obj) { // knows slots, but no classes
	fmt.Printf("%s: %s\n", o.vptr[label](o), o.vptr[status](o))
}

func main() {
	device := &table{deviceLabel, deviceStatus}
	thermo := &table{device[label], thermoStatus} // inherits slot 0, overrides slot 1
	door := &table{doorLabel, doorStatus}

	show(&obj{device, 1, 0})
	show(&obj{thermo, 2, 21})
	show(&obj{door, 3, 1})

	fmt.Println("construct a thermometer")
	t := &obj{device, 4, 0} // the base constructor runs
	show(t)
	t.vptr, t.value = thermo, 19 // the derived constructor runs
	show(t)
}
```

```js
const LABEL = 0, STATUS = 1;                      // slot numbers, equal in all tables

const DEVICE = [(o) => `device ${o.id}`, () => 'ok'];
const THERMO = [DEVICE[LABEL], (o) => `${o.value} degrees`];   // inherits slot 0
const DOOR = [(o) => `door ${o.id}`, (o) => (o.value ? 'open' : 'closed')];

function show(o) {                                // knows slots, but no classes
  console.log(`${o.vptr[LABEL](o)}: ${o.vptr[STATUS](o)}`);
}

show({ vptr: DEVICE, id: 1, value: 0 });
show({ vptr: THERMO, id: 2, value: 21 });
show({ vptr: DOOR, id: 3, value: 1 });

console.log('construct a thermometer');
const t = { vptr: DEVICE, id: 4, value: 0 };      // the base constructor runs
show(t);
t.vptr = THERMO;                                  // the derived constructor runs
t.value = 19;
show(t);
```

```output
device 1: ok
device 2: 21 degrees
door 3: open
construct a thermometer
device 4: ok
device 4: 19 degrees
```

**What differs between the languages.** In real programs you write `virtual` in C++ and leave the tables to the compiler. In Java every instance method is virtual, except `private` ones. A `final` method cannot be overridden, so the JVM may call it directly. The JVM finds the table through the class pointer in the object header. Go puts the pointer in another place: an interface value is a pair of a table pointer and a data pointer, so the object itself carries nothing extra. Python and JavaScript look methods up **by name**, in the class and its parents, and use caches to make this fast.

Java also behaves differently in the constructor. A call from a base constructor reaches the **derived** version, whose fields still have their default values.

## What goes wrong
- **No virtual destructor.** `delete base_pointer;` on a derived object is [[undefined-behaviour]] if the destructor of the base is not virtual. Often only the base part is cleaned up, and the members of the derived class leak. Write `virtual ~Device() = default;`.
- **Slicing.** `void f(Device d)` takes a copy by value. The copy has only the base part, and the vptr of `Device`. Pass `const Device&`.
- **A function that does not override.** The base has `status() const`, and you write `status()`. That is a new function, and the slot keeps the old address. With `override`, the compiler reports the mistake.
- **A plugin crashes after an update.** Somebody inserted a virtual function in the middle of a base class. All later slots moved by one, but the old plugin still calls the old numbers. Rebuild everything, or never change a published interface.
- **"undefined reference to vtable for Device".** The [[compile-link|linker]] misses the table. Usually a declared virtual function has no body, or its source file is not part of the build.

| Choose | When |
|---|---|
| Virtual functions | The type is known only at run time: plugins, mixed lists |
| Templates | The type is known at compile time, and the call sits in a hot loop |
| `std::variant` with `std::visit` | The set of types is small and closed |

## One level deeper
**The real cost is the lost inlining.** The two loads are cheap if the data is in the cache. But the compiler cannot copy the body of an unknown function into the loop, so it also cannot simplify or vectorise it. The CPU must also predict the jump, see [[cpu-pipeline]]. One type in a loop is easy to predict, a random mix is not. Sorting the objects by type can help.

**Compilers remove virtual calls.** This is **devirtualisation**. If a class or function is `final`, or if the compiler can see where the object was created, it calls the function directly.

**The JVM guesses.** The [[jit|JIT compiler]] counts which classes appear at each call. If it saw only one or two, it can inline their methods behind a quick test of the class. With many common classes, it falls back to a real table call. A class can implement many interfaces, so an interface method has no single fixed slot. HotSpot uses a second structure for this, the *itable*.

**More than one base.** A C++ object with two polymorphic bases normally has two vptrs. A pointer to the second base points into the middle of the object. The table entry then leads to a small piece of code, a **thunk**, that corrects `this` and jumps on.

**The table also holds the type.** In the ABI that GCC and Clang use on Linux (the Itanium C++ ABI), the entry just before the first function points to type information. That is why `dynamic_cast` from a base to a derived class needs at least one virtual function in the base.

**It is a target for attacks.** An attacker who can overwrite a vptr in an object controls the next call. Checks such as `-fsanitize=cfi` in Clang test that the table fits the class.

## Check yourself
? How many vtables exist for 1,000 objects of one class?
! Normally one. Each of the 1,000 objects has its own vptr, and all point to the same table.

? A base constructor calls a virtual function. Which version runs in C++, and which in Java?
! In C++ the version of the base, because the vptr still points to the table of the base. In Java the version of the derived class, and its fields still have default values such as 0 or null.

? You replaced a virtual call in a hot loop by a template, and the loop became five times faster. Two saved loads cannot explain this. What can?
! Inlining. The compiler now sees the body, so it can remove repeated work and use vector instructions.

? A class with one `int` grows from 4 to 16 bytes after you add a virtual function. Why 16, and not 12?
! The vptr needs 8 bytes and the `int` needs 4. The size is rounded up to a multiple of 8, so that the vptr is aligned in every element of an array. See [[struct-padding]].
