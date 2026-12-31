short: A factory is code whose job is to choose and create the right object, so that callers do not name concrete classes. A builder collects many settings step by step, checks them together, and then creates one finished object.
lessons: lld-patterns/4, lld-patterns/15
---
## In plain words
At a pharmacy you hand over a prescription. The pharmacist picks the right box from hundreds. You do not know the shelf or the producer. That is a **factory**: you say what you need, and it decides which object you get.

At a kitchen shop you fill in an order form: width, colour, handles. Some lines may stay empty. At the end somebody checks the whole form, and only then the kitchen is made. That is a **builder**.

Both move the creation of an object out of the code that uses it. A factory answers "**which** class?". A builder answers "**with which settings**?".

## Why it exists
`new` names one concrete class. That is fine for a simple value. It hurts in two cases.

**The choice depends on data.** A client waits between retries, and a settings file says how: always 200 ms, or doubling. If five places read the setting and contain the same `if`, a third policy means five edits, and one is forgotten.

**There are many settings.** Take `new Request("POST", "/orders", "{}", 500, 3, true)`. Is 500 the timeout or the number of retries? Two numbers in the wrong order compile and fail in production. With five optional settings there are 2 x 2 x 2 x 2 x 2 = 32 combinations of present and missing, and no one wants to write a constructor for each.

## How it works
Four forms share these two ideas.

- **Simple factory.** One function takes a name or a setting and returns an object behind an interface. The callers rely on [[polymorphism]]: they know the interface, not the class. This is what most people mean by "factory".
- **Factory method.** A parent class contains a process and calls its own method `createX()` in the middle. A subclass overrides this method and so decides the class.
- **Abstract factory.** One object with several creation methods whose products must match, for example a button and a menu for the same desktop system.
- **Builder.** An object with one method per setting. Each returns the builder itself, so that calls can be chained. `build()` checks all settings together and creates the result.

```graph
node Caller 0 0
node Factory 1.5 0
node Known names 3 0 store
node WaitPolicy 0 1.5
node FixedWait 1.5 1.5
node DoublingWait 3 1.5
Caller -> Factory: "doubling:100:500"
Factory -> Known names: looks up
Factory -> FixedWait: creates this
Factory -> DoublingWait: or this
FixedWait --> WaitPolicy
Caller -> WaitPolicy: uses only this
```

Both classes implement `WaitPolicy`; the arrow from `DoublingWait` is left out. The factory is the only place that names them. A new policy is one new class and one new line in the factory.

The life of a builder has two phases:

```flow
new builder > set method > set retries > build() checks all > finished request
```

Before `build()` the object is incomplete, and nobody else sees it. After it the result does not change any more. An incomplete request can therefore never reach the code that sends it.

## Worked example
The setting is `doubling:100:500`: start with 100 ms, double each time, never wait more than 500 ms.

| Step | What happens |
|---|---|
| 1. Split at ":" | name `doubling`, numbers 100 and 500 |
| 2. Look the name up | found, needs two numbers |
| 3. Create | DoublingWait(first 100, limit 500) |
| 4. Return | the caller gets a WaitPolicy |

The caller now asks for the wait before each retry:

| Retry | 100 x 2^n | Wait |
|---|---|---|
| 0 | 100 | 100 |
| 1 | 200 | 200 |
| 2 | 400 | 400 |
| 3 | 800 | 500 (limit) |

The sum is 100 + 200 + 400 + 500 = 1,200 ms. Doubling waits are explained in [[retry-backoff]].

Now the builder. A request with method GET and a body is set step by step. Each single setting is valid. Only the **combination** breaks the rule of this client. That is why the check belongs in `build()`, not into the methods before it.

## In code
A factory for wait policies and a request with optional settings. Each language uses its own usual form of a builder. The programs do not check the numbers inside a setting. Real code must.

