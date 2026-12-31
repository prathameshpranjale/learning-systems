short: Two ways to visit everything that you can reach in a network of nodes and edges. BFS goes outwards level by level and finds the fewest steps. DFS follows one way to its end, then turns back.
lessons: dsa/11, java/3, dsa/12
---
## In plain words
You look for your keys in a large building. First method: search every room next to you, then every room two doors away, then three. Second method: walk through one door after another until a dead end, then go back to the last open door. Both times you mark each door with chalk, so that you never search a room twice.

A **graph** is a set of **nodes** (the rooms) and **edges** (the doors between them). **BFS**, breadth-first search, is the first method. **DFS**, depth-first search, is the second. Both visit every node that can be reached from a start node, and each one exactly once.

## Why it exists
A simple loop sees every element of an array. In a graph you see only the neighbours of one node, and the edges can lead you back to where you came from.

A program that just follows edges fails in two ways. In a circle it runs forever. Without a circle it can still explode: if there are two ways from each stage to the next one, 30 stages have 2^30 different ways, about one billion, although there are fewer than 100 nodes.

A graph search solves both problems with one idea: **remember which nodes you have seen**. The work then depends on the size of the graph only.

## How it works
Both searches keep two things: a set of seen nodes, and a collection of nodes that wait for their turn. The kind of collection makes the difference. See [[queue-stack]].

- BFS uses a **queue**. The node that waited longest is next, so near nodes come before far ones.
- DFS uses a **stack**. The newest node is next, so the search runs deeper. The easy way is [[recursion]]: the call stack does this job. A stack of your own has a trap, explained in "One level deeper".

```graph
node A 0 0 user
node B 1 0
node D 2 0
node E 3 0
node C 1 1
node F 3 1
node G 4 1
A -> B
A -> C
B -> D
D -> E
E -> F
C -> F
F -> G
```

Every connection works in both directions. The arrows only show how you come from A.

### BFS, step by step
1. Mark the start as seen and put it into the queue.
2. Take the node at the front of the queue.
3. For each neighbour that is not seen: mark it, write down from where you came (its **parent**), and put it at the back.
4. Repeat from step 2 until the queue is empty.

At every moment the queue holds nodes of at most two levels: some at distance d, and behind them some at distance d + 1. So the search finishes level d before it begins with d + 1. This is why the first arrival at a node uses the fewest steps.

### DFS, step by step
1. Mark the node as seen.
2. For each neighbour that is not seen: write down the parent and do the same for this neighbour.
3. When no neighbour is left, return to the node before.

When DFS **finishes** a node, all nodes that it found through this node are finished too. [[topological-sort]] and the search for cycles use this fact.

### The cost
Each node is taken once, and each edge is looked at once from each end. That is O(V + E), where V is the number of nodes and E the number of edges. This needs **adjacency lists**: each node stores a list of its neighbours. With a V × V table the cost is O(V²).

## Worked example
BFS on the map above, start A. Neighbours are read in the order of the alphabet.

| Take | New nodes | Queue afterwards | Distance of the new nodes |
|---|---|---|---|
| A | B, C | B C | 1 |
| B | D | C D | 2 |
| C | F | D F | 2 |
| D | E | F E | 3 |
| F | G | E G | 3 |
| E | none | G | |
| G | none | empty | |

F was found from C, and C was found from A. Read the parents backwards and you get the way A, C, F with 2 steps.

DFS starts with B, because B is the first neighbour of A. It continues with D, E and F, and it reaches F after **4** steps. When the search returns to A, C is already seen, so the short way is never used. DFS answers "can I reach F?", not "how far is it?".

## In code
The program runs both searches on the same map. Node H has no connection, so no search from A can find it.

```python
from collections import deque

NAMES = "ABCDEFGH"
NEAR = ["BC", "AD", "AF", "BE", "DF", "CEG", "F", ""]
near = [[NAMES.index(c) for c in s] for s in NEAR]

def bfs(start):
    parent, order, queue = {start: start}, [], deque([start])   # parent also means "seen"
    while queue:
        a = queue.popleft()
        order.append(a)
        for b in near[a]:
            if b not in parent:
                parent[b] = a            # mark when it goes in, not when it comes out
                queue.append(b)
    return order, parent

def dfs(a, order, parent):
    order.append(a)
    for b in near[a]:
        if b not in parent:
            parent[b] = a
            dfs(b, order, parent)
    return order, parent

def show(name, order, parent):
    x = NAMES.index("F")
    way = [x]
    while parent[x] != x:
        x = parent[x]
        way.append(x)
    print(name, "order:", *(NAMES[i] for i in order))
    print(name, "way to F:", *(NAMES[i] for i in reversed(way)), f"({len(way) - 1} steps)")
    print(name, "saw", len(order), "of", len(near), "nodes")

show("BFS", *bfs(0))
show("DFS", *dfs(0, [], {0: 0}))
```

