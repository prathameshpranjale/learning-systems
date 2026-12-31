short: Attention lets each token collect information from other tokens. Its query is compared with their keys, and the scores decide how much of each value it takes.
lessons: llm-rag/7, llm-architecture/2, llm-architecture/0
---
## In plain words
You enter a library with a question in your head. Every book has a label on its back and text inside. You compare your question with all labels. Then you read a lot from the books whose labels fit well, a little from the others, and leave with a mix of what you read.

In **attention**, the question is the **query** (Q), the label is the **key** (K) and the text inside is the **value** (V). Each token compares its query with the keys of the tokens it may see, turns the scores into weights that add up to 1, and takes the weighted average of their values.

## Why it exists
A token enters the model as an [[embedding]]: a list of numbers that is the same in every sentence. But the meaning depends on the neighbours. In "the bowl fell off the shelf because it was round", the vector for "it" says nothing about bowls or shelves. The information must come from other tokens.

Before 2017, most language models were recurrent networks. They read a text from left to right and kept one state of fixed size. This has two problems:

- **Distance.** A fact from 500 words ago must survive 500 updates of the same small state.
- **No parallel work.** Step 500 needs the result of step 499, so a GPU with thousands of units mostly waits.

Attention creates a direct path between any two tokens. And in training, all positions are computed at once with a few large matrix products (see [[matrix-rank|matrix multiplication]]).

## How it works
```graph
node Token vectors 0 1
node Queries 1 0
node Keys 1 1
node Values 1 2
node Weights 2 0
node Output 3 2
Token vectors -> Queries: × Wq
Token vectors -> Keys: × Wk
Token vectors -> Values: × Wv
Queries -> Weights: compare
Keys -> Weights
Weights -> Output: how much
Values -> Output: of what
```

1. **Project.** Three learned matrices, Wq, Wk and Wv, turn each token vector into a query, a key and a value. The matrices are the same for all tokens.
2. **Compare.** The score of a pair is the dot product of query and key: multiply the numbers place by place and add. A large result means "this fits".
3. **Scale.** Divide by √d, where d is how many numbers a key has.
4. **Mask.** In a model that writes text, replace the scores of all later tokens by minus infinity.
5. **Weigh.** [[softmax]] turns the scores of each query into weights. Minus infinity becomes exactly 0.
6. **Mix.** Multiply each value by its weight and add them.

In one line: `softmax(Q Kᵀ / √d + mask) V`.

### Why three roles?
What a token looks for is not what it offers. "It" looks for a noun, but it is no noun. With one shared vector for both, the score of A for B would always equal the score of B for A. The value is separate again, because a good label is not the same as useful content.

### Why divide by √d?
Suppose the numbers in q and k are independent, with mean 0 and variance 1. Then their dot product has variance d. For d = 64 typical scores are around ±8. Softmax would give nearly everything to one token, and its gradient would be close to 0. The division brings the variance back to 1.

### The causal mask
Each token sees only itself and earlier tokens. This lets the model train on all positions of a text at once, because no position can see its own answer.

```cells
Token 1 sees: *1, -, -, -
Token 2 sees: *1, *2, -, -
Token 3 sees: *1, *2, *3, -
Token 4 sees: *1, *2, *3, *4
```

## Worked example
"It" looks back at the text. We follow three tokens. The numbers are invented and small. Each key has 4 numbers, so the scale is √4 = 2. The query of "it" is [1, 2, 0, 1].

| Token | Key | Dot product | ÷ 2 | Weight | Value |
|---|---|---|---|---|---|
| bowl | [2, 2, 1, 0] | 2 + 4 + 0 + 0 = 6 | 3 | 0.844 | [4, 0] |
| shelf | [2, 0, 1, 0] | 2 + 0 + 0 + 0 = 2 | 1 | 0.114 | [0, 4] |
| it | [0, 0, 3, 0] | 0 | 0 | 0.042 | [1, 1] |

The output is 0.844 × [4, 0] + 0.114 × [0, 4] + 0.042 × [1, 1] = **[3.42, 0.50]**. The new vector for "it" now consists mostly of information about the bowl.

Without the scale, the scores 6, 2 and 0 give the weights 0.980, 0.018 and 0.002. The shelf has almost disappeared, although its key fits partly.

## In code
The program runs attention over three tokens with a causal mask. Then it changes the **last** token and checks whether the outputs of the first two tokens move. The matrices are written by hand, a real model learns them.

