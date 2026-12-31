short: Algorithms that find the cheapest way through a network when the steps have different costs. Dijkstra is the usual choice for costs that are not negative, Bellman-Ford also accepts negative ones.
lessons: dsa/13, networks/12, dsa/11
---
## In plain words
Pour water on a map at your starting point. It flows along all streets at the same speed. The first crossing that gets wet is the nearest one, then the second nearest, and so on. When the water arrives at a crossing for the first time, you know its shortest distance. Water that arrives later by another street changes nothing.

**Dijkstra's algorithm** does this with numbers. It finds the cheapest path from one start node to all other nodes of a graph in which each edge has a cost. It always continues at the nearest node that is not finished yet. The costs must not be negative.

## Why it exists
[[graph-search|BFS]] finds the path with the fewest edges. But one direct road can take 60 minutes, while three small roads take 10 minutes each. BFS chooses the direct road.

Trying every path is no solution. Their number grows exponentially: a grid of 10 × 10 blocks already has 184,756 paths from corner to corner that never turn back.

The way out is one observation. If the cheapest path from A to E goes through B, then its first part is also a cheapest path from A to B. So you never need to store whole paths. One best number per node is enough.

## How it works
The algorithm keeps `dist`, the best cost known so far for each node, and a [[heap-structure|priority queue]] that returns the entry with the smallest cost first.

1. Set `dist` of the start to 0 and all others to infinity. Put the start into the queue.
2. Take the entry with the smallest cost. If its cost is larger than the number in `dist`, it is an old entry: throw it away.
3. For each edge from this node, compute `dist + cost`. If this is less than the number of the neighbour, store it, remember the parent, and put the neighbour into the queue. This step is called **relaxing** an edge.
4. Repeat from step 2 until the queue is empty, or until you take out the goal.

```graph
node A 0 0 user
node B 1 0
node E 3 0
node C 1 1
node D 2 1
node F 4 1
A -> B: 7
A -> C: 2
C -> B: 3
C -> D: 8
B -> D: 1
B -> E: 6
D -> E: 2
F -> E: 1
```

**Why is a node final when it is taken out?** Suppose a cheaper path to it existed. That path must leave the finished area somewhere, through another open node. But every open node costs at least as much already, and the rest of the path cannot make it cheaper, because no cost is negative. This is a [[greedy-intervals|greedy]] choice with a proof.

**Why old entries?** The heaps in most standard libraries cannot lower the cost of an entry. So you add a second entry for the same node. The old one comes out later, and step 2 drops it.

With this method the queue holds at most one entry per edge. The cost is O(E log V).

## Worked example
Start at A in the map above. The second column shows the entry that is taken out.

| Step | Taken | Relaxed | Queue afterwards |
|---|---|---|---|
| 1 | A 0 | B = 7, C = 2 | C 2, B 7 |
| 2 | C 2 | B = 5, D = 10 | B 5, B 7, D 10 |
| 3 | B 5 | D = 6, E = 11 | D 6, B 7, D 10, E 11 |
| 4 | D 6 | E = 8 | B 7, E 8, D 10, E 11 |
| 5 | B 7 | old: B is already 5 | E 8, D 10, E 11 |
| 6 | E 8 | none | D 10, E 11 |
| 7, 8 | D 10, E 11 | both are old | empty |

The cheapest path to E is A, C, B, D, E with 2 + 3 + 1 + 2 = **8**. The path with the fewest edges is A, B, E and costs 7 + 6 = 13.

F stays at infinity. It has an edge to E, but nothing leads to F.

## In code
The program prints each entry that it takes out, then the distances and the path to E. Entries with the same cost are ordered by the node, so every language takes them in the same order.

