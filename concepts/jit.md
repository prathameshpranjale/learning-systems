short: A JIT compiler turns the busy parts of a running program into machine code. It uses facts from the run, such as "this call always meets the same class", to make that code fast.
lessons: java/1, java/20, python/15
---
## In plain words
You arrive in a new city and find your way with a map. Each corner costs time. After walking the same way to work for a week, you know it by heart and stop looking at the map.

A program can do the same. An **interpreter** reads the program step by step, like the map. A **just-in-time compiler** (JIT) watches which parts run often and translates only those into **machine code**, the instructions that the processor runs directly. It does this while the program runs.

## Why it exists
There are two older ways, and each has a weakness.

- **Interpret everything.** The program starts at once and runs on every machine. But for each small step the interpreter must read an instruction, decide what it means and jump to the code for it. This is often 10 to 100 times slower than machine code.
- **Compile everything before the start.** C, C++, Go and Rust do this. The code is fast from the first call. But the compiler does not see the real run. It does not know which `if` is almost never true, or which class arrives at a call.

Java programs are delivered as [[bytecode]], which fits any processor. A JIT gives them speed without losing that. And because it works late, it can use what really happened so far.

Compiling costs CPU time and memory. So the JIT does not compile everything. Usually a small part of the code uses most of the time, and only this part is worth the work.

## How it works
### From cold to hot
HotSpot, the usual JVM, has two compilers. **C1** compiles quickly and adds counters. **C2** takes longer and produces the best code.

```graph
node Interpreter 0 0
node C1 with counters 1 0
node C2 optimised 2 0
node Deoptimise 1 1
Interpreter -> C1 with counters: warm
C1 with counters -> C2 optimised: hot
C2 optimised --> Deoptimise: a guess was wrong
Deoptimise --> Interpreter: continue here
```

1. A method starts in the interpreter, which counts calls and loop turns.
2. After about 200 calls, C1 compiles it. The new code also collects a **profile**: which classes arrive and which branches are taken.
3. After about 5,000 calls, C2 compiles it again with the help of the profile.
4. Both compilers work in background [[thread|threads]]. The old version runs until the new one is ready.

### What the profile buys
- **Inlining** copies the body of a small method into its caller. The call disappears. More important, the compiler now sees both bodies together and can simplify them.
- **Guess and guard.** If a call met only one class, C2 inlines the method of this class. In front of it stands a **guard**, a cheap check that the class is still the same. This often replaces a jump through the [[vtable]].
- **Escape analysis** asks whether an object can be seen outside the compiled code. If not, its fields can live in registers, and no object is created.

### When a guess is wrong
The guard fails. The JVM then rebuilds the state of the interpreter at the same position: same variables, same step. This is **deoptimisation**. The method continues slowly but correctly, and later it is compiled again without the wrong guess.

## Worked example
When is compiling worth it? Take one method with these example numbers:

| | Cost |
|---|---|
| One call, interpreted | 100 ns |
| One call, compiled | 2 ns |
| Compiling once | 500,000 ns |

Compiled code saves 98 ns per call. The cost is paid back after 500,000 / 98 = about **5,100 calls**.

| Calls | Only interpreted | Compiled at the start | Better |
|---|---|---|---|
| 100 | 0.01 ms | 0.50 ms | Interpreter |
| 5,100 | 0.51 ms | 0.51 ms | Equal |
| 1,000,000 | 100 ms | 2.5 ms | Compiler, 40 times |

The JVM cannot know how often a method will run. Its rule is: what already ran often will probably run often again.

## In code
This is a **simulation** of one call site, not a real JIT. A tiny interpreter runs three instructions and notes which kind of discount arrives. After three interpreted calls it "compiles": it builds one direct function with guards for the kinds seen so far. Twelve calls follow: five with `percent`, five with `fixed`, two with `percent`.