```python
from dataclasses import dataclass

class FixedWait:
    def __init__(self, ms): self.ms = ms
    def wait(self, retry): return self.ms

class DoublingWait:
    def __init__(self, first, limit): self.first, self.limit = first, limit
    def wait(self, retry): return min(self.limit, self.first * 2 ** retry)

POLICIES = {"fixed": FixedWait, "doubling": DoublingWait}   # a class is already a factory

def wait_policy(setting):
    name, *numbers = setting.split(":")
    if name not in POLICIES:
        raise ValueError(f"unknown policy {name}")
    return POLICIES[name](*map(int, numbers))

@dataclass(frozen=True, kw_only=True)       # named arguments and defaults replace the builder
class Request:
    method: str = "GET"
    path: str
    body: str = ""
    timeout: int = 1000
    retries: int = 0
    def __post_init__(self):                # the checks of build()
        if self.method == "GET" and self.body:
            raise ValueError("GET with a body")

for setting in ["fixed:200", "doubling:100:500", "random"]:
    try:
        policy = wait_policy(setting)
        print(setting, "->", *(policy.wait(n) for n in range(4)))
    except ValueError as e:
        print("error:", e)

r = Request(method="POST", path="/orders", body="{}", retries=3)
print(f"{r.method} {r.path} timeout={r.timeout} retries={r.retries}")
try:
    Request(path="/orders", body="{}")
except ValueError as e:
    print("error:", e)
```

```java
public class Main {
    interface WaitPolicy { int waitMs(int retry); }
    record FixedWait(int ms) implements WaitPolicy {
        public int waitMs(int retry) { return ms; }
    }
    record DoublingWait(int first, int limit) implements WaitPolicy {
        public int waitMs(int retry) { return Math.min(limit, first << retry); }
    }
    static WaitPolicy waitPolicy(String setting) {          // the only place that names the classes
        String[] p = setting.split(":");
        return switch (p[0]) {
            case "fixed" -> new FixedWait(Integer.parseInt(p[1]));
            case "doubling" -> new DoublingWait(Integer.parseInt(p[1]), Integer.parseInt(p[2]));
            default -> throw new IllegalArgumentException("unknown policy " + p[0]);
        };
    }

    record Request(String method, String path, String body, int timeout, int retries) {
        Request {                                           // runs inside build(), for every object
            if (method.equals("GET") && !body.isEmpty())
                throw new IllegalArgumentException("GET with a body");
        }
        static Builder to(String path) { return new Builder(path); }
        static class Builder {
            private final String path;                      // required, so it is asked first
            private String method = "GET", body = "";
            private int timeout = 1000, retries = 0;        // defaults in one place
            private Builder(String path) { this.path = path; }
            Builder post(String text) { method = "POST"; return body(text); }
            Builder body(String text) { body = text; return this; }
            Builder timeout(int ms) { timeout = ms; return this; }
            Builder retries(int n) { retries = n; return this; }
            Request build() { return new Request(method, path, body, timeout, retries); }
        }
    }

    public static void main(String[] args) {
        for (String setting : new String[] {"fixed:200", "doubling:100:500", "random"}) {
            try {
                WaitPolicy policy = waitPolicy(setting);
                var line = new StringBuilder(setting + " ->");
                for (int n = 0; n < 4; n++) line.append(" ").append(policy.waitMs(n));
                System.out.println(line);
            } catch (IllegalArgumentException e) { System.out.println("error: " + e.getMessage()); }
        }
        Request r = Request.to("/orders").post("{}").retries(3).build();
        System.out.println(r.method() + " " + r.path() + " timeout=" + r.timeout()
            + " retries=" + r.retries());
        try { Request.to("/orders").body("{}").build(); }
        catch (IllegalArgumentException e) { System.out.println("error: " + e.getMessage()); }
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <memory>
#include <sstream>
#include <stdexcept>
#include <string>
#include <utility>

struct WaitPolicy { virtual ~WaitPolicy() = default; virtual int wait(int retry) const = 0; };
struct FixedWait : WaitPolicy {
    int ms;
    explicit FixedWait(int m) : ms(m) {}
    int wait(int) const override { return ms; }
};
struct DoublingWait : WaitPolicy {
    int first, limit;
    DoublingWait(int f, int l) : first(f), limit(l) {}
    int wait(int retry) const override { return std::min(limit, first << retry); }
};
std::unique_ptr<WaitPolicy> wait_policy(const std::string& setting) {  // the caller owns the result
    std::istringstream in(setting);
    std::string name, a, b;
    std::getline(in, name, ':'); std::getline(in, a, ':'); std::getline(in, b, ':');
    if (name == "fixed") return std::make_unique<FixedWait>(std::stoi(a));
    if (name == "doubling") return std::make_unique<DoublingWait>(std::stoi(a), std::stoi(b));
    throw std::invalid_argument("unknown policy " + name);
}
struct Options { std::string method = "GET", path, body; int timeout = 1000, retries = 0; };
class Request {
    Options o;
public:
    explicit Request(Options given) : o(std::move(given)) {            // the checks of build()
        if (o.method == "GET" && !o.body.empty()) throw std::invalid_argument("GET with a body");
    }
    const Options& options() const { return o; }                       // read only
};

int main() {
    for (std::string setting : {"fixed:200", "doubling:100:500", "random"}) {
        try {
            auto policy = wait_policy(setting);
            std::cout << setting << " ->";
            for (int n = 0; n < 4; n++) std::cout << " " << policy->wait(n);
            std::cout << "\n";
        } catch (const std::invalid_argument& e) { std::cout << "error: " << e.what() << "\n"; }
    }
    Options post;                                                      // set only what differs
    post.method = "POST"; post.path = "/orders"; post.body = "{}"; post.retries = 3;
    const Request r(post);
    std::cout << r.options().method << " " << r.options().path << " timeout="
              << r.options().timeout << " retries=" << r.options().retries << "\n";
    post.method = "GET";
    try { Request bad(post); }
    catch (const std::invalid_argument& e) { std::cout << "error: " << e.what() << "\n"; }
}
```

