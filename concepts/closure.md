short: A closure is a function together with the outer variables that it uses. It can use them even after the outer function has returned. A decorator is a closure that wraps another function.
lessons: python/7, python/21, java/10, c-cpp/9
---
## In plain words
A workman leaves the office to repair something at a customer's house. The office closes behind him. He can still work, because he carries a bag with the tools that he needs.

A function can do the same. A **closure** is a function plus the variables that it uses from the place where it was created. These are called **captured** variables. They stay alive as long as the function does.

A **decorator** is one frequent use. It takes a function and returns a new one that does something extra around the original call. The new function carries the original in its bag.

## Why it exists
Local variables normally disappear when a function returns. But we often create a function now and call it later, such as a button handler. That function needs data from its creation, for example which button it belongs to.

Without closures there are two ways, and both are clumsy:

- **Global variables.** Two buttons would share one variable and disturb each other.
- **A class for each small task.** You write fields, a constructor and one method. Java programmers did this with anonymous classes before version 8.

A closure is exactly this pair, function and data, and the compiler builds it for you.

## How it works
Here `allow` is the inner function and `left` is the variable that it captures.

1. The compiler reads the outer function. It sees that the inner function uses `left`, although `left` belongs to the outer one.
2. So `left` must live longer than the call. It goes into a small object on the heap. In Python this object is called a **cell**.
3. When the line `def allow()` runs, the program creates a function object. It contains a pointer to the code and a pointer to the cell.
4. The outer function returns, and its frame disappears. The cell stays, because the function object still points to it.
5. Each call of `allow` reads and writes `left` through the cell.

```graph
node a 0 0 user
node b 0 2 user
node function object 1 1 0
node function object 2 1 2
node cell left=2 2 0 store
node code of allow 2 1
node cell left=1 2 2 store
a -> function object 1
b -> function object 2
function object 1 -> cell left=2
function object 1 -> code of allow
function object 2 -> code of allow
function object 2 -> cell left=1
```

The code exists once. Each call of the outer function creates a **new** cell, so `a` and `b` do not disturb each other.

### Variable or value?
There are two ways to capture:

- **The variable.** The closure sees later changes. Python, JavaScript and Go do this. C++ does it with `[&x]`.
- **The value.** The closure gets a copy at its creation. C++ does this with `[x]`. Java does it too, and therefore allows only variables that never change after their first assignment.

If a closure captures the variable, it reads the value at the time of the **call**. This is called **late binding**. As [[python-names]] explains, a name is a label that can move, and the closure follows the label.

### From closure to decorator
In Python, `@remember` above `def square(n)` means `square = remember(square)`. The inner function of `remember` captures two things: the original function and a dictionary for results. Now the name `square` leads to the wrapper.

```flow
call square(7) > wrapper > result known? > yes: return it
call square(7) > wrapper > result known? > no: call the original > store the result > return it
```

## Worked example
The function `limiter(permits)` returns a closure that says yes as often as there are permits. We create `a = limiter(2)` and `b = limiter(1)`, and call them in turn.

| Call | Its own `left` before | Answer | `left` after |
|---|---|---|---|
| `a()` | 2 | yes | 1 |
| `b()` | 1 | yes | 0 |
| `a()` | 1 | yes | 0 |
| `a()` | 0 | no | 0 |
| `b()` | 0 | no | 0 |

The first `b()` finds 1, although `a` has already changed its own `left`. If `left` were one global variable, the second call of `limiter` would set it to 1, and only the first of these five calls would get a yes.

## In code
The program shows three things: private state per closure, one shared variable against an own copy, and a wrapper that remembers results.

```python
import functools

def limiter(permits):
    left = permits                  # captured, and private to this one closure
    def allow():
        nonlocal left               # without this line, "left -= 1" would make a new local
        if left == 0:
            return "no"
        left -= 1
        return "yes"
    return allow

def remember(fn):                   # a decorator: function in, function out
    known = {}
    @functools.wraps(fn)
    def wrapper(n):
        if n not in known:
            known[n] = fn(n)
        return known[n]
    return wrapper

@remember
def square(n):
    print("working on", n)
    return n * n

a, b = limiter(2), limiter(1)
print("a:", a(), a(), a())
print("b:", b(), b())

shared, own = [], []
for step in (1, 2, 3):
    shared.append(lambda: step)     # looks up "step" when it is called
    own.append(lambda step=step: step)   # the default value is stored now
print("shared variable:", *[f() for f in shared])
print("own copy:", *[f() for f in own])

print(square(7))
print(square(7))
```

