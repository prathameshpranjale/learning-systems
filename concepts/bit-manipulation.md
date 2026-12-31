short: A computer stores every whole number as a row of bits. Bit operations read and change single bits, so one number can hold 32 or 64 yes/no answers, and one instruction can work on all of them.
lessons: dsa/18, linux/0, python/6
---
## In plain words
Think of a row of 8 light switches. Each switch is on or off.

A **bit** is one such switch: 0 or 1. In Java, an `int` is a row of 32 switches, and a `long` is a row of 64. In C++ and Go the width can depend on the platform, so use names such as `uint64_t` and `uint64`. The same row can be read in two ways: as a **number**, where the switches are worth 1, 2, 4, 8 and so on, or as a **set**, where switch 3 says whether element 3 is in the set. **Bit manipulation** means to read and change single switches with the operations AND, OR, XOR, NOT and shift.

## Why it exists
**Space.** Suppose you store 8 permissions per user as 8 `boolean` fields. In most languages each takes a full byte. As bits, all eight fit in one byte. For 100 million users, that is 100 MB in place of 800 MB.

**Speed.** "Does this user have read *and* write?" is one AND and one comparison. The processor handles 64 bits in one instruction, so two sets of 64 elements are intersected in one step.

**Fixed formats.** File modes in Linux, IP addresses and network headers are defined as bits.

## How it works
### Place values
The bits are counted from the right, starting at 0. Bit `i` is worth 2ⁱ.

```cells
Bit: 7, 6, 5, 4, 3, 2, 1, 0
Worth: 128, 64, 32, 16, 8, 4, 2, 1
x = 180: *1, 0, *1, *1, 0, *1, 0, 0
```

128 + 32 + 16 + 4 = 180.

### The operations
| Operation | Result bit is 1 if | Use |
|---|---|---|
| `a & b` (AND) | both are 1 | Keep only the bits of a mask |
| `a \| b` (OR) | at least one is 1 | Switch bits on |
| `a ^ b` (XOR) | they are different | Flip bits, find differences |
| `~a` (NOT) | the bit was 0 | Turn a mask around |
| `a << k` | moved left by k | Multiply by 2ᵏ |
| `a >> k` | moved right by k | Divide by 2ᵏ, rounded down |

A **mask** is a number that you use only to select bits. `1 << i` is the mask with only bit `i`.

- Is bit `i` on? `(x >> i) & 1`
- Switch it on: `x | (1 << i)`
- Switch it off: `x & ~(1 << i)`
- Flip it: `x ^ (1 << i)`

### Negative numbers: two's complement
In 8 bits, there are 256 patterns. In **two's complement**, the top bit is worth **-128** and not +128. All other bits keep their worth. So `11111111` is -128 + 127 = -1, and the range is -128 to 127.

The advantage: the processor adds signed and unsigned numbers with the same circuit. To negate a number, flip all bits and add 1: `-x = ~x + 1`. The reason: `x + ~x` has a 1 in every place, and that pattern is -1. One number has no partner: +128 does not fit in 8 bits, so `-(-128)` gives -128 again.

### Two tricks and why they work
**`x & (x - 1)` removes the lowest 1.** Subtracting 1 turns the lowest 1 into 0 and all zeros to its right into ones. Everything to the left stays. The AND keeps only the left part.

**`x & -x` keeps only the lowest 1.** Flipping turns the zeros at the right end into ones, and the lowest 1 into 0. The `+ 1` then runs through these ones and stops exactly at the lowest 1. To the left, all bits are still flipped, so the AND gives 0 there. The [[fenwick-segment-tree|Fenwick tree]] is built on this trick.

## Worked example
x = 180, in 8 bits:

| Expression | Bits | Value |
|---|---|---|
| `x` | 1011 0100 | 180 |
| `x - 1` | 1011 0011 | 179 |
| `x & (x - 1)` | 1011 0000 | 176, the lowest 1 is gone |
| `~x` | 0100 1011 | |
| `-x`, which is `~x + 1` | 0100 1100 | |
| `x & -x` | 0000 0100 | 4, only the lowest 1 |

**An address and its network.** The address 192.168.37.130 with the prefix `/20` (see [[ip-subnet]]). The first 20 bits name the network. The border runs through the third byte, 37 = 0010 0101. The mask there is 1111 0000 = 240.

- Network: 0010 0101 AND 1111 0000 = 0010 0000 = 32. So the network is 192.168.32.0.
- Last address: switch on all bits outside the mask. 0010 0000 OR 0000 1111 = 47. So it is 192.168.47.255.
- Size: 32 - 20 = 12 free bits, 2¹² = 4,096 addresses.

