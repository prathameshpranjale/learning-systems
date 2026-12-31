short: A small structure that keeps things in groups. It can join two groups and tell whether two things are in the same group, both in almost constant time. It cannot split a group again.
lessons: dsa/12, dsa/13
---
## In plain words
At a party, small groups of friends stand together, and each group has one speaker. To find out whether two people belong together, you ask both for their speaker and compare the names. When two groups join, one speaker gives up the role and points to the other. Nobody else has to be told.

**Union-find**, also called a **disjoint set**, stores a number of things in groups that do not overlap. It has two operations. `find(x)` returns the representative of the group of x. `union(a, b)` joins the group of a with the group of b.

## Why it exists
You add network cables one after another. After each cable you want to know: are computers 3 and 17 connected now? Would this new cable be useless, because both ends are already connected?

- **Search every time.** A [[graph-search|graph search]] answers one question in O(V + E). With 100,000 cables and one question per cable, that is billions of steps.
- **Give each computer a group number.** Now a question costs O(1). But a join must rewrite the numbers of a whole group, which is O(n).

Union-find sits between the two. It does not store the ways between computers. It stores only **who belongs together**, and it makes both operations nearly free.

## How it works
Each group is a tree, but the arrows point **upwards**: a node knows its parent and not its children. The root points to itself, and it is the name of the group. One array `parent` holds everything. Compare this with [[tree-traversal|normal trees]], where you walk downwards.

```graph
node 0 1 0 user
node 1 0 1
node 2 1 1
node 3 1 2
node 4 3 0 user
node 5 2 1
node 6 3 1
node 7 4 0 user
1 -> 0
2 -> 0
3 -> 2
5 -> 4
6 -> 4
```

This picture has three groups with the roots 0, 4 and 7.

```cells
node: 0, 1, 2, 3, 4, 5, 6, 7
parent: *0, 0, 0, 2, *4, 4, 4, *7
```

- **find(x)**: follow the parents until a node points to itself.
- **union(a, b)**: find both roots. If they are the same, a and b are already together. If not, let one root point to the other. This is one write.

The cost is the length of the way to the root. Without care, the tree can become one long chain, and `find` costs O(n). Two small rules prevent this.

1. **Union by size.** Hang the smaller tree under the root of the larger one. A node gets one step deeper only when its group at least doubles. A group can double at most log2(n) times, so no way is longer than log2(n). For one million nodes that is at most 19 steps.
2. **Shorten the path.** While `find` walks up, it lets nodes point further up. The simple version is called **path halving**: `parent[x] = parent[parent[x]]`, then jump there. The next search is faster.

With both rules, m operations cost O(m · α(n)). The function α is the inverse of the Ackermann function. It grows so slowly that it is at most 4 for every n that fits into a computer.

## Worked example
Eight computers and six cables. If both groups have the same size, the root of the first one stays root.

| Cable | Roots | What happens | parent afterwards | Groups |
|---|---|---|---|---|
| Start | | | 0 1 2 3 4 5 6 7 | 8 |
| 0 and 1 | 0, 1 | 1 goes under 0 | 0 0 2 3 4 5 6 7 | 7 |
| 2 and 3 | 2, 3 | 3 goes under 2 | 0 0 2 2 4 5 6 7 | 6 |
| 0 and 2 | 0, 2 | 2 goes under 0 | 0 0 0 2 4 5 6 7 | 5 |
| 4 and 5 | 4, 5 | 5 goes under 4 | 0 0 0 2 4 4 6 7 | 4 |
| 6 and 5 | 6, 4 | 6 goes under 4, the larger group | 0 0 0 2 4 4 4 7 | 3 |
| 1 and 3 | 0, 0 | same group: the cable closes a circle | 0 0 0 **0** 4 4 4 7 | 3 |

Look at the last row. Nothing was joined, but the parent of 3 changed from 2 to 0. The search for the root of 3 shortened the path.

## In code
The first part is the example above. The second part joins 0 with 1, then 0 with 2, and so on up to 1,999. It counts how many nodes all searches visit, first without the two rules and then with them. Here union by size alone already gives the good number, because the tree stays flat. Shortening pays off when trees do get deeper.

