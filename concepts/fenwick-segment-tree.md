short: Two tree structures that answer questions about a range, such as a sum or a minimum, while the values keep changing. Both a question and a change cost O(log n) steps.
lessons: dsa/17, dsa/1
---
## In plain words
A shop writes down its sales for each day. The boss asks all the time: "How much did we sell from day 40 to day 300?" Adding 261 numbers each time is slow. So the shop also keeps totals per week, per month and per quarter. Now the answer needs only a few of these totals. If one day is corrected, only the few totals that contain this day must change.

A **segment tree** and a **Fenwick tree** are this idea as a data structure. They store results for blocks of 1, 2, 4, 8 ... elements.

## Why it exists
You have n numbers, and two kinds of work arrive in any order: change one value, and ask for the total of a range.

| Structure | Change one value | Ask for a range |
|---|---|---|
| Plain array | O(1) | O(n) |
| [[prefix-sum]] | O(n) | O(1) |
| Fenwick or segment tree | O(log n) | O(log n) |

With 1,000,000 numbers, their slow job costs up to 1,000,000 steps. A tree needs about 20.

## How it works
### Segment tree: a tree over the array
Each leaf holds one element. Each inner node holds the combined result of its two children: their sum, or their minimum, or their maximum. It is a balanced binary tree (see [[tree-traversal]]), so it has about log₂ n levels.

```tree
1 to 8: sum 31
  1 to 4: sum 15
    1 to 2: sum 6
    3 to 4: sum 9
  5 to 8: sum 16
    5 to 6: sum 6
    7 to 8: sum 10
```

- **Change:** set the leaf, then combine again on the way up to the root. One node per level.
- **Ask:** start at the root. A node that lies fully inside the range gives its stored result. A node fully outside gives nothing. Only nodes that are cut by a border of the range go deeper, and there are at most two of them per level.

The tree needs no pointers. Put it in an array of size 2n: the children of node `i` are `2i` and `2i + 1`, and the leaves start at n. A walk from the root fits this layout only if n is a power of two. The bottom-up walk shown below works for every n.

### Fenwick tree: leave out what you can calculate
For sums, half of the nodes are not needed. If you know the total of 1 to 4 and the total of 1 to 2, a subtraction gives 3 to 4. So a Fenwick tree keeps only n numbers. Place `i` stores the sum of a block that **ends at i**. Its length is the lowest set bit of `i`, written `i & -i` (see [[bit-manipulation]]).

| Place | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
|---|---|---|---|---|---|---|---|---|
| In binary | 0001 | 0010 | 0011 | 0100 | 0101 | 0110 | 0111 | 1000 |
| Block | 1 | 1 to 2 | 3 | 1 to 4 | 5 | 5 to 6 | 7 | 1 to 8 |

- **Sum of 1 to i:** add place `i`, then remove the lowest set bit from `i`. Repeat until `i` is 0.
- **Add to element i:** change place `i`, then *add* the lowest set bit to `i`. Repeat until you leave the array.

Why does the first walk work? 7 is 4 + 2 + 1. The walk 7, 6, 4 reads a block of length 1, then one of length 2, then one of length 4. Together they cover 1 to 7 without a gap. The binary form of `i` *is* the list of blocks.

Why does the second walk work? It must visit every block that contains element `i`, and no other. Adding the lowest set bit leads to the next longer block around the present one. For element 3: place 3 covers only 3, place 4 covers 1 to 4, place 8 covers 1 to 8. The length at least doubles each time, so there are at most log₂ n + 1 places.

## Worked example
The values are 2, 4, 1, 8, 5, 1, 3, 7. Their sum is 31.

| Place | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
|---|---|---|---|---|---|---|---|---|
| Value | 2 | 4 | 1 | 8 | 5 | 1 | 3 | 7 |
| Fenwick tree | 2 | 6 | 1 | 15 | 5 | 6 | 3 | 31 |

**Sum of 3 to 7.** This is (sum of 1 to 7) minus (sum of 1 to 2).
- 1 to 7 reads places 7, 6 and 4: 3 + 6 + 15 = 24.
- 1 to 2 reads place 2: 6.
- 24 - 6 = 18. Check: 1 + 8 + 5 + 1 + 3 = 18.

