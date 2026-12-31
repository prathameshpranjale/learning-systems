short: A context switch stops one thread on a CPU core and continues another. The kernel saves the registers of the first and loads those of the second. Neither notices, but it costs time and cools the caches.
lessons: concurrency/1, concurrency/0, linux/22
---
## In plain words
You work at a desk on a tax form. The phone rings, and you must change to another job. You write down the line where you stopped and the number in your head. You take the folder of the other job, read your last note there, and continue. Later you return and do the same in reverse. The notes take a few seconds. Finding all the right papers again takes much longer.

A **context** is everything that a CPU core must know to continue a thread: the next instruction, the stack position and the values in the registers. A **context switch** saves the context of the running [[thread|thread]] in memory and loads the context of another one into the same core.

## Why it exists
A core has only one set of registers, and it runs one sequence of instructions. (With hyper-threading it has two sets, and the same idea holds for each.) But a machine has hundreds of threads.

Without a switch, a core would have to finish one thread before the next could start. A thread that waits 10 ms for a disk would hold the core for the time of millions of instructions and do nothing. The switch solves both cases: a waiting thread gives its core away, and a thread that computes for a long time can be stopped and continued later.

The important promise is that the thread **does not notice**. Its code contains nothing about it. That only works if every register comes back with exactly the same value.

## How it works
Thread A runs, and its time is over. The [[cpu-scheduler|CPU scheduler]] chooses thread B.

```seq
Timer -> Kernel: interrupt, A must stop
note: Save A's user registers on A's kernel stack
Kernel -> Scheduler: who is next?
Scheduler --> Kernel: B
note: Other process? Then load its page table
note: Change the kernel stack pointer from A to B
Kernel -> Thread B: restore B's registers, return
note: B continues as if nothing had happened
```

1. **Enter the kernel.** A switch always happens inside the kernel. The way in is a [[system-call]], an interrupt or a page fault. The user registers go to the kernel stack of A.
2. **Choose.** The scheduler takes the next thread. If this is A again, there is no switch.
3. **Change the memory map, if needed.** Threads of the same process share it. For another process, the core loads another page table (see [[virtual-memory|virtual memory]]).
4. **Change the stack.** This is the real moment of the switch. The kernel stores A's stack pointer in the record of A and loads the one of B. From now on, every "return" leads back into the history of B.
5. **Return.** The user registers of B come from B's kernel stack, and B continues.

### Voluntary or not
- **Voluntary:** the thread cannot continue. It waits for data, a lock or a timer.
- **Involuntary:** the thread could continue, but its time slice is over or a more urgent thread woke up.

### Mode switch is not context switch
A system call that answers at once enters the kernel and returns to the **same** thread. That is a mode switch, and it costs well under a microsecond. Only when another thread continues is it a context switch.

## Worked example
A server makes 20,000 context switches per second on one core. Assume 2 µs of direct cost for each.

- Direct cost: 20,000 × 2 µs = 40 ms per second, so **4%** of the core.

Now the hidden part. After each switch, the new thread must load its data into the caches again. Assume 200 lines of 64 bytes, only 12.5 KB, and about 80 ns for each line from main memory, one after another.

- Per switch: 200 × 80 ns = 16 µs.
- Per second: 20,000 × 16 µs = 320 ms, so **32%** of the core.

This is a bad case, because real CPUs load several lines at once, and many lines are still in a larger cache. But the picture is right: the work around the switch is often more expensive than the switch.

| Switches per second | Direct, 2 µs | With 16 µs of reloading |
|---|---|---|
| 1,000 | 0.2% | 1.8% |
| 20,000 | 4% | 36% |
| 50,000 | 10% | 90% |

## In code
This is a **simulation** of one core with two registers: `pc`, the next instruction, and `acc`, a sum. Thread A adds 1 six times and waits once in the middle. Thread B adds 10 seven times. The core changes the thread after three instructions. The second run "forgets" to save `acc`.

```python
SLICE = 3

class Thread:
    def __init__(self, name, code):
        self.name, self.code, self.pc, self.acc = name, code, 0, 0    # the saved context

def run(save_acc):
    ready = [Thread("A", [1, 1, 1, 1, "wait", 1, 1]), Thread("B", [10] * 7)]
    pc = acc = 0                             # the registers of the only core
    voluntary = involuntary = 0
    results = []
    while ready:
        t = ready.pop(0)
        pc = t.pc                            # load the context
        if save_acc:
            acc = t.acc
        waits, used = False, 0
        while pc < len(t.code) and used < SLICE and not waits:
            if t.code[pc] == "wait":
                waits = True
            else:
                acc += t.code[pc]
            pc += 1
            used += 1
        if pc == len(t.code):
            results.append(f"{t.name}={acc}")
            continue                         # finished: nothing to save
        t.pc, t.acc = pc, acc                # save the context
        voluntary += waits
        involuntary += not waits
        ready.append(t)
    print(*results, f"voluntary={voluntary} involuntary={involuntary}")

run(True)
run(False)
```

