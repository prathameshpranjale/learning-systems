short: Dynamic programming solves a big problem by solving each smaller version of it once and storing the result. It turns many exponential searches into a loop over a table.
lessons: dsa/14, dsa/15
---
## In plain words
You want to know how many steps it is from the ground to the roof of a tower. If somebody has already written "148 steps" on the floor below the roof, you count only the last stairs and add.

**Dynamic programming** (DP) works like this note on the floor. You describe the answer to a problem by the answers to smaller problems of the same kind, solve every smaller problem exactly once, and store its result for the next time it is needed.

## Why it exists
Many tasks are a chain of choices: take this item or leave it, cut the text here or there. [[recursion|Recursion]] can try all of them. With two choices per item, 40 items give 2⁴⁰ paths, about a trillion.

But most of these paths meet again. After ten items, it does not matter *which* items you took. For the future only one thing counts: how much room is left. If two paths leave the same room, the rest of the work is the same, and plain recursion does it twice.

Two properties must hold before DP helps:

- **Overlapping subproblems.** The same smaller question comes up again on different paths. Merge sort has smaller questions too, but they never repeat, so there is nothing to store.
- **Optimal substructure.** The best answer is built from best answers of the smaller questions. The longest path without repeated nodes does not have this property: two longest halves may share a node.

## How it works
The running example is the 0/1 knapsack. Each item has a weight and a value. The bag holds a limited weight. Each item is taken once or not at all. Which value is the highest possible?

### 1. Say what one cell means
The **state** is everything about the past that the future needs. Here: `best[i][c]` is the highest value with the first `i` items and capacity `c`.

### 2. Write the choice
For item `i` with weight `w` and value `v` there are two options:

- Skip it: `best[i-1][c]`
- Take it, if `w <= c`: `best[i-1][c-w] + v`

The cell is the larger of both.

```graph
node Skip, same room 0 0
node Take, less room 0 1
node Cell i and c 2 0 store
node Answer 4 0
Skip, same room -> Cell i and c: row i-1, cell c
Take, less room -> Cell i and c: row i-1, cell c-w, plus v
Cell i and c -> Answer: last row, full capacity
```

### 3. Write the start
With no items the value is 0 for every capacity. This is row 0.

### 4. Choose a direction
- **Top down** (memoization): keep the recursion, and store each result in a table or map before you return it. It solves only the states that are really reached.
- **Bottom up** (tabulation): fill the table in an order in which every needed cell is ready before it is read. There is no recursion, so there is no stack limit.

### 5. Count the cost
The time is *number of states × work per state*. Here that is `items × capacity` states with two options each.

## Worked example
Capacity 6. The items are A (weight 3, value 4), B (weight 4, value 5) and C (weight 2, value 3).

| After item | c=0 | 1 | 2 | 3 | 4 | 5 | 6 |
|---|---|---|---|---|---|---|---|
| none | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| A | 0 | 0 | 0 | 4 | 4 | 4 | 4 |
| B | 0 | 0 | 0 | 4 | 5 | 5 | 5 |
| C | 0 | 0 | 3 | 4 | 5 | 7 | **8** |

Look at the last cell. Skip C: the cell above, 5. Take C: the row above at 6 - 2 = 4, which is 5, plus 3. That is 8, so C is taken.

**Which items are they?** Walk back from the corner. 8 is not the 5 above it, so C was taken, and 4 units of room are left. In row B at c=4 there is 5, above it 4, so B was taken. No room is left. The answer: B and C.

A [[greedy-intervals|greedy]] rule, "best value per weight first", takes C (1.5 per unit) and then A (1.33). That is 7, and one unit stays empty. DP finds 8, because it never bets on one choice.

## In code
The program fills the table, walks back to find the items, and then counts how many subproblems a recursion solves for 16 items with and without stored results.

