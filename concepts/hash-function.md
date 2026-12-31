short: A hash function turns data of any length into a number of fixed size. The same data always gives the same number. Hash tables, checksums, sharding and signatures are built on it.
lessons: dsa/1, python/5, http-https/8, system-design/8
---
## In plain words
A library with 1,000 shelves has no list of its books. The rule is: add up the values of all letters in the title, and take the last three digits. That is the shelf. Everybody who knows the title gets the same shelf number, without asking anybody. Sometimes two books get the same shelf. Then you look at both.

A **hash function** takes data of any length and returns a number of fixed size, the **hash**. Equal input always gives an equal hash. A good function also spreads different inputs evenly, as if the numbers were random. Two different inputs with the same hash are called a **collision**.

## Why it exists
Many tasks need a short, fixed stand-in for something long or irregular.

- **Find it.** An array is fast if you have an index. A name such as "asha" is not an index. A hash turns it into one. This is the idea of the [[hash-table]].
- **Compare it.** Are two files of 4 GB on two servers the same? Send 32 bytes, not 4 GB.
- **Divide it.** Which of 16 servers stores this user? Every client must give the same answer without talking to the others.

## How it works
### Mixing byte by byte
Most simple functions follow one frame. They keep a **state**, a number of fixed size. For each byte they put the byte into the state and stir.

```flow
start value > put in byte 1, stir > put in byte 2, stir > ... > final stir > hash
```

**FNV-1a** with 32 bits is one of the shortest:

1. Start with 2166136261.
2. For each byte: XOR it into the state, then multiply by 16777619. Keep only the lowest 32 bits. XOR compares two numbers bit by bit and gives 1 where the bits differ.
3. The state after the last byte is the hash.

The multiplication carries each input bit to higher places. That is the stirring.

### What makes it good
- **Deterministic.** Equal input, equal hash.
- **Even.** Every result is about equally likely, also for similar inputs such as `user1` and `user2`.
- **Avalanche.** If one input bit changes, about half of the output bits change.
- **Fast enough** for its job.

### From hash to bucket
A table with 8 places needs a number from 0 to 7. Use `hash % 8`, or `hash & 7`, which gives the same for a power of two. This looks **only at the lowest three bits**. So the low bits must be good too.

### Collisions cannot be avoided
There are endless inputs and only 2³² results of 32 bits. So some inputs must share one. They also come earlier than most people expect. This is the **birthday problem**: with n items there are about n²/2 pairs, and each pair is a chance.

| Size of the hash | Random items for a 50% chance of a collision |
|---|---|
| 32 bits | about 77,000 |
| 64 bits | about 5 billion |
| 128 bits | about 2 × 10¹⁹ |

The rule of thumb is the square root of the number of possible results.

## Worked example
We hash three words with the same letters. The letter values are a = 97, b = 98, c = 99.

**Rule 1: add the letters.** Every word gives 97 + 98 + 99 = 294. The order does not matter, so all three collide.

**Rule 2: multiply by 31 before you add the next letter.** Java uses this rule for `String.hashCode`.

For "abc": 97, then 97 × 31 + 98 = 3,105, then 3,105 × 31 + 99 = **96,354**.

| Word | Rule 1 | Rule 1 mod 8 | Rule 2 | Rule 2 mod 8 |
|---|---|---|---|---|
| abc | 294 | 6 | 96,354 | 2 |
| cab | 294 | 6 | 98,244 | 4 |
| bca | 294 | 6 | 97,344 | 0 |

Now the order counts. But rule 2 is not perfect either. "Aa" gives 65 × 31 + 97 = 2,112, and "BB" gives 66 × 31 + 66 = 2,112. From this one pair you can build as many colliding texts as you want: "AaAa", "AaBB", "BBAa" and "BBBB" all share one hash.

## In code
We put 1,000 similar keys, `user0` to `user999`, into 1,024 buckets with three functions. "Mixed" is FNV-1a plus the final stir of MurmurHash3. "Changed" is the average number of the 32 bits that differ between one key and the next.

