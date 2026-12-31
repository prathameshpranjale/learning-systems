short: A model is only useful if it works on data it has never seen. Overfitting means that it memorised its training data. Precision and recall count the two kinds of mistakes it makes.
lessons: llm-rag/5, llm-rag/11, llm-rag/10
---
## In plain words
A student prepares for an exam with ten old question papers. One student learns all the answers by heart. He gets 100% on the old papers and fails the real exam. Another student learns the method. She makes a few mistakes on the old papers and passes the real exam.

The first student **overfits**. In one sentence: a model overfits when it learns the accidents of its training examples in place of the general rule, so it is much better on old data than on new data.

**Precision** and **recall** then describe the mistakes on new data. Precision asks: when the model says yes, how often is it right? Recall asks: of all the real yes cases, how many did it find?

## Why it exists
A model that stores every training example and looks it up again has a perfect training score. It has learned nothing. So the score on the training data cannot tell you if the model is good. You need data that the model did not see, and that is the reason for the split into training, validation and test data.

The second problem is the score itself. The obvious one is **accuracy**: the share of correct answers. It breaks when one class is rare. If 1 ticket in 100 is urgent, a program that always answers "not urgent" is 99% accurate and useless. Accuracy also hides *which* mistake happened. A false alarm costs a minute. A missed emergency can cost a customer. Precision and recall keep the two mistakes apart.

## How it works
A **model** is a function with adjustable numbers. **Training** sets these numbers so that the output fits examples whose right answer, the **label**, is known.

### Three sets of data
```graph
node All examples 0 1 store
node Training 1 0
node Validation 1 1
node Test 1 2
node Model 2 0
node Choose settings 2 1
node Final number 2 2
All examples -> Training
All examples -> Validation
All examples -> Test
Training -> Model: learns
Model -> Choose settings: variants
Validation -> Choose settings: compare
Choose settings -> Final number: winner
Test -> Final number: used once
```

1. The model learns from the **training** set.
2. You compare settings on the **validation** set, for example the size of the model.
3. You measure once on the **test** set and report that number.

Every decision that you make by looking at a set uses this set up a little. After 200 experiments, the winner on the validation set is partly the lucky one. That is why a third set exists.

### Too simple, too flexible
- **Underfitting**: the model is too simple for the pattern. It is bad on training data and on new data. This error is called **bias**.
- **Overfitting**: the model is so flexible that it also follows the noise. It is excellent on training data and clearly worse on new data. This error is called **variance**, because another training sample would give a very different model.

Two bad scores mean underfitting. A large gap between them means overfitting.

### Four counts
Every yes or no prediction falls into one of four boxes. The table of these boxes is the **confusion matrix**.

| | Really yes | Really no |
|---|---|---|
| Model says yes | true positive (TP) | false positive (FP) |
| Model says no | false negative (FN) | true negative (TN) |

- Precision = TP ÷ (TP + FP)
- Recall = TP ÷ (TP + FN)
- F1 = 2 × precision × recall ÷ (precision + recall). It is low as soon as one of the two is low.

Most models give a score, not a yes. You choose the **threshold** above which the score counts as yes. A higher threshold gives fewer alarms: recall can only fall or stay the same, and precision usually rises.

## Worked example
A model marks urgent support tickets. The validation set has 500 tickets, and 40 of them are really urgent. We compare two thresholds.

| | Threshold 0.4 | Threshold 0.7 |
|---|---|---|
| Marked urgent | 50 | 30 |
| TP, FP | 32, 18 | 27, 3 |
| FN, TN | 8, 442 | 13, 457 |
| Accuracy | 474 ÷ 500 = 94.8% | 484 ÷ 500 = 96.8% |
| Precision | 32 ÷ 50 = 64% | 27 ÷ 30 = 90% |
| Recall | 32 ÷ 40 = 80% | 27 ÷ 40 = 67.5% |
| F1 | 0.71 | 0.77 |

Threshold 0.7 wins on accuracy, precision and F1. Now add the cost. A false alarm takes 5 minutes to check. A missed urgent ticket costs about 50 minutes of repair later.

- Threshold 0.4: 18 × 5 + 8 × 50 = **490 minutes**
- Threshold 0.7: 3 × 5 + 13 × 50 = **665 minutes**