```python
def table(items, cap):
    rows = [[0] * (cap + 1)]
    for _, w, v in items:
        up = rows[-1]
        rows.append([max(up[c], up[c - w] + v) if w <= c else up[c] for c in range(cap + 1)])
    return rows

def chosen(items, rows, c):
    names = []
    for i in range(len(items), 0, -1):
        if rows[i][c] != rows[i - 1][c]:       # the value changed, so this item was taken
            names.append(items[i - 1][0])
            c -= items[i - 1][1]
    return names

solved = 0

def best(items, i, c, memo):
    global solved
    if memo is not None and (i, c) in memo:
        return memo[i, c]
    solved += 1
    result = 0
    if i > 0:
        _, w, v = items[i - 1]
        result = best(items, i - 1, c, memo)
        if w <= c:
            result = max(result, best(items, i - 1, c - w, memo) + v)
    if memo is not None:
        memo[i, c] = result
    return result

items = [("A", 3, 4), ("B", 4, 5), ("C", 2, 3)]
rows = table(items, 6)
for row in rows:
    print(*row)
print("take:", *chosen(items, rows, 6))

many = [("x", 1 + i % 4, 2 + i % 3) for i in range(16)]
for name, memo in (("plain", None), ("memo", {})):
    solved = 0
    value = best(many, 16, 20, memo)
    print(f"{name}: value {value}, solved {solved}")
```

```java
import java.util.*;

public class Main {
    record Item(String name, int w, int v) {}
    static int solved = 0;

    static int[][] table(List<Item> items, int cap) {
        int[][] rows = new int[items.size() + 1][cap + 1];     // row 0 is all zeros
        for (int i = 1; i <= items.size(); i++) {
            Item it = items.get(i - 1);
            for (int c = 0; c <= cap; c++) {
                rows[i][c] = rows[i - 1][c];
                if (it.w <= c) rows[i][c] = Math.max(rows[i][c], rows[i - 1][c - it.w] + it.v);
            }
        }
        return rows;
    }

    static int best(List<Item> items, int i, int c, Integer[][] memo) {
        if (memo != null && memo[i][c] != null) return memo[i][c];
        solved++;
        int result = 0;
        if (i > 0) {
            Item it = items.get(i - 1);
            result = best(items, i - 1, c, memo);
            if (it.w <= c) result = Math.max(result, best(items, i - 1, c - it.w, memo) + it.v);
        }
        if (memo != null) memo[i][c] = result;
        return result;
    }

    public static void main(String[] args) {
        var items = List.of(new Item("A", 3, 4), new Item("B", 4, 5), new Item("C", 2, 3));
        int[][] rows = table(items, 6);
        for (int[] row : rows)
            System.out.println(Arrays.toString(row).replaceAll("[\\[\\],]", ""));
        System.out.print("take:");
        for (int i = items.size(), c = 6; i > 0; i--)
            if (rows[i][c] != rows[i - 1][c]) {                // the value changed: taken
                System.out.print(" " + items.get(i - 1).name);
                c -= items.get(i - 1).w;
            }
        System.out.println();

        var many = new ArrayList<Item>();
        for (int i = 0; i < 16; i++) many.add(new Item("x", 1 + i % 4, 2 + i % 3));
        int value = best(many, 16, 20, null);
        System.out.println("plain: value " + value + ", solved " + solved);
        solved = 0;
        value = best(many, 16, 20, new Integer[17][21]);       // null = not solved yet
        System.out.println("memo: value " + value + ", solved " + solved);
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <string>
#include <vector>

struct Item { std::string name; int w, v; };
using Grid = std::vector<std::vector<int>>;
int solved = 0;

Grid table(const std::vector<Item>& items, int cap) {
    Grid rows(1, std::vector<int>(cap + 1, 0));
    for (const auto& it : items) {
        std::vector<int> row = rows.back();                    // start with "skip"
        for (int c = it.w; c <= cap; ++c) row[c] = std::max(row[c], rows.back()[c - it.w] + it.v);
        rows.push_back(row);
    }
    return rows;
}

int best(const std::vector<Item>& items, int i, int c, Grid* memo) {
    if (memo && (*memo)[i][c] >= 0) return (*memo)[i][c];
    ++solved;
    int result = 0;
    if (i > 0) {
        const Item& it = items[i - 1];
        result = best(items, i - 1, c, memo);
        if (it.w <= c) result = std::max(result, best(items, i - 1, c - it.w, memo) + it.v);
    }
    if (memo) (*memo)[i][c] = result;
    return result;
}

int main() {
    std::vector<Item> items{{"A", 3, 4}, {"B", 4, 5}, {"C", 2, 3}};
    Grid rows = table(items, 6);
    for (const auto& row : rows)
        for (int c = 0; c <= 6; ++c) std::cout << row[c] << (c < 6 ? " " : "\n");
    std::cout << "take:";
    for (int i = static_cast<int>(items.size()), c = 6; i > 0; --i)
        if (rows[i][c] != rows[i - 1][c]) {                    // the value changed: taken
            std::cout << " " << items[i - 1].name;
            c -= items[i - 1].w;
        }
    std::cout << "\n";

    std::vector<Item> many;
    for (int i = 0; i < 16; ++i) many.push_back({"x", 1 + i % 4, 2 + i % 3});
    int value = best(many, 16, 20, nullptr);
    std::cout << "plain: value " << value << ", solved " << solved << "\n";
    solved = 0;
    Grid memo(17, std::vector<int>(21, -1));                   // -1 = not solved yet
    value = best(many, 16, 20, &memo);
    std::cout << "memo: value " << value << ", solved " << solved << "\n";
}
```

