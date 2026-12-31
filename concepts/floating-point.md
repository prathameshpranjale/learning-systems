short: Floating point stores a number as a sign, some significant bits and a power of two. It covers a huge range in 32 or 64 bits, but most decimal fractions are only stored approximately.
lessons: python/6, c-cpp/1, java/6
---
## In plain words
Imagine a form where you may write only three digits and then the size: 4.07 million, 1.25 thousand, 9.99 billionths. You can describe the distance to a star and the width of a hair on the same form. But 1,234,567 becomes 1.23 million. The first digits survive, the rest is gone.

**Floating point** works like this in base 2. A number is stored as sign × significant bits × power of two, with a fixed number of bits. **IEEE 754** is the standard that defines the formats and the rounding. That is why the same addition of two `double` values gives the same result in nearly every language.

## Why it exists
With 64 bits you can store 2^64 different values, not more. The question is where to put them on the number line.

- **Integers** put them at equal distances of 1. There is nothing between 0 and 1, and the end comes at about 9.2 × 10^18 for signed numbers.
- **Fixed point** also has equal distances, for example 0.01. It is exact for cents, but the range is small.
- **Floating point** puts the values close together near zero and far apart for large numbers. The *relative* error stays about the same everywhere.

Physics, graphics, statistics and machine learning need this. Their input is measured, so it is never exact, and the sizes differ by many powers of ten. Before the standard of 1985, each manufacturer had its own rules, and the same program gave different results on different machines.

## How it works
A `double` (also called float64) has 64 bits:

```fields
sign:1, exponent:11, fraction:52
```

- The **exponent** gives the power of two. It is stored with 1023 added, so that negative exponents need no sign of their own.
- The **fraction** holds the bits after the binary point. The bit before the point is always 1 for normal numbers, so it is not stored. That makes 53 significant bits, about 15 to 17 decimal digits.

So the value is ± 1.fraction × 2^(exponent - 1023).

### The gap grows with the number
Between 1 and 2 there are 2^52 steps. Between 2 and 4 there are also 2^52 steps, so each is twice as wide.

| Near | Gap to the next double |
|---|---|
| 1 | about 0.0000000000000002 |
| 1,000,000 | about 0.0000000001 |
| 2^53, about 9 × 10^15 | 2 |

### Every operation rounds
The CPU calculates as if it had unlimited digits, and then takes the nearest value that fits. If two are equally near, it takes the one whose last bit is 0 ("round half to even"). One operation is therefore as good as possible. Problems come from many operations, or from an unlucky combination.

### Special values
- **Infinity**: the result of `1.0 / 0.0`, or of a number that got too large. (Python raises `ZeroDivisionError` for the division.)
- **NaN**, not a number: the result of `0.0 / 0.0`. It is not equal to anything, not even to itself.
- **-0.0**: equal to 0.0, but with the sign bit set.

Two exponent patterns are reserved for this. All ones means infinity or NaN. All zeros means 0 or a *subnormal* number: a tiny value without the hidden 1. Subnormals fill the space between 0 and the smallest normal number, about 2.2 × 10^-308, with fewer and fewer significant bits.

## Worked example
Why is 0.1 + 0.2 not 0.3? We use a small format with 5 significant bits, so that a pencil is enough. The three numbers in base 2 never end, as 1/3 never ends in base 10.

| Number | Exact | Rounded to 5 bits | Stored value |
|---|---|---|---|
| 0.1 | 1.6 × 2^-4 | 1.1010 × 2^-4 | 0.1015625 |
| 0.2 | 1.6 × 2^-3 | 1.1010 × 2^-3 | 0.203125 |
| 0.3 | 1.2 × 2^-2 | 1.0011 × 2^-2 | 0.296875 |

1. The exact sum of the stored values is 0.1015625 + 0.203125 = 0.3046875.
2. The neighbours that fit are 0.296875 (1.0011 × 2^-2) and 0.3125 (1.0100 × 2^-2).
3. The sum lies exactly in the middle. The rule takes the even last bit, so the result is **0.3125**.
4. The stored 0.3 is 0.296875. The comparison says "not equal".

A `double` has 53 bits, not 5, but the same thing happens there. The two inputs were rounded up, 0.3 was rounded down, and the sum ends one step above it.

## In code
The program looks at the bits, and measures the gap to the next larger number as a power of two. Then it adds ten times 1 to 2^53 and subtracts 2^53 again. At 2^53 the gap is 2, so each 1 lands exactly in the middle and is rounded back to the even neighbour. The plain sum never moves. The **compensated sum** (Neumaier's version of Kahan's method) keeps the lost part in a second variable.

