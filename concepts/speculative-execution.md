short: The CPU runs instructions before it knows that they are needed, so that it does not have to wait. A wrong guess is undone, but it leaves traces in the cache, and Spectre reads these traces.
lessons: cpu-memory/16, cpu-memory/0
---
## In plain words
A waiter knows that you order coffee every morning. When he sees you at the door, he starts the machine. If you want coffee, you get it at once. If you want tea, he pours the coffee away. You never see it on your bill. But the machine is still warm, and another guest who touches it knows that somebody made coffee.

**Speculative execution** means that a processor runs instructions on a guess, before it knows whether the program really needs them. It keeps the results if the guess was right and throws them away if it was wrong. **Spectre** is a family of attacks that touch the warm machine.

## Why it exists
A core has many instructions in work at the same time. An `if` stops this stream, because the next instruction depends on a condition that is not calculated yet. If the condition needs a value from main memory, the wait is about 300 cycles.

There are three ways to handle this:

- **Wait.** Simple and safe, but the core does nothing most of the time.
- **Do useful work that does not depend on the `if`.** There is seldom enough of it.
- **Guess and go on.** Branches are very regular, and a good predictor is right far more than 90% of the time. See [[cpu-pipeline]] for how it guesses.

So all fast processors guess. For more than twenty years people believed that a wrong guess costs only time. In January 2018, Spectre and Meltdown showed that it can also cost secrets.

## How it works
### The normal case
1. The core meets a branch. The predictor names a direction.
2. The core saves which registers are valid now, and runs the guessed path. Results wait in an internal list, the **reorder buffer**. Writes to memory wait in the store buffer. No other core sees them.
3. The condition is ready. If the guess was right, the results become final in program order. This step is called **retirement**.
4. If the guess was wrong, the core drops the waiting results and starts again on the right path.

### The hole
Step 4 restores everything that the program can see: registers and memory. It does not restore the cache. A [[cache-line]] that was loaded on the wrong path stays there. A later load of this line is fast, and a program can measure that with a clock. Information that leaks through time, not through a result, uses a **side channel**.

Look at correct code that checks its index:

```c
if (index < length)             /* length is slow to load */
    y = other[table[index] * 64];   /* runs on a guess */
```

```seq
Attacker -> Victim code: 1. many good indexes, the predictor learns "in range"
Attacker -> Cache: 2. push out length and all lines of other
Attacker -> Victim code: 3. one bad index that points to a secret
Victim code -> Cache: guessed path loads line number "secret"
note: the check is done, the guess was wrong, y is thrown away
Attacker -> Cache: 4. time all 256 lines
Cache --> Attacker: only line number "secret" is fast
```

The factor 64 is the size of a line in bytes, so each possible byte value selects its own line of `other`. The attacker must be able to time these lines, for example because `other` lies in memory that both sides share.

The secret itself never leaves the victim. Its value was turned into a **position**, and the position can be measured.

## Worked example
**What guessing wins.** A program has 1,000 branches. Between two branches there are 5 cycles of work. Each condition is known 15 cycles after the branch enters the core.

| | Cycles |
|---|---|
| Always wait | 1,000 × (5 + 15) = 20,000 |
| Guess, 98% right | 1,000 × 5 + 20 wrong × 15 = 5,300 |

Guessing is 3.8 times faster. No manufacturer can simply switch it off.

**What guessing leaks.** `length` is in main memory (300 cycles). The secret byte is in L1 (5 cycles).

```timeline
unit cycles
Bounds check: 0-300 waits for length; 300-320! guess was wrong
Guessed path: 0-20 read; 20-320 load line 75
```

The guessed path needs only a few cycles to read the secret and to send out the second load. The check comes far too late. The core cancels the second load, but the request to memory is already on its way, and the line still arrives in the cache. If the byte is 75 (`K`), line 75 is now in the cache.

The attacker then times 256 lines, one for each possible byte. At most 256 × 300 = 76,800 cycles, which is about 26 µs at 3 GHz. So one byte costs microseconds, not hours.

## In code
This is a simulation, not an attack. The predictor is one counter from 0 to 3, the cache is a set of line numbers, and "warm" replaces the clock. The array has 4 public bytes, and the secret `KEY` lies directly behind them.

