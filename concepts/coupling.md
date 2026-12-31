short: Coupling is how much one part of a program must know about another. Cohesion is how well the things inside one part belong together. Low coupling and high cohesion keep a change small and in one place.
lessons: lld-patterns/0, lld-patterns/3, microservices/0
---
## In plain words
Think of a kitchen. The knives, the board and the onions lie in one corner, because you use them together. The fuse box is somewhere else, and to cook you need not know how it is wired. If every light switch were wired through the oven, a new oven would mean a visit to every room.

**Coupling** is the strength of the connection between two parts: how much must one know about the other to work? **Cohesion** is the strength of the connection inside one part: do its data and methods serve one purpose? Good design puts what changes together into one place, and keeps the knowledge between places small.

## Why it exists
Most of the work on a program is changing it. The cost of a change is not only the edited line. It is every other place that must follow, and the search for those places.

Suppose the tax rates of a shop are a map from country to percent, and four modules read the map directly. Then a law introduces a reduced rate for books. The map needs a second key. Four modules break, and perhaps a fifth one that reads the same data as text and breaks silently.

Without coupling at all, there is no program: parts must work together. The goal is that each part knows **little** about the others, and only things that seldom change.

## How it works
Two parts can be connected in ways of different strength. From strong to weak:

```layers
Content | One changes the private data of the other
Common | Both read and write the same global data
Control | One passes a flag that steers the inside of the other
Stamp | One passes a large object, the other needs two fields
Data | One passes only the values that are needed
```

You lower coupling in four ways:

1. **Hide the decision.** Offer `priceWithTax(country, product)`, not the map. The callers no longer know that a map exists. The function sees the product, so it can also handle the lower rate for books, and no caller changes.
2. **Turn the arrow around.** Let the detail depend on a small interface that the stable side owns. This is [[dependency-inversion]].
3. **Move the work to the data.** The Law of Demeter says: a method talks to its own fields, its parameters, and objects that it creates. A ticket machine should call `gate.open()`, not `gate.motor().driver().setSpeed(3)`. Otherwise the machine knows that a gate has a motor, and that a motor has a driver.
4. **Raise cohesion.** Split a class whose methods form two groups with separate fields. Each half then needs fewer neighbours. [[single-responsibility]] asks the same question from the side of the people who want changes.

```graph
node checkout 0 0
node invoice 1 0
node report 2 0
node quote 3 0
node pricing 1.5 1
node rates 1.5 2 store
checkout -> pricing
invoice -> pricing
report -> pricing
quote -> pricing
rates --> pricing: implements
```

The arrow from report to invoice is left out here.

## Worked example
You can count coupling. For a module, **Ca** is the number of modules that depend on it, and **Ce** is the number that it depends on. **Instability** = Ce / (Ca + Ce). 0% means: others need it, and it needs nobody, so a change is hard. 100% means: nobody needs it, so it is free to change.

In the first design all four modules read `rates`, and `report` also uses `invoice`. In the second one `pricing` is an interface, and `rates` implements it. The start code in `main`, which creates the objects and connects them, is not counted.

| Module | Before: Ca, Ce | Instability | After: Ca, Ce | Instability |
|---|---|---|---|---|
| checkout | 0, 1 | 100% | 0, 1 | 100% |
| invoice | 1, 1 | 50% | 1, 1 | 50% |
| report | 0, 2 | 100% | 0, 2 | 100% |
| quote | 0, 1 | 100% | 0, 1 | 100% |
| pricing | | | 5, 0 | 0% |
| rates | 4, 0 | **0%** | 0, 1 | **100%** |

The rates change with every new law, but in the first design they sit in the place that is hardest to change. In the second design no other module of the table names `rates`, so a new format edits one module, not five. The total number of arrows did not fall: it is 5 before and 6 after. **Which** module the arrows point to matters more than their number.

Cohesion can be counted too. A class `Customer` has four methods: `rename` uses name; `contact` uses name and email; `addPoints` uses points; `level` uses points and tier. Connect methods that share a field. You get two separate groups, so this is probably two classes. This count is called **LCOM4** (lack of cohesion of methods). The full version also connects methods that call each other.

## In code
The program does the two counts from above. Tools do the same with real programs: JDepend, for example, reads compiled Java classes and prints Ca, Ce and instability for each package.

```python
BEFORE = "checkout>rates invoice>rates report>rates quote>rates report>invoice"
AFTER = ("checkout>pricing invoice>pricing report>pricing quote>pricing report>invoice "
         "rates>pricing")                      # rates now implements the interface

def measure(design, module):
    edges = [e.split(">") for e in design.split()]
    users = sorted(a for a, b in edges if b == module)
    uses = sum(a == module for a, b in edges)
    return users, 100 * uses // (len(users) + uses)

def groups(methods):                           # each method is the set of fields that it uses
    found = []
    for fields in methods:
        merged = set(fields)
        rest = []
        for g in found:
            if g & merged:
                merged |= g                    # a shared field joins the groups
            else:
                rest.append(g)
        found = rest + [merged]
    return found

for name, design in [("before", BEFORE), ("after", AFTER)]:
    users, instability = measure(design, "rates")
    print(f"{name}: rates {instability}% unstable, known by: {' '.join(users) or 'nobody'}")

customer = [{"name"}, {"name", "email"}, {"points"}, {"points", "tier"}]
for g in groups(customer):
    print("group:", " ".join(sorted(g)))
```