```java
import java.util.*;
import java.util.function.*;
import java.util.stream.*;

public class Main {
    static Supplier<String> limiter(int permits) {
        int[] left = {permits};     // the variable never changes, but the array content may
        return () -> {
            if (left[0] == 0) return "no";
            left[0]--;
            return "yes";
        };
    }

    static IntUnaryOperator remember(IntUnaryOperator fn) {
        Map<Integer, Integer> known = new HashMap<>();
        return n -> {
            Integer old = known.get(n);
            if (old != null) return old;
            int result = fn.applyAsInt(n);
            known.put(n, result);
            return result;
        };
    }

    static int square(int n) {
        System.out.println("working on " + n);
        return n * n;
    }

    static String callAll(List<Supplier<Integer>> fs) {
        return fs.stream().map(f -> "" + f.get()).collect(Collectors.joining(" "));
    }

    public static void main(String[] args) {
        var a = limiter(2);
        var b = limiter(1);
        System.out.println("a: " + a.get() + " " + a.get() + " " + a.get());
        System.out.println("b: " + b.get() + " " + b.get());
        List<Supplier<Integer>> shared = new ArrayList<>(), own = new ArrayList<>();
        int[] step = {0};           // capturing a plain "int step" that changes does not compile
        for (int i = 1; i <= 3; i++) {
            step[0] = i;
            shared.add(() -> step[0]);
            int copy = i;
            own.add(() -> copy);
        }
        System.out.println("shared variable: " + callAll(shared));
        System.out.println("own copy: " + callAll(own));

        IntUnaryOperator fast = remember(Main::square);
        System.out.println(fast.applyAsInt(7));
        System.out.println(fast.applyAsInt(7));
    }
}
```

```cpp
#include <functional>
#include <iostream>
#include <string>
#include <unordered_map>
#include <vector>

auto limiter(int permits) {
    return [left = permits]() mutable -> std::string {   // the closure owns its own "left"
        if (left == 0) return "no";
        left--;
        return "yes";
    };
}

template <class F>
auto remember(F fn) {
    return [fn, known = std::unordered_map<int, int>{}](int n) mutable {
        auto it = known.find(n);
        if (it == known.end()) it = known.emplace(n, fn(n)).first;
        return it->second;
    };
}

int square(int n) {
    std::cout << "working on " << n << "\n";
    return n * n;
}

int main() {
    auto a = limiter(2);
    auto b = limiter(1);
    std::cout << "a:";
    for (int i = 0; i < 3; i++) std::cout << " " << a();
    std::cout << "\nb:";
    for (int i = 0; i < 2; i++) std::cout << " " << b();

    std::vector<std::function<int()>> shared, own;
    int step = 0;                              // must live longer than the closures in "shared"
    for (int i = 1; i <= 3; i++) {
        step = i;
        shared.push_back([&step] { return step; });    // a reference to the variable
        own.push_back([step] { return step; });        // a copy of the value
    }
    std::cout << "\nshared variable:";
    for (auto& f : shared) std::cout << " " << f();
    std::cout << "\nown copy:";
    for (auto& f : own) std::cout << " " << f();
    std::cout << "\n";

    auto fast = remember(square);
    int first = fast(7), second = fast(7);
    std::cout << first << "\n" << second << "\n";
}
```

```go
package main

import "fmt"

func limiter(permits int) func() string {
	left := permits // the compiler moves it to the heap, because the closure needs it
	return func() string {
		if left == 0 {
			return "no"
		}
		left--
		return "yes"
	}
}

func remember(fn func(int) int) func(int) int {
	known := map[int]int{}
	return func(n int) int {
		if v, ok := known[n]; ok {
			return v
		}
		known[n] = fn(n)
		return known[n]
	}
}

func square(n int) int {
	fmt.Println("working on", n)
	return n * n
}

func main() {
	a, b := limiter(2), limiter(1)
	fmt.Println("a:", a(), a(), a())
	fmt.Println("b:", b(), b())

	var shared, own []func() int
	var step int // one variable for all rounds
	for step = 1; step <= 3; step++ {
		current := step // a new variable in each round
		shared = append(shared, func() int { return step })
		own = append(own, func() int { return current })
	}
	step = 3 // the loop ended with 4: the closures see this change too
	fmt.Println("shared variable:", shared[0](), shared[1](), shared[2]())
	fmt.Println("own copy:", own[0](), own[1](), own[2]())

	fast := remember(square)
	first, second := fast(7), fast(7)
	fmt.Println(first)
	fmt.Println(second)
}
```

