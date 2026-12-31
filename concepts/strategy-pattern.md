short: Strategy puts one step that can be done in several ways behind a small interface. The surrounding code stays the same, and somebody outside chooses which version runs.
lessons: lld-patterns/6, lld-patterns/8, lld-patterns/15, lld-patterns/1
---
## In plain words
A camera body takes the picture. The lens decides how the scene looks: wide, close or very far. The photographer changes the lens, not the camera. This works because every lens has the same mount, and because the body never asks which lens is attached.

The **strategy pattern** does this with code. One class owns a task, called the *context*. One step of the task can vary, and that step sits behind an interface. Each version of the step is a *strategy*. The caller or a setting hands one strategy to the context, and the context calls it without knowing which one it is.

## Why it exists
Take code that calls a remote service again after a failure. The first version waits 100 ms between two calls. Then one team wants longer waits, and another wants waits that double. The usual first answer is a branch:

```js
if (mode === 'fixed') wait = 100;
else if (mode === 'linear') wait = 100 * n;
else if (mode === 'exponential') wait = Math.min(1000, 100 * 2 ** (n - 1));
```

One branch is fine. The trouble starts when it grows:

- Every new policy changes the retry loop, which already worked. Its tests must run again.
- You cannot test the policy alone. You must run the loop too.
- Special settings, such as the limit of 1000, become parameters of the loop, although only one policy needs them.

Subclasses are the other old answer: `FixedRetrier`, `LinearRetrier`. That works for one varying step. With 3 wait policies and 3 rules for which errors count, you need 3 × 3 = 9 subclasses. With strategies you write 3 + 3 = 6 small parts and combine them. This is [[composition|composition over inheritance]] in practice.

## How it works
```graph
node Caller 0 0 user
node Retrier 1 0
node Delay policy 2 0
node Fixed 3 0
node Linear 3 1
node Exponential 3 2
Caller -> Retrier: gives a policy
Retrier -> Delay policy: wait for try n?
Delay policy -> Fixed: one of
Delay policy -> Linear: one of
Delay policy -> Exponential: one of
```

1. **Find the step that varies.** Here it is one question: "How long do I wait after failure number n?"
2. **Give it a small interface.** Input: the number of the failure. Output: milliseconds. Pass only what the step needs.
3. **Write each version.** Settings of one version, such as the limit, go into that version and not into the interface.
4. **Give the strategy to the context**, normally in the constructor. The context stores it and calls it.
5. **Choose in one place.** Some code must still turn the setting `"linear"` into an object. Usually this is a map from name to strategy at program start.

Step 5 is often forgotten. The pattern does not remove the decision. It moves the decision out of the loop to the edge of the program, where it is made once. The loop is now closed for changes and open for new policies, as the [[open-closed|open/closed principle]] asks.

An interface with one method is the same thing as a function. So in most languages today, a strategy is simply a function that you pass as an argument.

## Worked example
A service is down from 0 ms until 2000 ms. We call at 0 ms, and each call takes no time. The limit of the exponential policy is 1000 ms.

| Policy | Waits | Calls happen at (ms) | Failed calls | Success at |
|---|---|---|---|---|
| fixed | 100, 100, ... | 0, 100, 200, ... 2000 | 20 | 2000 ms |
| linear | 100, 200, 300, 400, 500, 600 | 0, 100, 300, 600, 1000, 1500, 2100 | 6 | 2100 ms |
| exponential | 100, 200, 400, 800, 1000 | 0, 100, 300, 700, 1500, 2500 | 5 | 2500 ms |

No policy is best. Fixed notices the recovery first, but sends four times as many failing calls as exponential. That is exactly the situation for a strategy: several correct answers, and the choice depends on the user of the code. For real systems, read [[retry-backoff|retry with backoff]], because random jitter belongs there too.

## In code
The program runs the table above with a simulated clock. The function `retry` never changes. The exponential policy carries its own limit, and a map turns the name from a setting into a policy.