## In code
Permissions as a set, the network of an address, and counting the 1 bits with `x & (x - 1)`. The loop runs once per 1 bit, not once per position. The last line shows the bits of a negative number in 8 bits.

```python
READ, WRITE, SHARE, ADMIN = 1 << 0, 1 << 1, 1 << 2, 1 << 3
NAMES = ["read", "write", "share", "admin"]

def names(rights):
    return " ".join(n for i, n in enumerate(NAMES) if rights >> i & 1)

def to_number(ip):
    result = 0
    for part in ip.split("."):
        result = result << 8 | int(part)        # make room for 8 bits, then fill them
    return result

def to_text(n):
    return ".".join(str(n >> shift & 255) for shift in (24, 16, 8, 0))

def count_ones(x):
    count = 0
    while x:
        x &= x - 1                              # removes the lowest 1
        count += 1
    return count

rights = READ | WRITE | SHARE
rights &= ~WRITE                                # switch one off
rights ^= ADMIN                                 # flip one
print(f"rights {rights}: {names(rights)}")
needed = READ | WRITE
print("read and write:", "yes" if rights & needed == needed else "no")

ip, prefix = to_number("192.168.37.130"), 20
mask = 0xFFFFFFFF << (32 - prefix) & 0xFFFFFFFF  # Python does not cut at 32 bits by itself
print("address:", ip)
print("network:", to_text(ip & mask))
print("last:", to_text(ip | mask ^ 0xFFFFFFFF))
print("ones in 180:", count_ones(180), "lowest:", 180 & -180)
print("-76 in 8 bits:", format(-76 & 0xFF, "08b"))
```

```java
import java.util.*;

public class Main {
    static final int READ = 1 << 0, WRITE = 1 << 1, SHARE = 1 << 2, ADMIN = 1 << 3;
    static final String[] NAMES = {"read", "write", "share", "admin"};

    static String names(int rights) {
        var out = new StringJoiner(" ");
        for (int i = 0; i < NAMES.length; i++) if ((rights >> i & 1) == 1) out.add(NAMES[i]);
        return out.toString();
    }

    static int toNumber(String ip) {
        int result = 0;
        for (String part : ip.split("\\.")) result = result << 8 | Integer.parseInt(part);
        return result;                                   // may be negative: only the bits count
    }

    static String toText(int n) {
        return (n >>> 24) + "." + (n >> 16 & 255) + "." + (n >> 8 & 255) + "." + (n & 255);
    }

    static int countOnes(int x) {
        int count = 0;
        for (; x != 0; x &= x - 1) count++;              // removes the lowest 1
        return count;
    }

    public static void main(String[] args) {
        int rights = READ | WRITE | SHARE;
        rights &= ~WRITE;                                // switch one off
        rights ^= ADMIN;                                 // flip one
        System.out.println("rights " + rights + ": " + names(rights));
        int needed = READ | WRITE;
        System.out.println("read and write: " + ((rights & needed) == needed ? "yes" : "no"));

        int ip = toNumber("192.168.37.130"), prefix = 20;
        int mask = -1 << (32 - prefix);                  // -1 is 32 ones
        System.out.println("address: " + Integer.toUnsignedString(ip));
        System.out.println("network: " + toText(ip & mask));
        System.out.println("last: " + toText(ip | ~mask));
        System.out.println("ones in 180: " + countOnes(180) + " lowest: " + (180 & -180));
        System.out.println("-76 in 8 bits: " + Integer.toBinaryString(-76 & 0xFF));
    }
}
```