```python
CODE = ["load", "discount", "return"]
APPLY = {"percent": lambda x: x * 90 // 100, "fixed": lambda x: x - 5}

def interpret(kind, x):
    stack = []
    for op in CODE:                       # read, decide, act: the slow way
        if op == "load":
            stack.append(x)
        elif op == "discount":
            stack.append(APPLY[kind](stack.pop()))
        else:
            return stack.pop()

def compile_for(seen):
    percent, fixed = "percent" in seen, "fixed" in seen
    def fast(kind, x):
        if percent and kind == "percent": return x * 90 // 100    # guard, inlined body
        if fixed and kind == "fixed": return x - 5
        return None                       # no guard fits: the guess was wrong
    return fast

profile, fast, count = [], None, 0
slow_runs = fast_runs = total = 0
for call, kind in enumerate(["percent"] * 5 + ["fixed"] * 5 + ["percent"] * 2, 1):
    result = fast(kind, 100) if fast else None
    if result is not None:
        fast_runs += 1
    else:
        if fast:
            print(f"call {call}: deoptimise, {kind} is new")
            fast, count = None, 0
        result = interpret(kind, 100)
        slow_runs, count = slow_runs + 1, count + 1
        if kind not in profile: profile.append(kind)
        if count == 3:
            fast = compile_for(profile)
            print(f"call {call}: compile for", *profile)
    total += result
print(f"interpreted {slow_runs}, compiled {fast_runs}, total {total}")
```

```java
import java.util.*;

public class Main {
    interface Fast { int run(String kind, int x); }
    static final int MISS = -1;

    static int interpret(String kind, int x) {
        var stack = new ArrayDeque<Integer>();
        for (String op : List.of("load", "discount", "return")) {   // read, decide, act
            if (op.equals("load")) stack.push(x);
            else if (op.equals("discount")) {
                int v = stack.pop();
                stack.push(kind.equals("percent") ? v * 90 / 100 : v - 5);
            }
        }
        return stack.pop();
    }

    static Fast compileFor(Collection<String> seen) {
        boolean percent = seen.contains("percent"), fixed = seen.contains("fixed");
        return (kind, x) -> {
            if (percent && kind.equals("percent")) return x * 90 / 100;   // guard, inlined body
            if (fixed && kind.equals("fixed")) return x - 5;
            return MISS;                                 // no guard fits: the guess was wrong
        };
    }

    public static void main(String[] args) {
        var profile = new LinkedHashSet<String>();
        Fast fast = null;
        int count = 0, slowRuns = 0, fastRuns = 0, total = 0;
        for (int call = 1; call <= 12; call++) {
            String kind = call > 5 && call <= 10 ? "fixed" : "percent";
            int result = fast == null ? MISS : fast.run(kind, 100);
            if (result != MISS) fastRuns++;
            else {
                if (fast != null) {
                    System.out.println("call " + call + ": deoptimise, " + kind + " is new");
                    fast = null; count = 0;
                }
                result = interpret(kind, 100);
                slowRuns++; profile.add(kind);
                if (++count == 3) {
                    fast = compileFor(profile);
                    System.out.println("call " + call + ": compile for "
                        + String.join(" ", profile));
                }
            }
            total += result;
        }
        System.out.printf("interpreted %d, compiled %d, total %d%n", slowRuns, fastRuns, total);
    }
}
```

