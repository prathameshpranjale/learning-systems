short: A coroutine is a function that can pause in the middle, keep its variables, and continue later. The program switches between coroutines itself, so one OS thread can carry very many waiting tasks.
lessons: concurrency/0, python/12, java/13, concurrency/13
---
## In plain words
You read a book and the phone rings. You put a bookmark between the pages, talk, come back and continue at the same line. With several bookmarks you can read several books in turns, although you have only one pair of eyes.

A **coroutine** is a function with such a bookmark. It can stop in the middle, give control back, and later continue at the same place with the same local variables. A **green thread** is a close relative: a complete light thread that the language runtime switches, not the operating system. The goroutines of Go belong to this second kind.

## Why it exists
A server that waits for a database can block an OS [[thread]]. This is simple, but a thread is an expensive way to remember "I am waiting for the answer to query 7". Its stack reserves about 1 to 8 MB of addresses, the kernel stores data about it, and each change goes through a [[context-switch]].

The other way is an [[event-loop]] with callbacks. It is cheap, but the code breaks into pieces. A loop with three waits inside becomes three functions, and every local variable must move into an object that they share. An error in the second piece cannot be caught by a `try` around the first.

What does a paused task really need? Its position and its local variables. That is often some hundred bytes. A coroutine keeps exactly this, and the code stays in one piece from top to bottom.

## How it works
A normal call puts a **frame** on the stack: parameters, local variables and the return address. When the function returns, the frame is gone. A coroutine needs a frame that survives a pause. There are two ways to build it.

### Stackless: the frame is an object
The compiler or interpreter places the frame of this one function in an object, usually on the heap. It also stores a number: at which pause did we stop? To **resume** means to call the object, and the code jumps to this place. Python, JavaScript, C#, C++20 and Rust do this. In Rust the caller decides where the object lives, so it does not always need the heap. The [[generator]] of Python is the simplest form.

Only the coroutine itself can pause. If it calls a normal function, that function lives on the ordinary stack and cannot pause for it. So every function on the way must be a coroutine too.

### Stackful: a small private stack
Each task gets its own stack. To switch, the runtime saves a few registers, among them the stack pointer, and loads those of the next task. Any function can pause, however deep the call is. Go and the [[virtual-thread|virtual threads]] of Java do this.

### Who switches
Somebody must decide which coroutine runs next. This part is the **scheduler**, a normal program in user space.

```seq
Scheduler -> Coroutine A: resume
Coroutine A -> Coroutine A: runs until it must wait
Coroutine A --> Scheduler: pause, frame is kept
Scheduler -> Coroutine B: resume
Coroutine B --> Scheduler: finished, frame is freed
Scheduler -> Coroutine A: resume at the same line
```

At a pause, the coroutine says what it waits for: a socket, a timer, or only "let others run". The scheduler puts it aside. When the event happens, the coroutine goes back into the queue of ready ones.

No step needs the kernel, except asking which sockets are ready. That is why a switch costs a small part of a thread switch.

## Worked example
This Python coroutine receives numbers and hands out the average so far. `yield` works in both directions: it gives a value to the outside and waits for the next one.

```python
def average():
    total, count, answer = 0, 0, None
    while True:
        number = yield answer      # pause here
        total += number
        count += 1
        answer = total / count
```

| Step | Kept in the frame | The caller gets |
|---|---|---|
| `a = average()` | nothing has run yet | a paused object |
| `next(a)` | total 0, count 0 | None. It stands at `yield` |
| `a.send(10)` | total 10, count 1 | 10.0 |
| `a.send(20)` | total 30, count 2 | 15.0 |
| `a.send(60)` | total 90, count 3 | 30.0 |

Between two steps, the program can do anything else. A second object `b` has its own `total` and `count`. The coroutine is a small object with a memory, written as a loop. Python calls this form a generator. An `async def` function pauses with the same mechanism.

## In code
A small scheduler runs three workers in turns. Only one of them runs at any moment. Each adds up its own numbers and pauses after each one. Look at the running sums: they are local variables, and they survive every pause.

```python
from collections import deque

def worker(name, parts):
    total = 0                       # lives in the frame, survives each pause
    for part in parts:
        total += part
        print(f"{name}: {total}")
        yield                       # give control back to the scheduler
    print(f"{name} is done")

ready = deque([worker("A", [3, 4]), worker("B", [10]), worker("C", [1, 1, 1])])
resumes = 0
while ready:
    task = ready.popleft()
    resumes += 1
    try:
        next(task)                  # run until the next yield
        ready.append(task)          # it paused, so it gets another turn
    except StopIteration:
        pass                        # it returned
print("resumed", resumes, "times")
```