```python
def fixed(n):
    return 100

def linear(n):
    return 100 * n

def exponential(limit):                 # settings stay inside the strategy
    return lambda n: min(limit, 100 * 2 ** (n - 1))

POLICIES = {"fixed": fixed, "linear": linear, "exponential": exponential(1000)}

def retry(up_at, delay):                # the context: it never asks which policy it has
    now = failed = 0
    while now < up_at:                  # the simulated service is still down
        failed += 1
        now += delay(failed)
    return f"{failed} failed calls, success at {now} ms"

for name in ["fixed", "linear", "exponential", "random"]:
    policy = POLICIES.get(name)         # the only place that knows the names
    print(f"{name}: {retry(2000, policy) if policy else 'unknown policy'}")
```

```java
import java.util.*;

public class Main {
    @FunctionalInterface
    interface DelayPolicy { int delay(int failure); }

    static DelayPolicy exponential(int limit) {        // settings stay inside the strategy
        return n -> Math.min(limit, 100 * (1 << (n - 1)));
    }

    static final Map<String, DelayPolicy> POLICIES = Map.of(
        "fixed", n -> 100,
        "linear", n -> 100 * n,
        "exponential", exponential(1000));

    // The context: it never asks which policy it has
    static String retry(int upAt, DelayPolicy policy) {
        int now = 0, failed = 0;
        while (now < upAt) {                           // the simulated service is still down
            failed++;
            now += policy.delay(failed);
        }
        return failed + " failed calls, success at " + now + " ms";
    }

    public static void main(String[] args) {
        for (String name : List.of("fixed", "linear", "exponential", "random")) {
            DelayPolicy p = POLICIES.get(name);        // the only place that knows the names
            System.out.println(name + ": " + (p == null ? "unknown policy" : retry(2000, p)));
        }
    }
}
```

```cpp
#include <algorithm>
#include <functional>
#include <iostream>
#include <map>
#include <string>

using DelayPolicy = std::function<int(int)>;

DelayPolicy exponential(int limit) {                  // settings stay inside the strategy
    return [limit](int n) { return std::min(limit, 100 * (1 << (n - 1))); };
}

// The context: it never asks which policy it has
std::string retry(int up_at, const DelayPolicy& delay) {
    int now = 0, failed = 0;
    while (now < up_at) {                             // the simulated service is still down
        ++failed;
        now += delay(failed);
    }
    return std::to_string(failed) + " failed calls, success at " + std::to_string(now) + " ms";
}

int main() {
    const std::map<std::string, DelayPolicy> policies{
        {"fixed", [](int) { return 100; }},
        {"linear", [](int n) { return 100 * n; }},
        {"exponential", exponential(1000)},
    };
    for (const std::string name : {"fixed", "linear", "exponential", "random"}) {
        auto it = policies.find(name);                // the only place that knows the names
        std::cout << name << ": "
                  << (it == policies.end() ? "unknown policy" : retry(2000, it->second)) << "\n";
    }
}
```

```go
package main

import "fmt"

type DelayPolicy func(failure int) int

func fixed(int) int    { return 100 }
func linear(n int) int { return 100 * n }

func exponential(limit int) DelayPolicy { // settings stay inside the strategy
	return func(n int) int { return min(limit, 100<<(n-1)) }
}

// The context: it never asks which policy it has
func retry(upAt int, delay DelayPolicy) string {
	now, failed := 0, 0
	for now < upAt { // the simulated service is still down
		failed++
		now += delay(failed)
	}
	return fmt.Sprintf("%d failed calls, success at %d ms", failed, now)
}

func main() {
	policies := map[string]DelayPolicy{
		"fixed": fixed, "linear": linear, "exponential": exponential(1000),
	}
	for _, name := range []string{"fixed", "linear", "exponential", "random"} {
		result := "unknown policy"
		if p, ok := policies[name]; ok { // the only place that knows the names
			result = retry(2000, p)
		}
		fmt.Printf("%s: %s\n", name, result)
	}
}
```

