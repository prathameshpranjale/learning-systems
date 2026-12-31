short: Training repeats one small cycle: predict, measure the error, find out how each weight influenced it, and move every weight a little in the better direction. Gradient descent is the name of the last step.
lessons: llm-architecture/10, llm-architecture/5, llm-rag/5
---
## In plain words
You stand on a hill in thick fog and want to reach the valley. You cannot see it, but you can feel the slope under your feet. So you take one step downhill, feel again, and take the next step. After many steps you arrive at a low place.

A **training loop** does this with a model. The height is the **loss**, one number that says how wrong the model is. The position is the set of all weights. The slope is the **gradient**: for each weight, it tells how much the loss changes when this weight changes a little. **Gradient descent** moves every weight a small step against its gradient, again and again.

## Why it exists
A small model with two weights could be tuned by hand. A language model has billions. Trying values is hopeless: with only 10 candidates per weight, 20 weights already give 10²⁰ combinations.

For a straight line through points there is a formula that gives the best weights at once. For a network with non-linear layers no such formula exists.

What is possible is a *local* question: which small change would reduce the error now? **Backpropagation** answers it for all weights together, at a cost of only a few times one prediction. That is what makes training of large models possible at all.

## How it works
```graph
node Batch 0 0 store
node Forward pass 1 0
node Loss 2 0
node Backward pass 2 1
node Optimizer 1 1
node Weights 0 1 store
Batch -> Forward pass
Forward pass -> Loss: predictions
Loss -> Backward pass: slope
Backward pass -> Optimizer: gradients
Optimizer -> Weights: update
Weights -> Forward pass: next round
```

1. **Batch.** Take some random examples. For a language model, an example is a piece of text, and the target at each place is simply the next token.
2. **Forward pass.** Run the model and get a score for each possible answer.
3. **Loss.** Turn the scores into probabilities with [[softmax]]. The loss is −ln of the probability that the right answer got. Take the average over the batch.
4. **Backward pass.** Go through the layers from the end to the start. Each layer is told how much the loss changes when its *output* changes. From that it calculates the gradients of its own weights, and the same information for the layer before it. This is the chain rule from school, applied layer by layer.
5. **Update.** new weight = old weight − learning rate × gradient.
6. **Reset** the gradients to zero, and start again with the next batch.

The **learning rate** is the length of the step. It is the setting that breaks training most often.

### Why AdamW and not the plain step?
Plain gradient descent uses one step size for all weights. But gradients of different weights can differ by a factor of a thousand. **AdamW** keeps two running averages per weight: the mean of recent gradients, and the mean of their squares. It divides the first by the root of the second. So the scale of the gradients cancels out: a weight moves by about the learning rate when its gradients keep pointing the same way, and by less when they change sign. Both averages start at zero and are too small at first, so AdamW divides them by a correction factor in the early steps. The "W" stands for *weight decay*: each step also pulls the weight a little towards zero.

## Worked example
### One backward pass by hand
Two layers with one weight each: h = w1 × x, then y = w2 × h. The loss is (y − target)². Let x = 1, w1 = 2, w2 = 3 and target = 4. Forward: h = 2, y = 6, loss = 4. Now backwards:

| How much does the loss change with ... | Calculation | Result |
|---|---|---|
| y | 2 × (y − target) = 2 × 2 | 4 |
| w2 | slope at y × h = 4 × 2 | **8** |
| h | slope at y × w2 = 4 × 3 | 12 |
| w1 | slope at h × x = 12 × 1 | **12** |

The third row is the message that layer 2 passes back to layer 1. A test: with w1 = 2.01, y is 6.03 and the loss is 4.1209. It rose by about 0.12, which is 12 × 0.01. One backward pass gives such a number for *every* weight, without testing each one.

### Many steps
One weight w, model y = w × x, and two examples: (1, 3) and (2, 6). The right answer is w = 3. We use the mean squared error, because it is easy to calculate by hand:

- Loss = ((w − 3)² + (2w − 6)²) ÷ 2 = 2.5 × (w − 3)²
- Gradient = 5 × (w − 3)

Start at w = 0 and change only the learning rate:

| Step | rate 0.1: w | loss | rate 0.5: w | loss |
|---|---|---|---|---|
| 0 | 0 | 22.5 | 0 | 22.5 |
| 1 | 1.5 | 5.63 | 7.5 | 50.6 |
| 2 | 2.25 | 1.41 | −3.75 | 113.9 |
| 3 | 2.625 | 0.35 | 13.125 | 256.3 |

The first gradient is 5 × (0 − 3) = −15. With rate 0.5 the weight moves by 7.5, jumps over the valley and lands **higher** than before. Each further jump is longer.

