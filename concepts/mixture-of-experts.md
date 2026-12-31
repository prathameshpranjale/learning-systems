short: A layer with many feed-forward networks, of which each token uses only a few. A small router chooses them. The model stores many weights but calculates with a small part of them.
lessons: llm-architecture/12, llm-architecture/4, llm-rag/12
---
## In plain words
A hospital has many doctors, but you do not visit all of them. At the entrance somebody looks at you and sends you to two. The hospital knows a lot because many people work there. Your visit is still short.

A **mixture of experts** (MoE) builds a language model layer in this way. In place of one [[feed-forward]] network it has several, called **experts**. A small **router** gives each expert a score for the current token (a piece of a word). Only the best few experts run, and their results are mixed. All other experts do nothing for this token.

## Why it exists
A model with more weights can store more, and usually answers better. But in a normal (**dense**) model every token uses every weight. Twice the weights mean about twice the calculation for each token, in training and in use.

The two costs are different. Storing a weight costs memory once. Using it costs time for every token. MoE separates them: you can add stored weights without adding work per token.

Why the feed-forward part and not attention? It holds most of the weights, and it processes each token alone. So it is easy to send two tokens to two different places.

## How it works
```graph
node Token vector 0 1
node Router 1 0
node Expert A 2 0
node Expert B 2 1
node Expert C 2 2 bad
node Weighted sum 3 1
Token vector -> Router
Router -> Expert A: chosen
Router -> Expert B: chosen
Expert A -> Weighted sum
Expert B -> Weighted sum
```

For this token the router chose A and B. Expert C has no arrow, because it does not run.

1. **Score.** The router is one small matrix. Token vector × matrix gives one number per expert.
2. **Choose** the k highest scores, often 2 to 8. This is called *top-k*.
3. **Weight.** A [[softmax]] over the chosen scores gives weights that add up to 1.
4. **Run** the chosen experts on the token vector.
5. **Mix** the results with the weights. The result goes on like that of a normal feed-forward layer.

The next token makes a new choice, and so does each layer. In a model with 56 layers, one token passes 56 routers.

### The groups
A server does not run token by token. It collects all tokens that chose expert A and runs this expert once on the whole group. Then it puts the results back in the old order.

### Balance
Nothing makes the router fair. An expert that is slightly better at the beginning gets more tokens, therefore learns more, and gets even more tokens. In the end, a few experts do everything and the others are wasted memory. So the training must push towards even use:

- An **extra loss** punishes uneven use.
- A **capacity limit** sets how many tokens an expert accepts per batch.
- A **bias** per expert changes the choice a little: down after too many tokens, up after too few. DeepSeek-V3 uses this.

## Worked example
### One token
Four experts, top 2. The router gives the scores 0.2, 1.6, −0.5 and 0.9.

| Step | Expert 2 | Expert 4 |
|---|---|---|
| Score | 1.6 | 0.9 |
| e^score | 4.953 | 2.460 |
| Weight: divide by the sum 7.413 | 0.668 | 0.332 |
| Output of the expert | [3, 1] | [0, 4] |
| Weighted | [2.004, 0.668] | [0, 1.328] |

The sum is about **[2.00, 2.00]**. Experts 1 and 3 did not run.

### A whole model
Mixtral 8x22B has a vector size of 6,144, experts with a width of 16,384, 56 layers, and 8 experts per layer with top 2. Each expert has three matrices:

- One expert: 3 × 6,144 × 16,384 = 302 million weights.
- Stored experts: 302 million × 8 × 56 = 135.3 billion.
- Used per token: 302 million × 2 × 56 = 33.8 billion.
- Attention, embeddings and the rest exist once: about 5.3 billion.

| | Billion weights |
|---|---|
| **Total**, must be in memory | 135.3 + 5.3 = **140.6** |
| **Active**, used per token | 33.8 + 5.3 = **39.1** |

So this model needs 281 GB of memory at 2 bytes per weight, but calculates like a dense model of 39 billion. The name suggests 8 × 22 = 176 billion, which is wrong, because attention is not copied.

## In code
A router with four experts and 100 tokens. Each expert only multiplies by a fixed number, so that you can check the result. The router prefers two of the experts. A bias, as in the third remedy above, then corrects the load step by step. The router matrix does not learn here.

