short: Small tables that count huge streams approximately. A count-min sketch estimates how often a key came, HyperLogLog estimates how many different keys came, both in a few kilobytes.
lessons: caching/6, case-studies/22, system-design/17
---
## In plain words
You want to know which songs are popular at a festival, but you have only one sheet of paper with 26 boxes. For each song you add a mark in the box for its first letter. Two songs can share a box, so a box can show too much, never too little. Now use three sheets, each with a different rule: first letter, last letter, length of the title. A song shares its box with other songs on each sheet, but seldom on all three. So the smallest of its three numbers is the best guess.

This is a **count-min sketch**: several rows of counters, a hash function per row, and the minimum as the answer. A **sketch** is a small summary of a stream that answers one kind of question with a known error.

## Why it exists
"How often did each IP address call us today?" The exact way is a [[hash-table]] from key to count. Its size grows with the number of *different* keys. With 100 million keys and about 50 bytes each, that is 5 GB, and each server needs its own.

Often nobody needs exact numbers. You want the few keys that are very frequent, and 1,000,000 or 1,000,700 leads to the same decision. If you accept a small error, the memory no longer depends on the number of keys.

A [[bloom-filter]] is related, but its bits can only say "seen". Here each bit becomes a counter.

## How it works
The table has `d` rows and `w` counters per row. Each row has its own [[hash-function]], which turns a key into one column.

1. **Add a key**: in each row, add 1 to the counter in the key's column.
2. **Ask for a key**: read the same d counters and take the **smallest**.

```graph
node Key 0 1 user
node Row 1 1 0 store
node Row 2 1 1 store
node Row 3 1 2 store
node Smallest 2 1
Key -> Row 1: hash 1
Key -> Row 2: hash 2
Key -> Row 3: hash 3
Row 1 --> Smallest
Row 2 --> Smallest
Row 3 --> Smallest
```

Why the smallest? Each counter holds the true count of the key plus the counts of all keys that share the column. The extra part is never negative. So the lowest counter has the least dirt.

### How large
Let N be the sum of all counts. In one row the other keys spread over w columns, so the average extra is at most N / w. An extra of more than e (2.718) times the average can happen in at most 1 of e rows, because otherwise the average would be higher. All d rows must be that bad at once, and the chance of this is at most (1/e)^d. Two formulas follow:

```
w = e / error           error 0.01  -> 272 columns
d = ln(1 / risk)        risk  0.01  -> 5 rows
```

The promise: the estimate is at most `error x N` too high, except with a probability of `risk`. Here that is 5 x 272 = 1,360 counters, or 5,440 bytes with 4 bytes each, for any number of keys.

### HyperLogLog: how many different keys
Another question needs another sketch. "How many *different* visitors?" cannot be answered by adding, because a visitor may come twice.

**HyperLogLog** uses a property of random numbers. Of all hashes, one half starts with 1, a quarter with 01, an eighth with 001. If the longest start you have seen is 0000001, you have probably seen about 2^7 = 128 different values. A repeated key has the same hash, so it changes nothing.

One lucky hash would spoil the result, so the first bits of the hash choose one of many **registers**. Each register keeps the largest position of the first 1 in the remaining bits:

| Key | Hash | Register (first 2 bits) | Position of first 1 | Registers 0 to 3 |
|---|---|---|---|---|
| ann | 01 001101 | 1 | 3 | 0, 3, 0, 0 |
| ben | 11 100010 | 3 | 1 | 0, 3, 0, 1 |
| ann again | 01 001101 | 1 | 3 | 0, 3, 0, 1 |
| cleo | 01 010011 | 1 | 2 | 0, 3, 0, 1 |

The estimate is a harmonic mean over all registers, with a correction factor. This kind of average gives little weight to a single very large value. The usual error is about 1.04 / sqrt(registers).

## Worked example
Count-min with 3 rows and 5 columns. The stream has A five times, B three times, C twice, D once, so N = 11. The columns are invented.

| Key | Row 1 | Row 2 | Row 3 |
|---|---|---|---|
| A | 0 | 3 | 1 |
| B | 2 | 3 | 4 |
| C | 0 | 1 | 2 |
| D | 2 | 0 | 4 |

```cells
Column: 0, 1, 2, 3, 4
Row 1: *7, 0, 4, 0, 0
Row 2: 1, 2, 0, *8, 0
Row 3: 0, *5, 2, 0, 4
```

- **A** reads 7, 8 and 5. The smallest is **5**, which is exact.
- **B** reads 4, 8 and 4. The answer is **4**, but the truth is 3. D shares its column in rows 1 and 3.
- **X** was never added. If its columns are 0, 1 and 4, it reads 7, 2 and 4, and the answer is **2**.