```go
package main

import "fmt"

type item struct {
	name string
	w, v int
}
type state struct{ i, c int }

var solved int

func table(items []item, limit int) [][]int {
	rows := [][]int{make([]int, limit+1)}
	for i, it := range items {
		row := append([]int(nil), rows[i]...) // a copy: start with "skip"
		for c := it.w; c <= limit; c++ {
			row[c] = max(row[c], rows[i][c-it.w]+it.v)
		}
		rows = append(rows, row)
	}
	return rows
}

func best(items []item, i, c int, memo map[state]int) int {
	if r, ok := memo[state{i, c}]; ok { // reading a nil map is allowed
		return r
	}
	solved++
	result := 0
	if i > 0 {
		it := items[i-1]
		result = best(items, i-1, c, memo)
		if it.w <= c {
			result = max(result, best(items, i-1, c-it.w, memo)+it.v)
		}
	}
	if memo != nil {
		memo[state{i, c}] = result
	}
	return result
}

func main() {
	items := []item{{"A", 3, 4}, {"B", 4, 5}, {"C", 2, 3}}
	rows := table(items, 6)
	for _, row := range rows {
		s := fmt.Sprint(row)
		fmt.Println(s[1 : len(s)-1])
	}
	fmt.Print("take:")
	for i, c := len(items), 6; i > 0; i-- {
		if rows[i][c] != rows[i-1][c] { // the value changed: taken
			fmt.Print(" ", items[i-1].name)
			c -= items[i-1].w
		}
	}
	fmt.Println()

	var many []item
	for i := 0; i < 16; i++ {
		many = append(many, item{"x", 1 + i%4, 2 + i%3})
	}
	value := best(many, 16, 20, nil)
	fmt.Printf("plain: value %d, solved %d\n", value, solved)
	solved = 0
	value = best(many, 16, 20, map[state]int{})
	fmt.Printf("memo: value %d, solved %d\n", value, solved)
}
```

```js
function table(items, cap) {
  const rows = [Array(cap + 1).fill(0)];
  for (const { w, v } of items) {
    const up = rows.at(-1);
    rows.push(up.map((skip, c) => (w <= c ? Math.max(skip, up[c - w] + v) : skip)));
  }
  return rows;
}

let solved = 0;
function best(items, i, c, memo) {
  const key = i * 1000 + c;              // one number per state (c < 1000); arrays compare by identity
  if (memo?.has(key)) return memo.get(key);
  solved++;
  let result = 0;
  if (i > 0) {
    const { w, v } = items[i - 1];
    result = best(items, i - 1, c, memo);
    if (w <= c) result = Math.max(result, best(items, i - 1, c - w, memo) + v);
  }
  memo?.set(key, result);
  return result;
}

const items = [{ name: 'A', w: 3, v: 4 }, { name: 'B', w: 4, v: 5 }, { name: 'C', w: 2, v: 3 }];
const rows = table(items, 6);
for (const row of rows) console.log(row.join(' '));
const names = [];
for (let i = items.length, c = 6; i > 0; i--) {
  if (rows[i][c] !== rows[i - 1][c]) {   // the value changed: taken
    names.push(items[i - 1].name);
    c -= items[i - 1].w;
  }
}
console.log('take:', ...names);

const many = Array.from({ length: 16 }, (_, i) => ({ w: 1 + i % 4, v: 2 + i % 3 }));
for (const [name, memo] of [['plain', null], ['memo', new Map()]]) {
  solved = 0;
  const value = best(many, 16, 20, memo);
  console.log(`${name}: value ${value}, solved ${solved}`);
}
```