```python
class UnionFind:
    def __init__(self, n, rules=True):
        self.parent, self.size, self.rules = list(range(n)), [1] * n, rules
        self.groups, self.visited = n, 0

    def find(self, x):
        self.visited += 1
        while self.parent[x] != x:
            if self.rules:
                self.parent[x] = self.parent[self.parent[x]]   # skip one node from now on
            x = self.parent[x]
            self.visited += 1
        return x

    def union(self, a, b):
        a, b = self.find(a), self.find(b)
        if a == b:
            return False                         # already together
        if not self.rules or self.size[a] < self.size[b]:
            a, b = b, a                          # without rules, a always goes under b
        self.parent[b] = a
        self.size[a] += self.size[b]
        self.groups -= 1
        return True

uf = UnionFind(8)
for a, b in [(0, 1), (2, 3), (0, 2), (4, 5), (6, 5), (1, 3)]:
    print(a, b, "joined," if uf.union(a, b) else "circle,", uf.groups, "groups")
print("parent:", *uf.parent)
for x, y in [(3, 1), (3, 6)]:
    print(x, y, "together" if uf.find(x) == uf.find(y) else "apart")
for rules in (False, True):
    uf = UnionFind(2000, rules)
    for i in range(1, 2000):
        uf.union(0, i)
    print("with rules:" if rules else "no rules:", uf.visited, "nodes visited")
```

```java
import java.util.*;

public class Main {
    static class UnionFind {
        final int[] parent, size;
        final boolean rules;
        int groups, visited;

        UnionFind(int n, boolean rules) {
            parent = new int[n];
            size = new int[n];
            Arrays.setAll(parent, i -> i);
            Arrays.fill(size, 1);
            this.rules = rules;
            groups = n;
        }
        int find(int x) {
            for (visited++; parent[x] != x; visited++) {
                if (rules) parent[x] = parent[parent[x]];       // skip one node from now on
                x = parent[x];
            }
            return x;
        }
        boolean union(int a, int b) {
            a = find(a);
            b = find(b);
            if (a == b) return false;                           // already together
            if (!rules || size[a] < size[b]) { int t = a; a = b; b = t; } // no rules: a under b
            parent[b] = a;
            size[a] += size[b];
            groups--;
            return true;
        }
    }

    public static void main(String[] args) {
        var uf = new UnionFind(8, true);
        for (int[] c : new int[][]{{0, 1}, {2, 3}, {0, 2}, {4, 5}, {6, 5}, {1, 3}}) {
            String what = uf.union(c[0], c[1]) ? " joined, " : " circle, ";
            System.out.println(c[0] + " " + c[1] + what + uf.groups + " groups");
        }
        System.out.print("parent:");
        for (int p : uf.parent) System.out.print(" " + p);
        System.out.println("\n3 1 " + (uf.find(3) == uf.find(1) ? "together" : "apart"));
        System.out.println("3 6 " + (uf.find(3) == uf.find(6) ? "together" : "apart"));
        for (boolean rules : new boolean[]{false, true}) {
            var big = new UnionFind(2000, rules);
            for (int i = 1; i < 2000; i++) big.union(0, i);
            String name = rules ? "with" : "no";
            System.out.println(name + " rules: " + big.visited + " nodes visited");
        }
    }
}
```

