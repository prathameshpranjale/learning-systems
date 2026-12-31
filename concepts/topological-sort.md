short: An order for things that depend on each other: each one comes after everything that it needs. The same algorithm also tells you when no such order exists, because the needs form a circle.
lessons: dsa/12, linux/12, dsa/20
---
## In plain words
When you get dressed, socks come before shoes and the shirt comes before the jacket. Between socks and shirt there is no rule. So several orders are right, but "shoes, then socks" is wrong. If somebody adds the rule "the shoes must be on before the socks", no order works any more.

A **topological sort** puts the nodes of a directed graph into a line so that every edge points forward. "Directed" means that an edge has a direction: from the thing that must come first to the thing that needs it. Such a line exists exactly when the graph has no circle. A directed graph without a circle is called a **DAG**, a directed acyclic graph.

## Why it exists
Many programs keep a list of steps by hand: start the database, then the login service, then the API. With fifty steps, somebody adds a new dependency and forgets the list. Then the start fails, or it works on most days because the database is usually fast enough.

A normal sort cannot help. It needs a rule that compares **any** two elements. Here most pairs have no rule at all. If you call such pairs "equal", the sort draws wrong conclusions: socks equal shirt, shirt equals shoes, so socks equal shoes.

So you store only what is really known, "X needs Y", and let the program compute the order.

## How it works
**Kahn's algorithm** (1962) does what you would do by hand: look for something that needs nothing more, do it, and cross it off everywhere.

1. Count for each node how many needs are still open. This number is the **in-degree**: the number of edges that arrive.
2. Put all nodes with the count 0 into a queue.
3. Take a node out and add it to the order. For each node that needs it, lower the count by one. If a count reaches 0, put that node into the queue.
4. If the order contains all nodes, you are done. If nodes remain, there is a circle.

```graph
node config 0 0
node docs 0 1
node logging 1 0
node database 1 1
node auth 2 0
node api 3 1
node web 4 1
config -> logging
config -> database
logging -> auth
database -> auth
database -> api
auth -> api
api -> web
```

Why does step 4 find circles? In a circle, each node waits for another node of the circle. No count there can ever reach 0.

Each node enters the queue once and each edge lowers one count once. The cost is O(V + E): nodes plus edges, the same as for [[graph-search]].

### The second way: depth-first
Start a depth-first search at each node that is still new, and write a node down when it is **finished**, after everything that comes after it. Then reverse the list. To find circles you need three states: new, in progress, finished. An edge to a node **in progress** closes a circle.

## Worked example
Seven parts of a system. The table shows the open needs after each round of Kahn's algorithm. A dash means "already taken".

| Round | Taken | logging | database | auth | api | web |
|---|---|---|---|---|---|---|
| Start | | 1 | 1 | 2 | 2 | 1 |
| 1 | config, docs | 0 | 0 | 2 | 2 | 1 |
| 2 | logging, database | - | - | 0 | 1 | 1 |
| 3 | auth | - | - | - | 0 | 1 |
| 4 | api | - | - | - | - | 0 |
| 5 | web | - | - | - | - | - |

Everything in one round can run at the same time. Five rounds is the minimum, because the longest chain has five nodes: config, database, auth, api, web.

Now give each part a time in seconds: config 1, docs 3, logging 2, database 4, auth 3, api 2, web 1. One after another takes 16 seconds. With enough workers, a part starts when its last need is finished:

| Part | Starts at | Ends at |
|---|---|---|
| config, docs | 0 | 1 and 3 |
| logging, database | 1 | 3 and 5 |
| auth | 5 (waits for database) | 8 |
| api | 8 | 10 |
| web | 10 | 11 |

The total is **11 seconds**, the length of the longest chain: 1 + 4 + 3 + 2 + 1. This chain is the **critical path**. Only a faster step on this chain saves time.

## In code
The program prints the rounds. Then it adds a wrong need, "auth needs api", and shows which nodes are stuck and where the circle is.

