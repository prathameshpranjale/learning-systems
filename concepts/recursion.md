short: Recursion solves a problem by calling the same function on a smaller piece. Backtracking uses it to try choices one by one, and it takes back a choice that leads nowhere.
lessons: dsa/10, dsa/7, dsa/14
---
## In plain words
You stand in a maze with a long thread in your hand. At each crossing you take the first path that you have not tried. At a dead end you follow the thread back to the last crossing and take the next path. You only need to know what to do at one crossing.

**Recursion** means that a function solves a problem by calling itself on a smaller version of the same problem, until the problem is so small that the answer is known. **Backtracking** is recursion with choices: choose, go deeper, undo the choice, try the next one.

## Why it exists
A loop is good when the work is a straight line. Some data is not a line. A folder contains folders. A JSON value contains JSON values. An expression contains expressions. You do not know the depth when you write the code, so you cannot write one nested loop per level.

Searching has the same problem. To list all pairs of `n` numbers, you write two loops. For all triples, you write three. For "all groups of any size with the sum 10", you would need a number of loops that is only known at run time.

Recursion solves this because every call gets its own local variables on the [[stack-memory|call stack]]. The unfinished work of each level waits there. Your code describes only one level.

## How it works
Every correct recursion has three parts:

1. **Base case.** The smallest problem, answered without another call.
2. **Smaller step.** Each call must come closer to a base case.
3. **Combine.** Use the results of the smaller calls to build your own result.

To write one, trust the function. Assume that it already works for smaller inputs, and write only the step from "smaller" to "this size".

### Backtracking
Backtracking adds one shared object, the **path**: the choices made so far. Each call loops over the possible next choices.

```flow
choose: add 3 > go deeper: same function > undo: remove 3 > next choice: 5
```

The calls form a tree. Here the task is: choose numbers from 2, 3, 5 with the sum 5.

```graph
node nothing 1 0
node path 2 0 1
node path 3 1 1
node path 5 2 1 store
node path 2 3 0 2 store
nothing -> path 2: choose 2
nothing -> path 3: choose 3
nothing -> path 5: choose 5
path 2 -> path 2 3: choose 3
```

The computer never builds this tree in memory. At any moment only one path from the root to the current call exists. So the memory is O(depth), although the time can be exponential.

### Pruning
**Pruning** means not entering a branch that cannot succeed. If the numbers are positive and sorted, and the next one is larger than the missing rest, all later ones are too large as well. The loop can stop. Check before the call, not after it.

## Worked example
Numbers 2, 3, 5, target 5. "Rest" is what is still missing.

| Step | Action | Path | Rest |
|---|---|---|---|
| 1 | start | empty | 5 |
| 2 | choose 2 | 2 | 3 |
| 3 | choose 3 | 2, 3 | 0, **found** |
| 4 | undo 3 | 2 | 3 |
| 5 | 5 is larger than 3, stop the loop | 2 | 3 |
| 6 | undo 2 | empty | 5 |
| 7 | choose 3 | 3 | 2 |
| 8 | 5 is larger than 2, stop, undo 3 | empty | 5 |
| 9 | choose 5 | 5 | 0, **found** |
| 10 | undo 5 | empty | 5 |

At step 3 three calls are open at the same time. Each one has its own frame on the stack, with its own variables:

```layers
Call 3 | rest 0, found
Call 2 | rest 3, its loop stands at 3
Call 1 | rest 5, its loop stands at 2
```

When call 3 returns, its frame disappears, and call 2 continues exactly where it stopped: it undoes the 3 and tries the 5.

There were 5 calls: the start and four choices. Without pruning there is one call per subset, 2³ = 8. The path is empty at the end, exactly as at the start.

For 30 numbers, a search without pruning makes 2³⁰ calls, about 1.07 billion. The depth is still at most 31 frames. Time is the problem of a wide tree. Stack memory is the problem of a deep one.

## In code
The program finds all groups of 2, 3, 5, 6, 8 with the sum 10. It prints each choice, indented by the depth, and counts the calls with and without pruning. At the end, a loop with its own stack does the same search without recursion.

