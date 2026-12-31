short: A small bit array that answers "surely not in the set" or "maybe in the set". With 10 bits per key, about 1% of the absent keys get a wrong "maybe". All others are answered without a disk read or a query.
lessons: storage-engines/7, caching/8, case-studies/17, case-studies/16
---
## In plain words
A guard stands in front of a huge archive. Walking in and searching takes ten minutes. The guard has a small board with rows of lamps. When a file enters, its name decides which lamps are switched on. When you ask for a file, the guard looks at the lamps of its name. If one is dark, the file was never brought in, and you save the walk. If all are lit, it is probably there, but other files may have lit the same lamps.

A **Bloom filter** is an array of bits plus a few hash functions. It says for a key either **"surely not in the set"** or **"maybe in the set"**. It never misses a key that was added.

## Why it exists
Many programs spend time on looking for things that do not exist. A database asks ten files on disk for a key that is in one of them. A crawler asks for each link "have I seen this URL?".

A [[hash-table]] of all keys in memory would answer exactly. But it must hold the keys. One billion URLs of 60 bytes are 60 GB, before any pointers.

The idea behind the Bloom filter is a trade. You accept a few wrong "maybe" answers. In return you do not store the keys at all, and 10 bits per key are enough, whether a key has 8 bytes or 800. If an exact check follows, a wrong "maybe" costs one useless read, not a wrong result.

## How it works
There are `m` bits, all 0, and `k` [[hash-function|hash functions]]. Each function turns a key into one position from 0 to m - 1.

1. **Add a key**: calculate its k positions and set these bits to 1. A bit that is already 1 stays 1.
2. **Ask for a key**: calculate the same positions. One 0 means "surely not", because adding the key would have set that bit. All 1 means "maybe".

```graph
node Key 0 1 user
node k positions 1 1
node Bit array 2 1 store
node Surely not 3 0
node Maybe 3 2
node Exact check 4 2 store
Key -> k positions: hash
k positions -> Bit array: read k bits
Bit array -> Surely not: one 0
Bit array -> Maybe: all 1
Maybe -> Exact check: disk, database
```

The two kinds of error are not equal. A **false positive** ("maybe" for an absent key) happens. A **false negative** ("surely not" for a key that was added) cannot happen, because bits only go from 0 to 1.

### How large, and how many hashes
Three numbers decide the error: bits per key `m/n`, the number of hashes `k`, and the real number of keys `n`. One hash misses a given bit with a chance of 1 - 1/m. After n keys with k hashes each, the bit is still 0 with a chance of (1 - 1/m)^(kn), which is about e^(-kn/m). A false positive needs k bits that are all 1:

```
error  = (1 - e^(-k x n / m))^k
best k = (m / n) x 0.693
```

Too few hashes: one unlucky bit is enough for an error. Too many: the array fills up with ones. At the best k, half of the bits are 1.

## Worked example
16 bits and 3 hashes. The positions are invented, so that you can follow them with a pencil.

| Key | Positions |
|---|---|
| apple | 3, 8, 13 |
| plum | 8, 11, 14 |

```cells
Position: 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15
After apple: 0, 0, 0, *1, 0, 0, 0, 0, *1, 0, 0, 0, 0, *1, 0, 0
After plum: 0, 0, 0, 1, 0, 0, 0, 0, *1, 0, 0, *1, 0, 1, *1, 0
```

- **fig** has 1, 8, 15. Bit 1 is 0: surely not in the set.
- **pear** has 3, 11, 14. All three are 1: maybe. But nobody added pear. Apple gave the 3, plum gave 11 and 14. This is a false positive.

Five of 16 bits are 1. A random absent key finds three ones with a chance of (5/16)^3, about 3%.

Now a real size. A file has 1 million keys and 10 bits per key: 10 million bits, or 1.25 MB. The best k is 10 x 0.693 = 6.9, so 7. The error is (1 - e^(-0.7))^7, about 0.8%. Of 1,000 questions for absent keys, about 992 need no disk read.

## In code
10,000 keys, 100,000 bits, 7 hashes. The program asks for all stored keys and for 10,000 absent keys. Then it does the same with twice the planned number of keys. The k positions come from only two hash values, `a + i x b`. Both come from one 32-bit hash, which is fine for 20,000 keys. Real filters start from 64 bits or more: with tens of millions of keys, an absent key too often has the same 32-bit hash as a stored one, and then all its positions are equal.