The threshold with the worse F1 is the better choice here. F1 treats both mistakes as equally important, and your business seldom does. Note also that "never urgent" would reach 460 ÷ 500 = 92% accuracy.

## In code
The model is **k nearest neighbours**: to classify a number, look at the k closest training examples and take the majority. Small k is flexible, large k is simple. Two training labels (27 and 65) are noise on purpose. With k = 1 the model copies this noise. With k = 15 it always answers with the most common class. Both reach 7 of 12 on new data, for opposite reasons, and only the other numbers show which illness it is.

```python
TRAIN = [(5, 0), (10, 0), (16, 0), (21, 0), (27, 1), (32, 0), (38, 0), (43, 0),
         (49, 0), (54, 1), (60, 1), (65, 0), (71, 1), (77, 1), (83, 1)]
VALID = [(8, 0), (19, 0), (26, 0), (28, 0), (35, 0), (46, 0),
         (55, 1), (57, 0), (63, 1), (66, 1), (74, 1), (80, 1)]

def predict(x, k):
    near = sorted(TRAIN, key=lambda p: (abs(p[0] - x), p[0]))[:k]
    return int(2 * sum(label for _, label in near) > k)     # majority vote

def ratio(a, b):
    return f"{a / b:.2f}" if b else "none"   # no alarms at all: precision has no value

for k in (1, 5, 15):
    fit = sum(predict(x, k) == y for x, y in TRAIN)
    pairs = [(predict(x, k), y) for x, y in VALID]
    tp, fp, fn = (pairs.count(p) for p in ((1, 1), (1, 0), (0, 1)))
    ok = len(VALID) - fp - fn
    print(f"k={k} train {fit}/{len(TRAIN)} valid {ok}/{len(VALID)}",
          f"precision {ratio(tp, tp + fp)} recall {ratio(tp, tp + fn)}")
```

```java
import java.util.*;

public class Main {
    static final int[][] TRAIN = {{5, 0}, {10, 0}, {16, 0}, {21, 0}, {27, 1}, {32, 0}, {38, 0},
        {43, 0}, {49, 0}, {54, 1}, {60, 1}, {65, 0}, {71, 1}, {77, 1}, {83, 1}};
    static final int[][] VALID = {{8, 0}, {19, 0}, {26, 0}, {28, 0}, {35, 0}, {46, 0},
        {55, 1}, {57, 0}, {63, 1}, {66, 1}, {74, 1}, {80, 1}};

    static int predict(int x, int k) {
        int votes = Arrays.stream(TRAIN)
            .sorted(Comparator.<int[]>comparingInt(p -> Math.abs(p[0] - x))
                .thenComparingInt(p -> p[0]))
            .limit(k).mapToInt(p -> p[1]).sum();
        return 2 * votes > k ? 1 : 0;                       // majority vote
    }

    static String ratio(int a, int b) {     // no alarms at all: precision has no value
        return b == 0 ? "none" : String.format(Locale.ROOT, "%.2f", (double) a / b);
    }

    public static void main(String[] args) {
        for (int k : new int[]{1, 5, 15}) {
            int fit = 0, tp = 0, fp = 0, fn = 0;
            for (int[] p : TRAIN) if (predict(p[0], k) == p[1]) fit++;
            for (int[] p : VALID) {
                int guess = predict(p[0], k);
                if (guess == 1 && p[1] == 1) tp++;
                if (guess == 1 && p[1] == 0) fp++;
                if (guess == 0 && p[1] == 1) fn++;
            }
            System.out.printf("k=%d train %d/%d valid %d/%d precision %s recall %s%n",
                k, fit, TRAIN.length, VALID.length - fp - fn, VALID.length,
                ratio(tp, tp + fp), ratio(tp, tp + fn));
        }
    }
}
```

