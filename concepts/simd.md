short: SIMD lets one CPU instruction do the same calculation on many values at once, for example 8 additions instead of 1. Compilers use it for simple loops over arrays, and fast libraries are built on it.
lessons: c-cpp/13, cpu-memory/13, python/15
---
## In plain words
You must put a stamp on 800 letters. With one stamp, you press 800 times. Now somebody gives you a tool that holds eight stamps side by side. You lay out eight letters, press once, and need only 100 presses. The tool has a condition: the letters must lie in a neat row, and all eight must get the same stamp.

**SIMD** means *single instruction, multiple data*: one instruction applies the same operation to several values that lie side by side in one wide register. **Vectorization** is the work of turning a normal loop into such instructions. The compiler can do it, or you can.

## Why it exists
To add two numbers, a core must fetch, decode and schedule an instruction, and then do the addition. The addition itself is the small part. If a loop adds a million pairs, the core repeats all the management a million times for the same command.

Heat limits the clock speed, and more cores need threads that must be coordinated. SIMD is another way: keep one instruction, and make the data behind it wider. The management costs the same, and the result is 4, 8 or 16 times larger.

Images, encryption, database scans and machine learning all repeat one operation over long arrays.

## How it works
A vector register is divided into **lanes**. Each lane holds one value, and no lane influences its neighbour.

```cells
Register a: 1, 2, 3, 4, 5, 6, 7, 8
Register b: 10, 10, 10, 10, 10, 10, 10, 10
One instruction, a + b: *11, *12, *13, *14, *15, *16, *17, *18
```

The number of lanes depends on the register and on the type:

| Instruction set | Register | 32-bit values | 8-bit values |
|---|---|---|---|
| SSE2 (every x86-64), NEON (64-bit ARM) | 128 bits | 4 | 16 |
| AVX2 | 256 bits | 8 | 32 |
| AVX-512 | 512 bits | 16 | 64 |

So a smaller type is not only a matter of memory. It also gives more lanes per instruction.

### A vectorized loop has three parts
1. **Main loop**: load 8 values, calculate, store 8 values, move forward by 8.
2. **Tail**: 1,003 values are 125 groups of 8, and 3 are left. A normal loop does the rest.
3. **Reduction**: for a sum, each lane has its own partial sum. At the end the lanes are added together.

### An `if` becomes a mask
All lanes run the same instruction, so one lane cannot jump somewhere else. The comparison creates a **mask** in each lane: all bits 1 for yes, all bits 0 for no. A bitwise AND with the mask then keeps the value or turns it into 0. There is no branch, so there is also nothing to guess wrong. See [[cpu-pipeline]].

### What stops the compiler
- Two pointers **might overlap**, so a write could change a later input. In C, `restrict` promises that they do not.
- Step 5 needs the result of step 4, as in `a[i] = a[i-1] * 2`.
- The loop calls a function that was not inlined, or has an early exit. (GCC can handle some early exits since version 14.)
- It is a sum of `float` values. Lanes add in another order, and that can change the last digits. See [[floating-point]].

## Worked example
Add only the values of 100 or more, with 4 lanes. The data is 120, 30, 100, 7, 250, 99, 101, 5.

| Step | Lane 0 | Lane 1 | Lane 2 | Lane 3 |
|---|---|---|---|---|
| Load first 4 | 120 | 30 | 100 | 7 |
| Mask: value >= 100 | yes | no | yes | no |
| After AND | 120 | 0 | 100 | 0 |
| Load next 4 | 250 | 99 | 101 | 5 |
| Mask | yes | no | yes | no |
| After AND | 250 | 0 | 101 | 0 |
| Partial sums | 370 | 0 | 201 | 0 |

The reduction gives 370 + 0 + 201 + 0 = **571**. Check: 120 + 100 + 250 + 101 = 571.

**Will 8 lanes be 8 times faster?** Only while the data arrives fast enough. A 3 GHz core that reads one 32-byte register per cycle wants 96 GB per second. Assume that main memory gives one core 20 GB per second. For an array of 1 GB, the scan then takes at least 1 / 20 s = 50 ms, however wide the registers are. In the L1 cache, the full gain is possible. This is why SIMD and good use of each [[cache-line]] belong together.

