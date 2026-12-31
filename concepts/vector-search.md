short: Vector search finds the stored vectors that are closest to a given one. Indexes such as HNSW and IVF look at only a small part of the data. They are fast, but they may miss a true neighbour.
lessons: llm-rag/18, llm-rag/2, llm-rag/8, storage-engines/9
---
## In plain words
You are new in a big city and look for the best bakery near your hotel. You could visit every shop in the city and compare. You would surely find the best one, in about a year.

So you walk to the right district and look only at the shops there. Or you ask people on the way: each one sends you to somebody who lives closer. Both ways are quick, and both can miss a small bakery just across the border.

**Vector search** finds the k stored vectors that are nearest to a question vector. **IVF** is the way with districts, and **HNSW** is the way with people who know their neighbours.

## Why it exists
An [[embedding]] turns meaning into a point, so "find similar texts" becomes "find near points". The exact way compares the question with every vector. For 1 million vectors with 768 numbers, this is 768 million multiplications, and about 3 GB must be read from memory. That takes tens of milliseconds or more for **one** question, and it grows with the data.

A normal index does not help. A [[b-tree]] needs values that can be sorted in one line. Points with hundreds of dimensions have no such order. Trees that cut the space, such as the k-d tree, work in 2 or 3 dimensions. In hundreds of dimensions, the search must visit almost all branches.

The way out is to give up the guarantee. **Approximate nearest neighbour** (ANN) search returns most of the true neighbours, but not always all. The share that it finds is called **recall**. With 9 of the true 10, recall@10 is 0.9.

## How it works
### IVF: search only in near groups
```graph
node Question 0 1 user
node Compare centres 1 1
node List 1 2 0 store
node List 2 2 1 store
node List 3 2 2 store
node Best k 3 1
Question -> Compare centres
Compare centres -> List 1: near
Compare centres -> List 2: nearest
Compare centres --> List 3: skipped
List 1 -> Best k
List 2 -> Best k
```

1. **Build:** the k-means algorithm finds group centres. It starts with some centres, gives each vector to the nearest one, moves each centre to the average of its group, and repeats. In the end each vector goes into the list of its nearest centre.
2. **Search:** compare the question with all centres. Open the `nprobe` nearest lists and compare with every vector in them.

### HNSW: walk through a graph
Each vector is a node with links to some near nodes. A few nodes also stand on higher layers, where the links are longer. The idea is that of a [[skip-list]].

1. Start at the fixed entry point on the top layer. Move to a closer neighbour as long as there is one.
2. Go down one layer and repeat, until you reach the bottom layer, which holds all vectors.
3. On the bottom layer, keep not only one position but the best `ef` nodes so far. Open the nearest unopened one, look at its links, and repeat.
4. Stop when the nearest unopened node is farther away than the worst of the `ef` results.

A larger `ef` keeps more ways open. So the search can pass a place where every direct way looks worse.

## Worked example
Two dimensions and squared distances. Three groups with their centres:

| List | Centre | Vectors |
|---|---|---|
| 1 | (2, 2) | A (0, 1), B (1, 2), C (2, 1), D (5, 4) |
| 2 | (9, 3) | E (8, 3), F (9, 2), G (10, 4) |
| 3 | (4, 9) | H (3, 9), I (4, 8), J (5, 10) |

The question is q = (6, 3). We want the 2 nearest vectors.

1. Distances to the centres: list 1 has 16 + 1 = 17, list 2 has 9 + 0 = **9**, list 3 has 4 + 36 = 40.
2. With `nprobe` = 1 we open list 2: E has 4, F has 9 + 1 = 10, G has 16 + 1 = 17. Answer: E, F.
3. With `nprobe` = 2 we also open list 1: D has 1 + 1 = **2**, C has 20, B has 26, A has 40. Answer: D, E.

The exact answer is D and E. So one probe reaches a recall of 1 ÷ 2 = 0.5, and two probes reach 1.0. D is the closest vector of all, but it lies just behind the border of its group. The price for D: 3 centres + 7 vectors = 10 comparisons in place of 6. Such a tiny example saves nothing. With millions of vectors it does.

### The same kind of miss in HNSW
Five nodes on the bottom layer. The number is the distance to the question. The search starts at S.

```graph
node S 9 0 0
node A 5 1 0
node C 7 2 0
node B 6 1 1
node T 1 2 1
S 9 -> A 5
S 9 -> B 6
A 5 -> C 7
B 6 -> T 1
```