```cpp
#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>

struct Point { int x, label; };
const std::vector<Point> TRAIN = {{5, 0}, {10, 0}, {16, 0}, {21, 0}, {27, 1}, {32, 0}, {38, 0},
    {43, 0}, {49, 0}, {54, 1}, {60, 1}, {65, 0}, {71, 1}, {77, 1}, {83, 1}};
const std::vector<Point> VALID = {{8, 0}, {19, 0}, {26, 0}, {28, 0}, {35, 0}, {46, 0},
    {55, 1}, {57, 0}, {63, 1}, {66, 1}, {74, 1}, {80, 1}};

int predict(int x, int k) {
    auto near = TRAIN;
    std::partial_sort(near.begin(), near.begin() + k, near.end(), [x](Point a, Point b) {
        int da = std::abs(a.x - x), db = std::abs(b.x - x);
        return da != db ? da < db : a.x < b.x;
    });
    int votes = 0;
    for (int i = 0; i < k; i++) votes += near[i].label;
    return 2 * votes > k;                                   // majority vote
}

std::string ratio(int a, int b) {
    if (b == 0) return "none";              // no alarms at all: precision has no value
    char text[16];
    std::snprintf(text, sizeof text, "%.2f", static_cast<double>(a) / b);
    return text;
}

int main() {
    for (int k : {1, 5, 15}) {
        int fit = 0, tp = 0, fp = 0, fn = 0;
        for (auto p : TRAIN) fit += predict(p.x, k) == p.label;
        for (auto p : VALID) {
            int guess = predict(p.x, k);
            tp += guess && p.label;
            fp += guess && !p.label;
            fn += !guess && p.label;
        }
        int n = static_cast<int>(VALID.size());
        std::printf("k=%d train %d/%zu valid %d/%d precision %s recall %s\n", k, fit, TRAIN.size(),
                    n - fp - fn, n, ratio(tp, tp + fp).c_str(), ratio(tp, tp + fn).c_str());
    }
}
```

```go
package main

import (
	"cmp"
	"fmt"
	"slices"
)

type point struct{ x, label int }

var train = []point{{5, 0}, {10, 0}, {16, 0}, {21, 0}, {27, 1}, {32, 0}, {38, 0}, {43, 0},
	{49, 0}, {54, 1}, {60, 1}, {65, 0}, {71, 1}, {77, 1}, {83, 1}}
var valid = []point{{8, 0}, {19, 0}, {26, 0}, {28, 0}, {35, 0}, {46, 0},
	{55, 1}, {57, 0}, {63, 1}, {66, 1}, {74, 1}, {80, 1}}

func predict(x, k int) int {
	near := slices.Clone(train)
	dist := func(p point) int { return max(p.x-x, x-p.x) }
	slices.SortFunc(near, func(a, b point) int {
		return cmp.Or(cmp.Compare(dist(a), dist(b)), cmp.Compare(a.x, b.x))
	})
	votes := 0
	for _, p := range near[:k] {
		votes += p.label
	}
	return 2 * votes / (k + 1) // majority vote for odd k: 0 or 1
}

func ratio(a, b int) string {
	if b == 0 {
		return "none" // no alarms at all: precision has no value
	}
	return fmt.Sprintf("%.2f", float64(a)/float64(b))
}

func main() {
	for _, k := range []int{1, 5, 15} {
		fit, count := 0, map[point]int{} // key: guess and true label
		for _, p := range train {
			if predict(p.x, k) == p.label {
				fit++
			}
		}
		for _, p := range valid {
			count[point{predict(p.x, k), p.label}]++
		}
		tp, fp, fn := count[point{1, 1}], count[point{1, 0}], count[point{0, 1}]
		fmt.Printf("k=%d train %d/%d valid %d/%d precision %s recall %s\n", k, fit, len(train),
			len(valid)-fp-fn, len(valid), ratio(tp, tp+fp), ratio(tp, tp+fn))
	}
}
```

```js
const TRAIN = [[5, 0], [10, 0], [16, 0], [21, 0], [27, 1], [32, 0], [38, 0], [43, 0],
  [49, 0], [54, 1], [60, 1], [65, 0], [71, 1], [77, 1], [83, 1]];
const VALID = [[8, 0], [19, 0], [26, 0], [28, 0], [35, 0], [46, 0],
  [55, 1], [57, 0], [63, 1], [66, 1], [74, 1], [80, 1]];

function predict(x, k) {
  const votes = TRAIN
    .toSorted((a, b) => Math.abs(a[0] - x) - Math.abs(b[0] - x) || a[0] - b[0])
    .slice(0, k)
    .reduce((sum, [, label]) => sum + label, 0);
  return Number(2 * votes > k);             // majority vote
}

// no alarms at all: precision has no value
const ratio = (a, b) => (b ? (a / b).toFixed(2) : 'none');

for (const k of [1, 5, 15]) {
  const fit = TRAIN.filter(([x, y]) => predict(x, k) === y).length;
  const count = (guess, label) =>
    VALID.filter(([x, y]) => predict(x, k) === guess && y === label).length;
  const tp = count(1, 1), fp = count(1, 0), fn = count(0, 1);
  console.log(`k=${k} train ${fit}/${TRAIN.length} valid ${VALID.length - fp - fn}/${VALID.length}`,
    `precision ${ratio(tp, tp + fp)} recall ${ratio(tp, tp + fn)}`);
}
```

