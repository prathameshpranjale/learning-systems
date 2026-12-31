short: The open/closed principle says that you add a new variant by adding new code, not by editing code that already works. A stable core calls an interface, and new cases plug in behind it.
lessons: lld-patterns/1, lld-patterns/16
---
## In plain words
A good drill has one opening at the front. You need a wood drill bit today and a stone bit tomorrow. You buy the new bit and push it in. Nobody opens the motor to teach it about stone.

The motor is **closed**: it is finished, tested, and you do not touch it. The drill is **open**: it can do new jobs. The **open/closed principle** (OCP) asks for the same in code. A module should be open for extension, but closed for modification. New behaviour arrives as new code behind a fixed interface.

## Why it exists
Every edit in working code has a risk. You must read the old code, understand its cases and test all of them again.

It gets worse when the same question is asked in several places. Think of a monitoring tool with alert rules. The type of a rule is checked in `check()`, in `describe()`, in `validate()` and in the settings page. A new type means four edits. The compiler often does not tell you about the one you forgot.

Sometimes you *cannot* edit the code. It belongs to a library, to another team, or to a customer who writes plug-ins. Then an extension point is the only way.

The name comes from Bertrand Meyer's book *Object-Oriented Software Construction* from 1988. He mainly thought of inheritance: a new class extends an old one. Today people mean the version that Robert C. Martin described in 1996: depend on an abstract interface, and add new implementations.

## How it works
```graph
node Core loop 0 0
node Registry 0 1 store
node Rule 1 0
node max 2 0
node jump 2 1
node stuck (new) 2 2
Core loop -> Rule: check()
Core loop -> Registry: find by name
max --> Rule: implements
jump --> Rule
stuck (new) --> Rule
Registry -> stuck (new): creates
```

Three parts work together:

1. **The interface.** It says the minimum that the core needs. Here: give me readings, I answer yes or no. The call goes through [[polymorphism]], so the core does not know the type.
2. **The core.** It holds what stays the same: read the settings, ask the registry for each rule, call it, print the result. It never asks "which type are you?"
3. **The registry.** Settings contain text such as `stuck 3`. Something must turn the word `stuck` into an object. A map from name to a creating function does this. It creates all three rules; the diagram shows only the arrow for the new one.

The registry is the one place that still changes. This is normal. "Closed" never means that no line in the program changes. It means that the change is *one new entry*, and not a new branch inside tested logic.

### How to get there
1. Find the condition that asks for a type. Check that it appears more than once or grows often.
2. Give each branch a class or function of its own. This is the step of [[single-responsibility]]: a variant must have its own place before you can add another one.
3. Name the common shape of the branches. That is the interface.
4. Replace the condition by a lookup and a call.

## Worked example
The monitoring tool has 5 rule types and 4 operations: check, describe, validate, and draw the settings form. Count the places that you must touch.

| Request | `switch` in each operation | One class per type |
|---|---|---|
| Add rule type number 6 | 4 old functions edited | 1 new class with 4 methods, 1 registry entry |
| Add operation number 5 | 1 new function with 5 cases | 1 interface and 5 old classes edited |

Classes make new **types** cheap and new **operations** expensive. The `switch` does the opposite.

Now use the history of the project. Assume 8 new types and 1 new operation in the last year. Count each request alone, with the numbers from the table. The `switch` design costs about 8 × 4 = 32 edits of old functions. The class design costs 8 registry entries and 6 edits for the operation, so 14. With 1 new type and 8 new operations the result turns around: 4 edits against 1 + 8 × 6 = 49.

## In code
The readings are 70, 72, 95, 95, 95. The function `run` is the closed core. At first it reports `stuck` as unknown. After one registration it works. For a rule with one method, a function is enough as the interface.

```python
READINGS = [70, 72, 95, 95, 95]
registry = {}                            # name -> function that creates a rule

def run(settings):                       # the closed core
    for line in settings:
        name, limit = line.split()
        make = registry.get(name)
        if make is None:
            print(f"{line}: unknown rule")
            continue
        rule = make(int(limit))
        print(f"{line}: {'ALERT' if rule(READINGS) else 'ok'}")

def max_rule(limit):
    return lambda values: max(values) > limit

def jump_rule(limit):                    # a big step between two neighbours
    return lambda values: any(abs(b - a) >= limit for a, b in zip(values, values[1:]))

registry["max"] = max_rule
registry["jump"] = jump_rule
settings = ["max 99", "jump 20", "stuck 3"]
run(settings)

# The extension: could live in another file. Nothing above is edited.
def stuck_rule(count):                   # a dead sensor repeats its last value
    return lambda values: len(values) >= count and len(set(values[-count:])) == 1

registry["stuck"] = stuck_rule
print("after the extension")
run(settings)
```

