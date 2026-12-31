short: A singleton is a class with exactly one object per process and one global way to reach it. The hard parts are creating it only once when several threads ask together, and the hidden dependency that it leaves in every caller.
lessons: lld-patterns/4, lld-patterns/15, lld-patterns/10
---
## In plain words
A small office has one book for invoice numbers. Whoever writes an invoice takes the next number from this book. If two people each start their own book on the first morning, two invoices get the number 1. So there is a rule: only one book, always on the same shelf.

A **singleton** puts this rule into code. A class makes sure that only one object of it exists, and it gives everybody a function to get that object. The two parts differ in value: "only one" is often useful, "reachable from everywhere" is often a problem.

## Why it exists
Some things should exist once in a program: the pool of database connections, the loaded settings, the registry of metrics. Two connection pools of 20 may open 40 connections, more than the database allows. Two counters give the same number twice.

A plain global variable does not prevent a second object, and it is often created at the start even if nobody needs it. The pattern hides the constructor and creates the object at the first use. This is called **lazy** creation.

## How it works
The simple version is: if the field is empty, create the object and store it; return the field. This is a check followed by an action, and another thread can come between the two. See [[race-condition]].

```timeline
unit ms
Thread 1: 0-1 sees empty; 1-5 creates object A; 5-6 stores A
Thread 2: 0.5-1.5! sees empty; 1.5-6! creates object B; 6-7! stores B
```

Both threads get an object, and B replaces A in the field.

### A lock, and the check that is done twice
A lock around everything is correct, but then each later call takes the lock too, only to read a finished value. **Double-checked locking** avoids this:

1. Read the field without a lock. If it is set, return it.
2. If it is empty, take the lock.
3. Read the field **again**. Another thread may have been faster.
4. If it is still empty, create the object and store it. Release the lock.

Step 1 hides a second trap. "Create and store" is several actions: get memory, run the constructor, write the address into the field. The compiler or the processor may make the address visible before the content. Another thread then gets a half-built object in step 1. The field must therefore have the right [[memory-ordering]]: `volatile` in Java, an atomic with acquire and release in C++.

### Let the language do it
You seldom need to write this. Java initialises a class at its first use, once, and under a lock of its own. So a small inner class with one static field, the **holder**, is created only when somebody asks for it. C++ guarantees the same for a `static` variable in a function since C++11. Go has `sync.Once`. In Python and Node, a module is normally loaded once.

## Worked example
The object gives out invoice numbers. It starts at 0, and `next()` adds one. Two threads use the simple version.

| Step | Thread 1 | Thread 2 | Field |
|---|---|---|---|
| 1 | sees empty | | empty |
| 2 | | sees empty | empty |
| 3 | creates A, stores A, returns A | | A |
| 4 | | creates B, stores B, returns B | B |
| 5 | A.next() gives **1** | | B |
| 6 | | B.next() gives **1** | B |
| 7 | asks again, gets B, gives 2 | | B |

Number 1 was given twice, and object A is lost. Making the field `volatile` changes nothing here: each single read and write was already correct. The gap between them is the error.

Now the program runs on 4 servers with a perfect singleton. There are four objects, one in each process, and number 1 is given four times. A singleton is never a replacement for a sequence in the database.

## In code
In the naive part, a barrier makes both callers wait between the check and the creation, so the bad order happens each time. The safe part uses what the language offers. The last two lines show the effect on tests. The constructor stays open here, so that the program can compare. A real singleton makes it private.

```python
import threading

class Numbers:
    created = 0
    count_lock = threading.Lock()
    def __init__(self):
        with Numbers.count_lock:
            Numbers.created += 1
        self.last = 0
    def next(self):
        self.last += 1
        return self.last

naive, safe = None, None
meet, lock = threading.Barrier(2), threading.Lock()

def get_naive():
    global naive
    if naive is None:
        meet.wait()                  # both callers have seen None
        naive = Numbers()
    return naive

def get_safe():
    global safe
    if safe is None:                 # fast path without a lock
        with lock:
            if safe is None:         # another thread may have been faster
                safe = Numbers()
    return safe

def run(name, get, callers):
    Numbers.created = 0
    threads = [threading.Thread(target=get) for _ in range(callers)]
    for t in threads: t.start()
    for t in threads: t.join()
    print(f"{name}: {callers} callers, objects created: {Numbers.created}")

run("naive", get_naive, 2)
run("safe", get_safe, 8)
print("tests with the singleton:", get_safe().next(), get_safe().next())
print("tests with own objects:", Numbers().next(), Numbers().next())
```

