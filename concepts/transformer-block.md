short: The transformer block is the building brick of a language model: attention, then a feed-forward layer. Each part adds a small change to its input. A model is the same block repeated many times.
lessons: llm-architecture/0, llm-architecture/4, llm-architecture/10
---
## In plain words
A draft document goes through an office. In each room, people first ask the authors of related documents for facts. Then each author thinks alone. Nobody rewrites the document. They only add notes in the margin and send it to the next room. After 32 rooms the draft is rich in detail, and the original is still in it.

A **transformer block** is one such room. It has two parts: [[multi-head-attention]], where tokens exchange information, and a [[feed-forward]] layer, which processes each token alone. Each part computes a **change** that is added to its input. A model is a stack of blocks with the same structure and different weights.

## Why it exists
Attention alone is not enough. Its output is a weighted average of values. It moves information but does little with it. The feed-forward layer adds the non-linear step that lets a model compute something new from what was collected.

One block is not enough either. Hard tasks need several steps: first find out what "it" means, then use that. So blocks are stacked, and here two old problems appear:

- **The signal fades.** Training sends the error backwards through all layers. If each of 24 parts passes on 90% of it, only 0.9²⁴ = 8% arrives at the first one.
- **The numbers drift.** Each layer multiplies and adds. After many layers the values are huge or almost 0.

A **residual connection** solves the first problem, and **normalization** the second. (This is not the [[normalization]] of database tables.)

## How it works
```graph
node Input 0 0
node Norm 1 1 1
node Attention 1 2
node Add 1 0 2
node Norm 2 1 3
node Feed-forward 1 4
node Add 2 0 4
Input -> Add 1: copy
Input -> Norm 1
Norm 1 -> Attention
Attention -> Add 1: change
Add 1 -> Add 2: copy
Add 1 -> Norm 2
Norm 2 -> Feed-forward
Feed-forward -> Add 2: change
```

As two lines of code:

```
x = x + attention(norm1(x))
x = x + feed_forward(norm2(x))
```

### The residual connection
The left side of the picture is a straight road from input to output. The parts on the right only add to it. A block that has nothing to add can give a change of 0, and the text passes unharmed. And in training, an addition sends the error back unchanged to both sides. Even the first block gets a clear signal.

People call the straight road the *residual stream*. Each block reads from it and writes to it. So the vector length must be the same everywhere.

### The normalization
**LayerNorm** takes the vector of **one token**, subtracts the mean, divides by the standard deviation, and applies a learned scale and shift. **RMSNorm** skips the mean. It divides by the root mean square: square all numbers, take the average, take the root. Then it applies a learned scale too. It is cheaper and works about as well. Both ignore all other tokens.

### Before or after?
The first transformer normalized after each addition (*post-norm*). Then the norm stands on the straight road and changes the signal in every block. GPT-2 moved it to the start of each part (*pre-norm*), as in the picture, so the road stays free. Deep pre-norm stacks are easier to train. They need one more norm after the last block, because the sum on the road keeps growing.

## Worked example
Follow one token with four numbers. The norm is RMSNorm, with its learned scale left at 1. The results of attention and feed-forward are invented, the rest you can check.

| Step | Vector |
|---|---|
| Input | [3, −1, 2, 1] |
| Root mean square | √((9 + 1 + 4 + 1) ÷ 4) = √3.75 = 1.936 |
| After norm 1 | [1.549, −0.516, 1.033, 0.516] |
| Change from attention | [0.4, 0.1, −0.4, 0.3] |
| Input + change | [3.4, −0.9, 1.6, 1.3] |
| After norm 2 (÷ 2.038) | [1.668, −0.442, 0.785, 0.638] |
| Change from feed-forward | [−0.2, 0.5, 0.1, −0.3] |
| **Output** | [3.2, −0.4, 1.7, 1.0] |

The change is added to the vector **before** the norm, not to the normalized one. The output is still close to the input.

Where are the weights? Count GPT-2 small: vectors of 768 numbers and 12 blocks.

