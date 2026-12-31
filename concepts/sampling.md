short: A language model gives a probability for every possible next token. Sampling picks one of them. Temperature, top-k and top-p decide how much risk this choice may take.
lessons: llm-rag/6, llm-rag/0
---
## In plain words
You ask a friend what to eat tonight. He has a favourite, two other dishes that he likes, and a few that he almost never wants. If he always names the favourite, his answer is predictable. If he rolls a die that is weighted by his taste, you sometimes get the second or third dish. If all sides of the die count the same, you may get something odd.

A language model is in this position at every step. It does not produce a word. It produces a probability for each token in its vocabulary. **Sampling** is the rule that turns these probabilities into one chosen token.

## Why it exists
The simplest rule is to take the most likely token every time. This is called **greedy decoding**. It has two weaknesses.

- It gives one answer only. Ten "ideas for a name" are the same idea ten times.
- In long text it often falls into loops and repeats a sentence. A repeated phrase makes its next repetition even more likely.

The opposite rule is to draw from the full distribution. This is lively but unsafe. The vocabulary has 100,000 or more tokens, and almost all of them are wrong at any given place. Each is very unlikely, but together they have some weight. Suppose this tail has only 0.5% at each step. In an answer of 500 tokens, the chance to hit it at least once is 1 − 0.995⁵⁰⁰ ≈ **92%**. One strange token is enough to send the rest of the text in a wrong direction.

So we need control over two things: how flat the distribution is, and where its tail is cut off.

## How it works
```flow
Scores (logits) > Divide by temperature > Softmax > Top-k > Top-p > Rescale to 100% > Draw one token
```

1. For each [[tokenization|token]] in the vocabulary, the model gives a score, the **logit**. It can be any number.
2. **Temperature** T divides all scores. Below 1 the differences grow, above 1 they shrink.
3. [[softmax]] turns the scores into probabilities that add up to 1.
4. **Top-k** keeps the k most likely tokens and removes the others.
5. **Top-p** sorts the tokens and adds up probabilities from the top. It stops as soon as the sum reaches p. The token that crosses the line is still kept, so at least one token always remains.
6. The rest is rescaled to 100%, and a random number picks the token.

The chosen token is added to the input, and everything starts again for the next one.

Why does temperature work in this way? The ratio of two probabilities depends only on the difference of their scores: e^((a − b) ÷ T). With a difference of 2, the first token is 7.4 times as likely at T = 1. At T = 0.5 it is 55 times as likely, and at T = 2 only 2.7 times. The **order never changes**.

T = 0 would be a division by zero. Programs treat it as a special case: take the highest score.

## Worked example
The prompt is "For lunch I had". Five candidates, with their probabilities for three temperatures:

| Token | Score | T = 0.5 | T = 1 | T = 2 |
|---|---|---|---|---|
| dal | 5.0 | 66.2% | 48.4% | 36.0% |
| rice | 4.5 | 24.4% | 29.3% | 28.0% |
| curry | 4.0 | 9.0% | 17.8% | 21.8% |
| soup | 2.5 | 0.4% | 4.0% | 10.3% |
| gravel | 0.5 | 0.01% | 0.5% | 3.8% |

At T = 2, `gravel` is seven times as likely as at T = 1. Now cut the tail with p = 0.9.

- **T = 1:** 48.4 + 29.3 = 77.7. This is not enough. Adding curry gives 95.5, so stop. Three tokens stay. Rescaled: 50.6%, 30.7% and 18.6%.
- **T = 2:** 36.01 + 28.04 + 21.84 = 85.89, with one more decimal than in the table. Not enough, so soup comes in with 10.32: 96.2. Four tokens stay.

The same p keeps more tokens when the distribution is flatter. That is the strength of top-p. If the model is sure, for example after "The capital of France is", one token may already have more than 90%, and only this one stays. Top-k would still keep k candidates, bad ones too.

## In code
The program uses the five scores from above. For each token that stays, it prints the final probability and how often it was drawn in 10,000 draws. The random numbers come from a small generator of our own, so each run is the same.