```cpp
#include <iostream>
#include <numeric>
#include <utility>
#include <vector>

struct UnionFind {
    std::vector<int> parent, size;
    bool rules;
    int groups, visited = 0;

    UnionFind(int n, bool r) : parent(n), size(n, 1), rules(r), groups(n) {
        std::iota(parent.begin(), parent.end(), 0);      // each node is its own root
    }
    int find(int x) {
        for (++visited; parent[x] != x; ++visited) {
            if (rules) parent[x] = parent[parent[x]];    // skip one node from now on
            x = parent[x];
        }
        return x;
    }
    bool unite(int a, int b) {                           // "union" is a reserved word in C++
        a = find(a);
        b = find(b);
        if (a == b) return false;                        // already together
        if (!rules || size[a] < size[b]) std::swap(a, b);  // without rules, a goes under b
        parent[b] = a;
        size[a] += size[b];
        --groups;
        return true;
    }
    const char* ask(int a, int b) { return find(a) == find(b) ? "together" : "apart"; }
};

int main() {
    UnionFind uf(8, true);
    const std::vector<std::pair<int, int>> cables{{0, 1}, {2, 3}, {0, 2}, {4, 5}, {6, 5}, {1, 3}};
    for (auto [a, b] : cables) {
        const char* what = uf.unite(a, b) ? " joined, " : " circle, ";
        std::cout << a << " " << b << what << uf.groups << " groups\n";
    }
    std::cout << "parent:";
    for (int p : uf.parent) std::cout << " " << p;
    std::cout << "\n3 1 " << uf.ask(3, 1) << "\n3 6 " << uf.ask(3, 6) << "\n";
    for (bool rules : {false, true}) {
        UnionFind big(2000, rules);
        for (int i = 1; i < 2000; ++i) big.unite(0, i);
        std::cout << (rules ? "with" : "no") << " rules: " << big.visited << " nodes visited\n";
    }
}
```

```go
package main

import (
	"fmt"
	"strings"
)

type UnionFind struct {
	parent, size    []int
	rules           bool
	groups, visited int
}

func New(n int, rules bool) *UnionFind {
	u := &UnionFind{make([]int, n), make([]int, n), rules, n, 0}
	for i := range n {
		u.parent[i], u.size[i] = i, 1
	}
	return u
}

func (u *UnionFind) Find(x int) int {
	for u.visited++; u.parent[x] != x; u.visited++ {
		if u.rules {
			u.parent[x] = u.parent[u.parent[x]] // skip one node from now on
		}
		x = u.parent[x]
	}
	return x
}

func (u *UnionFind) Union(a, b int) string {
	a, b = u.Find(a), u.Find(b)
	if a == b {
		return "circle" // already together
	}
	if !u.rules || u.size[a] < u.size[b] {
		a, b = b, a // without rules, a always goes under b
	}
	u.parent[b], u.size[a] = a, u.size[a]+u.size[b]
	u.groups--
	return "joined"
}

func main() {
	uf := New(8, true)
	for _, c := range [][2]int{{0, 1}, {2, 3}, {0, 2}, {4, 5}, {6, 5}, {1, 3}} {
		what := uf.Union(c[0], c[1])
		fmt.Printf("%d %d %s, %d groups\n", c[0], c[1], what, uf.groups)
	}
	fmt.Println("parent:", strings.Trim(fmt.Sprint(uf.parent), "[]"))
	word := map[bool]string{true: "together", false: "apart"}
	fmt.Printf("3 1 %s\n3 6 %s\n", word[uf.Find(3) == uf.Find(1)], word[uf.Find(3) == uf.Find(6)])
	for i, rules := range []bool{false, true} {
		big := New(2000, rules)
		for x := 1; x < 2000; x++ {
			big.Union(0, x)
		}
		fmt.Println([]string{"no", "with"}[i], "rules:", big.visited, "nodes visited")
	}
}
```

```js
class UnionFind {
  constructor(n, rules = true) {
    this.parent = Array.from({ length: n }, (_, i) => i);
    this.size = Array(n).fill(1);
    this.rules = rules;
    this.groups = n;
    this.visited = 0;
  }
  find(x) {
    const p = this.parent;
    for (this.visited++; p[x] !== x; this.visited++) {
      if (this.rules) p[x] = p[p[x]];              // skip one node from now on
      x = p[x];
    }
    return x;
  }
  union(a, b) {
    a = this.find(a);
    b = this.find(b);
    if (a === b) return false;                     // already together
    if (!this.rules || this.size[a] < this.size[b]) [a, b] = [b, a]; // no rules: a goes under b
    this.parent[b] = a;
    this.size[a] += this.size[b];
    this.groups--;
    return true;
  }
}

const uf = new UnionFind(8);
for (const [a, b] of [[0, 1], [2, 3], [0, 2], [4, 5], [6, 5], [1, 3]])
  console.log(a, b, uf.union(a, b) ? 'joined,' : 'circle,', uf.groups, 'groups');
console.log('parent:', ...uf.parent);
for (const [a, b] of [[3, 1], [3, 6]])
  console.log(a, b, uf.find(a) === uf.find(b) ? 'together' : 'apart');
for (const rules of [false, true]) {
  const big = new UnionFind(2000, rules);
  for (let i = 1; i < 2000; i++) big.union(0, i);
  console.log(rules ? 'with rules:' : 'no rules:', big.visited, 'nodes visited');
}
```

