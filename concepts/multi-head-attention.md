short: Multi-head attention runs several small attentions side by side, so one token can look at different places for different reasons. Grouped-query attention lets heads share keys and values to save memory.
lessons: llm-architecture/4, llm-architecture/0, llm-rag/7
---
## In plain words
You must judge a used car. One friend looks only at the engine, one at the papers, one at the paint. Each comes back with a short note. You put the notes next to each other and form one opinion. One friend who looks at everything at once would bring back a vague average.

**Multi-head attention** runs several small [[attention|attentions]] side by side. Each one is called a **head**. Every head reads the whole vector of a token, but makes its own short query, key and value from it. The results are joined, and one more matrix mixes them.

## Why it exists
One attention gives each token **one** list of weights that adds up to 1. But a token often needs several things at once. In "Yesterday the dog barked", the word "barked" needs to know *who* (dog) and *when* (yesterday). A single head must split its one budget between them. The output is one blend, and nobody can tell which part came from where.

Several heads have several budgets. One can put 90% on "dog" while another puts 97% on "yesterday".

You could run several attentions of full size, but that multiplies the work. The trick is to make each head **smaller**. Eight heads of one eighth of the width cost about as much as one full head.

## How it works
```graph
node Token vector 0 1
node Head 1 1 0
node Head 2 1 1
node Head 3 1 2
node Join 2 1
node Output matrix 3 1
Token vector -> Head 1: own Q, K, V
Token vector -> Head 2
Token vector -> Head 3
Head 1 -> Join
Head 2 -> Join
Head 3 -> Join
Join -> Output matrix: mix
```

1. Multiply the token vectors by Wq, Wk and Wv, as in one attention.
2. **Split** each result into h parts. A vector of 512 numbers with 8 heads gives 8 parts of 64. The token vector itself is not cut: each number of a query was computed from all 512 numbers of the token, so every head can use all of them.
3. Each head computes its scores, divides by the square root of **its own** size (√64, not √512), applies the [[softmax]] and mixes its values.
4. **Join** the h results. The length is 512 again.
5. Multiply by the output matrix Wo. Without it, the numbers of head 1 would always stay in the same places and never meet those of head 2.

In code, the split needs no calculation. `(tokens, 512)` is read as `(tokens, 8, 64)`, and then the first two dimensions are swapped: `(8, tokens, 64)`. A GPU then calculates all heads in one operation.

### Do more heads need more weights?
No. With a fixed vector size, Wq has 512 × 512 numbers whether you cut the result into 8 or 16 parts. You get more tables of attention weights, each made from shorter vectors.

### Sharing keys and values
While a model writes, it keeps the keys and values of all earlier tokens in the [[kv-cache]]. This cache often limits how many users fit on a GPU. Queries are not stored. So the idea is: keep all query heads, but let several of them use the same key and value head.

```cells
Query head: Q1, Q2, Q3, Q4, Q5, Q6
Multi-head (6 KV): *KV1, KV2, *KV3, KV4, *KV5, KV6
Grouped-query (2 KV): *KV1, *KV1, *KV1, KV2, KV2, KV2
Multi-query (1 KV): *KV1, *KV1, *KV1, *KV1, *KV1, *KV1
```

**Grouped-query attention** (GQA) is the compromise between the other two.

## Worked example
"barked" has a query of 4 numbers, and there are 2 heads of 2 numbers. The numbers are chosen by hand. Head 1 looks for an actor, head 2 for a time.

| Token | Key for head 1 | Key for head 2 |
|---|---|---|
| yesterday | [0, 1] | [0, 2] |
| dog | [2, 0] | [1, 0] |
| barked | [0, 0] | [0, 0] |

The query is [2, 0] for head 1 and [0, 3] for head 2. The scale is √2 = 1.414.

| | yesterday | dog | barked |
|---|---|---|---|
| Head 1, dot product | 0 | 4 | 0 |
| Head 1, weight | 0.053 | **0.894** | 0.053 |
| Head 2, dot product | 6 | 0 | 0 |
| Head 2, weight | **0.972** | 0.014 | 0.014 |

Now use the same numbers as **one** head of size 4. The dot products are added: 6, 4 and 0. The scale is √4 = 2, so the scores are 3, 2 and 0, and the weights are 0.705, 0.259 and 0.035. The two questions are mixed, and "dog" gets only a quarter of the attention.