In this example each step multiplies the distance to 3 by (1 − 5 × rate). Above a rate of 0.4 the size of this factor is larger than 1, and the training explodes. Real models have no such simple limit, but the behaviour is the same.

## In code
A complete loop without any library. The model predicts the next word from the current one, and its weights are a table of 4 × 4 scores. The text always continues in the same way, except after word 1: there 2 and 3 are equally frequent. So the best possible loss is not 0 but (4 ÷ 12) × ln 2 = 0.231.

The model has only one layer, so the backward pass is one line. For softmax followed by −ln, the gradient of each score is simply *probability minus truth*, where the truth is 1 for the right word and 0 for all others.

```python
import math

TEXT = [0, 1, 2, 0, 1, 3, 0, 1, 2, 0, 1, 3, 0]
N, V = len(TEXT) - 1, 4

def softmax(scores):
    e = [math.exp(s) for s in scores]
    return [x / sum(e) for x in e]

def train(name, rate, adam):
    w, m, s = ([[0.0] * V for _ in range(V)] for _ in range(3))
    for t in range(201):
        g = [[0.0] * V for _ in range(V)]            # 6. start with empty gradients
        loss = 0.0
        for now, target in zip(TEXT, TEXT[1:]):      # 1. the target is the next word
            p = softmax(w[now])                      # 2. forward pass
            loss -= math.log(p[target]) / N          # 3. loss
            for j in range(V):                       # 4. gradient: probability minus truth
                g[now][j] += (p[j] - (j == target)) / N
        if t in (0, 10, 50, 200):
            print(f"{name} step {t}: loss {loss:.3f}")
        for i in range(V):                           # 5. update
            for j in range(V):
                step = g[i][j]
                if adam:
                    m[i][j] = 0.9 * m[i][j] + 0.1 * g[i][j]
                    s[i][j] = 0.999 * s[i][j] + 0.001 * g[i][j] ** 2
                    mean = m[i][j] / (1 - 0.9 ** (t + 1))
                    square = s[i][j] / (1 - 0.999 ** (t + 1))
                    step = mean / (math.sqrt(square) + 1e-8) + 0.01 * w[i][j]
                w[i][j] -= rate * step
    print("  after word 1:", *(f"{x:.3f}" for x in softmax(w[1])))

train("plain", 0.5, False)
train("AdamW", 0.05, True)
```

```java
import java.util.*;

public class Main {
    static final int[] TEXT = {0, 1, 2, 0, 1, 3, 0, 1, 2, 0, 1, 3, 0};
    static final int N = TEXT.length - 1, V = 4;

    static double[] softmax(double[] scores) {
        double[] p = Arrays.stream(scores).map(Math::exp).toArray();
        double sum = Arrays.stream(p).sum();
        return Arrays.stream(p).map(x -> x / sum).toArray();
    }

    static void train(String name, double rate, boolean adam) {
        double[][] w = new double[V][V], m = new double[V][V], s = new double[V][V];
        for (int t = 0; t <= 200; t++) {
            double[][] g = new double[V][V];             // 6. start with empty gradients
            double loss = 0;
            for (int i = 0; i < N; i++) {
                int now = TEXT[i], target = TEXT[i + 1]; // 1. the target is the next word
                double[] p = softmax(w[now]);            // 2. forward pass
                loss -= Math.log(p[target]) / N;         // 3. loss
                for (int j = 0; j < V; j++)              // 4. gradient: probability minus truth
                    g[now][j] += (p[j] - (j == target ? 1 : 0)) / N;
            }
            if (t == 0 || t == 10 || t == 50 || t == 200)
                System.out.printf(Locale.ROOT, "%s step %d: loss %.3f\n", name, t, loss);
            for (int i = 0; i < V; i++) for (int j = 0; j < V; j++) {   // 5. update
                double step = g[i][j];
                if (adam) {
                    m[i][j] = 0.9 * m[i][j] + 0.1 * g[i][j];
                    s[i][j] = 0.999 * s[i][j] + 0.001 * g[i][j] * g[i][j];
                    double mean = m[i][j] / (1 - Math.pow(0.9, t + 1));
                    double square = s[i][j] / (1 - Math.pow(0.999, t + 1));
                    step = mean / (Math.sqrt(square) + 1e-8) + 0.01 * w[i][j];
                }
                w[i][j] -= rate * step;
            }
        }
        var line = new StringBuilder("  after word 1:");
        for (double x : softmax(w[1])) line.append(String.format(Locale.ROOT, " %.3f", x));
        System.out.println(line);
    }

    public static void main(String[] args) {
        train("plain", 0.5, false);
        train("AdamW", 0.05, true);
    }
}
```

