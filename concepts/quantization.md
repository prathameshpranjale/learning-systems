short: Quantization stores the numbers of a model or a vector with fewer bits, for example 4 or 8 in place of 16. It saves memory and often time, and it pays with small rounding errors.
lessons: llm-architecture/14, ai-tools/6, llm-rag/18
---
## In plain words
You measure the height of 1,000 people in tenths of a millimetre. Then you write down only whole centimetres. The list is shorter, and for almost every question it is still good enough. But if one entry is the height of a tower, and you must use the same ruler with only 15 marks for everything, then all people get the mark "0".

**Quantization** replaces precise numbers by small integers plus a **scale**, the size of one step on the ruler. To use a number, you multiply the integer by the scale. The result is close to the original and not equal to it. The skill is to choose the ruler well.

## Why it exists
A language model is a very large pile of numbers. A model with 8 billion weights, stored in 16 bits each, needs 16 GB before it reads the first word. Many laptops and graphics cards cannot hold that.

There is a second reason. To write one token, a processor must read almost all weights from memory. With 16 GB of weights and a memory that delivers 100 GB per second, that is at most about 6 tokens per second, no matter how fast the processor calculates. With 4 GB of weights, the limit is 25. Fewer bytes mean faster reading. See [[gpu-limits]].

It works because a network adds up thousands of products, so small rounding errors partly cancel.

## How it works
A [[floating-point]] number can be very large or very small. An integer with 4 bits has only 16 values. So you first need a scale that maps the real range to the small one.

```flow
Take a group of weights > Find the largest absolute value > Scale = largest / 7 > Divide and round > Store integers + scale
```

This is the simple *symmetric* form for 4 bits. It has no offset, so zero stays exactly zero. It uses −7 to 7 and leaves −8 unused, so that both sides are equal. For 8 bits, replace 7 by 127. An *asymmetric* form also stores an offset, for ranges such as 0 to 10. Then x' = (q − offset) × scale.

1. **Encode**: q = round(x / scale). Store q.
2. **Decode**: x' = q × scale.
3. The error of one number is at most **half a scale**.

The third line explains almost everything else. A small scale means small errors. The scale is set by the largest number in the group. So one very large weight (an **outlier**) makes the errors of all its neighbours large.

### Groups
Real formats cut the weights into small groups, for example 32 numbers, and give each group its own scale. An outlier then damages only its own group. The price is the space for more scales.

## Worked example
The same method makes [[embedding|embedding vectors]] smaller. Two short vectors, 8 bits, so the largest absolute value becomes 127:

| | Values | Scale | Integers |
|---|---|---|---|
| a | 0.50, −0.25, 0.10, −0.80 | 0.80 / 127 | 79, −40, 16, −127 |
| b | 0.40, −0.31, 0.20, −0.60 | 0.60 / 127 | 85, −66, 42, −127 |

The exact dot product is 0.200 + 0.0775 + 0.020 + 0.480 = **0.7775**.

With integers: 6,715 + 2,640 + 672 + 16,129 = 26,156. Multiply by both scales: 26,156 × (0.80 / 127) × (0.60 / 127) = **0.7784**. The error is about 0.1%. For a search that sorts by similarity, this seldom changes the order of the results.

Now the memory. Ten million vectors with 768 numbers each:

| Type | Bytes per vector | Total |
|---|---|---|
| 32-bit float | 3,072 | 30.7 GB |
| 8-bit integer | 768, plus a scale | 7.7 GB |
| 1 bit (only the sign) | 96 | 0.96 GB |

With 1 bit, many systems fetch more candidates than needed and sort them again with precise vectors.

## In code
Eight weights in 4 bits, once with one scale for all, then with groups of 4 and of 2. One weight, 6.30, is an outlier. Each scale is counted with 16 bits.

```python
import math

WEIGHTS = [0.42, -0.17, 0.30, 0.07, -0.21, 6.30, 0.35, -0.56]

def quantize(group):
    scale = max(abs(x) for x in group) / 7            # 4 bits: -7 to 7
    return [math.floor(x / scale + 0.5) for x in group], scale

for size in (8, 4, 2):
    stored, error = [], 0.0
    for start in range(0, len(WEIGHTS), size):
        group = WEIGHTS[start:start + size]
        ints, scale = quantize(group)
        stored += ints
        error += sum(abs(q * scale - x) for q, x in zip(ints, group))
    bits = 4 + 16 // size                             # the scale is shared by the group
    print(f"groups of {size}:", *stored)
    print(f"  {bits} bits per weight, average error {error / len(WEIGHTS):.3f}")
```