```python
MASK = 0xFFFFFFFF                      # Python numbers grow, so cut to 32 bits by hand

def add_letters(key):
    return sum(key.encode())

def fnv1a(key):
    h = 2166136261
    for byte in key.encode():
        h = ((h ^ byte) * 16777619) & MASK
    return h

def mixed(key):
    h = fnv1a(key)
    h = ((h ^ h >> 16) * 0x85EBCA6B) & MASK    # brings high bits down, then up again
    h = ((h ^ h >> 13) * 0xC2B2AE35) & MASK
    return h ^ h >> 16

def report(name, hash_function):
    hashes = [hash_function(f"user{i}") for i in range(1000)]
    buckets = [0] * 1024
    for h in hashes:
        buckets[h & 1023] += 1                 # the same as h % 1024
    used = sum(1 for b in buckets if b > 0)
    changed = sum((a ^ b).bit_count() for a, b in zip(hashes, hashes[1:]))
    print(f"{name}: used={used} longest={max(buckets)} changed={changed / 999:.1f}")

print(f"fnv1a(foobar) = {fnv1a('foobar'):08x}")
print("listen, silent:", add_letters("listen"), add_letters("silent"))
report("add letters", add_letters)
report("fnv1a", fnv1a)
report("mixed", mixed)
```

```java
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.function.ToIntFunction;

public class Main {
    static int addLetters(String key) {
        return key.chars().sum();
    }

    static int fnv1a(String key) {
        int h = 0x811C9DC5;                    // 2166136261. An int simply drops the higher bits
        for (byte b : key.getBytes(StandardCharsets.UTF_8)) h = (h ^ (b & 0xFF)) * 16777619;
        return h;
    }

    static int mixed(String key) {
        int h = fnv1a(key);
        h = (h ^ h >>> 16) * 0x85EBCA6B;       // brings high bits down, then up again
        h = (h ^ h >>> 13) * 0xC2B2AE35;
        return h ^ h >>> 16;
    }

    static void report(String name, ToIntFunction<String> hashFunction) {
        int[] buckets = new int[1024];
        int changed = 0, before = 0;
        for (int i = 0; i < 1000; i++) {
            int h = hashFunction.applyAsInt("user" + i);
            buckets[h & 1023]++;               // h % 1024 could be negative in Java
            if (i > 0) changed += Integer.bitCount(h ^ before);
            before = h;
        }
        long used = Arrays.stream(buckets).filter(b -> b > 0).count();
        int longest = Arrays.stream(buckets).max().getAsInt();
        System.out.printf(Locale.ROOT, "%s: used=%d longest=%d changed=%.1f%n",
            name, used, longest, changed / 999.0);
    }

    public static void main(String[] args) {
        System.out.printf("fnv1a(foobar) = %08x%n", fnv1a("foobar"));
        System.out.println("listen, silent: " + addLetters("listen") + " " + addLetters("silent"));
        report("add letters", Main::addLetters);
        report("fnv1a", Main::fnv1a);
        report("mixed", Main::mixed);
    }
}
```

```cpp
#include <algorithm>
#include <array>
#include <bit>
#include <cstdint>
#include <cstdio>
#include <string>
using u32 = std::uint32_t;                     // unsigned: overflow is defined, bits are dropped

u32 add_letters(const std::string& key) {
    u32 sum = 0;
    for (unsigned char c : key) sum += c;
    return sum;
}

u32 fnv1a(const std::string& key) {
    u32 h = 2166136261u;
    for (unsigned char c : key) h = (h ^ c) * 16777619u;
    return h;
}

u32 mixed(const std::string& key) {
    u32 h = fnv1a(key);
    h = (h ^ (h >> 16)) * 0x85EBCA6Bu;         // brings high bits down, then up again
    h = (h ^ (h >> 13)) * 0xC2B2AE35u;
    return h ^ (h >> 16);
}

void report(const char* name, u32 (*hash_function)(const std::string&)) {
    std::array<int, 1024> buckets{};
    int changed = 0;
    u32 before = 0;
    for (int i = 0; i < 1000; ++i) {
        u32 h = hash_function("user" + std::to_string(i));
        ++buckets[h & 1023];                   // the same as h % 1024
        if (i > 0) changed += std::popcount(h ^ before);
        before = h;
    }
    auto used = 1024 - std::count(buckets.begin(), buckets.end(), 0);
    int longest = *std::max_element(buckets.begin(), buckets.end());
    std::printf("%s: used=%d longest=%d changed=%.1f\n",
                name, static_cast<int>(used), longest, changed / 999.0);
}

int main() {
    std::printf("fnv1a(foobar) = %08x\n", static_cast<unsigned>(fnv1a("foobar")));
    std::printf("listen, silent: %d %d\n", static_cast<int>(add_letters("listen")),
                static_cast<int>(add_letters("silent")));
    report("add letters", add_letters);
    report("fnv1a", fnv1a);
    report("mixed", mixed);
}
```