```python
import math

ROUTER = [[1.0, 0.2, -0.6, 0.1], [0.5, 0.9, 0.3, -0.7], [0.8, 0.6, 0.2, 0.1]]
SCALE = [1.0, -2.0, 3.0, 0.5]                # expert e only multiplies by SCALE[e]
seed = 11

def rnd():                                   # a small generator: -1 .. 1
    global seed
    seed = seed * 48271 % 2147483647
    return seed / 2147483647 * 2 - 1

def route(x, bias):                          # returns two pairs (expert, weight)
    s = [sum(x[i] * ROUTER[i][e] for i in range(3)) for e in range(4)]
    a, b = sorted(range(4), key=lambda e: -(s[e] + bias[e]))[:2]   # the bias helps to choose
    w = 1 / (1 + math.exp(s[b] - s[a]))      # softmax of two scores, without the bias
    return (a, w), (b, 1 - w)

def moe(batch, bias):
    groups = [[] for _ in range(4)]          # expert -> its tokens
    for t, x in enumerate(batch):
        for e, w in route(x, bias):
            groups[e].append((t, w))
    out = [[0.0] * 3 for _ in batch]
    for e, group in enumerate(groups):       # every expert runs once, on its whole group
        for t, w in group:
            for i in range(3):
                out[t][i] += w * SCALE[e] * batch[t][i]
    return out, [len(g) for g in groups]

batch = [[1.0, 0.5, 1.0]] + [[rnd(), rnd(), 1.0] for _ in range(99)]
bias = [0.0] * 4
for e, w in route(batch[0], bias):
    print(f"token 0: expert {e}, weight {w:.3f}")
for step in range(201):
    out, load = moe(batch, bias)
    if step == 0:
        print("token 0 becomes", *(f"{v:.3f}" for v in out[0]))
    if step in (0, 5, 20, 200):
        print(f"step {step} load:", *load)
    for e in range(4):                       # too busy: a bit less likely next time
        bias[e] += 0.02 * ((load[e] < 50) - (load[e] > 50))
```

```java
import java.util.*;

public class Main {
    static final double[][] ROUTER =
        {{1.0, 0.2, -0.6, 0.1}, {0.5, 0.9, 0.3, -0.7}, {0.8, 0.6, 0.2, 0.1}};
    static final double[] SCALE = {1.0, -2.0, 3.0, 0.5};   // expert e multiplies by SCALE[e]
    record Pick(int id, double weight) {}                  // id of an expert, or of a token
    static long seed = 11;

    static double rnd() {                                  // a small generator: -1 .. 1
        seed = seed * 48271 % 2147483647;
        return seed / 2147483647.0 * 2 - 1;
    }

    static List<Pick> route(double[] x, double[] bias) {
        double[] s = new double[4];
        for (int e = 0; e < 4; e++) for (int i = 0; i < 3; i++) s[e] += x[i] * ROUTER[i][e];
        var order = new ArrayList<>(List.of(0, 1, 2, 3));  // the bias helps to choose
        order.sort(Comparator.comparingDouble(e -> -(s[e] + bias[e])));
        int a = order.get(0), b = order.get(1);
        double w = 1 / (1 + Math.exp(s[b] - s[a]));        // softmax of two, without the bias
        return List.of(new Pick(a, w), new Pick(b, 1 - w));
    }

    static double[][] moe(double[][] batch, double[] bias, int[] load) {
        List<List<Pick>> groups = new ArrayList<>();       // expert -> its tokens
        for (int e = 0; e < 4; e++) groups.add(new ArrayList<>());
        for (int t = 0; t < batch.length; t++)
            for (Pick p : route(batch[t], bias)) groups.get(p.id()).add(new Pick(t, p.weight()));
        var out = new double[batch.length][3];
        for (int e = 0; e < 4; e++) {                      // every expert runs once
            load[e] = groups.get(e).size();
            for (Pick p : groups.get(e)) for (int i = 0; i < 3; i++)
                out[p.id()][i] += p.weight() * SCALE[e] * batch[p.id()][i];
        }
        return out;
    }

    public static void main(String[] args) {
        var batch = new double[100][];
        for (int t = 0; t < 100; t++)
            batch[t] = t == 0 ? new double[] {1.0, 0.5, 1.0} : new double[] {rnd(), rnd(), 1.0};
        double[] bias = new double[4];
        int[] n = new int[4];
        for (Pick p : route(batch[0], bias))
            System.out.printf(Locale.ROOT, "token 0: expert %d, weight %.3f\n", p.id(), p.weight());
        for (int step = 0; step <= 200; step++) {
            double[] v = moe(batch, bias, n)[0];
            if (step == 0)
                System.out.printf(Locale.ROOT, "token 0 becomes %.3f %.3f %.3f\n",
                                  v[0], v[1], v[2]);
            if (step == 0 || step == 5 || step == 20 || step == 200)
                System.out.printf("step %d load: %d %d %d %d\n", step, n[0], n[1], n[2], n[3]);
            for (int e = 0; e < 4; e++) bias[e] -= 0.02 * Integer.compare(n[e], 50);  // too busy?
        }
    }
}
```

