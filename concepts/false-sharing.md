short: Two threads write two different variables that happen to sit in the same cache line. The program is correct, but the line jumps between the cores with the writes, and the threads slow each other down.
lessons: cpu-memory/8, cpu-memory/7, cpu-memory/9
---
## In plain words
Two colleagues each keep their own list. Both lists are printed on the same sheet of paper, and the rule of the office says: whoever wants to write must have the sheet on the desk. Anna never reads Ben's list, and Ben never reads Anna's. Still, the sheet travels back and forth all day. Two sheets would solve everything.

In a computer the sheet is a [[cache-line]], usually 64 bytes. **False sharing** means that several cores write **different** variables in the **same** line. The program shares no data, but the hardware must treat the line as shared, so each core often waits for it.

## Why it exists
Each core has its own cache. If two cores could change their copies of the same data in different ways, programs would break. [[cache-coherence]] prevents that with one rule: before a core writes, it must be the only one that holds the line.

The hardware applies this rule to whole lines. It does not record who uses which byte, because that would need much more storage and many more messages. For most data this is a good trade. It fails in one situation: independent data of different threads lies close together.

Normal programs do exactly that. An array `counts[thread_id]` puts the counters side by side. Two objects that were created one after the other are often neighbours on the heap. The code has no lock and no shared variable, and yet eight threads can be slower than one.

## How it works
Core 0 adds to `a`. Core 1 adds to `b`. Both are in line L.

```seq
Core 0 -> Core 1: I want to write in L, drop your copy
Core 1 --> Core 0: dropped
note: Core 0 is the only owner. It adds to a
Core 1 -> Core 0: I want to write in L, give it to me
Core 0 --> Core 1: here is L, my copy is gone
note: Core 1 is the only owner. It adds to b
Core 0 -> Core 1: I want to write in L, give it to me
```

1. The first write makes core 0 the owner of the line.
2. As long as nobody else asks, each further write of core 0 stays in its own first cache. This is very fast.
3. A write by core 1 takes the line away. The next write of core 0 is a miss, although nobody touched `a`.
4. This repeats for as long as both cores write.

### Three conditions
All three must be true:

- the variables are in the same line,
- different cores use them at the same time,
- at least one of the cores writes often. The others suffer even if they only read.

Data that everybody only reads never has this problem. Every core can keep its own copy.

### The fix
Put a distance between the variables, or write less often.

```cells
Shared line: *a (core 0), *b (core 1), free, free, free, free, free, free
Line 1 after the fix: *a (core 0), padding, padding, padding, padding, padding, padding, padding
Line 2 after the fix: *b (core 1), padding, padding, padding, padding, padding, padding, padding
```

## Worked example
Eight worker threads keep statistics. Each has a record of 24 bytes: requests, errors, bytes. The records lie in one array that starts at a line boundary. Who shares a line with whom?

| Worker | Bytes | Line |
|---|---|---|
| 0 | 0 to 23 | 0 |
| 1 | 24 to 47 | 0 |
| 2 | 48 to 71 | 0 and 1 |
| 3 | 72 to 95 | 1 |
| 4 | 96 to 119 | 1 |
| 5 | 120 to 143 | 1 and 2 |
| 6 | 144 to 167 | 2 |
| 7 | 168 to 191 | 2 |

Eight workers share 3 lines. Workers 2 and 5 even fight on two lines each.

Now the price. Assume that an update costs 5 ns if the core owns the line, and 50 ns if the line must come from another core. Each worker makes 2 million updates per second.

- Own line: 2,000,000 × 5 ns = 10 ms per second, so 1% of a core.
- Line always gone: 2,000,000 × 50 ns = 100 ms per second, so 10% of a core.

The second number is the worst case, where the line is lost before every update. The fix is to give each record 64 bytes. The array grows from 192 to 512 bytes.

## In code
This is a **simulation**, because real timings differ in each run. Four cores take turns and add to their own counter, 1,000 times each. The program remembers which core owns each line and counts how often a line must move. Strict turns are the worst case. On a real machine a core often makes several writes before it loses the line.