## In code
Not all five languages offer vector registers. But a normal 64-bit integer can hold 8 lanes of 8 bits. This trick is called **SWAR**, SIMD within a register, and real libraries use it. A plain addition is wrong, because a carry runs into the next lane. `add_lanes` first adds the lower 7 bits of each lane, where no carry can escape, so the top bit of each lane now holds only the carry from below. XOR with the top bits of `a` and `b` then completes it.

```python
LOW7, TOP = 0x7F7F7F7F7F7F7F7F, 0x8080808080808080

def pack(values):                       # lane 0 is the lowest byte
    return int.from_bytes(bytes(values), "little")

def unpack(word):
    return list(word.to_bytes(8, "little"))

def add_lanes(a, b):
    return ((a & LOW7) + (b & LOW7)) ^ ((a ^ b) & TOP)

def add_arrays(a, b):
    out, wide, single = [], 0, 0
    whole = len(a) - len(a) % 8
    for i in range(0, whole, 8):        # main loop: 8 additions per step
        out += unpack(add_lanes(pack(a[i:i + 8]), pack(b[i:i + 8])))
        wide += 1
    for i in range(whole, len(a)):      # tail: what does not fill a register
        out.append((a[i] + b[i]) % 256)
        single += 1
    return out, wide, single

a, b = pack([250, 20, 30, 40, 50, 60, 70, 80]), pack([10] * 8)
print("plain add:", *unpack((a + b) % 2**64))
print("lane add: ", *unpack(add_lanes(a, b)))

x = [i * 13 % 256 for i in range(20)]
y = [i * 29 % 256 for i in range(20)]
out, wide, single = add_arrays(x, y)
same = out == [(p + q) % 256 for p, q in zip(x, y)]
print(f"20 values: {wide} wide steps, {single} single steps, correct: {'yes' if same else 'no'}")
```

```java
import java.nio.*;

public class Main {
    static final long LOW7 = 0x7F7F7F7F7F7F7F7FL, TOP = 0x8080808080808080L;

    static long addLanes(long a, long b) {
        return ((a & LOW7) + (b & LOW7)) ^ ((a ^ b) & TOP);
    }

    static ByteBuffer little(byte[] bytes) {            // lane 0 is the lowest byte
        return ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
    }

    static String show(long word) {
        var s = new StringBuilder();
        for (int lane = 0; lane < 8; lane++) s.append(' ').append(word >>> (8 * lane) & 0xFF);
        return s.toString();
    }

    public static void main(String[] args) {
        byte[] first = {(byte) 250, 20, 30, 40, 50, 60, 70, 80};
        long a = little(first).getLong(0), b = 0x0A0A0A0A0A0A0A0AL;    // eight times 10
        System.out.println("plain add:" + show(a + b));
        System.out.println("lane add: " + show(addLanes(a, b)));

        int n = 20, wide = 0, single = 0, whole = n - n % 8;
        byte[] x = new byte[n], y = new byte[n], out = new byte[n];
        for (int i = 0; i < n; i++) { x[i] = (byte) (i * 13); y[i] = (byte) (i * 29); }
        for (int i = 0; i < whole; i += 8) {            // main loop: 8 additions per step
            little(out).putLong(i, addLanes(little(x).getLong(i), little(y).getLong(i)));
            wide++;
        }
        for (int i = whole; i < n; i++) {               // tail: what does not fill a register
            out[i] = (byte) (x[i] + y[i]);
            single++;
        }
        boolean same = true;
        for (int i = 0; i < n; i++) same &= out[i] == (byte) (x[i] + y[i]);
        System.out.println(n + " values: " + wide + " wide steps, " + single
            + " single steps, correct: " + (same ? "yes" : "no"));
    }
}
```