**Element 3 changes from 1 to 6.** The difference is +5. It goes to places 3, 4 and 8. They become 6, 20 and 36. The same question now gives 3 + 6 + 20 - 6 = 23.

**The minimum of 3 to 7** cannot be found this way. If you know the minimum of 1 to 7 and that of 1 to 2, you cannot "subtract" one from the other. Here you need the segment tree.

**The minimum of 3 to 5 in the segment tree.** The code asks from the bottom up, which needs no recursion. The 8 leaves stand at 8 to 15. Marker `a` starts at the leaf of element 3, which is 10. Marker `b` starts one place *after* the leaf of element 5, which is 13. An odd marker means that the parent would also cover something outside the range, so the code takes this one node and moves the marker inwards.

1. `b` = 13 is odd: move to 12 and take it, value 5. Both markers go to their parents: `a` = 5, `b` = 6.
2. `a` = 5 is odd: take node 5 (elements 3 to 4, minimum 1) and move to 6. Now `a` = `b`, so stop. The minimum is 1.

## In code
Both trees work on the values of the example. The Fenwick tree also reports which places it visits. The segment tree answers minimum questions with the bottom-up walk from above.

```python
class Fenwick:
    def __init__(self, values):
        self.tree = [0] * (len(values) + 1)      # place 0 is not used
        for i, v in enumerate(values, 1):
            self.add(i, v)

    def add(self, i, delta):
        visited = []
        while i < len(self.tree):
            self.tree[i] += delta
            visited.append(i)
            i += i & -i
        return visited

    def prefix(self, i):
        total, visited = 0, []
        while i > 0:
            total += self.tree[i]
            visited.append(i)
            i -= i & -i
        return total, visited

class MinTree:
    def __init__(self, values):
        self.n = len(values)
        self.t = [0] * self.n + values[:]        # leaves start at n
        for i in range(self.n - 1, 0, -1):
            self.t[i] = min(self.t[2 * i], self.t[2 * i + 1])

    def set(self, i, value):
        i += self.n - 1                          # places start at 1
        self.t[i] = value
        while i > 1:
            i //= 2
            self.t[i] = min(self.t[2 * i], self.t[2 * i + 1])

    def query(self, a, b):                       # both ends are included
        best, a, b = float("inf"), a + self.n - 1, b + self.n
        while a < b:
            if a & 1:                            # a is a right child: its parent covers too much
                best = min(best, self.t[a])
                a += 1
            if b & 1:
                b -= 1
                best = min(best, self.t[b])
            a, b = a // 2, b // 2
        return best

values = [2, 4, 1, 8, 5, 1, 3, 7]
f, m = Fenwick(values), MinTree(values)
print("tree:", *f.tree[1:])
total, visited = f.prefix(7)
print("prefix 7:", total, "from places", *visited)
print("sum 3 to 7:", total - f.prefix(2)[0])
print("add 5 to element 3: places", *f.add(3, 5))
print("sum 3 to 7:", f.prefix(7)[0] - f.prefix(2)[0])
print("min 3 to 5:", m.query(3, 5))
m.set(3, 6)
print("min 3 to 5:", m.query(3, 5))
```

