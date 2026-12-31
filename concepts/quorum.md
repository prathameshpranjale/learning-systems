short: A quorum is the number of replicas that must answer before an operation counts as done. If every read group shares at least one replica with every write group, a read can find the newest finished write although some replicas are down.
lessons: distributed-systems/5, system-design/3, case-studies/16
---
## In plain words
Three friends keep the same shopping list, each on their own paper. You change the list by telling two of them. Later you ask any two of them what is on it. However you choose, at least one of the two heard your change. If each line also has a version number, you know which answer is the newer one. The third friend may sleep the whole time.

A **quorum** is the smallest number of replicas that must take part in an operation, chosen so that the groups of two operations always share a member.

## Why it exists
With [[replication]], the same data lives on several machines. There are two simple rules for a write, and both are bad:

- **Wait for all replicas.** Every copy is then fresh, but one dead machine stops all writes. More copies make the system *less* available.
- **Wait for one replica.** Writes are fast and nearly always work, but a reader who asks another replica sees old data. If that one machine burns, the write is gone.

A quorum is the middle way. A write waits for enough replicas, not for all. The reader does a part of the work too: it asks several replicas and compares.

## How it works
Three numbers describe the system:

- **N**: how many replicas hold the item.
- **W**: how many must confirm a write.
- **R**: how many must answer a read.

```graph
node Writer 0 0 user
node Replica 1 v2 1 0 store
node Replica 2 v2 1 1 store
node Replica 3 v1 1 2 store
node Reader 2 2 user
Writer -> Replica 1 v2: write v2
Writer -> Replica 2 v2: write v2
Reader -> Replica 2 v2: finds v2
Reader -> Replica 3 v1: finds v1
```

Here N = 3, W = 2 and R = 2. Replica 2 is in both groups, so the reader sees v2 and v1, and takes v2.

### A write
1. The coordinator, a node or a client library, gives the write a version number, for example a timestamp or 1 more than the highest version that a quorum read finds.
2. It sends the write to **all** N replicas, not only to W of them.
3. After W confirmations it reports success. The others usually get the write a moment later.

### A read
1. The coordinator asks the replicas and waits for R answers.
2. It returns the value with the highest version.
3. It may send this value to a replica that answered with an old one. This is **read repair**.

### Two rules
**W + R > N: a read group meets every write group.** Suppose that they shared no replica. Then W + R different replicas would exist, but there are only N. So at least W + R - N replicas are in both groups.

**W + W > N: two write groups meet each other.** Without this rule, two clients can write at the same moment to separate halves, and both get an OK. With it, one replica sees both writes. It can refuse one, if the protocol lets it.

A **majority**, N / 2 rounded down plus 1, for both W and R satisfies both rules.

## Worked example
Suppose that each replica works 99% of the time, and that failures are independent. How often can a group of three replicas serve a request?

| Must answer | Calculation | Works | Down per year |
|---|---|---|---|
| All 3 | 0.99³ | 97.0299% | about 260 hours |
| 2 of 3 | 0.99³ + 3 × 0.99² × 0.01 | 99.9702% | about 2.6 hours |
| 1 of 3 | 1 - 0.01³ | 99.9999% | about 32 seconds |

The middle row keeps the overlap and is still 100 times better than waiting for all. Real failures are often **not** independent, for example when a whole rack loses power. So put the replicas in different racks or zones.

The quorum also decides the delay. Five replicas answer after 3, 5, 9, 40 and 120 ms. An operation waits for its slowest *needed* answer:

| Needed | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| Delay | 3 ms | 5 ms | 9 ms | 40 ms | 120 ms |

A majority of three ignores the two slow machines. This is a good defence against [[tail-latency]].

## In code
The program does not trust the formula. It builds every possible write group and every possible read group, and counts the pairs that share no replica. Each such pair is a stale read. A group is a number whose bits stand for replicas.

```python
def groups(n, size):
    """All groups of `size` replicas out of n. Bit i is set if replica i takes part."""
    return [g for g in range(1 << n) if g.bit_count() == size]

def check(n, w, r):
    pairs = stale = 0
    for write in groups(n, w):
        for read in groups(n, r):
            pairs += 1
            if write & read == 0:       # no replica in common: the reader misses the write
                stale += 1
    rule = "yes" if w + r > n else "no"
    down = n - max(w, r)                # reads and writes both still work
    print(f"N={n} W={w} R={r}: stale {stale} of {pairs}, W+R>N {rule}, survives {down} down")

for n, w, r in [(3, 1, 1), (3, 2, 1), (3, 2, 2), (5, 2, 2), (5, 3, 2), (5, 3, 3)]:
    check(n, w, r)
```