## In code
1,000 pages: page 1 has 10,000 views, page 2 has 5,000, page i has 10,000 / i. The sketch has 5 rows of 272 counters. At the end two servers count one half each, and their sketches are added. The rows share one 32-bit hash of the key and mix it with a row number. For many millions of keys start from 64 bits, or two keys with the same hash collide in every row.

```python
W, D, MASK = 272, 5, 0xFFFFFFFF

def mix(h):                                  # spreads every input bit over the whole number
    h = (h ^ h >> 16) * 0x85EBCA6B & MASK
    h = (h ^ h >> 13) * 0xC2B2AE35 & MASK
    return h ^ h >> 16

def column(key, row):                        # another seed for each row
    h = 2166136261
    for byte in key.encode():                # FNV-1a
        h = (h ^ byte) * 16777619 & MASK
    return mix(h ^ mix(row + 1)) % W

class Sketch:
    def __init__(self):
        self.rows = [[0] * W for _ in range(D)]

    def add(self, key, n):
        for r, row in enumerate(self.rows):
            row[column(key, r)] += n

    def count(self, key):
        return min(row[column(key, r)] for r, row in enumerate(self.rows))

    def merge(self, other):
        for mine, theirs in zip(self.rows, other.rows):
            mine[:] = [a + b for a, b in zip(mine, theirs)]

both, a, b = Sketch(), Sketch(), Sketch()
views = {i: 10_000 // i for i in range(1, 1001)}
for i, n in views.items():
    both.add(f"page:{i}", n)
    (a if i % 2 else b).add(f"page:{i}", n)

for i in (1, 10, 1000):
    print(f"page {i}: true {views[i]}, estimate {both.count(f'page:{i}')}")
errors = [both.count(f"page:{i}") - n for i, n in views.items()]
limit = sum(views.values()) // 100
print(f"total {sum(views.values())}, promised error {limit}, largest error {max(errors)}")
print("too low:", sum(e < 0 for e in errors))
a.merge(b)
print("merged sketch is the same:", "yes" if a.rows == both.rows else "no")
```

```java
import java.util.Arrays;

public class Main {
    static final int W = 272, D = 5;

    static int mix(int h) {                  // spreads every input bit over the whole number
        h = (h ^ h >>> 16) * 0x85EBCA6B;
        h = (h ^ h >>> 13) * 0xC2B2AE35;
        return h ^ h >>> 16;
    }
    static int column(String key, int row) { // another seed for each row
        int h = (int) 2166136261L;
        for (int i = 0; i < key.length(); i++) h = (h ^ key.charAt(i)) * 16777619;  // FNV-1a, ASCII
        return Integer.remainderUnsigned(mix(h ^ mix(row + 1)), W);
    }

    static class Sketch {
        final long[][] rows = new long[D][W];

        void add(String key, long n) { for (int r = 0; r < D; r++) rows[r][column(key, r)] += n; }

        long count(String key) {
            long least = Long.MAX_VALUE;
            for (int r = 0; r < D; r++) least = Math.min(least, rows[r][column(key, r)]);
            return least;
        }
        void merge(Sketch o) {
            for (int r = 0; r < D; r++) for (int c = 0; c < W; c++) rows[r][c] += o.rows[r][c];
        }
    }

    public static void main(String[] args) {
        Sketch both = new Sketch(), a = new Sketch(), b = new Sketch();
        long total = 0, largest = 0, low = 0;
        for (int i = 1; i <= 1000; i++) {
            both.add("page:" + i, 10_000 / i);
            (i % 2 == 1 ? a : b).add("page:" + i, 10_000 / i);
            total += 10_000 / i;
        }
        for (int i : new int[] {1, 10, 1000})
            System.out.println("page " + i + ": true " + 10_000 / i + ", estimate "
                + both.count("page:" + i));
        for (int i = 1; i <= 1000; i++) {
            long error = both.count("page:" + i) - 10_000 / i;
            largest = Math.max(largest, error);
            if (error < 0) low++;
        }
        System.out.println("total " + total + ", promised error " + total / 100
            + ", largest error " + largest);
        System.out.println("too low: " + low);
        a.merge(b);
        System.out.println("merged sketch is the same: "
            + (Arrays.deepEquals(a.rows, both.rows) ? "yes" : "no"));
    }
}
```