```java
import java.util.*;
import java.util.concurrent.Semaphore;
import java.util.function.Consumer;

public class Main {
    // Java has no public coroutine. A virtual thread with a strict hand-over behaves like one.
    static class Coroutine {
        private final Semaphore turn = new Semaphore(0), back = new Semaphore(0);
        private boolean done;

        Coroutine(Consumer<Coroutine> body) {
            Thread.startVirtualThread(() -> {
                turn.acquireUninterruptibly();       // do nothing before the first resume
                body.accept(this);
                done = true;
                back.release();
            });
        }
        void pause() { back.release(); turn.acquireUninterruptibly(); }

        boolean resume() {                           // false = the coroutine has ended
            turn.release();
            back.acquireUninterruptibly();           // only one side ever runs
            return !done;
        }
    }

    static Coroutine worker(String name, int... parts) {
        return new Coroutine(self -> {
            int total = 0;                           // lives on the private stack
            for (int part : parts) {
                total += part;
                System.out.println(name + ": " + total);
                self.pause();                        // give control back to the scheduler
            }
            System.out.println(name + " is done");
        });
    }

    public static void main(String[] args) {
        var ready = new ArrayDeque<>(
            List.of(worker("A", 3, 4), worker("B", 10), worker("C", 1, 1, 1)));
        int resumes = 0;
        while (!ready.isEmpty()) {
            Coroutine task = ready.poll();
            resumes++;
            if (task.resume()) ready.add(task);      // it paused, so it gets another turn
        }
        System.out.println("resumed " + resumes + " times");
    }
}
```

```cpp
#include <coroutine>
#include <deque>
#include <exception>
#include <iostream>
#include <string>
#include <utility>
#include <vector>

struct Task {
    struct promise_type {                       // tells the compiler how this coroutine behaves
        Task get_return_object() {
            return Task{std::coroutine_handle<promise_type>::from_promise(*this)};
        }
        std::suspend_always initial_suspend() { return {}; }          // wait for a resume
        std::suspend_always final_suspend() noexcept { return {}; }   // keep the frame for done()
        void return_void() {}
        void unhandled_exception() { std::terminate(); }
    };
    std::coroutine_handle<promise_type> frame;  // points to the frame on the heap

    explicit Task(std::coroutine_handle<promise_type> h) : frame(h) {}
    Task(Task&& other) noexcept : frame(std::exchange(other.frame, nullptr)) {}
    ~Task() { if (frame) frame.destroy(); }

    bool resume() { frame.resume(); return !frame.done(); }
};

// Parameters by value: the frame copies them. A reference could be dead after a pause.
Task worker(std::string name, std::vector<int> parts) {
    int total = 0;                              // lives in the frame, survives each pause
    for (int part : parts) {
        total += part;
        std::cout << name << ": " << total << "\n";
        co_await std::suspend_always{};         // give control back to the scheduler
    }
    std::cout << name << " is done\n";
}

int main() {
    std::deque<Task> ready;
    ready.push_back(worker("A", {3, 4}));
    ready.push_back(worker("B", {10}));
    ready.push_back(worker("C", {1, 1, 1}));
    int resumes = 0;
    while (!ready.empty()) {
        Task task = std::move(ready.front());
        ready.pop_front();
        resumes++;
        if (task.resume()) ready.push_back(std::move(task));  // it gets another turn
    }
    std::cout << "resumed " << resumes << " times\n";
}
```

```go
package main

import (
	"fmt"
	"iter"
)

// worker returns a sequence. Each call of yield is a pause.
func worker(name string, parts ...int) iter.Seq[int] {
	return func(yield func(int) bool) {
		total := 0 // lives on the private stack, survives each pause
		for _, part := range parts {
			total += part
			fmt.Printf("%s: %d\n", name, total)
			if !yield(total) { // give control back to the scheduler
				return
			}
		}
		fmt.Println(name, "is done")
	}
}

func main() {
	// iter.Pull turns a sequence into a coroutine: next() resumes it.
	var ready []func() (int, bool)
	for _, w := range []iter.Seq[int]{
		worker("A", 3, 4), worker("B", 10), worker("C", 1, 1, 1),
	} {
		next, stop := iter.Pull(w)
		defer stop()
		ready = append(ready, next)
	}
	resumes := 0
	for len(ready) > 0 {
		next := ready[0]
		ready = ready[1:]
		resumes++
		if _, paused := next(); paused {
			ready = append(ready, next) // it paused, so it gets another turn
		}
	}
	fmt.Println("resumed", resumes, "times")
}
```