```python
MEMORY = [1, 2, 3, 4] + [ord(c) for c in "KEY"]   # 4 public bytes, then the secret
LENGTH = 4

class Cpu:
    def __init__(self):
        self.counter, self.warm = 0, set()        # counter 2 or 3 means: guess "in range"

    def victim(self, index, masked):
        in_range = index < LENGTH                 # real hardware knows this only later
        if self.counter >= 2 or in_range:         # guessed path, or the normal path
            safe = index if in_range or not masked else 0
            self.warm.add(MEMORY[safe])           # the byte selects the line
        self.counter = min(3, self.counter + 1) if in_range else max(0, self.counter - 1)
        return MEMORY[index] if in_range else None    # rollback: no result is visible

def attack(name, train, masked):
    cpu, returned, lines, text = Cpu(), 0, [], ""
    for secret in range(LENGTH, len(MEMORY)):
        if train:
            for good in range(3):
                cpu.victim(good, masked)
        cpu.warm.clear()                          # flush, so that only new lines are warm
        if cpu.victim(secret, masked) is not None:
            returned += 1
        line = next((n for n in range(256) if n in cpu.warm), -1)   # probe all lines
        lines.append("none" if line < 0 else str(line))
        text += chr(line) if line >= 32 else "."
    print(f"{name}: returned {returned}, warm lines {' '.join(lines)}, text {text}")

attack("not trained", False, False)
attack("trained", True, False)
attack("trained, index masked", True, True)
```

```java
import java.util.*;

public class Main {
    static final int[] MEMORY = {1, 2, 3, 4, 'K', 'E', 'Y'};   // 4 public bytes, then the secret
    static final int LENGTH = 4;

    static class Cpu {
        int counter = 0;                                // 2 or 3 means: guess "in range"
        final Set<Integer> warm = new HashSet<>();

        OptionalInt victim(int index, boolean masked) {
            boolean inRange = index < LENGTH;           // real hardware knows this only later
            if (counter >= 2 || inRange) {              // guessed path, or the normal path
                int safe = inRange || !masked ? index : 0;
                warm.add(MEMORY[safe]);                 // the byte selects the line
            }
            counter = inRange ? Math.min(3, counter + 1) : Math.max(0, counter - 1);
            return inRange ? OptionalInt.of(MEMORY[index]) : OptionalInt.empty();  // rollback
        }
    }

    static void attack(String name, boolean train, boolean masked) {
        var cpu = new Cpu();
        int returned = 0;
        var lines = new ArrayList<String>();
        var text = new StringBuilder();
        for (int secret = LENGTH; secret < MEMORY.length; secret++) {
            if (train) for (int good = 0; good < 3; good++) cpu.victim(good, masked);
            cpu.warm.clear();                           // flush, so that only new lines are warm
            if (cpu.victim(secret, masked).isPresent()) returned++;
            int line = -1;
            for (int n = 0; n < 256; n++) if (cpu.warm.contains(n)) line = n;   // probe
            lines.add(line < 0 ? "none" : "" + line);
            text.append(line >= 32 ? (char) line : '.');
        }
        System.out.println(name + ": returned " + returned + ", warm lines "
            + String.join(" ", lines) + ", text " + text);
    }

    public static void main(String[] args) {
        attack("not trained", false, false);
        attack("trained", true, false);
        attack("trained, index masked", true, true);
    }
}
```