| Part of one block | Calculation | Weights |
|---|---|---|
| Attention | 4 × 768 × 768 + 4 × 768 | 2,362,368 |
| Feed-forward | 2 × 768 × 3,072 + 3,072 + 768 | 4,722,432 |
| Two norms | 2 × 2 × 768 | 3,072 |
| **One block** | | **7,087,872** |

The small terms after the plus signs are *biases*: one extra number that is added to each output. Two thirds of the weights are in the feed-forward layer. Twelve blocks have 85,054,464 weights. With the token table (50,257 × 768), the position table (1,024 × 768) and the last norm (1,536), the model has 124,439,808. The output layer adds nothing, because GPT-2 uses the token table a second time there.

## In code
A tiny pre-norm block with vectors of two numbers. Attention uses the token vectors directly as Q, K and V, and a "gain" stands for the output matrix of each part. The program tests two claims: with a gain of 0 the block changes nothing, and only attention carries news from token 1 to token 3.

```python
import math

W1, W2 = [[1, -1, 0, 2], [0, 1, 1, -1]], [[1, 0], [0, 1], [1, -1], [0, 1]]

def norm(v):                                    # RMSNorm: divide by the typical size
    size = math.sqrt(sum(x * x for x in v) / len(v))
    return [x / size for x in v]

def attention(x):                               # Q = K = V = x keeps the program short
    out = []
    for i, q in enumerate(x):
        powers = [math.exp(sum(a * b for a, b in zip(q, k)) / math.sqrt(2)) for k in x[:i + 1]]
        out.append([sum(p * v[c] for p, v in zip(powers, x)) / sum(powers) for c in range(2)])
    return out

def feed_forward(v):                            # 2 numbers become 4, then 2 again
    wide = [max(0, v[0] * a + v[1] * b) for a, b in zip(*W1)]
    return [sum(w * row[c] for w, row in zip(wide, W2)) for c in range(2)]

def block(x, attention_gain, forward_gain):     # a gain stands for an output matrix
    change = attention([norm(v) for v in x])
    x = [[a + attention_gain * b for a, b in zip(v, c)] for v, c in zip(x, change)]
    change = [feed_forward(norm(v)) for v in x]
    return [[a + forward_gain * b for a, b in zip(v, c)] for v, c in zip(x, change)]

text = [[3, 1], [1, 2], [-1, 1]]
changed = [[-2, 4], [1, 2], [-1, 1]]            # only the first token is different
for i, v in enumerate(block(text, 0.5, 0.5)):
    print(f"token {i + 1}: {v[0]:.3f} {v[1]:.3f}")
print("gains 0, output equals input:", "yes" if block(text, 0, 0) == text else "no")
for name, gain in (("feed-forward only", 0), ("with attention", 0.5)):
    same = block(text, gain, 0.5)[2] == block(changed, gain, 0.5)[2]
    print(f"{name}, token 3 notices the change:", "no" if same else "yes")
```