```js
function* worker(name, parts) {
  let total = 0;                    // lives in the frame, survives each pause
  for (const part of parts) {
    total += part;
    console.log(`${name}: ${total}`);
    yield;                          // give control back to the scheduler
  }
  console.log(`${name} is done`);
}

const ready = [worker('A', [3, 4]), worker('B', [10]), worker('C', [1, 1, 1])];
let resumes = 0;
while (ready.length) {
  const task = ready.shift();
  resumes++;
  const { done } = task.next();     // run until the next yield
  if (!done) ready.push(task);      // it paused, so it gets another turn
}
console.log('resumed', resumes, 'times');
```

```output
A: 3
B: 10
C: 1
A: 7
B is done
C: 2
A is done
C: 3
C is done
resumed 9 times
```

**What differs between the languages.** Python and JavaScript show the pause in the syntax: `yield`. In C++ you write the rules for the pause yourself, or use a library. In normal Go code you write `go f()` and never call a scheduler; `iter.Pull` is used here because it gives control by hand. Java offers only complete virtual threads, so the program adds two semaphores to force the turns. In Python, JavaScript and C++ everything here happens on one OS thread. Java may use others, but never two at the same time.

## What goes wrong
- **A coroutine that never pauses.** It computes for two seconds, and all others on this thread stand still. Pause now and then, or move the work to a [[thread-pool]].
- **A blocking call inside.** `time.sleep(1)` in a Python coroutine blocks the whole thread, because the kernel knows nothing about coroutines. Use the function that pauses only the coroutine.
- **Started but never ended.** A goroutine that waits on a channel forever is never removed. It keeps its stack and everything that it points to. This is a **goroutine leak**. Give every wait an end, for example with a `context`.
- **Too many at once.** 100,000 coroutines cost little. 100,000 database queries at once do not. Limit the number with a semaphore.
- **Dangling references in C++.** A coroutine with a `const std::string&` parameter stores only the reference. After the first pause the string may be gone. Take parameters by value.

| Choose | When |
|---|---|
| Coroutines or green threads | Thousands of tasks that mostly wait |
| OS threads | Computation on several cores, or libraries that block |
| Processes | One task must not be able to damage another |

## One level deeper
**Go** starts a goroutine with a small stack, at least 2 KB. Since version 1.19 it starts larger if the goroutines of this program needed more on average. At the start of most functions, a short check asks if the stack still has room. If not, the runtime allocates one of double size, copies the old one and corrects the pointers into it. So a deep recursion works, and a million idle goroutines need only a few GB. The scheduler spreads goroutines over all cores, so two of them can really run in parallel and need locks.

**Java** copies the used part of the stack of a virtual thread to the heap when it blocks, and back later. The garbage collector then treats it like other objects.

**Cooperative or not.** Python tasks change only at an `await`. Go can also interrupt a goroutine after about 10 ms of computation, since version 1.14. Java virtual threads give up their carrier only when they block.

**The subtle point: colour.** Stackless coroutines divide the functions of a program into two groups. An `async` function can call a normal one, but a normal one cannot wait for an `async` one. The benefit is that every possible pause is visible in the code. With stackful ones you can use any library without changes, but any call may be a pause.

[[async-await]] is the common syntax on top of stackless coroutines.

## Check yourself
? What does a coroutine keep while it is paused?
! Its local variables and the position where it stopped. In a stackless design this is one object, usually on the heap. In a stackful design it is a small private stack and a few saved registers.

? Why is a switch between coroutines cheaper than a switch between threads?
! It happens in user space. The runtime saves a few values and jumps. There is no entry into the kernel, no decision of the kernel scheduler, and usually the same CPU cache content stays useful.

? Do coroutines make a computation faster?
! No. They make waiting cheap. A computation needs CPU time, and more cores only help with threads or processes. Goroutines can use several cores because the Go runtime runs them on several OS threads.

? The memory of a Go service grows slowly. A dump shows 80,000 goroutines in "chan send". What happened?
! They want to send a result, but nobody receives any more, probably because the caller gave up after a timeout. Each one stays forever. Give the channel one buffer place, or wait in a `select` that also ends when the context is cancelled.