```java
import java.util.*;

public class Main {
    static class Fenwick {
        final long[] tree;
        String visited = "";
        Fenwick(int[] values) {
            tree = new long[values.length + 1];
            for (int i = 1; i < tree.length; i++) add(i, values[i - 1]);
        }
        void add(int i, long delta) {
            visited = "";
            for (; i < tree.length; i += i & -i) { tree[i] += delta; visited += " " + i; }
        }
        long prefix(int i) {
            visited = "";
            long total = 0;
            for (; i > 0; i -= i & -i) { total += tree[i]; visited += " " + i; }
            return total;
        }
    }

    static class MinTree {
        final int n;
        final int[] t;
        MinTree(int[] values) {
            n = values.length;
            t = new int[2 * n];
            System.arraycopy(values, 0, t, n, n);          // leaves start at n
            for (int i = n - 1; i > 0; i--) t[i] = Math.min(t[2 * i], t[2 * i + 1]);
        }
        void set(int i, int value) {                       // places start at 1
            t[i += n - 1] = value;
            while ((i /= 2) > 0) t[i] = Math.min(t[2 * i], t[2 * i + 1]);
        }
        int query(int a, int b) {                          // both ends are included
            int best = Integer.MAX_VALUE;
            for (a += n - 1, b += n; a < b; a /= 2, b /= 2) {
                if ((a & 1) == 1) best = Math.min(best, t[a++]);   // the parent covers too much
                if ((b & 1) == 1) best = Math.min(best, t[--b]);
            }
            return best;
        }
    }

    public static void main(String[] args) {
        int[] values = {2, 4, 1, 8, 5, 1, 3, 7};
        var f = new Fenwick(values);
        var m = new MinTree(values);
        System.out.print("tree:");
        for (int i = 1; i < f.tree.length; i++) System.out.print(" " + f.tree[i]);
        System.out.println("\nprefix 7: " + f.prefix(7) + " from places" + f.visited);
        System.out.println("sum 3 to 7: " + (f.prefix(7) - f.prefix(2)));
        f.add(3, 5);
        System.out.println("add 5 to element 3: places" + f.visited);
        System.out.println("sum 3 to 7: " + (f.prefix(7) - f.prefix(2)));
        System.out.println("min 3 to 5: " + m.query(3, 5));
        m.set(3, 6);
        System.out.println("min 3 to 5: " + m.query(3, 5));
    }
}
```

```cpp
#include <algorithm>
#include <climits>
#include <iostream>
#include <string>
#include <vector>

struct Fenwick {
    std::vector<long long> tree;
    std::string visited;
    explicit Fenwick(const std::vector<int>& values) : tree(values.size() + 1) {
        for (size_t i = 1; i < tree.size(); ++i) add(i, values[i - 1]);
    }
    void add(size_t i, long long delta) {
        visited.clear();
        for (; i < tree.size(); i += i & -i) {
            tree[i] += delta;
            visited += " " + std::to_string(i);
        }
    }
    long long prefix(size_t i) {
        visited.clear();
        long long total = 0;
        for (; i > 0; i -= i & -i) { total += tree[i]; visited += " " + std::to_string(i); }
        return total;
    }
};

struct MinTree {
    int n;
    std::vector<int> t;
    explicit MinTree(const std::vector<int>& v) : n(static_cast<int>(v.size())), t(2 * v.size()) {
        std::copy(v.begin(), v.end(), t.begin() + n);      // leaves start at n
        for (int i = n - 1; i > 0; --i) t[i] = std::min(t[2 * i], t[2 * i + 1]);
    }
    void set(int i, int value) {                           // places start at 1
        t[i += n - 1] = value;
        while ((i /= 2) > 0) t[i] = std::min(t[2 * i], t[2 * i + 1]);
    }
    int query(int a, int b) const {                        // both ends are included
        int best = INT_MAX;
        for (a += n - 1, b += n; a < b; a /= 2, b /= 2) {
            if (a & 1) best = std::min(best, t[a++]);      // the parent covers too much
            if (b & 1) best = std::min(best, t[--b]);
        }
        return best;
    }
};

int main() {
    const std::vector<int> values{2, 4, 1, 8, 5, 1, 3, 7};
    Fenwick f(values);
    MinTree m(values);
    std::cout << "tree:";
    for (size_t i = 1; i < f.tree.size(); ++i) std::cout << " " << f.tree[i];
    const long long total = f.prefix(7);
    std::cout << "\nprefix 7: " << total << " from places" << f.visited << "\n";
    std::cout << "sum 3 to 7: " << total - f.prefix(2) << "\n";
    f.add(3, 5);
    std::cout << "add 5 to element 3: places" << f.visited << "\n";
    std::cout << "sum 3 to 7: " << f.prefix(7) - f.prefix(2) << "\n";
    std::cout << "min 3 to 5: " << m.query(3, 5) << "\n";
    m.set(3, 6);
    std::cout << "min 3 to 5: " << m.query(3, 5) << "\n";
}
```