```java
import java.util.*;

public class Main {
    static final double[][] W1 = {{1, -1, 0, 2}, {0, 1, 1, -1}};
    static final double[][] W2 = {{1, 0}, {0, 1}, {1, -1}, {0, 1}};

    static double[] norm(double[] v) {                 // RMSNorm: divide by the typical size
        double size = Math.sqrt((v[0] * v[0] + v[1] * v[1]) / 2);
        return new double[]{v[0] / size, v[1] / size};
    }
    static double[] attention(double[][] x, int i) {   // Q = K = V = x keeps the program short
        double[] out = new double[2];
        double sum = 0;
        for (int j = 0; j <= i; j++) {
            double p = Math.exp((x[i][0] * x[j][0] + x[i][1] * x[j][1]) / Math.sqrt(2));
            sum += p;
            for (int c = 0; c < 2; c++) out[c] += p * x[j][c];
        }
        return new double[]{out[0] / sum, out[1] / sum};
    }
    static double[] feedForward(double[] v) {          // 2 numbers become 4, then 2 again
        double[] out = new double[2];
        for (int k = 0; k < 4; k++) {
            double wide = Math.max(0, v[0] * W1[0][k] + v[1] * W1[1][k]);
            for (int c = 0; c < 2; c++) out[c] += wide * W2[k][c];
        }
        return out;
    }
    static double[] add(double[] v, double[] change, double gain) { // gain = an output matrix
        return new double[]{v[0] + gain * change[0], v[1] + gain * change[1]};
    }
    static double[][] block(double[][] x, double attentionGain, double forwardGain) {
        double[][] n = Arrays.stream(x).map(Main::norm).toArray(double[][]::new), out = x.clone();
        for (int i = 0; i < x.length; i++) {
            out[i] = add(x[i], attention(n, i), attentionGain);
            out[i] = add(out[i], feedForward(norm(out[i])), forwardGain);
        }
        return out;
    }

    public static void main(String[] args) {
        double[][] text = {{3, 1}, {1, 2}, {-1, 1}};
        double[][] changed = {{-2, 4}, {1, 2}, {-1, 1}};    // only the first token is different
        double[][] y = block(text, 0.5, 0.5);
        for (int i = 0; i < 3; i++)
            System.out.printf(Locale.ROOT, "token %d: %.3f %.3f%n", i + 1, y[i][0], y[i][1]);
        boolean equal = Arrays.deepEquals(block(text, 0, 0), text);
        System.out.println("gains 0, output equals input: " + (equal ? "yes" : "no"));
        for (double gain : new double[]{0, 0.5}) {
            boolean same = Arrays.equals(block(text, gain, 0.5)[2], block(changed, gain, 0.5)[2]);
            System.out.println((gain == 0 ? "feed-forward only" : "with attention")
                + ", token 3 notices the change: " + (same ? "no" : "yes"));
        }
    }
}
```

```cpp
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdio>
using Vec = std::array<double, 2>;
using Text = std::array<Vec, 3>;
constexpr double W1[2][4]{{1, -1, 0, 2}, {0, 1, 1, -1}}, W2[4][2]{{1, 0}, {0, 1}, {1, -1}, {0, 1}};

Vec norm(Vec v) {                              // RMSNorm: divide by the typical size
    double size = std::sqrt((v[0] * v[0] + v[1] * v[1]) / 2);
    return {v[0] / size, v[1] / size};
}
Vec attention(const Text& x, size_t i) {       // Q = K = V = x keeps the program short
    Vec out{};
    double sum = 0;
    for (size_t j = 0; j <= i; j++) {
        double p = std::exp((x[i][0] * x[j][0] + x[i][1] * x[j][1]) / std::sqrt(2));
        sum += p;
        for (int c = 0; c < 2; c++) out[c] += p * x[j][c];
    }
    return {out[0] / sum, out[1] / sum};
}
Vec feed_forward(Vec v) {                      // 2 numbers become 4, then 2 again
    Vec out{};
    for (int k = 0; k < 4; k++) {
        double wide = std::max(0.0, v[0] * W1[0][k] + v[1] * W1[1][k]);
        for (int c = 0; c < 2; c++) out[c] += wide * W2[k][c];
    }
    return out;
}
Vec add(Vec v, Vec change, double gain) {      // the gain stands for an output matrix
    return {v[0] + gain * change[0], v[1] + gain * change[1]};
}
Text block(Text x, double attention_gain, double forward_gain) {
    const Text n{norm(x[0]), norm(x[1]), norm(x[2])};
    for (size_t i = 0; i < x.size(); i++) {
        x[i] = add(x[i], attention(n, i), attention_gain);
        x[i] = add(x[i], feed_forward(norm(x[i])), forward_gain);
    }
    return x;
}

int main() {
    const Text text{{{3, 1}, {1, 2}, {-1, 1}}};
    const Text changed{{{-2, 4}, {1, 2}, {-1, 1}}};      // only the first token is different
    int i = 0;
    for (Vec v : block(text, 0.5, 0.5)) std::printf("token %d: %.3f %.3f\n", ++i, v[0], v[1]);
    std::printf("gains 0, output equals input: %s\n", block(text, 0, 0) == text ? "yes" : "no");
    for (double gain : {0.0, 0.5})
        std::printf("%s, token 3 notices the change: %s\n",
                    gain == 0 ? "feed-forward only" : "with attention",
                    block(text, gain, 0.5)[2] == block(changed, gain, 0.5)[2] ? "no" : "yes");
}
```