```cpp
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdio>
#include <vector>

using Vec = std::array<double, 3>; using PerExpert = std::array<double, 4>;
constexpr PerExpert ROUTER[3] =
    {{1.0, 0.2, -0.6, 0.1}, {0.5, 0.9, 0.3, -0.7}, {0.8, 0.6, 0.2, 0.1}};
constexpr PerExpert SCALE = {1.0, -2.0, 3.0, 0.5};   // expert e only multiplies by SCALE[e]
struct Pick { size_t id; double weight; };           // id of an expert, or of a token

double rnd() {                                       // a small generator: -1 .. 1
    static long long seed = 11;
    seed = seed * 48271 % 2147483647;
    return static_cast<double>(seed) / 2147483647.0 * 2 - 1;
}

std::array<Pick, 2> route(const Vec& x, const PerExpert& bias) {
    PerExpert s{};
    for (size_t e = 0; e < 4; e++) for (size_t i = 0; i < 3; i++) s[e] += x[i] * ROUTER[i][e];
    std::array<size_t, 4> o{0, 1, 2, 3};             // the bias helps to choose
    std::ranges::stable_sort(o, {}, [&](size_t e) { return -(s[e] + bias[e]); });
    double w = 1 / (1 + std::exp(s[o[1]] - s[o[0]]));   // softmax of two, without the bias
    return {{{o[0], w}, {o[1], 1 - w}}};
}

std::vector<Vec> moe(const std::vector<Vec>& batch, const PerExpert& bias, int (&load)[4]) {
    std::vector<Pick> groups[4];                     // expert -> its tokens
    for (size_t t = 0; t < batch.size(); t++)
        for (auto [e, w] : route(batch[t], bias)) groups[e].push_back({t, w});
    std::vector<Vec> out(batch.size());
    for (size_t e = 0; e < 4; e++) {                 // every expert runs once, on its group
        load[e] = static_cast<int>(groups[e].size());
        for (auto [t, w] : groups[e])
            for (size_t i = 0; i < 3; i++) out[t][i] += w * SCALE[e] * batch[t][i];
    }
    return out;
}

int main() {
    std::vector<Vec> batch{{1.0, 0.5, 1.0}};
    while (batch.size() < 100) { double a = rnd(), b = rnd(); batch.push_back({a, b, 1.0}); }
    PerExpert bias{};
    for (auto [e, w] : route(batch[0], bias))
        std::printf("token 0: expert %d, weight %.3f\n", static_cast<int>(e), w);
    int n[4];
    for (int step = 0; step <= 200; step++) {
        auto v = moe(batch, bias, n)[0];
        if (step == 0) std::printf("token 0 becomes %.3f %.3f %.3f\n", v[0], v[1], v[2]);
        if (step == 0 || step == 5 || step == 20 || step == 200)
            std::printf("step %d load: %d %d %d %d\n", step, n[0], n[1], n[2], n[3]);
        for (size_t e = 0; e < 4; e++)               // too busy: a bit less likely next time
            bias[e] += 0.02 * ((n[e] < 50) - (n[e] > 50));
    }
}
```