- **`ef` = 1:** open S and see A and B. Only A, the best one, is kept. Open A and see C, which is worse. B with 6 is also worse than the kept 5, so stop. Answer: A.
- **`ef` = 2:** after S, both A and B are kept. Open A: C with 7 is worse than both. Open B and find T with 1. Answer: T, the true nearest.

## In code
An IVF index with 2,000 points from a small random generator. To keep it short, 16 fixed centres on a grid replace the k-means step. The program asks 100 questions for 10 neighbours each and compares with the exact search, which needs 200,000 comparisons.

```python
seed = 7
def rnd(n):                                 # Park-Miller generator, the same in every language
    global seed
    seed = seed * 48271 % 2147483647
    return seed % n

def dist(a, b):                             # squared: the order is the same without the root
    return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2

def nearest(q, ids, vectors, k):            # a tie goes to the smaller number
    return sorted(ids, key=lambda i: (dist(q, vectors[i]), i))[:k]

points = [(rnd(1000), rnd(1000)) for _ in range(2000)]
centres = [(125 + 250 * (c % 4), 125 + 250 * (c // 4)) for c in range(16)]
lists = [[] for _ in centres]
for i, p in enumerate(points):              # build: each point joins its nearest centre
    lists[nearest(p, range(16), centres, 1)[0]].append(i)

questions = [(rnd(1000), rnd(1000)) for _ in range(100)]
for nprobe in (1, 2, 4, 16):
    found = compared = 0
    for q in questions:
        opened = nearest(q, range(16), centres, nprobe)
        ids = [i for c in opened for i in lists[c]]
        compared += 16 + len(ids)
        truth = set(nearest(q, range(2000), points, 10))
        found += len(truth & set(nearest(q, ids, points, 10)))
    print(f"nprobe {nprobe}: {compared} comparisons, {found} of 1000 found")
```

```java
import java.util.*;
import java.util.stream.*;

public class Main {
    static long seed = 7;

    static int rnd(int n) {                 // Park-Miller generator, the same in every language
        seed = seed * 48271 % 2147483647;
        return (int) (seed % n);
    }

    static int dist(int[] a, int[] b) {     // squared: the order is the same without the root
        return (a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]);
    }

    static List<Integer> nearest(int[] q, IntStream ids, int[][] vectors, int k) {
        return ids.boxed().sorted(Comparator.<Integer>comparingInt(i -> dist(q, vectors[i]))
            .thenComparingInt(i -> i)).limit(k).toList();   // a tie goes to the smaller number
    }

    static int[][] randomPoints(int n) {
        int[][] out = new int[n][];
        for (int i = 0; i < n; i++) out[i] = new int[]{rnd(1000), rnd(1000)};
        return out;
    }

    public static void main(String[] args) {
        int[][] points = randomPoints(2000), centres = new int[16][];
        for (int c = 0; c < 16; c++)
            centres[c] = new int[]{125 + 250 * (c % 4), 125 + 250 * (c / 4)};
        var lists = new ArrayList<List<Integer>>();
        for (int c = 0; c < 16; c++) lists.add(new ArrayList<>());
        for (int i = 0; i < 2000; i++)      // build: each point joins its nearest centre
            lists.get(nearest(points[i], IntStream.range(0, 16), centres, 1).get(0)).add(i);

        int[][] questions = randomPoints(100);
        for (int nprobe : new int[]{1, 2, 4, 16}) {
            int found = 0, compared = 0;
            for (int[] q : questions) {
                var ids = new ArrayList<Integer>();
                for (int c : nearest(q, IntStream.range(0, 16), centres, nprobe))
                    ids.addAll(lists.get(c));
                compared += 16 + ids.size();
                var truth = new HashSet<>(nearest(q, IntStream.range(0, 2000), points, 10));
                truth.retainAll(nearest(q, ids.stream().mapToInt(i -> i), points, 10));
                found += truth.size();
            }
            System.out.printf("nprobe %d: %d comparisons, %d of 1000 found%n",
                nprobe, compared, found);
        }
    }
}
```