```cpp
#include <cstdint>
#include <cstring>
#include <iostream>
#include <vector>

constexpr uint64_t low7 = 0x7F7F7F7F7F7F7F7F, top = 0x8080808080808080;

uint64_t add_lanes(uint64_t a, uint64_t b) {
    return ((a & low7) + (b & low7)) ^ ((a ^ b) & top);
}

uint64_t load(const uint8_t* p) {       // memcpy is the legal way to read 8 bytes as one number
    uint64_t word;
    std::memcpy(&word, p, 8);           // lane 0 is the lowest byte on little-endian machines
    return word;
}

void show(const char* name, uint64_t word) {
    std::cout << name;
    for (int lane = 0; lane < 8; lane++) std::cout << ' ' << (word >> (8 * lane) & 0xFF);
    std::cout << '\n';
}

int main() {
    const uint8_t first[8] = {250, 20, 30, 40, 50, 60, 70, 80};
    uint64_t a = load(first), b = 0x0A0A0A0A0A0A0A0A;      // eight times 10
    show("plain add:", a + b);
    show("lane add: ", add_lanes(a, b));

    const size_t n = 20, whole = n - n % 8;
    std::vector<uint8_t> x(n), y(n), out(n), expected(n);
    for (size_t i = 0; i < n; i++) {
        x[i] = static_cast<uint8_t>(i * 13);
        y[i] = static_cast<uint8_t>(i * 29);
        expected[i] = static_cast<uint8_t>(x[i] + y[i]);
    }
    int wide = 0, single = 0;
    for (size_t i = 0; i < whole; i += 8, wide++) {        // main loop: 8 additions per step
        uint64_t sum = add_lanes(load(&x[i]), load(&y[i]));
        std::memcpy(&out[i], &sum, 8);
    }
    for (size_t i = whole; i < n; i++, single++)           // tail: what does not fill a register
        out[i] = static_cast<uint8_t>(x[i] + y[i]);
    std::cout << n << " values: " << wide << " wide steps, " << single
              << " single steps, correct: " << (out == expected ? "yes" : "no") << '\n';
}
```

```go
package main

import (
	"bytes"
	"encoding/binary"
	"fmt"
)

const low7, top uint64 = 0x7F7F7F7F7F7F7F7F, 0x8080808080808080

func addLanes(a, b uint64) uint64 {
	return ((a & low7) + (b & low7)) ^ ((a ^ b) & top)
}

func show(name string, word uint64) {
	fmt.Print(name)
	for lane := 0; lane < 8; lane++ {
		fmt.Print(" ", word>>(8*lane)&0xFF)
	}
	fmt.Println()
}

func main() {
	le := binary.LittleEndian // lane 0 is the lowest byte
	a := le.Uint64([]byte{250, 20, 30, 40, 50, 60, 70, 80})
	b := uint64(0x0A0A0A0A0A0A0A0A) // eight times 10
	show("plain add:", a+b)
	show("lane add: ", addLanes(a, b))

	const n, whole = 20, 20 - 20%8
	x, y, out, expected := make([]byte, n), make([]byte, n), make([]byte, n), make([]byte, n)
	for i := range x {
		x[i], y[i] = byte(i*13), byte(i*29)
		expected[i] = x[i] + y[i]
	}
	wide, single := 0, 0
	for i := 0; i < whole; i += 8 { // main loop: 8 additions per step
		le.PutUint64(out[i:], addLanes(le.Uint64(x[i:]), le.Uint64(y[i:])))
		wide++
	}
	for i := whole; i < n; i++ { // tail: what does not fill a register
		out[i] = x[i] + y[i]
		single++
	}
	correct := map[bool]string{true: "yes", false: "no"}[bytes.Equal(out, expected)]
	fmt.Printf("%d values: %d wide steps, %d single steps, correct: %s\n", n, wide, single, correct)
}
```

```js
const LOW7 = 0x7f7f7f7f7f7f7f7fn, TOP = 0x8080808080808080n;   // BigInt: numbers are exact to 2^53

const addLanes = (a, b) => ((a & LOW7) + (b & LOW7)) ^ ((a ^ b) & TOP);

function show(name, word) {             // lane 0 is the lowest byte
  const lanes = [];
  for (let lane = 0n; lane < 8n; lane++) lanes.push(word >> (8n * lane) & 0xffn);
  console.log(name, lanes.join(' '));
}

const a = Buffer.from([250, 20, 30, 40, 50, 60, 70, 80]).readBigUInt64LE();
const b = 0x0a0a0a0a0a0a0a0an;          // eight times 10
show('plain add:', BigInt.asUintN(64, a + b));
show('lane add: ', addLanes(a, b));

const n = 20, whole = n - n % 8;
const x = Buffer.from(Array.from({ length: n }, (_, i) => i * 13 % 256));
const y = Buffer.from(Array.from({ length: n }, (_, i) => i * 29 % 256));
const out = Buffer.alloc(n);
let wide = 0, single = 0;
for (let i = 0; i < whole; i += 8) {    // main loop: 8 additions per step
  out.writeBigUInt64LE(addLanes(x.readBigUInt64LE(i), y.readBigUInt64LE(i)), i);
  wide++;
}
for (let i = whole; i < n; i++) {       // tail: what does not fill a register
  out[i] = x[i] + y[i];                 // a Buffer keeps only the lowest 8 bits
  single++;
}
const same = out.every((v, i) => v === (x[i] + y[i]) % 256);
const steps = `${wide} wide steps, ${single} single steps`;
console.log(`${n} values: ${steps}, correct: ${same ? 'yes' : 'no'}`);
```

