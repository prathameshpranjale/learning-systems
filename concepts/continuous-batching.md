short: The server decides again before every step of the model which requests take part. A finished answer leaves at once and a waiting request takes its place, so the GPU does not work for empty seats.
lessons: llm-architecture/15, llm-architecture/7, ai-tools/10
---
## In plain words
Think of a ski lift. An old cable car waits until the cabin is full, goes up, and nobody can enter before it comes back. A chairlift never stops: whenever a seat is free, the next person sits down.

A language model server can work in both ways. **Continuous batching** is the chairlift. The model writes all answers in small steps, one token per answer and step. Before each step, a scheduler removes the finished requests from the group and adds waiting ones. The group that is calculated together is the *batch*.

## Why it exists
A GPU works well only with many requests at once, because they share one reading of the weights from memory ([[gpu-limits]]). So requests must be grouped.

The classic way is **static batching**: collect 8 requests, run them together, return all results, and take the next 8. For image recognition this is fine, because every image needs the same work. Text is different. One answer has 5 tokens, the next one has 900, and nobody knows the length in advance. With static batching the short answer ends early, but its seat stays empty until the longest answer is ready. New requests wait outside, although there is room.

The idea of planning each step again was published in 2022 in the Orca paper, under the name *iteration-level scheduling*. Today vLLM, SGLang and TensorRT-LLM all work this way.

## How it works
The server is a loop. One round is one pass through the model.

```graph
node Waiting queue 0 0 queue
node Scheduler 1 0
node Running batch 2 0
node GPU step 3 0
node Finished 3 1
node KV blocks 1 1 store
Waiting queue -> Scheduler: next request
Scheduler -> Running batch: joins
Running batch -> GPU step: one token each
GPU step -> Finished: end token
Scheduler -> KV blocks: reserve, free
```

1. **Remove** requests that ended: end token, maximum length, or the client left. Free their memory.
2. **Admit** waiting requests, as long as a place in the batch and memory for the cache are free.
3. **Run** the model once. Running requests get one new token. New requests first need *prefill*, which means that the model reads their prompt.
4. **Send** the new tokens to the clients. Go back to 1.

This works because of the [[kv-cache]]. All state of a request lies in its cache, so requests at different positions can share a step. Request A may be at token 700 and request B at token 3.

### Memory decides who may enter
The cache grows with each token, and nobody knows its final size. Older servers reserved one connected area of the maximum length for each request. **PagedAttention**, the method behind vLLM, cuts the cache into blocks of a fixed number of tokens. A table for each request says where its blocks are, like the page table in [[virtual-memory]].

```cells
Request A: *block 7, *block 2, *block 9
Request B: *block 1, *block 4
Free: block 3, block 5, block 6, block 8
```

A new block is taken only when the last one is full. The blocks do not need to be neighbours.

## Worked example
Three seats, six requests. The lengths of the answers are A 2, B 8, C 3, D 4, E 2 and F 3 tokens, together 22. We ignore the prompts here.

**Static.** The group A, B, C runs until B is ready: 8 steps. Then D, E, F need 4 steps. Total: 12 steps × 3 seats = 36 seat-steps for 22 tokens. So 14 are empty.

**Continuous.** A free seat is filled in the next step:

```timeline
unit steps
Seat 1: 0-2 A; 2-6 D; 6-8! empty
Seat 2: 0-8 B
Seat 3: 0-3 C; 3-5 E; 5-8 F
```

| | Static | Continuous |
|---|---|---|
| Steps for everything | 12 | 8 |
| Empty seat-steps | 14 | 2 |
| First token of D in step | 9 | 3 |
| Average step in which an answer is ready | 10 | 5.3 |

For the last row, a static server returns the whole group together: 8, 8, 8, 12, 12, 12. The continuous one is ready at 2, 8, 3, 6, 5, 8.

Now the memory. Say that the maximum length is 16 tokens and a block holds 4 tokens. Reserving the maximum costs 4 blocks for each of the 3 seats, so 12. With blocks on demand, the program below never uses more than 4.

## In code
A simulation of the scheduler with the same six requests. No model runs. The program counts steps, empty seats and the largest number of blocks in use.