```python
NAMES = ["config", "docs", "logging", "database", "auth", "api", "web"]
needs = [[], [], [0], [0], [2, 3], [3, 4], [5]]      # auth needs logging and database

def plan():
    n = len(needs)
    count = [len(x) for x in needs]                  # open needs
    after = [[] for _ in range(n)]
    for a in range(n):
        for b in needs[a]:
            after[b].append(a)
    ready, number = [a for a in range(n) if count[a] == 0], 0
    while ready:
        number += 1
        print(f"round {number}:", *(NAMES[a] for a in ready))
        following = []
        for a in ready:
            for b in after[a]:
                count[b] -= 1
                if count[b] == 0:                    # its last need is done
                    following.append(b)
        ready = following
    stuck = [a for a in range(n) if count[a] > 0]
    if not stuck:
        print("order found")
        return
    print("stuck:", *(NAMES[a] for a in stuck))
    step = lambda a: next(b for b in needs[a] if count[b] > 0)
    x = stuck[0]
    for _ in range(n):                               # walk back until we are surely in the circle
        x = step(x)
    way, y = NAMES[x], step(x)
    while y != x:
        way, y = way + " needs " + NAMES[y], step(y)
    print("circle:", way, "needs", NAMES[x])

plan()
needs[4].append(5)                                   # auth needs api
plan()
```

```java
import java.util.*;

public class Main {
    static final String[] NAMES = {"config", "docs", "logging", "database", "auth", "api", "web"};
    static int[][] needs = {{}, {}, {0}, {0}, {2, 3}, {3, 4}, {5}}; // auth needs logging, database

    static int step(int a, int[] count) {
        for (int b : needs[a]) if (count[b] > 0) return b;
        throw new IllegalStateException();
    }

    static void plan() {
        int n = needs.length, number = 0;
        int[] count = new int[n];                                   // open needs
        var after = new ArrayList<List<Integer>>();
        for (int a = 0; a < n; a++) after.add(new ArrayList<>());
        List<Integer> ready = new ArrayList<>();
        for (int a = 0; a < n; a++) {
            count[a] = needs[a].length;
            for (int b : needs[a]) after.get(b).add(a);
            if (count[a] == 0) ready.add(a);
        }
        while (!ready.isEmpty()) {
            System.out.print("round " + ++number + ":");
            var following = new ArrayList<Integer>();
            for (int a : ready) {
                System.out.print(" " + NAMES[a]);
                for (int b : after.get(a)) if (--count[b] == 0) following.add(b); // last need done
            }
            System.out.println();
            ready = following;
        }
        var stuck = new ArrayList<Integer>();
        for (int a = 0; a < n; a++) if (count[a] > 0) stuck.add(a);
        if (stuck.isEmpty()) { System.out.println("order found"); return; }
        System.out.print("stuck:");
        for (int a : stuck) System.out.print(" " + NAMES[a]);
        int x = stuck.get(0);
        for (int i = 0; i < n; i++) x = step(x, count);             // now surely in the circle
        String way = NAMES[x];
        for (int y = step(x, count); y != x; y = step(y, count)) way += " needs " + NAMES[y];
        System.out.println("\ncircle: " + way + " needs " + NAMES[x]);
    }

    public static void main(String[] args) {
        plan();
        needs[4] = new int[]{2, 3, 5};                              // auth needs api
        plan();
    }
}
```