```python
import math

WQ, WK, WV = [[1, 1], [0, 1]], [[1, 0], [1, 1]], [[2, 0], [0, 2]]

def matmul(a, b):
    return [[sum(x * y for x, y in zip(row, col)) for col in zip(*b)] for row in a]

def softmax(z):
    top = max(z)
    powers = [math.exp(x - top) for x in z]
    total = sum(powers)
    return [p / total for p in powers]

def attention(x, causal):
    q, k, v = matmul(x, WQ), matmul(x, WK), matmul(x, WV)
    weights = []
    for i in range(len(x)):
        scores = []
        for j in range(len(x)):
            s = sum(a * b for a, b in zip(q[i], k[j])) / math.sqrt(len(k[j]))
            scores.append(-math.inf if causal and j > i else s)   # e^-infinity = 0
        weights.append(softmax(scores))
    return weights, matmul(weights, v)

def text_of(row):
    return " ".join(f"{x:.3f}" for x in row)

text = [[1, 0], [0, 1], [1, 1]]
changed = [[1, 0], [0, 1], [3, 0]]      # only the last token is different
weights, out = attention(text, True)
for i in range(3):
    print(f"token {i + 1}: weights {text_of(weights[i])}, output {text_of(out[i])}")
for mask, causal in (("yes", True), ("no", False)):
    same = attention(text, causal)[1][:2] == attention(changed, causal)[1][:2]
    print(f"mask: {mask}, first two outputs stay the same:", "yes" if same else "no")
```

```java
import java.util.*;

public class Main {
    static final double[][] WQ = {{1, 1}, {0, 1}}, WK = {{1, 0}, {1, 1}}, WV = {{2, 0}, {0, 2}};

    static double[][] matmul(double[][] a, double[][] b) {
        double[][] out = new double[a.length][b[0].length];
        for (int i = 0; i < a.length; i++)
            for (int j = 0; j < b[0].length; j++)
                for (int k = 0; k < b.length; k++) out[i][j] += a[i][k] * b[k][j];
        return out;
    }
    static double[] softmax(double[] z) {
        double top = Arrays.stream(z).max().getAsDouble();
        double sum = Arrays.stream(z).map(x -> Math.exp(x - top)).sum();
        return Arrays.stream(z).map(x -> Math.exp(x - top) / sum).toArray();
    }
    record Result(double[][] weights, double[][] out) {}

    static Result attention(double[][] x, boolean causal) {
        double[][] q = matmul(x, WQ), k = matmul(x, WK), weights = new double[x.length][x.length];
        for (int i = 0; i < x.length; i++) {
            for (int j = 0; j < x.length; j++) {
                double s = q[i][0] * k[j][0] + q[i][1] * k[j][1];
                weights[i][j] = causal && j > i ? Double.NEGATIVE_INFINITY : s / Math.sqrt(2);
            }
            weights[i] = softmax(weights[i]);              // e^-infinity = 0
        }
        return new Result(weights, matmul(weights, matmul(x, WV)));
    }

    public static void main(String[] args) {
        double[][] text = {{1, 0}, {0, 1}, {1, 1}};
        double[][] changed = {{1, 0}, {0, 1}, {3, 0}};     // only the last token is different
        Result r = attention(text, true);
        for (int i = 0; i < 3; i++) {
            double[] w = r.weights()[i], o = r.out()[i];
            System.out.printf(Locale.ROOT, "token %d: weights %.3f %.3f %.3f, output %.3f %.3f%n",
                i + 1, w[0], w[1], w[2], o[0], o[1]);
        }
        for (boolean causal : new boolean[]{true, false}) {
            double[][] a = attention(text, causal).out(), b = attention(changed, causal).out();
            boolean same = Arrays.equals(a[0], b[0]) && Arrays.equals(a[1], b[1]);
            System.out.println("mask: " + (causal ? "yes" : "no")
                + ", first two outputs stay the same: " + (same ? "yes" : "no"));
        }
    }
}
```