```java
import java.util.*;
import java.util.stream.Stream;

public class Main {
    static final String BEFORE =
        "checkout>rates invoice>rates report>rates quote>rates report>invoice";
    static final String AFTER =                // rates now implements the interface
        "checkout>pricing invoice>pricing report>pricing quote>pricing report>invoice "
        + "rates>pricing";

    static void measure(String name, String design, String module) {
        var users = new TreeSet<String>();
        int uses = 0;
        for (String edge : design.split(" ")) {
            String[] e = edge.split(">");
            if (e[1].equals(module)) users.add(e[0]);
            if (e[0].equals(module)) uses++;
        }
        int instability = 100 * uses / (users.size() + uses);
        System.out.println(name + ": " + module + " " + instability + "% unstable, known by: "
            + (users.isEmpty() ? "nobody" : String.join(" ", users)));
    }

    static List<Set<String>> groups(List<Set<String>> methods) {   // the fields of each method
        List<Set<String>> found = new ArrayList<>();
        for (Set<String> fields : methods) {
            Set<String> merged = new TreeSet<>(fields);
            List<Set<String>> rest = new ArrayList<>();
            for (Set<String> g : found) {
                if (Collections.disjoint(g, merged)) rest.add(g);
                else merged.addAll(g);                             // a shared field joins them
            }
            rest.add(merged);
            found = rest;
        }
        return found;
    }

    public static void main(String[] args) {
        measure("before", BEFORE, "rates");
        measure("after", AFTER, "rates");
        List<Set<String>> customer = Stream.of("name", "name email", "points", "points tier")
            .map(s -> Set.of(s.split(" "))).toList();
        for (var g : groups(customer)) System.out.println("group: " + String.join(" ", g));
    }
}
```

```cpp
#include <iostream>
#include <set>
#include <string>
#include <utility>
#include <vector>

using Names = std::set<std::string>;                             // sorted
using Design = std::vector<std::pair<std::string, std::string>>; // {user, used}

void measure(const std::string& name, const Design& design, const std::string& module) {
    Names users;
    size_t uses = 0;
    for (const auto& [user, used] : design) {
        if (used == module) users.insert(user);
        if (user == module) uses++;
    }
    std::cout << name << ": " << module << " " << 100 * uses / (users.size() + uses)
              << "% unstable, known by:";
    for (const auto& u : users) std::cout << " " << u;
    std::cout << (users.empty() ? " nobody\n" : "\n");
}

std::vector<Names> groups(const std::vector<Names>& methods) {   // the fields of each method
    std::vector<Names> found;
    for (Names merged : methods) {
        std::vector<Names> rest;
        for (const Names& g : found) {
            bool shared = false;
            for (const auto& field : g) shared = shared || merged.contains(field);
            if (shared) merged.insert(g.begin(), g.end());       // a shared field joins them
            else rest.push_back(g);
        }
        rest.push_back(merged);
        found = rest;
    }
    return found;
}

int main() {
    measure("before", {{"checkout", "rates"}, {"invoice", "rates"}, {"report", "rates"},
                       {"quote", "rates"}, {"report", "invoice"}}, "rates");
    measure("after", {{"checkout", "pricing"}, {"invoice", "pricing"}, {"report", "pricing"},
                      {"quote", "pricing"}, {"report", "invoice"},
                      {"rates", "pricing"}}, "rates");           // rates implements the interface
    for (const auto& g : groups({{"name"}, {"name", "email"}, {"points"}, {"points", "tier"}})) {
        std::cout << "group:";
        for (const auto& field : g) std::cout << " " << field;
        std::cout << "\n";
    }
}
```

```go
package main

import (
	"cmp"
	"fmt"
	"slices"
	"strings"
)

const before = "checkout>rates invoice>rates report>rates quote>rates report>invoice"
const after = "checkout>pricing invoice>pricing report>pricing quote>pricing report>invoice " +
	"rates>pricing" // rates now implements the interface

func measure(name, design, module string) {
	var users []string
	uses := 0
	for _, edge := range strings.Fields(design) {
		user, used, _ := strings.Cut(edge, ">")
		if used == module {
			users = append(users, user)
		}
		if user == module {
			uses++
		}
	}
	instability := 100 * uses / (len(users) + uses)
	slices.Sort(users)
	known := cmp.Or(strings.Join(users, " "), "nobody") // the first text that is not empty
	fmt.Printf("%s: %s %d%% unstable, known by: %s\n", name, module, instability, known)
}

func groups(methods []string) (found [][]string) { // the fields of each method
	for _, m := range methods {
		merged, rest := strings.Fields(m), [][]string{}
		for _, g := range found {
			if slices.ContainsFunc(g, func(f string) bool { return slices.Contains(merged, f) }) {
				merged = append(merged, g...) // a shared field joins them
			} else {
				rest = append(rest, g)
			}
		}
		slices.Sort(merged)
		found = append(rest, slices.Compact(merged))
	}
	return found
}

func main() {
	measure("before", before, "rates")
	measure("after", after, "rates")
	for _, g := range groups([]string{"name", "name email", "points", "points tier"}) {
		fmt.Println("group:", strings.Join(g, " "))
	}
}
```

