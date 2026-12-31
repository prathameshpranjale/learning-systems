short: A CPU core works on many instructions at once, like an assembly line. At an if or a loop it must guess which way the program goes. Right guesses are almost free, wrong guesses throw work away.
lessons: cpu-memory/0, cpu-memory/16, cpu-memory/15
---
## In plain words
Think of a sandwich shop with four people in a row. One takes the bread, one adds cheese, one adds salad, one wraps. A sandwich needs four steps, but a finished one leaves the shop after every step, because all four people work at the same time.

Now a customer says "cheese only if the bread is dark", and nobody has seen the bread yet. The shop guesses and continues. If the guess was wrong, the half-made sandwiches go into the bin.

A **pipeline** splits the work on each instruction into stages, so that many instructions are in progress at once. **Branch prediction** guesses the next instruction, so that the pipeline does not have to stop at every `if`.

## Why it exists
One instruction needs several jobs: fetch it from memory, decode what it means, execute it, store the result. A simple CPU does all of them for one instruction and then starts the next. While the adder works, the fetch circuit does nothing.

Two things improve when you cut the work into stages:

- **Throughput.** All circuits are busy at the same time. In the ideal case one instruction finishes per clock cycle, although each one still takes several cycles.
- **Clock speed.** A shorter stage has less to do, so the clock can tick faster.

The price is dependence. The line only runs smoothly if the next instruction is known and its inputs are ready. In real programs, often neither is true.

## How it works
A classic teaching pipeline has five stages: fetch (IF), decode (ID), execute (EX), memory access (MEM) and write back (WB).

```timeline
unit cycles
load r1: 0-1 IF; 1-2 ID; 2-3 EX; 3-4 MEM; 4-5 WB
add r2, r1: 1-2 IF; 2-3 ID; 3-4! wait; 4-5 EX; 5-6 MEM; 6-7 WB
sub r3: 2-3 IF; 3-4! wait; 4-5 ID; 5-6 EX; 6-7 MEM; 7-8 WB
```

The `add` needs `r1`, which the load only has at the end of its MEM stage. The `sub` does not need `r1`, but it stands behind the `add` in the line, so it waits too. The gap is called a **bubble**. A situation that can create one is a **hazard**.

### The three hazards
1. **Data hazard**: an instruction needs a result that is not ready. *Forwarding* sends a result directly from one stage to another, without a detour through the registers. It removes most bubbles, but not the one above.
2. **Structural hazard**: two instructions need the same circuit in the same cycle. More circuits help.
3. **Control hazard**: a branch decides which instruction comes next, and the decision is known only in a late stage. This is the job of the predictor.

### How a guess is made
The simplest useful predictor keeps a small counter from 0 to 3 for a branch. The values 0 and 1 mean "not taken", 2 and 3 mean "taken". Each real result moves the counter by one step. So one surprise does not change a strong opinion.

```graph
node 0 strong no 0 0
node 1 weak no 1 0
node 2 weak yes 2 0
node 3 strong yes 3 0
0 strong no -> 1 weak no: taken
1 weak no -> 2 weak yes: taken
2 weak yes -> 3 strong yes: taken
```

A result "not taken" moves one step to the left.

A better predictor also looks at the **history**, the last few results. It keeps one counter for each history. After "taken, not taken, taken" it can then learn that "not taken" follows.

## Worked example
A core can finish 4 instructions per cycle. A program has 1,000 instructions, and 200 of them are branches. A wrong guess costs 20 cycles. We ignore cache misses.

| Wrong guesses | Base cycles | Lost cycles | Total | Instructions per cycle |
|---|---|---|---|---|
| 0% | 1,000 / 4 = 250 | 0 | 250 | 4.0 |
| 1% of 200 = 2 | 250 | 2 × 20 = 40 | 290 | 3.4 |
| 5% of 200 = 10 | 250 | 10 × 20 = 200 | 450 | 2.2 |
| 10% of 200 = 20 | 250 | 20 × 20 = 400 | 650 | 1.5 |

A predictor that is right in 95% of the cases sounds good. Here it wastes 200 of 450 cycles, which is 44% of the time. The reason is the width: in 20 lost cycles this core could have finished 80 instructions.

## In code
This is a simulation of the two predictors from above. Each pattern has 1,000 branches, and all counters start at 1 (weak no). The history version uses the last three results. The random pattern comes from a small number generator, so that it is the same everywhere.