```python
JOBS = [("A", 2), ("B", 8), ("C", 3), ("D", 4), ("E", 2), ("F", 3)]
SEATS, BLOCK, MAX_LEN = 3, 4, 16

def static():
    steps = 0
    for i in range(0, len(JOBS), SEATS):
        steps += max(n for _, n in JOBS[i:i + SEATS])      # everybody waits for the longest
    empty = steps * SEATS - sum(n for _, n in JOBS)
    print(f"static: {steps} steps, {empty} empty seat-steps")

def continuous():
    waiting, seats = list(JOBS), [None] * SEATS             # a seat holds [name, length, done]
    steps = empty = peak = 0
    while True:
        for i in range(SEATS):                              # decide again before EVERY step
            if seats[i] is None and waiting:
                seats[i] = [*waiting.pop(0), 0]
        if not any(seats):
            break
        steps += 1
        print(f"step {steps}:", *(s[0] if s else "-" for s in seats))
        blocks = 0
        for i, s in enumerate(seats):
            if s is None:
                empty += 1
                continue
            s[2] += 1                                       # one new token
            blocks += (s[2] + BLOCK - 1) // BLOCK           # only full blocks and a started one
            if s[2] == s[1]:
                seats[i] = None                             # the seat is free for the next step
        peak = max(peak, blocks)
    print(f"continuous: {steps} steps, {empty} empty seat-steps")
    print(f"blocks: reserved {SEATS * MAX_LEN // BLOCK}, on demand at most {peak}")

static()
continuous()
```

```java
import java.util.*;

public class Main {
    record Job(String name, int length) {}
    static class Seat { Job job; int done; }

    static final List<Job> JOBS = List.of(new Job("A", 2), new Job("B", 8), new Job("C", 3),
        new Job("D", 4), new Job("E", 2), new Job("F", 3));
    static final int SEATS = 3, BLOCK = 4, MAX_LEN = 16;

    static void runStatic() {
        int steps = 0, tokens = 0;
        for (int i = 0; i < JOBS.size(); i += SEATS) {
            int longest = 0;                                // everybody waits for the longest
            for (var j : JOBS.subList(i, Math.min(i + SEATS, JOBS.size()))) {
                longest = Math.max(longest, j.length());
                tokens += j.length();
            }
            steps += longest;
        }
        System.out.printf("static: %d steps, %d empty seat-steps%n", steps, steps * SEATS - tokens);
    }

    static void runContinuous() {
        var waiting = new ArrayDeque<>(JOBS);
        var seats = new Seat[SEATS];
        for (int i = 0; i < SEATS; i++) seats[i] = new Seat();
        int steps = 0, empty = 0, peak = 0;
        while (true) {
            for (var s : seats)                             // decide again before EVERY step
                if (s.job == null) { s.job = waiting.poll(); s.done = 0; }
            if (Arrays.stream(seats).allMatch(s -> s.job == null)) break;
            var line = new StringBuilder("step " + ++steps + ":");
            int blocks = 0;
            for (var s : seats) {
                line.append(' ').append(s.job == null ? "-" : s.job.name());
                if (s.job == null) { empty++; continue; }
                s.done++;                                   // one new token
                blocks += (s.done + BLOCK - 1) / BLOCK;     // only full blocks and a started one
                if (s.done == s.job.length()) s.job = null; // the seat is free for the next step
            }
            System.out.println(line);
            peak = Math.max(peak, blocks);
        }
        System.out.printf("continuous: %d steps, %d empty seat-steps%n", steps, empty);
        System.out.printf("blocks: reserved %d, on demand at most %d%n",
            SEATS * MAX_LEN / BLOCK, peak);
    }

    public static void main(String[] args) { runStatic(); runContinuous(); }
}
```

