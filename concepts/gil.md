short: The global interpreter lock (GIL) lets only one thread at a time run Python code in a process. Threads still help when they wait for the network, but not when they calculate. It does not make your code thread-safe.
lessons: python/11, python/19, python/13
---
## In plain words
A kitchen has eight cooks and one knife. A cook who wants to cut must hold the knife. When a pot has to boil for ten minutes, the cook puts the knife down, and another one can cut. Many pots can boil at the same time. But if all eight only want to cut, eight cooks are not faster than one.

The knife is the **GIL**, the global interpreter lock. It is one [[mutex|lock]] for the whole Python interpreter. A [[thread]] must hold it to execute Python instructions. Waiting for the network or the disk works without it.

This describes CPython, the normal Python, in its standard build.

## Why it exists
Every Python object stores how many references point to it. See [[reference-counting]]. Even `y = x` changes a count. Suppose that two threads do this to the same object at the same time:

1. Thread A reads the count 5.
2. Thread B reads the count 5.
3. A writes 6. B writes 6. The correct number is 7.

Later the count reaches 0 while somebody still uses the object. Its memory is freed too early, and the process crashes. This is a [[race-condition]] inside the interpreter itself.

One solution is a lock for each object. Then every assignment would take and release locks, and a program with one thread would become much slower. The designers chose the opposite: one big lock around everything. It costs almost nothing for one thread, and it makes modules in C simple to write.

## How it works
A thread gives the lock back in two situations.

**It wants to wait.** Before a blocking call, the C code of Python releases the GIL, and takes it again afterwards. This happens for sockets, files, `time.sleep`, waiting for a lock, and in most database drivers. Some long calculations in C do the same, for example `zlib`, `hashlib` with larger inputs, and many numpy operations.

**It is asked to.** A thread that only calculates would never stop by itself. So a waiting thread sets a flag after **5 ms**. The running thread looks at the flag at certain points, such as the start of a function and the end of a loop round, and then hands the lock over. `sys.getswitchinterval()` shows the 5 ms.

Two threads that calculate take turns:

```timeline
unit ms
Thread A: 0-5 runs; 5-10! waits; 10-15 runs; 15-20! waits
Thread B: 0-5! waits; 5-10 runs; 10-15! waits; 15-20 runs
```

Two threads that call a slow service overlap:

```timeline
unit ms
Thread A: 0-2 runs; 2-32 network, no GIL; 32-34 runs
Thread B: 0-2! waits; 2-4 runs; 4-34 network, no GIL; 34-36 runs
```

### What the lock protects, and what not
The GIL protects the **interpreter**: counts, the inside of lists and dicts. It does not protect **your** logic. A switch can happen between two steps of your code. Then another thread sees a state that is only half finished.

## Worked example
A job has 8 tasks. Each task needs 10 ms of Python calculation and then 90 ms of waiting for a service. The machine has 8 cores.

| Way | Calculation | Waiting | Total |
|---|---|---|---|
| One after another | 8 x 10 ms | 8 x 90 ms | 800 ms |
| 8 threads with the GIL | 80 ms, one at a time | overlaps | about 170 ms |
| 8 processes | 10 ms, all in parallel | overlaps | about 100 ms |

The number for threads: all calculations together need the lock for 80 ms, in whatever order the threads take turns. The last thread finishes calculating at 80 ms and then waits until 170 ms.

Now the tasks change: 100 ms of calculation and no waiting. One after another needs 800 ms. Eight threads need 800 ms as well, plus the switching. Eight processes need about 100 ms, plus their start and the moving of data.

There is also a limit for the first case: with 10 ms of calculation per task, one process can never finish more than 1,000 / 10 = **100 tasks per second**. More threads do not help, more processes do.

## In code
A simulation with a fixed order of switches, so that the result is always the same. Two workers each add 1 to a shared counter three times, as in `count = count + step()`. They read the counter, call a function, and then write. At the call, the big lock moves to the other worker. Only one worker runs at any moment, and updates are still lost. In the second run, the workers also use a lock of their own.