```cpp
#include <iostream>
#include <string>
#include <vector>

using Ints = std::vector<int>;
const std::vector<std::string> NAMES{"config", "docs", "logging", "database", "auth", "api", "web"};
std::vector<Ints> needs{{}, {}, {0}, {0}, {2, 3}, {3, 4}, {5}};   // auth needs logging, database

void print(const std::string& title, const Ints& nodes) {
    std::cout << title;
    for (int a : nodes) std::cout << " " << NAMES[a];
    std::cout << "\n";
}

int step(int a, const Ints& count) {
    for (int b : needs[a]) if (count[b] > 0) return b;
    return -1;                                                    // not possible for a stuck node
}

void plan() {
    int n = static_cast<int>(needs.size()), number = 0;
    Ints count(n), ready, stuck;                                  // count = open needs
    std::vector<Ints> after(n);
    for (int a = 0; a < n; ++a) {
        count[a] = static_cast<int>(needs[a].size());
        for (int b : needs[a]) after[b].push_back(a);
        if (count[a] == 0) ready.push_back(a);
    }
    while (!ready.empty()) {
        print("round " + std::to_string(++number) + ":", ready);
        Ints following;
        for (int a : ready)
            for (int b : after[a]) if (--count[b] == 0) following.push_back(b);  // last need done
        ready = std::move(following);
    }
    for (int a = 0; a < n; ++a) if (count[a] > 0) stuck.push_back(a);
    if (stuck.empty()) { std::cout << "order found\n"; return; }
    print("stuck:", stuck);
    int x = stuck[0];
    for (int i = 0; i < n; ++i) x = step(x, count);               // now surely in the circle
    std::cout << "circle: " << NAMES[x];
    for (int y = step(x, count); y != x; y = step(y, count)) std::cout << " needs " << NAMES[y];
    std::cout << " needs " << NAMES[x] << "\n";
}

int main() {
    plan();
    needs[4].push_back(5);                                        // auth needs api
    plan();
}
```

```go
package main

import (
	"fmt"
	"slices"
	"strings"
)

var names = strings.Fields("config docs logging database auth api web")
var needs = map[string][]string{"logging": {"config"}, "database": {"config"},
	"auth": {"logging", "database"}, "api": {"database", "auth"}, "web": {"api"}}

func plan() {
	count, after := map[string]int{}, map[string][]string{} // count = open needs
	var ready []string
	for _, a := range names { // walk the slice: the order of a map is random
		for _, b := range needs[a] {
			after[b] = append(after[b], a)
		}
		if count[a] = len(needs[a]); count[a] == 0 {
			ready = append(ready, a)
		}
	}
	for number := 1; len(ready) > 0; number++ {
		fmt.Printf("round %d: %s\n", number, strings.Join(ready, " "))
		var following []string
		for _, a := range ready {
			for _, b := range after[a] {
				if count[b]--; count[b] == 0 { // its last need is done
					following = append(following, b)
				}
			}
		}
		ready = following
	}
	stuck := func(list []string) []string {
		return slices.DeleteFunc(slices.Clone(list), func(a string) bool { return count[a] == 0 })
	}
	if len(stuck(names)) == 0 {
		fmt.Println("order found")
		return
	}
	fmt.Println("stuck:", strings.Join(stuck(names), " "))
	x := stuck(names)[0]
	for range names {
		x = stuck(needs[x])[0] // walk back until we are surely in the circle
	}
	way := x
	for y := stuck(needs[x])[0]; y != x; y = stuck(needs[y])[0] {
		way += " needs " + y
	}
	fmt.Println("circle:", way, "needs", x)
}

func main() {
	plan()
	needs["auth"] = append(needs["auth"], "api")
	plan()
}
```

```js
const NAMES = ['config', 'docs', 'logging', 'database', 'auth', 'api', 'web'];
const needs = [[], [], [0], [0], [2, 3], [3, 4], [5]]; // auth needs logging and database

function plan() {
  const count = needs.map(x => x.length);              // open needs
  const after = needs.map(() => []);
  needs.forEach((list, a) => list.forEach(b => after[b].push(a)));
  const nodes = [...needs.keys()], print = (title, list) =>
    console.log(title, ...list.map(a => NAMES[a]));

  let ready = nodes.filter(a => count[a] === 0);
  for (let number = 1; ready.length; number++) {
    print(`round ${number}:`, ready);
    const following = [];
    for (const a of ready)
      for (const b of after[a]) if (--count[b] === 0) following.push(b); // its last need is done
    ready = following;
  }
  const stuck = nodes.filter(a => count[a] > 0);
  if (!stuck.length) return console.log('order found');
  print('stuck:', stuck);
  const step = a => needs[a].find(b => count[b] > 0);
  let x = stuck[0];
  for (const _ of nodes) x = step(x);                  // now we are surely in the circle
  let way = NAMES[x];
  for (let y = step(x); y !== x; y = step(y)) way += ' needs ' + NAMES[y];
  console.log('circle:', way, 'needs', NAMES[x]);
}

plan();
needs[4].push(5);                                      // auth needs api
plan();
```