```go
package main

import (
	"fmt"
	"math"
)

type vec [2]float64

var w1, w2 = [4]vec{{1, 0}, {-1, 1}, {0, 1}, {2, -1}}, [4]vec{{1, 0}, {0, 1}, {1, -1}, {0, 1}}

func dot(a, b vec) float64 { return a[0]*b[0] + a[1]*b[1] }
// The gain g stands for an output matrix.
func add(v, change vec, g float64) vec { return vec{v[0] + g*change[0], v[1] + g*change[1]} }
// norm is RMSNorm: divide by the typical size.
func norm(v vec) vec { return add(vec{}, v, 1/math.Sqrt(dot(v, v)/2)) }

func attention(x []vec) (out vec) { // for the last token of x; Q = K = V = x
	sum := 0.0
	for _, v := range x {
		p := math.Exp(dot(x[len(x)-1], v) / math.Sqrt(2))
		sum += p
		out = add(out, v, p)
	}
	return add(vec{}, out, 1/sum)
}

func feedForward(v vec) (out vec) { // 2 numbers become 4, then 2 again
	for k := range w1 {
		out = add(out, w2[k], max(0, dot(v, w1[k])))
	}
	return
}

func block(x [3]vec, attentionGain, forwardGain float64) [3]vec {
	n := [3]vec{norm(x[0]), norm(x[1]), norm(x[2])}
	for i := range x {
		x[i] = add(x[i], attention(n[:i+1]), attentionGain)
		x[i] = add(x[i], feedForward(norm(x[i])), forwardGain)
	}
	return x // arrays are copied, so the text of the caller stays as it was
}

func main() {
	text := [3]vec{{3, 1}, {1, 2}, {-1, 1}}
	changed := [3]vec{{-2, 4}, {1, 2}, {-1, 1}} // only the first token is different
	for i, v := range block(text, 0.5, 0.5) {
		fmt.Printf("token %d: %.3f %.3f\n", i+1, v[0], v[1])
	}
	word := map[bool]string{true: "yes", false: "no"}
	fmt.Println("gains 0, output equals input:", word[block(text, 0, 0) == text])
	news := func(g float64) bool { return block(text, g, 0.5)[2] != block(changed, g, 0.5)[2] }
	fmt.Println("feed-forward only, token 3 notices the change:", word[news(0)])
	fmt.Println("with attention, token 3 notices the change:", word[news(0.5)])
}
```

```js
const W1 = [[1, 0], [-1, 1], [0, 1], [2, -1]], W2 = [[1, 0], [0, 1], [1, -1], [0, 1]];

const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const add = (v, change, gain) => v.map((x, c) => x + gain * change[c]); // gain = an output matrix

function norm(v) {                    // RMSNorm: divide by the typical size
  const size = Math.sqrt(dot(v, v) / 2);
  return v.map((x) => x / size);
}

function attention(q, seen) {         // Q = K = V keeps the program short
  const powers = seen.map((k) => Math.exp(dot(q, k) / Math.sqrt(2)));
  const sum = powers.reduce((a, b) => a + b, 0);
  return seen.reduce((out, v, j) => add(out, v, powers[j] / sum), [0, 0]);
}

function feedForward(v) {             // 2 numbers become 4, then 2 again
  return W1.reduce((out, w, k) => add(out, W2[k], Math.max(0, dot(v, w))), [0, 0]);
}

function block(x, attentionGain, forwardGain) {
  const n = x.map(norm);
  return x.map((v, i) => {
    const mid = add(v, attention(n[i], n.slice(0, i + 1)), attentionGain);
    return add(mid, feedForward(norm(mid)), forwardGain);
  });
}

const equal = (a, b) => a.every((x, c) => x === b[c]);
const text = [[3, 1], [1, 2], [-1, 1]];
const changed = [[-2, 4], [1, 2], [-1, 1]]; // only the first token is different
block(text, 0.5, 0.5).forEach((v, i) =>
  console.log(`token ${i + 1}: ${v.map((x) => x.toFixed(3)).join(' ')}`));
const kept = block(text, 0, 0).every((v, i) => equal(v, text[i]));
console.log('gains 0, output equals input:', kept ? 'yes' : 'no');
for (const [name, gain] of [['feed-forward only', 0], ['with attention', 0.5]]) {
  const same = equal(block(text, gain, 0.5)[2], block(changed, gain, 0.5)[2]);
  console.log(`${name}, token 3 notices the change:`, same ? 'no' : 'yes');
}
```