```python
def worker(state, use_lock):
    for _ in range(3):
        while use_lock and state["locked"]:
            yield                          # somebody is inside: let others run
        state["locked"] = True
        seen = state["count"]              # step 1: read
        yield                              # the call of step(): the GIL changes hands here
        state["count"] = seen + 1          # step 2: write, maybe from an old value
        state["locked"] = False

def run(use_lock):
    state = {"count": 0, "locked": False}
    waiting, turns = [worker(state, use_lock) for _ in range(2)], 0
    while waiting:
        w = waiting.pop(0)                 # this worker now holds the GIL, alone
        turns += 1
        try:
            next(w)                        # runs until it gives the GIL back
            waiting.append(w)
        except StopIteration:
            pass
    print(f"count {state['count']} of 6 after {turns} turns")

print("GIL only")
run(False)
print("GIL and a lock")
run(True)
```

```java
import java.util.ArrayDeque;

public class Main {
    static int count;
    static boolean locked;

    static class Worker {
        final boolean useLock;
        int done = 0, seen;
        boolean inside = false;            // true: has read, but not yet written
        Worker(boolean useLock) { this.useLock = useLock; }

        boolean turn() {                   // runs until it gives the GIL back; false = finished
            if (inside) {
                count = seen + 1;          // step 2: write, maybe from an old value
                locked = inside = false;
                done++;
            }
            if (done == 3) return false;
            if (useLock && locked) return true;    // somebody is inside: let others run
            locked = inside = true;
            seen = count;                  // step 1: read
            return true;                   // the call of step(): the GIL changes hands here
        }
    }

    static void run(boolean useLock) {
        count = 0;
        locked = false;
        int turns = 0;
        var waiting = new ArrayDeque<Worker>();
        for (int i = 0; i < 2; i++) waiting.add(new Worker(useLock));
        while (!waiting.isEmpty()) {
            Worker w = waiting.poll();     // this worker now holds the GIL, alone
            turns++;
            if (w.turn()) waiting.add(w);
        }
        System.out.println("count " + count + " of 6 after " + turns + " turns");
    }

    public static void main(String[] args) {
        System.out.println("GIL only");
        run(false);
        System.out.println("GIL and a lock");
        run(true);
    }
}
```

```cpp
#include <deque>
#include <iostream>

struct State { int count = 0; bool locked = false; };

struct Worker {
    State& state;
    bool use_lock;
    int done = 0, seen = 0;
    bool inside = false;                   // true: has read, but not yet written

    bool turn() {                          // runs until it gives the GIL back; false = finished
        if (inside) {
            state.count = seen + 1;        // step 2: write, maybe from an old value
            state.locked = inside = false;
            ++done;
        }
        if (done == 3) return false;
        if (use_lock && state.locked) return true;   // somebody is inside: let others run
        state.locked = inside = true;
        seen = state.count;                // step 1: read
        return true;                       // the call of step(): the GIL changes hands here
    }
};

void run(bool use_lock) {
    State state;
    Worker a{state, use_lock}, b{state, use_lock};
    std::deque<Worker*> waiting{&a, &b};
    int turns = 0;
    while (!waiting.empty()) {
        Worker* w = waiting.front();       // this worker now holds the GIL, alone
        waiting.pop_front();
        ++turns;
        if (w->turn()) waiting.push_back(w);
    }
    std::cout << "count " << state.count << " of 6 after " << turns << " turns\n";
}

int main() {
    std::cout << "GIL only\n";
    run(false);
    std::cout << "GIL and a lock\n";
    run(true);
}
```

```go
package main

import "fmt"

type State struct {
	count  int
	locked bool
}

type Worker struct {
	state      *State
	useLock    bool
	done, seen int
	inside     bool // true: has read, but not yet written
}

// turn runs until the worker gives the GIL back; false = finished
func (w *Worker) turn() bool {
	s := w.state
	if w.inside {
		s.count = w.seen + 1 // step 2: write, maybe from an old value
		s.locked, w.inside = false, false
		w.done++
	}
	if w.done == 3 {
		return false
	}
	if w.useLock && s.locked {
		return true // somebody is inside: let others run
	}
	s.locked, w.inside = true, true
	w.seen = s.count // step 1: read
	return true      // the call of step(): the GIL changes hands here
}

func run(useLock bool) {
	s, turns := &State{}, 0
	waiting := []*Worker{{state: s, useLock: useLock}, {state: s, useLock: useLock}}
	for ; len(waiting) > 0; turns++ {
		w := waiting[0] // this worker now holds the GIL, alone
		waiting = waiting[1:]
		if w.turn() {
			waiting = append(waiting, w)
		}
	}
	fmt.Println("count", s.count, "of 6 after", turns, "turns")
}

func main() {
	fmt.Println("GIL only")
	run(false)
	fmt.Println("GIL and a lock")
	run(true)
}
```