```python
import heapq
from math import inf

NAMES = "ABCDEF"
near = [[(1, 7), (2, 2)], [(3, 1), (4, 6)], [(1, 3), (3, 8)], [(4, 2)], [], [(4, 1)]]

dist, parent = [inf] * 6, [-1] * 6
dist[0] = 0
heap = [(0, 0)]                              # (cost, node): the smallest cost comes first
while heap:
    d, a = heapq.heappop(heap)
    if d > dist[a]:                          # we found a better way in the meantime
        print("skip", NAMES[a], d)
        continue
    print("take", NAMES[a], d)               # from here on dist[a] is final
    for b, cost in near[a]:
        if d + cost < dist[b]:
            dist[b], parent[b] = d + cost, a
            heapq.heappush(heap, (dist[b], b))

print("cost:", *(f"{n}={'none' if d == inf else d}" for n, d in zip(NAMES, dist)))
way, x = [], 4
while x != -1:
    way.append(NAMES[x])
    x = parent[x]
print("way to E:", *reversed(way))
```

```java
import java.util.*;

public class Main {
    record Edge(int to, long cost) {}
    record Entry(long cost, int node) {}

    public static void main(String[] args) {
        String names = "ABCDEF";
        List<List<Edge>> near = List.of(
            List.of(new Edge(1, 7), new Edge(2, 2)), List.of(new Edge(3, 1), new Edge(4, 6)),
            List.of(new Edge(1, 3), new Edge(3, 8)), List.of(new Edge(4, 2)),
            List.of(), List.of(new Edge(4, 1)));

        long[] dist = new long[6];
        int[] parent = new int[6];
        Arrays.fill(dist, Long.MAX_VALUE);
        Arrays.fill(parent, -1);
        dist[0] = 0;
        var heap = new PriorityQueue<Entry>(
            Comparator.comparingLong(Entry::cost).thenComparingInt(Entry::node));
        heap.add(new Entry(0, 0));
        while (!heap.isEmpty()) {
            Entry e = heap.remove();
            int a = e.node();
            boolean old = e.cost() > dist[a];               // we found a better way in the meantime
            System.out.println((old ? "skip " : "take ") + names.charAt(a) + " " + e.cost());
            if (old) continue;
            for (Edge edge : near.get(a)) {
                long d = e.cost() + edge.cost();
                if (d >= dist[edge.to()]) continue;
                dist[edge.to()] = d;
                parent[edge.to()] = a;
                heap.add(new Entry(d, edge.to()));          // an older entry may stay in the heap
            }
        }

        System.out.print("cost:");
        for (int i = 0; i < 6; i++)
            System.out.print(" " + names.charAt(i) + "="
                + (dist[i] == Long.MAX_VALUE ? "none" : dist[i]));
        String way = "";
        for (int x = 4; x != -1; x = parent[x]) way = " " + names.charAt(x) + way;
        System.out.println("\nway to E:" + way);
    }
}
```

```cpp
#include <functional>
#include <iostream>
#include <limits>
#include <queue>
#include <string>
#include <utility>
#include <vector>

int main() {
    using Entry = std::pair<long long, int>;                 // cost, node
    const std::string names = "ABCDEF";
    const std::vector<std::vector<std::pair<int, int>>> near{  // to, cost
        {{1, 7}, {2, 2}}, {{3, 1}, {4, 6}}, {{1, 3}, {3, 8}}, {{4, 2}}, {}, {{4, 1}}};
    const long long none = std::numeric_limits<long long>::max();

    std::vector<long long> dist(6, none);
    std::vector<int> parent(6, -1);
    // std::greater turns the default (largest first) around
    std::priority_queue<Entry, std::vector<Entry>, std::greater<Entry>> heap;
    dist[0] = 0;
    heap.push({0, 0});
    while (!heap.empty()) {
        auto [d, a] = heap.top();
        heap.pop();
        bool old = d > dist[a];                              // we found a better way meanwhile
        std::cout << (old ? "skip " : "take ") << names[a] << " " << d << "\n";
        if (old) continue;
        for (auto [b, cost] : near[a]) {
            if (d + cost >= dist[b]) continue;
            dist[b] = d + cost;
            parent[b] = a;
            heap.push({dist[b], b});                         // an older entry may stay in the heap
        }
    }

    std::cout << "cost:";
    for (int i = 0; i < 6; ++i)
        std::cout << " " << names[i] << "=" << (dist[i] == none ? "none" : std::to_string(dist[i]));
    std::string way;
    for (int x = 4; x != -1; x = parent[x]) way = std::string(" ") + names[x] + way;
    std::cout << "\nway to E:" << way << "\n";
}
```