```python
import math

TOKENS = ["dal", "rice", "curry", "soup", "gravel"]
LOGITS = [5.0, 4.5, 4.0, 2.5, 0.5]                  # already sorted, highest first

def rescale(ps):
    total = sum(ps)
    return [p / total for p in ps]

def distribution(t, k, p):
    if t == 0:
        return [1.0]                                # greedy: division by zero is impossible
    ps = rescale([math.exp((x - LOGITS[0]) / t) for x in LOGITS])
    ps = rescale(ps[:k])
    total = 0.0
    for i, prob in enumerate(ps):
        total += prob
        if total >= p:                              # the token that crosses the line stays
            return rescale(ps[:i + 1])
    return ps

seed = 42
def random():
    global seed
    seed = seed * 48271 % 2147483647                # Park-Miller generator
    return seed / 2147483647

for t, k, p in ((0, 5, 1), (0.5, 5, 1), (1, 5, 1), (2, 5, 1), (2, 3, 1), (1, 5, 0.9)):
    ps, count = distribution(t, k, p), [0] * 5
    for _ in range(10000):
        r, i = random(), 0
        while i < len(ps) - 1 and r >= ps[i]:       # walk along until r is used up
            r -= ps[i]
            i += 1
        count[i] += 1
    print(f"T={t:.1f} k={k} p={p:.1f}", *(f"{name} {x:.3f} {n}" for name, x, n
                                         in zip(TOKENS, ps, count)), sep=" | ")
```

```java
import java.util.*;

public class Main {
    static final String[] TOKENS = {"dal", "rice", "curry", "soup", "gravel"};
    static final double[] LOGITS = {5.0, 4.5, 4.0, 2.5, 0.5};   // already sorted, highest first
    static long seed = 42;

    static double[] rescale(double[] ps, int keep) {
        double total = 0;
        for (int i = 0; i < keep; i++) total += ps[i];
        double sum = total;
        return Arrays.stream(ps).limit(keep).map(p -> p / sum).toArray();
    }

    static double[] distribution(double t, int k, double p) {
        if (t == 0) return new double[]{1.0};       // greedy: division by zero is impossible
        double[] ps = Arrays.stream(LOGITS).map(x -> Math.exp((x - LOGITS[0]) / t)).toArray();
        ps = rescale(rescale(ps, ps.length), k);
        double total = 0;
        for (int i = 0; i < ps.length; i++) {
            total += ps[i];
            if (total >= p) return rescale(ps, i + 1);  // the token that crosses the line stays
        }
        return ps;
    }

    static double random() {
        seed = seed * 48271 % 2147483647;           // Park-Miller generator
        return seed / 2147483647.0;
    }

    public static void main(String[] args) {
        double[][] settings = {
            {0, 5, 1}, {0.5, 5, 1}, {1, 5, 1}, {2, 5, 1}, {2, 3, 1}, {1, 5, 0.9}};
        for (double[] s : settings) {
            double[] ps = distribution(s[0], (int) s[1], s[2]);
            int[] count = new int[5];
            for (int n = 0; n < 10000; n++) {
                double r = random();
                int i = 0;
                while (i < ps.length - 1 && r >= ps[i]) r -= ps[i++];   // until r is used up
                count[i]++;
            }
            System.out.printf(Locale.ROOT, "T=%.1f k=%.0f p=%.1f", s[0], s[1], s[2]);
            for (int i = 0; i < ps.length; i++)
                System.out.printf(Locale.ROOT, " | %s %.3f %d", TOKENS[i], ps[i], count[i]);
            System.out.println();
        }
    }
}
```

```cpp
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <numeric>
#include <vector>

using Probs = std::vector<double>;
const char* TOKENS[] = {"dal", "rice", "curry", "soup", "gravel"};
const Probs LOGITS = {5.0, 4.5, 4.0, 2.5, 0.5};     // already sorted, highest first

Probs rescale(Probs ps, size_t keep) {
    ps.resize(keep);
    double total = std::accumulate(ps.begin(), ps.end(), 0.0);
    for (double& p : ps) p /= total;
    return ps;
}

Probs distribution(double t, size_t k, double p) {
    if (t == 0) return {1.0};                       // greedy: division by zero is impossible
    Probs ps;
    for (double x : LOGITS) ps.push_back(std::exp((x - LOGITS[0]) / t));
    ps = rescale(rescale(ps, ps.size()), k);
    double total = 0;
    for (size_t i = 0; i < ps.size(); i++) {
        total += ps[i];
        if (total >= p) return rescale(ps, i + 1);  // the token that crosses the line stays
    }
    return ps;
}

double random_number() {
    static std::int64_t seed = 42;
    seed = seed * 48271 % 2147483647;               // Park-Miller generator
    return static_cast<double>(seed) / 2147483647;
}

int main() {
    struct { double t; size_t k; double p; } settings[] = {
        {0, 5, 1}, {0.5, 5, 1}, {1, 5, 1}, {2, 5, 1}, {2, 3, 1}, {1, 5, 0.9}};
    for (auto [t, k, p] : settings) {
        Probs ps = distribution(t, k, p);
        int count[5] = {};
        for (int n = 0; n < 10000; n++) {
            double r = random_number();
            size_t i = 0;
            while (i < ps.size() - 1 && r >= ps[i]) r -= ps[i++];   // until r is used up
            count[i]++;
        }
        std::printf("T=%.1f k=%zu p=%.1f", t, k, p);
        for (size_t i = 0; i < ps.size(); i++)
            std::printf(" | %s %.3f %d", TOKENS[i], ps[i], count[i]);
        std::printf("\n");
    }
}
```