```output
token 1: 4.565 2.118
token 2: 2.426 2.220
token 3: -0.640 1.948
gains 0, output equals input: yes
feed-forward only, token 3 notices the change: no
with attention, token 3 notices the change: yes
```

**What differs between the languages.** C++ and Go use arrays of fixed size, which `==` compares by content. In Java, `==` on arrays compares references, so the program needs `Arrays.equals`. JavaScript has the same trap. In Python, `==` on lists compares the content.

## What goes wrong
- **The residual connection is forgotten.** `x = attention(norm(x))` runs without an error. A small model still learns a little, a deep one hardly at all. Write `x = x + ...` and test that a block with zero output weights returns its input.
- **The normalized vector is added.** `y = norm(x); x = y + attention(y)` puts the norm back on the straight road. Keep the original x for the addition.
- **The final norm is missing.** A pre-norm model then sends unscaled values to the output layer. The text is nonsense although all weights are loaded.
- **Training diverges in the first steps.** Often the learning rate is too high at the start. Raise it slowly from 0 (*warm-up*), clip gradients, and compare with a pre-norm design.

## One level deeper
**Variants of the order.** Llama and Mistral use pre-norm with RMSNorm. Gemma 2 normalizes the input **and** the output of each part. OLMo 2 normalizes only the output, but before the addition: `x + norm(attention(x))`. The straight road stays free, so this is not the old post-norm.

**The sum must not explode.** With N additions of similar size and random direction, the sum grows about like √N. GPT-2 therefore scales the starting weights of these layers by 1/√N, where N is the number of residual layers. Common implementations count both additions of a block and scale the last matrix of each part, so N is 24 for 12 blocks.

**Why the stack can be cut.** Because each block only adds a change, a finished model often survives when one middle block is removed. Without residual connections, this would destroy everything. The first and last blocks are usually more sensitive.

**Computing in parallel.** During generation the blocks must run one after another, because block 2 needs the result of block 1. So latency grows with depth, and more GPUs do not remove that. For training see [[distributed-training]].

**What changes in newer models.** The outer form stays. The inner parts are replaced: attention with shared keys, [[positional-encoding|RoPE]], and [[mixture-of-experts]] in place of the feed-forward layer.

## Check yourself
? What are the two main parts of a block, and what is the job of each?
! Attention moves information between tokens. The feed-forward layer processes each token alone with a non-linear function. Around each part there are a norm and a residual connection.

? Why does a residual connection help training?
! The output is input plus change. In the backward pass, an addition hands the error on unchanged. So early layers get a direct signal.

? What is the difference between pre-norm and post-norm?
! Pre-norm normalizes the input of each part, and the straight road from input to output stays untouched. Post-norm normalizes after the addition, so it changes the road in every block. Deep stacks are easier to train with pre-norm, which needs one final norm at the end.

? Someone wrote a model by hand and loaded published weights without an error. The output is nonsense. Which parts of the block do you check?
! Parts without a shape error: the order of norm and addition, the final norm, the type of norm and its small constant, the activation function, and the position handling. Compare the output after block 1 with the reference program, then after block 2, until the first difference appears.