## In code
First the example above, with two heads and with one. Then the cost of sharing, for an invented model with vectors of 2,048 numbers, 16 query heads, 24 layers and 2 bytes per number.

```python
import math

QUERY = [2, 0, 0, 3]
KEYS = [[0, 1, 0, 2], [2, 0, 1, 0], [0, 0, 0, 0]]       # yesterday, dog, barked
VALUES = [[0, 0, 0, 5], [5, 0, 0, 0], [1, 1, 1, 1]]

def attend(heads):
    size, joined = len(QUERY) // heads, []
    for h in range(heads):
        part = slice(h * size, (h + 1) * size)          # the numbers of this head
        scores = [sum(a * b for a, b in zip(QUERY[part], k[part])) / math.sqrt(size)
                  for k in KEYS]
        powers = [math.exp(s) for s in scores]
        total = sum(powers)
        weights = [p / total for p in powers]
        print(f"  head {h + 1} weights:", *(f"{w:.3f}" for w in weights))
        for column in zip(*(v[part] for v in VALUES)):
            joined.append(sum(w * x for w, x in zip(weights, column)))
    print("  joined output:", *(f"{x:.3f}" for x in joined))

for heads in (2, 1):
    print("heads:", heads)
    attend(heads)

d, query_heads, layers, number_bytes = 2048, 16, 24, 2
size = d // query_heads
for kv_heads in (16, 4, 1):
    weights = 2 * d * d + 2 * d * kv_heads * size       # Wq and Wo, then Wk and Wv
    cache = 2 * layers * kv_heads * size * number_bytes # one key and one value per layer
    print(f"KV heads {kv_heads}: {weights} weights per layer, {cache // 1024} KiB per token")
```

```java
import java.util.*;

public class Main {
    static final double[] QUERY = {2, 0, 0, 3};
    // yesterday, dog, barked
    static final double[][] KEYS = {{0, 1, 0, 2}, {2, 0, 1, 0}, {0, 0, 0, 0}};
    static final double[][] VALUES = {{0, 0, 0, 5}, {5, 0, 0, 0}, {1, 1, 1, 1}};

    static String text(double[] v) {
        var parts = new StringJoiner(" ");
        for (double x : v) parts.add(String.format(Locale.ROOT, "%.3f", x));
        return parts.toString();
    }
    static void attend(int heads) {
        int size = QUERY.length / heads;
        double[] joined = new double[QUERY.length];
        for (int h = 0; h < heads; h++) {
            int from = h * size, to = from + size;         // the numbers of this head
            double[] w = new double[KEYS.length];
            for (int t = 0; t < w.length; t++) {
                double dot = 0;
                for (int i = from; i < to; i++) dot += QUERY[i] * KEYS[t][i];
                w[t] = Math.exp(dot / Math.sqrt(size));
            }
            double sum = Arrays.stream(w).sum();
            for (int t = 0; t < w.length; t++) {
                w[t] /= sum;
                for (int i = from; i < to; i++) joined[i] += w[t] * VALUES[t][i];
            }
            System.out.println("  head " + (h + 1) + " weights: " + text(w));
        }
        System.out.println("  joined output: " + text(joined));
    }

    public static void main(String[] args) {
        for (int heads : new int[]{2, 1}) {
            System.out.println("heads: " + heads);
            attend(heads);
        }
        int d = 2048, queryHeads = 16, layers = 24, numberBytes = 2, size = d / queryHeads;
        for (int kvHeads : new int[]{16, 4, 1}) {
            int weights = 2 * d * d + 2 * d * kvHeads * size;        // Wq and Wo, then Wk and Wv
            int cache = 2 * layers * kvHeads * size * numberBytes;   // key and value per layer
            System.out.println("KV heads " + kvHeads + ": " + weights + " weights per layer, "
                + cache / 1024 + " KiB per token");
        }
    }
}
```

