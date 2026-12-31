short: Each core has its own cache, so one value can exist in several copies. Cache coherence is the hardware rule that keeps them equal: before a core writes a line, all other copies must go. MESI is the classic protocol.
lessons: cpu-memory/7, cpu-memory/8
---
## In plain words
Four colleagues share a price list, and each has a photocopy on the desk. Reading is easy: everybody looks at their own copy. But if one of them wants to change a price, the old copies become dangerous. So there is a rule: before you write, you call the others, and they throw their copies away. After that, you have the only list. Who needs it next must ask you.

**Cache coherence** is this rule in hardware. It makes sure that all cores agree on the value of each memory address, although each core keeps private copies in its cache. **MESI** is a protocol for it, named after the four states that a copy can have.

## Why it exists
Each core has its own L1 and usually its own L2 cache, because a shared one would be slower. This creates a problem that a single core never has. Core 0 and core 1 both read `x = 5`. Core 0 writes 6 into its cache. Without a rule, core 1 would read 5 from its own copy, perhaps for ever.

One bad solution is to give up the caches for shared data. Every access would then cost about 100 ns. Another is to let programs clear the caches themselves. That is easy to get wrong.

So the hardware does it, with two promises for each address:

1. At any moment, there is either **one core that may write**, or **any number of cores that may only read**.
2. A read returns the value of the latest write to this address.

## How it works
The protocol does not track single variables. It works on whole [[cache-line|cache lines]]. Each cache stores a state for each of its lines:

| State | Meaning | Write allowed? |
|---|---|---|
| **M**, Modified | Only I have it, and I changed it. Main memory is old | Yes |
| **E**, Exclusive | Only I have it, and it is the same as in memory | Yes, it becomes M without a message |
| **S**, Shared | Others may have it too. All copies are the same | No, first the others must drop it |
| **I**, Invalid | I do not have it | No, first I must get it |

### Reading a line that another core changed
```seq
Core 1 -> Directory: I want to read line X
Directory -> Core 0: core 1 wants X, you have it in state M
Core 0 --> Core 1: here is the new data
Core 0 --> Directory: now I am in state S
note: Both cores have X in state S, and memory gets the new value too
```

### Writing a line that others also have
1. The core sends a request: "I want to be the owner."
2. Every other core with a copy sets it to I and confirms.
3. When all confirmations are there, the state becomes M, and the core writes.

The next read by one of the others misses. This is a **coherence miss**. The line was in the cache and there was enough room, but another core took it away.

### How the others are found
With **snooping**, each request goes to all caches, and each one checks whether it is concerned. The traffic grows with every core. With a **directory**, a table remembers who has which line, and only those get a message. Large chips use such tables.

## Worked example
Three cores use the same line. At the beginning, no cache has it.

| Step | Core 0 | Core 1 | Core 2 | Request needed? |
|---|---|---|---|---|
| Core 0 reads | E | I | I | Yes, a miss. Nobody else has it |
| Core 1 reads | S | S | I | Yes, a miss. Core 0 goes from E to S |
| Core 0 writes | M | I | I | Yes, core 1 must drop its copy |
| Core 0 writes again | M | I | I | **No** |
| Core 2 writes | I | I | M | Yes, core 0 sends the data and drops it |
| Core 1 reads | I | S | S | Yes, a miss. Core 2 sends the data |

Six accesses, five requests. The free one is the point of the whole design: as long as nobody else touches the line, the owner can write a million times without a message.

## In code
This is a simulation of the MESI states, without real threads. First it replays the table above. Then 4 cores do 1,000 increments each, strictly in turns. An increment is one read and one write. Taking turns after each increment is the worst case.

```python
class Line:
    def __init__(self, cores):
        self.state, self.requests = ["I"] * cores, 0

    def read(self, core):
        if self.state[core] != "I":
            return                              # a hit in any other state
        self.requests += 1
        others = any(s != "I" for s in self.state)
        self.state = ["I" if s == "I" else "S" for s in self.state]
        self.state[core] = "S" if others else "E"

    def write(self, core):
        if self.state[core] in "SI":            # not the only owner: ask the others
            self.requests += 1
            self.state = ["I"] * len(self.state)
        self.state[core] = "M"                  # from E or M this needs no message

def count(lines, increment):
    for _ in range(1000):
        for core in range(4):
            line = lines[core % len(lines)]
            line.read(core)
            if increment:
                line.write(core)
    return sum(line.requests for line in lines)

x = Line(3)
for step in ["0r", "1r", "0w", "0w", "2w", "1r"]:
    (x.read if step[1] == "r" else x.write)(int(step[0]))
    print(step, " ".join(x.state))
print("requests:", x.requests)
print("one shared counter:", count([Line(4)], True))
print("one counter per core:", count([Line(4) for _ in range(4)], True))
print("all cores only read:", count([Line(4)], False))
```