```python
def counter_step(counters, slot, taken):
    wrong = (counters[slot] >= 2) != taken
    counters[slot] = min(3, counters[slot] + 1) if taken else max(0, counters[slot] - 1)
    return wrong

def simulate(name, branches):
    single, by_history = [1], [1] * 8
    history = wrong_single = wrong_history = 0
    for taken in branches:
        wrong_single += counter_step(single, 0, taken)
        wrong_history += counter_step(by_history, history, taken)
        history = (history * 2 + taken) % 8      # keep the last three results as bits
    print(f"{name}: counter {wrong_single} wrong, history {wrong_history} wrong")

def coin_flips(n):
    x, result = 1, []
    for _ in range(n):
        x = (x * 75 + 74) % 65537
        result.append(x < 32768)
    return result

simulate("loop of 4", [i % 4 != 3 for i in range(1000)])
simulate("alternating", [i % 2 == 0 for i in range(1000)])
simulate("random", coin_flips(1000))
```

```java
public class Main {
    static boolean counterStep(int[] counters, int slot, boolean taken) {
        boolean wrong = (counters[slot] >= 2) != taken;
        counters[slot] = taken ? Math.min(3, counters[slot] + 1) : Math.max(0, counters[slot] - 1);
        return wrong;
    }

    static void simulate(String name, boolean[] branches) {
        int[] single = {1}, byHistory = {1, 1, 1, 1, 1, 1, 1, 1};
        int history = 0, wrongSingle = 0, wrongHistory = 0;
        for (boolean taken : branches) {
            if (counterStep(single, 0, taken)) wrongSingle++;
            if (counterStep(byHistory, history, taken)) wrongHistory++;
            history = (history * 2 + (taken ? 1 : 0)) % 8;   // the last three results as bits
        }
        System.out.println(name + ": counter " + wrongSingle + " wrong, history "
                + wrongHistory + " wrong");
    }

    public static void main(String[] args) {
        int n = 1000, x = 1;
        boolean[] loop = new boolean[n], alternating = new boolean[n], random = new boolean[n];
        for (int i = 0; i < n; i++) {
            loop[i] = i % 4 != 3;
            alternating[i] = i % 2 == 0;
            x = (x * 75 + 74) % 65537;
            random[i] = x < 32768;
        }
        simulate("loop of 4", loop);
        simulate("alternating", alternating);
        simulate("random", random);
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <string>
#include <vector>

bool counter_step(int& counter, bool taken) {
    bool wrong = (counter >= 2) != taken;
    counter = taken ? std::min(3, counter + 1) : std::max(0, counter - 1);
    return wrong;
}

void simulate(const std::string& name, const std::vector<bool>& branches) {
    int single = 1, wrong_single = 0, wrong_history = 0;
    std::vector<int> by_history(8, 1);
    unsigned history = 0;
    for (bool taken : branches) {
        wrong_single += counter_step(single, taken);
        wrong_history += counter_step(by_history[history], taken);
        history = (history * 2 + taken) % 8;     // keep the last three results as bits
    }
    std::cout << name << ": counter " << wrong_single << " wrong, history "
              << wrong_history << " wrong\n";
}

int main() {
    std::vector<bool> loop, alternating, random;
    int x = 1;
    for (int i = 0; i < 1000; i++) {
        loop.push_back(i % 4 != 3);
        alternating.push_back(i % 2 == 0);
        x = (x * 75 + 74) % 65537;
        random.push_back(x < 32768);
    }
    simulate("loop of 4", loop);
    simulate("alternating", alternating);
    simulate("random", random);
}
```

```go
package main

import "fmt"

func counterStep(counter *int, taken bool) int {
	wrong := 0
	if (*counter >= 2) != taken {
		wrong = 1
	}
	if taken {
		*counter = min(3, *counter+1)
	} else {
		*counter = max(0, *counter-1)
	}
	return wrong
}

func simulate(name string, branches []bool) {
	single, byHistory := 1, [8]int{1, 1, 1, 1, 1, 1, 1, 1}
	history, wrongSingle, wrongHistory := 0, 0, 0
	for _, taken := range branches {
		wrongSingle += counterStep(&single, taken)
		wrongHistory += counterStep(&byHistory[history], taken)
		history = history * 2 % 8 // keep the last three results as bits
		if taken {
			history++
		}
	}
	fmt.Printf("%s: counter %d wrong, history %d wrong\n", name, wrongSingle, wrongHistory)
}

func main() {
	var loop, alternating, random []bool
	x := 1
	for i := 0; i < 1000; i++ {
		loop = append(loop, i%4 != 3)
		alternating = append(alternating, i%2 == 0)
		x = (x*75 + 74) % 65537
		random = append(random, x < 32768)
	}
	simulate("loop of 4", loop)
	simulate("alternating", alternating)
	simulate("random", random)
}
```

