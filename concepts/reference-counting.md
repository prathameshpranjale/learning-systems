short: Every object stores how many references point to it. When the number falls to 0, the object is freed at once. Groups of objects that point to each other never reach 0, so Python adds a second collector for them.
lessons: python/2, c-cpp/8, python/3
---
## In plain words
Picture a meeting room with a counter at the door. Each person who enters adds one. Each person who leaves subtracts one. The person who brings the counter to 0 turns off the light. Nobody has to walk through the building and look for empty rooms.

**Reference counting** does this with memory. Each object stores the number of references that point to it: names, list places, attributes of other objects. The runtime changes the number whenever a reference appears or disappears. At 0 nobody can reach the object any more, so its memory is freed immediately.

There is one weakness: two people who each wait for the other to leave first keep the light on for ever.

## Why it exists
A program creates objects all the time. Somebody must decide when their memory can be used again.

If the programmer decides, as with `malloc` and `free` in C, two mistakes are common. Free too early, and another part of the program still uses the memory. Free too late or never, and the program grows until it is stopped. See [[memory-bugs]].

In Python the decision is hard to make by hand, because one object can have many names (see [[python-names]]). A function that receives a list cannot know who else holds it. The count answers exactly this question: is anybody else still here?

The other common answer is a tracing collector, as in Java. It starts from time to time, follows all references, and frees what it did not reach. See [[garbage-collection]]. Counting has a different character: the work is spread over the whole program in tiny steps, and the moment of freeing is known.

## How it works
In CPython, the normal Python, every object begins with a header. It contains the count and a pointer to the type.

1. A new reference appears: a name, a place in a container, an argument. The count goes up by 1.
2. A reference disappears: `del x`, a new assignment to `x`, the end of a function, a removed list element. The count goes down by 1.
3. If the count is now 0, the object is destroyed on the spot.
4. Before its memory is returned, the object gives up its own references. Their counts go down too, and some of them may also reach 0. One `del` can therefore free a whole tree.

```graph
node name order 0 0 user
node name customer 0 1 user
node order count 1 1 0
node item count 1 2 0
node customer count 2 2 1
name order -> order count 1
order count 1 -> item count 1
order count 1 -> customer count 2
name customer -> customer count 2
```

### The cycle problem
A parent points to its child, and the child points back. Delete both names. Each object still has a count of 1, from the other one. Your program cannot reach them, but no count will ever fall to 0.

CPython therefore has a second mechanism, the **cycle collector** in the module `gc`. It runs from time to time and looks only at containers, because a number or a string cannot be part of a cycle:

1. Copy each count into a scratch field.
2. Follow every reference *between* the examined objects, and subtract 1 from the copy at its end.
3. A copy above 0 means: somebody from outside points here. This object is alive, and so is everything that it can reach.
4. The rest is held only by itself. It is garbage.

A **weak reference** points to an object without raising its count. With it you can watch the two mechanisms:

```python
import gc, weakref

class Node:
    pass

parent, child = Node(), Node()
parent.child, child.parent = child, parent
probe = weakref.ref(parent)
del parent, child
print(probe() is None)     # False: unreachable, but still in memory
gc.collect()
print(probe() is None)     # True: the cycle collector freed it
```

## Worked example
Follow the counts of the picture above. Then a parent and a child appear. They point to each other, and the parent also points to the customer.

| Event | order | item | customer | parent | child |
|---|---|---|---|---|---|
| Everything is built | 1 | 1 | 2 | | |
| `del order` | 0, freed | 0, freed | 1 | | |
| Parent and child are built | | | 2 | 2 | 2 |
| `del parent`, `del child` | | | 2 | 1 | 1 |

The first `del` freed two objects. The second and third freed nothing.

Now the collector runs. There is also a live object `app`, which holds a `config`:

| Object | Count | References from inside the group | Result |
|---|---|---|---|
| customer | 2 | 1 (parent) | 1: alive |
| parent | 1 | 1 (child) | 0 |
| child | 1 | 1 (parent) | 0 |
| app | 1 | 0 | 1: alive |
| config | 1 | 1 (app) | 0 |

`config` has 0 as well, but it is **not** garbage: `app` is alive and leads to it. Only `parent` and `child` remain. The collector breaks their links, their counts fall to 0, and the count of `customer` returns to 1.

## In code
A simulation of a small heap with counts and a cycle collector. The steps are those of the example. A variable of the host language is not counted here. The program calls `release` where Python would do it for a `del`.