```go
package main

import (
	"container/heap"
	"fmt"
)

type pair struct{ cost, node int }
type minHeap []pair

func (h minHeap) Len() int      { return len(h) }
func (h minHeap) Swap(i, j int) { h[i], h[j] = h[j], h[i] }
func (h *minHeap) Push(x any)   { *h = append(*h, x.(pair)) }
func (h minHeap) Less(i, j int) bool {
	return h[i].cost < h[j].cost || h[i].cost == h[j].cost && h[i].node < h[j].node
}
func (h *minHeap) Pop() any {
	last := (*h)[len(*h)-1]
	*h = (*h)[:len(*h)-1]
	return last
}

func main() {
	const names, none = "ABCDEF", 1 << 60
	near := [][]pair{{{7, 1}, {2, 2}}, {{1, 3}, {6, 4}}, {{3, 1}, {8, 3}}, {{2, 4}}, {}, {{1, 4}}}
	dist, parent := []int{0, none, none, none, none, none}, []int{-1, -1, -1, -1, -1, -1}
	h := &minHeap{{0, 0}}
	for h.Len() > 0 {
		e := heap.Pop(h).(pair)
		if e.cost > dist[e.node] { // we found a better way in the meantime
			fmt.Printf("skip %c %d\n", names[e.node], e.cost)
			continue
		}
		fmt.Printf("take %c %d\n", names[e.node], e.cost)
		for _, edge := range near[e.node] {
			if d, b := e.cost+edge.cost, edge.node; d < dist[b] {
				dist[b], parent[b] = d, e.node
				heap.Push(h, pair{d, b}) // an older entry may stay in the heap
			}
		}
	}
	fmt.Print("cost:")
	for i, d := range dist {
		if d == none {
			fmt.Printf(" %c=none", names[i])
		} else {
			fmt.Printf(" %c=%d", names[i], d)
		}
	}
	way := ""
	for x := 4; x != -1; x = parent[x] {
		way = " " + names[x:x+1] + way
	}
	fmt.Println("\nway to E:" + way)
}
```

```js
class MinHeap { // Node has no heap of its own. An item is [cost, node].
  items = [];
  less(i, j) {
    const [a, b] = [this.items[i], this.items[j]];
    return a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
  }
  swap(i, j) { [this.items[i], this.items[j]] = [this.items[j], this.items[i]]; }
  push(item) {
    let i = this.items.push(item) - 1;
    for (let up; i > 0 && this.less(i, up = (i - 1) >> 1); i = up) this.swap(i, up);
  }
  pop() {
    this.swap(0, this.items.length - 1);
    const top = this.items.pop();
    for (let i = 0, c; (c = 2 * i + 1) < this.items.length; i = c) {
      if (c + 1 < this.items.length && this.less(c + 1, c)) c++; // the smaller child
      if (!this.less(c, i)) break;
      this.swap(c, i);
    }
    return top;
  }
}

const names = 'ABCDEF';
const near = [[[1, 7], [2, 2]], [[3, 1], [4, 6]], [[1, 3], [3, 8]], [[4, 2]], [], [[4, 1]]];
const dist = Array(6).fill(Infinity), parent = Array(6).fill(-1), heap = new MinHeap();
dist[0] = 0;
heap.push([0, 0]);
while (heap.items.length) {
  const [d, a] = heap.pop(), old = d > dist[a]; // old: we found a better way in the meantime
  console.log(old ? 'skip' : 'take', names[a], d);
  if (old) continue;
  for (const [b, cost] of near[a]) {
    if (d + cost >= dist[b]) continue;
    dist[b] = d + cost;
    parent[b] = a;
    heap.push([dist[b], b]);                    // an older entry may stay in the heap
  }
}
console.log('cost:', ...dist.map((d, i) => `${names[i]}=${d === Infinity ? 'none' : d}`));
let way = '';
for (let x = 4; x !== -1; x = parent[x]) way = ' ' + names[x] + way;
console.log('way to E:' + way);
```