```java
import java.util.stream.IntStream;

public class Main {
    /** All groups of `size` replicas out of n. Bit i is set if replica i takes part. */
    static int[] groups(int n, int size) {
        return IntStream.range(0, 1 << n).filter(g -> Integer.bitCount(g) == size).toArray();
    }

    static void check(int n, int w, int r) {
        int pairs = 0, stale = 0;
        for (int write : groups(n, w)) {
            for (int read : groups(n, r)) {
                pairs++;
                if ((write & read) == 0) stale++; // none in common: the reader misses the write
            }
        }
        String rule = w + r > n ? "yes" : "no";
        int down = n - Math.max(w, r);            // reads and writes both still work
        System.out.printf("N=%d W=%d R=%d: stale %d of %d, W+R>N %s, survives %d down%n",
                n, w, r, stale, pairs, rule, down);
    }

    public static void main(String[] args) {
        int[][] settings = {{3, 1, 1}, {3, 2, 1}, {3, 2, 2}, {5, 2, 2}, {5, 3, 2}, {5, 3, 3}};
        for (int[] s : settings) check(s[0], s[1], s[2]);
    }
}
```

```cpp
#include <algorithm>
#include <bit>
#include <iostream>
#include <vector>

// All groups of `size` replicas out of n. Bit i is set if replica i takes part.
std::vector<unsigned> groups(int n, int size) {
    std::vector<unsigned> out;
    for (unsigned g = 0; g < (1u << n); g++)
        if (std::popcount(g) == size) out.push_back(g);
    return out;
}

void check(int n, int w, int r) {
    int pairs = 0, stale = 0;
    for (unsigned write : groups(n, w)) {
        for (unsigned read : groups(n, r)) {
            pairs++;
            if ((write & read) == 0) stale++;   // none in common: the reader misses the write
        }
    }
    int down = n - std::max(w, r);              // reads and writes both still work
    std::cout << "N=" << n << " W=" << w << " R=" << r << ": stale " << stale << " of " << pairs
              << ", W+R>N " << (w + r > n ? "yes" : "no") << ", survives " << down << " down\n";
}

int main() {
    int settings[][3] = {{3, 1, 1}, {3, 2, 1}, {3, 2, 2}, {5, 2, 2}, {5, 3, 2}, {5, 3, 3}};
    for (auto& s : settings) check(s[0], s[1], s[2]);
}
```

```go
package main

import (
	"fmt"
	"math/bits"
)

// groups returns all groups of size replicas out of n. Bit i is set if replica i takes part.
func groups(n, size int) []uint {
	var out []uint
	for g := uint(0); g < 1<<n; g++ {
		if bits.OnesCount(g) == size {
			out = append(out, g)
		}
	}
	return out
}

func check(n, w, r int) {
	pairs, stale := 0, 0
	for _, write := range groups(n, w) {
		for _, read := range groups(n, r) {
			pairs++
			if write&read == 0 { // no replica in common: the reader misses the write
				stale++
			}
		}
	}
	rule := "no"
	if w+r > n {
		rule = "yes"
	}
	down := n - max(w, r) // reads and writes both still work
	fmt.Printf("N=%d W=%d R=%d: stale %d of %d, W+R>N %s, survives %d down\n",
		n, w, r, stale, pairs, rule, down)
}

func main() {
	settings := [][3]int{{3, 1, 1}, {3, 2, 1}, {3, 2, 2}, {5, 2, 2}, {5, 3, 2}, {5, 3, 3}}
	for _, s := range settings {
		check(s[0], s[1], s[2])
	}
}
```

```js
function bitCount(g) {
  let count = 0;
  for (; g; g &= g - 1) count++;        // each step removes the lowest set bit
  return count;
}

// All groups of `size` replicas out of n. Bit i is set if replica i takes part.
function groups(n, size) {
  const out = [];
  for (let g = 0; g < 1 << n; g++) if (bitCount(g) === size) out.push(g);
  return out;
}

function check(n, w, r) {
  let pairs = 0, stale = 0;
  for (const write of groups(n, w)) {
    for (const read of groups(n, r)) {
      pairs++;
      if ((write & read) === 0) stale++; // no replica in common: the reader misses the write
    }
  }
  const rule = w + r > n ? 'yes' : 'no';
  const down = n - Math.max(w, r);       // reads and writes both still work
  console.log(`N=${n} W=${w} R=${r}: stale ${stale} of ${pairs}, ` +
    `W+R>N ${rule}, survives ${down} down`);
}

const settings = [[3, 1, 1], [3, 2, 1], [3, 2, 2], [5, 2, 2], [5, 3, 2], [5, 3, 3]];
for (const [n, w, r] of settings) check(n, w, r);
```