```cpp
#include <algorithm>
#include <cstdint>
#include <iostream>
#include <numeric>
#include <vector>

struct Point { int x, y; };
using Ids = std::vector<int>;

int rnd(int n) {                            // Park-Miller generator, the same in every language
    static std::int64_t seed = 7;
    seed = seed * 48271 % 2147483647;
    return static_cast<int>(seed % n);
}

int dist(Point a, Point b) {                // squared: the order is the same without the root
    return (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);
}

Ids nearest(Point q, Ids ids, const std::vector<Point>& vectors, size_t k) {
    k = std::min(k, ids.size());
    std::partial_sort(ids.begin(), ids.begin() + k, ids.end(), [&](int a, int b) {
        int da = dist(q, vectors[a]), db = dist(q, vectors[b]);
        return da != db ? da < db : a < b;  // a tie goes to the smaller number
    });
    ids.resize(k);
    return ids;
}

int main() {
    std::vector<Point> points(2000), centres, questions(100);
    for (auto& p : points) { p.x = rnd(1000); p.y = rnd(1000); }
    for (int c = 0; c < 16; c++) centres.push_back({125 + 250 * (c % 4), 125 + 250 * (c / 4)});
    Ids every(2000), groups(16);
    std::iota(every.begin(), every.end(), 0);
    std::iota(groups.begin(), groups.end(), 0);
    std::vector<Ids> lists(16);             // build: each point joins its nearest centre
    for (int i : every) lists[nearest(points[i], groups, centres, 1)[0]].push_back(i);

    for (auto& q : questions) { q.x = rnd(1000); q.y = rnd(1000); }
    for (int nprobe : {1, 2, 4, 16}) {
        size_t found = 0, compared = 0;
        for (Point q : questions) {
            Ids ids;
            for (int c : nearest(q, groups, centres, nprobe))
                ids.insert(ids.end(), lists[c].begin(), lists[c].end());
            compared += 16 + ids.size();
            Ids got = nearest(q, ids, points, 10);
            for (int t : nearest(q, every, points, 10)) found += std::ranges::count(got, t);
        }
        std::cout << "nprobe " << nprobe << ": " << compared << " comparisons, "
                  << found << " of 1000 found\n";
    }
}
```

```go
package main

import (
	"cmp"
	"fmt"
	"slices"
)

type point struct{ x, y int }

var seed = 7

func rnd(n int) int { // Park-Miller generator, the same in every language
	seed = seed * 48271 % 2147483647
	return seed % n
}
func dist(a, b point) int { // squared: the order is the same without the root
	return (a.x-b.x)*(a.x-b.x) + (a.y-b.y)*(a.y-b.y)
}
func nearest(q point, ids []int, vectors []point, k int) []int {
	ids = slices.SortedFunc(slices.Values(ids), func(a, b int) int { // a sorted copy
		return cmp.Or(dist(q, vectors[a])-dist(q, vectors[b]), a-b) // tie: the smaller number
	})
	return ids[:min(k, len(ids))]
}
func main() {
	var points, centres []point // the last 100 of the 2,100 points are the questions
	var every []int
	for i := range 2100 {
		points, every = append(points, point{rnd(1000), rnd(1000)}), append(every, i)
	}
	for c := range 16 {
		centres = append(centres, point{125 + 250*(c%4), 125 + 250*(c/4)})
	}
	lists := make([][]int, 16)
	for i, p := range points[:2000] { // build: each point joins its nearest centre
		c := nearest(p, every[:16], centres, 1)[0]
		lists[c] = append(lists[c], i)
	}
	for _, nprobe := range []int{1, 2, 4, 16} {
		found, compared := 0, 0
		for _, q := range points[2000:] {
			var ids []int
			for _, c := range nearest(q, every[:16], centres, nprobe) {
				ids = append(ids, lists[c]...)
			}
			compared += 16 + len(ids)
			got := nearest(q, ids, points, 10)
			for _, t := range nearest(q, every[:2000], points, 10) {
				if slices.Contains(got, t) {
					found++
				}
			}
		}
		fmt.Printf("nprobe %d: %d comparisons, %d of 1000 found\n", nprobe, compared, found)
	}
}
```

```js
let seed = 7;
function rnd(n) {                           // Park-Miller generator, the same in every language
  seed = (seed * 48271) % 2147483647;
  return seed % n;
}

// squared: the order is the same without the root
const dist = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;

// a tie goes to the smaller number
const nearest = (q, ids, vectors, k) =>
  ids.toSorted((a, b) => dist(q, vectors[a]) - dist(q, vectors[b]) || a - b).slice(0, k);

const range = (n) => [...Array(n).keys()];
const every = range(2000), groups = range(16);
const points = every.map(() => [rnd(1000), rnd(1000)]);
const centres = groups.map((c) => [125 + 250 * (c % 4), 125 + 250 * Math.floor(c / 4)]);
const lists = groups.map(() => []);
points.forEach((p, i) => lists[nearest(p, groups, centres, 1)[0]].push(i)); // build

const questions = range(100).map(() => [rnd(1000), rnd(1000)]);
for (const nprobe of [1, 2, 4, 16]) {
  let found = 0, compared = 0;
  for (const q of questions) {
    const ids = nearest(q, groups, centres, nprobe).flatMap((c) => lists[c]);
    compared += 16 + ids.length;
    const got = new Set(nearest(q, ids, points, 10));
    found += nearest(q, every, points, 10).filter((t) => got.has(t)).length;
  }
  console.log(`nprobe ${nprobe}: ${compared} comparisons, ${found} of 1000 found`);
}
```