```cpp
#include <array>
#include <cmath>
#include <cstdio>
using Row = std::array<double, 4>;

constexpr Row QUERY{2, 0, 0, 3};
constexpr Row KEYS[]{{0, 1, 0, 2}, {2, 0, 1, 0}, {0, 0, 0, 0}};   // yesterday, dog, barked
constexpr Row VALUES[]{{0, 0, 0, 5}, {5, 0, 0, 0}, {1, 1, 1, 1}};

void attend(int heads) {
    const int size = 4 / heads;
    Row joined{};
    for (int h = 0; h < heads; h++) {
        const int from = h * size, to = from + size;              // the numbers of this head
        double w[3], sum = 0;
        for (int t = 0; t < 3; t++) {
            double dot = 0;
            for (int i = from; i < to; i++) dot += QUERY[i] * KEYS[t][i];
            sum += w[t] = std::exp(dot / std::sqrt(size));
        }
        for (int t = 0; t < 3; t++) {
            w[t] /= sum;
            for (int i = from; i < to; i++) joined[i] += w[t] * VALUES[t][i];
        }
        std::printf("  head %d weights: %.3f %.3f %.3f\n", h + 1, w[0], w[1], w[2]);
    }
    std::printf("  joined output: %.3f %.3f %.3f %.3f\n",
                joined[0], joined[1], joined[2], joined[3]);
}

int main() {
    for (int heads : {2, 1}) {
        std::printf("heads: %d\n", heads);
        attend(heads);
    }
    const int d = 2048, query_heads = 16, layers = 24, number_bytes = 2, size = d / query_heads;
    for (int kv_heads : {16, 4, 1}) {
        int weights = 2 * d * d + 2 * d * kv_heads * size;        // Wq and Wo, then Wk and Wv
        int cache = 2 * layers * kv_heads * size * number_bytes;  // key and value per layer
        std::printf("KV heads %d: %d weights per layer, %d KiB per token\n",
                    kv_heads, weights, cache / 1024);
    }
}
```

```go
package main

import (
	"fmt"
	"math"
)

var query = [4]float64{2, 0, 0, 3}
var keys = [3][4]float64{{0, 1, 0, 2}, {2, 0, 1, 0}, {0, 0, 0, 0}} // yesterday, dog, barked
var values = [3][4]float64{{0, 0, 0, 5}, {5, 0, 0, 0}, {1, 1, 1, 1}}

func attend(heads int) {
	size := len(query) / heads
	var o [4]float64
	for h := range heads {
		from, to := h*size, (h+1)*size // the numbers of this head
		var w [3]float64
		sum := 0.0
		for t, k := range keys {
			dot := 0.0
			for i := from; i < to; i++ {
				dot += query[i] * k[i]
			}
			w[t] = math.Exp(dot / math.Sqrt(float64(size)))
			sum += w[t]
		}
		for t, v := range values {
			w[t] /= sum
			for i := from; i < to; i++ {
				o[i] += w[t] * v[i]
			}
		}
		fmt.Printf("  head %d weights: %.3f %.3f %.3f\n", h+1, w[0], w[1], w[2])
	}
	fmt.Printf("  joined output: %.3f %.3f %.3f %.3f\n", o[0], o[1], o[2], o[3])
}

func main() {
	for _, heads := range []int{2, 1} {
		fmt.Println("heads:", heads)
		attend(heads)
	}
	const d, queryHeads, layers, numberBytes = 2048, 16, 24, 2
	const size = d / queryHeads
	for _, kv := range []int{16, 4, 1} {
		weights := 2*d*d + 2*d*kv*size                // Wq and Wo, then Wk and Wv
		cache := 2 * layers * kv * size * numberBytes // one key and one value per layer
		fmt.Printf("KV heads %d: %d weights per layer, %d KiB per token\n", kv, weights, cache/1024)
	}
}
```

```js
const QUERY = [2, 0, 0, 3];
const KEYS = [[0, 1, 0, 2], [2, 0, 1, 0], [0, 0, 0, 0]]; // yesterday, dog, barked
const VALUES = [[0, 0, 0, 5], [5, 0, 0, 0], [1, 1, 1, 1]];

const sum = (v) => v.reduce((a, b) => a + b, 0);
const text = (v) => v.map((x) => x.toFixed(3)).join(' ');

function attend(heads) {
  const size = QUERY.length / heads, joined = [];
  for (let h = 0; h < heads; h++) {
    const part = (v) => v.slice(h * size, (h + 1) * size); // the numbers of this head
    const q = part(QUERY);
    const powers = KEYS.map((k) =>
      Math.exp(sum(part(k).map((x, i) => x * q[i])) / Math.sqrt(size)));
    const total = sum(powers), weights = powers.map((p) => p / total);
    console.log(`  head ${h + 1} weights: ${text(weights)}`);
    for (let i = 0; i < size; i++) joined.push(sum(weights.map((w, t) => w * part(VALUES[t])[i])));
  }
  console.log(`  joined output: ${text(joined)}`);
}

for (const heads of [2, 1]) {
  console.log('heads:', heads);
  attend(heads);
}

const d = 2048, queryHeads = 16, layers = 24, numberBytes = 2, size = d / queryHeads;
for (const kv of [16, 4, 1]) {
  const weights = 2 * d * d + 2 * d * kv * size;      // Wq and Wo, then Wk and Wv
  const cache = 2 * layers * kv * size * numberBytes; // one key and one value per layer
  console.log(`KV heads ${kv}: ${weights} weights per layer, ${cache / 1024} KiB per token`);
}
```

