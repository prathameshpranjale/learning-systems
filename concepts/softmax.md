short: Softmax turns a list of scores into probabilities that add up to 1. Cross-entropy turns the probability of the right answer into one number, the loss, that training makes smaller.
lessons: llm-rag/6, llm-architecture/10, llm-architecture/2
---
## In plain words
Three friends must share one cake. Each one has a score for how much they helped. You want shares that follow the scores, are never negative, and together make exactly one cake. Softmax is a rule for cutting that cake. A small lead gives a clearly bigger piece, but nobody gets nothing.

**Softmax** raises e (about 2.718) to each score and divides by the sum of the results. The raw scores are called **logits**. **Cross-entropy** then grades the result: it is the negative logarithm of the probability that the right answer received.

## Why it exists
The last layer of a language model produces one number per token of the vocabulary. These numbers can be negative, and they have no fixed range. You cannot draw a random token from "3, 2, -1", and you cannot say how wrong such a list is.

Simple ideas fail:

- **Take the largest score.** This gives a choice but no degree of certainty. A tiny change of a weight usually changes nothing, so training gets no hint about the direction.
- **Divide each score by the sum.** With negative scores, some shares are negative, and the sum can even be zero.

Softmax fixes both. Every output is positive, the sum is 1, and the function is smooth: each small change of a score changes the result a little. [[training-loop|Gradient descent]] needs that.

## How it works
```flow
Scores (logits) > Subtract the largest > Raise e to each > Divide by the sum > Probabilities
Probability of the right answer > Take the logarithm > Change the sign > Loss
```

### From scores to probabilities
1. Compute e to the power of each score. The result is always positive.
2. Add the results.
3. Divide each result by that sum.

Only the **differences** between scores matter. Add 10 to every score: each power is multiplied by the same factor, e to the power of 10, and the division removes it again. A lead of 1 always means "2.718 times as likely", whether the scores are 3 and 2 or 103 and 102.

This fact also gives the safe way to compute it, which is the extra box in the picture. Subtract the largest score first. Then the largest power is e to the power of 0, which is 1, and nothing can overflow.

### From probabilities to a loss
The loss is −ln(p), where p is the probability of the right answer. With p = 1 the loss is 0. Each time p is halved, the loss grows by the same amount, 0.693. There is no upper limit, so a model that is sure and wrong pays a lot.

### Why the two belong together
The logarithm cancels the power of e. What remains is a very simple gradient for each score: **probability minus truth**, where the truth is 1 for the right answer and 0 for all others.

## Worked example
A model continues "Put the cup on the". Three candidates have the scores 3, 2 and −1. The text really continues with "shelf".

| Token | Score | e to the score | Probability | Truth | Gradient |
|---|---|---|---|---|---|
| table | 3 | 20.086 | 0.721 | 0 | 0.721 |
| **shelf** | 2 | 7.389 | 0.265 | 1 | −0.735 |
| moon | −1 | 0.368 | 0.013 | 0 | 0.013 |
| Sum | | 27.843 | 1 (rounded parts) | 1 | 0 |

The loss is −ln(0.265) = **1.33**. If the right token had been "moon", it would be −ln(0.0132) = 4.33.

Now make one training step directly on the scores, with step size 1: new score = old score − gradient.

| Token | New score | New probability |
|---|---|---|
| table | 3 − 0.721 = 2.279 | 0.382 |
| **shelf** | 2 + 0.735 = 2.735 | 0.603 |
| moon | −1 − 0.013 = −1.013 | 0.014 |

The loss fell from 1.33 to −ln(0.603) = 0.51. A real model cannot change scores directly. It changes the weights that produce them, but the signal starts here.

## In code
The program computes softmax in the direct way and in the safe way. Then it checks the rule "probability minus truth": it moves each score a little and measures how the loss changes.