```output
nprobe 1: 14146 comparisons, 902 of 1000 found
nprobe 2: 26692 comparisons, 983 of 1000 found
nprobe 4: 51843 comparisons, 1000 of 1000 found
nprobe 16: 201600 comparisons, 1000 of 1000 found
```

**What differs between the languages.** C++ uses `partial_sort`, which orders only the first k. The other versions sort everything, which is wasteful. In real code, keep a heap of size k: `heapq.nsmallest` in Python, `PriorityQueue` in Java, `container/heap` in Go. JavaScript has no heap in its standard library.

## What goes wrong
- **Recall falls and nobody notices.** The index never reports an error. It returns the second best results. Each night, run some hundred real questions through the index and through an exact search, and compare.
- **A filter runs after the search.** The index finds 40 candidates, and only 1% of the rows belong to this customer. Less than one result is left. Use a database that filters during the search, or split the data by customer. pgvector offers an *iterative scan*, which continues until enough rows pass. For HNSW it is on by default since version 1.0. For IVF you must switch it on.
- **IVF was built on an empty or old table.** The centres are learned at build time. If later data looks different, a few lists become huge. Load first, build then, and rebuild after large changes.
- **HNSW does not fit into memory.** The walk jumps to random places. If they are on disk, each jump costs a read, and the time per search grows by a factor of ten or more.

| Choose | When |
|---|---|
| Exact search | Up to about 100,000 vectors, or a filter that leaves few rows |
| HNSW | Millions of vectors, enough memory, data changes often |
| IVF | Quick build, less memory, data changes seldom |

## One level deeper
**Real settings.** In pgvector 1.0 for PostgreSQL (December 2026), HNSW starts with `m` = 16 links, `ef_construction` = 64 and `hnsw.ef_search` = 40. For IVF, its README advises rows ÷ 1,000 lists for up to 1 million rows, and √rows above that. Without a setting it now opens √lists of them. Before 1.0 it opened only one, so check your version. An index on the type `vector` accepts up to 2,000 dimensions. With `halfvec` (16 bits per number) it is 4,000.

**What the memory consists of.** One million vectors with 768 numbers of 4 bytes need 3.1 GB. HNSW with 16 links has up to 32 links per node on the bottom layer. At 4 bytes each, this is only about 0.13 GB. So the vectors are the problem, not the graph. [[quantization]] shrinks them: 8-bit numbers need 1/4 of the space, single bits 1/32. *Product quantization* stores for each piece of a vector only the number of the most similar piece in a small learned list. The search then finds some hundred candidates with the short codes and sorts them again with the full vectors.

**Deleting from HNSW is hard.** A deleted node may be the only bridge between two regions. So most systems mark it as deleted, still walk over it, and repair the graph later.

**The subtle point:** recall against the exact search measures only the *index*. It does not say that the results are *useful*. With a recall of 1.0, the answers can still be bad, because the embedding puts the wrong texts close together. Test both parts separately. If exact search finds the right document and the index does not, raise `ef_search` or `nprobe`. If exact search fails too, change the model or the chunks, or add keywords with [[hybrid-search]].

## Check yourself
? What do you give up when you use an ANN index in place of a full comparison?
! The guarantee. The result may miss some true neighbours. You also pay for building the index, for its memory and for slower inserts.

? What happens to speed and recall when you raise `nprobe` or `ef_search`?
! The search looks at more vectors. Recall rises and speed falls. With `nprobe` equal to the number of lists, IVF is an exact search again.

? Why can HNSW miss the nearest vector, although the graph is connected?
! The search moves only to promising nodes and stops when the best open node is worse than all `ef` results. If the way to the true neighbour first leads away from the question, it is dropped too early.

? A search over 5 million rows is fast and good. With the filter "country = Malta" it returns only one result instead of ten. Why, and what do you do?
! The filter is applied after the index search, and few of the candidates are from Malta. An iterative scan continues until ten rows pass, but it has a limit too: in pgvector about 20,000 visited rows (`hnsw.max_scan_tuples`). For a very rare value, build a partial index for it, or compare exactly, because few rows are from Malta anyway.