```python
NUMS, TARGET = [2, 3, 5, 6, 8], 10
calls = 0

def search(start, rest, path, found, prune):
    global calls
    calls += 1
    if rest == 0:
        found.append(" ".join(map(str, path)))      # a copy, because path will change
    for i in range(start, len(NUMS)):
        n = NUMS[i]
        if prune and n > rest:
            break                                   # sorted: all later ones are too large
        path.append(n)                              # choose
        if prune:
            print("  " * len(path) + f"{n}, rest {rest - n}")
        search(i + 1, rest - n, path, found, prune) # go deeper
        path.pop()                                  # undo

def with_own_stack():
    found, stack = [], [(0, TARGET, "")]
    while stack:
        start, rest, path = stack.pop()
        if rest == 0:
            found.append(path.strip())
        for i in reversed(range(start, len(NUMS))): # reversed: the smallest comes out first
            if NUMS[i] <= rest:
                stack.append((i + 1, rest - NUMS[i], f"{path} {NUMS[i]}"))
    return found

for prune in (True, False):
    calls, found = 0, []
    search(0, TARGET, [], found, prune)
    print("pruning:" if prune else "no pruning:", calls, "calls, found", " | ".join(found))
print("own stack: found", " | ".join(with_own_stack()))
```

```java
import java.util.*;
import java.util.stream.*;

public class Main {
    static final int[] NUMS = {2, 3, 5, 6, 8};
    static final int TARGET = 10;
    static int calls;

    static void search(int start, int rest, List<Integer> path, List<String> found, boolean prune) {
        calls++;
        if (rest == 0)                       // a copy as text, because path will change
            found.add(path.stream().map(String::valueOf).collect(Collectors.joining(" ")));
        for (int i = start; i < NUMS.length; i++) {
            int n = NUMS[i];
            if (prune && n > rest) break;    // sorted: all later ones are too large
            path.add(n);                     // choose
            if (prune) System.out.println("  ".repeat(path.size()) + n + ", rest " + (rest - n));
            search(i + 1, rest - n, path, found, prune);   // go deeper
            path.removeLast();               // undo
        }
    }

    record Todo(int start, int rest, String path) {}

    static List<String> withOwnStack() {
        var found = new ArrayList<String>();
        var stack = new ArrayDeque<Todo>(List.of(new Todo(0, TARGET, "")));
        while (!stack.isEmpty()) {
            Todo t = stack.pop();
            if (t.rest == 0) found.add(t.path.strip());
            for (int i = NUMS.length - 1; i >= t.start; i--)   // the smallest comes out first
                if (NUMS[i] <= t.rest)
                    stack.push(new Todo(i + 1, t.rest - NUMS[i], t.path + " " + NUMS[i]));
        }
        return found;
    }

    public static void main(String[] args) {
        for (boolean prune : new boolean[]{true, false}) {
            calls = 0;
            var found = new ArrayList<String>();
            search(0, TARGET, new ArrayList<>(), found, prune);
            System.out.println((prune ? "pruning: " : "no pruning: ") + calls + " calls, found "
                + String.join(" | ", found));
        }
        System.out.println("own stack: found " + String.join(" | ", withOwnStack()));
    }
}
```

```cpp
#include <iostream>
#include <string>
#include <vector>

const std::vector<int> NUMS{2, 3, 5, 6, 8};
const int TARGET = 10;
int calls = 0;

void add(std::string& found, const std::string& text) {
    found += (found.empty() ? "" : " |") + text;
}

void search(size_t start, int rest, std::vector<int>& path, std::string& found, bool prune) {
    calls++;
    if (rest == 0) {
        std::string text;                          // a copy, because path will change
        for (int n : path) text += " " + std::to_string(n);
        add(found, text);
    }
    for (size_t i = start; i < NUMS.size(); i++) {
        int n = NUMS[i];
        if (prune && n > rest) break;              // sorted: all later ones are too large
        path.push_back(n);                         // choose
        if (prune)
            std::cout << std::string(2 * path.size(), ' ') << n << ", rest " << rest - n << "\n";
        search(i + 1, rest - n, path, found, prune);   // go deeper
        path.pop_back();                           // undo
    }
}
struct Todo { size_t start; int rest; std::string path; };
std::string with_own_stack() {
    std::string found;
    std::vector<Todo> stack{{0, TARGET, ""}};
    while (!stack.empty()) {
        Todo t = stack.back();
        stack.pop_back();
        if (t.rest == 0) add(found, t.path);
        for (size_t i = NUMS.size(); i-- > t.start;)   // backwards: the smallest comes out first
            if (NUMS[i] <= t.rest)
                stack.push_back({i + 1, t.rest - NUMS[i], t.path + " " + std::to_string(NUMS[i])});
    }
    return found;
}

int main() {
    for (bool prune : {true, false}) {
        calls = 0;
        std::vector<int> path;
        std::string found;
        search(0, TARGET, path, found, prune);
        std::cout << (prune ? "pruning: " : "no pruning: ") << calls << " calls, found"
                  << found << "\n";
    }
    std::cout << "own stack: found" << with_own_stack() << "\n";
}
```

