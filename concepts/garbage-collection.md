short: A garbage collector finds the objects that a program can no longer reach and reuses their memory. You never call free, but you pay with CPU time, extra memory and pauses.
lessons: java/3, java/4, python/2
---
## In plain words
Think of boats in a harbour. Some are tied to the pier. Others are tied to a boat that is tied to the pier. Now walk along the pier and follow every rope. Each boat you get to is in use. All other boats drift, even if two of them are tied to each other. You may take them away.

A **garbage collector** (GC) does this with memory. It starts at places that the program can use directly, follows every reference, and treats each object that it reaches as **live**. Everything else is **garbage**, and its memory is used again.

## Why it exists
Objects on the [[heap-memory|heap]] can live longer than the function that created them. So somebody must decide when their memory is free again. If the programmer decides, two mistakes are possible:

- **Too late or never.** The memory is lost for the rest of the run.
- **Too early.** Another part of the program still holds the address. It now reads or overwrites the data of somebody else. Such [[memory-bugs]] are hard to find and are often security holes.

The difficult case is an object that several parts share. Who is the last user? In a large program with many threads, no single line of code knows this. A collector answers it by looking at all references.

## How it works
### Which objects are live
The start points are called **roots**: local variables on the stacks of all threads, static fields, and references that the runtime itself holds.

```graph
node Stack variable 0 0
node Static field 0 1
node Cart 1 0
node Item 2 0
node Settings 1 1
node Left 1 2
node Right 2 2
Stack variable -> Cart
Cart -> Item
Static field -> Settings
Left -> Right: next
Right -> Left: previous
```

`Left` and `Right` point at each other, but no root leads to them. They are garbage.

**Reachable** is a safe approximation of "still needed". An object that the program cannot reach can never be used again. The reverse is not true: a reachable object may be useless. That is a [[memory-leak]].

### Mark
1. Put all objects that roots point to on a work list, and mark them.
2. Take one object from the list. Mark each object it points to that has no mark yet, and add it to the list.
3. Stop when the list is empty. Objects without a mark are garbage.

### Get the memory back
| Method | What it does | Price |
|---|---|---|
| **Sweep** | Puts unmarked places on a free list | Free memory stays in small pieces |
| **Compact** | Slides live objects together | Moves objects and must correct every reference |
| **Copy** | Copies live objects to an empty area, then reuses the old area as a whole | Needs an empty area |

After compacting or copying, the free memory is one block. A new object then needs only "take the pointer, add the size".

### The other family
[[reference-counting|Reference counting]] stores in each object how many references point to it. At zero, the object is freed at once. This is simple and spreads the work. But every copy of a reference costs a write, and a cycle such as `Left` and `Right` never gets to zero.

## Worked example
How much work does a copying collector do? It copies only live objects. Assume **100 MB** of live data and an area of H MB for objects. (The empty area for the copies comes on top.) After a collection, H - 100 MB are free. When they are used up, the next collection copies 100 MB again.

| H | Free for new objects | Copied per MB allocated |
|---|---|---|
| 125 MB | 25 MB | 100 / 25 = 4.00 MB |
| 200 MB | 100 MB | 100 / 100 = 1.00 MB |
| 400 MB | 300 MB | 100 / 300 = 0.33 MB |
| 800 MB | 700 MB | 100 / 700 = 0.14 MB |

Two lessons follow. First, garbage costs almost nothing here; **live objects cost**. Second, memory and CPU time can be exchanged. From 125 to 200 MB, the work falls to a quarter. A heap that is nearly full makes the collector run all the time.

## In code
A **simulated** heap with six objects. The first part counts references, the second marks from the root `cart` and sweeps. Then the root goes away, as at the end of a function.

```python
heap = {"cart": ["item"], "item": ["price"], "price": [],
        "left": ["right"], "right": ["left"], "temp": []}
roots = ["cart"]

def unreferenced():
    count = {name: 0 for name in heap}
    for name in roots:
        count[name] += 1
    for refs in heap.values():
        for target in refs:
            count[target] += 1
    return [name for name in heap if count[name] == 0]

def mark():
    live, work = set(roots), list(roots)
    while work:                          # a work list, so deep chains need no deep stack
        for target in heap[work.pop()]:
            if target not in live:       # the mark also stops endless walks in cycles
                live.add(target)
                work.append(target)
    return live

def collect():
    live = mark()
    dead = [name for name in heap if name not in live]
    for name in dead:
        del heap[name]                   # sweep
    print("live:", *(list(heap) or ["none"]))
    print("freed:", *dead)

print("count is 0:", *unreferenced())
collect()
roots.clear()                            # the function returns
collect()
```