```cpp
#include <algorithm>
#include <array>
#include <bitset>
#include <iostream>
#include <optional>
#include <string>

constexpr std::array<int, 7> memory{1, 2, 3, 4, 'K', 'E', 'Y'};   // public bytes, then the secret
constexpr int length = 4;

struct Cpu {
    int counter = 0;                                // 2 or 3 means: guess "in range"
    std::bitset<256> warm;

    std::optional<int> victim(int index, bool masked) {
        bool in_range = index < length;             // real hardware knows this only later
        if (counter >= 2 || in_range) {             // guessed path, or the normal path
            int safe = in_range || !masked ? index : 0;
            warm.set(memory[safe]);                 // the byte selects the line
        }
        counter = in_range ? std::min(3, counter + 1) : std::max(0, counter - 1);
        if (!in_range) return std::nullopt;         // rollback: no result is visible
        return memory[index];
    }
};

void attack(const std::string& name, bool train, bool masked) {
    Cpu cpu;
    int returned = 0;
    std::string lines, text;
    for (int secret = length; secret < static_cast<int>(memory.size()); secret++) {
        if (train) for (int good = 0; good < 3; good++) cpu.victim(good, masked);
        cpu.warm.reset();                           // flush, so that only new lines are warm
        if (cpu.victim(secret, masked)) returned++;
        int line = -1;
        for (int n = 0; n < 256; n++) if (cpu.warm[n]) line = n;   // probe all lines
        lines += " " + (line < 0 ? std::string("none") : std::to_string(line));
        text += line >= 32 ? static_cast<char>(line) : '.';
    }
    std::cout << name << ": returned " << returned << ", warm lines" << lines
              << ", text " << text << "\n";
}

int main() {
    attack("not trained", false, false);
    attack("trained", true, false);
    attack("trained, index masked", true, true);
}
```

```go
package main

import (
	"fmt"
	"slices"
	"strconv"
)

var memory = []int{1, 2, 3, 4, 'K', 'E', 'Y'} // 4 public bytes, then the secret
const length = 4

type CPU struct {
	counter int // 2 or 3 means: guess "in range"
	warm    [256]bool
}

func (c *CPU) victim(index int, masked bool) (int, bool) {
	inRange := index < length // real hardware knows this only later
	if c.counter >= 2 || inRange {
		if masked && !inRange {
			index = 0
		}
		c.warm[memory[index]] = true // the byte selects the line
	}
	if !inRange {
		c.counter = max(0, c.counter-1)
		return 0, false // rollback: no result is visible
	}
	c.counter = min(3, c.counter+1)
	return memory[index], true
}

func attack(name string, train, masked bool) {
	cpu, returned, lines, text := &CPU{}, 0, "", ""
	for secret := length; secret < len(memory); secret++ {
		for good := 0; train && good < 3; good++ {
			cpu.victim(good, masked)
		}
		cpu.warm = [256]bool{} // flush, so that only new lines are warm
		if _, ok := cpu.victim(secret, masked); ok {
			returned++
		}
		number, letter := "none", "."
		if line := slices.Index(cpu.warm[:], true); line >= 0 { // probe all lines
			number = strconv.Itoa(line)
			if line >= 32 {
				letter = string(rune(line))
			}
		}
		lines, text = lines+" "+number, text+letter
	}
	fmt.Printf("%s: returned %d, warm lines%s, text %s\n", name, returned, lines, text)
}

func main() {
	attack("not trained", false, false)
	attack("trained", true, false)
	attack("trained, index masked", true, true)
}
```

```js
const MEMORY = [1, 2, 3, 4, ...Buffer.from('KEY')];   // 4 public bytes, then the secret
const LENGTH = 4;

class Cpu {
  counter = 0;                                  // 2 or 3 means: guess "in range"
  warm = new Set();

  victim(index, masked) {
    const inRange = index < LENGTH;             // real hardware knows this only later
    if (this.counter >= 2 || inRange) {         // guessed path, or the normal path
      const safe = inRange || !masked ? index : 0;
      this.warm.add(MEMORY[safe]);              // the byte selects the line
    }
    this.counter = inRange ? Math.min(3, this.counter + 1) : Math.max(0, this.counter - 1);
    return inRange ? MEMORY[index] : undefined; // rollback: no result is visible
  }
}

function attack(name, train, masked) {
  const cpu = new Cpu(), lines = [];
  let returned = 0, text = '';
  for (let secret = LENGTH; secret < MEMORY.length; secret++) {
    if (train) for (let good = 0; good < 3; good++) cpu.victim(good, masked);
    cpu.warm.clear();                           // flush, so that only new lines are warm
    if (cpu.victim(secret, masked) !== undefined) returned++;
    let line = -1;
    for (let n = 0; n < 256; n++) if (cpu.warm.has(n)) line = n;   // probe all lines
    lines.push(line < 0 ? 'none' : line);
    text += line >= 32 ? String.fromCharCode(line) : '.';
  }
  console.log(`${name}: returned ${returned}, warm lines ${lines.join(' ')}, text ${text}`);
}

attack('not trained', false, false);
attack('trained', true, false);
attack('trained, index masked', true, true);
```

