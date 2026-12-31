short: A memory leak is memory that the program will never use again but never gives back. With a garbage collector this means: an object is useless, but something still points to it.
lessons: java/5, python/3, c-cpp/5, linux/24
---
## In plain words
A library lends out books and keeps a card for each loan. When a book comes back, the card should go into the bin. One clerk forgets this. Each day the box gets a few more cards. After a year there is no space for new ones, although only fifty books are lent out.

A **memory leak** is memory that a program holds and will never need again. In C, nobody has the address any more, so nobody can free it. In Java, Python, Go or JavaScript it is the other way round: somebody **still has** a reference, so the [[garbage-collection|garbage collector]] must keep the object.

## Why it exists
A collector frees what the program **cannot reach**. It cannot see what the program **does not need**. This would mean knowing the future: will some code look at this map entry again? No collector can answer that in general.

So the question moves to the programmer. Every long-lived collection needs a rule for when entries leave it. Without it, the code still passes each test, because a test runs for seconds, not for weeks.

A leak hurts long before the memory is full. The collector must go through more live objects each time, and less memory is free between two collections. The program gets slower, and then it stops.

## How it works
### The path that keeps an object
An object stays alive if one path leads to it from a **root**, such as a static field or the stack of a living [[thread]].

```graph
node Static field 0 0
node Event bus 1 0
node Listener list 2 0
node Closed page 3 0
node 40 KB of rows 4 0
Static field -> Event bus
Event bus -> Listener list
Listener list -> Closed page: forgotten
Closed page -> 40 KB of rows
```

The user closed the page long ago. But the page registered itself as a listener and never removed itself. One forgotten reference of a few bytes holds the page and everything that the page points to.

This gives two sizes for each object:

- **Shallow size**: the object alone, for example 32 bytes.
- **Retained size**: everything that would become free together with it, here more than 40 KB.

### Where it usually happens
1. **A cache without a limit.** Each new key adds an entry, and nothing removes one.
2. **Listeners and callbacks.** The sender lives longer than the receiver. This is the weak point of the [[observer-pattern]].
3. **Thread-local values in a pool.** The threads of a [[thread-pool]] never end, so their values stay too.
4. **A queue without a limit.** Work arrives faster than it is done.
5. **A small piece that holds a large one.** An inner class can keep its whole outer object. A lambda does too if it uses a field or method of it. A Go slice of 10 bytes keeps its array of 10 MB.

### How you find it
1. **Look at the low points.** Memory use goes up and down all the time. Compare only the values directly after a full collection. If these rise steadily, you probably have a leak.
2. **Compare two histograms.** A histogram counts the objects per class. Take one, wait, take another, and look for your own classes that grow.
3. **Take a heap dump.** This is a file with all objects and references. A tool such as Eclipse MAT sorts by retained size and shows the path to the root.

## Worked example
A service gets 5 requests per second. Each request leaves one listener behind, which retains 40 KB.

With 1 MB = 1,000 KB: 5 × 40 KB = 200 KB per second, so 200 × 3,600 = 720,000 KB = **720 MB per hour**.

The service needs 1,120 MB in normal use. How long does it live after a restart?

| Heap | Room for the leak | Time until it is full |
|---|---|---|
| 4,000 MB | 2,880 MB | 2,880 / 720 = 4.0 hours |
| 8,000 MB | 6,880 MB | 6,880 / 720 = 9.6 hours |

A larger heap only moves the crash. Now two histograms, taken ten minutes apart:

| Class | 10:00 | 10:10 | Difference |
|---|---|---|---|
| `byte[]` | 912,000 | 961,000 | +49,000 |
| `ReportPage` | 18,000 | 21,000 | **+3,000** |
| `Customer` | 5,020 | 4,990 | -30 |

5 per second × 600 seconds = 3,000. The number fits the request rate, so `ReportPage` is the class to follow. `byte[]` is nearly always on top and tells you little.

## In code
An event bus lives for the whole run. 1,000 pages open, register and close. The first version forgets to remove the listener. To show the leak, the program walks from the bus to everything that it holds, as a heap dump tool does.