```output
take A 0
take C 2
take B 5
take D 6
skip B 7
take E 8
skip D 10
skip E 11
cost: A=0 B=5 C=2 D=6 E=8 F=none
way to E: A C B D E
```

**What differs between the languages.** `heapq` in Python and `PriorityQueue` in Java return the smallest entry first. `std::priority_queue` in C++ returns the **largest** first, so it needs `std::greater`. In Go you write five small methods for `container/heap`. Infinity is a second trap: `Long.MAX_VALUE + 1` is negative in Java. The program adds only to costs of nodes that it has reached.

## What goes wrong
- **Negative costs.** Take S to A for 2, S to B for 3, and B to A for -2. A is taken first with 2, but the way over B costs 1. A version that never touches a finished node again keeps the wrong 2, without any error. The program above would put A into the queue again and correct it, but such corrections can take exponential time. With a circle of negative total cost it would never stop. Use Bellman-Ford.
- **Finished too early.** In BFS you mark a node when it goes into the queue. Here a better way can still come, as for B in the example. A node is final only when it is taken **out**.
- **No check for old entries.** The answer stays right, but the edges of a node are read again for each old entry.
- **A second limit.** "The cheapest flight with at most one stop" breaks the rule of one number per node: a more expensive way with fewer stops may be needed later. Make (city, stops) the node, or use Bellman-Ford with one round per flight. Each round must read from a copy of the round before, or one round could use two flights.

| Choose | When | Cost |
|---|---|---|
| BFS | All edges cost the same | O(V + E) |
| Dijkstra | Costs are zero or more | O(E log V) |
| Bellman-Ford | Costs can be negative | O(V · E) |
| Topological order | The graph has no circle | O(V + E) |

## One level deeper
**Bellman-Ford** has no queue. It relaxes every edge, and repeats this V - 1 times, because a cheapest path without a circle has at most V - 1 edges. For S, A and B from above, round 1 sets A = 2, B = 3 and then A = 1. Round 2 changes nothing. If one more round still improves a number, there is a circle with negative cost, and no cheapest path exists for the nodes behind it. The textbook example is currency exchange: with the cost -log(rate), a negative circle is a chain of exchanges that ends with more money than it started with.

**Routers use both ideas.** With OSPF, every router knows the map of its area and runs Dijkstra on it. With RIP, a router knows only the distances that its neighbours report, which is Bellman-Ford spread over many machines. Bad news then travels slowly: two routers can point at each other and count upwards. RIP therefore treats 16 hops as infinity. See [[routing]].

**Maps need more.** Dijkstra spreads in all directions, so a search across a country visits millions of crossings. **A\*** adds an estimate of the remaining cost and takes the smallest sum first. The result stays right if the estimate is never too high, for example the straight line divided by the highest speed limit. Route services also compute shortcuts between important crossings in advance.

**Is the heap always best?** No. If nearly every pair of nodes has an edge, a plain array that you scan for the smallest number costs O(V²). The heap version costs O(V² log V) there.

## Check yourself
? Why can the same node be in the queue several times, and why is the result still right?
! Each time a better way is found, a new entry is added, because the heap cannot change the old one. The best entry comes out first. All later ones are larger than `dist` and are skipped.

? You need the path with the highest probability of success, where each edge has a probability between 0 and 1. Can you use Dijkstra?
! Yes. The probabilities are multiplied, and the product never grows when the path gets longer. Take the largest product first, or use -log(p) as a cost. These costs are never negative.

? A route service answers short trips in 5 ms and trips across the country in 4 seconds. The results are right. What is happening?
! Dijkstra visits everything that is nearer than the goal, so the work grows with the area and not with the length of the trip. Stop when the goal is taken out, search from both ends or with A*, and prepare shortcuts for long trips.