```java
import java.util.*;

public class Main {
    static final Map<String, List<String>> heap = new LinkedHashMap<>();
    static final List<String> roots = new ArrayList<>(List.of("cart"));

    static List<String> unreferenced() {
        var count = new HashMap<String, Integer>();
        for (String name : roots) count.merge(name, 1, Integer::sum);
        for (var refs : heap.values())
            for (String target : refs) count.merge(target, 1, Integer::sum);
        return heap.keySet().stream().filter(name -> !count.containsKey(name)).toList();
    }

    static Set<String> mark() {
        var live = new HashSet<>(roots);
        var work = new ArrayDeque<>(roots);
        while (!work.isEmpty())              // a work list, so deep chains need no deep stack
            for (String target : heap.get(work.pop()))
                if (live.add(target)) work.push(target);   // false: marked before, also in cycles
        return live;
    }

    static void collect() {
        var live = mark();
        var dead = heap.keySet().stream().filter(name -> !live.contains(name)).toList();
        dead.forEach(heap::remove);          // sweep
        System.out.println("live: " + (heap.isEmpty() ? "none" : String.join(" ", heap.keySet())));
        System.out.println("freed: " + String.join(" ", dead));
    }

    public static void main(String[] args) {
        heap.put("cart", List.of("item"));
        heap.put("item", List.of("price"));
        heap.put("price", List.of());
        heap.put("left", List.of("right"));
        heap.put("right", List.of("left"));
        heap.put("temp", List.of());
        System.out.println("count is 0: " + String.join(" ", unreferenced()));
        collect();
        roots.clear();                       // the function returns
        collect();
    }
}
```

```cpp
#include <iostream>
#include <set>
#include <string>
#include <vector>

struct Object { std::string name; std::vector<std::string> refs; };
std::vector<Object> heap{{"cart", {"item"}}, {"item", {"price"}}, {"price", {}},
                         {"left", {"right"}}, {"right", {"left"}}, {"temp", {}}};
std::vector<std::string> roots{"cart"};

std::string unreferenced() {
    std::multiset<std::string> targets(roots.begin(), roots.end());
    for (auto& o : heap) targets.insert(o.refs.begin(), o.refs.end());
    std::string out;
    for (auto& o : heap) if (targets.count(o.name) == 0) out += " " + o.name;
    return out;
}

std::set<std::string> mark() {
    std::set<std::string> live(roots.begin(), roots.end());
    auto work = roots;
    while (!work.empty()) {                  // a work list, so deep chains need no deep stack
        auto name = work.back();
        work.pop_back();
        for (auto& o : heap)
            if (o.name == name)
                for (auto& target : o.refs)  // the mark also stops endless walks in cycles
                    if (live.insert(target).second) work.push_back(target);
    }
    return live;
}

void collect() {
    auto live = mark();
    std::string freed, kept;
    for (auto& o : heap) (live.count(o.name) ? kept : freed) += " " + o.name;
    std::erase_if(heap, [&](auto& o) { return live.count(o.name) == 0; });   // sweep
    std::cout << "live:" << (kept.empty() ? " none" : kept) << "\nfreed:" << freed << "\n";
}

int main() {
    std::cout << "count is 0:" << unreferenced() << "\n";
    collect();
    roots.clear();                           // the function returns
    collect();
}
```

```go
package main

import (
	"fmt"
	"slices"
	"strings"
)

var names = []string{"cart", "item", "price", "left", "right", "temp"} // all objects
var refs = map[string][]string{"cart": {"item"}, "item": {"price"},
	"left": {"right"}, "right": {"left"}}
var roots = []string{"cart"}

func unreferenced() []string {
	count := map[string]int{"cart": 1} // the root
	for _, targets := range refs {
		for _, target := range targets {
			count[target]++
		}
	}
	return slices.DeleteFunc(slices.Clone(names), func(n string) bool { return count[n] > 0 })
}

func mark() map[string]bool {
	live, work := map[string]bool{}, slices.Clone(roots)
	for len(work) > 0 { // a work list, so deep chains need no deep stack
		name := work[len(work)-1]
		work = work[:len(work)-1]
		if !live[name] { // the mark also stops endless walks in cycles
			live[name] = true
			work = append(work, refs[name]...)
		}
	}
	return live
}

func collect() {
	live := mark()
	dead := slices.DeleteFunc(slices.Clone(names), func(n string) bool { return live[n] })
	names = slices.DeleteFunc(names, func(n string) bool { return !live[n] }) // sweep
	if len(names) == 0 {
		fmt.Println("live: none")
	} else {
		fmt.Println("live:", strings.Join(names, " "))
	}
	fmt.Println("freed:", strings.Join(dead, " "))
}

func main() {
	fmt.Println("count is 0:", strings.Join(unreferenced(), " "))
	collect()
	roots = nil // the function returns
	collect()
}
```