```python
MASK = 0xFFFFFFFF

def mix(h):                                  # spreads every input bit over the whole number
    h = (h ^ h >> 16) * 0x85EBCA6B & MASK
    h = (h ^ h >> 13) * 0xC2B2AE35 & MASK
    return h ^ h >> 16

def fnv(key):                                # FNV-1a: small, and the same in every run
    h = 2166136261
    for byte in key.encode():
        h = (h ^ byte) * 16777619 & MASK
    return h

class Bloom:
    def __init__(self, m, k):
        self.m, self.k, self.bits = m, k, bytearray((m + 7) // 8)

    def places(self, key):
        h = fnv(key)
        a, b = mix(h), mix(h ^ 0x9E3779B9) | 1
        return [(a + i * b) % self.m for i in range(self.k)]

    def add(self, key):
        for p in self.places(key):
            self.bits[p >> 3] |= 1 << (p & 7)

    def maybe(self, key):
        return all(self.bits[p >> 3] >> (p & 7) & 1 for p in self.places(key))

f = Bloom(100_000, 7)
def report(n):
    missed = sum(not f.maybe(f"user:{i}") for i in range(n))
    wrong = sum(f.maybe(f"ghost:{i}") for i in range(10_000))
    ones = sum(x.bit_count() for x in f.bits)
    print(f"{n} keys: {ones} bits set, missed {missed}, wrong maybe {wrong} of 10000")

for i in range(20_000):
    f.add(f"user:{i}")
    if i + 1 in (10_000, 20_000):
        report(i + 1)
```

```java
import java.nio.charset.StandardCharsets;
import java.util.BitSet;

public class Main {
    static final int M = 100_000, K = 7;
    static final BitSet bits = new BitSet(M);

    static int mix(int h) {                  // spreads every input bit over the whole number
        h = (h ^ h >>> 16) * 0x85EBCA6B;
        h = (h ^ h >>> 13) * 0xC2B2AE35;
        return h ^ h >>> 16;
    }
    static int fnv(String key) {             // FNV-1a: small, and the same in every run
        int h = (int) 2166136261L;
        for (byte b : key.getBytes(StandardCharsets.UTF_8)) h = (h ^ (b & 0xFF)) * 16777619;
        return h;
    }
    static int[] places(String key) {
        int h = fnv(key);
        long a = Integer.toUnsignedLong(mix(h));
        long b = Integer.toUnsignedLong(mix(h ^ 0x9E3779B9) | 1);
        int[] p = new int[K];
        for (int i = 0; i < K; i++) p[i] = (int) ((a + i * b) % M);
        return p;
    }
    static void add(String key) { for (int p : places(key)) bits.set(p); }

    static boolean maybe(String key) {
        for (int p : places(key)) if (!bits.get(p)) return false;    // one 0 is enough
        return true;
    }
    static void report(int n) {
        int missed = 0, wrong = 0;
        for (int i = 0; i < n; i++) if (!maybe("user:" + i)) missed++;
        for (int i = 0; i < 10_000; i++) if (maybe("ghost:" + i)) wrong++;
        System.out.println(n + " keys: " + bits.cardinality() + " bits set, missed " + missed
            + ", wrong maybe " + wrong + " of 10000");
    }

    public static void main(String[] args) {
        for (int i = 0; i < 20_000; i++) {
            add("user:" + i);
            if (i + 1 == 10_000 || i + 1 == 20_000) report(i + 1);
        }
    }
}
```

