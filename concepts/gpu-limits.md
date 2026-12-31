short: A GPU has three limits: how fast it calculates, how fast it reads its memory, and how much fits into that memory. One division shows which limit you hit, and so which improvement can help.
lessons: llm-architecture/14, llm-architecture/7, cpu-memory/1
---
## In plain words
Picture a kitchen with one hundred cooks and one narrow door to the storeroom. If each delivery gives a cook an hour of work, the cooks set the speed. If a cook needs a new delivery every minute, the queue at the door sets the speed, and most cooks stand still. A third limit is the size of the storeroom.

A GPU is this kitchen. The time for a piece of work is the **larger** of two times: the time to calculate and the time to read the data from memory. The third limit, the memory size, decides whether the work can run at all.

## Why it exists
Engineers often compare GPUs by one number, operations per second. Then they buy a card with twice that number, and the chat server gets 15% faster. Or they shrink the weights to 4 bits, and the first token takes as long as before.

Both surprises have the same cause: the change improved a limit that was not the active one. Calculating units are cheap to add to a chip. Fast connections to memory are not. So on modern chips many programs wait for data, exactly as on a CPU with its [[memory-hierarchy]].

## How it works
```graph
node GPU memory 0 0 store
node Memory bus 1 0 queue
node On-chip memory 2 0 store
node Calculators 3 0
GPU memory -> Memory bus: weights, cache
Memory bus -> On-chip memory: bandwidth
On-chip memory -> Calculators: very fast
```

- **Calculation**: how many additions and multiplications the chip can do per second. The unit is FLOPS, floating-point operations per second.
- **Memory bandwidth**: how many bytes per second travel from the GPU's own memory to the chip.
- **VRAM**: the size of this memory. Weights, [[kv-cache]] and working space must fit together.

### The balance point
Divide the first number by the second. The NVIDIA A100 with 80 GB (SXM version) does 312 trillion 16-bit operations per second and reads about 2 trillion bytes per second. 312 ÷ 2 = **156 operations per byte**.

Now ask the same question about your work: how many operations does it do for each byte that it reads? This is its **operational intensity**. Below 156 it is *memory-bound*: the calculators wait. Above 156 it is *compute-bound*. This way of thinking is called the **roofline model**.

### Why a language model has both kinds
One token needs about 2 operations per weight: one multiplication and one addition. A 16-bit weight has 2 bytes. So one token gives about 1 operation per byte.

- **Decode** writes the answer. One step makes one token per request, so with one request the intensity is 1. It is far on the memory side.
- **Prefill** reads the prompt. All tokens of the prompt use the same weights in one [[matrix-rank|matrix multiplication]]. With 3,000 tokens the intensity is about 3,000, so calculation is the limit.

## Worked example
A model with 14 billion parameters in 16 bits: 28 GB of weights and 28 billion operations per token. The cache of one request with about 2,000 tokens takes 0.4 GB. The GPU is the A100 from above.

| Work | Read | Time to read | Time to calculate | Limit |
|---|---|---|---|---|
| Decode, 1 request | 28.4 GB | 14.2 ms | 0.09 ms | Memory |
| Decode, 100 requests | 68 GB | 34 ms | 9 ms | Memory |
| Prefill, 3,000 tokens | 28 GB | 14 ms | 269 ms | Calculation |

One hundred requests together get 100 ÷ 0.034 = about 2,940 tokens per second. One request alone gets 70. The step takes only 2.4 times longer, because all requests share one reading of the weights. They do not share their caches.

Now store the weights in 4 bits, so 7 GB:

- Decode, 1 request: 7.4 GB in 3.7 ms. That is **3.8 times** faster.
- Decode, 100 requests: 47 GB in 23.5 ms. That is only **1.45 times** faster, because the caches did not shrink.
- Prefill: still 269 ms. The weights are unpacked to 16 bits before the calculation, so [[quantization]] of this kind does not help here.

And the size? 80 GB minus 28 GB of weights minus 4 GB of working space leaves 48 GB. 48 ÷ 0.4 = **120 requests** at the same time.

