short: Some mistakes in C and C++ have no defined result at all. The compiler may assume that they never happen, and it uses this assumption to make code fast. If they do happen, anything can follow.
lessons: c-cpp/6, c-cpp/19, c-cpp/5
---
## In plain words
You tell a builder: "Nobody will ever stand on this balcony." The builder believes you and saves the steel. If somebody does stand there, the builder has not broken a promise. You have.

A C or C++ program makes such promises silently. Signed numbers never overflow. Pointers that you read through are valid. Array indexes are in range. **Undefined behaviour** (UB) is any action that breaks such a promise. The language standard then promises nothing: not which value you get, not whether the program crashes, not what it does afterwards.

So UB is not "a random result". The contract between you and the compiler is gone.

## Why it exists
C had to run on very different machines. A signed overflow wrapped around on one and raised a trap on another. If the standard had chosen one result, all other machines would need extra instructions for each addition.

Today speed is the main reason. A [[pointer]] in C is only an address, so a full check of each read would need extra data and extra work. The standard makes this the programmer's duty. The compiler may then remove work:

- A loop counter that cannot overflow can live in a wider register, and the loop is easier to vectorise.
- A pointer that the program already read through cannot be null, so a later null test is wasted time.
- Two pointers of unrelated types cannot point to the same object, so a value can stay in a register.

Java, Go, Python and JavaScript took the other way: overflow and bad indexes have a defined result. They pay with checks at run time.

## How it works
An optimiser collects **facts** while it reads a function. Each operation that could be undefined gives it a new fact.

```graph
node Your code 0 0 user
node Fact 1 0 store
node Simplify 2 0
node Machine code 3 0
Your code -> Fact: assume no UB
Fact -> Simplify: use it
Simplify -> Machine code: emit
```

1. The compiler sees `x = p->size`. Reading through null is undefined. New fact: `p` is not null.
2. Later it sees `if (p == NULL) return -1;`. With the fact, the condition is always false.
3. Code that can never run is dead code. The compiler deletes the test and the `return`.
4. The program is now faster, and it is correct for every caller that keeps the promise.

Each step is reasonable alone. Together they delete the line that was meant to protect you.

### Three words that are easy to mix up
| Word | Who decides | Example |
|---|---|---|
| **Implementation-defined** | The compiler, and it must document the choice | Whether plain `char` is signed |
| **Unspecified** | The compiler, from a set of allowed results | Which argument of a call is evaluated first |
| **Undefined** | Nobody | Reading element 4 of an array with 4 elements |

## Worked example
This function has a typical mistake: `<=` where `<` is right.

```c
int table[4];
int exists(int v) {
    for (int i = 0; i <= 4; i++)
        if (table[i] == v) return 1;
    return 0;
}
```

Take the role of the compiler and ask when the function can return 0.

| i | Read | Is it allowed? | What follows |
|---|---|---|---|
| 0 to 3 | `table[0]` to `table[3]` | yes | If one equals `v`, return 1 |
| 4 | `table[4]` | no, undefined | A correct program never comes here |
| 5 | none | | `return 0` is only reachable through i = 4 |

To reach `return 0`, the loop must first read `table[4]`. A correct program never does that. So in a correct program, one of the first four elements always matches. The compiler may therefore replace the whole function by `return 1`. It does not have to: another version may read behind the array and look fine for years.

That is why "I tested it and it works" proves little: you tested one compiler, one version and one set of flags.

## In code
This program is a **simulation**. A real undefined action would make the output worthless. It contains a tiny optimiser that knows one rule: after a read, the pointer is not null. Three steps exist: `read` reads through the pointer, `check` returns -1 if it is null, `use` works with it. Each function is called with a null pointer, on a machine where reading address 0 does not crash.

```python
def optimise(steps):
    known, out = False, []           # known: "the pointer is not null"
    for s in steps:
        if s == "check" and known:
            continue                 # always false, so it is dead code
        out.append(s)
        known = True                 # read, use and a passed check all prove it
    return out

def run_with_null(steps):
    for s in steps:
        if s == "check":
            return "returned -1"
        if s == "use":
            return "USED A NULL POINTER"
    return "end"

def show(name, steps):
    print(f"{name}: {' '.join(steps)} -> {run_with_null(steps)}")

for name, steps in [("read first", ["read", "check", "use"]),
                    ("check first", ["check", "read", "use"])]:
    show(name + ", as written", steps)
    show(name + ", optimised", optimise(steps))
```