```js
const BEFORE = 'checkout>rates invoice>rates report>rates quote>rates report>invoice';
const AFTER = 'checkout>pricing invoice>pricing report>pricing quote>pricing report>invoice '
  + 'rates>pricing'; // rates now implements the interface

function measure(name, design, module) {
  const edges = design.split(' ').map(e => e.split('>'));
  const users = edges.filter(([, used]) => used === module).map(([user]) => user).sort();
  const uses = edges.filter(([user]) => user === module).length;
  const instability = Math.floor(100 * uses / (users.length + uses));
  const known = users.join(' ') || 'nobody';
  console.log(`${name}: ${module} ${instability}% unstable, known by: ${known}`);
}

function groups(methods) { // each method is the set of fields that it uses
  let found = [];
  for (const fields of methods) {
    const merged = new Set(fields), rest = [];
    for (const g of found) {
      if ([...g].some(f => merged.has(f))) g.forEach(f => merged.add(f)); // shared: join them
      else rest.push(g);
    }
    found = [...rest, merged];
  }
  return found;
}

measure('before', BEFORE, 'rates');
measure('after', AFTER, 'rates');
const customer = [['name'], ['name', 'email'], ['points'], ['points', 'tier']];
for (const g of groups(customer)) console.log('group:', [...g].sort().join(' '));
```

```output
before: rates 0% unstable, known by: checkout invoice quote report
after: rates 100% unstable, known by: nobody
group: email name
group: points tier
```

**What differs between the languages.** The languages react differently to a circle of imports. Go does not compile two packages that import each other. Java refuses a circle between modules (`requires`), but allows it between packages. Python and JavaScript load such a circle, and one side may see a half-finished module. In C++, a header couples everyone who includes it: a change in a private field makes all of them compile again.

## What goes wrong
- **A `utils` module that everybody imports.** It has low cohesion and high Ca, so each edit reaches the whole program. Split it by subject: dates, money, text.
- **Merging code that only looks the same.** Two checks belong to two departments. After the merge, each new wish adds a flag, and the departments are coupled through one function. A little duplication is cheaper.
- **Hidden order.** `load()` must run before `price()`, but nothing says so. This is coupling in time. Fix: let the constructor return a finished object.
- **Layers that only pass calls on.** Ten methods that forward to a neighbour do not lower the coupling. If the neighbour changes, the forwarders change too. Hide a decision, not a name.
- **Counting dots.** `list.filter(f).map(g).toList()` does not break the Law of Demeter. It stays with one kind of object and reveals no inner structure.

## One level deeper
**The best measure is history.** Imports show only the visible coupling. Look in version control: which files are changed in the same commit again and again? If `invoice.js` and `email.html` change together in 30 of 40 commits, they are coupled, although neither imports the other. Often they share a fact, such as a date format.

**A network does not remove coupling.** Two services that read the same database table are coupled as strongly as two classes with a global variable, and now you cannot even find the users with the compiler. If two services must always be released together, they are one program with slow calls inside. See [[service-boundary]]. A [[message-queue]] removes the coupling in **time**, because the receiver may be down for a while. The coupling to the **format** of the message stays.

**Sometimes strong coupling is right.** The parts of one [[hash-table]] know each other's memory layout, and that makes it fast. This is fine, because the knowledge stays inside one class. The rule of thumb: the further apart two parts are (another class, another team, another company), the weaker the connection should be.

**Stable is not the same as good.** A module with instability 0% should contain things that seldom change, mostly interfaces and simple values. A concrete, often changed module in that place is the painful case.

The idea of hiding a decision that may change comes from David Parnas, 1972.

## Check yourself
? What do low coupling and high cohesion mean?
! Low coupling: a part knows little about the others. High cohesion: everything inside a part serves one purpose. Together they keep a change in one place.

? A class has eight methods. Four use only the fields for the address, four use only the fields for the login. What do you do?
! The methods form two groups without a common field, so cohesion is low. Split the class into two. First check that no hidden rule connects the two groups.

? Why is `order.customer().address().city()` in twenty places a problem?
! Twenty places know that an order has a customer and a customer has an address. If a customer gets several addresses, all twenty must change. Offer `order.deliveryCity()` and decide in one place.

? A team split its program into six services. Every feature still needs a release of four of them on the same day. What is wrong?
! The borders cut through things that change together. The services are still coupled, probably by shared tables or shared formats. Merge those that always change together, or give each fact one owner with a stable interface.