## In code
This is a small model of the calculation above, not a measurement. It takes the larger of the two times and names the limit. All times are whole microseconds.

```python
MB_PER_US = 2                  # 2,000 GB per second
MEGA_OPS_PER_US = 312          # 312 trillion operations per second
OPS_PER_TOKEN = 28_000         # millions: 2 for each of 14 billion weights
CACHE_MB = 400                 # KV cache of one request

def step(name, weights_mb, requests, tokens):
    read = (weights_mb + requests * CACHE_MB) // MB_PER_US
    calc = tokens * OPS_PER_TOKEN // MEGA_OPS_PER_US
    total = max(read, calc)    # both run at the same time, the slower one decides
    limit = "memory" if read > calc else "calculation"
    print(f"{name}: read {read} us, calculate {calc} us, limit {limit},",
          f"calculators busy {100 * calc // total}%")
    return total

for bits, weights in ((16, 28_000), (4, 7_000)):
    print(f"weights in {bits} bits")
    for n in (1, 16, 100):
        t = step(f"  decode x{n}", weights, n, n)
        print(f"    {n * 1_000_000 // t} tokens per second")
    step("  prefill 3000", weights, 0, 3000)
print("requests that fit in 80 GB:", (80_000 - 28_000 - 4_000) // CACHE_MB)
```

```java
public class Main {
    static final long MB_PER_US = 2;             // 2,000 GB per second
    static final long MEGA_OPS_PER_US = 312;     // 312 trillion operations per second
    static final long OPS_PER_TOKEN = 28_000;    // millions: 2 for each of 14 billion weights
    static final long CACHE_MB = 400;            // KV cache of one request

    static long step(String name, long weightsMb, long requests, long tokens) {
        long read = (weightsMb + requests * CACHE_MB) / MB_PER_US;
        long calc = tokens * OPS_PER_TOKEN / MEGA_OPS_PER_US;
        long total = Math.max(read, calc);       // both run at the same time, the slower decides
        System.out.println(name + ": read " + read + " us, calculate " + calc + " us, limit "
            + (read > calc ? "memory" : "calculation")
            + ", calculators busy " + 100 * calc / total + "%");
        return total;
    }

    public static void main(String[] args) {
        long[][] formats = {{16, 28_000}, {4, 7_000}};
        for (var f : formats) {
            System.out.println("weights in " + f[0] + " bits");
            for (long n : new long[]{1, 16, 100}) {
                long t = step("  decode x" + n, f[1], n, n);
                System.out.println("    " + n * 1_000_000 / t + " tokens per second");
            }
            step("  prefill 3000", f[1], 0, 3000);
        }
        System.out.println("requests that fit in 80 GB: " + (80_000 - 28_000 - 4_000) / CACHE_MB);
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <string>
#include <utility>

constexpr long long MB_PER_US = 2;            // 2,000 GB per second
constexpr long long MEGA_OPS_PER_US = 312;    // 312 trillion operations per second
constexpr long long OPS_PER_TOKEN = 28'000;   // millions: 2 for each of 14 billion weights
constexpr long long CACHE_MB = 400;           // KV cache of one request

long long step(const std::string& name, long long weights_mb, long long requests,
               long long tokens) {
    const long long read = (weights_mb + requests * CACHE_MB) / MB_PER_US;
    const long long calc = tokens * OPS_PER_TOKEN / MEGA_OPS_PER_US;
    const long long total = std::max(read, calc);   // both run at once, the slower one decides
    std::cout << name << ": read " << read << " us, calculate " << calc << " us, limit "
              << (read > calc ? "memory" : "calculation")
              << ", calculators busy " << 100 * calc / total << "%\n";
    return total;
}

int main() {
    for (auto [bits, weights] : {std::pair{16LL, 28'000LL}, std::pair{4LL, 7'000LL}}) {
        std::cout << "weights in " << bits << " bits\n";
        for (long long n : {1LL, 16LL, 100LL}) {
            const auto t = step("  decode x" + std::to_string(n), weights, n, n);
            std::cout << "    " << n * 1'000'000 / t << " tokens per second\n";
        }
        step("  prefill 3000", weights, 0, 3000);
    }
    std::cout << "requests that fit in 80 GB: " << (80'000 - 28'000 - 4'000) / CACHE_MB << "\n";
}
```