```go
package main

import "fmt"
import "strings"

var nums, target, calls = []int{2, 3, 5, 6, 8}, 10, 0

func search(start, rest int, path []int, found *[]string, prune bool) {
	calls++
	if rest == 0 {
		*found = append(*found, strings.Trim(fmt.Sprint(path), "[]")) // a copy as text
	}
	for i := start; i < len(nums) && !(prune && nums[i] > rest); i++ { // sorted, so stop early
		n := nums[i]
		path = append(path, n) // choose
		if prune {
			fmt.Printf("%s%d, rest %d\n", strings.Repeat("  ", len(path)), n, rest-n)
		}
		search(i+1, rest-n, path, found, prune) // go deeper
		path = path[:len(path)-1]               // undo
	}
}

type todo struct {
	start, rest int
	path        string
}

func withOwnStack() (found []string) {
	stack := []todo{{0, target, ""}}
	for len(stack) > 0 {
		t := stack[len(stack)-1]
		stack = stack[:len(stack)-1]
		if t.rest == 0 {
			found = append(found, strings.TrimSpace(t.path))
		}
		for i := len(nums) - 1; i >= t.start; i-- { // backwards: the smallest comes out first
			if n := nums[i]; n <= t.rest {
				stack = append(stack, todo{i + 1, t.rest - n, fmt.Sprint(t.path, " ", n)})
			}
		}
	}
	return
}

func main() {
	for _, prune := range []bool{true, false} {
		calls = 0
		var found []string
		search(0, target, nil, &found, prune)
		name := map[bool]string{true: "pruning:", false: "no pruning:"}[prune]
		fmt.Println(name, calls, "calls, found", strings.Join(found, " | "))
	}
	fmt.Println("own stack: found", strings.Join(withOwnStack(), " | "))
}
```

```js
const NUMS = [2, 3, 5, 6, 8], TARGET = 10;
let calls = 0;

function search(start, rest, path, found, prune) {
  calls++;
  if (rest === 0) found.push(path.join(' '));   // a copy as text, because path will change
  for (let i = start; i < NUMS.length; i++) {
    const n = NUMS[i];
    if (prune && n > rest) break;               // sorted: all later ones are too large
    path.push(n);                               // choose
    if (prune) console.log(`${'  '.repeat(path.length)}${n}, rest ${rest - n}`);
    search(i + 1, rest - n, path, found, prune);   // go deeper
    path.pop();                                 // undo
  }
}

function withOwnStack() {
  const found = [], stack = [{ start: 0, rest: TARGET, path: [] }];
  while (stack.length) {
    const { start, rest, path } = stack.pop();
    if (rest === 0) found.push(path.join(' '));
    for (let i = NUMS.length - 1; i >= start; i--) {   // backwards: the smallest comes out first
      const n = NUMS[i];
      if (n <= rest) stack.push({ start: i + 1, rest: rest - n, path: [...path, n] });
    }
  }
  return found;
}

for (const prune of [true, false]) {
  calls = 0;
  const found = [];
  search(0, TARGET, [], found, prune);
  console.log(prune ? 'pruning:' : 'no pruning:', calls, 'calls, found', found.join(' | '));
}
console.log('own stack: found', withOwnStack().join(' | '));
```

