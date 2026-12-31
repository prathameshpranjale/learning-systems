short: With observer, an object keeps a list of listeners and calls each one when something changes. It does not know what they do. Publish/subscribe puts a broker between the two sides.
lessons: lld-patterns/6, lld-patterns/15, lld-patterns/8
---
## In plain words
You want a book that is sold out. You could ask the shop every day. Or you leave your phone number, and the shop calls everybody on its list when the book arrives. The shop does not need to know why you want the book. You can also call and say: take me off the list.

In the **observer pattern**, an object called the *subject* keeps a list of *observers*, also called listeners. When its state changes, it calls each of them. New reactions are added to the list, and the subject does not change.

**Publish/subscribe** (pub/sub) is the same idea with a third party in the middle. The sender gives a message to a broker, and the broker passes it on.

## Why it exists
A warehouse changes the stock level of a product. The web page must show the new number, a mail must go out, and below 5 pieces somebody must order more. The direct solution is this:

```js
setLevel(n) {
  this.level = n;
  this.page.show(n);
  this.mailer.send(n);
  this.purchasing.check(n);
}
```

Now the stock class knows three other parts of the program. You cannot test it without a mailer. Every new reaction changes a class that was finished. The dependency points the wrong way: the simple, stable thing depends on the changing things around it.

The other way is polling: the page asks "has it changed?" every second. That costs work when nothing happens, and it reacts up to one second late.

## How it works
```graph
node Stock 0 1
node Listener list 1 1 store
node Page 3 0
node Mail 3 1
node Purchasing 3 2
Stock -> Listener list: 1. read
Listener list -> Page: 2. level(4)
Listener list -> Mail: 3. level(4)
Listener list -> Purchasing: 4. level(4)
```

1. **Subscribe.** A listener gives the subject a function, or an object with an agreed method. This works through [[polymorphism]]: the subject knows only the interface.
2. **Keep the way out.** The subject returns something that ends the subscription, for example a function.
3. **Change first, then notify.** The subject finishes its own change. Only then does it call the listeners, so they never see a half-changed object.
4. **Go through a copy of the list.** A listener may unsubscribe during the call. The copy keeps the loop correct.
5. **Protect each call.** An error in one listener must not stop the others.

**Push or pull?** With push, the message carries the data: `level(4)`. With pull, it only says "changed", and the listener asks for what it needs. Push is simpler for small data.

The list in the picture is only data. The subject walks through it and makes calls 2, 3 and 4 itself. These calls are ordinary function calls. They run one after the other, in the thread of the subject. `setLevel` returns only when the last listener has finished. The pattern separates *knowledge*, not *time*.

### Observer or publish/subscribe
| | Observer | Pub/sub with a broker |
|---|---|---|
| Where | Inside one process | Between processes or servers |
| Who holds the list | The subject | The broker |
| Speed of the sender | Waits for all listeners | Waits only for the broker |
| After a crash | The notification is lost | Depends on the broker: may be stored |

## Worked example
Why the copy? A list holds three listeners. `Purchasing` orders once and then unsubscribes, during its own call. The loop uses an index and **no** copy.

| Step | Index | List | Called |
|---|---|---|---|
| 1 | 0 | Page, Purchasing, Audit | Page |
| 2 | 1 | Page, Purchasing, Audit | Purchasing, which removes itself |
| 3 | 2 | Page, Audit | nobody: index 2 is behind the end |

Audit moved from place 2 to place 1, and the loop had already passed place 1. So Audit misses this one event. There is no error message. With a copy, the loop still sees all three names, and Audit is called in step 3.

The copy has a price. If Page removes *Audit* during the call, Audit is still in the copy and gets this one last event. A listener must therefore tolerate a call shortly after it was removed. Node.js documents the same behaviour for its `EventEmitter`.

## In code
Four listeners watch a stock level. The mail listener always fails. Purchasing orders at the first level below 5 and leaves the list during the notification. Audit comes after it and must not be skipped.

```python
class Stock:
    def __init__(self):
        self._listeners = []

    def subscribe(self, fn):
        self._listeners.append(fn)
        # The caller keeps this to leave. A second call does nothing.
        return lambda: fn in self._listeners and self._listeners.remove(fn)

    def set_level(self, level):
        print("level", level)
        for fn in list(self._listeners):                # a copy: a listener may leave now
            try:
                fn(level)
            except Exception as e:                      # one failure must not stop the others
                print("  listener failed:", e)

def mail(level):
    raise ConnectionError("no network")

def purchasing(level):
    if level < 5:
        print("  purchasing orders 20")
        stop()                                          # once is enough

stock = Stock()
stock.subscribe(lambda level: print("  page shows", level))
stock.subscribe(mail)
stop = stock.subscribe(purchasing)
stock.subscribe(lambda level: print("  audit writes", level))
for level in (8, 4, 3):
    stock.set_level(level)
```