```python
import math

def naive(z):
    try:
        powers = [math.exp(x) for x in z]
    except OverflowError:
        return None
    total = sum(powers)
    return [p / total for p in powers]

def softmax(z):
    top = max(z)                            # the largest power becomes e^0 = 1
    powers = [math.exp(x - top) for x in z]
    total = sum(powers)
    return [p / total for p in powers]

def loss(z, right):                         # never computes log(0)
    top = max(z)
    return top + math.log(sum(math.exp(x - top) for x in z)) - z[right]

def show(name, v):
    print(name, "overflow" if v is None else " ".join(f"{x:.3f}" for x in v))

small, big, right = [3.0, 1.0, 0.0], [1003.0, 1001.0, 1000.0], 1
show("naive, small scores:", naive(small))
show("naive, big scores:", naive(big))
show("safe, big scores:", softmax(big))
print(f"loss: {loss(small, right):.3f}")
p = softmax(small)
show("probability - truth:", [x - (i == right) for i, x in enumerate(p)])
measured, h = [], 1e-5
for i in range(3):
    up, down = small[:], small[:]
    up[i] += h
    down[i] -= h
    measured.append((loss(up, right) - loss(down, right)) / (2 * h))
show("measured gradient:", measured)
```

```java
import java.util.*;
import java.util.stream.*;

public class Main {
    static double[] naive(double[] z) {
        double sum = Arrays.stream(z).map(Math::exp).sum();
        if (Double.isInfinite(sum)) return null;           // exp does not throw in Java
        return Arrays.stream(z).map(x -> Math.exp(x) / sum).toArray();
    }
    static double[] softmax(double[] z) {
        double top = Arrays.stream(z).max().getAsDouble(); // the largest power becomes e^0 = 1
        double sum = Arrays.stream(z).map(x -> Math.exp(x - top)).sum();
        return Arrays.stream(z).map(x -> Math.exp(x - top) / sum).toArray();
    }
    static double loss(double[] z, int right) {            // never computes log(0)
        double top = Arrays.stream(z).max().getAsDouble();
        return top + Math.log(Arrays.stream(z).map(x -> Math.exp(x - top)).sum()) - z[right];
    }
    static void show(String name, double[] v) {
        System.out.println(name + " " + (v == null ? "overflow" : Arrays.stream(v)
            .mapToObj(x -> String.format(Locale.ROOT, "%.3f", x))
            .collect(Collectors.joining(" "))));
    }

    public static void main(String[] args) {
        double[] small = {3, 1, 0}, big = {1003, 1001, 1000};
        int right = 1;
        show("naive, small scores:", naive(small));
        show("naive, big scores:", naive(big));
        show("safe, big scores:", softmax(big));
        System.out.printf(Locale.ROOT, "loss: %.3f%n", loss(small, right));
        double[] gradient = softmax(small), measured = new double[3];
        gradient[right] -= 1;
        show("probability - truth:", gradient);
        double h = 1e-5;
        for (int i = 0; i < 3; i++) {
            double[] up = small.clone(), down = small.clone();
            up[i] += h;
            down[i] -= h;
            measured[i] = (loss(up, right) - loss(down, right)) / (2 * h);
        }
        show("measured gradient:", measured);
    }
}
```