```go
package main

import (
	"cmp"
	"fmt"
	"math"
	"slices"
)

var router = [3][4]float64{{1.0, 0.2, -0.6, 0.1}, {0.5, 0.9, 0.3, -0.7}, {0.8, 0.6, 0.2, 0.1}}
var scale = [4]float64{1.0, -2.0, 3.0, 0.5} // expert e only multiplies by scale[e]
var seed = 11

type pick struct { // id of an expert, or of a token
	id     int
	weight float64
}

func rnd() float64 { // a small generator: -1 .. 1
	seed = seed * 48271 % 2147483647
	return float64(seed)/2147483647*2 - 1
}

func route(x [3]float64, bias [4]float64) [2]pick {
	var s [4]float64
	for e := range s {
		s[e] = x[0]*router[0][e] + x[1]*router[1][e] + x[2]*router[2][e]
	}
	o := []int{0, 1, 2, 3} // the bias helps to choose
	slices.SortStableFunc(o, func(a, b int) int { return cmp.Compare(s[b]+bias[b], s[a]+bias[a]) })
	w := 1 / (1 + math.Exp(s[o[1]]-s[o[0]])) // softmax of two scores, without the bias
	return [2]pick{{o[0], w}, {o[1], 1 - w}}
}

func moe(batch [100][3]float64, bias [4]float64) (out [100][3]float64, load [4]int) {
	var groups [4][]pick // expert -> its tokens
	for t, x := range batch {
		for _, p := range route(x, bias) {
			groups[p.id] = append(groups[p.id], pick{t, p.weight})
		}
	}
	for e, group := range groups { // every expert runs once, on its whole group
		load[e] = len(group)
		for _, p := range group {
			for i, v := range batch[p.id] {
				out[p.id][i] += p.weight * scale[e] * v
			}
		}
	}
	return
}

func main() {
	batch, bias := [100][3]float64{{1.0, 0.5, 1.0}}, [4]float64{}
	for t := 1; t < 100; t++ {
		batch[t] = [3]float64{rnd(), rnd(), 1.0}
	}
	p := route(batch[0], bias)
	fmt.Printf("token 0: expert %d, weight %.3f\n", p[0].id, p[0].weight)
	fmt.Printf("token 0: expert %d, weight %.3f\n", p[1].id, p[1].weight)
	for step := range 201 {
		out, n := moe(batch, bias)
		if step == 0 {
			fmt.Printf("token 0 becomes %.3f %.3f %.3f\n", out[0][0], out[0][1], out[0][2])
		}
		if step == 0 || step == 5 || step == 20 || step == 200 {
			fmt.Println("step", step, "load:", n[0], n[1], n[2], n[3])
		}
		for e := range bias { // too busy: a bit less likely next time
			bias[e] -= 0.02 * float64(cmp.Compare(n[e], 50))
		}
	}
}
```

```js
const ROUTER = [[1.0, 0.2, -0.6, 0.1], [0.5, 0.9, 0.3, -0.7], [0.8, 0.6, 0.2, 0.1]];
const SCALE = [1.0, -2.0, 3.0, 0.5];         // expert e only multiplies by SCALE[e]
let seed = 11;

function rnd() {                             // a small generator: -1 .. 1
  seed = seed * 48271 % 2147483647;
  return seed / 2147483647 * 2 - 1;
}

function route(x, bias) {                    // returns two pairs [expert, weight]
  const s = SCALE.map((_, e) => x[0] * ROUTER[0][e] + x[1] * ROUTER[1][e] + x[2] * ROUTER[2][e]);
  const [a, b] = [0, 1, 2, 3].sort((p, q) => s[q] + bias[q] - s[p] - bias[p]);   // bias: choose
  const w = 1 / (1 + Math.exp(s[b] - s[a])); // softmax of two scores, without the bias
  return [[a, w], [b, 1 - w]];
}

function moe(batch, bias) {
  const groups = [[], [], [], []];           // expert -> its tokens
  batch.forEach((x, t) => { for (const [e, w] of route(x, bias)) groups[e].push([t, w]); });
  const out = batch.map(() => [0, 0, 0]);
  groups.forEach((group, e) => {             // every expert runs once, on its whole group
    for (const [t, w] of group) batch[t].forEach((v, i) => { out[t][i] += w * SCALE[e] * v; });
  });
  return [out, groups.map(g => g.length)];
}

const batch = [[1.0, 0.5, 1.0]];
while (batch.length < 100) batch.push([rnd(), rnd(), 1.0]);
const bias = [0, 0, 0, 0];
for (const [e, w] of route(batch[0], bias)) {
  console.log(`token 0: expert ${e}, weight ${w.toFixed(3)}`);
}
for (let step = 0; step <= 200; step++) {
  const [out, load] = moe(batch, bias);
  if (step === 0) console.log('token 0 becomes', ...out[0].map(v => v.toFixed(3)));
  if ([0, 5, 20, 200].includes(step)) console.log(`step ${step} load:`, ...load);
  load.forEach((n, e) => { bias[e] -= 0.02 * Math.sign(n - 50); });   // too busy: less likely
}
```