```output
0 0 0 0 0 0 0
0 0 0 4 4 4 4
0 0 0 4 5 5 5
0 0 3 4 5 7 8
take: C B
plain: value 33, solved 77823
memo: value 33, solved 268
```

The table for 16 items has 17 × 21 = 357 cells. The recursion with a memo reaches only 268 of them, and the plain one solves about 290 times as many for the same value.

**What differs between the languages.** The question is how to store "not solved yet". Java uses `null` in an `Integer` table, C++ uses -1, Go and Python use a missing map key. Do not use 0 if 0 is a possible result: then such states are solved again and again. Python also offers `functools.cache`, but its default recursion limit is 1,000 calls, so a deep top-down solution stops with a `RecursionError`. In JavaScript, an array as a `Map` key never matches a second array with the same content.

## What goes wrong
- **The state forgets something.** You store the best value per day, but the rule says "no purchase on the day after a sale". Two different pasts then share one cell, and the result is wrong. Add the missing fact to the state.
- **The state holds too much.** If you put the list of chosen items into the key, no two paths ever meet. The memo grows, and nothing is saved.
- **One row, wrong direction.** You can keep a single row in place of the table. For 0/1 knapsack, go from high to low capacity. From low to high, `row[c-w]` already contains the item, so it is taken twice: with item A alone, capacity 6 would show 8 in place of 4.

| Choose | When |
|---|---|
| Top down | Only few of the states are reached, or the order of filling is hard to see |
| Bottom up | All states are needed, the depth is large, or you want to drop old rows |
| Greedy | You can prove that the locally best choice is always safe |
| Backtracking | You need all solutions, not the best one or their number |

## One level deeper
**DP is a walk over a graph without cycles.** Each state is a node, and each choice is an edge to a smaller state. Bottom up visits the nodes in [[topological-sort|topological order]]. If states depend on each other in a circle, there is no such order. Then you need an algorithm such as [[dijkstra|Dijkstra's]].

**Knapsack is not really polynomial.** `items × capacity` looks harmless. But a capacity with only 60 bits can be 10¹⁸. The table grows with the *value*, not with the length of the input. This is called pseudo-polynomial.

**Query planners use DP.** To join eight tables, PostgreSQL finds the cheapest plan for each pair, then for each group of three, and so on. The planner keeps more than one plan per set. A more expensive plan that delivers sorted rows may save a sort later. "Sorted by what" is a missing part of the state. The number of sets grows exponentially, so from 12 tables on (`geqo_threshold`) PostgreSQL uses a genetic search that does not look at everything. See [[query-planner]].

**Memory is often the real limit.** To find the longest common subsequence of two texts (the longest row of letters that both contain in the same order), the table has one cell per pair of positions. For 100,000 letters each, that is 10¹⁰ cells. Two rows are enough for the *length* of the answer. For the answer itself, Hirschberg's algorithm finds a midpoint with two such passes and repeats on both halves. It needs linear memory and about twice the time.

## Check yourself
? What is the difference between plain recursion and dynamic programming?
! The rule can be exactly the same. Dynamic programming stores the result of each state, so each state is solved once. This helps only when the same states come up on several paths.

? How do you estimate the running time of a DP solution before you write it?
! Multiply the number of different states by the work for one state. For 0/1 knapsack with 100 items and capacity 10,000, that is about 1,000,000 cells with two options each.

? Your memoised function is as slow as the plain one, and it uses a lot of memory. What do you look at?
! The key. It probably contains something that is different on every path, such as the list of choices so far. Ask which facts the rest of the problem needs, and keep only those. Also check that the lookup really hits: in JavaScript, array keys never do.

? Why can a query planner not simply keep the cheapest plan for each set of tables?
! The cheapest plan may deliver rows in no order, and a later merge join or `ORDER BY` then pays for a sort. A slightly dearer plan with sorted rows can win in total. So the state must include the order of the rows.