```java
import java.util.*;

public class Main {
    static List<String> optimise(List<String> steps) {
        boolean known = false;                        // "the pointer is not null"
        var out = new ArrayList<String>();
        for (String s : steps) {
            if (s.equals("check") && known) continue; // always false, so it is dead code
            out.add(s);
            known = true;                             // read, use and a passed check prove it
        }
        return out;
    }

    static String runWithNull(List<String> steps) {
        for (String s : steps) {
            if (s.equals("check")) return "returned -1";
            if (s.equals("use")) return "USED A NULL POINTER";
        }
        return "end";
    }

    static void show(String name, List<String> steps) {
        System.out.println(name + ": " + String.join(" ", steps) + " -> " + runWithNull(steps));
    }

    static void both(String name, List<String> steps) {
        show(name + ", as written", steps);
        show(name + ", optimised", optimise(steps));
    }

    public static void main(String[] args) {
        both("read first", List.of("read", "check", "use"));
        both("check first", List.of("check", "read", "use"));
    }
}
```

```cpp
#include <iostream>
#include <string>
#include <vector>

using Steps = std::vector<std::string>;

Steps optimise(const Steps& steps) {
    bool known = false;                       // "the pointer is not null"
    Steps out;
    for (const auto& s : steps) {
        if (s == "check" && known) continue;  // always false, so it is dead code
        out.push_back(s);
        known = true;                         // read, use and a passed check all prove it
    }
    return out;
}

std::string run_with_null(const Steps& steps) {
    for (const auto& s : steps) {
        if (s == "check") return "returned -1";
        if (s == "use") return "USED A NULL POINTER";
    }
    return "end";
}

void show(const std::string& name, const Steps& steps) {
    std::cout << name << ":";
    for (const auto& s : steps) std::cout << " " << s;
    std::cout << " -> " << run_with_null(steps) << "\n";
}

void both(const std::string& name, const Steps& steps) {
    show(name + ", as written", steps);
    show(name + ", optimised", optimise(steps));
}

int main() {
    both("read first", {"read", "check", "use"});
    both("check first", {"check", "read", "use"});
}
```

```go
package main

import (
	"fmt"
	"strings"
)

func optimise(steps []string) []string {
	known := false // "the pointer is not null"
	var out []string
	for _, s := range steps {
		if s == "check" && known {
			continue // always false, so it is dead code
		}
		out = append(out, s)
		known = true // read, use and a passed check all prove it
	}
	return out
}

func runWithNull(steps []string) string {
	for _, s := range steps {
		switch s {
		case "check":
			return "returned -1"
		case "use":
			return "USED A NULL POINTER"
		}
	}
	return "end"
}

func show(name string, steps []string) {
	fmt.Printf("%s: %s -> %s\n", name, strings.Join(steps, " "), runWithNull(steps))
}

func both(name string, steps ...string) {
	show(name+", as written", steps)
	show(name+", optimised", optimise(steps))
}

func main() {
	both("read first", "read", "check", "use")
	both("check first", "check", "read", "use")
}
```

```js
function optimise(steps) {
  let known = false;                         // "the pointer is not null"
  const out = [];
  for (const s of steps) {
    if (s === 'check' && known) continue;    // always false, so it is dead code
    out.push(s);
    known = true;                            // read, use and a passed check all prove it
  }
  return out;
}

function runWithNull(steps) {
  for (const s of steps) {
    if (s === 'check') return 'returned -1';
    if (s === 'use') return 'USED A NULL POINTER';
  }
  return 'end';
}

const show = (name, steps) =>
  console.log(`${name}: ${steps.join(' ')} -> ${runWithNull(steps)}`);

for (const [name, steps] of [
  ['read first', ['read', 'check', 'use']],
  ['check first', ['check', 'read', 'use']],
]) {
  show(`${name}, as written`, steps);
  show(`${name}, optimised`, optimise(steps));
}
```

```output
read first, as written: read check use -> returned -1
read first, optimised: read use -> USED A NULL POINTER
check first, as written: check read use -> returned -1
check first, optimised: check read use -> returned -1
```