```cpp
#include <cstdint>
#include <iostream>
#include <string>
#include <vector>
using u32 = std::uint32_t;

u32 mix(u32 h) {                             // spreads every input bit over the whole number
    h = (h ^ h >> 16) * 0x85EBCA6Bu;
    h = (h ^ h >> 13) * 0xC2B2AE35u;
    return h ^ h >> 16;
}
u32 fnv(const std::string& key) {            // FNV-1a: small, and the same in every run
    u32 h = 2166136261u;
    for (unsigned char c : key) h = (h ^ c) * 16777619u;
    return h;
}

class Bloom {
    std::vector<bool> bits;                  // one bit per entry
    int k;
    template <class F> bool each(const std::string& key, F f) {
        u32 h = fnv(key);
        std::uint64_t a = mix(h), b = mix(h ^ 0x9E3779B9u) | 1;     // 64 bits: a + i*b may not wrap
        for (int i = 0; i < k; i++) if (!f((a + i * b) % bits.size())) return false;
        return true;
    }
public:
    Bloom(size_t m, int hashes) : bits(m), k(hashes) {}
    void add(const std::string& key) { each(key, [&](size_t p) { return bits[p] = true; }); }
    bool maybe(const std::string& key) { return each(key, [&](size_t p) { return bits[p]; }); }
    int ones() const { int n = 0; for (bool b : bits) n += b; return n; }
};

int main() {
    Bloom f(100'000, 7);
    for (int n = 1; n <= 20'000; n++) {
        f.add("user:" + std::to_string(n - 1));
        if (n != 10'000 && n != 20'000) continue;
        int missed = 0, wrong = 0;
        for (int i = 0; i < n; i++) missed += !f.maybe("user:" + std::to_string(i));
        for (int i = 0; i < 10'000; i++) wrong += f.maybe("ghost:" + std::to_string(i));
        std::cout << n << " keys: " << f.ones() << " bits set, missed " << missed
                  << ", wrong maybe " << wrong << " of 10000\n";
    }
}
```

```go
package main

import (
	"fmt"
	"hash/fnv"
	"math/bits"
)

const m, k = 100_000, 7

var filter [(m + 63) / 64]uint64

func mix(h uint32) uint32 { // spreads every input bit over the whole number
	h = (h ^ h>>16) * 0x85EBCA6B
	h = (h ^ h>>13) * 0xC2B2AE35
	return h ^ h>>16
}

func places(key string) (p [k]uint64) {
	f := fnv.New32a()
	f.Write([]byte(key))
	h := f.Sum32()
	a, b := uint64(mix(h)), uint64(mix(h^0x9E3779B9)|1)
	for i := range p {
		p[i] = (a + uint64(i)*b) % m
	}
	return
}

func maybe(key string) bool {
	for _, p := range places(key) {
		if filter[p/64]>>(p%64)&1 == 0 {
			return false // one 0 is enough
		}
	}
	return true
}

func hits(name string, n int) (count int) {
	for i := range n {
		if maybe(fmt.Sprint(name, i)) {
			count++
		}
	}
	return
}

func main() {
	for n := 1; n <= 20_000; n++ {
		for _, p := range places(fmt.Sprint("user:", n-1)) {
			filter[p/64] |= 1 << (p % 64)
		}
		if n != 10_000 && n != 20_000 {
			continue
		}
		ones := 0
		for _, word := range filter {
			ones += bits.OnesCount64(word)
		}
		fmt.Printf("%d keys: %d bits set, missed %d, wrong maybe %d of 10000\n",
			n, ones, n-hits("user:", n), hits("ghost:", 10_000))
	}
}
```

```js
function mix(h) { // spreads every input bit over the whole number
  h = Math.imul(h ^ h >>> 16, 0x85EBCA6B);
  h = Math.imul(h ^ h >>> 13, 0xC2B2AE35);
  return (h ^ h >>> 16) >>> 0;
}
function fnv(key) { // FNV-1a: small, and the same in every run
  let h = 2166136261;
  for (const byte of Buffer.from(key)) h = Math.imul(h ^ byte, 16777619);
  return h;
}

class Bloom {
  constructor(m, k) { this.m = m; this.k = k; this.bits = new Uint8Array(Math.ceil(m / 8)); }

  places(key) {
    const h = fnv(key), a = mix(h), b = (mix(h ^ 0x9E3779B9) | 1) >>> 0;
    return Array.from({ length: this.k }, (_, i) => (a + i * b) % this.m);
  }
  add(key) { for (const p of this.places(key)) this.bits[p >> 3] |= 1 << (p & 7); }
  maybe(key) { return this.places(key).every(p => this.bits[p >> 3] >> (p & 7) & 1); }
  ones() {
    let n = 0;
    for (let x of this.bits) for (; x; x &= x - 1) n++;
    return n;
  }
}

const f = new Bloom(100_000, 7);
for (let n = 1; n <= 20_000; n++) {
  f.add(`user:${n - 1}`);
  if (n !== 10_000 && n !== 20_000) continue;
  let missed = 0, wrong = 0;
  for (let i = 0; i < n; i++) if (!f.maybe(`user:${i}`)) missed++;
  for (let i = 0; i < 10_000; i++) if (f.maybe(`ghost:${i}`)) wrong++;
  console.log(`${n} keys: ${f.ones()} bits set, missed ${missed}, wrong maybe ${wrong} of 10000`);
}
```