```output
round 1: config docs
round 2: logging database
round 3: auth
round 4: api
round 5: web
order found
round 1: config docs
round 2: logging database
stuck: auth api web
circle: api needs auth needs api
```

**What differs between the languages.** Python has this in its standard library since version 3.9: `graphlib.TopologicalSorter`. Its `prepare()` raises `CycleError` for a circle. The standard libraries of the other four have nothing like it. Go changes the order of a map walk on purpose. If you walk the map of needs, your build order can differ from run to run, so the program walks the list of names.

## What goes wrong
- **The edge points the wrong way.** "A needs B" means that B comes first, so the edge goes from B to A. If you mix this up, you get a clean order in which everything comes *before* its needs, and no error.
- **Nobody checks for the circle.** Kahn's algorithm simply stops early and returns a shorter list. Compare its length with the number of nodes, or some services silently never start.
- **The report names innocent nodes.** `web` is stuck in the example, but it is not part of the circle. It only waits for it. Print the circle, not only the stuck nodes.
- **Duplicate edges.** If you remove duplicates from `after` but not from the count, the count never reaches 0.
- **Tests depend on one order.** Several orders are right. A test that expects one fixed list breaks after a harmless change. Check the rule "each node comes after its needs".

## One level deeper
**Rounds waste time.** A loop that waits for the whole round is simple, but one slow task holds back everything. In the example, round 1 ends at second 3 because of `docs`, although logging could start at second 1. Build tools such as `make -j` and Bazel start each task as soon as its own needs are done.

**A circle at run time is a [[deadlock]].** Databases such as PostgreSQL draw the graph "who waits for whom" and look for a circle in it. A build tool finds the circle before it starts. A lock manager finds it while everybody already waits.

**What do real tools do with a circle?**

- **systemd** removes one of the start jobs to break the circle, and writes "Found ordering cycle" to the log. The machine usually boots, but one service is missing.
- **tsort**, a small Unix command for exactly this task, reports "input contains a loop" and still prints an order.
- **pg_dump** sorts tables and views by their dependencies. Two tables can point at each other with foreign keys. It avoids this circle by creating the tables first, then loading the data, and adding the foreign keys at the end. Splitting one node into two often helps in your own code too.

**Is the order unique?** Only if the queue never holds more than one node. If you want one fixed order in all other cases, take a [[heap-structure|priority queue]] in place of the queue. The cost rises to O(E + V log V).

**Longest path.** In a general graph this is a very hard problem. In a DAG it takes one walk in topological order, as in the table of times above. This is [[dynamic-programming]]: when you reach a node, all values that it needs are ready.

## Check yourself
? How does Kahn's algorithm notice a circle?
! It stops before all nodes are taken. The nodes that remain are the circle and everything that depends on it.

? You have 200 tasks and unlimited workers, but the build still takes 12 minutes. More workers do not help. Why?
! The critical path takes 12 minutes. Tasks on this longest chain must run one after another. Make one of them faster, or remove a dependency.

? A service starts correctly on most days, and sometimes it fails because the database is not ready. The start order comes from a topological sort. What do you check first?
! Whether the need is declared at all. Without the edge, the two may start at the same time, and the faster one wins. Then check whether "started" also means "ready": the sort only knows when a step ends, so the step must end with a successful health check.

? Why do you need three states in the depth-first version, and not only "seen" and "not seen"?
! An edge to a finished node is harmless: two nodes simply need the same thing. Only an edge to a node that is still in progress closes a circle.