```python
class Bus:
    def __init__(self):
        self.listeners = {}              # lives as long as the program

    def publish(self):
        for page in self.listeners.values():
            page.on_event()

class Page:
    handled = 0

    def __init__(self, bus, number):
        self.bus, self.number = bus, number
        self.rows = bytes(1024)          # what the page keeps alive
        bus.listeners[number] = self

    def on_event(self):
        Page.handled += 1                # work for a page that nobody sees

    def close(self, clean):
        if clean:
            del self.bus.listeners[self.number]     # cut the path from the root

def run(clean):
    bus, Page.handled = Bus(), 0
    for number in range(1000):
        page = Page(bus, number)
        page.close(clean)
    del page                             # now only the bus can hold pages
    kb = sum(len(p.rows) for p in bus.listeners.values()) // 1024
    bus.publish()
    print(f"{len(bus.listeners)} pages held, {kb} KB, one event runs {Page.handled} handlers")

run(False)
run(True)
```

```java
import java.util.*;

public class Main {
    static class Bus {
        final Map<Integer, Page> listeners = new HashMap<>();    // lives as long as the program
        void publish() { listeners.values().forEach(Page::onEvent); }
    }

    static class Page implements AutoCloseable {
        static int handled;
        final Bus bus;
        final int number;
        final boolean clean;
        final byte[] rows = new byte[1024];                      // what the page keeps alive

        Page(Bus bus, int number, boolean clean) {
            this.bus = bus; this.number = number; this.clean = clean;
            bus.listeners.put(number, this);
        }
        void onEvent() { handled++; }                            // work for a page nobody sees
        @Override public void close() {
            if (clean) bus.listeners.remove(number);             // cut the path from the root
        }
    }

    static void run(boolean clean) {
        var bus = new Bus();
        Page.handled = 0;
        for (int number = 0; number < 1000; number++) {
            try (var page = new Page(bus, number, clean)) {
                assert page.rows.length == 1024;                 // the user reads the page
            }
        }
        int kb = bus.listeners.values().stream().mapToInt(p -> p.rows.length).sum() / 1024;
        bus.publish();
        System.out.printf("%d pages held, %d KB, one event runs %d handlers%n",
            bus.listeners.size(), kb, Page.handled);
    }

    public static void main(String[] args) {
        run(false);
        run(true);
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <memory>
#include <vector>

struct Page {
    static inline int handled = 0;
    std::vector<char> rows = std::vector<char>(1024);    // what the page keeps alive
    void on_event() { handled++; }                       // work for a page that nobody sees
};

struct Bus {                                             // lives as long as the program
    std::map<int, std::shared_ptr<Page>> listeners;      // shared_ptr: the bus is an owner too
    void publish() { for (auto& [number, page] : listeners) page->on_event(); }
};

void run(bool clean) {
    Bus bus;
    Page::handled = 0;
    for (int number = 0; number < 1000; number++) {
        auto page = std::make_shared<Page>();
        bus.listeners[number] = page;
        if (clean) bus.listeners.erase(number);          // cut the path from the bus
    }                                                    // page ends here, the object may not
    size_t bytes = 0;
    for (auto& [number, page] : bus.listeners) bytes += page->rows.size();
    bus.publish();
    std::cout << bus.listeners.size() << " pages held, " << bytes / 1024
              << " KB, one event runs " << Page::handled << " handlers\n";
}

int main() {
    run(false);
    run(true);
}
```

```go
package main

import "fmt"

type Page struct{ rows []byte } // rows: what the page keeps alive

type Bus struct { // lives as long as the program
	listeners map[int]*Page
	handled   int
}

// Subscribe returns the function that undoes it, so the caller cannot overlook it easily.
func (b *Bus) Subscribe(number int, p *Page) (cancel func()) {
	b.listeners[number] = p
	return func() { delete(b.listeners, number) } // cuts the path from the root
}

func (b *Bus) Publish() {
	for range b.listeners {
		b.handled++ // work for a page that nobody sees
	}
}

func open(b *Bus, number int, clean bool) {
	cancel := b.Subscribe(number, &Page{make([]byte, 1024)})
	if clean {
		defer cancel()
	}
}

func run(clean bool) {
	bus := &Bus{listeners: map[int]*Page{}}
	for number := range 1000 {
		open(bus, number, clean)
	}
	bytes := 0
	for _, p := range bus.listeners {
		bytes += len(p.rows)
	}
	bus.Publish()
	fmt.Printf("%d pages held, %d KB, one event runs %d handlers\n",
		len(bus.listeners), bytes/1024, bus.handled)
}

func main() {
	run(false)
	run(true)
}
```