```go
package main

import "fmt"

type WaitPolicy interface{ Wait(retry int) int }
type FixedWait struct{ ms int }
type DoublingWait struct{ first, limit int }

func (f FixedWait) Wait(int) int          { return f.ms }
func (d DoublingWait) Wait(retry int) int { return min(d.limit, d.first<<retry) }
func NewWaitPolicy(setting string) (WaitPolicy, error) { // the only place that names the types
	var a, b int
	if n, _ := fmt.Sscanf(setting, "fixed:%d", &a); n == 1 {
		return FixedWait{a}, nil
	}
	if n, _ := fmt.Sscanf(setting, "doubling:%d:%d", &a, &b); n == 2 {
		return DoublingWait{a, b}, nil
	}
	return nil, fmt.Errorf("unknown policy %s", setting)
}

type Request struct {
	method, path, body string
	timeout, retries   int
}
type Option func(*Request) // "functional options": the usual builder in Go

func Post(body string) Option { return func(r *Request) { r.method, r.body = "POST", body } }
func Body(body string) Option { return func(r *Request) { r.body = body } }
func Retries(n int) Option    { return func(r *Request) { r.retries = n } }

func NewRequest(path string, options ...Option) (*Request, error) {
	r := &Request{method: "GET", path: path, timeout: 1000} // defaults in one place
	for _, set := range options {
		set(r)
	}
	if r.method == "GET" && r.body != "" { // checks the settings together
		return nil, fmt.Errorf("GET with a body")
	}
	return r, nil
}

func main() {
	for _, setting := range []string{"fixed:200", "doubling:100:500", "random"} {
		if p, err := NewWaitPolicy(setting); err != nil {
			fmt.Println("error:", err)
		} else {
			fmt.Println(setting, "->", p.Wait(0), p.Wait(1), p.Wait(2), p.Wait(3))
		}
	}
	r, _ := NewRequest("/orders", Post("{}"), Retries(3))
	fmt.Printf("%s %s timeout=%d retries=%d\n", r.method, r.path, r.timeout, r.retries)
	_, err := NewRequest("/orders", Body("{}"))
	fmt.Println("error:", err)
}
```

```js
class FixedWait {
  constructor(ms) { this.ms = ms; }
  wait() { return this.ms; }
}
class DoublingWait {
  constructor(first, limit) { this.first = first; this.limit = limit; }
  wait(retry) { return Math.min(this.limit, this.first * 2 ** retry); }
}
const POLICIES = new Map([['fixed', FixedWait], ['doubling', DoublingWait]]);

function waitPolicy(setting) { // the only place that names the classes
  const [name, ...numbers] = setting.split(':');
  const Policy = POLICIES.get(name);
  if (!Policy) throw new Error(`unknown policy ${name}`);
  return new Policy(...numbers.map(Number));
}

// One options object with defaults replaces the builder
function createRequest({ method = 'GET', path, body = '', timeout = 1000, retries = 0 }) {
  if (method === 'GET' && body) throw new Error('GET with a body'); // the checks of build()
  return Object.freeze({ method, path, body, timeout, retries });
}

for (const setting of ['fixed:200', 'doubling:100:500', 'random']) {
  try {
    const policy = waitPolicy(setting);
    console.log(setting, '->', ...[0, 1, 2, 3].map(n => policy.wait(n)));
  } catch (e) { console.log('error:', e.message); }
}
const r = createRequest({ method: 'POST', path: '/orders', body: '{}', retries: 3 });
console.log(`${r.method} ${r.path} timeout=${r.timeout} retries=${r.retries}`);
try { createRequest({ path: '/orders', body: '{}' }); }
catch (e) { console.log('error:', e.message); }
```