```python
LINE, CORES, ROUNDS = 64, 4, 1000

def run(name, distance, writes_per_core):
    owner = {}                              # line number -> core that may write it
    moves = 0
    for _ in range(writes_per_core):
        for core in range(CORES):
            line = core * distance // LINE  # the hardware sees only this number
            if owner.get(line) != core:
                moves += 1                  # fetch the line, the old owner loses it
                owner[line] = core
    writes = writes_per_core * CORES
    print(f"{name}: {len(owner)} lines, {writes} writes, {moves} moves")

run("8 bytes apart", 8, ROUNDS)
run("32 bytes apart", 32, ROUNDS)
run("64 bytes apart", 64, ROUNDS)
run("local sum, one write", 8, 1)           # count in a local variable, store it at the end
```

```java
import java.util.*;

public class Main {
    static final int LINE = 64, CORES = 4, ROUNDS = 1000;

    static void run(String name, int distance, int writesPerCore) {
        Map<Integer, Integer> owner = new HashMap<>();   // line number -> core that may write it
        int moves = 0;
        for (int i = 0; i < writesPerCore; i++) {
            for (int core = 0; core < CORES; core++) {
                int line = core * distance / LINE;       // the hardware sees only this number
                Integer before = owner.put(line, core);
                if (before == null || before != core) moves++;   // the old owner loses the line
            }
        }
        System.out.printf("%s: %d lines, %d writes, %d moves%n",
                name, owner.size(), writesPerCore * CORES, moves);
    }

    public static void main(String[] args) {
        run("8 bytes apart", 8, ROUNDS);
        run("32 bytes apart", 32, ROUNDS);
        run("64 bytes apart", 64, ROUNDS);
        run("local sum, one write", 8, 1);   // count in a local variable, store it at the end
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <string>

constexpr int LINE = 64, CORES = 4, ROUNDS = 1000;

void run(const std::string& name, int distance, int writes_per_core) {
    std::map<int, int> owner;                    // line number -> core that may write it
    int moves = 0;
    for (int i = 0; i < writes_per_core; i++) {
        for (int core = 0; core < CORES; core++) {
            int line = core * distance / LINE;   // the hardware sees only this number
            auto [it, first] = owner.try_emplace(line, core);
            if (first || it->second != core) {
                moves++;                         // fetch the line, the old owner loses it
                it->second = core;
            }
        }
    }
    std::cout << name << ": " << owner.size() << " lines, " << writes_per_core * CORES
              << " writes, " << moves << " moves\n";
}

int main() {
    run("8 bytes apart", 8, ROUNDS);
    run("32 bytes apart", 32, ROUNDS);
    run("64 bytes apart", 64, ROUNDS);
    run("local sum, one write", 8, 1);   // count in a local variable, store it at the end
}
```

```go
package main

import "fmt"

const (
	line   = 64
	cores  = 4
	rounds = 1000
)

func run(name string, distance, writesPerCore int) {
	owner := map[int]int{} // line number -> core that may write it
	moves := 0
	for i := 0; i < writesPerCore; i++ {
		for core := 0; core < cores; core++ {
			l := core * distance / line // the hardware sees only this number
			if before, ok := owner[l]; !ok || before != core {
				moves++ // fetch the line, the old owner loses it
				owner[l] = core
			}
		}
	}
	fmt.Printf("%s: %d lines, %d writes, %d moves\n",
		name, len(owner), writesPerCore*cores, moves)
}

func main() {
	run("8 bytes apart", 8, rounds)
	run("32 bytes apart", 32, rounds)
	run("64 bytes apart", 64, rounds)
	run("local sum, one write", 8, 1) // count in a local variable, store it at the end
}
```

```js
const LINE = 64, CORES = 4, ROUNDS = 1000;

function run(name, distance, writesPerCore) {
  const owner = new Map();                 // line number -> core that may write it
  let moves = 0;
  for (let i = 0; i < writesPerCore; i++) {
    for (let core = 0; core < CORES; core++) {
      const line = Math.floor(core * distance / LINE); // the hardware sees only this number
      if (owner.get(line) !== core) {
        moves++;                           // fetch the line, the old owner loses it
        owner.set(line, core);
      }
    }
  }
  console.log(`${name}: ${owner.size} lines, ${writesPerCore * CORES} writes, ${moves} moves`);
}

run('8 bytes apart', 8, ROUNDS);
run('32 bytes apart', 32, ROUNDS);
run('64 bytes apart', 64, ROUNDS);
run('local sum, one write', 8, 1);         // count in a local variable, store it at the end
```