```js
const heap = new Map([['cart', ['item']], ['item', ['price']], ['price', []],
  ['left', ['right']], ['right', ['left']], ['temp', []]]);
let roots = ['cart'];

function unreferenced() {
  const targets = new Set([...roots, ...[...heap.values()].flat()]);
  return [...heap.keys()].filter(name => !targets.has(name));
}

function mark() {
  const live = new Set(roots), work = [...roots];
  while (work.length > 0) {              // a work list, so deep chains need no deep stack
    for (const target of heap.get(work.pop())) {
      if (live.has(target)) continue;    // the mark also stops endless walks in cycles
      live.add(target);
      work.push(target);
    }
  }
  return live;
}

function collect() {
  const live = mark();
  const dead = [...heap.keys()].filter(name => !live.has(name));
  dead.forEach(name => heap.delete(name));   // sweep
  console.log('live:', [...heap.keys()].join(' ') || 'none');
  console.log('freed:', ...dead);
}

console.log('count is 0:', ...unreferenced());
collect();
roots = [];                              // the function returns
collect();
```

```output
count is 0: temp
live: cart item price
freed: left right temp
live: none
freed: cart item price
```

**What differs between the languages.** The JVM and V8 trace and also move objects. Go traces but does not move heap objects. CPython counts references and adds a second collector only for cycles. C++ has no collector: a local variable frees its object at the end of the block, and a [[smart-pointer]] counts owners. With `shared_ptr`, `left` and `right` would never be freed; one of them must hold a `weak_ptr`.

## What goes wrong
- **The heap is too small for the live data.** Collections follow each other, and the program has hardly any CPU left. Fix: measure memory use after a full collection and give about two to three times as much.
- **Waiting for the GC to close files.** The collector looks at memory, not at open files. With much free memory it may not run for a long time, and you run out of [[file-descriptor|file descriptors]]. Fix: `try`-with-resources in Java, `with` in Python, `defer` in Go.
- **Calling `System.gc()`.** It is a request, and with common collectors it can stop the program for a full collection. Fix: remove the call and find out why memory is short.
- **Millions of small objects that stay.** Marking must visit each one. Fix: use arrays of numbers in place of objects, or keep the data outside the heap.

| Choose | When |
|---|---|
| Tracing GC | Many shared objects, high throughput, some spare memory |
| Reference counting | Memory must be free at once, little spare memory |
| Ownership, as in C++ or Rust | No pauses allowed, full control needed |

## One level deeper
**Marking while the program runs.** Stopping all threads for the whole mark phase takes longer with more live data. Modern collectors mark at the same time as your code runs. Then a new danger appears. Think of three colours: white is not seen, grey is seen but still on the work list, black is finished. Your code stores a white object into a black one and deletes the only other reference to it. The collector never looks at the black object again, so it would free an object that is in use.

The answer is a **write barrier**: a few extra instructions at each store of a reference while marking runs. G1 records the old value before it is overwritten. Go shades objects when pointers change. Both make sure that no live object stays white. The price is that some dead objects survive until the next cycle.

**Exact or conservative.** To move an object, the collector must know every reference to it. The JVM therefore records where references lie in stack frames. A conservative collector, such as the Boehm collector for C, only sees numbers that look like addresses. It must keep the object and cannot move it.

**Most objects die young.** Collectors use this to look at only a part of the heap most of the time. The page about [[gc-pause|generations and pauses]] continues there.

## Check yourself
? What is a GC root? Name three.
! A reference that is live by definition, where the search starts. Examples: a local variable in a running method, a static field, a reference held by native code.

? Two objects refer to each other and nobody else knows them. What happens in Java, and with pure reference counting?
! Java frees both, because no root leads to them. With pure reference counting, both counts stay at 1, so they are never freed.

? Why can a program with a garbage collector be faster at allocation than `malloc`?
! A moving collector leaves the free memory in one block. A new object only moves a pointer. `malloc` must find a free piece of the right size.

? A service uses 90% of its CPU for GC. Its heap is 1 GB, and 900 MB are live. What do you do first?
! Only 100 MB are free after each collection, so collections follow quickly, and each one works through 900 MB. Give it a larger heap, about 2 to 3 GB. Then check whether all of the 900 MB is really needed.