**What differs between the languages.** Only C++ has this problem in ordinary code. Reading through null throws an exception in Java, Python and JavaScript, and it panics in Go. For the largest 32-bit `int` plus 1, Java and Go (`int32`) wrap to the smallest number, by definition. Python integers grow. Go still has one dangerous corner: a [[race-condition|data race]] on a slice or an interface value can damage memory.

## What goes wrong
- **The check comes after the operation.** For positive `b`, `if (a + b < a)` tests for an overflow that already happened, so the compiler may delete the test. Check first: `if (a > INT_MAX - b)`. Do not turn it around: `INT_MAX - a` itself overflows when `a` is negative. In GCC and Clang, `__builtin_add_overflow` does it for you.
- **The middle of two large indexes.** With `lo` = 1,500,000,000 and `hi` = 2,000,000,000, the sum 3,500,000,000 does not fit in a 32-bit `int`. On a machine that wraps, you get -794,967,296, and half of it is a negative index. Write `lo + (hi - lo) / 2`.
- **A value read through the wrong type.** `*(int*)&some_float` breaks the aliasing rule: memory of one type must not be read as an unrelated type. Use `memcpy`, or `std::bit_cast` in C++20. Compilers usually turn both into one instruction.
- **"It works in debug."** With `-O0` the compiler uses fewer facts, so the bug often stays hidden. Even there, no check is guaranteed to survive. Test the build that you ship too.
- **Dead objects.** Reading a local variable that is gone, or freed memory, is UB as well. See [[memory-bugs]].

| Tool | Finds | Misses |
|---|---|---|
| `-Wall -Wextra` | Patterns visible in the source | Most cases that depend on values |
| UBSan, `-fsanitize=undefined` | Overflow, bad shifts, null reads, when they happen | Paths that no test runs |
| ASan, `-fsanitize=address` | Bad memory access on heap and stack | Overflow of numbers |

## One level deeper
**UB can act backwards.** Up to C++23, the C++ standard makes no promise even for the steps *before* the undefined action in the same run. If a branch leads for certain to an undefined action, the compiler may assume that the branch is never taken, and drop work that stands earlier in it. So the line where you see the damage is often not the line with the bug. C is stricter: C23 states that **observable** behaviour that happened before the undefined action, such as text already shown on a terminal, must still appear. Ordinary writes to memory may still be moved or dropped.

**It crosses files.** With link-time optimisation, facts from one source file reach functions in another. So a change in how you [[compile-link|compile and link]] can expose an old bug.

**Big projects change the rules.** The Linux kernel is built with `-fno-strict-overflow`, `-fno-delete-null-pointer-checks` and `-fno-strict-aliasing`. It gives up a little speed for predictable code. But code that needs such flags is no longer portable C.

**The compiler must sometimes tell you.** An expression that C++ evaluates at compile time (`constexpr`) may not contain core-language UB. `constexpr int x = INT_MAX + 1;` is an error.

**Rust draws a border.** Safe Rust is designed to have no UB: an integer overflow panics in debug builds and wraps in release builds by default. Both are defined. UB should be possible only through code marked `unsafe`, so reviewers know where to look.

The very good answer: UB is a contract. The compiler does not punish you. It simply never considers the case.

## Check yourself
? Is the result of an undefined action a random value?
! No. A random value would still be a value. The standard makes no promise about what the program does. It can crash, continue, skip a check or appear to work.

? Why does unsigned overflow not have the same problem?
! The standard defines it: unsigned numbers wrap around, modulo 2 to the power of the number of bits. The compiler may not assume that it never happens.

? A function reads `d->flags` in line 1 and tests `if (!d)` in line 2. The test is missing in the machine code. Is this a compiler bug?
! No. The read in line 1 allows the compiler to assume that `d` is not null, so the test is always false. Move the test in front of the read.

? After a compiler upgrade, one service returns wrong results, but only in the release build. How do you proceed?
! Suspect UB first, not the compiler. Build with ASan and UBSan and run the tests and a typical load. Compare `-O0` and `-O2`, then find the source file that makes the difference.

? Your tests run clean with UBSan. Is the program free of UB?
! No. UBSan sees only what is executed, and it does not cover all kinds of UB. Use after free needs ASan, and data races need TSan.
