short: Four patterns put an object in front of another one. A decorator adds behaviour, a proxy controls access, an adapter changes the interface, and a facade gives one simple entry to many parts.
lessons: lld-patterns/5, lld-patterns/8, lld-patterns/15, java/15
---
## In plain words
You travel with a phone and its charger. In another country the plug does not fit, so you add an **adapter**: other shape, same current. A power strip with surge protection has the same socket as the wall, but it adds protection: a **decorator**. A socket in a hotel room that works only with your key card looks normal, but it controls who gets power: a **proxy**. And at the reception, one person arranges the taxi, the room and the breakfast for you: a **facade**.

In code, all four are objects that stand between a caller and the real work, and pass calls on. They differ in one question: *why* do they stand there?

## Why it exists
A program reads product names from a store. Now you want to count the calls, keep results in a cache, write a log and retry after errors, in any mix.

With inheritance you write `CachedStore`, `LoggedStore`, `CachedLoggedStore` and so on. Four extras that are on or off give 2 × 2 × 2 × 2 = **16** combinations. With decorators you write 4 small classes and put them together where you need them. This is [[composition]]: an object *has* another object, instead of *being* a special kind of it.

The other way is to put everything into the store class. Then it does five jobs, and you cannot test the cache without the database.

## How it works
```graph
node Caller 0 0 user
node Counter 1 0
node Cache 2 0
node Adapter 3 0
node Old database 4 0 store
Caller -> Counter: get(7)
Counter -> Cache: get(7)
Cache -> Adapter: get(7)
Adapter -> Old database: readRecord(7)
```

A **decorator** follows three rules:

1. It implements the same interface as the object inside. The caller sees no difference.
2. It holds a reference to the inner object, given in the constructor. It knows only the interface, so the inner object can be another decorator.
3. It does its own part before or after the inner call. It may also skip the inner call, as a cache does.

The other three have the same shape and another purpose:

| Pattern | Interface | Purpose | Example |
|---|---|---|---|
| Decorator | same as inside | adds something, can be stacked | `BufferedInputStream` in Java |
| Proxy | same as inside | decides if, when or where the call happens | access check, lazy loading, remote call |
| Adapter | different | makes an existing class fit | `InputStreamReader`: bytes to characters |
| Facade | new and smaller | hides several parts and their order | `checkout()` over stock, payment and mail |

The border between decorator and proxy is not sharp. A cache can carry both names. A useful sign is who builds it. The caller puts decorators together on purpose. A proxy often creates or finds the real object itself, and the caller may not know that it is there.

## Worked example
**The order of the layers changes the result.** A product costs 1000. One layer adds 50 for shipping. Another takes 10% off.

| Built as | Calculation | Price |
|---|---|---|
| Discount(Shipping(product)) | (1000 + 50) × 0.9 | 945 |
| Shipping(Discount(product)) | 1000 × 0.9 + 50 | 950 |

Read such an expression from the inside to the outside. Both results are correct programs. Only one is what the shop wants.

**The same with a counter and a cache.** The caller asks for the products 7, 7, 9, 7.

| Request | Cache | Counter outside the cache | Counter inside the cache |
|---|---|---|---|
| 7 | miss | 1 | 1 |
| 7 | hit | 2 | 1 |
| 9 | miss | 3 | 2 |
| 7 | hit | 4 | 2 |

Outside, the counter answers "how often do users ask?" Inside, it answers "how often do we disturb the database?"

## In code
The program builds the table above. The old database has a different method and returns text such as `7;lamp`, so an adapter makes it fit. Counter and cache are decorators. The two stacks use the same classes in a different order.

```python
class OldDatabase:                      # a class that we cannot change
    def read_record(self, number):
        return {7: "7;lamp", 9: "9;chair"}[number]

class Adapter:                          # other interface outside, old one inside
    def __init__(self, db):
        self.db = db
    def get(self, key):
        return self.db.read_record(int(key)).split(";")[1]

class Cache:                            # same interface on both sides
    def __init__(self, inner):
        self.inner, self.data = inner, {}
    def get(self, key):
        if key not in self.data:
            self.data[key] = self.inner.get(key)
        return self.data[key]

class Counter:
    def __init__(self, inner):
        self.inner, self.calls = inner, 0
    def get(self, key):
        self.calls += 1
        return self.inner.get(key)

def run(title, store, counter):
    names = [store.get(key) for key in ("7", "7", "9", "7")]
    print(f"{title}: {' '.join(names)}, counted {counter.calls}")

outside = Counter(Cache(Adapter(OldDatabase())))
run("counter outside", outside, outside)

inside = Counter(Adapter(OldDatabase()))
run("counter inside", Cache(inside), inside)
```

