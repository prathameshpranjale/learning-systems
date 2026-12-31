short: Generational collectors look at the young objects often and at the old ones rarely, because most objects die young. A pause is the time in which all threads stand still for this work.
lessons: java/4, java/3, java/20
---
## In plain words
A kitchen throws most things away on the day they arrive: paper, peel, boxes. The staff empties the small bin next to the door many times a day. The big cellar is cleaned once a month. Nobody checks the cellar each time the small bin is full.

A **generational** garbage collector works like this. New objects go into a small area, the **young generation**. It is collected often. Objects that survive a few times move to the **old generation**. For parts of the work, all threads of the program must stop. This is a **stop-the-world pause**, and users can feel it as a slow request.

## Why it exists
Simple [[garbage-collection]] follows every live object in the whole heap. With 8 GB of live data this takes seconds of work, even if only a little garbage is found. If the program stands still during that time, a web service misses its time limits.

Measurements in many programs show the same pattern: **most objects die young**. A request creates strings, lists and iterators, and a few milliseconds later nobody needs them. A small part of the objects, such as caches and pools, lives for hours.

So looking at the young objects gives much free memory for little work. Looking at the old ones each time gives almost nothing.

## How it works
### The young collection
The young generation has a large part, **Eden**, and a small **survivor** area. G1, the usual collector of the JVM, builds these areas from many equal **regions**.

```flow
New object in Eden > Eden is full > stop all threads > copy live objects out > threads continue
```

1. The threads allocate in Eden until it is full.
2. The JVM stops all threads.
3. It copies each live young object to a survivor area and adds 1 to its **age**. An object that is old enough goes to the old generation. This is **promotion**.
4. Eden now holds only garbage and old copies. It is free as a whole.

The work depends on the **survivors**, not on the garbage.

### An old object that points to a young one
The young collection does not search the old generation. But a cache in the old generation may just have received a new entry. Without help, the collector would miss this reference and lose a live object.

So the compiler adds a **write barrier** to each store of a reference. It marks the place in a **card table**, which has one entry for every 512 bytes of heap. The young collection treats marked cards as extra start points.

```cells
Old generation: card 0, card 1, *cache points to a new entry, card 3
Card table: clean, clean, *dirty, clean
```

### How threads stop
A [[thread]] can stop only at a **safepoint**. There, the JVM knows where all references are. Compiled code checks at regular places whether a stop is requested. The slowest thread decides when the collection can begin.

```timeline
unit ms
Thread A: 0-1 runs; 1-12! stopped; 12-20 runs
Thread B: 0-4 no check yet; 4-12! stopped; 12-20 runs
GC: 4-12 copies survivors
```

The collector worked for 8 ms, but thread A lost 11 ms. The missing 3 ms are the **time to safepoint**.

## Worked example
Example numbers for a service: it allocates 200 MB per second. Request objects live for about 40 ms, so 200 × 0.04 = 8 MB of them are alive at any moment. The collector copies 1 MB per millisecond and needs 2 ms for the rest of its work.

| Case | One pause every | Survivors | Pause | Paused time |
|---|---|---|---|---|
| Eden 400 MB | 2 s | 8 MB | 8 + 2 = 10 ms | 0.5% |
| Eden 100 MB | 0.5 s | 8 MB | 10 ms | 2% |
| Eden 400 MB, but 60 of the 200 MB per second go into a cache and are promoted at once | 2 s | 5.6 + 120 = about 126 MB | about 128 ms | 6.4% |

In the last row, only 140 MB per second are request data: 140 × 0.04 = 5.6 MB. The cache adds 60 × 2 = 120 MB.

Compare the first two rows. A smaller Eden did **not** shorten the pause, because the same 8 MB are alive at each moment. It only gave four times as many pauses.

The last row shows what really makes pauses long: objects that live for some minutes. They survive, they are copied, they are promoted, and then they die in the old generation, where cleaning is expensive.

## In code
A **simulation** of four young collections. An object is promoted at age 2. The object `cache` becomes old, and then `cache` gets a new `entry`. It runs once with the write barrier and once without it. To stay short, it ignores references between young objects.

```python
def run(barrier):
    young, old, refs, dirty = {}, [], {}, set()

    def collect(new, roots):
        for name in new:
            young[name] = 0
        work = roots + [r for card in sorted(dirty) for r in refs[card]]
        live = [name for name in work if name in young]      # old objects are not searched
        dead = len(young) - len(live)
        ages = {name: young[name] + 1 for name in live}      # copying: work for survivors only
        old.extend(name for name in live if ages[name] == 2)
        young.clear()                                        # Eden is free as a whole
        young.update((name, age) for name, age in ages.items() if age < 2)
        print(f"copied {len(live)}, dead {dead},",
              f"young [{' '.join(young)}], old [{' '.join(old)}]")

    collect(["cache", "a", "b", "c", "d"], ["cache"])
    collect(["e", "f", "g", "h", "i"], ["cache"])
    refs["cache"] = ["entry"]            # cache.field = entry
    if barrier:
        dirty.add("cache")               # the write barrier marks the card
    collect(["entry", "j", "k", "l", "m"], ["cache"])
    collect(["n", "o", "p", "q", "r"], ["cache"])

print("with write barrier")
run(True)
print("without")
run(False)
```