```output
k=1 train 15/15 valid 7/12 precision 0.50 recall 0.60
k=5 train 12/15 valid 11/12 precision 1.00 recall 0.80
k=15 train 9/15 valid 7/12 precision none recall 0.00
```

**What differs between the languages.** The case "no alarms" needs care everywhere. With floating point numbers, 0 ÷ 0 gives `NaN` in Java, C++, Go and JavaScript, and it travels silently into your averages. Python raises `ZeroDivisionError`. Decide on purpose what an empty precision means.

## What goes wrong
- **Data leakage.** A feature contains information from after the event, or the same customer is in two sets. The validation score looks wonderful and production is bad. Split by time or by customer, and learn averages and scales from the training part only.
- **Accuracy on rare classes.** The report says 99%, and no rare case is ever found. Always compare with the "always no" program, and show the four counts.
- **One number without its partner.** "95% precision" is easy with one very safe alarm. Ask for the recall at the same threshold.

| Prefer | When |
|---|---|
| High recall | A miss is expensive: disease, fraud, urgent tickets |
| High precision | A false alarm is expensive: deleting mail, blocking an account |
| F1 | Both cost about the same, or you compare models before the costs are known |

## One level deeper
**Precision depends on how common the yes class is. Recall does not.** Take threshold 0.4 from above. It finds 80% of the urgent tickets and gives a false alarm on 18 of 460 normal ones, which is 3.9%. In production only 1% of the tickets are urgent. Of 10,000 tickets, 100 are urgent, so TP = 80. The false alarms are 9,900 × 3.9% ≈ 387. Precision falls to 80 ÷ 467 = **17%**, although the model did not change. So a balanced test set makes precision look far too good.

**Small sets give rough numbers.** A recall of 80% measured on 40 urgent tickets has a standard error of √(0.8 × 0.2 ÷ 40) ≈ 6 points. The true value may well lie anywhere between about 68% and 92%. A new model with 83% has proved nothing yet.

**How overfitting is reduced in practice.** More and cleaner data helps most. Regularisation adds a penalty for large weights. Dropout switches off random neurons while training. Early stopping ends the [[training-loop]] when the validation loss, a number for the size of the errors, starts to rise. Very large neural networks can fit all training data and still work well on new data, so "more parameters always overfit more" is too simple. The validation score decides, not the parameter count.

**In LLM applications** the same ideas return under other names. Retrieval is measured with recall@k, a guardrail is a yes or no classifier, and a prompt that was tuned on ten examples overfits these ten. See [[rag-evaluation]] and [[lora]].

## Check yourself
? A model has 99% on the training data and 71% on the validation data. What is this, and what do you try?
! It overfits: the gap is large. Try more data, a simpler model, stronger regularisation or early stopping. Also check that both sets come from the same source.

? A model marks 20 mails as spam, and 18 of them are spam. The mailbox holds 60 spam mails. What are precision and recall?
! Precision is 18 ÷ 20 = 90%. Recall is 18 ÷ 60 = 30%. It is careful, but it misses most of the spam.

? You raise the threshold. What happens to recall and to precision?
! Fewer cases count as yes, so recall falls or stays the same. Precision usually rises, but this is not guaranteed: the alarms that you lose may be correct ones.

? In the test, precision was 90%. In production, users say that most alarms are false. The code is the same. What do you suspect first?
! The share of real yes cases. A test set with half yes and half no gives a high precision. If only 1% are yes in production, the same false alarm rate produces far more false alarms than hits. Measure on data with the real mix.