```java
import java.util.*;

public class Main {
    interface Store { String get(String key); }

    static class OldDatabase {                          // a class that we cannot change
        String readRecord(int number) { return number == 7 ? "7;lamp" : "9;chair"; }
    }

    record Adapter(OldDatabase db) implements Store {   // other interface outside, old one inside
        public String get(String key) {
            return db.readRecord(Integer.parseInt(key)).split(";")[1];
        }
    }

    static class Cache implements Store {               // same interface on both sides
        private final Store inner;
        private final Map<String, String> data = new HashMap<>();
        Cache(Store inner) { this.inner = inner; }
        public String get(String key) { return data.computeIfAbsent(key, inner::get); }
    }

    static class Counter implements Store {
        private final Store inner;
        int calls = 0;
        Counter(Store inner) { this.inner = inner; }
        public String get(String key) { calls++; return inner.get(key); }
    }

    static void run(String title, Store store, Counter counter) {
        var names = new ArrayList<String>();
        for (String key : List.of("7", "7", "9", "7")) names.add(store.get(key));
        System.out.println(title + ": " + String.join(" ", names) + ", counted " + counter.calls);
    }

    public static void main(String[] args) {
        var outside = new Counter(new Cache(new Adapter(new OldDatabase())));
        run("counter outside", outside, outside);

        var inside = new Counter(new Adapter(new OldDatabase()));
        run("counter inside", new Cache(inside), inside);
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <string>

struct Store {
    virtual ~Store() = default;
    virtual std::string get(const std::string& key) = 0;
};
struct OldDatabase {                                    // a class that we cannot change
    std::string read_record(int number) const { return number == 7 ? "7;lamp" : "9;chair"; }
};
class Adapter : public Store {                          // other interface outside, old one inside
    OldDatabase& db;
public:
    explicit Adapter(OldDatabase& d) : db(d) {}
    std::string get(const std::string& key) override {
        std::string record = db.read_record(std::stoi(key));
        return record.substr(record.find(';') + 1);
    }
};
class Cache : public Store {                            // same interface on both sides
    Store& inner;
    std::map<std::string, std::string> data;
public:
    explicit Cache(Store& s) : inner(s) {}
    std::string get(const std::string& key) override {
        auto it = data.find(key);
        if (it == data.end()) it = data.emplace(key, inner.get(key)).first;
        return it->second;
    }
};
class Counter : public Store {
    Store& inner;
public:
    int calls = 0;
    explicit Counter(Store& s) : inner(s) {}
    std::string get(const std::string& key) override { ++calls; return inner.get(key); }
};
void run(const std::string& title, Store& store, const Counter& counter) {
    std::cout << title << ":";
    for (const char* key : {"7", "7", "9", "7"}) std::cout << " " << store.get(key);
    std::cout << ", counted " << counter.calls << "\n";
}
int main() {
    OldDatabase db;
    Adapter adapter(db);
    Cache cache(adapter);
    Counter outside(cache);
    run("counter outside", outside, outside);
    Counter inside(adapter);
    Cache cache2(inside);
    run("counter inside", cache2, inside);
}
```

```go
package main

import (
	"fmt"
	"strconv"
	"strings"
)

type Store interface{ Get(key string) string }

type OldDatabase struct{} // a type that we cannot change

func (OldDatabase) ReadRecord(n int) string {
	return map[int]string{7: "7;lamp", 9: "9;chair"}[n]
}

type Adapter struct{ db OldDatabase } // other interface outside, old one inside

func (a Adapter) Get(key string) string {
	n, _ := strconv.Atoi(key) // the keys in this program are always numbers
	_, name, _ := strings.Cut(a.db.ReadRecord(n), ";")
	return name
}

type Cache struct { // same interface on both sides
	inner Store
	data  map[string]string
}

func (c Cache) Get(key string) string {
	if _, ok := c.data[key]; !ok {
		c.data[key] = c.inner.Get(key)
	}
	return c.data[key]
}

type Counter struct {
	inner Store
	calls int
}

func (c *Counter) Get(key string) string { c.calls++; return c.inner.Get(key) }

func run(title string, store Store, counter *Counter) {
	names := []string{store.Get("7"), store.Get("7"), store.Get("9"), store.Get("7")}
	fmt.Printf("%s: %s, counted %d\n", title, strings.Join(names, " "), counter.calls)
}

func main() {
	outside := &Counter{inner: Cache{Adapter{}, map[string]string{}}}
	run("counter outside", outside, outside)
	inside := &Counter{inner: Adapter{}}
	run("counter inside", Cache{inside, map[string]string{}}, inside)
}
```