```cpp
#include <array>
#include <cmath>
#include <cstdio>
#include <string>

constexpr int N = 12, V = 4;
constexpr int TEXT[N + 1] = {0, 1, 2, 0, 1, 3, 0, 1, 2, 0, 1, 3, 0};
using Row = std::array<double, V>;
using Table = std::array<Row, V>;

Row softmax(Row r) {
    double sum = 0;
    for (double& x : r) sum += x = std::exp(x);
    for (double& x : r) x /= sum;
    return r;
}

void train(const std::string& name, double rate, bool adam) {
    Table w{}, m{}, s{};
    for (int t = 0; t <= 200; t++) {
        Table g{};                                   // 6. start with empty gradients
        double loss = 0;
        for (int i = 0; i < N; i++) {
            int now = TEXT[i], target = TEXT[i + 1]; // 1. the target is the next word
            Row p = softmax(w[now]);                 // 2. forward pass
            loss -= std::log(p[target]) / N;         // 3. loss
            for (int j = 0; j < V; j++)              // 4. gradient: probability minus truth
                g[now][j] += (p[j] - (j == target)) / N;
        }
        if (t == 0 || t == 10 || t == 50 || t == 200)
            std::printf("%s step %d: loss %.3f\n", name.c_str(), t, loss);
        for (int i = 0; i < V; i++) for (int j = 0; j < V; j++) {   // 5. update
            double step = g[i][j];
            if (adam) {
                m[i][j] = 0.9 * m[i][j] + 0.1 * g[i][j];
                s[i][j] = 0.999 * s[i][j] + 0.001 * g[i][j] * g[i][j];
                double mean = m[i][j] / (1 - std::pow(0.9, t + 1));
                double square = s[i][j] / (1 - std::pow(0.999, t + 1));
                step = mean / (std::sqrt(square) + 1e-8) + 0.01 * w[i][j];
            }
            w[i][j] -= rate * step;
        }
    }
    std::printf("  after word 1:");
    for (double x : softmax(w[1])) std::printf(" %.3f", x);
    std::printf("\n");
}

int main() {
    train("plain", 0.5, false);
    train("AdamW", 0.05, true);
}
```

```go
package main

import (
	"fmt"
	"math"
)

var text = []int{0, 1, 2, 0, 1, 3, 0, 1, 2, 0, 1, 3, 0}

type row [4]float64

func softmax(r row) row {
	a, b, c, d := math.Exp(r[0]), math.Exp(r[1]), math.Exp(r[2]), math.Exp(r[3])
	sum := a + b + c + d
	return row{a / sum, b / sum, c / sum, d / sum}
}

func train(name string, rate float64, adam bool) {
	var w, m, s [4]row
	n := len(text) - 1
	for t := range 201 {
		g, loss := [4]row{}, 0.0 // 6. start with empty gradients
		for i, now := range text[:n] {
			target := text[i+1]                      // 1. the target is the next word
			p := softmax(w[now])                     // 2. forward pass
			loss -= math.Log(p[target]) / float64(n) // 3. loss
			p[target]--                              // 4. gradient: probability minus truth
			for j := range p {
				g[now][j] += p[j] / float64(n)
			}
		}
		if t == 0 || t == 10 || t == 50 || t == 200 {
			fmt.Printf("%s step %d: loss %.3f\n", name, t, loss)
		}
		for k := range 16 { // 5. update
			i, j := k/4, k%4
			step := g[i][j]
			if adam {
				m[i][j] = 0.9*m[i][j] + 0.1*step
				s[i][j] = 0.999*s[i][j] + 0.001*step*step
				mean := m[i][j] / (1 - math.Pow(0.9, float64(t+1)))
				square := s[i][j] / (1 - math.Pow(0.999, float64(t+1)))
				step = mean/(math.Sqrt(square)+1e-8) + 0.01*w[i][j]
			}
			w[i][j] -= rate * step
		}
	}
	p := softmax(w[1])
	fmt.Printf("  after word 1: %.3f %.3f %.3f %.3f\n", p[0], p[1], p[2], p[3])
}

func main() {
	train("plain", 0.5, false)
	train("AdamW", 0.05, true)
}
```