```go
package main

import "fmt"

const (
	mbPerUs      = 2      // 2,000 GB per second
	megaOpsPerUs = 312    // 312 trillion operations per second
	opsPerToken  = 28_000 // millions: 2 for each of 14 billion weights
	cacheMB      = 400    // KV cache of one request
)

func step(name string, weightsMB, requests, tokens int) int {
	read := (weightsMB + requests*cacheMB) / mbPerUs
	calc := tokens * opsPerToken / megaOpsPerUs
	total := max(read, calc) // both run at the same time, the slower one decides
	limit := "calculation"
	if read > calc {
		limit = "memory"
	}
	fmt.Printf("%s: read %d us, calculate %d us, limit %s, calculators busy %d%%\n",
		name, read, calc, limit, 100*calc/total)
	return total
}

func main() {
	for _, f := range []struct{ bits, weights int }{{16, 28_000}, {4, 7_000}} {
		fmt.Printf("weights in %d bits\n", f.bits)
		for _, n := range []int{1, 16, 100} {
			t := step(fmt.Sprintf("  decode x%d", n), f.weights, n, n)
			fmt.Printf("    %d tokens per second\n", n*1_000_000/t)
		}
		step("  prefill 3000", f.weights, 0, 3000)
	}
	fmt.Println("requests that fit in 80 GB:", (80_000-28_000-4_000)/cacheMB)
}
```

```js
const MB_PER_US = 2;             // 2,000 GB per second
const MEGA_OPS_PER_US = 312;     // 312 trillion operations per second
const OPS_PER_TOKEN = 28_000;    // millions: 2 for each of 14 billion weights
const CACHE_MB = 400;            // KV cache of one request
const div = (a, b) => Math.floor(a / b);

function step(name, weightsMb, requests, tokens) {
  const read = div(weightsMb + requests * CACHE_MB, MB_PER_US);
  const calc = div(tokens * OPS_PER_TOKEN, MEGA_OPS_PER_US);
  const total = Math.max(read, calc);   // both run at the same time, the slower one decides
  const limit = read > calc ? 'memory' : 'calculation';
  console.log(`${name}: read ${read} us, calculate ${calc} us, limit ${limit}, ` +
    `calculators busy ${div(100 * calc, total)}%`);
  return total;
}

for (const [bits, weights] of [[16, 28_000], [4, 7_000]]) {
  console.log(`weights in ${bits} bits`);
  for (const n of [1, 16, 100]) {
    const t = step(`  decode x${n}`, weights, n, n);
    console.log(`    ${div(n * 1_000_000, t)} tokens per second`);
  }
  step('  prefill 3000', weights, 0, 3000);
}
console.log('requests that fit in 80 GB:', div(80_000 - 28_000 - 4_000, CACHE_MB));
```

```output
weights in 16 bits
  decode x1: read 14200 us, calculate 89 us, limit memory, calculators busy 0%
    70 tokens per second
  decode x16: read 17200 us, calculate 1435 us, limit memory, calculators busy 8%
    930 tokens per second
  decode x100: read 34000 us, calculate 8974 us, limit memory, calculators busy 26%
    2941 tokens per second
  prefill 3000: read 14000 us, calculate 269230 us, limit calculation, calculators busy 100%
weights in 4 bits
  decode x1: read 3700 us, calculate 89 us, limit memory, calculators busy 2%
    270 tokens per second
  decode x16: read 6700 us, calculate 1435 us, limit memory, calculators busy 21%
    2388 tokens per second
  decode x100: read 23500 us, calculate 8974 us, limit memory, calculators busy 38%
    4255 tokens per second
  prefill 3000: read 3500 us, calculate 269230 us, limit calculation, calculators busy 100%
requests that fit in 80 GB: 120
```