```java
import java.util.*;

public class Main {
    static class Heap {
        final Map<String, Integer> young = new LinkedHashMap<>();          // name -> age
        final List<String> old = new ArrayList<>();
        final Map<String, List<String>> refs = new HashMap<>();
        final Set<String> dirty = new TreeSet<>();

        void collect(String created, String root) {
            for (String name : created.split(" ")) young.put(name, 0);
            var work = new ArrayList<>(List.of(root));
            for (String card : dirty) work.addAll(refs.get(card));
            work.removeIf(name -> !young.containsKey(name));   // old objects are not searched
            int dead = young.size() - work.size();
            var kept = new LinkedHashMap<String, Integer>();
            for (String name : work) {                         // work for survivors only
                int age = young.get(name) + 1;
                if (age == 2) old.add(name);
                else kept.put(name, age);
            }
            young.clear();                                     // Eden is free as a whole
            young.putAll(kept);
            System.out.printf("copied %d, dead %d, young [%s], old [%s]%n", work.size(), dead,
                String.join(" ", young.keySet()), String.join(" ", old));
        }
    }

    static void run(boolean barrier) {
        var heap = new Heap();
        heap.collect("cache a b c d", "cache");
        heap.collect("e f g h i", "cache");
        heap.refs.put("cache", List.of("entry"));              // cache.field = entry
        if (barrier) heap.dirty.add("cache");                  // the write barrier marks the card
        heap.collect("entry j k l m", "cache");
        heap.collect("n o p q r", "cache");
    }

    public static void main(String[] args) {
        System.out.println("with write barrier");
        run(true);
        System.out.println("without");
        run(false);
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <set>
#include <string>
#include <vector>

using Names = std::vector<std::string>;
struct Heap {
    std::map<std::string, int> young;                        // name -> age
    Names old;
    std::map<std::string, Names> refs;
    std::set<std::string> dirty;

    void collect(const Names& created, const std::string& root) {
        for (auto& name : created) young[name] = 0;
        Names work{root};
        for (auto& card : dirty) for (auto& target : refs[card]) work.push_back(target);
        std::erase_if(work, [&](auto& n) { return !young.contains(n); });  // skip old objects
        size_t dead = young.size() - work.size();
        std::map<std::string, int> kept;
        for (auto& name : work) {                            // work for survivors only
            int age = young[name] + 1;
            if (age == 2) old.push_back(name);
            else kept[name] = age;
        }
        young = kept;                                        // Eden is free as a whole
        std::string y, o;
        for (auto& [name, age] : young) y += (y.empty() ? "" : " ") + name;
        for (auto& name : old) o += (o.empty() ? "" : " ") + name;
        std::cout << "copied " << work.size() << ", dead " << dead
                  << ", young [" << y << "], old [" << o << "]\n";
    }
};

void run(bool barrier) {
    Heap heap;
    heap.collect({"cache", "a", "b", "c", "d"}, "cache");
    heap.collect({"e", "f", "g", "h", "i"}, "cache");
    heap.refs["cache"] = {"entry"};                          // cache.field = entry
    if (barrier) heap.dirty.insert("cache");                 // the write barrier marks the card
    heap.collect({"entry", "j", "k", "l", "m"}, "cache");
    heap.collect({"n", "o", "p", "q", "r"}, "cache");
}

int main() {
    std::cout << "with write barrier\n";
    run(true);
    std::cout << "without\n";
    run(false);
}
```

```go
package main

import (
	"fmt"
	"strings"
)

type Heap struct {
	young map[string]int // name -> age
	old   []string
	refs  map[string][]string
	dirty []string
}

func (h *Heap) collect(created, root string) {
	for _, name := range strings.Fields(created) {
		h.young[name] = 0
	}
	work := []string{root}
	for _, card := range h.dirty {
		work = append(work, h.refs[card]...)
	}
	kept, names, copied := map[string]int{}, []string{}, 0
	for _, name := range work {
		age, isYoung := h.young[name] // old objects are not searched
		if isYoung && age+1 == 2 {
			h.old, copied = append(h.old, name), copied+1
		} else if isYoung { // work for survivors only
			kept[name], names, copied = age+1, append(names, name), copied+1
		}
	}
	dead := len(h.young) - copied
	h.young = kept // Eden is free as a whole
	fmt.Printf("copied %d, dead %d, young %v, old %v\n", copied, dead, names, h.old)
}

func run(barrier bool) {
	h := &Heap{young: map[string]int{}, refs: map[string][]string{}}
	h.collect("cache a b c d", "cache")
	h.collect("e f g h i", "cache")
	h.refs["cache"] = []string{"entry"} // cache.field = entry
	if barrier {
		h.dirty = append(h.dirty, "cache") // the write barrier marks the card
	}
	h.collect("entry j k l m", "cache")
	h.collect("n o p q r", "cache")
}

func main() {
	fmt.Println("with write barrier")
	run(true)
	fmt.Println("without")
	run(false)
}
```