```output
10000 keys: 50317 bits set, missed 0, wrong maybe 77 of 10000
20000 keys: 75335 bits set, missed 0, wrong maybe 1357 of 10000
```

**What differs between the languages.** The multiplication must wrap at 32 bits. C++ and Go do this with unsigned types and Java with `int`. Python needs a mask, and JavaScript needs `Math.imul`, because a normal product loses its low bits above 2^53. Do not use the built-in `hash()` of Python for a filter that you save: for strings it gives other values in each process.

## What goes wrong
- **More keys than planned.** Nothing fails and nothing is logged, but the filter says "maybe" more and more often. At twice the planned number the error grows from 0.8% to about 14%, at four times to 64%. Count the keys and build a larger filter in time.
- **Someone deletes a key by clearing bits.** Other keys use the same bits. They now get "surely not", and the one promise of the filter is broken. Rebuild it, or use a counting or cuckoo filter.
- **The filter is behind the data.** A product is saved, but the filter is updated by a nightly job. Until then customers get "not found" for a product that exists. Add the key to the filter *before* the row becomes visible.
- **"Maybe" is treated as "yes".** A sign-up form says "name is taken" after a "maybe". For about 1 of 100 free names this is false. Always do the exact check after it.

| Choose | When |
|---|---|
| Bloom filter | Many questions for absent keys, and the exact check is slow |
| Cuckoo or counting filter | The same, and keys are also deleted |
| Hash set | The keys fit in memory, or a wrong "maybe" is not acceptable |
| [[count-min-sketch]] | The question is "how often", not "whether" |

## One level deeper
**LSM storage engines** are the best known users. In an [[lsm-tree]] a key can be in many files, and each file has its own filter. The files never change, so the filter is built once with the right size, and the delete problem disappears. In RocksDB you choose the bits per key, and about 10 is usual. Cassandra lets you set the error: `bloom_filter_fp_chance` is 0.01 by default, and 0.1 with leveled compaction, where a read touches fewer files.

**The array is not read as theory says.** Seven random positions in a large array are up to seven [[cache-line|cache line]] misses. RocksDB therefore uses one hash to choose a block of 64 bytes and puts all bits of a key inside it: one miss in place of seven. Some blocks get more keys than others, so the error is a little higher: at 10 bits and 6 positions about 0.95% in place of 0.84%.

**There is a lower limit.** Any such filter needs at least log2(1/error) bits per key, which is 6.6 bits for 1%. A Bloom filter needs 9.6, or 44% more. Ribbon filters in RocksDB need about 7, but cost more CPU time to build.

**Range questions do not work**, because "a key between 40 and 60" has no hash. RocksDB can also store the hash of a key *prefix*, which helps for "all orders of user 42".

**Two filters can be merged.** With the same size and the same hashes, OR the arrays. The result is exactly the filter of both sets together.

## Check yourself
? What does each of the two answers prove?
! "Surely not" is a proof: the key was never added. "Maybe" proves nothing. All its bits are 1, but other keys may have set them.

? Why can a bit not be cleared when a key is deleted?
! Several keys can share the bit. Clearing it would turn another key into "surely not", which is a false negative.

? You use 10 bits per key and 7 hashes. Would 20 hashes make it more exact?
! No, worse. The array would be about 86% ones, and the error would rise to about 5.5%.

? A service was fast for a year. Now the database gets more and more queries for IDs that do not exist, although the filter is running. What do you check?
! The number of keys in the filter against the number it was built for. An overfull filter says "maybe" to nearly everything. If far more than half of the bits are 1, build a larger one.

? Why does a filter help an LSM tree more than a B+ tree?
! In an LSM tree one key can be in any of several files, and most of them do not have it. The filter skips them. A B+ tree has only one path to the key.