```python
import math, struct

def bits(x):
    return struct.unpack(">Q", struct.pack(">d", x))[0]     # the 8 bytes as an integer

def exponent(x):
    return (bits(x) >> 52 & 0x7FF) - 1023

def plain_sum(values):
    total = 0.0
    for v in values:                # not sum(): since 3.12 it compensates by itself
        total += v
    return total

def compensated_sum(values):
    total = lost = 0.0
    for v in values:
        t = total + v
        # the smaller number loses its last bits: calculate which ones
        lost += (total - t) + v if abs(total) >= abs(v) else (v - t) + total
        total = t
    return total + lost

def yes(b):
    return "yes" if b else "no"

a, b, c = 0.1, 0.2, 0.3
print(f"0.1 has bits {bits(a):016x} and exponent {exponent(a)}")
print(f"0.1 + 0.2 == 0.3: {yes(a + b == c)}, difference 2^{exponent(a + b - c)}")
print("isclose:", yes(abs(a + b - c) <= 1e-9 * max(abs(a + b), abs(c))))
big = 2.0**53
gaps = [f"2^{exponent(x) - 52}" for x in (1.0, 1_000_000.0, big)]
print("gap after 1, 1000000, 2^53:", *gaps)
values = [big] + [1.0] * 10 + [-big]
print(f"plain sum {plain_sum(values):.0f}, compensated sum {compensated_sum(values):.0f}")
as_float32 = struct.unpack("f", struct.pack("f", 16777217.0))[0]
print(f"16777217 as float32: {as_float32:.0f}")
print("NaN equals itself:", yes(math.nan == math.nan))
```

```java
import java.util.stream.*;

public class Main {
    static int exponent(double x) { return Math.getExponent(x); }

    static double plainSum(double[] values) {
        double total = 0;
        for (double v : values) total += v;     // DoubleStream.sum() may compensate by itself
        return total;
    }

    static double compensatedSum(double[] values) {
        double total = 0, lost = 0;
        for (double v : values) {
            double t = total + v;
            // the smaller number loses its last bits: calculate which ones
            lost += Math.abs(total) >= Math.abs(v) ? (total - t) + v : (v - t) + total;
            total = t;
        }
        return total + lost;
    }

    static String yes(boolean b) { return b ? "yes" : "no"; }

    public static void main(String[] args) {
        double a = 0.1, b = 0.2, c = 0.3, big = Math.pow(2, 53), nan = Double.NaN;
        System.out.printf("0.1 has bits %016x and exponent %d%n",
            Double.doubleToLongBits(a), exponent(a));
        System.out.printf("0.1 + 0.2 == 0.3: %s, difference 2^%d%n",
            yes(a + b == c), exponent(a + b - c));
        boolean close = Math.abs(a + b - c) <= 1e-9 * Math.max(Math.abs(a + b), Math.abs(c));
        System.out.println("isclose: " + yes(close));
        System.out.println("gap after 1, 1000000, 2^53: " + DoubleStream.of(1, 1_000_000, big)
            .mapToObj(x -> "2^" + (exponent(x) - 52)).collect(Collectors.joining(" ")));
        double[] values = {big, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, -big};
        System.out.printf("plain sum %d, compensated sum %d%n",
            (long) plainSum(values), (long) compensatedSum(values));
        System.out.println("16777217 as float32: " + (long) (float) 16777217.0);
        System.out.println("NaN equals itself: " + yes(nan == nan));
    }
}
```