```cpp
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <vector>
using Vec = std::vector<double>;

Vec powers(const Vec& z, double shift) {
    Vec out;
    for (double x : z) out.push_back(std::exp(x - shift));
    return out;
}
double sum(const Vec& v) {
    double s = 0;
    for (double x : v) s += x;
    return s;
}
Vec softmax(const Vec& z, double shift) {
    Vec p = powers(z, shift);
    double s = sum(p);
    for (double& x : p) x /= s;
    return p;
}
double top(const Vec& z) { return *std::max_element(z.begin(), z.end()); }

double loss(const Vec& z, size_t right) {   // never computes log(0)
    return top(z) + std::log(sum(powers(z, top(z)))) - z[right];
}
void show(const char* name, const Vec& v) {
    std::printf("%s", name);
    if (!std::isfinite(v[0])) std::printf(" overflow");   // infinity / infinity is not a number
    else for (double x : v) std::printf(" %.3f", x);
    std::printf("\n");
}

int main() {
    Vec small{3, 1, 0}, big{1003, 1001, 1000}, measured;
    size_t right = 1;
    show("naive, small scores:", softmax(small, 0));
    show("naive, big scores:", softmax(big, 0));
    show("safe, big scores:", softmax(big, top(big)));    // the largest power becomes e^0 = 1
    std::printf("loss: %.3f\n", loss(small, right));
    Vec gradient = softmax(small, top(small));
    gradient[right] -= 1;
    show("probability - truth:", gradient);
    const double h = 1e-5;
    for (size_t i = 0; i < small.size(); i++) {
        Vec up = small, down = small;
        up[i] += h;
        down[i] -= h;
        measured.push_back((loss(up, right) - loss(down, right)) / (2 * h));
    }
    show("measured gradient:", measured);
}
```

```go
package main

import (
	"fmt"
	"math"
	"slices"
)

// powers returns e^(x-shift) for each x, and their sum.
func powers(z []float64, shift float64) (out []float64, sum float64) {
	for _, x := range z {
		out = append(out, math.Exp(x-shift))
		sum += out[len(out)-1]
	}
	return
}

func softmax(z []float64, shift float64) (p []float64) {
	p, sum := powers(z, shift)
	for i := range p {
		p[i] /= sum
	}
	return
}

func loss(z []float64, right int) float64 { // never computes log(0)
	_, sum := powers(z, slices.Max(z))
	return slices.Max(z) + math.Log(sum) - z[right]
}

func show(name string, v []float64) {
	if math.IsNaN(v[0]) { // infinity / infinity is not a number
		fmt.Println(name, "overflow")
		return
	}
	fmt.Printf("%s %.3f %.3f %.3f\n", name, v[0], v[1], v[2])
}

func main() {
	small, big, right := []float64{3, 1, 0}, []float64{1003, 1001, 1000}, 1
	measured, h := make([]float64, 3), 1e-5
	show("naive, small scores:", softmax(small, 0))
	show("naive, big scores:", softmax(big, 0))
	show("safe, big scores:", softmax(big, slices.Max(big))) // the largest power becomes 1
	fmt.Printf("loss: %.3f\n", loss(small, right))
	gradient := softmax(small, slices.Max(small))
	gradient[right] -= 1
	show("probability - truth:", gradient)
	for i := range measured {
		up, down := slices.Clone(small), slices.Clone(small)
		up[i], down[i] = up[i]+h, down[i]-h
		measured[i] = (loss(up, right) - loss(down, right)) / (2 * h)
	}
	show("measured gradient:", measured)
}
```

```js
const powers = (z, shift) => z.map((x) => Math.exp(x - shift));
const sum = (v) => v.reduce((a, b) => a + b, 0);

function softmax(z, shift = Math.max(...z)) { // default: the largest power becomes e^0 = 1
  const p = powers(z, shift), s = sum(p);
  return p.map((x) => x / s);
}

function loss(z, right) {                     // never computes log(0)
  const top = Math.max(...z);
  return top + Math.log(sum(powers(z, top))) - z[right];
}

function show(name, v) {                      // infinity / infinity is NaN
  console.log(name, Number.isNaN(v[0]) ? 'overflow' : v.map((x) => x.toFixed(3)).join(' '));
}

const small = [3, 1, 0], big = [1003, 1001, 1000], right = 1;
show('naive, small scores:', softmax(small, 0));
show('naive, big scores:', softmax(big, 0));
show('safe, big scores:', softmax(big));
console.log('loss:', loss(small, right).toFixed(3));
show('probability - truth:', softmax(small).map((p, i) => p - (i === right ? 1 : 0)));

const h = 1e-5;
const moved = (i, d) => loss(small.map((x, j) => (j === i ? x + d : x)), right);
show('measured gradient:', small.map((_, i) => (moved(i, h) - moved(i, -h)) / (2 * h)));
```