```cpp
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <limits>
#include <vector>
using Vec = std::vector<double>;
using Mat = std::vector<Vec>;
const Mat WQ{{1, 1}, {0, 1}}, WK{{1, 0}, {1, 1}}, WV{{2, 0}, {0, 2}};

Mat matmul(const Mat& a, const Mat& b) {
    Mat out(a.size(), Vec(b[0].size()));
    for (size_t i = 0; i < a.size(); i++)
        for (size_t j = 0; j < b[0].size(); j++)
            for (size_t k = 0; k < b.size(); k++) out[i][j] += a[i][k] * b[k][j];
    return out;
}
void softmax(Vec& z) {
    double top = *std::max_element(z.begin(), z.end()), sum = 0;
    for (double& x : z) sum += x = std::exp(x - top);
    for (double& x : z) x /= sum;
}
struct Result { Mat weights, out; };

Result attention(const Mat& x, bool causal) {
    Mat q = matmul(x, WQ), k = matmul(x, WK), w(x.size(), Vec(x.size()));
    for (size_t i = 0; i < x.size(); i++) {
        for (size_t j = 0; j < x.size(); j++) {
            double s = q[i][0] * k[j][0] + q[i][1] * k[j][1];
            w[i][j] = causal && j > i ? -std::numeric_limits<double>::infinity() : s / std::sqrt(2);
        }
        softmax(w[i]);                                  // e^-infinity = 0
    }
    return {w, matmul(w, matmul(x, WV))};
}

int main() {
    Mat text{{1, 0}, {0, 1}, {1, 1}}, changed{{1, 0}, {0, 1}, {3, 0}};  // only the last differs
    auto [weights, out] = attention(text, true);
    for (size_t i = 0; i < 3; i++)
        std::printf("token %zu: weights %.3f %.3f %.3f, output %.3f %.3f\n", i + 1,
                    weights[i][0], weights[i][1], weights[i][2], out[i][0], out[i][1]);
    for (bool causal : {true, false}) {
        Mat a = attention(text, causal).out, b = attention(changed, causal).out;
        bool same = a[0] == b[0] && a[1] == b[1];
        std::printf("mask: %s, first two outputs stay the same: %s\n",
                    causal ? "yes" : "no", same ? "yes" : "no");
    }
}
```

```go
package main

import (
	"fmt"
	"math"
)

type vec [2]float64

var wq, wk, wv = [2]vec{{1, 1}, {0, 1}}, [2]vec{{1, 0}, {1, 1}}, [2]vec{{2, 0}, {0, 2}}

func project(x [3]vec, w [2]vec) (out [3]vec) {
	for i, r := range x {
		out[i] = vec{r[0]*w[0][0] + r[1]*w[1][0], r[0]*w[0][1] + r[1]*w[1][1]}
	}
	return
}

func attention(x [3]vec, causal bool) (weights [3][3]float64, out [3]vec) {
	q, k, v := project(x, wq), project(x, wk), project(x, wv)
	for i := range x {
		sum := 0.0
		for j := range x {
			s := (q[i][0]*k[j][0] + q[i][1]*k[j][1]) / math.Sqrt(2)
			if causal && j > i {
				s = math.Inf(-1) // e^-infinity = 0
			}
			weights[i][j] = math.Exp(s) // the scores are small, so no overflow here
			sum += weights[i][j]
		}
		for j := range x {
			weights[i][j] /= sum
			out[i][0] += weights[i][j] * v[j][0]
			out[i][1] += weights[i][j] * v[j][1]
		}
	}
	return
}

func main() {
	text := [3]vec{{1, 0}, {0, 1}, {1, 1}}
	changed := [3]vec{{1, 0}, {0, 1}, {3, 0}} // only the last token is different
	weights, out := attention(text, true)
	for i, w := range weights {
		fmt.Printf("token %d: weights %.3f %.3f %.3f", i+1, w[0], w[1], w[2])
		fmt.Printf(", output %.3f %.3f\n", out[i][0], out[i][1])
	}
	yesNo := map[bool]string{true: "yes", false: "no"}
	for _, causal := range []bool{true, false} {
		_, a := attention(text, causal)
		_, b := attention(changed, causal)
		same := a[0] == b[0] && a[1] == b[1] // arrays can be compared directly
		fmt.Printf("mask: %s, first two outputs stay the same: %s\n", yesNo[causal], yesNo[same])
	}
}
```