```output
not trained: returned 0, warm lines none none none, text ...
trained: returned 0, warm lines 75 69 89, text KEY
trained, index masked: returned 0, warm lines 1 1 1, text ...
```

**What differs between the languages.** The simulation is the same everywhere, but the real risk is not. Java, Go, Python and JavaScript check each array index, and this check is itself a branch that the CPU can guess wrong. So a memory-safe language does not protect against Spectre. In C++ you can add a barrier by hand. In the other languages you mostly depend on the compiler or the runtime. Go has a build option for it: `-gcflags=all=-spectre=all`. Do not copy the `if` or `? :` that selects index 0 here as a real defence: a compiler may turn it into one more branch. Real masks use arithmetic, as explained below.

## What goes wrong
- **Foreign code runs next to secrets.** A plugin or a customer script in your process may read all memory of that process through a side channel, even inside a language sandbox. Move it to its own [[process]] or its own virtual machine, without keys.
- **Somebody sets `mitigations=off` for speed.** This removes the Linux defences for the whole machine. It is only worth a discussion on machines that never run foreign code.
- **System calls got slower after an update.** The Meltdown defence gives user programs a page table with nearly no kernel pages, so each [[system-call]] switches tables. Make fewer and larger calls.
- **The defence is in the wrong place.** Rounding the clock makes an attack slower, but an attacker can repeat a measurement and take the average. Remove the secret from the reachable memory.

| Name | What is guessed wrong | Main defence |
|---|---|---|
| Spectre variant 1 | The direction of a bounds check | Mask the index, or a barrier (`LFENCE`) |
| Spectre variant 2 | The target of an indirect jump | Retpoline, or hardware rules such as eIBRS |
| Meltdown | Not a branch: the permission check of a load comes too late | Separate page tables (KPTI), fixed in newer chips |

## One level deeper
**Spectre and Meltdown are different bugs.** Meltdown was a mistake in certain chips, mainly from Intel: a user program could use kernel data for a moment before the forbidden load raised its error. A new chip can repair that. Spectre variant 1 uses speculation exactly as designed, and the leaking code is the victim's own, correct code. That is why it has no single fix.

**Masking works because it is not a branch.** The Linux macro `array_index_nospec` calculates a mask with arithmetic: all ones if the index is in range, zero if not. The core predicts branches, but it must really calculate the mask before it can use the address. In the output above, the masked index always becomes 0, so the warm line says nothing about the secret.

**Browsers changed their design.** On desktop computers, Chrome gives each website its own process (site isolation). The precise shared-memory timer built on `SharedArrayBuffer` is available only to pages that isolate themselves with special headers.

**The family grows.** Retbleed (2022) hit older Intel and AMD cores, although retpolines were in use. Downfall (2023) hit several Intel generations, and Inception (2023) hit AMD Zen cores. On Linux, the files in `/sys/devices/system/cpu/vulnerabilities/` show the state of your machine.

The very good answer in an interview: a processor promises correct *results*, and it never promised equal *time*. Every shared structure that remembers something, such as a cache, a predictor or the TLB of [[virtual-memory]], can become a side channel.

## Check yourself
? What does the CPU do when a speculative guess was wrong?
! It drops the results that wait in the reorder buffer and the store buffer, and continues on the right path. Registers and memory look as if nothing happened. The lost time is roughly 15 to 25 cycles.

? What is not undone, and why does that matter?
! Lines that were loaded into the cache stay there. If the address of such a load depended on a secret, the attacker can find the secret by measuring which line is fast.

? Why does the attacker use good indexes first?
! They train the predictor to expect "in range". Without this training, the core would not run the load for the bad index. The first line of the program output shows this case.

? After a kernel update, a small proxy needs 8% more CPU, but a video encoder on the same type of machine does not change. Why?
! The likely cause is a defence that makes each entry into the kernel more expensive. The proxy makes a system call for each small message. The encoder calculates for a long time between two calls. Send more data per call.