```output
  2, rest 8
    3, rest 5
      5, rest 0
    5, rest 3
    6, rest 2
    8, rest 0
  3, rest 7
    5, rest 2
    6, rest 1
  5, rest 5
  6, rest 4
  8, rest 2
pruning: 13 calls, found 2 3 5 | 2 8
no pruning: 32 calls, found 2 3 5 | 2 8
own stack: found 2 3 5 | 2 8
```

**What differs between the languages.** Python stops at 1,000 nested calls by default with a `RecursionError`. Java and Node throw an error that depends on the stack size and the frame size, often after about ten thousand simple calls. C++ just crashes. Go lets the stack grow up to 1 GB on 64-bit systems. In Go, a result list must also copy the path: two slices can share one array, and the next choice would overwrite the stored result.

## What goes wrong
- **The base case is never reached.** `factorial(n)` that stops at `n == 0` never stops there for -1. It continues until the stack is full. Write the condition as `n <= 0`, or reject the input first.
- **The result stores the path itself.** `found.append(path)` stores a reference. After all undo steps, every result is the same empty list. Store a copy.
- **The undo is skipped.** An early `return` between choose and undo leaves an old choice in the path. All later results are wrong. Change and undo must stand in the same block.
- **The same small problem is solved again and again.** A plain recursive Fibonacci makes 15 calls for `fib(5)` and 2,692,537 calls for `fib(30)`. Remember the results: this is [[dynamic-programming]].
- **The depth comes from user input.** A chain of 100,000 nested comments breaks a recursive function. Limit the depth, or use your own stack.

| Choose | When |
|---|---|
| Recursion | The data is nested and the depth is small, for example balanced trees |
| Own stack on the heap | The depth can be large or comes from outside |
| Plain loop | Only one smaller call, at the end of the function |

## One level deeper
**Tail calls.** If the recursive call is the very last action, the frame is no longer needed, and the compiler can replace the call with a jump. GCC and Clang often do this when they optimise, but the C++ standard does not promise it. Python, Java and Go do not do it. ECMAScript 2015 demands it in strict mode, yet Node's engine V8 does not implement it. So never rely on it for correctness in these languages.

**Real systems limit the depth.** PostgreSQL checks its stack while it runs nested expressions and functions. Beyond `max_stack_depth`, 2 MB by default, the query fails with a clean error and the server survives. The Java JSON library Jackson refuses more than 1,000 nested levels by default since version 2.15.

**Real systems limit the recursion of an algorithm.** Quicksort can reach a depth of `n` on bad input. The usual `std::sort` counts the depth and changes to heapsort after about 2 · log2(n) levels. See [[sorting|sorting]].

**Backtracking hides inside regular expressions.** The engines of Python, Java and JavaScript try alternatives and go back. A pattern such as `(a+)+$` on a long row of `a` followed by `b` can take exponential time. In July 2019 a pattern with heavy backtracking used up the processors of Cloudflare's servers worldwide. Go's `regexp` package avoids backtracking and guarantees linear time in the length of the text. The price is that it has no back-references.

**The subtle point.** The size of the search tree is decided near its root. A check that removes one branch at depth 2 saves more than a thousand checks at depth 20. Good solvers therefore choose first where the fewest options are left. In Sudoku this is the cell with the fewest possible digits.

## Check yourself
? What are the parts of a correct recursion?
! A base case that needs no further call, a step that always comes closer to it, and a rule that combines the smaller results into the answer.

? A search visits 2ⁿ states. Does it need 2ⁿ memory?
! No. Only the current path is on the stack, so the depth decides: O(n). Storing all results is a separate cost.

? Your subsets function returns the correct number of results, but all of them are empty. What happened?
! It stored the same path object each time and not a copy. The undo steps emptied this object, so every entry shows the final state.

? A recursive walk through a tree works in tests and fails for one customer with a stack overflow. The tree has only 60,000 nodes. How is this possible?
! The number of nodes is not important, the depth is. This tree is probably a long chain, for example because each item has one child. Use an explicit stack on the heap, and limit the depth where the data enters.