```js
const WQ = [[1, 1], [0, 1]], WK = [[1, 0], [1, 1]], WV = [[2, 0], [0, 2]];

const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const matmul = (a, b) => a.map((row) => b[0].map((_, j) => dot(row, b.map((r) => r[j]))));

function softmax(z) {
  const top = Math.max(...z), powers = z.map((x) => Math.exp(x - top));
  const sum = powers.reduce((a, b) => a + b, 0);
  return powers.map((p) => p / sum);
}

function attention(x, causal) {
  const q = matmul(x, WQ), k = matmul(x, WK), v = matmul(x, WV);
  const weights = q.map((qi, i) => softmax(k.map((kj, j) =>
    causal && j > i ? -Infinity : dot(qi, kj) / Math.sqrt(kj.length)))); // e^-infinity = 0
  return { weights, out: matmul(weights, v) };
}

const textOf = (row) => row.map((x) => x.toFixed(3)).join(' ');

const text = [[1, 0], [0, 1], [1, 1]];
const changed = [[1, 0], [0, 1], [3, 0]]; // only the last token is different
const { weights, out } = attention(text, true);
out.forEach((o, i) =>
  console.log(`token ${i + 1}: weights ${textOf(weights[i])}, output ${textOf(o)}`));
for (const causal of [true, false]) {
  const a = attention(text, causal).out, b = attention(changed, causal).out;
  const same = [0, 1].every((i) => a[i].every((x, j) => x === b[i][j]));
  console.log(`mask: ${causal ? 'yes' : 'no'}, first two outputs stay the same:`,
    same ? 'yes' : 'no');
}
```

```output
token 1: weights 1.000 0.000 0.000, output 2.000 0.000
token 2: weights 0.330 0.670 0.000, output 0.660 1.340
token 3: weights 0.074 0.306 0.620, output 1.389 1.851
mask: yes, first two outputs stay the same: yes
mask: no, first two outputs stay the same: no
```

**What differs between the languages.** The mathematics is the same, and all five spell out the loops that a library hides. In PyTorch the whole function is one call, `scaled_dot_product_attention`, and `is_causal=True` sets the mask. The yes/no lines compare floating point numbers for exact equality. That is safe here only because both runs do exactly the same operations on the same numbers.

## What goes wrong
- **The mask is missing or shifted by one.** Training loss falls far too low, because the model reads the answer. In use it writes nonsense. Test: change the last token and check that earlier outputs stay the same, as above.
- **The mask is applied after the softmax.** The weights of the visible tokens then no longer add up to 1. Put minus infinity into the scores before the softmax.
- **Padding is not masked.** Short texts in a batch are filled with empty tokens. Without a padding mask, real tokens collect from them, and the answer changes with the batch.
- **All scores of a row are masked.** Softmax over nothing but minus infinity gives NaN. Let each token see at least itself.
- **Weights are read as an explanation.** A high weight says where information came from in one layer. It does not prove why the model gave its answer.

## One level deeper
**The cost grows with the square of the length.** Each token is compared with each other token. For 1,000 tokens a full table has 1 million entries, for 100,000 tokens 10 billion, per head and per layer. FlashAttention gives the same result, but never writes the full table to the main GPU memory. It works in small blocks. See [[gpu-limits]].

**The mask makes caching possible.** Because later tokens cannot change earlier ones, the keys and values of old tokens stay valid while the model writes. That is the [[kv-cache]].

**Attention has no sense of order.** Swap two keys together with their values, and the sum is the same. Order must be added, see [[positional-encoding]].

**Self-attention and cross-attention** differ only in the source. In self-attention Q, K and V come from the same text. In cross-attention the queries come from the text being written, and K and V from another source, for example the sentence to translate.

Real models run several attentions side by side: [[multi-head-attention]].

## Check yourself
? What do query, key and value stand for?
! The query says what a token looks for. The key says what a token offers for comparison. The value is the content that is passed on. Query and key decide the weights, the value is what gets mixed.

? Why must the mask use minus infinity and not 0?
! The mask acts on scores before the softmax. A score of 0 is an ordinary score and gives e⁰ = 1, so the token would still get weight. Minus infinity gives exactly 0.

? What happens if you remove the division by √d in a model with d = 64?
! Typical scores become 8 times larger. Softmax gives almost all weight to one token, its gradient becomes tiny, and training is slow or fails.

? A model has an excellent training loss, but it generates nonsense. What do you test first?
! Whether a position can see later tokens. Change the last token of an input and compare the earlier outputs. If they change, the causal mask is missing or wrong, and the model has learned to copy the answer.