```output
plain add: 4 31 40 50 60 70 80 90
lane add:  4 30 40 50 60 70 80 90
20 values: 2 wide steps, 4 single steps, correct: yes
```

**What differs between the languages.** The program shows the idea, not the speed. In Python and JavaScript, the big integers cost far more than the trick saves. For real speed, C++ compilers vectorize loops or offer intrinsics, which are functions for single vector instructions. The JIT compiler of the JVM vectorizes simple array loops. Python programs call numpy, whose inner loops are compiled code. The usual Go compiler does not vectorize your loops. Parts of its standard library are hand-written assembly, and since 1.26 there is an experimental `simd/archsimd` package. JavaScript can reach 128-bit SIMD through WebAssembly.

## What goes wrong
- **The program dies with "illegal instruction" (SIGILL).** It was built with `-march=native` on a new machine and runs on an older one. Build for a fixed level such as `x86-64-v2`, or choose the version at run time.
- **The compiler gave up in silence.** One small change, such as a log call inside the loop, and the loop runs value by value. In GCC, `-fopt-info-vec-missed` prints the reason.
- **`-ffast-math` was switched on for one sum.** It allows a new order of additions, but it also lets the compiler assume that NaN never appears. Your check for NaN may disappear.
- **Small types overflow in each lane.** In the output, 250 + 10 became 4. For pictures, use *saturating* instructions that stop at 255.
- **The layout is wrong.** The loop needs one field of each object, and these fields are far apart. Collecting them costs more than SIMD wins. Change the layout first: [[struct-of-arrays]].

Start with an existing library. For your own calculation, write a simple loop over flat arrays. Use intrinsics only if a profile shows a hot loop that the compiler cannot vectorize.

## One level deeper
**One binary, many processors.** The C library of Linux contains several versions of `memcpy` and `strlen`. When the program starts, it checks the processor and connects the best one. Your own code can do the same with `target_clones` in GCC. This matters because AVX-512 is not a simple "newer means yes": Intel dropped it from its desktop chips with the 12th generation (late 2021), while AMD has it since Zen 4.

**The optimization level matters.** Since version 12, GCC vectorizes at `-O2` too, but with its most careful cost model. `-O3` tries much more, and makes the code larger.

**SIMD also searches.** To find a comma, compare 32 bytes with 32 commas in one step. Another instruction collects one bit per lane into a normal integer. The position of the first 1 bit is the position of the comma. simdjson reads JSON at gigabytes per second with ideas of this kind.

**Databases build on it.** ClickHouse and DuckDB use [[columnar-storage]] and handle values in blocks.

The very good answer separates three limits: the number of lanes, the part of the program that can be vectorized at all, and the speed of the memory. If only half of the time is in the loop, then even endless lanes make the program at most 2 times faster.

## Check yourself
? What is the difference between SIMD and threads?
! SIMD is one thread and one instruction that works on several values. Threads are independent streams of instructions, usually on several cores. Fast programs use both.

? How many additions does one 256-bit instruction do for 16-bit values?
! 256 / 16 = 16 lanes, so 16 additions.

? How can a vectorized loop handle an `if`?
! It calculates a mask per lane and uses it to keep or remove values.

? Why does the compiler vectorize a sum of `int`, but not a sum of `float` under normal settings?
! With lanes, the additions happen in another order. For integers the result is the same. For floating-point values the rounding changes, and the compiler may not change your result without permission.

? You vectorize a loop with 8 lanes. On 10 KB of data it is 7 times faster, on 2 GB only 1.3 times. Why?
! 10 KB fit into the L1 cache, so the calculation was the limit. 2 GB come from main memory, and there the bandwidth is the limit. Use smaller types, touch fewer fields, or do more work per loaded block.