```js
class Bus {
  constructor() { this.listeners = new Map(); }   // lives as long as the program
  publish() { for (const page of this.listeners.values()) page.onEvent(); }
}

class Page {
  static handled = 0;
  constructor(bus, number) {
    this.bus = bus;
    this.number = number;
    this.rows = new Uint8Array(1024);             // what the page keeps alive
    bus.listeners.set(number, this);
  }
  onEvent() { Page.handled++; }                   // work for a page that nobody sees
  close(clean) {
    if (clean) this.bus.listeners.delete(this.number);   // cut the path from the root
  }
}

function run(clean) {
  const bus = new Bus();
  Page.handled = 0;
  for (let number = 0; number < 1000; number++) new Page(bus, number).close(clean);
  let bytes = 0;
  for (const page of bus.listeners.values()) bytes += page.rows.length;
  bus.publish();
  console.log(`${bus.listeners.size} pages held, ${bytes / 1024} KB, ` +
    `one event runs ${Page.handled} handlers`);
}

run(false);
run(true);
```

```output
1000 pages held, 1000 KB, one event runs 1000 handlers
0 pages held, 0 KB, one event runs 0 handlers
```

The leak costs time too: each event runs 1,000 handlers for pages that nobody sees.

**What differs between the languages.** C++ shows that a [[smart-pointer]] does not prevent this leak: the bus owns a share, so the page stays. In C++ you can also lose memory in the classic way, with `new` and no `delete`. In Go, a goroutine that waits forever on a channel is a leak of its own, because its stack is a root. In the browser, a removed page element stays alive if a script still refers to it.

## What goes wrong
- **"More memory will fix it."** It buys time. Fix: find the path to the root.
- **The stack trace of `OutOfMemoryError` is blamed.** The error hits whoever asks next, often innocent code. Fix: start the JVM with `-XX:+HeapDumpOnOutOfMemoryError` and read the dump.
- **A dump at a bad moment.** The JVM stands still while it writes, and the file contains customer data. Fix: take the server out of traffic first, and protect the file.
- **The heap is flat, but the process grows.** Then the leak is outside the heap: direct buffers, native libraries or threads. At the end, the [[oom-killer]] stops the process. Fix: start with `-XX:NativeMemoryTracking=summary` and read the areas with `jcmd`. If the process is much larger than this total, suspect a native library.

| Choose | When |
|---|---|
| Size limit and expiry | Caches. An [[lru]] rule decides what leaves |
| Remove in `close` or `finally` | Listeners, thread-local values |
| Weak reference | Extra data about an object that somebody else owns |

## One level deeper
**Weak references.** A normal reference keeps an object alive. A `WeakReference` does not. If only weak references are left, the collector may take the object, and `get()` then returns `null`. JavaScript has `WeakRef`, Python has `weakref`. Java's `WeakHashMap` and JavaScript's `WeakMap` attach data to a key without keeping the key alive.

They have traps. `WeakHashMap` holds its **keys** weakly but its **values** strongly. If a value points to its own key, the entry never leaves. JavaScript's `WeakMap` does not have this problem. And if you register a lambda as a weak listener and nobody else holds it, it can disappear at the next collection. Then events are silently lost.

**Not each growing line is a leak.** A cache fills until its limit. A JVM may use the heap it was given before it collects the old generation. Many runtimes also keep free memory and do not return it to the operating system at once.

**The subtle point:** ask for the owner of each reference and for its lifetime. A leak appears when a long-lived object refers to a short-lived one. The other direction is harmless.

## Check yourself
? How can Java leak memory although it has a garbage collector?
! The collector frees only unreachable objects. If a static map or a listener list still refers to an object, it stays, even if no code will ever use it again.

? What is the difference between shallow and retained size?
! Shallow size is the object alone. Retained size is all memory that would become free if this object went away. To find a leak, sort by retained size.

? Memory use climbs from 1 to 3 GB and falls back to 1 GB, again and again. Is this a leak?
! No. The low point is stable, so the collector frees everything that is not needed. A leak shows as low points that rise.

? A service dies every nine hours. After the heap was doubled, it dies every twenty hours. What does this tell you, and what is the next step?
! The time grows with the heap, so something fills it at a steady rate. That fits a leak. Take two histograms some minutes apart, find your own class that grows, and follow its path to the root in a heap dump.