```js
const TEXT = [0, 1, 2, 0, 1, 3, 0, 1, 2, 0, 1, 3, 0];
const N = TEXT.length - 1, V = 4;
const table = () => Array.from({ length: V }, () => Array(V).fill(0));

function softmax(scores) {
  const e = scores.map(Math.exp), sum = e.reduce((a, b) => a + b);
  return e.map(x => x / sum);
}

function train(name, rate, adam) {
  const w = table(), m = table(), s = table();
  for (let t = 0; t <= 200; t++) {
    const g = table();                                 // 6. start with empty gradients
    let loss = 0;
    for (let i = 0; i < N; i++) {
      const now = TEXT[i], target = TEXT[i + 1];       // 1. the target is the next word
      const p = softmax(w[now]);                       // 2. forward pass
      loss -= Math.log(p[target]) / N;                 // 3. loss
      p.forEach((x, j) => { g[now][j] += (x - (j === target ? 1 : 0)) / N; }); // 4. gradient
    }
    if ([0, 10, 50, 200].includes(t)) console.log(`${name} step ${t}: loss ${loss.toFixed(3)}`);
    for (let i = 0; i < V; i++) for (let j = 0; j < V; j++) {   // 5. update
      let step = g[i][j];
      if (adam) {
        m[i][j] = 0.9 * m[i][j] + 0.1 * step;
        s[i][j] = 0.999 * s[i][j] + 0.001 * step * step;
        const mean = m[i][j] / (1 - 0.9 ** (t + 1)), square = s[i][j] / (1 - 0.999 ** (t + 1));
        step = mean / (Math.sqrt(square) + 1e-8) + 0.01 * w[i][j];
      }
      w[i][j] -= rate * step;
    }
  }
  console.log('  after word 1:', ...softmax(w[1]).map(x => x.toFixed(3)));
}

train('plain', 0.5, false);
train('AdamW', 0.05, true);
```

```output
plain step 0: loss 1.386
plain step 10: loss 0.853
plain step 50: loss 0.392
plain step 200: loss 0.267
  after word 1: 0.015 0.015 0.485 0.485
AdamW step 0: loss 1.386
AdamW step 10: loss 0.838
AdamW step 50: loss 0.300
AdamW step 200: loss 0.243
  after word 1: 0.004 0.004 0.496 0.496
```

**What differs between the languages.** Every version creates a new gradient table in each round, so step 6 cannot be forgotten. In PyTorch the gradients live next to the weights and are *added up*. There you must call `optimizer.zero_grad()` yourself. The first loss is ln 4 = 1.386 in both runs, because equal scores mean four equal guesses. The two rates cannot be compared directly, since AdamW rescales each step.

## What goes wrong
| You see | Likely cause | What to do |
|---|---|---|
| Loss rises or becomes NaN (not a number) | Learning rate too high, or an overflow | Divide the rate by 10, clip the gradients |
| Loss does not move | Rate far too low, or the weights are frozen | Check that a weight changes after one step |
| First loss far above ln(number of classes) | Bad start values or wrong labels | Print one batch as readable text |
| Training loss falls, loss on new text rises | The model memorises | More data, or stop earlier |
| Loss jumps after a restart | Only the weights were saved | Save the optimizer state and the data position too |

- **Gradients are not reset.** The old gradients add to the new ones, and the steps go in old directions. Reset once per update.
- **The test leaks into the training.** If some evaluation texts are also in the training data, the result looks excellent and means nothing. Remove duplicates before you split. See [[machine-learning-basics]].

**Clipping** in the first row means: if the vector of all gradients is longer than a limit, often 1.0, shrink it to this length. The direction stays.

## One level deeper
**Why does backpropagation need so much memory?** The gradient of a matrix is built from the error at its output and the *input* that it received. So the forward pass must keep the inputs of all layers until the backward pass uses them. *Gradient checkpointing* keeps only some of them and calculates the rest again. It pays with time to save memory.

**The memory of the optimizer.** AdamW stores two extra numbers per weight. With 32-bit numbers, a model of 8 billion weights needs 32 GB for the weights, 32 GB for the gradients and 64 GB for the two averages. That is 128 GB before the first text is loaded. This is one reason for [[distributed-training]], and for [[lora]], which trains only small extra matrices.

**The rate is a curve, not a number.** Large models start with a *warm-up*: the rate rises from almost 0 over some hundred or thousand steps, partly because the averages of AdamW are still unreliable. Then it falls slowly, often along a cosine.

**Is the lowest point reached?** Not in general. The loss of a deep network has many low places and flat areas. In practice, many different low places work about equally well. The loop finds a *good* set of weights, not provably the best.

## Check yourself
? What does the gradient of one weight tell you?
! How strongly, and in which direction, the loss changes when this weight grows a little. A positive gradient means: make the weight smaller.

? A model chooses between 50,000 tokens. What loss do you expect in the first step?
! About ln(50,000) = 10.8, because an untrained model should spread its probability evenly. A much higher value points to a bug.

? What is the difference between backpropagation and gradient descent?
! Backpropagation calculates the gradients. Gradient descent uses them to change the weights. AdamW is another rule for the second part, and it needs the same backpropagation.

? The loss was 2.1, then 3.5, then 9, then NaN. What do you do?
! The steps are too long. Restart from the last good checkpoint with a smaller rate, and check warm-up and clipping. If it happens at one place in the data again, look at that batch.

? Your training code is new. What is the fastest test that it works at all?
! Train on about ten examples until the loss is almost zero. If the model cannot even learn these by heart, there is a bug in the labels, the gradients or the update.