```cpp
#include <algorithm>
#include <array>
#include <cstdint>
#include <iostream>
#include <string>
using u32 = std::uint32_t;
using i64 = std::int64_t;                    // long has only 32 bits on Windows
constexpr int W = 272, D = 5;

u32 mix(u32 h) {                             // spreads every input bit over the whole number
    h = (h ^ h >> 16) * 0x85EBCA6Bu;
    h = (h ^ h >> 13) * 0xC2B2AE35u;
    return h ^ h >> 16;
}
u32 column(const std::string& key, int row) {    // another seed for each row
    u32 h = 2166136261u;
    for (unsigned char c : key) h = (h ^ c) * 16777619u;      // FNV-1a
    return mix(h ^ mix(row + 1)) % W;
}

struct Sketch {
    std::array<std::array<i64, W>, D> rows{};

    void add(const std::string& key, i64 n) {
        for (int r = 0; r < D; r++) rows[r][column(key, r)] += n;
    }
    i64 count(const std::string& key) const {
        i64 least = rows[0][column(key, 0)];
        for (int r = 1; r < D; r++) least = std::min(least, rows[r][column(key, r)]);
        return least;
    }
    void merge(const Sketch& o) {
        for (int r = 0; r < D; r++) for (int c = 0; c < W; c++) rows[r][c] += o.rows[r][c];
    }
};

int main() {
    Sketch both, a, b;
    i64 total = 0, largest = 0, low = 0;
    auto name = [](int i) { return "page:" + std::to_string(i); };
    for (int i = 1; i <= 1000; i++) {
        both.add(name(i), 10'000 / i);
        (i % 2 ? a : b).add(name(i), 10'000 / i);
        total += 10'000 / i;
    }
    for (int i : {1, 10, 1000})
        std::cout << "page " << i << ": true " << 10'000 / i << ", estimate "
                  << both.count(name(i)) << "\n";
    for (int i = 1; i <= 1000; i++) {
        largest = std::max(largest, both.count(name(i)) - 10'000 / i);
        low += both.count(name(i)) < 10'000 / i;
    }
    a.merge(b);
    std::cout << "total " << total << ", promised error " << total / 100 << ", largest error "
              << largest << "\ntoo low: " << low << "\nmerged sketch is the same: "
              << (a.rows == both.rows ? "yes" : "no") << "\n";
}
```

```go
package main

import (
	"fmt"
	"hash/fnv"
)

const W, D = 272, 5

type Sketch [D][W]int

func mix(h uint32) uint32 { // spreads every input bit over the whole number
	h = (h ^ h>>16) * 0x85EBCA6B
	h = (h ^ h>>13) * 0xC2B2AE35
	return h ^ h>>16
}

func column(page, row int) uint32 { // another seed for each row
	f := fnv.New32a()
	fmt.Fprint(f, "page:", page)
	return mix(f.Sum32()^mix(uint32(row+1))) % W
}

func (s *Sketch) Add(page, n int) {
	for r := range s {
		s[r][column(page, r)] += n
	}
}

func (s *Sketch) Count(page int) int {
	least := s[0][column(page, 0)]
	for r := range s {
		least = min(least, s[r][column(page, r)])
	}
	return least
}

func main() {
	var both, merged Sketch
	var half [2]Sketch
	total, largest, low := 0, 0, 0
	for i := 1; i <= 1000; i++ {
		both.Add(i, 10_000/i)
		half[i%2].Add(i, 10_000/i)
		total += 10_000 / i
	}
	for _, i := range []int{1, 10, 1000} {
		fmt.Printf("page %d: true %d, estimate %d\n", i, 10_000/i, both.Count(i))
	}
	for i := 1; i <= 1000; i++ {
		largest = max(largest, both.Count(i)-10_000/i)
		if both.Count(i) < 10_000/i {
			low++
		}
	}
	fmt.Printf("total %d, promised error %d, largest error %d\n", total, total/100, largest)
	fmt.Println("too low:", low)
	for i := range D * W {
		merged[i/W][i%W] = half[0][i/W][i%W] + half[1][i/W][i%W]
	}
	same := map[bool]string{true: "yes", false: "no"}[merged == both]
	fmt.Println("merged sketch is the same:", same)
}
```

```js
const W = 272, D = 5;

function mix(h) { // spreads every input bit over the whole number
  h = Math.imul(h ^ h >>> 16, 0x85EBCA6B);
  h = Math.imul(h ^ h >>> 13, 0xC2B2AE35);
  return (h ^ h >>> 16) >>> 0;
}
function column(key, row) { // another seed for each row
  let h = 2166136261;
  for (const byte of Buffer.from(key)) h = Math.imul(h ^ byte, 16777619); // FNV-1a
  return mix(h ^ mix(row + 1)) % W;
}

class Sketch {
  rows = Array.from({ length: D }, () => new Uint32Array(W));

  add(key, n) { this.rows.forEach((row, r) => { row[column(key, r)] += n; }); }
  count(key) { return Math.min(...this.rows.map((row, r) => row[column(key, r)])); }
  merge(other) {
    this.rows.forEach((row, r) => other.rows[r].forEach((n, c) => { row[c] += n; }));
  }
}

const both = new Sketch(), a = new Sketch(), b = new Sketch();
const views = Array.from({ length: 1000 }, (_, i) => Math.floor(10_000 / (i + 1)));
views.forEach((n, i) => {
  both.add(`page:${i + 1}`, n);
  (i % 2 ? b : a).add(`page:${i + 1}`, n);
});

for (const i of [1, 10, 1000]) {
  console.log(`page ${i}: true ${views[i - 1]}, estimate ${both.count(`page:${i}`)}`);
}
const errors = views.map((n, i) => both.count(`page:${i + 1}`) - n);
const total = views.reduce((s, n) => s + n);
console.log(`total ${total}, promised error ${Math.floor(total / 100)}, `
  + `largest error ${Math.max(...errors)}`);
console.log('too low:', errors.filter(e => e < 0).length);
a.merge(b);
const same = a.rows.every((row, r) => row.every((n, c) => n === both.rows[r][c]));
console.log('merged sketch is the same:', same ? 'yes' : 'no');
```