```java
import java.util.*;

public class Main {
    static class Line {
        final char[] state;
        int requests;
        Line(int cores) { state = new char[cores]; Arrays.fill(state, 'I'); }

        void read(int core) {
            if (state[core] != 'I') return;               // a hit in any other state
            requests++;
            boolean others = false;
            for (int i = 0; i < state.length; i++)
                if (state[i] != 'I') { others = true; state[i] = 'S'; }
            state[core] = others ? 'S' : 'E';
        }
        void write(int core) {
            if (state[core] == 'S' || state[core] == 'I') {   // not the only owner: ask the others
                requests++;
                Arrays.fill(state, 'I');
            }
            state[core] = 'M';                            // from E or M this needs no message
        }
    }

    static int count(int lineCount, boolean increment) {
        var lines = new Line[lineCount];
        for (int i = 0; i < lineCount; i++) lines[i] = new Line(4);
        for (int round = 0; round < 1000; round++)
            for (int core = 0; core < 4; core++) {
                Line line = lines[core % lineCount];
                line.read(core);
                if (increment) line.write(core);
            }
        return Arrays.stream(lines).mapToInt(l -> l.requests).sum();
    }

    public static void main(String[] args) {
        var x = new Line(3);
        for (String step : List.of("0r", "1r", "0w", "0w", "2w", "1r")) {
            int core = step.charAt(0) - '0';
            if (step.charAt(1) == 'r') x.read(core); else x.write(core);
            System.out.println(step + " " + String.join(" ", new String(x.state).split("")));
        }
        System.out.println("requests: " + x.requests);
        System.out.println("one shared counter: " + count(1, true));
        System.out.println("one counter per core: " + count(4, true));
        System.out.println("all cores only read: " + count(1, false));
    }
}
```

```cpp
#include <iostream>
#include <string>
#include <vector>

struct Line {
    std::string state;                                    // one letter per core
    int requests = 0;
    explicit Line(size_t cores) : state(cores, 'I') {}

    void read(size_t core) {
        if (state[core] != 'I') return;                   // a hit in any other state
        requests++;
        bool others = false;
        for (char& s : state)
            if (s != 'I') { others = true; s = 'S'; }
        state[core] = others ? 'S' : 'E';
    }
    void write(size_t core) {
        if (state[core] == 'S' || state[core] == 'I') {   // not the only owner: ask the others
            requests++;
            state.assign(state.size(), 'I');
        }
        state[core] = 'M';                                // from E or M this needs no message
    }
};

int count(size_t line_count, bool increment) {
    std::vector<Line> lines(line_count, Line(4));
    for (int round = 0; round < 1000; round++)
        for (size_t core = 0; core < 4; core++) {
            Line& line = lines[core % line_count];
            line.read(core);
            if (increment) line.write(core);
        }
    int sum = 0;
    for (auto& line : lines) sum += line.requests;
    return sum;
}

int main() {
    Line x(3);
    for (std::string step : {"0r", "1r", "0w", "0w", "2w", "1r"}) {
        size_t core = static_cast<size_t>(step[0] - '0');
        if (step[1] == 'r') x.read(core); else x.write(core);
        std::cout << step << " " << x.state[0] << " " << x.state[1] << " " << x.state[2] << "\n";
    }
    std::cout << "requests: " << x.requests << "\n"
              << "one shared counter: " << count(1, true) << "\n"
              << "one counter per core: " << count(4, true) << "\n"
              << "all cores only read: " << count(1, false) << "\n";
}
```

```go
package main

import "fmt"

var nobody = [4]byte{'I', 'I', 'I', 'I'}
type Line struct {
	state    [4]byte // one letter per core
	requests int
}

func (l *Line) read(core int) {
	if l.state[core] != 'I' {
		return // a hit in any other state
	}
	l.requests++
	mine := byte('E')
	for i, s := range l.state {
		if s != 'I' {
			l.state[i], mine = 'S', 'S'
		}
	}
	l.state[core] = mine
}

func (l *Line) write(core int) {
	if s := l.state[core]; s == 'S' || s == 'I' { // not the only owner: ask the others
		l.requests++
		l.state = nobody
	}
	l.state[core] = 'M' // from E or M this needs no message
}

func count(lineCount int, increment bool) int {
	lines := [4]Line{{state: nobody}, {state: nobody}, {state: nobody}, {state: nobody}}
	for i := range 4000 {
		core, line := i%4, &lines[i%4%lineCount]
		line.read(core)
		if increment {
			line.write(core)
		}
	}
	return lines[0].requests + lines[1].requests + lines[2].requests + lines[3].requests
}

func main() {
	x := Line{state: nobody}
	for _, step := range []string{"0r", "1r", "0w", "0w", "2w", "1r"} {
		core := int(step[0] - '0')
		map[byte]func(int){'r': x.read, 'w': x.write}[step[1]](core)
		fmt.Printf("%s %c %c %c\n", step, x.state[0], x.state[1], x.state[2])
	}
	fmt.Printf("requests: %d\none shared counter: %d\n", x.requests, count(1, true))
	fmt.Printf("one counter per core: %d\n", count(4, true))
	fmt.Printf("all cores only read: %d\n", count(1, false))
}
```