```output
heads: 2
  head 1 weights: 0.053 0.894 0.053
  head 2 weights: 0.972 0.014 0.014
  joined output: 4.524 0.053 0.014 4.874
heads: 1
  head 1 weights: 0.705 0.259 0.035
  joined output: 1.333 0.035 0.035 3.562
KV heads 16: 16777216 weights per layer, 192 KiB per token
KV heads 4: 10485760 weights per layer, 48 KiB per token
KV heads 1: 8912896 weights per layer, 12 KiB per token
```

**What differs between the languages.** Python and JavaScript cut out a copy of each part. Java, C++ and Go walk over index ranges and copy nothing, which is close to what a tensor library does: it changes only the description of the shape and leaves the numbers in place. For the cache of a whole text use 64-bit integers in Java and C++: it quickly passes the limit of `int`, about 2.1 billion bytes.

## What goes wrong
- **The vector size cannot be divided by the number of heads.** 512 numbers and 12 heads do not fit. PyTorch stops with an error. Choose a multiple.
- **Reshape in place of transpose.** The shape `(tokens, heads, size)` must become `(heads, tokens, size)`. A plain reshape gives the right shape but mixes numbers of different tokens. There is no error, only a model that learns badly. Test with small, recognisable numbers.
- **The wrong scale.** Dividing by the square root of the full vector size makes the scores too small. With 8 heads they shrink by a factor of √8 = 2.8, so the weights are flatter than they should be, and published weights give wrong results. Use the size of one head.
- **"Same size" models with different memory needs.** Two models with 8 billion weights can differ by four times in cache per user. Compare `num_key_value_heads` in `config.json` before you change models.

| Choose | When |
|---|---|
| Multi-head | Encoders, or short texts: no cache, or a small one |
| Grouped-query | Models that write long texts for many users. The usual choice |
| Multi-query | Memory and speed matter most, and some loss of quality is acceptable |

## One level deeper
**Real numbers.** The original transformer of 2017 used 8 heads of 64 numbers. Llama 2 uses grouped-query attention with 8 KV heads in its 70B model. Llama 3.1 8B has 32 query heads and 8 KV heads.

**An existing model can be converted.** The authors of the GQA paper started from a finished multi-head model. They averaged the key and value heads of each group and continued training with about 5% of the original amount of training. The quality came close to multi-head, and the speed close to multi-query.

**Sharing saves reading, not much arithmetic.** For each new token, the GPU must read the whole cache of that text. Fewer KV heads means less to read, and reading is often the limit, see [[gpu-limits]]. The number of scores stays the same.

**Heads do not have clean jobs.** The example gives each head a clear task. In trained models a few heads do have recognisable roles, but many do not, and roles overlap. Studies removed a large share of the heads of trained models with little loss.

Multi-head attention is one half of the [[transformer-block]]. The other half is the feed-forward layer.

## Check yourself
? Why several heads and not one big one?
! One head has one set of weights with the sum 1, so it must blend all needs of a token. Several heads can look at different tokens at the same time, and the joined vector keeps the results apart.

? A model has vectors of 768 numbers and 12 heads. What is the size of a head, and which number is under the square root?
! 768 ÷ 12 = 64 numbers per head. The scores are divided by √64 = 8.

? Does the number of weights grow if you change from 8 to 16 heads?
! Not with plain multi-head attention and a fixed vector size. The same matrices are cut into more, smaller parts. With grouped-query attention, the number of KV heads does change the size of Wk and Wv.

? You replace a model with another one of the same size. Now only a quarter of the users fit on the GPU. Why?
! The new model probably has more KV heads, for example 32 and not 8. The weights need about the same memory, but the cache per token is four times larger.