```output
token 0: expert 0, weight 0.690
token 0: expert 1, weight 0.310
token 0 becomes 0.070 0.035 0.070
step 0 load: 72 75 28 25
step 5 load: 68 69 34 29
step 20 load: 51 50 50 49
step 200 load: 50 49 50 51
```

**What differs between the languages.** All five sort the expert numbers by score to find the best two. Python, Java and C++ take a function that gives the sort value of one expert, so a minus sign puts the highest first. Go and JavaScript take a function that compares two experts, and there the order of the two decides. Sorting is fine for four experts. With hundreds of experts, a partial selection is cheaper, and GPU libraries have a `topk` operation for it. The result does not depend on the order in which the groups run, because each expert only adds its share. That is why the groups can run in parallel on different GPUs.

## What goes wrong
- **Planning memory with the active weights.** The buyer reads "3 billion active" and orders a small GPU. But all weights must be loaded, because the next token may choose any expert.
- **One GPU is always full, the others wait.** A popular expert receives far more tokens, and each layer ends only when the slowest GPU is ready. Measure tokens per expert. Place a second copy of the busy expert on another GPU.
- **Slow with few users.** With 256 experts, a small batch gives each expert only one or two tokens. A GPU is inefficient with such tiny groups. MoE wants large batches.
- **Experts die during training.** The share of some experts falls to zero, and the loss stops improving. Log the load per expert from the first hour, and strengthen the balancing.

| Choose | When |
|---|---|
| Dense | One small GPU, few users, simple fine-tuning |
| MoE | Many users, much memory, and quality per calculation matters |

## One level deeper
**What do the experts know?** The name suggests one expert for law and one for biology. The authors of Mixtral looked for that and found little of it. The choice followed the *form* of the text, such as code indentation or word types, more than its subject. This was clearest in the first and last layers.

**Dropped tokens.** With a capacity limit, an expert can be full. In the Switch Transformer (2021) the capacity is tokens ÷ experts × *capacity factor*, with factors between 1 and 2. A token that finds no place skips the layer. Only the residual connection, the direct path around the layer, carries it on. A subtle effect follows: whether *your* token is dropped can depend on the other texts in the same batch. The same question can then give different answers. Without a limit, only tiny rounding differences remain.

**Reading memory in a batch.** For one token, only 2 of 8 experts are read. With random choices, the chance that an expert is *not* needed by any of 16 tokens is (6 ÷ 8)¹⁶ = 1%. So a busy server reads all experts in each step. The saving in calculation stays. The saving in memory traffic shrinks as the batch grows. See [[gpu-limits]].

**Shared experts and smaller experts.** DeepSeek-V3 has 256 small experts per MoE layer, uses 8 of them, and adds one that *always* runs. The shared one can learn what every token needs. Small experts allow far more combinations: 2 of 8 gives 28 possible pairs, while 8 of 256 gives more than 400 trillion.

**How can the router learn at all?** The choice itself is a hard step without a gradient. But the softmax weights are multiplied with the outputs, so a gradient flows through them. If expert 2 helped, its score goes up. An expert that was not chosen gets no signal, which is the deeper reason for the balance problem.

## Check yourself
? What is the difference between total and active parameters?
! Total is everything that is stored and must be loaded. Active is the part that one token really uses. The first decides the memory, the second decides the calculation per token.

? Which part of the transformer block is replaced, and what stays?
! The feed-forward network is replaced by a router and several experts. Attention, normalisation and residual connections stay the same.

? A model has 16 experts per layer and uses top 2. How much of the expert weights does one token use?
! 2 ÷ 16 = 12.5%. The share of the whole model is higher, because attention and embeddings are always used.

? Why does training need a rule for balance?
! Only chosen experts get a gradient. An early favourite improves and is chosen even more often, while the others learn nothing. An extra loss, a capacity limit or a bias stops this.

? Your MoE server has an average GPU load of 50%, but answers are slow. What do you suspect?
! Uneven experts. One GPU holds a popular expert and works at its limit, and the others wait for it in each layer. Compare tokens per expert and copy the busy ones.