```output
page 1: true 10000, estimate 10022
page 10: true 1000, estimate 1025
page 1000: true 10, estimate 24
total 74380, promised error 743, largest error 187
too low: 0
merged sketch is the same: yes
```

Page 1 is wrong by 0.2%, but page 1000 by 140%.

**What differs between the languages.** Counters can overflow. `Uint32Array` in JavaScript starts again at 0 after 4,294,967,295 without an error, and the estimate is suddenly too low. `long` in C++ has 32 bits on Windows and 64 on Linux, so the program uses `std::int64_t`. Python has no limit, but its lists need far more than 4 bytes per counter.

## What goes wrong
- **Used for rare keys.** The error is a part of the *total* N, not of the key's own count. With N = 100 million and an error of 0.1%, a key that came 5 times may read 100,000. Trust only keys that are far above `error x N`.
- **It cannot list the keys.** The table holds numbers, no names. To get "the top 10", keep a small [[heap-structure|heap]] of candidates next to it: after each add, ask for the estimate and keep the key if it is large enough.
- **It runs for ever.** N grows, and with it the error. Old popularity also never fades. Use one sketch per hour, or halve all counters from time to time.
- **Unique visitors are added up.** 1,000 on Monday and 1,000 on Tuesday are not 2,000 different people. Merge the two HyperLogLogs and ask the merged one.
- **Used for money.** An advertiser pays per click, so an estimate that is always too high is not acceptable. Count exactly.

| Question | Sketch | Merge by |
|---|---|---|
| Was it seen? | [[bloom-filter]] | OR |
| How often did it come? | Count-min sketch | Adding |
| How many different ones? | HyperLogLog | Larger register |

## One level deeper
**Redis** has both. HyperLogLog (`PFADD`, `PFCOUNT`, `PFMERGE`) uses 16,384 registers of 6 bits, which is 12 KB, and a standard error of 0.81%. The count-min commands, such as `CMS.INITBYPROB clicks 0.001 0.01`, are built in since Redis 8. Before that they needed the RedisBloom module. Redis uses other formulas: 2 / error columns and log2(1 / risk) rows. So this command gives 2,000 x 7 counters, where ours would give 2,719 x 5. Both keep the promise.

**Caches** use a tiny count-min sketch to decide what may enter. Caffeine has 4-bit counters, so the largest count is 15. That is enough, because the cache only compares two keys. After a number of adds, about ten times the cache size, all counters are halved. So the sketch forgets, and old favourites leave. See [[lru]].

**Smaller error.** With *conservative update* you raise only those counters that are below the new estimate. The price: added tables are still never too low, but no longer equal the sketch of the whole stream, and you cannot subtract.

**Merging is the real strength.** Each server keeps its own few kilobytes and sends them once a minute. Adding the tables gives exactly the sketch of the whole stream, as the program shows. Size and hash seeds must be equal everywhere. So sketches fit well to [[stream-processing]] and to finding a [[hot-key]].

## Check yourself
? Why does the answer take the smallest counter and not the average?
! Every counter is the true count plus something from other keys. As long as you only add, none is too low. So the smallest is the closest to the truth.

? What happens if you double the number of columns, or the number of rows?
! Twice the columns halve the size of the error. More rows do not make the usual error much smaller, but they make a large error less probable.

? A sketch with an error of 0.1% reports 9,000 calls for an IP address. The total is 10 million calls. Should you block it for passing a limit of 5,000?
! Not from this number alone. The error can be 0.1% of 10 million, so 10,000, and the true count may be near zero. Use more columns or a shorter window, or count the suspicious keys exactly.

? You have one HyperLogLog per day. How do you get the unique visitors of a week?
! Merge the seven by taking the larger value for each register, then estimate once. Adding seven estimates counts some people several times.