```cpp
#include <bitset>
#include <cstdint>
#include <iostream>
#include <sstream>
#include <string>

enum Right : unsigned { READ = 1u << 0, WRITE = 1u << 1, SHARE = 1u << 2, ADMIN = 1u << 3 };
const std::string NAMES[] = {"read", "write", "share", "admin"};

std::string names(unsigned rights) {
    std::string out;
    for (unsigned i = 0; i < 4; ++i)
        if (rights >> i & 1u) out += (out.empty() ? "" : " ") + NAMES[i];
    return out;
}

uint32_t to_number(const std::string& ip) {
    std::istringstream in(ip);
    uint32_t result = 0;
    for (std::string part; std::getline(in, part, '.');)
        result = result << 8 | static_cast<uint32_t>(std::stoul(part));
    return result;
}

std::string to_text(uint32_t n) {
    return std::to_string(n >> 24) + "." + std::to_string(n >> 16 & 255) + "." +
           std::to_string(n >> 8 & 255) + "." + std::to_string(n & 255);
}

int count_ones(uint32_t x) {
    int count = 0;
    for (; x; x &= x - 1) ++count;                       // removes the lowest 1
    return count;
}

int main() {
    unsigned rights = READ | WRITE | SHARE;
    rights &= ~static_cast<unsigned>(WRITE);             // switch one off
    rights ^= ADMIN;                                     // flip one
    std::cout << "rights " << rights << ": " << names(rights) << "\n";
    const unsigned needed = READ | WRITE;
    std::cout << "read and write: " << ((rights & needed) == needed ? "yes" : "no") << "\n";

    const uint32_t ip = to_number("192.168.37.130"), prefix = 20;
    const uint32_t mask = ~uint32_t{0} << (32 - prefix);  // undefined for prefix 0: shift by 32
    std::cout << "address: " << ip << "\n";
    std::cout << "network: " << to_text(ip & mask) << "\n";
    std::cout << "last: " << to_text(ip | ~mask) << "\n";
    std::cout << "ones in 180: " << count_ones(180) << " lowest: " << (180 & -180) << "\n";
    std::cout << "-76 in 8 bits: " << std::bitset<8>(static_cast<uint8_t>(-76)) << "\n";
}
```

```go
package main

import (
	"fmt"
	"strconv"
	"strings"
)

const (
	Read = 1 << iota // iota counts the lines: 1, 2, 4, 8
	Write
	Share
	Admin
)

func names(rights int) string {
	var out []string
	for i, name := range []string{"read", "write", "share", "admin"} {
		if rights>>i&1 == 1 {
			out = append(out, name)
		}
	}
	return strings.Join(out, " ")
}

func toNumber(ip string) (result uint32) {
	for _, part := range strings.Split(ip, ".") {
		n, _ := strconv.Atoi(part)
		result = result<<8 | uint32(n)
	}
	return result
}

func toText(n uint32) string {
	return fmt.Sprintf("%d.%d.%d.%d", n>>24, n>>16&255, n>>8&255, n&255)
}

func countOnes(x uint32) (count int) {
	for ; x != 0; x &= x - 1 { // removes the lowest 1
		count++
	}
	return count
}

func main() {
	rights := Read | Write | Share
	rights &^= Write // "and not": switch one off
	rights ^= Admin  // flip one
	fmt.Printf("rights %d: %s\n", rights, names(rights))
	answer, needed := "no", Read|Write
	if rights&needed == needed {
		answer = "yes"
	}
	fmt.Println("read and write:", answer)

	ip, prefix := toNumber("192.168.37.130"), 20
	mask := ^uint32(0) << (32 - prefix) // ^ with one operand is NOT
	fmt.Println("address:", ip)
	fmt.Println("network:", toText(ip&mask))
	fmt.Println("last:", toText(ip|^mask))
	fmt.Println("ones in 180:", countOnes(180), "lowest:", 180&-180)
	negative := int8(-76)
	fmt.Printf("-76 in 8 bits: %08b\n", uint8(negative))
}
```

```js
const READ = 1 << 0, WRITE = 1 << 1, SHARE = 1 << 2, ADMIN = 1 << 3;
const NAMES = ['read', 'write', 'share', 'admin'];
const names = rights => NAMES.filter((_, i) => rights >> i & 1).join(' ');

// >>> 0 reads the 32 bits as an unsigned number
const toNumber = ip => ip.split('.').reduce((n, part) => n << 8 | Number(part), 0) >>> 0;
const toText = n => [24, 16, 8, 0].map(shift => n >>> shift & 255).join('.');

function countOnes(x) {
  let count = 0;
  for (; x; x &= x - 1) count++;                 // removes the lowest 1
  return count;
}

let rights = READ | WRITE | SHARE;
rights &= ~WRITE;                                // switch one off
rights ^= ADMIN;                                 // flip one
console.log(`rights ${rights}: ${names(rights)}`);
const needed = READ | WRITE;
console.log('read and write:', (rights & needed) === needed ? 'yes' : 'no');

const ip = toNumber('192.168.37.130'), prefix = 20;
const mask = -1 << (32 - prefix);                // -1 is 32 ones
console.log('address:', ip);
console.log('network:', toText(ip & mask));
console.log('last:', toText(ip | ~mask));
console.log('ones in 180:', countOnes(180), 'lowest:', 180 & -180);
console.log('-76 in 8 bits:', (-76 & 0xff).toString(2));
```