```js
function limiter(permits) {
  let left = permits;               // nobody outside can read or change it
  return () => {
    if (left === 0) return 'no';
    left--;
    return 'yes';
  };
}

function remember(fn) {
  const known = new Map();
  return n => {
    if (!known.has(n)) known.set(n, fn(n));
    return known.get(n);
  };
}

function square(n) {
  console.log('working on', n);
  return n * n;
}

const a = limiter(2), b = limiter(1);
console.log('a:', a(), a(), a());
console.log('b:', b(), b());

const shared = [], own = [];
let step;                           // declared outside: one variable for all rounds
for (step of [1, 2, 3]) {
  const current = step;             // declared inside: a new variable in each round
  shared.push(() => step);
  own.push(() => current);
}
console.log('shared variable:', ...shared.map(f => f()));
console.log('own copy:', ...own.map(f => f()));

const fast = remember(square);
console.log(fast(7));
console.log(fast(7));
```

```output
a: yes yes no
b: yes no
shared variable: 3 3 3
own copy: 1 2 3
working on 7
49
49
```

**What differs between the languages.** Only Python has the `@` syntax here. The others call the wrapping function by hand. `functools.wraps` copies the name and the help text of `square` to the wrapper. Without it, logs and tools would show the name `wrapper`. In C++ the captured data is inside the closure object, so a copy of the closure has its own `left`. In the other four, two names for one closure share the state. C++ also does not extend the life of anything that you capture by reference.

## What goes wrong
- **All callbacks do the same thing.** They share the loop variable. In Python, write `lambda step=step: ...` or use `functools.partial`. In JavaScript, use `let` in the loop head, not `var`. Go creates a new loop variable per round since version 1.22, if `go.mod` names at least that version.
- **`UnboundLocalError` in Python.** The inner function assigns to a captured name, for example `left -= 1`. Python then treats it as a new local variable. Add `nonlocal left`.
- **A reference to something that is gone.** In C++, a lambda with `[&]` is stored and runs after the function has returned. The variable no longer exists. Capture by value whenever the lambda leaves the function.
- **Memory that never becomes free.** A handler captures a large object and is registered in a global list. The object then lives as long as the handler is registered. Remove the handler, or capture only the small value that you need. See [[memory-leak]].
- **Two threads, one captured variable.** The test `left == 0` and the change `left -= 1` are separate steps. Two threads can both see 1, and both answer yes. This is a [[race-condition]].

| Choose | When |
|---|---|
| Closure | One operation and a little private state |
| Class | Several operations on the same state, or you must inspect or save it |
| Decorator | The same extra step around many functions: logging, retries, permissions |

## One level deeper
**Where the data lives.** CPython stores the cells in a tuple, and you can look at them with `allow.__closure__[0].cell_contents`. Normal locals stay in the fast array of the frame, so only captured variables pay for the extra step. Go decides with **escape analysis**: if the closure does not leave the function, everything can stay on the stack. A C++ lambda is an object of an unnamed class, and each capture by value is a field. The call can be inlined, so a lambda passed to `std::sort` usually costs nothing extra. A `std::function` adds an indirect call and may allocate memory on the heap.

**A surprise in V8.** V8 is the engine of Chrome and Node. All closures from one scope share one **context** object for their captured variables. If one function uses a large buffer and another one uses only a counter, the small one still keeps the shared context alive, and with it the buffer.

**Closures and objects are two views of one idea.** A closure is an object with one method. An object is a group of closures over the same state. The [[decorator-pattern]] in object-oriented design does with an interface what a Python decorator does with a function.

**The subtle point: a decorator runs at two moments.** The outer part runs once, when the module is imported. The wrapper runs at each call. So a dictionary in the outer part is shared by all users of that process. This is right for a cache of squares. It is a security bug if the result depends on the logged-in user and the user is not part of the key. And with several worker processes, each one has its own copy.

## Check yourself
? What does a closure contain besides the code?
! The captured variables, or copies of them. In Python, the function object holds a tuple of cells, and each cell holds one variable.

? A Python loop appends `lambda: i` for i = 0, 1, 2. What do the three functions return after the loop, and why?
! All return 2. They capture the variable, not its value, and look it up at the call. After the loop the one shared variable contains 2.

? You write `@cache` on a function that returns the settings of the current user, and it takes no arguments. What happens in production?
! The first caller fills the cache, and every later caller in this process gets the settings of the first user. The wrapper stores results by argument, and here there is none. Pass the user ID as an argument, and use `lru_cache(maxsize=...)`, because `cache` has no size limit.

? A C++ callback works in the debug build and prints strange numbers in the release build. It was created with `[&]` in a function that has returned. Explain.
! The lambda holds a reference to a local variable whose stack memory is used by something else now. Capture by value, or store the data in an object that lives long enough.