```python
class Obj:
    def __init__(self, name, *refs):
        self.name, self.count, self.refs = name, 1, []    # 1: the name that holds it
        heap.append(self)
        for r in refs:
            self.link(r)

    def link(self, other):
        other.count += 1
        self.refs.append(other)

def release(o):
    o.count -= 1
    if o.count == 0:
        print("free", o.name)
        heap.remove(o)
        for r in o.refs:                                  # may free a whole tree
            release(r)

def collect():
    left = {o: o.count for o in heap}
    for o in heap:
        for r in o.refs:
            left[r] -= 1                                  # remove references from inside
    print("outside:", *(f"{o.name}={left[o]}" for o in heap))
    alive = [o for o in heap if left[o] > 0]
    for o in alive:                                       # the list grows while we walk
        alive.extend(r for r in o.refs if r not in alive)
    garbage = [o for o in heap if o not in alive]
    for o in garbage:
        o.count += 1                                      # hold it while we break the links
    for o in garbage:
        refs, o.refs = o.refs, []
        for r in refs:
            release(r)
    for o in garbage:
        release(o)

heap = []
customer, item = Obj("customer"), Obj("item")
order = Obj("order", customer, item)
release(item)                                             # only the order holds it now
print("customer", customer.count)
release(order)
parent, app, config = Obj("parent", customer), Obj("app"), Obj("config")
child = Obj("child", parent)
parent.link(child)
app.link(config)
for o in (config, parent, child):
    release(o)
print("parent", parent.count, "child", child.count, "customer", customer.count)
collect()
print("left:", *(f"{o.name}={o.count}" for o in heap))
```

```java
import java.util.*;
import java.util.function.ToIntFunction;
import java.util.stream.Collectors;

public class Main {
    static final List<Obj> heap = new ArrayList<>();

    static class Obj {
        final String name;
        int count = 1, left;                       // 1: the name that holds it
        List<Obj> refs = new ArrayList<>();
        Obj(String name, Obj... refs) {
            this.name = name;
            heap.add(this);
            for (Obj r : refs) link(r);
        }
        void link(Obj other) { other.count++; refs.add(other); }
    }
    static void release(Obj o) {
        if (--o.count > 0) return;
        System.out.println("free " + o.name);
        heap.remove(o);
        o.refs.forEach(Main::release);             // may free a whole tree
    }
    static void show(String title, ToIntFunction<Obj> f) {
        System.out.println(title + heap.stream().map(o -> " " + o.name + "=" + f.applyAsInt(o))
            .collect(Collectors.joining()));
    }
    static void mark(Obj o, Set<Obj> alive) {
        if (alive.add(o)) o.refs.forEach(r -> mark(r, alive));
    }

    static void collect() {
        for (Obj o : heap) o.left = o.count;
        for (Obj o : heap) for (Obj r : o.refs) r.left--;   // remove references from inside
        show("outside:", o -> o.left);
        var alive = new HashSet<Obj>();
        for (Obj o : heap) if (o.left > 0) mark(o, alive);
        var garbage = heap.stream().filter(o -> !alive.contains(o)).toList();
        for (Obj o : garbage) o.count++;           // hold it while we break the links
        for (Obj o : garbage) {
            var refs = o.refs;
            o.refs = List.of();
            refs.forEach(Main::release);
        }
        garbage.forEach(Main::release);
    }

    public static void main(String[] args) {
        Obj customer = new Obj("customer"), item = new Obj("item");
        Obj order = new Obj("order", customer, item);
        release(item);                             // only the order holds it now
        System.out.println("customer " + customer.count);
        release(order);
        Obj parent = new Obj("parent", customer), app = new Obj("app"), config = new Obj("config");
        Obj child = new Obj("child", parent);
        parent.link(child);
        app.link(config);
        for (Obj o : List.of(config, parent, child)) release(o);
        System.out.printf("parent %d child %d customer %d%n",
            parent.count, child.count, customer.count);
        collect();
        show("left:", o -> o.count);
    }
}
```