```cpp
#include <functional>
#include <iostream>
#include <string>
#include <vector>

enum class Op { load, discount, ret };
constexpr int MISS = -1;

int interpret(const std::string& kind, int x) {
    std::vector<int> stack;
    for (Op op : {Op::load, Op::discount, Op::ret}) {        // read, decide, act: the slow way
        if (op == Op::load) stack.push_back(x);
        else if (op == Op::discount)
            stack.back() = kind == "percent" ? stack.back() * 90 / 100 : stack.back() - 5;
    }
    return stack.back();
}

std::function<int(const std::string&, int)> compile_for(const std::vector<std::string>& seen) {
    bool percent = false, fixed = false;
    for (auto& k : seen) (k == "percent" ? percent : fixed) = true;
    return [=](const std::string& kind, int x) {
        if (percent && kind == "percent") return x * 90 / 100;   // guard, inlined body
        if (fixed && kind == "fixed") return x - 5;
        return MISS;                                    // no guard fits: the guess was wrong
    };
}

int main() {
    std::vector<std::string> profile;
    std::function<int(const std::string&, int)> fast;
    int count = 0, slow_runs = 0, fast_runs = 0, total = 0;
    for (int call = 1; call <= 12; call++) {
        std::string kind = call > 5 && call <= 10 ? "fixed" : "percent";
        int result = fast ? fast(kind, 100) : MISS;
        if (result != MISS) fast_runs++;
        else {
            if (fast) {
                std::cout << "call " << call << ": deoptimise, " << kind << " is new\n";
                fast = nullptr; count = 0;
            }
            result = interpret(kind, 100); slow_runs++;
            if (profile.empty() || profile.back() != kind) profile.push_back(kind);
            if (++count == 3) {
                fast = compile_for(profile);
                std::cout << "call " << call << ": compile for";
                for (auto& k : profile) std::cout << " " << k;
                std::cout << "\n";
            }
        }
        total += result;
    }
    std::cout << "interpreted " << slow_runs << ", compiled " << fast_runs
              << ", total " << total << "\n";
}
```

```go
package main

import (
	"fmt"
	"slices"
	"strings"
)

func interpret(kind string, x int) int {
	acc := 0
	for _, op := range []string{"load", "discount", "return"} { // read, decide, act
		if op == "load" {
			acc = x
		} else if op == "discount" {
			acc = map[string]int{"percent": acc * 90 / 100, "fixed": acc - 5}[kind]
		}
	}
	return acc
}

func compileFor(seen []string) func(string, int) (int, bool) {
	percent, fixed := slices.Contains(seen, "percent"), slices.Contains(seen, "fixed")
	return func(kind string, x int) (int, bool) {
		if percent && kind == "percent" {
			return x * 90 / 100, true // guard, inlined body
		}
		return x - 5, fixed && kind == "fixed" // false: no guard fits, the guess was wrong
	}
}

func main() {
	var profile []string
	fast := compileFor(nil) // no guards yet, so every call goes to the interpreter
	count, slowRuns, total := 0, 0, 0
	for i := range 12 {
		kind := []string{"percent", "fixed", "percent"}[i/5]
		result, ok := fast(kind, 100)
		if !ok {
			if count == 3 { // a guard failed
				fmt.Printf("call %d: deoptimise, %s is new\n", i+1, kind)
				fast, count = compileFor(nil), 0
			}
			result = interpret(kind, 100)
			slowRuns, count = slowRuns+1, count+1
			profile = slices.Compact(append(profile, kind))
			if count == 3 {
				fast = compileFor(profile)
				fmt.Println(fmt.Sprintf("call %d: compile for", i+1), strings.Join(profile, " "))
			}
		}
		total += result
	}
	fmt.Printf("interpreted %d, compiled %d, total %d\n", slowRuns, 12-slowRuns, total)
}
```

```js
const APPLY = { percent: x => Math.floor(x * 90 / 100), fixed: x => x - 5 };

function interpret(kind, x) {
  const stack = [];
  for (const op of ['load', 'discount', 'return']) {   // read, decide, act: the slow way
    if (op === 'load') stack.push(x);
    else if (op === 'discount') stack.push(APPLY[kind](stack.pop()));
    else return stack.pop();
  }
}

function compileFor(seen) {
  const percent = seen.has('percent'), fixed = seen.has('fixed');
  return (kind, x) => {
    if (percent && kind === 'percent') return Math.floor(x * 90 / 100);  // guard, inlined body
    if (fixed && kind === 'fixed') return x - 5;
    return null;                                       // no guard fits: the guess was wrong
  };
}

const kinds = [...Array(5).fill('percent'), ...Array(5).fill('fixed'), 'percent', 'percent'];
const profile = new Set();
let fast = null, count = 0, slowRuns = 0, fastRuns = 0, total = 0;
kinds.forEach((kind, i) => {
  let result = fast ? fast(kind, 100) : null;
  if (result !== null) fastRuns++;
  else {
    if (fast) {
      console.log(`call ${i + 1}: deoptimise, ${kind} is new`);
      fast = null;
      count = 0;
    }
    result = interpret(kind, 100);
    slowRuns++;
    profile.add(kind);
    if (++count === 3) {
      fast = compileFor(profile);
      console.log(`call ${i + 1}: compile for ${[...profile].join(' ')}`);
    }
  }
  total += result;
});
console.log(`interpreted ${slowRuns}, compiled ${fastRuns}, total ${total}`);
```