```js
class OldDatabase {                     // a class that we cannot change
  readRecord(number) { return { 7: '7;lamp', 9: '9;chair' }[number]; }
}

class Adapter {                         // other interface outside, old one inside
  constructor(db) { this.db = db; }
  get(key) { return this.db.readRecord(Number(key)).split(';')[1]; }
}

class Cache {                           // same interface on both sides
  data = new Map();
  constructor(inner) { this.inner = inner; }
  get(key) {
    if (!this.data.has(key)) this.data.set(key, this.inner.get(key));
    return this.data.get(key);
  }
}

class Counter {
  calls = 0;
  constructor(inner) { this.inner = inner; }
  get(key) { this.calls++; return this.inner.get(key); }
}

function run(title, store, counter) {
  const names = ['7', '7', '9', '7'].map(key => store.get(key));
  console.log(`${title}: ${names.join(' ')}, counted ${counter.calls}`);
}

const outside = new Counter(new Cache(new Adapter(new OldDatabase())));
run('counter outside', outside, outside);

const inside = new Counter(new Adapter(new OldDatabase()));
run('counter inside', new Cache(inside), inside);
```

```output
counter outside: lamp lamp chair lamp, counted 4
counter inside: lamp lamp chair lamp, counted 2
```

**What differs between the languages.** Java and C++ name the shared interface. Go names it too, but `Adapter` never says that it implements `Store`: the right method is enough, and the compiler checks it. In Python and JavaScript nothing checks it before the call. The `@name` syntax of Python is the same idea for functions: `@log` above `def f` means `f = log(f)`. It happens once, at the definition, so every caller gets the wrapped version. See [[closure]]. The C++ version holds references, so the inner objects must live longer than the outer ones.

## What goes wrong
- **Wrong order.** A retry outside a transaction starts a new transaction for each try. A retry inside repeats a statement in a transaction that may already be broken. Fix: normally put the retry outside, and test the order.
- **A call inside the object skips the wrapper.** `saveAll()` calls `this.save()`. `this` is the inner object, so nothing that wraps `save` runs. Fix: move `save` to another object, or wrap at the outer method.
- **The adapter leaks the vendor.** It converts the data but lets `VendorTimeoutException` through. All callers then depend on the vendor. Fix: translate errors and units too.
- **The facade grows into a god class.** It starts with the order of the calls and ends with all business rules. Fix: rules stay in the parts.
- **The wrapper hides the object.** Code that checks the exact class of the object fails, because it sees the decorator. Fix: depend on the interface.

## One level deeper
**Java I/O** shows the value of one layer. Reading a file of 1 MiB byte by byte from a `FileInputStream` needs about 1,048,576 calls to the operating system. With a `BufferedInputStream` around it, whose default buffer is 8,192 bytes, it needs about 1,048,576 / 8,192 = 128. The reading code does not change.

**Spring** creates proxies at run time for features such as `@Transactional`. If the class implements an interface, Spring can use a JDK proxy, which implements the same interfaces. Otherwise it creates a subclass with the library CGLIB. Spring Boot uses the subclass by default, even if there is an interface. A subclass can only change methods that it may override, so a `final` method gets no transaction. The rule about `this` from above applies to both kinds. See [[dependency-container]].

**Connection pools** use a proxy to change the meaning of one method. The program calls `close()` on a connection as usual. The proxy does not close it, but gives it back to the [[connection-pool]].

**Views are decorators too.** `Collections.unmodifiableList(list)` copies nothing. It refuses writes, but if somebody changes the original list, the change is visible through the wrapper. For a real copy, use `List.copyOf`.

The same idea works between machines. A [[reverse-proxy]] speaks HTTP on both sides and adds caching, TLS or access checks. Nobody behind it must change.

## Check yourself
? Decorator and adapter both wrap an object. What is the difference?
! A decorator keeps the interface and adds behaviour. An adapter changes the interface and should add nothing. So decorators can be stacked in any number, and usually one adapter is enough.

? You wrap a store with a cache and a log. The log shows only a few lines per minute, although there are many users. Why?
! The log is inside the cache. Most requests are hits and never reach it. Put the log outside if you want to see all requests.

? A Spring method has `@Transactional`, but its changes are not rolled back after an error. It is called from another method of the same class. Explain.
! The transaction starts in the proxy around the object. A call through `this` goes directly to the inner object and never passes the proxy, so there is no transaction. Move the method to another bean, or put the annotation on the outer method.

? When is a facade the right answer, and what must it not do?
! When many callers need the same few calls in the same order. It should coordinate the parts. It should not contain their rules, and it should not forbid direct use of the parts for special cases.