```java
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.atomic.AtomicInteger;

public class Main {
    static final AtomicInteger created = new AtomicInteger();

    static class Numbers {
        private int last = 0;
        Numbers() { created.incrementAndGet(); }
        int next() { return ++last; }
    }

    static final CyclicBarrier meet = new CyclicBarrier(2);
    static volatile Numbers naive;                     // volatile does not close the gap
    static Numbers getNaive() {
        if (naive == null) {
            try { meet.await(); }                      // both callers have seen null
            catch (Exception e) { throw new IllegalStateException(e); }
            naive = new Numbers();
        }
        return naive;
    }

    static class Holder { static final Numbers INSTANCE = new Numbers(); }
    static Numbers getSafe() { return Holder.INSTANCE; }   // the JVM initialises Holder once

    static void run(String name, Runnable get, int callers) throws InterruptedException {
        created.set(0);
        var threads = new Thread[callers];
        for (int i = 0; i < callers; i++) (threads[i] = new Thread(get)).start();
        for (Thread t : threads) t.join();
        System.out.println(name + ": " + callers + " callers, objects created: " + created);
    }

    public static void main(String[] args) throws InterruptedException {
        run("naive", Main::getNaive, 2);
        run("safe", Main::getSafe, 8);
        System.out.println("tests with the singleton: "
            + getSafe().next() + " " + getSafe().next());
        System.out.println("tests with own objects: "
            + new Numbers().next() + " " + new Numbers().next());
    }
}
```

```cpp
#include <atomic>
#include <barrier>
#include <iostream>
#include <string>
#include <thread>
#include <vector>

std::atomic<int> created{0};

class Numbers {
    int last = 0;
public:
    Numbers() { created++; }
    int next() { return ++last; }
};

std::barrier meet(2);
std::atomic<Numbers*> naive{nullptr};              // atomic does not close the gap
Numbers& get_naive() {
    if (naive.load() == nullptr) {
        meet.arrive_and_wait();                    // both callers have seen nullptr
        naive.store(new Numbers);                  // the first object is lost here
    }
    return *naive.load();
}
Numbers& get_safe() {
    static Numbers instance;                       // created once, other threads wait (C++11)
    return instance;
}

template <class F> void run(const std::string& name, F get, int callers) {
    created = 0;
    std::vector<std::thread> threads;
    for (int i = 0; i < callers; i++) threads.emplace_back([get] { get(); });
    for (auto& t : threads) t.join();
    std::cout << name << ": " << callers << " callers, objects created: " << created << "\n";
}

int main() {
    run("naive", get_naive, 2);
    run("safe", get_safe, 8);
    int a = get_safe().next(), b = get_safe().next();
    std::cout << "tests with the singleton: " << a << " " << b << "\n";
    std::cout << "tests with own objects: " << Numbers().next() << " " << Numbers().next() << "\n";
}
```

```go
package main

import (
	"fmt"
	"sync"
	"sync/atomic"
)

var created atomic.Int32

type Numbers struct{ last int }

func NewNumbers() *Numbers   { created.Add(1); return &Numbers{} }
func (n *Numbers) Next() int { n.last++; return n.last }

var naive atomic.Pointer[Numbers] // atomic does not close the gap
var meet sync.WaitGroup

func getNaive() *Numbers {
	if naive.Load() == nil {
		meet.Done()
		meet.Wait() // both callers have seen nil
		naive.Store(NewNumbers())
	}
	return naive.Load()
}

var getSafe = sync.OnceValue(NewNumbers) // runs NewNumbers once, the others wait

func run(name string, get func() *Numbers, callers int) {
	created.Store(0)
	var all sync.WaitGroup
	for range callers {
		all.Add(1)
		go func() { defer all.Done(); get() }()
	}
	all.Wait()
	fmt.Printf("%s: %d callers, objects created: %d\n", name, callers, created.Load())
}

func main() {
	meet.Add(2)
	run("naive", getNaive, 2)
	run("safe", getSafe, 8)
	fmt.Println("tests with the singleton:", getSafe().Next(), getSafe().Next())
	fmt.Println("tests with own objects:", NewNumbers().Next(), NewNumbers().Next())
}
```