```js
class Heap {
  constructor() {
    this.young = new Map();              // name -> age
    this.old = [];
    this.refs = new Map();
    this.dirty = new Set();
  }
  collect(created, root) {
    for (const name of created.split(' ')) this.young.set(name, 0);
    const work = [root, ...[...this.dirty].flatMap(card => this.refs.get(card))];
    const live = work.filter(name => this.young.has(name));   // old objects are not searched
    const dead = this.young.size - live.length;
    const kept = new Map();
    for (const name of live) {                                // work for survivors only
      const age = this.young.get(name) + 1;
      if (age === 2) this.old.push(name);
      else kept.set(name, age);
    }
    this.young = kept;                                        // Eden is free as a whole
    console.log(`copied ${live.length}, dead ${dead}, ` +
      `young [${[...kept.keys()].join(' ')}], old [${this.old.join(' ')}]`);
  }
}

function run(barrier) {
  const heap = new Heap();
  heap.collect('cache a b c d', 'cache');
  heap.collect('e f g h i', 'cache');
  heap.refs.set('cache', ['entry']);                          // cache.field = entry
  if (barrier) heap.dirty.add('cache');                       // the write barrier marks the card
  heap.collect('entry j k l m', 'cache');
  heap.collect('n o p q r', 'cache');
}

console.log('with write barrier');
run(true);
console.log('without');
run(false);
```

```output
with write barrier
copied 1, dead 4, young [cache], old []
copied 1, dead 5, young [], old [cache]
copied 1, dead 4, young [entry], old [cache]
copied 1, dead 5, young [], old [cache entry]
without
copied 1, dead 4, young [cache], old []
copied 1, dead 5, young [], old [cache]
copied 0, dead 5, young [], old [cache]
copied 0, dead 5, young [], old [cache]
```

Without the barrier, `entry` counts as dead in the third collection, although `cache` still points to it. In a real program this would be a crash or wrong data.

**What differs between the languages.** The JVM and V8 have a young generation and copy survivors. Go is not generational: it marks at the same time as the program runs and does not move objects, so its pauses are normally well below 1 ms. CPython frees most objects by [[reference-counting]] and pauses only for its cycle collector. C++ has no collector and no such pauses.

## What goes wrong
- **Medium-lived objects.** A cache with a lifetime of five minutes fills the old generation with garbage. Fix: a small, limited cache, or data outside the heap.
- **A pause goal that is too low.** With `-XX:MaxGCPauseMillis=5`, G1 makes Eden small. Collections come more often, and more objects are promoted. Fix: go back to the default of 200 and test ZGC.
- **`Pause Full` in the log.** G1 could not free memory fast enough and compacts the whole heap in one stop. Fix: more heap, a lower allocation rate, or fewer very large objects.
- **Short GC, long stop.** The log says 10 ms, but requests froze for 300 ms. Fix: log `safepoint` too, and check whether the container was out of CPU time.

| Choose | When |
|---|---|
| Parallel | A batch job where only the total time counts |
| G1 | Most services. The default, but up to Java 26 the JVM picks Serial below 2 CPUs or 1,792 MB |
| ZGC | Pauses must stay below about 1 ms, and there is spare CPU and memory |

## One level deeper
**G1 collects part of the old generation.** It marks old regions while the program runs. Then it adds the regions with the most garbage to several young collections. These are called mixed collections. It plans the amount so that the pause goal is likely to be met.

**ZGC moves objects while your threads use them.** It has generations too; since Java 24 this is its only mode. Each reference carries a few state bits. When your code loads a reference from the heap, a **load barrier** checks them. If the object has moved, the thread corrects the reference itself. So a pause no longer grows with the heap or with the live data. The price is CPU time and extra memory. If the program allocates faster than ZGC frees, single threads must wait. This is an **allocation stall**. The log lists it separately, not as a pause.

**Many servers make rare pauses common.** Suppose each server is paused 1% of the time, and one request asks 50 servers. The chance that it meets at least one pause is 1 - 0.99^50 = about 39%. See [[tail-latency]].

**The subtle point:** the average pause says little. Look at the longest pauses, at the time to safepoint, and at the share of CPU time for GC. A collector with tiny pauses can still slow you down by taking CPU from your threads.

## Check yourself
? Why is it useful to split the heap into young and old?
! Most objects die young. Collecting only the young part frees much memory for little work, because just a few survivors must be copied.

? What does the write barrier do, and why is it needed?
! It runs at each store of a reference and marks the place in the card table. The young collection does not search the old generation, so it needs these marks to find old objects that point to young ones.

? Eden becomes four times smaller. Do the pauses become four times shorter?
! Usually not. The pause depends on the survivors. If the live request data stays the same, each pause stays about the same, and there are four times as many.

? After a cache with a lifetime of ten minutes was added, young pauses rose from 10 to 100 ms. Explain it.
! The cached objects are alive at the next collections, so they are copied and then promoted. More survivors mean longer pauses. Limit the cache, move it out of the heap, or test ZGC.