```js
function counterStep(counters, slot, taken) {
  const wrong = (counters[slot] >= 2) !== taken;
  counters[slot] = taken ? Math.min(3, counters[slot] + 1) : Math.max(0, counters[slot] - 1);
  return wrong ? 1 : 0;
}

function simulate(name, branches) {
  const single = [1], byHistory = Array(8).fill(1);
  let history = 0, wrongSingle = 0, wrongHistory = 0;
  for (const taken of branches) {
    wrongSingle += counterStep(single, 0, taken);
    wrongHistory += counterStep(byHistory, history, taken);
    history = (history * 2 + (taken ? 1 : 0)) % 8;   // keep the last three results as bits
  }
  console.log(`${name}: counter ${wrongSingle} wrong, history ${wrongHistory} wrong`);
}

let x = 1;
const loop = [], alternating = [], random = [];
for (let i = 0; i < 1000; i++) {
  loop.push(i % 4 !== 3);
  alternating.push(i % 2 === 0);
  x = (x * 75 + 74) % 65537;
  random.push(x < 32768);
}
simulate('loop of 4', loop);
simulate('alternating', alternating);
simulate('random', random);
```

```output
loop of 4: counter 251 wrong, history 5 wrong
alternating: counter 1000 wrong, history 2 wrong
random: counter 494 wrong, history 497 wrong
```

**What differs between the languages.** The simulation is the same, but a real `if` is not. A C++ or Go compiler may replace a small `if` with a conditional move, which needs no guess. The [[jit]] compiler of Java does this too, based on what it saw at run time. In CPython, one line of your code runs many branches of the interpreter itself, so your own `if` hardly matters.

## What goes wrong
- **The test data is too friendly.** The benchmark uses sorted data and every guess is right. Production data is mixed, and the same loop is several times slower. Test with data in a realistic order.
- **A filter keeps about half of the rows.** This is the worst case for a predictor. Compute without a branch: `count += (x > limit)` adds 0 or 1 and guesses nothing.
- **Branch-free code everywhere.** A predictable branch is almost free, and it lets the core skip work. The branch-free version always does both sides. Change only branches with a high miss rate.
- **A long chain of dependent steps.** In `x = next[x]`, each step needs the last result. No pipeline can overlap them. Work on several independent chains at once.

| What you see | Probable cause |
|---|---|
| Few instructions per cycle, many `branch-misses` | Branches that cannot be predicted |
| Few instructions per cycle, many `cache-misses` | The core waits for the [[memory-hierarchy]] |
| Many instructions per cycle, still slow | Too much work: improve the algorithm |

On Linux, `perf stat -e cycles,instructions,branches,branch-misses ./app` shows these numbers.

## One level deeper
Modern cores go far beyond five stages in a row.

- **Out-of-order execution.** The core puts decoded instructions into a **reorder buffer** and runs whatever has its inputs ready. Intel's Golden Cove has 512 entries. Results become final in program order, so a single thread notices nothing.
- **Register renaming.** Two instructions that only reuse the same register name do not really depend on each other. The core gives each result a new internal register, so both can run at once.
- **Two different guesses.** The *direction* predictor says taken or not. The *branch target buffer* says where to go, and it is needed even for a jump that is always taken. Virtual calls and function pointers depend on it, because one call can have many targets. See [[vtable]].
- **Longer histories.** Published designs such as TAGE use several tables with different history lengths and trust the longest one that matches. They can learn patterns over hundreds of branches.

The subtle point: a wrong guess never changes the result of your program, but it leaves traces. The guessed path may load data into the cache, and that data stays there after the work is thrown away. This is the basis of the Spectre attacks, see [[speculative-execution]].

A second subtle point: the cost of a wrong guess is not a fixed number. The pipeline refill takes about 15 to 25 cycles. But if the condition itself waits for a load from main memory, the core follows the wrong path for hundreds of cycles before it finds out.

## Check yourself
? A pipeline has 5 stages. Does one instruction finish faster than without a pipeline?
! No. A single instruction still passes through all stages. The gain is throughput: up to one instruction finishes per cycle, because five of them are in progress.

? Why does a predictor use a counter with four values, and not only the last result?
! Think of a loop that runs many times. At the exit the branch goes the other way once. With only the last result, the predictor is wrong at the exit and again at the next start. The counter needs two surprises to change its opinion, so it is wrong only once.

? Why is a single counter bad at the pattern yes, no, yes, no?
! It only knows how often the branch was taken lately, not in which order. In the simulation it starts at 1, swings between 1 and 2, and is wrong every time. From a start at 0 or 3 it would be wrong half of the time. A predictor with history sees that "yes" is always followed by "no".

? A loop over the same numbers is several times slower after a colleague removed a sort. The result does not depend on the order. What do you check?
! The sort had made a branch in the loop predictable, or it had put related data next to each other. Compare `branch-misses` and `cache-misses` of both versions. If the branch is guilty, write it without a branch, or sort again if that is cheaper in total.