```java
import java.util.*;
import java.util.function.IntFunction;

public class Main {
    interface Rule { boolean alert(int[] values); }

    static final int[] READINGS = {70, 72, 95, 95, 95};
    static final Map<String, IntFunction<Rule>> REGISTRY = new HashMap<>();   // name -> creator

    static void run(List<String> settings) {             // the closed core
        for (String line : settings) {
            String[] part = line.split(" ");
            IntFunction<Rule> make = REGISTRY.get(part[0]);
            if (make == null) { System.out.println(line + ": unknown rule"); continue; }
            Rule rule = make.apply(Integer.parseInt(part[1]));
            System.out.println(line + ": " + (rule.alert(READINGS) ? "ALERT" : "ok"));
        }
    }

    record Max(int limit) implements Rule {
        public boolean alert(int[] v) { return Arrays.stream(v).anyMatch(x -> x > limit); }
    }
    record Jump(int limit) implements Rule {             // a big step between two neighbours
        public boolean alert(int[] v) {
            for (int i = 1; i < v.length; i++) if (Math.abs(v[i] - v[i - 1]) >= limit) return true;
            return false;
        }
    }

    // The extension: could live in another file. The core is not edited.
    record Stuck(int count) implements Rule {            // a dead sensor repeats its last value
        public boolean alert(int[] v) {
            return v.length >= count
                && Arrays.stream(v, v.length - count, v.length).distinct().count() == 1;
        }
    }

    public static void main(String[] args) {
        REGISTRY.put("max", Max::new);
        REGISTRY.put("jump", Jump::new);
        List<String> settings = List.of("max 99", "jump 20", "stuck 3");
        run(settings);
        REGISTRY.put("stuck", Stuck::new);
        System.out.println("after the extension");
        run(settings);
    }
}
```

```cpp
#include <algorithm>
#include <cstdlib>
#include <functional>
#include <iostream>
#include <map>
#include <sstream>
#include <string>
#include <vector>

using Values = std::vector<int>;
using Rule = std::function<bool(const Values&)>;
std::map<std::string, std::function<Rule(int)>> registry;    // name -> creator

void run(const std::vector<std::string>& settings, const Values& readings) {   // the closed core
    for (const auto& line : settings) {
        std::istringstream in(line);
        std::string name;
        int limit = 0;
        in >> name >> limit;
        auto make = registry.find(name);
        if (make == registry.end()) { std::cout << line << ": unknown rule\n"; continue; }
        Rule rule = make->second(limit);
        std::cout << line << ": " << (rule(readings) ? "ALERT" : "ok") << "\n";
    }
}

Rule max_rule(int limit) {
    return [=](const Values& v) { return std::ranges::max(v) > limit; };
}
Rule jump_rule(int limit) {                                  // a big step between two neighbours
    return [=](const Values& v) {
        for (size_t i = 1; i < v.size(); i++) if (std::abs(v[i] - v[i - 1]) >= limit) return true;
        return false;
    };
}
// The extension: could live in another file. The core is not edited.
Rule stuck_rule(int count) {                                 // a dead sensor repeats its last value
    return [=](const Values& v) {
        return std::ssize(v) >= count && std::count(v.end() - count, v.end(), v.back()) == count;
    };
}

int main() {
    const Values readings{70, 72, 95, 95, 95};
    const std::vector<std::string> settings{"max 99", "jump 20", "stuck 3"};
    registry["max"] = max_rule;
    registry["jump"] = jump_rule;
    run(settings, readings);
    registry["stuck"] = stuck_rule;
    std::cout << "after the extension\n";
    run(settings, readings);
}
```

```go
package main

import (
	"fmt"
	"slices"
)

type Rule func(values []int) bool

var word = map[bool]string{true: "ALERT", false: "ok"}
var registry = map[string]func(limit int) Rule{} // name -> creator

func run(settings []string, readings []int) { // the closed core
	for _, line := range settings {
		var name string
		var limit int
		fmt.Sscanf(line, "%s %d", &name, &limit)
		create, ok := registry[name]
		if !ok {
			fmt.Println(line + ": unknown rule")
			continue
		}
		fmt.Println(line+":", word[create(limit)(readings)])
	}
}

func maxRule(limit int) Rule {
	return func(v []int) bool { return slices.Max(v) > limit }
}
func jumpRule(limit int) Rule { // a big step between two neighbours, up or down
	return func(v []int) bool {
		for i := 1; i < len(v); i++ {
			if max(v[i]-v[i-1], v[i-1]-v[i]) >= limit {
				return true
			}
		}
		return false
	}
}

// The extension: could live in another file. The core is not edited.
func stuckRule(count int) Rule { // a dead sensor repeats its last value
	return func(v []int) bool {
		return len(v) >= count && len(slices.Compact(slices.Clone(v[len(v)-count:]))) == 1
	}
}

func main() {
	readings, settings := []int{70, 72, 95, 95, 95}, []string{"max 99", "jump 20", "stuck 3"}
	registry["max"], registry["jump"] = maxRule, jumpRule
	run(settings, readings)
	registry["stuck"] = stuckRule
	fmt.Println("after the extension")
	run(settings, readings)
}
```