```cpp
#include <algorithm>
#include <bit>
#include <cmath>
#include <cstdint>
#include <iomanip>
#include <iostream>
#include <limits>
#include <vector>

int exponent(double x) { return std::ilogb(x); }

double plain_sum(const std::vector<double>& values) {
    double total = 0;
    for (double v : values) total += v;
    return total;
}

double compensated_sum(const std::vector<double>& values) {     // broken by -ffast-math
    double total = 0, lost = 0;
    for (double v : values) {
        double t = total + v;
        // the smaller number loses its last bits: calculate which ones
        lost += std::abs(total) >= std::abs(v) ? (total - t) + v : (v - t) + total;
        total = t;
    }
    return total + lost;
}

const char* yes(bool b) { return b ? "yes" : "no"; }

int main() {
    const double a = 0.1, b = 0.2, c = 0.3, big = std::ldexp(1.0, 53);
    std::cout << "0.1 has bits " << std::hex << std::setw(16) << std::setfill('0')
              << std::bit_cast<uint64_t>(a) << std::dec << " and exponent " << exponent(a) << "\n";
    std::cout << "0.1 + 0.2 == 0.3: " << yes(a + b == c)
              << ", difference 2^" << exponent(a + b - c) << "\n";
    bool close = std::abs(a + b - c) <= 1e-9 * std::max(std::abs(a + b), std::abs(c));
    std::cout << "isclose: " << yes(close) << "\ngap after 1, 1000000, 2^53:";
    for (double x : {1.0, 1'000'000.0, big}) std::cout << " 2^" << exponent(x) - 52;
    std::vector<double> values(12, 1.0);                        // ten times 1 in the middle
    values.front() = big;
    values.back() = -big;
    std::cout << "\nplain sum " << static_cast<int64_t>(plain_sum(values))
              << ", compensated sum " << static_cast<int64_t>(compensated_sum(values)) << "\n";
    std::cout << "16777217 as float32: "
              << static_cast<int64_t>(static_cast<float>(16777217.0)) << "\n";
    const double nan = std::numeric_limits<double>::quiet_NaN(), other = nan;
    std::cout << "NaN equals itself: " << yes(nan == other) << "\n";
}
```

```go
package main

import (
	"fmt"
	"math"
)

func exponent(x float64) int { return math.Ilogb(x) }

func plainSum(values []float64) (total float64) {
	for _, v := range values {
		total += v
	}
	return total
}

func compensatedSum(values []float64) float64 {
	total, lost := 0.0, 0.0
	for _, v := range values {
		t := total + v
		// the smaller number loses its last bits: calculate which ones
		if math.Abs(total) >= math.Abs(v) {
			lost += (total - t) + v
		} else {
			lost += (v - t) + total
		}
		total = t
	}
	return total + lost
}

func yes(b bool) string { return map[bool]string{true: "yes", false: "no"}[b] }

func main() {
	a, b, c := 0.1, 0.2, 0.3 // variables: Go calculates constants exactly
	fmt.Printf("0.1 has bits %016x and exponent %d\n", math.Float64bits(a), exponent(a))
	fmt.Printf("0.1 + 0.2 == 0.3: %s, difference 2^%d\n", yes(a+b == c), exponent(a+b-c))
	fmt.Println("isclose:", yes(math.Abs(a+b-c) <= 1e-9*max(math.Abs(a+b), math.Abs(c))))
	big := math.Pow(2, 53)
	fmt.Print("gap after 1, 1000000, 2^53:")
	for _, x := range []float64{1, 1_000_000, big} {
		fmt.Printf(" 2^%d", exponent(x)-52)
	}
	values := []float64{big, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, -big}
	fmt.Printf("\nplain sum %.0f, compensated sum %.0f\n", plainSum(values), compensatedSum(values))
	whole, nan := 16777217.0, math.NaN()
	fmt.Printf("16777217 as float32: %.0f\n", float32(whole))
	fmt.Println("NaN equals itself:", yes(nan == nan))
}
```

```js
function bits(x) {                      // the 8 bytes of the number as an integer
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, x);
  return view.getBigUint64(0);
}
const exponent = x => Number(bits(x) >> 52n & 0x7ffn) - 1023;

const plainSum = values => values.reduce((total, v) => total + v, 0);

function compensatedSum(values) {
  let total = 0, lost = 0;
  for (const v of values) {
    const t = total + v;
    // the smaller number loses its last bits: calculate which ones
    lost += Math.abs(total) >= Math.abs(v) ? (total - t) + v : (v - t) + total;
    total = t;
  }
  return total + lost;
}

const yes = b => b ? 'yes' : 'no';
const a = 0.1, b = 0.2, c = 0.3, big = 2 ** 53;

console.log(`0.1 has bits ${bits(a).toString(16).padStart(16, '0')} and exponent ${exponent(a)}`);
console.log(`0.1 + 0.2 == 0.3: ${yes(a + b === c)}, difference 2^${exponent(a + b - c)}`);
const close = Math.abs(a + b - c) <= 1e-9 * Math.max(Math.abs(a + b), Math.abs(c));
console.log('isclose:', yes(close));
const gaps = [1, 1_000_000, big].map(x => `2^${exponent(x) - 52}`);
console.log('gap after 1, 1000000, 2^53:', gaps.join(' '));
const values = [big, ...Array(10).fill(1), -big];
console.log(`plain sum ${plainSum(values)}, compensated sum ${compensatedSum(values)}`);
console.log('16777217 as float32:', Math.fround(16777217));
console.log('NaN equals itself:', yes(NaN === NaN));
```