```cpp
#include <iostream>
#include <set>
#include <string>
#include <utility>
#include <vector>

struct Obj;
std::vector<Obj*> heap;
struct Obj {
    std::string name;
    std::vector<Obj*> refs{};
    int count = 1, left = 0;                                // 1: the name that holds it
    explicit Obj(std::string n) : name(std::move(n)) { heap.push_back(this); }
    void link(Obj* other) { ++other->count; refs.push_back(other); }
};
void release(Obj* o) {
    if (--o->count > 0) return;
    std::cout << "free " << o->name << "\n";
    std::erase(heap, o);
    for (Obj* r : o->refs) release(r);                      // may free a whole tree
    delete o;                                               // here the memory really goes back
}
void show(const char* title, int Obj::*field) {
    std::cout << title;
    for (Obj* o : heap) std::cout << " " << o->name << "=" << o->*field;
    std::cout << "\n";
}
void mark(Obj* o, std::set<Obj*>& alive) {
    if (alive.insert(o).second) for (Obj* r : o->refs) mark(r, alive);
}
void collect() {
    for (Obj* o : heap) o->left = o->count;
    for (Obj* o : heap) for (Obj* r : o->refs) --r->left;   // remove references from inside
    show("outside:", &Obj::left);
    std::set<Obj*> alive;
    for (Obj* o : heap) if (o->left > 0) mark(o, alive);
    std::vector<Obj*> garbage;
    for (Obj* o : heap) if (!alive.count(o)) garbage.push_back(o);
    for (Obj* o : garbage) ++o->count;                      // hold it while we break the links
    for (Obj* o : garbage) for (Obj* r : std::exchange(o->refs, {})) release(r);
    for (Obj* o : garbage) release(o);
}
int main() {
    auto *customer = new Obj("customer"), *item = new Obj("item"), *order = new Obj("order");
    order->link(customer); order->link(item);
    release(item);                                          // only the order holds it now
    std::cout << "customer " << customer->count << "\n";
    release(order);
    auto *parent = new Obj("parent"), *app = new Obj("app"), *config = new Obj("config");
    auto* child = new Obj("child");
    parent->link(customer); child->link(parent); parent->link(child); app->link(config);
    for (Obj* o : {config, parent, child}) release(o);
    std::cout << "parent " << parent->count << " child " << child->count
              << " customer " << customer->count << "\n";
    collect();
    show("left:", &Obj::count);
}
```

```go
package main

import (
	"fmt"
	"slices"
)

type Obj struct {
	name        string
	count, left int
	refs        []*Obj
}

var heap []*Obj

func newObj(name string, refs ...*Obj) *Obj {
	o := &Obj{name: name, count: 1} // 1: the name that holds it
	heap = append(heap, o)
	o.link(refs...)
	return o
}
func (o *Obj) link(others ...*Obj) {
	for _, r := range others {
		r.count++
		o.refs = append(o.refs, r)
	}
}
func release(objects ...*Obj) {
	for _, o := range objects {
		if o.count--; o.count == 0 {
			fmt.Println("free", o.name)
			heap = slices.DeleteFunc(heap, func(x *Obj) bool { return x == o })
			release(o.refs...) // may free a whole tree
		}
	}
}
func show(title string, value func(*Obj) int) {
	fmt.Print(title)
	for _, o := range heap {
		fmt.Printf(" %s=%d", o.name, value(o))
	}
	fmt.Println()
}
func collect() {
	left := map[*Obj]int{}
	for _, o := range heap {
		left[o] += o.count
		for _, r := range o.refs {
			left[r]-- // remove references from inside
		}
	}
	show("outside:", func(o *Obj) int { return left[o] })
	isGarbage := func(o *Obj) bool { return left[o] == 0 }
	alive := slices.DeleteFunc(slices.Clone(heap), isGarbage)
	for i := 0; i < len(alive); i++ { // the list grows while we walk
		for _, r := range alive[i].refs {
			if left[r] == 0 {
				left[r] = 1 // reachable from a live object, so it is alive too
				alive = append(alive, r)
			}
		}
	}
	var garbage, inner []*Obj
	for _, o := range heap {
		if isGarbage(o) {
			o.count++ // hold it while we break the links
			garbage, inner = append(garbage, o), append(inner, o.refs...)
			o.refs = nil
		}
	}
	release(inner...)
	release(garbage...)
}
func main() {
	customer, item := newObj("customer"), newObj("item")
	order := newObj("order", customer, item)
	release(item) // only the order holds it now
	fmt.Println("customer", customer.count)
	release(order)
	parent, app, config := newObj("parent", customer), newObj("app"), newObj("config")
	child := newObj("child", parent)
	parent.link(child)
	app.link(config)
	release(config, parent, child)
	fmt.Println("parent", parent.count, "child", child.count, "customer", customer.count)
	collect()
	show("left:", func(o *Obj) int { return o.count })
}
```