```java
import java.util.*;

public class Main {
    static final int SLICE = 3, WAIT = 0;

    static class Task {
        final String name; final int[] code;
        int pc, acc;                                 // the saved context
        Task(String name, int... code) { this.name = name; this.code = code; }
    }

    static void run(boolean saveAcc) {
        var ready = new ArrayDeque<Task>(List.of(
            new Task("A", 1, 1, 1, 1, WAIT, 1, 1), new Task("B", 10, 10, 10, 10, 10, 10, 10)));
        int pc, acc = 0;                             // the registers of the only core
        int voluntary = 0, involuntary = 0;
        var out = new StringBuilder();
        while (!ready.isEmpty()) {
            Task t = ready.poll();
            pc = t.pc;                               // load the context
            if (saveAcc) acc = t.acc;
            boolean waits = false;
            for (int used = 0; pc < t.code.length && used < SLICE && !waits; used++) {
                waits = t.code[pc] == WAIT;
                acc += t.code[pc++];                 // WAIT is 0, so it adds nothing
            }
            if (pc == t.code.length) {
                out.append(t.name + "=" + acc + " ");
                continue;                            // finished: nothing to save
            }
            t.pc = pc;                               // save the context
            t.acc = acc;
            if (waits) voluntary++; else involuntary++;
            ready.add(t);
        }
        System.out.println(out + "voluntary=" + voluntary + " involuntary=" + involuntary);
    }

    public static void main(String[] args) {
        run(true);
        run(false);
    }
}
```

```cpp
#include <deque>
#include <iostream>
#include <string>
#include <vector>

constexpr int SLICE = 3, WAIT = 0;

struct Task {
    std::string name;
    std::vector<int> code;
    std::size_t pc = 0;                          // the saved context
    int acc = 0;
};

void run(bool save_acc) {
    std::deque<Task> ready{{"A", {1, 1, 1, 1, WAIT, 1, 1}}, {"B", std::vector<int>(7, 10)}};
    int acc = 0;                                 // a register of the only core
    int voluntary = 0, involuntary = 0;
    while (!ready.empty()) {
        Task t = ready.front();
        ready.pop_front();
        std::size_t pc = t.pc;                   // load the context
        if (save_acc) acc = t.acc;
        bool waits = false;
        for (int used = 0; pc < t.code.size() && used < SLICE && !waits; used++) {
            waits = t.code[pc] == WAIT;
            acc += t.code[pc++];                 // WAIT is 0, so it adds nothing
        }
        if (pc == t.code.size()) {
            std::cout << t.name << "=" << acc << " ";
            continue;                            // finished: nothing to save
        }
        t.pc = pc;                               // save the context
        t.acc = acc;
        (waits ? voluntary : involuntary)++;
        ready.push_back(t);
    }
    std::cout << "voluntary=" << voluntary << " involuntary=" << involuntary << "\n";
}

int main() {
    run(true);
    run(false);
}
```

```go
package main

import "fmt"

const slice, wait = 3, 0

type task struct {
	name    string
	code    []int
	pc, acc int // the saved context
}

func run(saveAcc bool) {
	ready := []*task{
		{name: "A", code: []int{1, 1, 1, 1, wait, 1, 1}},
		{name: "B", code: []int{10, 10, 10, 10, 10, 10, 10}},
	}
	pc, acc := 0, 0 // the registers of the only core
	voluntary, involuntary := 0, 0
	for len(ready) > 0 {
		t := ready[0]
		ready = ready[1:]
		pc = t.pc // load the context
		if saveAcc {
			acc = t.acc
		}
		waits := false
		for used := 0; pc < len(t.code) && used < slice && !waits; used++ {
			waits = t.code[pc] == wait
			acc += t.code[pc] // wait is 0, so it adds nothing
			pc++
		}
		if pc == len(t.code) {
			fmt.Printf("%s=%d ", t.name, acc)
			continue // finished: nothing to save
		}
		t.pc, t.acc = pc, acc // save the context
		if waits {
			voluntary++
		} else {
			involuntary++
		}
		ready = append(ready, t)
	}
	fmt.Printf("voluntary=%d involuntary=%d\n", voluntary, involuntary)
}

func main() {
	run(true)
	run(false)
}
```