```output
N=3 W=1 R=1: stale 6 of 9, W+R>N no, survives 2 down
N=3 W=2 R=1: stale 3 of 9, W+R>N no, survives 1 down
N=3 W=2 R=2: stale 0 of 9, W+R>N yes, survives 1 down
N=5 W=2 R=2: stale 30 of 100, W+R>N no, survives 3 down
N=5 W=3 R=2: stale 10 of 100, W+R>N no, survives 2 down
N=5 W=3 R=3: stale 0 of 100, W+R>N yes, survives 2 down
```

**What differs between the languages.** Java, C++, Go and Python (from 3.10) have a function that counts set bits, and many CPUs have an instruction for it. JavaScript has none, so the loop does it. In C++ and JavaScript, `write & read == 0` without the inner brackets means `write & (read == 0)`, a classic bug. Java reads it the same way, but refuses to compile it. Go and Python bind `&` more tightly.

## What goes wrong
- **Failed is not undone.** W is 2, but only one replica stored the write, so the client gets an error. Nobody removes that one copy. A later read may find it and spread it. Treat the error as "unknown", and retry with an [[idempotency]] key.
- **A sloppy quorum.** Some stores let *other* nodes accept a write when the home replicas cannot be reached. W confirmations then exist, but not on the replicas that readers ask. The overlap is gone.
- **Clocks as versions.** Cassandra compares timestamps. If one [[clocks|clock]] runs ahead, an older write wins, although the groups overlapped perfectly.
- **An even N.** Four replicas need a majority of three and survive one failure, the same as three replicas. You pay for one more machine and gain no safety.

| Choose for N = 3 | When |
|---|---|
| W = 2, R = 2 | The usual choice: one replica may fail, reads find finished writes |
| W = 3, R = 1 | Reads must be very cheap, and writes may stop when a node is down |
| W = 1, R = 1 | Losing or missing a write is acceptable: metrics, view counts |

## One level deeper
**Overlap alone does not give [[linearizability]].** Take N = 3 and W = 2. A write of v2 has reached only replica 1 so far. Reader X asks replicas 1 and 2 and returns v2. *After* that, reader Y asks replicas 2 and 3 and returns v1. Time seems to run backwards. The cure: X must first store v2 on a majority, and only then answer. The textbook algorithm for this is named ABD after its authors. Cassandra's blocking read repair, the default, works in a similar way for quorum reads.

Even then, you only have single reads and writes. "Add 1 to the counter" is a read followed by a write, and another client can come between them. For such operations the replicas must agree on an *order*. That is consensus, for example [[raft]]. Raft uses majorities twice: to elect a leader and to commit an entry.

Quorums need not be majorities. Amazon Aurora keeps six copies in three zones, with W = 4 and R = 3. Both rules hold: 4 + 3 > 6 and 4 + 4 > 6. If a whole zone fails, four copies remain, and writes go on. If one more copy fails, three remain, and the data can still be read and repaired.

## Check yourself
? N is 5 and W is 4. What is the smallest R that always meets the newest finished write?
! R = 2, because 4 + 2 = 6 is more than 5. With R = 1 you could ask exactly the one replica that missed the write.

? Why does the coordinator send a write to all N replicas if it only waits for W?
! It does not know in advance which ones are fast or alive. Sending to all lets the fastest W decide the delay. The others also become fresh without a repair.

? W = 2, R = 2, N = 3. A write returned an error, and one minute later a read shows the new value. Is the store broken?
! No. One replica stored the write, but the second confirmation did not come in time. The error means "not confirmed", not "undone". A read whose group contains that replica finds the value and may copy it to others.

? Two clients read a stock of 1 with a quorum, and both write 0 with a quorum. Two items are sold. Why did the overlap not help?
! The overlap makes sure that each read sees finished writes. It does not make a read and a write one step. You need a conditional write, for example with [[compare-and-swap]] on a version, and the replicas must agree on the order of such writes.