```js
const exponential = limit => n => Math.min(limit, 100 * 2 ** (n - 1)); // settings stay inside

const POLICIES = new Map([
  ['fixed', () => 100],
  ['linear', n => 100 * n],
  ['exponential', exponential(1000)],
]);

function retry(upAt, delay) {           // the context: it never asks which policy it has
  let now = 0, failed = 0;
  while (now < upAt) {                  // the simulated service is still down
    failed++;
    now += delay(failed);
  }
  return `${failed} failed calls, success at ${now} ms`;
}

for (const name of ['fixed', 'linear', 'exponential', 'random']) {
  const policy = POLICIES.get(name);    // the only place that knows the names
  console.log(`${name}: ${policy ? retry(2000, policy) : 'unknown policy'}`);
}
```

```output
fixed: 20 failed calls, success at 2000 ms
linear: 6 failed calls, success at 2100 ms
exponential: 5 failed calls, success at 2500 ms
random: unknown policy
```

**What differs between the languages.** Java needs an interface type, your own or a ready one such as `IntUnaryOperator`, and a lambda can fill it. The others pass the function itself. Java, C++ and Go check the signature before the program runs. In Python, a strategy with the wrong number of parameters fails only when it is called. JavaScript reports nothing: a missing value is `undefined`, and the result can become `NaN`. In C++, `std::function` can hold any callable and costs an indirect call. A template parameter would fix the policy at compile time, and the compiler can then inline it. The shift in Java, C++ and Go overflows when n grows large, so limit n in real code.

## What goes wrong
- **The context asks for the type.** `if (policy instanceof Exponential)` brings the old branch back. Fix: move the special behaviour into the strategy, or improve the interface.
- **A strategy with memory is shared.** A policy object that counts failures in a field works in a test. Then two threads use the same object and mix their counts. Fix: keep strategies without changing data, and pass the count in, as above. Otherwise create one object per use.
- **An unknown name falls back silently.** A typing error in the settings selects the default, and nobody notices for weeks. Fix: stop at program start with a clear message.
- **The interface grows for one version.** One strategy needs the customer, another the date, and soon the method has eight parameters. Fix: give special data to the constructor of the strategy that needs it.
- **Too early.** One algorithm behind an interface is one more file to open and no gain.

| Choose | When |
|---|---|
| A plain `if` | Two versions, one place, seldom changed |
| A function as argument | The step is one question with one answer |
| An interface with classes | The strategy has several methods, settings or its own dependencies |
| The [[state-pattern]] | The object changes its own behaviour as its life goes on |

## One level deeper
**Linux** has strategies inside the kernel. The TCP code calls its [[congestion-control]] algorithm through a structure of function pointers, `tcp_congestion_ops`. CUBIC and BBR fill the same structure. The system has a default, and a program can choose another one for a single socket with the option `TCP_CONGESTION`. Each connection keeps its private numbers in its own memory area, so the shared algorithm itself stays without state.

**Sorting** shows that an interface is more than a method signature. A Java `Comparator` must also be consistent: if a < b and b < c, then a < c. A comparator that breaks this compiles. `List.sort` may then throw "Comparison method violates its general contract!", but only for some inputs. So write the rules of the strategy down, and run the same tests against every version. This is the [[liskov]] principle.

**Cost.** A call through an interface is usually a few nanoseconds or less. The [[jit]] compiler of the JVM can often inline the call when one place in the code sees only one or two types. With three or more it usually makes a real indirect call. This matters in a loop over millions of numbers, and not around a network call.

## Check yourself
? What are the two roles in the strategy pattern, and who chooses?
! The context owns the task and calls the step. The strategy is one version of the step. Somebody outside the context chooses: the caller, a setting, or the code that builds the objects.

? The pattern should remove the `switch`, but there is still a map from names to strategies. What did we gain?
! The decision is now made once, at the edge of the program. The algorithm no longer contains it, so new versions do not change the algorithm, and each version can be tested alone.

? A pricing strategy works in all tests. In production, some customers get the discount of another customer. What do you suspect?
! The strategy object probably keeps customer data in a field and is shared by several threads. One request overwrites the field of the other. Pass the data as a parameter, or create one object per request.

? When would you refuse to use this pattern?
! When there is only one version and no real plan for a second, or when two versions are used in one place and hardly ever change. An `if` is then easier to read.