```java
import java.util.*;

public class Main {
    static final String NAMES = "ABCDEFGH";
    static final String[] NEAR = {"BC", "AD", "AF", "BE", "DF", "CEG", "F", ""};

    static List<Integer> bfs(int start, int[] parent) {
        var order = new ArrayList<Integer>();
        var queue = new ArrayDeque<Integer>(List.of(start));
        parent[start] = start;                       // parent also means "seen"
        while (!queue.isEmpty()) {
            int a = queue.remove();
            order.add(a);
            for (char c : NEAR[a].toCharArray()) {
                int b = NAMES.indexOf(c);
                if (parent[b] != -1) continue;
                parent[b] = a;                       // mark when it goes in, not when it comes out
                queue.add(b);
            }
        }
        return order;
    }

    static List<Integer> dfs(int a, int[] parent, List<Integer> order) {
        order.add(a);
        for (char c : NEAR[a].toCharArray()) {
            int b = NAMES.indexOf(c);
            if (parent[b] != -1) continue;
            parent[b] = a;
            dfs(b, parent, order);
        }
        return order;
    }

    static void show(String name, List<Integer> order, int[] parent) {
        var seen = new StringBuilder();
        for (int i : order) seen.append(' ').append(NAMES.charAt(i));
        int x = NAMES.indexOf('F'), steps = 0;
        String way = "F";
        for (; parent[x] != x; x = parent[x], steps++) way = NAMES.charAt(parent[x]) + " " + way;
        System.out.println(name + " order:" + seen);
        System.out.println(name + " way to F: " + way + " (" + steps + " steps)");
        System.out.println(name + " saw " + order.size() + " of " + NEAR.length + " nodes");
    }

    public static void main(String[] args) {
        int[] p = new int[8], q = new int[8];
        Arrays.fill(p, -1);
        Arrays.fill(q, -1);
        show("BFS", bfs(0, p), p);
        q[0] = 0;
        show("DFS", dfs(0, q, new ArrayList<>()), q);
    }
}
```

```cpp
#include <iostream>
#include <queue>
#include <string>
#include <vector>

using Ints = std::vector<int>;
const std::vector<std::string> NEAR{"BC", "AD", "AF", "BE", "DF", "CEG", "F", ""};

Ints bfs(int start, Ints& parent) {
    Ints order;
    std::queue<int> queue;
    queue.push(start);
    parent[start] = start;               // parent also means "seen"
    while (!queue.empty()) {
        int a = queue.front();
        queue.pop();
        order.push_back(a);
        for (char c : NEAR[a]) {
            int b = c - 'A';
            if (parent[b] != -1) continue;
            parent[b] = a;               // mark when it goes in, not when it comes out
            queue.push(b);
        }
    }
    return order;
}

void dfs(int a, Ints& parent, Ints& order) {
    order.push_back(a);
    for (char c : NEAR[a]) {
        int b = c - 'A';
        if (parent[b] != -1) continue;
        parent[b] = a;
        dfs(b, parent, order);
    }
}

void show(const std::string& name, const Ints& order, const Ints& parent) {
    std::cout << name << " order:";
    for (int i : order) std::cout << ' ' << char('A' + i);
    std::string way = "F";
    int steps = 0;
    for (int x = 'F' - 'A'; parent[x] != x; x = parent[x], ++steps)
        way = std::string(1, char('A' + parent[x])) + " " + way;
    std::cout << "\n" << name << " way to F: " << way << " (" << steps << " steps)\n";
    std::cout << name << " saw " << order.size() << " of " << NEAR.size() << " nodes\n";
}

int main() {
    Ints p(8, -1), q(8, -1), order;
    show("BFS", bfs(0, p), p);
    q[0] = 0;
    dfs(0, q, order);
    show("DFS", order, q);
}
```

```go
package main

import "fmt"

var near = []string{"BC", "AD", "AF", "BE", "DF", "CEG", "F", ""}

func bfs(start int, parent []int) (order []int) {
	queue := []int{start}
	parent[start] = start // parent also means "seen"
	for len(queue) > 0 {
		a := queue[0]
		queue = queue[1:]
		order = append(order, a)
		for _, c := range near[a] {
			b := int(c - 'A')
			if parent[b] == -1 {
				parent[b] = a // mark when it goes in, not when it comes out
				queue = append(queue, b)
			}
		}
	}
	return order
}

func dfs(a int, parent, order []int) []int {
	order = append(order, a)
	for _, c := range near[a] {
		b := int(c - 'A')
		if parent[b] == -1 {
			parent[b] = a
			order = dfs(b, parent, order)
		}
	}
	return order
}

func show(name string, order, parent []int) {
	fmt.Print(name, " order:")
	for _, i := range order {
		fmt.Printf(" %c", 'A'+i)
	}
	way := "F"
	for x := 5; parent[x] != x; x = parent[x] { // node 5 is F
		way = fmt.Sprintf("%c %s", 'A'+parent[x], way)
	}
	fmt.Printf("\n%s way to F: %s (%d steps)\n", name, way, len(way)/2)
	fmt.Printf("%s saw %d of %d nodes\n", name, len(order), len(near))
}

func main() {
	p := []int{-1, -1, -1, -1, -1, -1, -1, -1}
	show("BFS", bfs(0, p), p)
	q := []int{0, -1, -1, -1, -1, -1, -1, -1}
	show("DFS", dfs(0, q, nil), q)
}
```