```java
import java.util.*;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.IntConsumer;

public class Main {
    static class Stock {
        // Its iterator always works on the list as it was when the loop began
        private final List<IntConsumer> listeners = new CopyOnWriteArrayList<>();

        Runnable subscribe(IntConsumer fn) {
            listeners.add(fn);
            return () -> listeners.remove(fn);          // the caller keeps this to leave
        }

        void setLevel(int level) {
            System.out.println("level " + level);
            for (IntConsumer fn : listeners) {
                try {
                    fn.accept(level);
                } catch (RuntimeException e) {          // one failure must not stop the others
                    System.out.println("  listener failed: " + e.getMessage());
                }
            }
        }
    }

    static Runnable stop;

    public static void main(String[] args) {
        var stock = new Stock();
        stock.subscribe(level -> System.out.println("  page shows " + level));
        stock.subscribe(level -> { throw new IllegalStateException("no network"); });
        stop = stock.subscribe(level -> {
            if (level < 5) {
                System.out.println("  purchasing orders 20");
                stop.run();                             // once is enough
            }
        });
        stock.subscribe(level -> System.out.println("  audit writes " + level));
        for (int level : new int[] {8, 4, 3}) stock.setLevel(level);
    }
}
```

```cpp
#include <functional>
#include <iostream>
#include <map>
#include <stdexcept>

class Stock {
    using Listener = std::function<void(int)>;
    std::map<int, Listener> listeners;                  // ordered by id, so by time of subscription
    int next_id = 0;
public:
    std::function<void()> subscribe(Listener fn) {
        int id = next_id++;                             // functions cannot be compared, ids can
        listeners[id] = std::move(fn);
        return [this, id] { listeners.erase(id); };     // the caller keeps this to leave
    }
    void set_level(int level) {
        std::cout << "level " << level << "\n";
        const auto copy = listeners;                    // a listener may leave now
        for (const auto& [id, fn] : copy) {
            try {
                fn(level);
            } catch (const std::exception& e) {         // one failure must not stop the others
                std::cout << "  listener failed: " << e.what() << "\n";
            }
        }
    }
};

int main() {
    Stock stock;
    std::function<void()> stop;
    stock.subscribe([](int level) { std::cout << "  page shows " << level << "\n"; });
    stock.subscribe([](int) { throw std::runtime_error("no network"); });
    stop = stock.subscribe([&stop](int level) {
        if (level < 5) {
            std::cout << "  purchasing orders 20\n";
            stop();                                     // once is enough
        }
    });
    stock.subscribe([](int level) { std::cout << "  audit writes " << level << "\n"; });
    for (int level : {8, 4, 3}) stock.set_level(level);
}
```

```go
package main

import (
	"errors"
	"fmt"
	"slices"
)

type Listener func(level int) error

type Stock struct {
	listeners []*Listener // pointers, because Go cannot compare functions
}

func (s *Stock) Subscribe(fn Listener) (stop func()) {
	p := &fn
	s.listeners = append(s.listeners, p)
	return func() { // the caller keeps this to leave
		s.listeners = slices.DeleteFunc(s.listeners, func(x *Listener) bool { return x == p })
	}
}

func (s *Stock) SetLevel(level int) {
	fmt.Println("level", level)
	for _, fn := range slices.Clone(s.listeners) { // a copy: a listener may leave now
		if err := (*fn)(level); err != nil { // one failure must not stop the others
			fmt.Println("  listener failed:", err)
		}
	}
}

func main() {
	show := func(text string) Listener {
		return func(level int) error { fmt.Println(text, level); return nil }
	}
	stock := &Stock{}
	stock.Subscribe(show("  page shows"))
	stock.Subscribe(func(int) error { return errors.New("no network") })
	var stop func()
	stop = stock.Subscribe(func(level int) error {
		if level < 5 {
			fmt.Println("  purchasing orders 20")
			stop() // once is enough
		}
		return nil
	})
	stock.Subscribe(show("  audit writes"))
	for _, level := range []int{8, 4, 3} {
		stock.SetLevel(level)
	}
}
```