```output
8 bytes apart: 1 lines, 4000 writes, 4000 moves
32 bytes apart: 2 lines, 4000 writes, 4000 moves
64 bytes apart: 4 lines, 4000 writes, 4 moves
local sum, one write: 1 lines, 4 writes, 4 moves
```

**What differs between the languages.** In real code, C++ separates data with `alignas(64)`. Go has no such keyword, so people add a field like `_ [56]byte` after an 8-byte counter. In Java, `LongAdder` already does the work. JavaScript has the problem only when workers share a `SharedArrayBuffer`. In normal Python the [[gil]] lets one thread run at a time, so you meet it mostly between processes with shared memory, or in the free-threaded build.

## What goes wrong
- **Half a distance.** Two counters 32 bytes apart still share a line, as the second row of the output shows. The distance must be at least one full line.
- **Padding without alignment.** Give each 24-byte record 64 bytes, but let the array start at byte 48. Record 0 uses bytes 48 to 71 and record 1 uses bytes 112 to 135. Both touch line 1, which is bytes 64 to 127. Ask for the alignment too, not only for the size.
- **Head and tail of a queue.** The producer writes `tail`, the consumer writes `head`, and both fields stand next to each other in the struct. Give each one its own line.
- **Padding against true sharing.** If all threads add to **one** counter, padding changes nothing. You need a [[sharded-counter]], or a local sum that is added once at the end.
- **Padding everywhere.** An array of one million 8-byte values grows from 8 MB to 64 MB. It no longer fits into the cache, and all reads get slower.

| Choose | When |
|---|---|
| Local variable, one write at the end | The result is only needed when the thread is done |
| One full line per thread | Others must see the values while the threads run |
| Nothing | The data is mostly read, or one thread uses it |

## One level deeper
**Why some code uses 128 bytes.** Many Intel processors can load the neighbour line too, so that lines effectively travel in pairs. Apple M chips report lines of 128 bytes. The JVM therefore pads fields marked with `@Contended` with 128 bytes by default. `LongAdder` uses this annotation inside the JDK. Your own classes need two options: `--add-exports java.base/jdk.internal.vm.annotation=ALL-UNNAMED` for the compiler, and `-XX:-RestrictContended` at run time. Without the second one, the JVM ignores the annotation.

**How to find it.** A normal profile shows an innocent line, such as `count++`, with much time. Two tests help. First, run with one thread: if one thread does more work per second than eight, something is shared. Second, on Linux use `perf c2c record` and `perf c2c report`. The name means "cache to cache". The report lists the lines that move between cores and the offsets inside each line. **Different** offsets from different cores mean false sharing. The **same** offset means true sharing.

**The place of the threads matters.** Two hyper-threads of one core use the same first cache, so the line does not move. Between two processor sockets the way is much longer, and each move costs more. See [[numa]].

**A subtle point.** False sharing is not a bug in correctness. Coherence guarantees that no write gets lost here. So no test and no race detector will report it. The opposite is also true: padding never repairs a [[race-condition]].

## Check yourself
? What is the difference between true and false sharing?
! True sharing: several cores use the same variable. False sharing: they use different variables that lie in the same cache line. Padding helps only in the second case.

? Four threads only read a table of settings. The values lie close together. Is this false sharing?
! No. Without writes, every core keeps its own copy of the line and nothing moves. It becomes a problem if a field that is written often lies in the same line as the settings.

? A struct has two atomic 8-byte counters, one per thread. A colleague adds 24 bytes of padding between them. Is that enough?
! No. The second counter now starts at byte 32. If the struct starts at a line boundary, both are still in the first 64 bytes. The second one must start at least 64 bytes after the first.

? A job splits an array between threads, and each thread writes its sum to `result[i]`. With 8 threads it is slower than with 2. There is no lock. What do you check, and what do you change?
! I suspect that all sums lie in one cache line, because 8 values of 8 bytes are 64 bytes. I check with `perf c2c`, or I test quickly with a larger distance. The best change is a local variable for the sum and a single write to `result[i]` at the end.