```js
function* worker(state, useLock) {
  for (let i = 0; i < 3; i++) {
    while (useLock && state.locked) yield; // somebody is inside: let others run
    state.locked = true;
    const seen = state.count;              // step 1: read
    yield;                                 // the call of step(): the GIL changes hands here
    state.count = seen + 1;                // step 2: write, maybe from an old value
    state.locked = false;
  }
}

function run(useLock) {
  const state = { count: 0, locked: false };
  const waiting = [worker(state, useLock), worker(state, useLock)];
  let turns = 0;
  while (waiting.length > 0) {
    const w = waiting.shift();             // this worker now holds the GIL, alone
    turns++;
    if (!w.next().done) waiting.push(w);   // it runs until it gives the GIL back
  }
  console.log(`count ${state.count} of 6 after ${turns} turns`);
}

console.log('GIL only');
run(false);
console.log('GIL and a lock');
run(true);
```

```output
GIL only
count 3 of 6 after 8 turns
GIL and a lock
count 6 of 6 after 11 turns
```

**What differs between the languages.** Python and JavaScript use a [[generator]], a function that can stop in the middle and continue later. The other three save the position by hand. With real threads, Java, Go and C++ lose updates too, and they need no switch for it, because their threads run at the same time. In C++ such an unprotected counter is even [[undefined-behaviour|undefined behaviour]]. The second run needs 11 turns and not 8: in three turns the second worker only finds the lock taken.

## What goes wrong
| Symptom | Cause | Fix |
|---|---|---|
| More threads, but the calculation is not faster | Pure Python code takes turns on one lock | Processes, see [[multiprocessing]], or a library that calculates in C |
| Counters are sometimes too low | Read and write are two steps, and a switch came between them | `threading.Lock` around both steps |
| Something is created twice | `if key not in cache: cache[key] = make()` is a check and then an action | One lock around the check and the action |
| All requests become slow while one report is built | Each time a small request needs the lock back, it waits about 5 ms or more | Build the report in another process, for example with a job queue |

| Choose | When |
|---|---|
| Threads | The work waits, and the libraries block |
| `asyncio` | The work waits, there are thousands of connections, and async libraries exist |
| Processes | The work is calculation in pure Python |

## One level deeper
**Which operations are safe?** With the GIL, a single operation on a built-in type, such as `items.append(x)`, acts as one step. This holds as long as it does not call Python code, such as your own `__eq__`. Even `count += 1` often works by luck: CPython 3.14 looks at the flag only at certain points, and none is between this read and this write. Nothing in the language promises it, so use a lock.

**Python without a GIL.** PEP 703 describes a **free-threaded** build. It was experimental in 3.13. Since 3.14 it is officially supported, but it is a separate build and not the default. In place of the big lock, each list, dict and set has a small lock of its own. Each object has an owner thread that changes the count cheaply, while other threads use a second, atomic count.

The documentation gives an average cost of about 1% (macOS on ARM) to 8% (Linux on x86-64) for a single thread. If you import a C extension that does not declare support, the GIL is switched on again and Python prints a warning.

**Subinterpreters.** Since 3.12, several interpreters in one process can each have their own GIL. Since 3.14, the module `concurrent.interpreters` makes them usable from Python.

**Other runtimes.** The standard Ruby has a similar lock. Java, Go and C++ have none: threads run in parallel, and their collectors or atomic counts are built for it. Node runs your JavaScript on one [[event-loop]], so it has the same limit for calculations.

**The very good answer** starts with the question where the time goes. If a request spends 90% of it waiting for a database, the GIL is not your problem.

## Check yourself
? What does the GIL protect?
! The inner state of the interpreter, above all the reference counts and the structure of built-in objects. It does not protect a sequence of steps in your own code.

? Why do threads speed up 100 downloads, but not 100 calculations?
! A thread releases the GIL while it waits for the network, so the waiting overlaps. A calculation in Python needs the GIL all the time, so the threads take turns.

? Do you still need `threading.Lock` if there is a GIL?
! Yes. A thread can lose the GIL between reading and writing a shared value. Another thread then works with an old value. A lock makes the whole sequence one unit for all threads that use the same lock.

? A service with one process and 40 threads uses exactly one core, and its response time rises with the load. The machine has 8 cores. What do you do?
! The Python part of the requests fills one core, so the threads wait for the GIL. More threads make it worse. Start several worker processes, for example one per core at first, and measure. Check the number of database connections, because each process has its own pool.