```js
class Line {
  constructor(cores) { this.state = Array(cores).fill('I'); this.requests = 0; }

  read(core) {
    if (this.state[core] !== 'I') return;             // a hit in any other state
    this.requests++;
    const others = this.state.some(s => s !== 'I');
    this.state = this.state.map(s => (s === 'I' ? 'I' : 'S'));
    this.state[core] = others ? 'S' : 'E';
  }
  write(core) {
    if ('SI'.includes(this.state[core])) {            // not the only owner: ask the others
      this.requests++;
      this.state.fill('I');
    }
    this.state[core] = 'M';                           // from E or M this needs no message
  }
}

function count(lineCount, increment) {
  const lines = Array.from({ length: lineCount }, () => new Line(4));
  for (let round = 0; round < 1000; round++) {
    for (let core = 0; core < 4; core++) {
      const line = lines[core % lineCount];
      line.read(core);
      if (increment) line.write(core);
    }
  }
  return lines.reduce((sum, line) => sum + line.requests, 0);
}

const x = new Line(3);
for (const step of ['0r', '1r', '0w', '0w', '2w', '1r']) {
  const core = Number(step[0]);
  if (step[1] === 'r') x.read(core); else x.write(core);
  console.log(step, x.state.join(' '));
}
console.log('requests:', x.requests);
console.log('one shared counter:', count(1, true));
console.log('one counter per core:', count(4, true));
console.log('all cores only read:', count(1, false));
```

```output
0r E I I
1r S S I
0w M I I
0w M I I
2w I I M
1r I S S
requests: 5
one shared counter: 7999
one counter per core: 4
all cores only read: 4
```

The same 4,000 increments need 7,999 requests with one shared line and 4 with one line per core.

**What differs between the languages.** The protocol is the same for all, because it is in the hardware. The tools differ. Java has `LongAdder`, which spreads a busy counter over several lines. C++ and Go have atomics, but you must split and pad the counter yourself. In CPython with the [[gil]], threads mostly run one at a time, so this effect is small. Node's worker threads share memory only through a `SharedArrayBuffer`.

## What goes wrong
- **One counter for all threads.** An atomic counter does not get faster with more cores. The line moves from core to core, and each move costs roughly 20 to 100 ns on one chip. Use one counter per thread and add them up when you read. See [[sharded-counter]].
- **Hidden writes.** Copying a C++ `shared_ptr` changes its reference count. If all requests copy the same one, all cores fight for that line, although the data never changes. Pass a plain reference.
- **Neighbours in one line.** Two threads write to different variables that share a line. The protocol sees only one line. This is [[false-sharing]].
- **A waiting loop that writes.** A simple spinlock tries an atomic exchange again and again. Each try takes the line away from the others, also from the owner of the lock. Read in the loop, and try the exchange only when the lock looks free.

On Linux, `perf c2c` shows which lines move between cores.

## One level deeper
**Real chips use more states.** AMD describes **MOESI** for its 64-bit processors: with the extra state O (Owned), a core can share a changed line without writing it to memory first. Intel has used **MESIF** in systems with several sockets: one of the sharers, in state F (Forward), answers new readers.

**Coherent does not mean atomic.** `x++` is a read, an addition and a write. Two cores can both read 5 and both write 6. The caches agree on 6 at every moment, and still one increment is lost. An atomic instruction solves this: the core gets the line in state M and does not give it away until the whole step is done. That needs one request, not two as in the simulation.

**Coherent does not mean ordered.** The promise is about one address. A write first waits in the **store buffer** of its core, where the others cannot see it. So writes and reads of *different* addresses can appear in another order. For that you need barriers, see [[memory-ordering]].

**A common myth:** "`volatile` in Java makes the thread read from main memory." It does not. The value can come from the cache, because the caches are coherent anyway. `volatile` stops the compiler from keeping the value in a register, and it adds the needed ordering.

**Not everything is coherent.** On many ARM processors, the instruction cache does not see new code by itself. A [[jit]] compiler must first push the new code out of the data cache, and then invalidate the old lines in the instruction cache.

## Check yourself
? What is the difference between the states E and S?
! In both, the copy is equal to memory. In E, nobody else has it, so the core may write without asking. In S, others may have a copy, so the core must first make them drop it.

? Why is a table that is only read cheap for 64 cores, while one counter is expensive?
! The table lines are in state S in all caches, and every read is a local hit. Each write to the counter needs the only valid copy, so its line moves from core to core, and the cores wait for each other.

? If caches are coherent, why do we still need a [[mutex]] or atomics?
! Coherence works for single reads and writes of one address. It does not join several steps into one, so another core can come in between. And it does not promise an order between different addresses.

? A service with a global request counter handles 8 cores well. On 64 cores, throughput is hardly better, and there is no lock in the code. What do you check?
! Lines that all threads write: counters, reference counts, "last used" fields. Use `perf c2c` to find them. Give each thread its own copy on its own line, and combine the copies only when somebody reads the total.