```js
let created = 0;
class Numbers {
  constructor() { created++; this.last = 0; }
  next() { return ++this.last; }
}
async function load() { // stands for slow work, such as reading a file
  await null;
  return new Numbers();
}

let naive;
async function getNaive() {
  if (!naive) naive = await load(); // other callers run during the await and see nothing
  return naive;
}

let safe;
function getSafe() {
  safe ??= load(); // stores the promise at once, so there is no gap
  return safe;
}

async function run(name, get, callers) {
  created = 0;
  await Promise.all(Array.from({ length: callers }, () => get()));
  console.log(`${name}: ${callers} callers, objects created: ${created}`);
}

(async () => {
  await run('naive', getNaive, 2);
  await run('safe', getSafe, 8);
  const one = await getSafe(), two = await getSafe();
  console.log('tests with the singleton:', one.next(), two.next());
  console.log('tests with own objects:', new Numbers().next(), new Numbers().next());
})();
```

```output
naive: 2 callers, objects created: 2
safe: 8 callers, objects created: 1
tests with the singleton: 1 2
tests with own objects: 1 1
```

**What differs between the languages.** JavaScript runs your code on one thread and still has the error, because `await` lets other callers run. The cure is to store the promise, not the result. Note that only the **creation** is safe in all five versions. `next()` has no lock, so several threads must not call it together without one.

## What goes wrong
- **Tests influence each other.** The second test above sees 2, because the first one left its state behind. Tests then pass alone and fail together. Fix: create the object in `main` and pass it in, as in [[dependency-inversion]].
- **Hidden dependency.** `Numbers.get()` deep inside a method does not appear in any signature.
- **"One" is counted wrongly.** One per process, and in Java one per class loader. Not one per server group. Use a database for numbers and a lease for jobs, see [[lease-fencing]].
- **A slow or failing first call.** The first user waits for the creation. A wrong setting is found late. Create important objects at startup.

| Choose | When |
|---|---|
| One object made in `main`, passed in | Almost always |
| Container with scope "singleton" | You use Spring or a similar tool, see [[dependency-container]] |
| Lazy singleton | Costly, seldom needed, and without changing state |

## One level deeper
**A private constructor is not a full lock.** In Java, reflection can call it, and reading a serialized object creates a second one. An `enum Numbers { INSTANCE; }` is safe against both, because the JVM allows no other objects of an enum.

**What the fast path costs.** After creation, a C++ function with a `static` object still reads a small guard variable on each call. Go's `sync.Once` is double-checked locking inside: an atomic read first, a mutex only if the work is not done. In Java the holder needs no check in compiled code once the class is initialised, so the [[jit]] can treat the field as a constant.

**What if creation fails?** The languages disagree.

| Language | After an error in the first creation |
|---|---|
| Java holder class | Never tried again. The first call gets `ExceptionInInitializerError`, later ones `NoClassDefFoundError` |
| C++ `static` in a function, Python version above | The next call tries again |
| Go `sync.Once` | Counts as done after a panic. `sync.OnceValue` repeats the panic on each call |
| JavaScript, stored promise | The failed promise stays stored, until you clear it |

So a database that is down for one second at the wrong moment can break a Java holder until the next restart.

**A module can exist twice.** Start `python app.py` and let another file `import app`: the file runs once as `__main__` and once as `app`, with two sets of globals. In Node, two versions of a package in `node_modules` are two modules with two states.

**Newer help in Java.** JDK 25 has `StableValue` as a preview: a small object whose content is set at most once, so the JVM can then treat it as a constant. JDK 26 and 27 preview it again under the name `LazyConstant`.

## Check yourself
? What are the two promises of a singleton, and which one causes trouble?
! Only one object, and access from everywhere. The global access causes trouble: it hides dependencies and shares state between tests.

? Why does double-checked locking check twice?
! The first check avoids the lock when the object already exists. The second one is needed because another thread may have created the object while this one waited for the lock.

? Why must the field be `volatile` in the Java version of it?
! The first check reads without a lock. Without `volatile`, a thread may see the address of the object before the values that the constructor wrote. It would use a half-built object.

? A nightly job is started by a singleton scheduler. Since the move to three servers, customers get each mail three times. Why?
! There is one scheduler per process, so three in total. The servers need a shared decision: for example a row with a unique key per job and day, which only one of them can insert.

? A Java service was started while the database was down. The database is back, but one feature still fails with `NoClassDefFoundError`. Explain.
! The object was created in the static field of a class. The creation threw an exception, and the JVM marks such a class as failed for good. Only a restart helps. Create the connection at startup with retries, or outside of class initialisation.