```js
const READINGS = [70, 72, 95, 95, 95];
const registry = new Map();              // name -> function that creates a rule

function run(settings) {                 // the closed core
  for (const line of settings) {
    const [name, limit] = line.split(' ');
    const make = registry.get(name);
    if (!make) { console.log(`${line}: unknown rule`); continue; }
    const rule = make(Number(limit));
    console.log(`${line}: ${rule(READINGS) ? 'ALERT' : 'ok'}`);
  }
}

const maxRule = limit => values => values.some(x => x > limit);
const jumpRule = limit => values =>      // a big step between two neighbours
  values.some((x, i) => i > 0 && Math.abs(x - values[i - 1]) >= limit);

registry.set('max', maxRule);
registry.set('jump', jumpRule);
const settings = ['max 99', 'jump 20', 'stuck 3'];
run(settings);

// The extension: could live in another file. Nothing above is edited.
const stuckRule = count => values =>     // a dead sensor repeats its last value
  values.length >= count && new Set(values.slice(-count)).size === 1;

registry.set('stuck', stuckRule);
console.log('after the extension');
run(settings);
```

```output
max 99: ok
jump 20: ALERT
stuck 3: unknown rule
after the extension
max 99: ok
jump 20: ALERT
stuck 3: ALERT
```

**What differs between the languages.** The question is who fills the registry. In Python a decorator above the function can do it, but only if the file is imported. Go packages often register themselves in `init()`, as the `database/sql` drivers do. Java has `ServiceLoader`, which finds implementations on the class path. In C++ the order in which global objects of different files are created is not fixed, so register inside `main` or through a function.

## What goes wrong
- **An interface for a guess.** You build a plug-in system for one case. The second case comes and does not fit the interface. Fix: wait for two or three real cases, then you see what varies.
- **The core still asks for the type.** One line says `if rule is Stuck`. The next type needs its own line. Fix: the interface lacks something. Add a method that every rule can answer.
- **The interface shows too much.** Rules receive the whole monitoring object. Now each change of that object can break each plug-in. Fix: pass only the readings.
- **The extension is never loaded.** The class exists, but nobody registered it. Fix: report unknown names loudly at the start, and list the known ones.

| Choose | When |
|---|---|
| Interface and registry | New types come often, or other people write them |
| `switch` over a fixed list | Types are stable and new operations come often |
| A simple `if` | Two cases in one place |

## One level deeper
**The two directions have a name.** The table above is the *expression problem*. Neither classes nor `switch` makes both directions free. Modern languages at least make the second one safe. In Java 21, a `switch` over a `sealed` interface does not compile if a case is missing and there is no `default`. C++ offers `std::variant` with `std::visit`, and the compiler complains in the same way.

**Real extension points.** PostgreSQL has `CREATE ACCESS METHOD`: an extension brings a new index type, and the query engine calls it through a table of functions. Linux file systems register themselves by name in the kernel, and `mount -t ext4` looks up this name.

**An open interface is a promise.** As soon as strangers implement it, *you* can no longer change it freely. A new method breaks all of them. Java 8 introduced `default` methods for this reason: `Collection` could get `stream()` without breaking existing classes. So the interface must be more stable than everything around it.

**Closed against what?** No code is closed against every change. The rules above are closed against new conditions on one sensor. A rule that compares two sensors breaks the interface. A very good answer says which change the design expects, and which one would hurt. Behaviour that is chosen by the caller, not by a name in the settings, leads to the [[strategy-pattern]].

## Check yourself
? Does fixing a bug in the core break the principle?
! No. The principle is about adding new variants. Wrong code must be corrected where it is.

? The registry changes with every new type. Is the design then really closed?
! Yes, in the useful sense. The tested logic does not change. Adding one entry to a list is a small and safe edit, and it can even live in the file of the new type.

? You have 4 shapes that never change, and every month someone wants a new report about them. Classes or `switch`?
! A `switch` over a fixed list of types. A new report is then one new function. With methods inside the classes, every report would edit the interface and all four classes.

? A new rule works in its unit test, but production prints "unknown rule". What do you check?
! Whether the code that registers the rule runs in production: the file is not imported, the package is missing from the build, or the name in the settings is spelled differently. The core is fine, because it reports exactly this case.