```java
import java.util.*;

public class Main {
    static final double[] WEIGHTS = {0.42, -0.17, 0.30, 0.07, -0.21, 6.30, 0.35, -0.56};

    static double scaleOf(double[] group) {
        return Arrays.stream(group).map(Math::abs).max().orElseThrow() / 7;   // 4 bits: -7 to 7
    }

    public static void main(String[] args) {
        for (int size : new int[]{8, 4, 2}) {
            var stored = new StringJoiner(" ");
            double error = 0;
            for (int start = 0; start < WEIGHTS.length; start += size) {
                double[] group = Arrays.copyOfRange(WEIGHTS, start, start + size);
                double scale = scaleOf(group);
                for (double x : group) {
                    int q = (int) Math.floor(x / scale + 0.5);
                    stored.add(String.valueOf(q));
                    error += Math.abs(q * scale - x);
                }
            }
            int bits = 4 + 16 / size;                 // the scale is shared by the group
            System.out.println("groups of " + size + ": " + stored);
            System.out.printf(Locale.ROOT, "  %d bits per weight, average error %.3f%n",
                bits, error / WEIGHTS.length);
        }
    }
}
```

```cpp
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <vector>

const std::vector<double> WEIGHTS = {0.42, -0.17, 0.30, 0.07, -0.21, 6.30, 0.35, -0.56};

double scale_of(size_t start, size_t size) {
    double largest = 0;
    for (size_t i = start; i < start + size; ++i)
        largest = std::max(largest, std::abs(WEIGHTS[i]));
    return largest / 7;                               // 4 bits: -7 to 7
}

int main() {
    for (size_t size : {8, 4, 2}) {
        double error = 0;
        std::printf("groups of %d:", static_cast<int>(size));
        for (size_t start = 0; start < WEIGHTS.size(); start += size) {
            const double scale = scale_of(start, size);
            for (size_t i = start; i < start + size; ++i) {
                const int q = static_cast<int>(std::floor(WEIGHTS[i] / scale + 0.5));
                std::printf(" %d", q);
                error += std::abs(q * scale - WEIGHTS[i]);
            }
        }
        const int bits = 4 + 16 / static_cast<int>(size);   // the scale is shared by the group
        std::printf("\n  %d bits per weight, average error %.3f\n", bits,
                    error / static_cast<double>(WEIGHTS.size()));
    }
}
```

```go
package main

import (
	"fmt"
	"math"
)

var weights = []float64{0.42, -0.17, 0.30, 0.07, -0.21, 6.30, 0.35, -0.56}

func scaleOf(group []float64) float64 {
	largest := 0.0
	for _, x := range group {
		largest = max(largest, math.Abs(x))
	}
	return largest / 7 // 4 bits: -7 to 7
}

func main() {
	for _, size := range []int{8, 4, 2} {
		failure := 0.0
		fmt.Printf("groups of %d:", size)
		for start := 0; start < len(weights); start += size {
			group := weights[start : start+size]
			scale := scaleOf(group)
			for _, x := range group {
				q := int(math.Floor(x/scale + 0.5))
				fmt.Print(" ", q)
				failure += math.Abs(float64(q)*scale - x)
			}
		}
		bits := 4 + 16/size // the scale is shared by the group
		fmt.Printf("\n  %d bits per weight, average error %.3f\n",
			bits, failure/float64(len(weights)))
	}
}
```

```js
const WEIGHTS = [0.42, -0.17, 0.30, 0.07, -0.21, 6.30, 0.35, -0.56];

function quantize(group) {
  const scale = Math.max(...group.map(Math.abs)) / 7; // 4 bits: -7 to 7
  return { scale, ints: group.map(x => Math.floor(x / scale + 0.5)) };
}

for (const size of [8, 4, 2]) {
  const stored = [];
  let error = 0;
  for (let start = 0; start < WEIGHTS.length; start += size) {
    const group = WEIGHTS.slice(start, start + size);
    const { scale, ints } = quantize(group);
    stored.push(...ints);
    ints.forEach((q, i) => { error += Math.abs(q * scale - group[i]); });
  }
  const bits = 4 + 16 / size; // the scale is shared by the group
  console.log(`groups of ${size}:`, stored.join(' '));
  console.log(`  ${bits} bits per weight, average error ${(error / WEIGHTS.length).toFixed(3)}`);
}
```