```cpp
#include <algorithm>
#include <array>
#include <iostream>
#include <optional>
#include <vector>

struct Job { char name; int length; int done = 0; };
const std::vector<Job> JOBS{{'A', 2}, {'B', 8}, {'C', 3}, {'D', 4}, {'E', 2}, {'F', 3}};
constexpr size_t SEATS = 3;
constexpr int BLOCK = 4, MAX_LEN = 16;

void run_static() {
    int steps = 0, tokens = 0;
    for (size_t i = 0; i < JOBS.size(); i += SEATS) {
        int longest = 0;                                    // everybody waits for the longest
        for (size_t j = i; j < std::min(i + SEATS, JOBS.size()); j++) {
            longest = std::max(longest, JOBS[j].length);
            tokens += JOBS[j].length;
        }
        steps += longest;
    }
    std::cout << "static: " << steps << " steps, " << steps * int(SEATS) - tokens
              << " empty seat-steps\n";
}

void run_continuous() {
    std::array<std::optional<Job>, SEATS> seats;
    size_t next = 0;                                        // first waiting request
    int steps = 0, empty = 0, peak = 0;
    while (true) {
        for (auto& s : seats)                               // decide again before EVERY step
            if (!s && next < JOBS.size()) s = JOBS[next++];
        if (std::none_of(seats.begin(), seats.end(), [](auto& s) { return s.has_value(); })) break;
        std::cout << "step " << ++steps << ":";
        int blocks = 0;
        for (auto& s : seats) {
            std::cout << ' ' << (s ? s->name : '-');
            if (!s) { empty++; continue; }
            s->done++;                                      // one new token
            blocks += (s->done + BLOCK - 1) / BLOCK;        // only full blocks and a started one
            if (s->done == s->length) s.reset();            // the seat is free for the next step
        }
        std::cout << '\n';
        peak = std::max(peak, blocks);
    }
    std::cout << "continuous: " << steps << " steps, " << empty << " empty seat-steps\n"
              << "blocks: reserved " << int(SEATS) * MAX_LEN / BLOCK
              << ", on demand at most " << peak << '\n';
}

int main() { run_static(); run_continuous(); }
```

```go
package main

import "fmt"

type job struct {
	name         string
	length, done int
}

const seatCount, block, maxLen = 3, 4, 16

func jobs() []*job {
	return []*job{{"A", 2, 0}, {"B", 8, 0}, {"C", 3, 0}, {"D", 4, 0}, {"E", 2, 0}, {"F", 3, 0}}
}

func static() {
	all, steps, tokens := jobs(), 0, 0
	for i := 0; i < len(all); i += seatCount {
		longest := 0 // everybody waits for the longest
		for _, j := range all[i:min(i+seatCount, len(all))] {
			longest = max(longest, j.length)
			tokens += j.length
		}
		steps += longest
	}
	fmt.Printf("static: %d steps, %d empty seat-steps\n", steps, steps*seatCount-tokens)
}

func continuous() {
	waiting, seats := jobs(), [seatCount]*job{}
	steps, empty, peak := 0, 0, 0
	for {
		busy := false
		for i := range seats { // decide again before EVERY step
			if seats[i] == nil && len(waiting) > 0 {
				seats[i], waiting = waiting[0], waiting[1:]
			}
			busy = busy || seats[i] != nil
		}
		if !busy {
			break
		}
		steps++
		fmt.Printf("step %d:", steps)
		blocks := 0
		for i, s := range seats {
			if s == nil {
				fmt.Print(" -")
				empty++
				continue
			}
			fmt.Print(" ", s.name)
			s.done++                              // one new token
			blocks += (s.done + block - 1) / block // only full blocks and a started one
			if s.done == s.length {
				seats[i] = nil // the seat is free for the next step
			}
		}
		fmt.Println()
		peak = max(peak, blocks)
	}
	fmt.Printf("continuous: %d steps, %d empty seat-steps\n", steps, empty)
	fmt.Printf("blocks: reserved %d, on demand at most %d\n", seatCount*maxLen/block, peak)
}

func main() {
	static()
	continuous()
}
```

```js
const JOBS = [['A', 2], ['B', 8], ['C', 3], ['D', 4], ['E', 2], ['F', 3]];
const SEATS = 3, BLOCK = 4, MAX_LEN = 16;

function runStatic() {
  let steps = 0;
  for (let i = 0; i < JOBS.length; i += SEATS) {
    steps += Math.max(...JOBS.slice(i, i + SEATS).map(j => j[1])); // all wait for the longest
  }
  const tokens = JOBS.reduce((sum, j) => sum + j[1], 0);
  console.log(`static: ${steps} steps, ${steps * SEATS - tokens} empty seat-steps`);
}

function runContinuous() {
  const waiting = JOBS.map(([name, length]) => ({ name, length, done: 0 }));
  const seats = Array(SEATS).fill(null);
  let steps = 0, empty = 0, peak = 0;
  for (;;) {
    for (let i = 0; i < SEATS; i++) seats[i] ??= waiting.shift() ?? null; // before EVERY step
    if (seats.every(s => s === null)) break;
    console.log(`step ${++steps}:`, ...seats.map(s => s?.name ?? '-'));
    let blocks = 0;
    seats.forEach((s, i) => {
      if (!s) { empty++; return; }
      s.done++;                                // one new token
      blocks += Math.ceil(s.done / BLOCK);     // only full blocks and a started one
      if (s.done === s.length) seats[i] = null; // the seat is free for the next step
    });
    peak = Math.max(peak, blocks);
  }
  console.log(`continuous: ${steps} steps, ${empty} empty seat-steps`);
  console.log(`blocks: reserved ${SEATS * MAX_LEN / BLOCK}, on demand at most ${peak}`);
}

runStatic();
runContinuous();
```