```output
fixed:200 -> 200 200 200 200
doubling:100:500 -> 100 200 400 500
error: unknown policy random
POST /orders timeout=1000 retries=3
error: GET with a body
```

**What differs between the languages.** Python and JavaScript have default values and a way to name each setting in the call, so they need no builder. Java has neither, so it needs a builder class. Its check stands in the constructor of the record, which `build()` calls. So nobody can go around it with a direct `new Request(...)`. C++ uses a struct with default values, Go a list of small functions.

In C++ the factory returns a `std::unique_ptr`: it says who must free the object, and it prevents **slicing**, where a copy into a base class variable cuts off the fields of the subclass. In Go a constructor function returns an error as a second value, so do not ignore it in real code as `r, _` does here. In Java the method is called `waitMs`, to avoid confusion with the `wait` for threads that every object has.

One trap: `first << retry` doubles without looking at the limit. In Java and C++ with 32-bit numbers, 100 becomes negative at retry 25, and `min` then picks the negative number. Real code also limits `retry`.

## What goes wrong
- **A factory without a choice.** `UserFactory.create(name)` only calls `new User(name)`. It adds a file and no decision. Delete it.
- **The caller asks for the class afterwards.** `if (policy instanceof DoublingWait)` destroys the benefit. Add the needed behaviour to the interface.
- **Checks in the wrong place.** A builder without checks in `build()` is only a longer constructor call. Checks in single setters depend on the order of the calls.
- **One builder used for two objects.** The settings of the first object stay in the builder and appear in the second. Create a new builder for each object.
- **A mixed family.** A test uses the fake payment, but the real mail sender, and customers get mail. When parts must match, let one abstract factory create all of them.

| Choose | When |
|---|---|
| Plain `new` | One class, few required values |
| Simple factory | A setting or an input decides the class |
| Factory method | A framework owns the process, a subclass supplies one part |
| Abstract factory | Several products must match |
| Builder | Many optional settings, or a rule across several of them |

## One level deeper
**A factory may return an old object.** A constructor always makes a new one. `Integer.valueOf(100)` in Java returns a shared object, because values from -128 to 127 are always cached. So `==` on two such objects is true for 100 and usually false for 1000. This is the reason to compare with `equals`. A factory that always returns the same object is a [[singleton]].

**A factory may hide the class completely.** In Python, `Path("a.txt")` gives a `WindowsPath` on Windows and a `PosixPath` on Linux. In Java, `DriverManager.getConnection(url)` asks the registered database drivers which of them understands the URL. Your code never names the driver class.

**The trap in factory method.** Do not call the overridable `createX()` from the constructor of the parent. In Java the method of the subclass then runs **before** the fields of the subclass are set, so it normally sees null or 0. (Since JDK 25 a subclass may set fields before it calls `super(...)`.) In C++ the call does not reach the subclass at all: the version of the parent runs, and if the parent has none, the behaviour is undefined. Call it later, when the object is complete.

**Factory or injection?** If the object is known at the start of the program, create it in `main` and pass it in. That is [[dependency-inversion]], and no factory is needed. Inject a factory when the choice depends on data that arrives later, for example one policy per customer.

## Check yourself
? What is the difference between a factory and a builder?
! A factory chooses which class to create, usually in one call. A builder creates one known class from many settings, in several steps with a check at the end.

? How does an abstract factory differ from a factory method?
! A factory method creates one product, and a subclass decides which. An abstract factory is an object with several creation methods, and its products belong together.

? Why does Python code seldom contain a builder class?
! Named arguments and default values solve the same problem. The checks go into the constructor, or into `__post_init__` of a dataclass.

? After a change, the second of two requests suddenly carries the login header of the first. The code uses a builder. What do you suspect?
! The builder object was reused. It still holds the header of the first request. Create a new builder per request, or let each setting return a changed copy.