```go
package main

import (
	"fmt"
	"math"
)

type Fenwick []int // place 0 is not used

func NewFenwick(values []int) Fenwick {
	f := make(Fenwick, len(values)+1)
	for i, v := range values {
		f.Add(i+1, v)
	}
	return f
}

func (f Fenwick) Add(i, delta int) (visited []any) {
	for ; i < len(f); i += i & -i {
		f[i] += delta
		visited = append(visited, i)
	}
	return visited
}

func (f Fenwick) Prefix(i int) (total int, visited []any) {
	for ; i > 0; i -= i & -i {
		total += f[i]
		visited = append(visited, i)
	}
	return total, visited
}

func (f Fenwick) Between(a, b int) int {
	upper, _ := f.Prefix(b)
	lower, _ := f.Prefix(a - 1)
	return upper - lower
}

type MinTree []int // leaves are in the second half

func NewMinTree(values []int) MinTree {
	t := append(make(MinTree, len(values)), values...)
	for i := len(values) - 1; i > 0; i-- {
		t[i] = min(t[2*i], t[2*i+1])
	}
	return t
}

func (t MinTree) Set(i, value int) { // places start at 1
	i += len(t)/2 - 1
	t[i] = value
	for i /= 2; i > 0; i /= 2 {
		t[i] = min(t[2*i], t[2*i+1])
	}
}

func (t MinTree) Query(a, b int) int { // both ends are included
	best := math.MaxInt
	for a, b = a+len(t)/2-1, b+len(t)/2; a < b; a, b = a/2, b/2 {
		if a&1 == 1 { // a is a right child: its parent covers too much
			best = min(best, t[a])
			a++
		}
		if b&1 == 1 {
			b--
			best = min(best, t[b])
		}
	}
	return best
}

func main() {
	values := []int{2, 4, 1, 8, 5, 1, 3, 7}
	f, m := NewFenwick(values), NewMinTree(values)
	s := fmt.Sprint(f[1:])
	fmt.Println("tree:", s[1:len(s)-1])
	total, visited := f.Prefix(7)
	fmt.Println(append([]any{"prefix 7:", total, "from places"}, visited...)...)
	fmt.Println("sum 3 to 7:", f.Between(3, 7))
	fmt.Println(append([]any{"add 5 to element 3: places"}, f.Add(3, 5)...)...)
	fmt.Println("sum 3 to 7:", f.Between(3, 7))
	fmt.Println("min 3 to 5:", m.Query(3, 5))
	m.Set(3, 6)
	fmt.Println("min 3 to 5:", m.Query(3, 5))
}
```

```js
class Fenwick {
  constructor(values) {
    this.tree = Array(values.length + 1).fill(0);  // place 0 is not used
    values.forEach((v, i) => this.add(i + 1, v));
  }
  add(i, delta) {
    const visited = [];
    for (; i < this.tree.length; i += i & -i) { this.tree[i] += delta; visited.push(i); }
    return visited;
  }
  prefix(i) {
    const visited = [];
    let total = 0;
    for (; i > 0; i -= i & -i) { total += this.tree[i]; visited.push(i); }
    return { total, visited };
  }
  between(a, b) { return this.prefix(b).total - this.prefix(a - 1).total; }
}

class MinTree {
  constructor(values) {
    this.n = values.length;
    this.t = [...values, ...values];               // leaves start at n, the rest is overwritten
    for (let i = this.n - 1; i > 0; i--) this.pull(i);
  }
  pull(i) { this.t[i] = Math.min(this.t[2 * i], this.t[2 * i + 1]); }
  set(i, value) {                                  // places start at 1
    i += this.n - 1;
    this.t[i] = value;
    for (i >>= 1; i > 0; i >>= 1) this.pull(i);
  }
  query(a, b) {                                    // both ends are included
    let best = Infinity;
    for (a += this.n - 1, b += this.n; a < b; a >>= 1, b >>= 1) {
      if (a & 1) best = Math.min(best, this.t[a++]);   // the parent covers too much
      if (b & 1) best = Math.min(best, this.t[--b]);
    }
    return best;
  }
}

const values = [2, 4, 1, 8, 5, 1, 3, 7];
const f = new Fenwick(values), m = new MinTree(values);
console.log('tree:', ...f.tree.slice(1));
const { total, visited } = f.prefix(7);
console.log('prefix 7:', total, 'from places', ...visited);
console.log('sum 3 to 7:', f.between(3, 7));
console.log('add 5 to element 3: places', ...f.add(3, 5));
console.log('sum 3 to 7:', f.between(3, 7));
console.log('min 3 to 5:', m.query(3, 5));
m.set(3, 6);
console.log('min 3 to 5:', m.query(3, 5));
```