```output
static: 12 steps, 14 empty seat-steps
step 1: A B C
step 2: A B C
step 3: D B C
step 4: D B E
step 5: D B E
step 6: D B F
step 7: - B F
step 8: - B F
continuous: 8 steps, 2 empty seat-steps
blocks: reserved 12, on demand at most 4
```

**What differs between the languages.** The interesting part is "an empty seat". C++ says it in the type with `std::optional`, and `reset()` frees the seat. Go and Java use `nil` and `null`, JavaScript has `??=` to fill only empty seats. In Python, `waiting.pop(0)` moves all other elements. For a long queue use `collections.deque`, as Java does with `ArrayDeque`.

## What goes wrong
- **A long prompt freezes the others.** Reading 20,000 tokens takes much longer than writing one token per request. If it runs as one step, all visible answers stop. *Chunked prefill* cuts the prompt into parts and mixes them with the running answers. Current vLLM versions do this by default where the model allows it. In other servers, check the setting.
- **Too many requests admitted.** All caches grow, and the blocks run out in the middle of the answers. vLLM then *preempts* a request: it frees its blocks and by default calculates them again later. Users see a pause. Admit fewer requests, or limit the output length.
- **A large batch, unhappy users.** Total tokens per second rise with the batch, but each step gets slower. Set a limit for the time per token first, and then find the largest batch that keeps it.
- **Clients that left keep their seat.** If the server does not notice a closed connection, it goes on until the maximum length. Pass the cancellation on to the scheduler.

| Choose | When |
|---|---|
| Static batching | Offline work with nearly equal lengths, such as computing vectors for [[vector-search]] |
| Continuous batching | Generated text with many users, or offline work with very different lengths |

## One level deeper
**How much memory did the old way waste?** The PagedAttention paper measured that in earlier systems only 20.4% to 38.2% of the cache memory held real token data. With blocks, a request wastes at most the unused part of its last block. A common block size is 16 tokens. A request with 300 tokens in its cache, prompt and answer together, takes 19 blocks, room for 304, so 4 places are empty. The authors report 2 to 4 times the throughput of earlier systems at the same latency. More free memory means more requests in the batch.

Blocks also allow sharing. Two requests with the same beginning can point to the same blocks. That is the base of [[prompt-caching]] inside the server.

**The step has a budget.** The scheduler of vLLM limits the tokens in one step with `max_num_batched_tokens`. Running answers take one token each, and pieces of prompts fill the rest. A small budget keeps the writing smooth. A large one gives a faster first token.

**The subtle point:** continuous batching does not make a single request faster. An answer of 500 tokens still needs 500 steps, and each step is a little slower than with an empty server. What improves is the waiting time and the use of the GPU. [[littles-law]] connects the values: requests in the system = arrival rate × time per request. If 40 requests fit and each one takes 8 seconds, the server can finish 5 per second. When 6 per second arrive, no scheduler can help, and the queue grows without end.

## Check yourself
? What does the scheduler decide, and how often?
! Which requests take part in the next step of the model. It decides before every step, not once per batch.

? Why is static batching good for images but bad for generated text?
! Every image needs the same amount of work, so all finish together. Answers have very different lengths, so seats stay empty until the longest answer is ready.

? What problem does PagedAttention solve?
! The final size of a cache is unknown. Reserving the maximum wastes most of the memory. With small blocks, a request takes memory only when it needs it, so more requests fit at the same time.

? Under load, running answers stop for a second and then continue. GPU usage stays high. Name two possible causes, and how you tell them apart.
! First: a long prompt is read in one step. Then the pauses match the arrival of long inputs, and chunked prefill helps. Second: the cache is full and requests are preempted. Then the preemption counter rises and the cache usage is near 100%, and you must admit fewer requests.

? Why does a larger batch raise the throughput although each step takes longer?
! The weights are read once per step for all requests. Ten times more requests need far less than ten times the time per step, until the caches or the calculation dominate.