```go
package main

import (
	"fmt"
	"math"
)

var tokens = []string{"dal", "rice", "curry", "soup", "gravel"}
var logits = []float64{5.0, 4.5, 4.0, 2.5, 0.5} // already sorted, highest first
var seed = 42

func rescale(ps []float64) (out []float64) {
	total := 0.0
	for _, p := range ps {
		total += p
	}
	for _, p := range ps {
		out = append(out, p/total)
	}
	return
}
func distribution(t float64, k int, p float64) (ps []float64) {
	if t == 0 {
		return []float64{1} // greedy: division by zero is impossible
	}
	for _, x := range logits {
		ps = append(ps, math.Exp((x-logits[0])/t))
	}
	ps = rescale(rescale(ps)[:k])
	n, total := 1, ps[0]
	for ; n < len(ps) && total < p; n++ { // the token that crosses the line stays
		total += ps[n]
	}
	return rescale(ps[:n])
}

func main() {
	settings := [][3]float64{{0, 5, 1}, {0.5, 5, 1}, {1, 5, 1}, {2, 5, 1}, {2, 3, 1}, {1, 5, 0.9}}
	for _, s := range settings {
		ps, count := distribution(s[0], int(s[1]), s[2]), [5]int{}
		for range 10000 {
			seed = seed * 48271 % 2147483647 // Park-Miller generator
			r, i := float64(seed)/2147483647, 0
			for ; i < len(ps)-1 && r >= ps[i]; i++ { // walk along until r is used up
				r -= ps[i]
			}
			count[i]++
		}
		fmt.Printf("T=%.1f k=%.0f p=%.1f", s[0], s[1], s[2])
		for i, x := range ps {
			fmt.Printf(" | %s %.3f %d", tokens[i], x, count[i])
		}
		fmt.Println()
	}
}
```

```js
const TOKENS = ['dal', 'rice', 'curry', 'soup', 'gravel'];
const LOGITS = [5.0, 4.5, 4.0, 2.5, 0.5];           // already sorted, highest first

function rescale(ps) {
  const total = ps.reduce((a, b) => a + b, 0);
  return ps.map((p) => p / total);
}

function distribution(t, k, p) {
  if (t === 0) return [1];                          // greedy: division by zero is impossible
  let ps = rescale(LOGITS.map((x) => Math.exp((x - LOGITS[0]) / t)));
  ps = rescale(ps.slice(0, k));
  let total = 0;
  for (let i = 0; i < ps.length; i++) {
    total += ps[i];
    if (total >= p) return rescale(ps.slice(0, i + 1)); // the token that crosses the line stays
  }
  return ps;
}

let seed = 42;
function random() {
  seed = (seed * 48271) % 2147483647;               // Park-Miller: stays below 2 ** 53
  return seed / 2147483647;
}

for (const [t, k, p] of [[0, 5, 1], [0.5, 5, 1], [1, 5, 1], [2, 5, 1], [2, 3, 1], [1, 5, 0.9]]) {
  const ps = distribution(t, k, p), count = TOKENS.map(() => 0);
  for (let n = 0; n < 10000; n++) {
    let r = random(), i = 0;
    while (i < ps.length - 1 && r >= ps[i]) r -= ps[i++];   // walk along until r is used up
    count[i]++;
  }
  const parts = ps.map((x, i) => `${TOKENS[i]} ${x.toFixed(3)} ${count[i]}`);
  console.log([`T=${t.toFixed(1)} k=${k} p=${p.toFixed(1)}`, ...parts].join(' | '));
}
```