```js
class Stock {
  #listeners = [];

  subscribe(fn) {
    this.#listeners.push(fn);
    return () => {                                      // the caller keeps this to leave
      const i = this.#listeners.indexOf(fn);
      if (i >= 0) this.#listeners.splice(i, 1);
    };
  }
  setLevel(level) {
    console.log('level', level);
    for (const fn of [...this.#listeners]) {            // a copy: a listener may leave now
      try {
        fn(level);
      } catch (e) {                                     // one failure must not stop the others
        console.log('  listener failed:', e.message);
      }
    }
  }
}

const stock = new Stock();
stock.subscribe(level => console.log('  page shows', level));
stock.subscribe(() => { throw new Error('no network'); });
const stop = stock.subscribe(level => {
  if (level < 5) {
    console.log('  purchasing orders 20');
    stop();                                             // once is enough
  }
});
stock.subscribe(level => console.log('  audit writes', level));
for (const level of [8, 4, 3]) stock.setLevel(level);
```

```output
level 8
  page shows 8
  listener failed: no network
  audit writes 8
level 4
  page shows 4
  listener failed: no network
  purchasing orders 20
  audit writes 4
level 3
  page shows 3
  listener failed: no network
  audit writes 3
```

**What differs between the languages.** Remove the copy and the results differ. Python and JavaScript skip Audit silently. In Go, `slices.DeleteFunc` moves Audit forward and sets the freed last place to `nil` (since Go 1.22). The running loop still visits that place, so the program stops with a nil pointer panic. A Java `ArrayList` normally throws `ConcurrentModificationException`, but when the *second to last* element is removed, as here, its loop just ends early. In C++, erasing the element that a loop stands on is undefined behaviour. C++ and Go cannot compare functions, so they need an id or a pointer to find the listener again.

## What goes wrong
- **The list keeps closed screens alive.** The subject lives long and holds every listener. Fix: unsubscribe when the screen closes. See [[memory-leak]].
- **One slow listener stops everything.** A mail server needs 3 seconds, and so does `setLevel`. Fix: the listener only puts a job into a queue and returns.
- **The message is sent, but the change is not saved.** The notification runs inside a [[transaction]], and then the transaction is rolled back. The customer already has the mail. Fix: notify after the commit, or use an [[outbox]].
- **A listener changes the subject.** This starts a notification inside a notification. Fix: listeners only react to others, or the subject puts nested events into a queue.

| Choose | When |
|---|---|
| A direct call | There is one reaction, and it belongs to the task |
| Observer | Several reactions in one process, losing one in a crash is acceptable |
| A [[message-queue]] | Other services, slow work, or the event must survive a crash |

## One level deeper
**Nested events arrive in the wrong order.** Listeners are A and B. The level becomes 4. A is called first and refills: it sets the level to 24. This inner notification calls A and B with 24. Then the outer loop continues and calls B with **4**. B shows 4 although the stock is 24. A queue inside the subject solves it: finish one event for all listeners, then start the next.

**Node.js** uses this pattern in its core. `EventEmitter.emit` calls the listeners synchronously, in the order in which they were added. More than 10 listeners for one event print a warning about a possible leak. The event `error` is special: without a listener for it, `emit` throws.

**Brokers differ in what they promise.** Redis Pub/Sub sends a message only to the clients that are connected at that moment and stores nothing. PostgreSQL has `LISTEN` and `NOTIFY`, and delivers a notification only when the transaction commits. That solves the rollback problem from above, but a client that is offline still misses it. A log such as Kafka stores events, and each reader continues at its own position. See [[event-log]].

**Debugging gets harder.** The code of `setLevel` does not show who reacts. A chain of three events cannot be read in one file. If a step *must* happen for the operation to be correct, call it directly.

## Check yourself
? What does the subject know about its listeners?
! Only the agreed interface, for example "a function that takes the level". It does not know their classes, their number or their purpose.

? Is the observer pattern asynchronous?
! Not by itself. The listeners are normal calls in the same thread, and the subject waits for them. It becomes asynchronous only when a listener or the subject hands the work to a queue or another thread.

? A listener that unsubscribes itself makes another listener miss one event. Why?
! The subject loops over the original list. Removing one entry moves the later ones forward, and the loop jumps over the next one. Loop over a copy.

? After some hours, one click updates the same table 30 times. What do you suspect?
! The code subscribes each time the page opens and never unsubscribes. The subject now holds 30 listeners, most of them from closed pages. End the subscription when the page closes, and warn when the number of listeners grows.

? An order must reserve stock, or it must fail. Would you do this with an observer?
! No. The reservation is part of the operation, and its error must stop the order. With an observer, the error would be caught and the order would continue. Call it directly, and use observers for reactions that may fail alone.