```go
package main

import (
	"fmt"
	"math/bits"
	"slices"
)

func addLetters(key string) (sum uint32) {
	for _, b := range []byte(key) {
		sum += uint32(b)
	}
	return
}

func fnv1a(key string) uint32 {
	h := uint32(2166136261)
	for _, b := range []byte(key) {
		h = (h ^ uint32(b)) * 16777619 // a uint32 simply drops the higher bits
	}
	return h
}

func mixed(key string) uint32 {
	h := fnv1a(key)
	h = (h ^ h>>16) * 0x85EBCA6B // brings high bits down, then up again
	h = (h ^ h>>13) * 0xC2B2AE35
	return h ^ h>>16
}

func report(name string, hashFunction func(string) uint32) {
	buckets := make([]int, 1024)
	used, changed, before := 0, 0, uint32(0)
	for i := range 1000 {
		h := hashFunction(fmt.Sprint("user", i))
		if buckets[h&1023] == 0 { // the same as h % 1024
			used++
		}
		buckets[h&1023]++
		if i > 0 {
			changed += bits.OnesCount32(h ^ before)
		}
		before = h
	}
	fmt.Printf("%s: used=%d longest=%d changed=%.1f\n",
		name, used, slices.Max(buckets), float64(changed)/999)
}

func main() {
	fmt.Printf("fnv1a(foobar) = %08x\n", fnv1a("foobar"))
	fmt.Println("listen, silent:", addLetters("listen"), addLetters("silent"))
	report("add letters", addLetters)
	report("fnv1a", fnv1a)
	report("mixed", mixed)
}
```

```js
const addLetters = (key) => Buffer.from(key).reduce((sum, byte) => sum + byte, 0);

function fnv1a(key) {
  let h = 2166136261;
  // Math.imul multiplies with 32 bits. A normal * would lose the low bits of a large result
  for (const byte of Buffer.from(key)) h = Math.imul(h ^ byte, 16777619);
  return h >>> 0; // read the 32 bits as a number without sign
}

function mixed(key) {
  let h = fnv1a(key);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); // brings high bits down, then up again
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

function bitCount(x) {
  let count = 0;
  for (; x !== 0; x >>>= 1) count += x & 1;
  return count;
}

function report(name, hashFunction) {
  const buckets = new Array(1024).fill(0);
  let changed = 0, before = 0;
  for (let i = 0; i < 1000; i++) {
    const h = hashFunction('user' + i);
    buckets[h & 1023]++; // the same as h % 1024
    if (i > 0) changed += bitCount(h ^ before);
    before = h;
  }
  const used = buckets.filter((b) => b > 0).length;
  const longest = Math.max(...buckets);
  console.log(`${name}: used=${used} longest=${longest} changed=${(changed / 999).toFixed(1)}`);
}

console.log('fnv1a(foobar) =', fnv1a('foobar').toString(16).padStart(8, '0'));
console.log('listen, silent:', addLetters('listen'), addLetters('silent'));
report('add letters', addLetters);
report('fnv1a', fnv1a);
report('mixed', mixed);
```

```output
fnv1a(foobar) = bf9cf968
listen, silent: 655 655
add letters: used=55 longest=70 changed=2.0
fnv1a: used=650 longest=4 changed=10.1
mixed: used=639 longest=5 changed=16.1
```