```output
T=0.0 k=5 p=1.0 | dal 1.000 10000
T=0.5 k=5 p=1.0 | dal 0.662 6713 | rice 0.244 2387 | curry 0.090 872 | soup 0.004 28 | gravel 0.000 0
T=1.0 k=5 p=1.0 | dal 0.484 4767 | rice 0.293 2983 | curry 0.178 1782 | soup 0.040 405 | gravel 0.005 63
T=2.0 k=5 p=1.0 | dal 0.360 3605 | rice 0.280 2828 | curry 0.218 2140 | soup 0.103 1079 | gravel 0.038 348
T=2.0 k=3 p=1.0 | dal 0.419 4256 | rice 0.326 3278 | curry 0.254 2466
T=1.0 k=5 p=0.9 | dal 0.506 5105 | rice 0.307 3022 | curry 0.186 1873
```

**What differs between the languages.** Never use the built-in random generators here if two services must agree: each language has its own algorithm, so equal seeds give different draws. In JavaScript all numbers are 64-bit floats, so a product above 2⁵³ loses digits. The products of this small generator stay below about 10¹⁴, so they are exact. A generator with a much larger constant would need `BigInt`.

## What goes wrong
- **Temperature is used against wrong answers.** T = 0 gives the most likely answer, not a true one. If the model believes something false, it now says it every time. See [[hallucination]].
- **Everything is changed at once.** High temperature with a very small p cancels itself. Change one setting, keep the other neutral (T = 1, p = 1), and measure.
- **Tests expect equal text at T = 0.** Results can still differ from run to run. Check the meaning or the structure, not the exact string.
- **Hot settings in structured output.** One unlucky token breaks a JSON answer. Use a low temperature, or let the server allow only tokens that fit the schema.

| Task | Start with |
|---|---|
| Extract, classify, write SQL | T = 0 or near it |
| Chat, explain | T around 0.7 to 1, p around 0.9 to 0.95 |
| Collect many ideas | T = 1 or a little higher, with top-p, and several answers |

Some newer hosted models do not accept these settings at all. Read the documentation of your model first.

## One level deeper
**The order of the filters is not standard.** Hugging Face Transformers applies temperature first, then top-k, then top-p. The server of llama.cpp puts temperature **last**: its default is T = 0.8, k = 40, p = 0.95, plus min-p 0.05. In the worked example with T = 2 and p = 0.9, temperature first keeps four tokens. Temperature last keeps three, because p sees the distribution at T = 1. So the same numbers behave differently on two servers.

**Min-p** removes each token whose probability is below a fraction of the best one. With 0.05 and a best token of 40%, the limit is 2%. It adapts to how sure the model is, like top-p, but it looks at the top token and not at the sum.

**Why T = 0 is not fully repeatable.** Floating point addition depends on the order: (a + b) + c can differ from a + (b + c) in the last digit. On a GPU the order can change with the size of the batch, and in [[continuous-batching]] this size depends on other users. If two tokens are almost equal, the last digit decides, and from there on the text is different. A fixed seed does not repair this, because it only fixes the random numbers.

**The point that is often missed:** sampling chooses one token at a time and never goes back. The most likely token at each step does not always give the most likely *sentence*. Beam search keeps several beginnings alive to get closer to it. It is used for translation, but in open text the most likely sentence is often dull.

## Check yourself
? What is the difference between top-k and top-p?
! Top-k keeps a fixed number of tokens. Top-p keeps as many as are needed to reach the sum p: few when the model is sure, many when it is not.

? The probabilities are 60%, 25%, 10% and 5%, and p = 0.8. Which tokens stay, and with which probabilities?
! 60% is not enough, and 60 + 25 = 85% crosses 80%. Two tokens stay. Rescaled: 60 ÷ 85 = 70.6% and 25 ÷ 85 = 29.4%.

? Can a higher temperature make the second token more likely than the first?
! No. Dividing all scores by the same positive number keeps their order. The gap only gets smaller, and at a very high T all tokens are almost equal.

? Your service runs at T = 0. The same prompt gives two different answers on a busy afternoon and never at night. Why?
! In the afternoon your request is calculated in batches of changing size. The rounding of the additions differs slightly, and two nearly equal tokens change places. Compare the meaning in tests, or store the first answer if you need it again.