```output
rights 13: read share admin
read and write: no
address: 3232245122
network: 192.168.32.0
last: 192.168.47.255
ones in 180: 4 lowest: 4
-76 in 8 bits: 10110100
```

The last line has the same bits as 180. Only the type says whether the pattern means 180 or -76.

**What differs between the languages.** The width is the main point.

- Python integers have no fixed width, so you cut with `& 0xFFFFFFFF` yourself.
- JavaScript turns both operands into signed 32-bit numbers, so `1 << 31` is negative and `2 ** 32 | 0` is 0. Use `BigInt` for 64 bits.
- Java has no unsigned `int`. It offers `>>>`, which fills with zeros, next to `>>`, which copies the sign.
- Go writes NOT as `^x` and has `&^` to switch bits off.
- C++ and JavaScript read `x & 1 == 0` as `x & (1 == 0)`. Java refuses to compile it. In Python and Go it means what you expect. Write the brackets.

## What goes wrong
- **Shift by the full width.** For the prefix `/0`, the mask needs a shift by 32. In C and C++ this is undefined for a 32-bit type. Java and JavaScript use only the lowest 5 bits, so they shift by 0 and give the wrong mask. Go gives 0, as you want.
- **`1 << 40` for a 64-bit set.** In Java and C++, `1` is a 32-bit number, so the shift happens in 32 bits. Write `1L << 40` or `1ULL << 40`.
- **An endless loop.** In Java, `while (x != 0) x >>= 1` never ends for a negative `x`, because the sign is copied and it stays at -1. Use `>>>`.
- **Test with "not zero".** `(rights & needed) != 0` is true if *any* of the needed rights is there. To require *all*, compare with `== needed`. This mistake is a security hole.
- **Changed positions.** Bit masks in a database have no names. If somebody inserts a new permission in the middle of the list, all stored rights change their meaning. Give each one a fixed number and only add at the end.

| Choose | When |
|---|---|
| Bit mask in one integer | At most 64 fixed flags, tested together |
| Bitmap (an array of words) | A large set of small numbers, such as "users active today" |
| Set or separate columns | Elements have names, change often, or must be searched by an index |

## One level deeper
**Bitmaps.** One bit for each of 100 million user IDs is 12.5 MB. "Active today and yesterday" is an AND over 1.6 million words of 64 bits. Redis offers this with `SETBIT`, `BITCOUNT` and `BITOP`. If only few bits are set, a plain bitmap wastes space. Roaring bitmaps split the numbers into groups of 65,536 and store each group as a short list or as a bitmap, whichever is smaller. A [[bloom-filter]] is a bitmap too, filled by several hash functions.

**The processor helps.** Current x86 processors count the ones of a 64-bit word with a single instruction, `POPCNT`. The library calls are `Integer.bitCount`, `std::popcount` and `bits.OnesCount`. By default, GCC on x86-64 calls a slower helper function in place of it, until you allow the instruction with `-mpopcnt`.

**Bits against a branch.** A [[hash-table]] whose size is a power of two finds the slot with `hash & (size - 1)`. For a hash that is not negative, this equals `hash % size`, but needs no slow division. In Java, `%` with a negative hash can give a negative result, and the AND never does. The price: only the low bits decide. So Java's `HashMap` first mixes the upper half into the lower half with `h ^ (h >>> 16)`.

**The subtle point about XOR.** `x ^ x = 0` and `x ^ 0 = x`, so XOR is its own inverse. RAID 5 uses this: the parity block is the XOR of the data blocks. If one disk dies, the XOR of all others gives its content back. [[erasure-coding|Erasure coding]] is the general form.

## Check yourself
? Why is `x & (x - 1)` equal to 0 exactly for powers of two (and for 0)?
! It removes the lowest 1. A power of two has only one 1, so nothing is left. Every other positive number has at least one more.

? What is -1 in 8 bits, and why?
! `11111111`. The top bit is worth -128 and the other seven add up to 127. Together that is -1.

? A user with only "read" can also delete. The check is `if ((rights & (READ | DELETE)) != 0)`. What is wrong?
! The check asks for any of the two bits. It must ask for both: `(rights & needed) == needed`.

? Your JavaScript code packs an ID and flags into one number. It works for small IDs, and fails when the packed number passes about 2 billion. Why?
! Bit operations in JavaScript convert to signed 32-bit integers. If bit 31 is 1, the result is negative, and all bits from 32 upwards are lost, although a normal number can hold 53 bits exactly. Use `BigInt`, or keep the two values apart.