```output
0.1 has bits 3fb999999999999a and exponent -4
0.1 + 0.2 == 0.3: no, difference 2^-54
isclose: yes
gap after 1, 1000000, 2^53: 2^-52 2^-33 2^1
plain sum 0, compensated sum 10
16777217 as float32: 16777216
NaN equals itself: no
```

**What differs between the languages.** The arithmetic is the same, the traps around it differ. Go calculates constant expressions exactly, so `0.1 + 0.2 == 0.3` is true when it is written with constants, and false with variables. JavaScript has only `double` for normal numbers, so whole numbers above 2^53 are not safe. Python's `sum()` compensates since version 3.12, so it can give another result than your loop.

## What goes wrong
- **Comparing with `==`.** Use a tolerance that grows with the numbers, such as `math.isclose` in Python. Near zero you also need a fixed smallest tolerance, because a relative one becomes 0 there.
- **Money in `double`.** Many small errors add up, and the report differs from the bank by a cent. Store whole cents as integers, or use a decimal type. See [[double-entry-ledger]].
- **IDs as numbers in JSON.** The ID 9007199254740993 arrives in a browser as 9007199254740992. Send large IDs as strings. See [[id-generation]].
- **Subtracting nearly equal numbers.** In 1.000001 - 1.000000, the equal leading digits disappear, and the old rounding errors become a large part of the result. This is called *cancellation*. Change the formula so that it avoids the subtraction.
- **One NaN spreads.** Nearly every calculation with NaN gives NaN, and each `<` with it is false. So sorting can give a wrong order in silence. Check the input with `isnan`.

| Choose | When |
|---|---|
| `double` | Measurements, statistics, geometry: the default |
| 32 bits | Large arrays, graphics: half the memory, about 7 digits |
| Decimal type | Money with fractions, tax rules in base 10 |
| Integer | Counting, cents, IDs |

## One level deeper
**The order changes the result.** (a + b) + c can differ from a + (b + c). A parallel sum adds in another order than a loop. So two correct runs with different numbers of threads may differ in the last digits. This is also why a compiler does not turn a `float` sum into [[simd]] code without permission.

**One instruction or two.** *Fused multiply-add* (FMA) calculates a × b + c and rounds only once. It is faster and more exact. But the Go specification, for example, allows the compiler to use it, so the last bit can depend on the processor type. Do not compare hashes of calculated floats between machines.

**Machine learning uses fewer bits.**

| Format | Exponent | Fraction | Largest value |
|---|---|---|---|
| float32 | 8 | 23 | about 3.4 × 10^38 |
| float16 | 5 | 10 | 65,504 |
| bfloat16 | 8 | 7 | about 3.4 × 10^38 |

bfloat16 has fewer digits than float16, but the range of float32. In training, a number that becomes infinite does more damage than a rough one. Even smaller formats are the subject of [[quantization]].

**Databases follow the same rules, with exceptions.** In PostgreSQL, `double precision` is this format, and `numeric` is exact in base 10 but slower. PostgreSQL treats NaN as equal to NaN and larger than all other values, because an index needs a clear order.

**Printing hides the truth.** Most languages print the shortest text that leads back to the same double. So `0.1` looks exact, although the stored value starts with 0.1000000000000000055.

The very good answer: floating point is not random and not "inexact" by nature. Each operation has one defined result. The numbers you need simply do not always exist in the format.

## Check yourself
? Why can a double not store 0.1 exactly?
! It stores a whole number of bits times a power of two. 0.1 = 1/10 contains the factor 5 in the denominator, so its binary form never ends and must be rounded.

? Which of these are exact as double: 0.5, 0.75, 0.3, 3,000,000,001?
! 0.5, 0.75 and 3,000,000,001. The first two are sums of powers of two, and the integer is far below 2^53. 0.3 is not exact.

? A counter of type 32-bit float is increased by 1 for each event. It stops at 16,777,216. Why?
! That is 2^24, and a float32 has 24 significant bits. From there the gap to the next number is 2. Adding 1 lands exactly in the middle and is rounded back to the even neighbour. Use an integer.

? The same report gives 1042.17 on Monday and 1042.18 on Tuesday, with the same data. What do you suspect?
! The rows were added in another order, for example by a parallel query plan. The sum of doubles then differs in the last bits, and a value near a rounding border falls to the other side. Use a decimal type or integer cents.