```js
const SLICE = 3, WAIT = 0;

function run(saveAcc) {
  const ready = [                              // pc and acc are the saved context
    { name: 'A', code: [1, 1, 1, 1, WAIT, 1, 1], pc: 0, acc: 0 },
    { name: 'B', code: Array(7).fill(10), pc: 0, acc: 0 },
  ];
  let pc = 0, acc = 0;                         // the registers of the only core
  let voluntary = 0, involuntary = 0;
  const results = [];
  while (ready.length > 0) {
    const t = ready.shift();
    pc = t.pc;                                 // load the context
    if (saveAcc) acc = t.acc;
    let waits = false;
    for (let used = 0; pc < t.code.length && used < SLICE && !waits; used++) {
      waits = t.code[pc] === WAIT;
      acc += t.code[pc++];                     // WAIT is 0, so it adds nothing
    }
    if (pc === t.code.length) {
      results.push(`${t.name}=${acc}`);
      continue;                                // finished: nothing to save
    }
    t.pc = pc;                                 // save the context
    t.acc = acc;
    if (waits) voluntary++; else involuntary++;
    ready.push(t);
  }
  console.log(...results, `voluntary=${voluntary} involuntary=${involuntary}`);
}

run(true);
run(false);
```

```output
A=6 B=70 voluntary=1 involuntary=3
A=66 B=76 voluntary=1 involuntary=3
```

**What differs between the languages.** The programs are the same. In real life, the unit that is switched differs. For threads in Python, Java and C++, the kernel does the work above. A goroutine or a Java virtual thread that waits is changed by the runtime in user mode, without the kernel, typically in a few hundred nanoseconds or less. In JavaScript, `await` saves the local variables of one function in an object, and the [[event-loop]] calls the next callback. No thread is changed.

## What goes wrong
| Symptom | Likely cause | Fix |
|---|---|---|
| Many involuntary switches, more ready threads than cores | Too many threads that compute | A [[thread-pool]] with about one thread per core |
| Many voluntary switches, low CPU use, low speed | Threads fight for one lock | Shorter critical sections, or split the data. See [[mutex\|mutex]] |
| Many voluntary switches, each request makes many small I/O calls | One sleep per tiny step | Batch the calls, or use a buffer |
| Time per request grows with the number of connections | One thread per connection, all active | An event loop, or cheap threads of a runtime |

These commands count switches on Linux:

```bash
vmstat 1                        # cs = switches per second on the machine
pidstat -wt -p 1234 1           # cswch/s voluntary, nvcswch/s involuntary
```

The `t` matters. Without it, `pidstat` shows the main thread of the process, and the busy workers stay invisible.

## One level deeper
**What is saved where?** On Linux, the user registers are saved at the kernel entry, not by the switch itself. The core of the switch is a few lines of assembly: push the registers that a called function must preserve, change the stack pointer, pop them again. The floating-point and vector state is handled separately. With AVX-512 it is more than 2 KB. The kernel saves it at the switch, and loads it only when the thread returns to user mode.

**Is a change between processes more expensive?** Yes. The **TLB**, a cache for address translations, is bound to the page table. Older CPUs emptied it at each change. Modern x86 CPUs mark entries with a number for the address space (PCID), and Linux has used this since 4.14. So entries can survive, but the two processes still compete for the same places.

**Avoiding the switch.** If a lock is free again after 200 ns, sleeping costs more than waiting. Many locks therefore spin for a short time before they sleep. Network programs with extreme needs go further: they pin one thread to one core and ask the network card again and again, without interrupts and without sleep. The price is a core at 100% all the time.

The subtle point: 20,000 switches per second are not bad by themselves. A busy database server does this all day. Compare the number with the work done. Ten switches per request may be normal. If the number per request doubles after a release, something changed.

## Check yourself
? What belongs to the context of a thread?
! The instruction pointer, the stack pointer, the other registers and the floating-point and vector state. The stack and the heap stay in memory and are not copied.

? In the second run of the program, why is A equal to 66?
! `acc` was not saved. The three-times-ten of B, done twice, stayed in the register, and A continued with it: 6 + 60 = 66. In a real kernel, such a bug would damage random programs.

? Why is a switch between two threads of one process cheaper than between two processes?
! The memory map stays the same. The core does not load another page table, the cached address translations stay valid, and the threads often use the same data in the caches.

? A service got twice as many worker threads. CPU use went up, requests per second went down. How do you test the idea "too many threads"?
! Look at the involuntary switches with `pidstat -wt` and at `r` in `vmstat`. If `r` is far above the number of cores and involuntary switches rose, go back to a pool near the number of cores and measure again.