```output
groups of 8: 0 0 0 0 0 7 0 -1
  6 bits per weight, average error 0.232
groups of 4: 7 -3 5 1 0 7 0 -1
  8 bits per weight, average error 0.115
groups of 2: 7 -3 7 2 0 7 4 -7
  12 bits per weight, average error 0.033
```

With one scale, the outlier turns six of its seven neighbours into 0. With groups of 4, the first group is safe.

**What differs between the languages.** The built-in rounding functions disagree on exact halves. Python's `round(2.5)` gives 2, because it goes to the even number. C++ `std::round` and Go `math.Round` give 3, and for −2.5 they give −3. JavaScript and Java `Math.round` give 3 and −2. The programs use `floor(x + 0.5)`, so that all agree. When you compare your quantizer with a library, check this first.

## What goes wrong
- **The size fits, and the memory still runs out.** The weights are not everything. The [[kv-cache]] grows with each token and each user, and it is not smaller because the weights are. Plan for both.
- **The model got smaller but not faster.** On a busy server, reading the weights is shared by a whole batch of users, and unpacking 4 bits costs extra work. The gain is largest for one user on a slow memory.
- **Average quality hides a hole.** The general test falls by 1%, but long sums or a rare language fall by 10%. Test on your own task before and after.
- **Two models are compared at different levels.** One runs in 4 bits, one in 8. The difference may come from the format and not from the model.
- **It was quantized twice.** Going from 8 bits to 4 adds the errors of both steps. Start from the 16-bit original.

| Choose | When |
|---|---|
| 16 bits | Training, and as the reference for tests |
| 8 bits | You want almost no loss, or your hardware calculates in 8 bits |
| About 4 bits | The model must fit on a small machine |
| Below 4 bits | Only after your own tests: errors grow quickly |

## One level deeper
**The name does not tell the real size.** In llama.cpp, `Q8_0` stores 32 weights with 8 bits and one 16-bit scale. That is (32 × 8 + 16) / 32 = 8.5 bits per weight. The popular `Q4_K_M` mixes levels and comes to about 4.9 bits. An 8B model then has about 4.9 GB and not 4 GB.

**Better rounding with data.** GPTQ rounds the weights of a layer step by step and changes the remaining ones to correct the error so far. AWQ looks at real inputs and protects the weights that matter most for the result. Both need some sample texts, but no training.

**Activations are harder.** The numbers that flow *through* the network depend on the input, so their range is not known in advance. You measure it with samples, or calculate it at run time. Only when weights and activations both have 8 bits can the hardware use its fast 8-bit units.

**Training with rounding.** In quantization-aware training, the model feels the rounding during training and learns weights that survive it. QLoRA is something else: it freezes 4-bit weights and trains 16-bit adapters next to them, see [[lora]].

The very good answer: quantization mainly saves *memory traffic*. So ask first what limits you. If it is reading memory, fewer bits help a lot. If it is calculation, they help only when the hardware also calculates in fewer bits.

## Check yourself
? What is stored after quantization?
! Small integers and one scale for each group, sometimes also an offset. Integer times scale gives the approximate number.

? How large can the rounding error of one number be?
! Half of the scale. The scale depends on the largest absolute value in the group, so one outlier makes the errors of its whole group larger.

? How much memory do the weights of a 70B model need at 16, 8 and 4 bits?
! About 140 GB, 70 GB and 35 GB. Real 4-bit files are larger, because of the scales and mixed levels, and the KV cache comes on top.

? You moved a chat service from 16 to 4 bits. One user is now three times faster, but at full load the throughput is almost the same. Why?
! With one user, reading the weights is the limit, and there are now fewer bytes. At full load, one pass over the weights serves many users, so the cache and the calculation are the limit. The calculation still runs in 16 bits.