```output
naive, small scores: 0.844 0.114 0.042
naive, big scores: overflow
safe, big scores: 0.844 0.114 0.042
loss: 2.170
probability - truth: 0.844 -0.886 0.042
measured gradient: 0.844 -0.886 0.042
```

**What differs between the languages.** Python raises `OverflowError` for `math.exp(1000)`. The other four return infinity without any error, and infinity divided by infinity gives NaN ("not a number"). That NaN then spreads through every later calculation. NumPy and PyTorch behave like those four, not like plain Python.

## What goes wrong
- **Softmax is applied twice.** `CrossEntropyLoss` in PyTorch expects raw logits and applies the softmax itself. If the model already ends with a softmax, training still runs, but the scores are squeezed between 0 and 1 and learning is slow. Fix: give the loss raw logits.
- **The loss becomes infinite or NaN.** The code computes the softmax first and the logarithm later. A very small probability is rounded to 0, and the logarithm of 0 is minus infinity. Fix: use a combined function such as `log_softmax` or `logsumexp`.
- **The probability is read as truth.** 0.95 means "far ahead of the other candidates". It does not mean "right in 95% of cases". Fix: measure this on test data before you use the number as a limit.
- **The wrong axis.** Softmax over the batch in place of the vocabulary gives numbers that look fine. Fix: check that each row adds up to 1.

| Choose | When |
|---|---|
| Softmax | Exactly one answer is right: the next token, one class of ten |
| Sigmoid for each score | Several labels can be true at once: tags of an article |
| Only the largest score | You need the choice and not the probability. Softmax never changes the order |

## One level deeper
**Number formats set the limits.** e to the power of x overflows above about 709 in 64-bit, about 88.7 in 32-bit, and already about 11.1 in 16-bit float16. See [[floating-point]]. Subtracting the maximum removes the overflow, but very small results can still become 0. For this reason a loss stays in logarithms from start to end.

**A fresh model has a known loss.** With random weights all tokens are about equally likely. For a vocabulary of 50,257 tokens the loss should start near ln(50,257) = 10.8. A first value of 25 points to a mistake in the initial weights.

**Softmax is used in two places.** At the output it runs over the vocabulary, and [[sampling]] with a temperature divides the scores before it. Inside [[attention]] it runs over the tokens of the text. There, the sum of 1 has a side effect: a token that needs nothing from the others must still put its weight somewhere. Researchers found that many models put it on the first tokens of the text. They call these tokens *attention sinks*.

**The loss never reaches zero.** A probability of exactly 1 would need an infinite lead in score. So the scores can keep growing, and the model becomes too sure of itself. *Label smoothing* fights this: the target gives the right class a little less than 1 and shares the rest. The original transformer used a value of 0.1.

## Check yourself
? What does softmax guarantee about its output?
! Every value is positive (in exact arithmetic), all values add up to 1, and the order of the scores is kept.

? You add 100 to every logit. What happens to the probabilities?
! Nothing. Each power is multiplied by the same factor, and the division by the sum removes it. Only differences between scores count.

? Why is −ln(p) a better loss than 1 − p?
! 1 − p can never be more than 1, so a very wrong answer costs hardly more than a wrong one. Together with softmax its gradient also almost disappears when p is near 0, exactly where the model must learn most. With −ln(p) the gradient is p − 1, which is close to −1 there.

? Training runs well for hours, and then the loss is suddenly NaN. Which two causes do you check in the loss code?
! First, an overflow in the exponential, because the maximum is not subtracted. Second, a logarithm of 0, because the softmax and the logarithm are separate steps. Compute both together from raw logits. If the logits themselves are huge, look at the learning rate and at gradient clipping.