Adding letters puts 1,000 keys into 55 buckets. Truly random numbers would fill about 638. FNV-1a spreads them well over the buckets, but on average only 10 bits change: the last byte passes through only one multiplication. The final stir raises this to 16, half of the 32 bits.

**What differs between the languages.** The hard part is arithmetic with exactly 32 bits. C++ and Go have unsigned types. Java has the same bits, but may show them as a negative number, so `h % 1024` can be negative. Python needs a mask. JavaScript needs `Math.imul`, because its normal numbers are exact only up to 2⁵³.

## What goes wrong
- **A hash that changes per process.** Python adds a random secret to `hash("text")` at each start, and Go's maps do the same. If you choose a shard (one of several databases that share the data) with it, two processes disagree. Fix: a function with a written standard, such as CRC32 or SHA-256.
- **A hash used as a unique ID.** With 32 bits and 1 million items you get about 116 colliding pairs. Fix: compare the full data after a match, or use at least 128 good bits.
- **SHA-256 for passwords.** It is built to be fast, so guessing is fast too. Fix: a slow function with a salt, a random text per user that makes equal passwords look different. See [[password-hashing]].
- **`hash % servers` for sharding.** From 16 to 17 servers, about 94% of the keys move. Fix: [[consistent-hashing]].
- **CRC32 against an attacker.** It finds random errors on a cable. But anybody can change a file and repair its CRC. Fix: a cryptographic hash, and a secret key if the sender must be proven.

| Choose | When |
|---|---|
| xxHash, MurmurHash3 | Trusted data, speed counts: a [[bloom-filter]], partitions |
| SipHash with a secret | Tables with keys from strangers |
| CRC32 | Random errors in files and packets |
| SHA-256 | Nobody may be able to build a collision: signatures, image digests |
| Argon2id, bcrypt | Passwords |

## One level deeper
**What "cryptographic" adds.** Three things must be practically impossible: find an input for a given hash, find a second input with the same hash as a given one, and find **any** two inputs that collide. **SHA-256** cuts the data into blocks of 64 bytes. Each block runs through 64 rounds that stir a state of eight 32-bit words. Change "abc" to "abd", and 122 of the 256 output bits change:

```cells
abc: ba, 78, 16, bf, 8f, 01, cf, ea, ...
abd: a5, 2d, 15, 9f, 26, 2b, 2c, 6d, ...
```

**Such functions can break.** Researchers built two different texts with the same MD5 in 2004, and two PDF files with the same SHA-1 in 2017. Both are finished for signatures.

**Hash flooding.** If an attacker knows the function, they can send thousands of keys that all fall into one bucket. Then each insert walks through all earlier ones, and the total is O(n²). Python (for text) and Rust therefore use SipHash with a random secret. Java keeps its simple public rule for `String` and makes the bucket itself safer: a long chain becomes a tree.

**A weak hash can be a good choice.** In the C++ libraries of GCC and Clang, the hash of an `int` is the number itself. Microsoft's library mixes the bytes with FNV-1a. The number itself costs nothing and spreads consecutive IDs perfectly. But with 1,024 places and keys that are all multiples of 1,024, everything lands in place 0. So table and function must fit together: Java's `HashMap` mixes the high half into the low half, and GCC's `unordered_map` uses a prime number of buckets.

**SHA-256 with a secret is not simply `sha256(secret + message)`.** From this hash, an attacker can calculate the hash of a longer message without knowing the secret. Use HMAC, which hashes twice.

## Check yourself
? Two inputs have different hashes. What do you know? And if the hashes are equal?
! Different hashes: the inputs are certainly different. Equal hashes: the inputs are probably equal, but it may be a collision. A hash table therefore compares the keys too.

? Why can no hash function avoid all collisions?
! There are more possible inputs than results. If every result is used once, the next input must repeat one.

? A table has 256 places and uses the lowest 8 bits. Your keys are memory addresses, which are all multiples of 16. What happens?
! The lowest 4 bits are always 0. Only 16 of the 256 places are used, and each holds 16 times more keys than planned. Stir the hash first, so that the higher bits reach the low ones.

? When is MD5 still acceptable?
! When nobody has a reason to cheat, for example to notice a broken copy inside your own system. Not for signatures, downloads from strangers or passwords.