```output
0 1 joined, 7 groups
2 3 joined, 6 groups
0 2 joined, 5 groups
4 5 joined, 4 groups
6 5 joined, 3 groups
1 3 circle, 3 groups
parent: 0 0 0 0 4 4 4 7
3 1 together
3 6 apart
no rules: 2000999 nodes visited
with rules: 3998 nodes visited
```

**What differs between the languages.** The five standard libraries have no union-find, so you write these 20 lines yourself. In C++ `union` is a reserved word, so the function needs another name. Names or emails as keys? Give each one a number with a [[hash-table]] first, and keep the arrays of integers.

## What goes wrong
- **Comparing parents, not roots.** In the picture above, 1 and 3 are in the same group, but their parents are 0 and 2. Always compare `find(a) == find(b)`.
- **Joining the nodes, not the roots.** `parent[b] = a` without `find` tears b, with the nodes below it, away from its old group. The rest of that group is not joined.
- **Reading the size at the wrong place.** Only `size[root]` is right. The numbers at all other nodes are old.
- **Using it for directed edges.** "A needs B, A needs C, B needs C" is not a directed circle. Union-find ignores the direction and reports one. For directed circles use [[topological-sort]].
- **Trying to delete.** A removed cable may or may not split the group, and the structure has forgotten the cables. If all changes are known in advance and only delete, read them backwards. Then each deletion becomes a join.

| Choose | When |
|---|---|
| Union-find | Connections only arrive, and you ask between them |
| BFS or DFS | The graph is complete before the first question, or you need the way itself |

## One level deeper
**Kruskal's algorithm** is the classic user. It connects all places as cheaply as possible: sort the possible cables by price, and take each one that joins two different groups. Sorting costs O(E log E). The union-find part is so cheap that it does not matter.

**The two rules are independent.** Union by size alone guarantees O(log n) for every single operation. Shortening alone gives O(log n) only on average over many operations. Both together give α(n), again on average: one single `find` can still take about log2(n) steps.

**A read is a write.** `find` shortens paths, so it changes the array. So two threads that only ask questions still write to the same memory without a lock. In C++ or Go that is a data race, see [[race-condition]]. Use an exclusive lock, or drop the shortening and keep union by size. Then `find` really only reads, and it is still O(log n). Joins need the exclusive lock in both cases.

**Undo.** Without path shortening, one join changes only one parent, one size and the group count. Put these on a stack, and you can take back the last join.

**Where it runs.** Image tools use it to number connected areas of pixels. Compilers use it to join types that must be equal. SciPy offers it as `scipy.cluster.hierarchy.DisjointSet`. For graphs that do not fit on one machine, following parents over the network is too slow. Spark GraphX lets each node take the smallest label of its neighbours instead, round after round, until nothing changes.

## Check yourself
? Why does union by size keep the trees low?
! A node gets one step deeper only when its group goes under a group that is at least as large. The new group has at least twice the size. That can happen at most log2(n) times.

? After a change, your service for "are these accounts linked?" slows down more every day. The results are right. What do you suspect?
! The trees have become long chains. Probably union by size or the path shortening was lost in the change. Measure the steps in `find`: with union by size there are never more than log2(n).

? Two accounts were linked long ago. Under load, while another thread joins groups, the question "are they linked?" sometimes returns no. How is that possible?
! The question needs two searches. `find(a)` returns the old root, then a join hangs this root under another one, and `find(b)` returns the new root. The two differ, although a and b were together all the time. One lock must cover both searches and keep joins out.

? Links between servers also fail and come back. Can you use union-find?
! Not directly, because it cannot split a group. For few changes, rebuild it or run a graph search after each failure. Reading the changes backwards helps only if links never come back, because a returning link becomes a deletion when you read backwards. For a known mix of both there are offline methods that join and undo.