```output
tree: 2 6 1 15 5 6 3 31
prefix 7: 24 from places 7 6 4
sum 3 to 7: 18
add 5 to element 3: places 3 4 8
sum 3 to 7: 23
min 3 to 5: 1
min 3 to 5: 5
```

**What differs between the languages.** Watch the size of the sum. 100,000 values of 1,000,000 need 64 bits, so Java and C++ use `long` and `long long` in the tree, even if the values are `int`. In JavaScript, `/ 2` gives a fraction, so the code uses `>> 1`. In Go, `&` binds more tightly than `+`, so `i + i&-i` is right. In the other four languages the brackets in `i + (i & -i)` are needed.

## What goes wrong
- **Place 0 in a Fenwick tree.** `0 & -0` is 0, so `add(0, x)` never moves on, and the program hangs. Shift all positions by 1.
- **`add` used as "set".** To set element 3 to 6, you must add 6 minus the old value. Keep the plain values in a second array.
- **A Fenwick tree for a minimum.** It can answer "minimum of 1 to i" while values only get smaller. When a value grows, the old minimum stays in the tree and is wrong. Use a segment tree.
- **Huge positions.** Timestamps up to 10⁹ do not need 10⁹ places. Sort the values that really occur and use their rank.

| Choose | When |
|---|---|
| Prefix sums | Sums, and no changes |
| Fenwick tree | Sums or counts, and single values change. Shortest code, n numbers of memory |
| Segment tree | Minimum, maximum, or a change of a whole range |

## One level deeper
**What may stand in a node?** A segment tree needs only that the grouping does not matter: (a + b) + c = a + (b + c). Sum, minimum, greatest common divisor and even "best subarray sum" fit. The short bottom-up loop above asks for more: it mixes blocks from the left and the right end, so the order must not matter either (a + b = b + a). For "best subarray sum" you must collect the two sides separately and join them at the end. A plain Fenwick tree that answers *any* range needs one thing more: an inverse, a way to take something out again. Sum has it, XOR has it, minimum does not.

**Changing a whole range.** "Add 5 to elements 1 to 1,000,000" would touch every leaf. With **lazy propagation**, the segment tree stops at the nodes that lie fully inside the range. It corrects their result and leaves a note: "+5 for everything below". The note moves down only when a later question goes below this node. So a range change is O(log n) too.

**Real systems.** DuckDB can build a segment tree for [[window-functions]] with a moving frame, such as the maximum over the last 1,000 rows. Its nodes have more than two children, which gives fewer levels. Redis 8 in cluster mode keeps the keys of its 16,384 slots in separate tables. A Fenwick tree over the table sizes finds the table that holds "key number k" in O(log n) steps.

**Limits.** Each step of the walk may be a miss in the [[cache-line|processor cache]] when the tree is large. For a few hundred elements, a simple loop over the array is often faster than both trees.

## Check yourself
? Why are prefix sums not enough when values change?
! One changed value is part of all prefix sums after it. So a change costs up to n steps. The trees store results for blocks, and each value is in only about log₂ n blocks.

? Which places does a Fenwick tree read for the sum of 1 to 13?
! 13 is 8 + 4 + 1. The walk removes the lowest set bit each time: 13, 12, 8. These places cover 13, 9 to 12, and 1 to 8.

? Why can a plain Fenwick tree not answer "minimum of 3 to 7"?
! It answers a range by subtracting two prefixes. A minimum has no inverse: the minimum of 1 to 7 does not tell you what was in 3 to 7. A segment tree combines only blocks inside the range, so it needs no inverse.

? Your service hangs at 100% CPU for some inputs, always inside `add` of a Fenwick tree. What do you suspect?
! A position 0. The lowest set bit of 0 is 0, so the loop adds 0 for ever.

? You must support "raise all prices from a to b by 5" and "lowest price from a to b". What do you use?
! A segment tree with minimum and lazy propagation. A fully covered node adds 5 to its minimum and keeps a note for its children. Both operations cost O(log n).