```output
call 3: compile for percent
call 6: deoptimise, fixed is new
call 8: compile for percent fixed
interpreted 6, compiled 6, total 1105
```

**What differs between the languages.** Java and JavaScript (V8 in Node) do all this themselves, below your program. C++ and Go compile before the start: no warm-up, but also no facts from the current run. Both can read a profile from an earlier run, which is called profile-guided optimisation. CPython interprets bytecode. It has an experimental JIT since version 3.13, which is off by default. PyPy is a Python with a mature JIT.

## What goes wrong
- **Slow after each release.** A new server process begins cold. If it gets its full share of traffic at once, requests wait. Fix: send warm-up requests before the [[health-check]] says "ready", and let the [[load-balancer]] raise the traffic slowly.
- **A benchmark that lies.** You measure the first calls, or C2 removes a calculation because nobody uses the result. Fix: use JMH, which warms up and consumes results.
- **One class too many.** A hot call met two classes. A third one arrives, and the compiler usually stops inlining there. Fix: confirm it with a profiler, then make the choice once outside the loop.
- **Methods that are too large.** By default, C2 does not inline even a hot method above 325 bytes of bytecode. Fix: move the rare part, such as error handling, into its own method.

| Choose | When |
|---|---|
| JIT | A service runs for hours, and peak speed counts |
| Ahead of time, such as GraalVM Native Image | Command-line tools and functions that live for seconds |

## One level deeper
**Replacing a running loop.** `main` may be called once and loop for an hour, so counting calls is not enough. The JVM also counts loop turns. It can swap the active stack frame for a compiled one in the middle of the loop. This is **on-stack replacement**.

**Guesses about the whole program.** Suppose no loaded subclass overrides a method. C2 can then inline it without any guard and note this dependency. When a class with its own version is loaded, the JVM throws the compiled code away. For an interface with one implementation, a cheap type check remains.

**Escape analysis is not a promise.** If a method is not inlined, an object passed to it escapes, and the allocation is back. So a small change in one method can raise the work of the [[garbage-collection|garbage collector]] in another. Measure allocations, do not assume.

**Compiled code needs space.** The JVM keeps it in the **code cache**, 240 MB by default with both compilers. When it is full and cannot be cleaned, compilation stops and new hot methods stay slow.

**Saving the warm-up.** Since Java 25, the AOT cache can store method profiles from a training run. The JIT then knows the hot methods at the start.

**The subtle point:** a JIT is not fast because it compiles. It is fast because it may guess. It may guess because it has a safe way back. Without deoptimisation, every guess would need a proof.

## Check yourself
? Why does the JVM not compile every method at the start?
! Compiling costs CPU time and memory, and most methods run only a few times. The program would start later and gain little. There would also be no profile yet, so the code would be worse.

? Why is inlining more important than the saved call?
! After inlining, the compiler sees caller and callee as one piece. It can remove double checks, fold constants and see that an object never leaves the code. These follow-up steps save more than the call itself.

? What happens when a guard in compiled code fails?
! The JVM deoptimises. It rebuilds the interpreter state at the same position and continues there. The result is correct. Later the method is compiled again with the new facts.

? For one minute after each release, the 99th percentile is ten times higher and the CPU is at 100%. Then all is normal. What do you suspect?
! JIT warm-up. Requests run in the interpreter while compiler threads use the CPU. Warm the process up before it takes traffic, increase its share slowly, and give it more CPU at the start.