```js
const NAMES = 'ABCDEFGH';
const near = ['BC', 'AD', 'AF', 'BE', 'DF', 'CEG', 'F', '']
  .map(s => [...s].map(c => NAMES.indexOf(c)));

function bfs(start) {
  const parent = new Map([[start, start]]); // parent also means "seen"
  const queue = [start];
  for (let head = 0; head < queue.length; head++) { // an index in place of the slow shift()
    const a = queue[head];
    for (const b of near[a]) {
      if (parent.has(b)) continue;
      parent.set(b, a);                     // mark when it goes in, not when it comes out
      queue.push(b);
    }
  }
  return [queue, parent];                   // the queue now holds the order of the visits
}

function dfs(a, order = [], parent = new Map([[a, a]])) {
  order.push(a);
  for (const b of near[a]) {
    if (parent.has(b)) continue;
    parent.set(b, a);
    dfs(b, order, parent);
  }
  return [order, parent];
}

function show(name, [order, parent]) {
  let x = NAMES.indexOf('F');
  const way = ['F'];
  while (parent.get(x) !== x) {
    x = parent.get(x);
    way.unshift(NAMES[x]);
  }
  console.log(name, 'order:', ...order.map(i => NAMES[i]));
  console.log(name, 'way to F:', ...way, `(${way.length - 1} steps)`);
  console.log(name, 'saw', order.length, 'of', near.length, 'nodes');
}

show('BFS', bfs(0));
show('DFS', dfs(0));
```

```output
BFS order: A B C D F E G
BFS way to F: A C F (2 steps)
BFS saw 7 of 8 nodes
DFS order: A B D E F C G
DFS way to F: A B D E F (4 steps)
DFS saw 7 of 8 nodes
```

**What differs between the languages.** The queue is the trap. Use `deque` in Python and `ArrayDeque` in Java. A Python `list.pop(0)` moves all other elements, and JavaScript's `shift()` can do the same on a large array. The depth of the recursion differs too. Python stops at 1,000 calls by default. A Go stack grows on demand, up to 1 GB on 64-bit systems.

## What goes wrong
- **Marking too late.** If you mark a node when it leaves the queue, every neighbour that sees it earlier adds it again. The queue can then hold one entry per edge.
- **DFS for the shortest way.** The first way that DFS finds is just some way, as the example shows.
- **BFS when the edges have different costs.** BFS counts streets, not minutes. Use [[dijkstra]].
- **Stack overflow.** A recursive DFS over a line of 100,000 nodes makes 100,000 nested calls. Write your own stack.
- **Only one start.** One search sees one connected part. To see everything, start again at each node that is not seen yet.

| Choose | When |
|---|---|
| BFS | You need the fewest steps, or the goal is probably near |
| DFS | You need cycles, an order of dependencies, or all nodes below a node |

## One level deeper
**Memory is the real difference.** BFS stores a whole level, DFS stores one way from the start. If every node has 10 new neighbours, level 6 has a million nodes, but the way to it has 6 steps. This counts only the waiting nodes. In a general graph both searches also need the set of seen nodes, which grows to O(V).

**Your own stack is not automatically DFS.** Replace the queue in the BFS code with a stack, and still mark nodes when they go in. Every node is visited, but not in a real depth-first order. On the map above it takes A, C, F, G, E, D and then B. B counts as found from A, because A marked it at the start. A real DFS would have found it from D. For cycles or a topological order this is a bug. A true DFS stores, for each node on the stack, its position in the list of neighbours.

**Garbage collectors** are graph searches. The JVM starts at roots such as local variables and marks every object that it can reach. It uses its own mark stacks, because recursion over a linked list with a million elements would overflow the thread's stack. See [[garbage-collection]].

**Databases** can search too. In PostgreSQL, `WITH RECURSIVE` adds rows in rounds, much like BFS. With `UNION ALL` nothing remembers the seen rows, and a circle in the data runs forever. `UNION` drops duplicates, but not if each row contains a step counter. PostgreSQL 14 added the `CYCLE` clause for this case.

**Searching from both ends** saves a lot when you know the goal. With 10 neighbours per node and 6 steps, one BFS sees about 1,000,000 nodes. Two searches that meet in the middle see about 2 × 1,000.

## Check yourself
? Why does BFS find the way with the fewest steps?
! The queue returns nodes in the order of their distance. All nodes at distance d are taken before any node at distance d + 1. So no later way can have fewer steps.

? A BFS gives right answers, but its queue grows to 50 million entries in a graph with 1 million nodes. What is wrong?
! The code probably marks nodes when they come out of the queue. Until then, every neighbour adds the same node again. Mark nodes when they go in. Then the queue never holds more than 1 million entries.

? Your recursive DFS works on test data and crashes in production with a stack overflow. The graph is not larger than in the test. How can that be?
! The depth matters, not the number of nodes. The production graph probably contains a long chain, and each step in it is one more nested call. Use your own stack, or BFS.

? You must find whether two people in a social network are connected by at most 6 friendships. How do you search?
! BFS from both people at the same time, always extending the smaller side by one level. Stop when the two sets meet, or when the levels together reach 6.