**What differs between the languages.** The formula is the same everywhere, but the division is not. `/` cuts off the decimals for whole numbers in Java, C++ and Go. JavaScript needs `Math.floor`, and Python needs `//`. The Java and C++ versions use 64-bit types to be safe: `n * 1_000_000` would overflow a 32-bit integer from 2,148 requests on.

## What goes wrong
- **"The GPU is at 99%, so it is full."** The usage in `nvidia-smi` only says that some program was running during the interval. In the first line of the output above, more than 99% of the calculating power is unused, and the tool still shows nearly 100%. Compare tokens per second with the calculated limit.
- **The data sheet number is not yours.** Some sheets give operations "with sparsity", which is twice the normal value. Others give a value for 8 or 4 bits. Read the footnotes, and use the 16-bit value without sparsity.
- **Weights in CPU memory.** If the model does not fit, some tools keep weights in main memory and send them to the GPU in each step. The connection, PCIe 4.0 with 16 lanes, carries about 32 GB per second in each direction. Sending all 28 GB for each token takes nearly a second instead of 14 ms.
- **Out of memory under load only.** The weights fit, the test with one user works, and long chats crash it. The cache grows with users × length.

| Limit | What helps |
|---|---|
| Memory bandwidth | Larger batches, fewer bits, smaller cache, [[speculative-decoding]] |
| Calculation | Prefix caching, shorter prompts, 8-bit calculation, more GPUs |
| VRAM | Fewer bits, shorter context, splitting the model over GPUs |

## One level deeper
**FlashAttention** is the best-known use of this thinking. Normal attention writes a table of all scores, tokens × tokens for each head. With 16,384 tokens, 40 heads and 2 bytes that is 21.5 GB for one layer, and it travels over the bus several times. FlashAttention calculates the table in tiles that fit into the on-chip memory, and never stores the whole table.

The difficulty is softmax, which needs the sum over a complete row. The answer is a running result. Say that the first tile has the weights 2 and 1 for the values 10 and 40: average 20, sum 3. The next tile has weight 1 for the value 60. The new average is (20 × 3 + 60) ÷ 4 = 30, exactly as if all three had been there at once. A running maximum keeps the exponentials in a safe range.

So the result is **exact**, apart from rounding. The number of operations still grows with the square of the length. Only the traffic and the extra memory shrink.

A second subtle point: a larger batch does not always turn decode into compute-bound work. In our example each extra request adds 0.2 ms of reading (0.4 GB), but only 0.09 ms of calculation. The balance never comes. Batching wins because it shares the weights, and the gain ends when the caches dominate. With short chats this changes. The cache takes 0.2 MB per token, so below about 900 tokens a request adds less reading than calculation. With 500 tokens per request it adds 0.05 ms against 0.09 ms, and from about 350 requests on the same server is compute-bound.

## Check yourself
? What does "memory-bound" mean?
! The time to read the data from memory is longer than the time to calculate with it. The calculators wait. More operations per second would not help, but more bandwidth or fewer bytes would.

? Why is prefill limited by calculation and decode by memory, although both use the same weights?
! Prefill sends many tokens through the weights in one pass, so each byte read is used many times. A decode step sends one token per request, so each byte is used only a few times.

? A new card has the same bandwidth and twice the operations per second. Which product gets faster: a chat with short prompts, or a tool that summarises long contracts?
! The summary tool. It spends most of its time on prefill, which is limited by calculation. The chat is mostly decode and stays at the same bandwidth limit.

? Does FlashAttention make attention cheaper than quadratic?
! No. It does the same number of operations. It avoids writing and reading the large score table, so it needs less traffic and less memory.

? After a change to 4-bit weights, a laptop user reports four times the speed, but the busy server gains only about 45%. Why?
! With one user nearly all reading is weights, and they became four times smaller. On the server, the caches of many requests make up most of the reading, and they did not change.