```js
const heap = new Set();                       // a Set keeps the order of insertion

class Obj {
  constructor(name, ...refs) {
    Object.assign(this, { name, count: 1, refs: [] }); // 1: the name that holds it
    heap.add(this);
    refs.forEach(r => this.link(r));
  }
  link(other) { other.count++; this.refs.push(other); }
}

function release(o) {
  if (--o.count > 0) return;
  console.log('free', o.name);
  heap.delete(o);
  o.refs.forEach(release);                    // may free a whole tree
}

function collect() {
  const left = new Map([...heap].map(o => [o, o.count]));
  for (const o of heap) for (const r of o.refs) left.set(r, left.get(r) - 1); // inside references
  console.log('outside:', ...[...heap].map(o => `${o.name}=${left.get(o)}`));
  const alive = new Set([...heap].filter(o => left.get(o) > 0));
  for (const o of alive) o.refs.forEach(r => alive.add(r)); // the Set grows while we walk
  const garbage = [...heap].filter(o => !alive.has(o));
  for (const o of garbage) o.count++;         // hold it while we break the links
  for (const o of garbage) o.refs.splice(0).forEach(release);
  garbage.forEach(release);
}

const customer = new Obj('customer'), item = new Obj('item');
const order = new Obj('order', customer, item);
release(item);                                // only the order holds it now
console.log('customer', customer.count);
release(order);
const parent = new Obj('parent', customer), app = new Obj('app'), config = new Obj('config');
const child = new Obj('child', parent);
parent.link(child);
app.link(config);
[config, parent, child].forEach(o => release(o));
console.log('parent', parent.count, 'child', child.count, 'customer', customer.count);
collect();
console.log('left:', ...[...heap].map(o => `${o.name}=${o.count}`));
```

```output
customer 2
free order
free item
parent 1 child 1 customer 2
outside: customer=1 parent=0 app=1 config=0 child=0
free parent
free child
left: customer=1 app=1 config=1
```

**What differs between the languages.** CPython does all of this for you. C++ offers counting as a library type, `std::shared_ptr`, and has no cycle collector: you break cycles yourself with `std::weak_ptr`. See [[smart-pointer]]. Java, Go and JavaScript use tracing collectors, so cycles are no problem there, but the moment of freeing is not known.

## What goes wrong
| Symptom | Cause | Fix |
|---|---|---|
| Memory grows, then falls in steps | Cycles wait for the collector | Break the link when you are done, or make the back reference weak |
| Memory grows and never falls | Not a cycle: a global list, a cache or a callback still holds the objects | Limit the cache, and remove callbacks. `gc.collect()` cannot help |
| A large object lives on after an error | A stored exception holds its traceback, and this holds all local variables | Store the message, not the exception object |
| Files stay open on PyPy | PyPy does not count references, so files close late | Always use `with open(...)` |
| One `del` takes a noticeable time | A structure with millions of objects is freed in one go | Do it outside the request |

## One level deeper
**The cost is hidden in reads.** Even `print(x)` can change a count, and a changed count is a write to memory. CPython 3.14 avoids some of these writes: if a local variable surely keeps the object alive, the interpreter only **borrows** the reference and does not count it. The other writes still have two effects. After a `fork`, processes share memory pages until one of them writes. Counting writes, so the pages are copied, although the program only read. See [[copy-on-write]]. And two threads that change the same count at the same time can lose an update. This is a main reason for the [[gil]].

**Immortal objects.** Since Python 3.12, objects such as `None` and small integers have a special count that is never changed. This keeps their pages shared.

**Atomic counts.** `shared_ptr` in C++ and `Arc` in Rust may be shared between threads, so they change the count with atomic processor instructions. These are several times slower than a normal addition. Rust also has `Rc`, which is cheaper and which the compiler keeps inside one thread. The Python build without a GIL uses **biased** counting: the thread that created the object counts cheaply, and all others use a second, atomic count.

**When does the cycle collector run?** It counts new containers minus freed ones. Above a threshold, which `gc.get_threshold()` shows, it checks the youngest objects, because most objects die young. The details changed often. Versions 3.14.0 to 3.14.4 had an incremental collector. It was removed in 3.14.5 after reports of high memory use.

**The same idea outside of languages.** A Unix file has a link count. The file system frees the data when the last name is deleted *and* no process holds the file open. This is why a deleted log file can still fill a disk.

## Check yourself
? When exactly is a Python object freed?
! In CPython, at the moment when its count falls to 0, which means when the last reference disappears. If it is part of a cycle, it is freed later, when the cycle collector finds it.

? Why can counting alone not free two objects that point to each other?
! Each one holds a reference to the other, so both counts stay at 1 or more. The count says that somebody points to the object. It does not say whether your program can still reach this somebody.

? Does `del x` free the object?
! It removes the name `x` and lowers the count by 1. The object is freed only if this was the last reference.

? A service grows by 50 MB per hour. Calling `gc.collect()` does not help. What do you conclude?
! The growth is probably not made of cycles. Either something still reaches the objects, for example a global dictionary, a cache without a limit or a list of callbacks, or the memory is held by a C library. Compare two snapshots of `tracemalloc` to see which lines allocate the growing Python memory.
