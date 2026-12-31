short: Fine-tuning continues the training of a finished model on your own examples. LoRA does it cheaply: the big matrices stay frozen, and only two thin matrices next to each of them learn.
lessons: ai-tools/9, ai-tools/5, llm-architecture/5
---
## In plain words
You own a large printed cookbook, and you want it to fit your family: less salt, other spices. You could print the whole book again. Or you put a small transparent sheet with corrections on some pages. The book stays as it is. The sheet is thin and cheap, and you can swap it for the sheet of another family.

**Fine-tuning** means that you continue to train a finished model with your own examples, so that its behaviour changes. **LoRA** (low-rank adaptation) is the version with the transparent sheet. It freezes all original weights and trains a small addition for some of the matrices. This addition is called an **adapter**.

## Why it exists
A model that already knows language needs only a little push for a special job: a fixed answer style, a rare label system, the tone of a company.

Full fine-tuning changes every weight, and that costs memory. During the [[training-loop]], each weight needs more than its own place. It needs a gradient and, with the common Adam optimizer, two running averages. With 4 bytes for each of the four numbers, that is 16 bytes per weight. A model with 13 billion weights needs 208 GB before the first example is loaded.

The result is also large. Ten customers with ten full copies are ten times 26 GB (at 2 bytes per weight).

LoRA rests on an observation: the *change* that fine-tuning makes is much simpler than the weights themselves. A simple change does not need a full matrix.

## How it works
"Simple" has a precise meaning here: low [[matrix-rank|rank]]. A matrix of rank 1 is one column times one row. All its rows are multiples of the same row. A matrix of rank r is a sum of r such products.

For a frozen matrix W with d × d numbers, LoRA adds two thin matrices: A with r × d numbers and B with d × r numbers. The product B × A has the same shape as W, but its rank is at most r.

```graph
node Input x 0 0
node W frozen 2 0 store
node A trained 1 1
node B trained 2 1
node Sum 3 0
Input x -> W frozen
Input x -> A trained
A trained -> B trained: r numbers
W frozen -> Sum
B trained -> Sum: × alpha / r
```

1. **Start.** A gets small random numbers, and B is filled with zeros. So B × A is zero, and the model behaves exactly as before.
2. **Forward.** The output is W x + (alpha / r) × B (A x). First A presses the input into r numbers, then B spreads them out again.
3. **Backward.** The gradient flows through W, but W is not changed. Only A and B learn.
4. **Save.** You store only A and B for each matrix.
5. **Serve.** Either keep the adapter separate and swap it per request, or add (alpha / r) × B × A to W once. After this **merge**, the model has its old shape and its old speed.

`alpha` is a fixed factor for the strength of the adapter. Dividing by r keeps the size of the change similar when you try another rank.

## Worked example
A model has 40 layers, and its main matrices are 5,120 × 5,120. You put an adapter of rank 16 on two matrices in each layer.

| Quantity | Calculation | Result |
|---|---|---|
| One full matrix | 5,120 × 5,120 | 26,214,400 |
| One adapter | 2 × 5,120 × 16 | 163,840 (0.625%) |
| All adapters | 163,840 × 2 × 40 | 13,107,200 |
| Adapter file, 2 bytes each | 13.1 million × 2 | about 26 MB |
| Training memory for the adapters | 13.1 million × 16 bytes | about 210 MB |

The model with its 13 billion weights still has to be in memory: 26 GB at 2 bytes. Together that is about 26.2 GB in place of 208 GB. The activations of the examples come on top in both cases.

With **QLoRA**, the frozen weights are stored in 4 bits (see [[quantization]]). Then the model needs about 6.5 GB, and the job can fit on one consumer card.

## In code
A small but real LoRA training in plain code. The matrices are 8 × 8. The target is W plus a known change. The factor alpha / r is 1 here. The *easy* change has rank 1, the *hard* change has rank 2. The loss is the sum of all squared errors.

```python
N = 8

def train(title, change, r, steps=500, rate=0.05):
    W = [[(i * j % 5) / 4 for j in range(N)] for i in range(N)]              # frozen
    target = [[W[i][j] + change(i, j) for j in range(N)] for i in range(N)]
    A = [[((k * 5 + j * 3) % 7 - 3) / 10 for j in range(N)] for k in range(r)]
    B = [[0.0] * r for _ in range(N)]                                        # starts at zero
    print(f"{title}, rank {r}: {2 * N * r} of {N * N} numbers")
    for step in range(steps + 1):
        # error of W + B*A
        E = [[W[i][j] + sum(B[i][k] * A[k][j] for k in range(r)) - target[i][j]
              for j in range(N)] for i in range(N)]
        if step in (0, 10, steps):
            print(f"  step {step}: loss {sum(e * e for row in E for e in row):.4f}")
        dB = [[2 * sum(E[i][j] * A[k][j] for j in range(N)) for k in range(r)] for i in range(N)]
        dA = [[2 * sum(E[i][j] * B[i][k] for i in range(N)) for j in range(N)] for k in range(r)]
        for i in range(N):
            for k in range(r):
                B[i][k] -= rate * dB[i][k]                                   # W never changes
                A[k][i] -= rate * dA[k][i]

def easy(i, j):                              # one column times one row
    return 1.0 if i % 2 == 1 and j in (2, 3) else 0.0

def hard(i, j):                              # two independent directions
    return 2.0 - i if i == j and i < 2 else 0.0

train("easy", easy, 1)
train("hard", hard, 1)
train("hard", hard, 2)
```

```java
import java.util.*;
import java.util.function.IntBinaryOperator;

public class Main {
    static final int N = 8;

    static void train(String title, IntBinaryOperator change, int r) {
        int steps = 500;
        double rate = 0.05;
        double[][] w = new double[N][N], target = new double[N][N], a = new double[r][N];
        double[][] b = new double[N][r];                          // starts at zero
        for (int i = 0; i < N; i++)
            for (int j = 0; j < N; j++) {
                w[i][j] = (i * j % 5) / 4.0;                      // frozen
                target[i][j] = w[i][j] + change.applyAsInt(i, j);
            }
        for (int k = 0; k < r; k++)
            for (int j = 0; j < N; j++) a[k][j] = ((k * 5 + j * 3) % 7 - 3) / 10.0;
        System.out.printf("%s, rank %d: %d of %d numbers%n", title, r, 2 * N * r, N * N);

        for (int step = 0; step <= steps; step++) {
            double loss = 0;
            double[][] dA = new double[r][N], dB = new double[N][r];
            for (int i = 0; i < N; i++)
                for (int j = 0; j < N; j++) {
                    double e = w[i][j] - target[i][j];            // error of W + B*A
                    for (int k = 0; k < r; k++) e += b[i][k] * a[k][j];
                    loss += e * e;
                    for (int k = 0; k < r; k++) {
                        dB[i][k] += 2 * e * a[k][j];
                        dA[k][j] += 2 * e * b[i][k];
                    }
                }
            if (step == 0 || step == 10 || step == steps)
                System.out.printf(Locale.ROOT, "  step %d: loss %.4f%n", step, loss);
            for (int i = 0; i < N; i++)
                for (int k = 0; k < r; k++) {
                    b[i][k] -= rate * dB[i][k];                   // W never changes
                    a[k][i] -= rate * dA[k][i];
                }
        }
    }

    public static void main(String[] args) {
        IntBinaryOperator easy = (i, j) -> i % 2 == 1 && (j == 2 || j == 3) ? 1 : 0;
        IntBinaryOperator hard = (i, j) -> i == j && i < 2 ? 2 - i : 0;   // two directions
        train("easy", easy, 1);
        train("hard", hard, 1);
        train("hard", hard, 2);
    }
}
```

```cpp
#include <cstdio>
#include <vector>
using Matrix = std::vector<std::vector<double>>;
const int N = 8;

Matrix zeros(int rows, int cols) { return Matrix(rows, std::vector<double>(cols, 0.0)); }

template <class F> void train(const char* title, F change, int r) {
    const int steps = 500;
    const double rate = 0.05;
    Matrix W = zeros(N, N), target = zeros(N, N), A = zeros(r, N);
    Matrix B = zeros(N, r);                                   // starts at zero
    for (int i = 0; i < N; ++i)
        for (int j = 0; j < N; ++j) {
            W[i][j] = (i * j % 5) / 4.0;                      // frozen
            target[i][j] = W[i][j] + change(i, j);
        }
    for (int k = 0; k < r; ++k)
        for (int j = 0; j < N; ++j) A[k][j] = ((k * 5 + j * 3) % 7 - 3) / 10.0;
    std::printf("%s, rank %d: %d of %d numbers\n", title, r, 2 * N * r, N * N);

    for (int step = 0; step <= steps; ++step) {
        double loss = 0;
        Matrix dA = zeros(r, N), dB = zeros(N, r);
        for (int i = 0; i < N; ++i)
            for (int j = 0; j < N; ++j) {
                double e = W[i][j] - target[i][j];            // error of W + B*A
                for (int k = 0; k < r; ++k) e += B[i][k] * A[k][j];
                loss += e * e;
                for (int k = 0; k < r; ++k) {
                    dB[i][k] += 2 * e * A[k][j];
                    dA[k][j] += 2 * e * B[i][k];
                }
            }
        if (step == 0 || step == 10 || step == steps)
            std::printf("  step %d: loss %.4f\n", step, loss);
        for (int i = 0; i < N; ++i)
            for (int k = 0; k < r; ++k) {
                B[i][k] -= rate * dB[i][k];                   // W never changes
                A[k][i] -= rate * dA[k][i];
            }
    }
}

int main() {
    auto easy = [](int i, int j) { return i % 2 == 1 && (j == 2 || j == 3) ? 1.0 : 0.0; };
    auto hard = [](int i, int j) { return i == j && i < 2 ? 2.0 - i : 0.0; };  // two directions
    train("easy", easy, 1);
    train("hard", hard, 1);
    train("hard", hard, 2);
}
```

```go
package main

import "fmt"

const N, steps, rate = 8, 500, 0.05

type cells map[[2]int]float64 // position -> size of the change, all others are 0

func train(title string, change cells, r int) {
	var W, target, A, B [N][N]float64 // of A only r rows are used, of B only r columns
	for i := range N {
		for j := range N {
			W[i][j] = float64(i*j%5) / 4 // frozen
			target[i][j] = W[i][j] + change[[2]int{i, j}]
			A[i][j] = float64((i*5+j*3)%7-3) / 10 // B stays at zero
		}
	}
	fmt.Printf("%s, rank %d: %d of %d numbers\n", title, r, 2*N*r, N*N)
	for step := range steps + 1 {
		var dA, dB [N][N]float64
		loss := 0.0
		for i := range N {
			for j := range N {
				e := W[i][j] - target[i][j] // error of W + B*A
				for k := range r {
					e += B[i][k] * A[k][j]
				}
				loss += e * e
				for k := range r {
					dB[i][k] += 2 * e * A[k][j]
					dA[k][j] += 2 * e * B[i][k]
				}
			}
		}
		if step == 0 || step == 10 || step == steps {
			fmt.Printf("  step %d: loss %.4f\n", step, loss)
		}
		for i := range N {
			for k := range r { // W never changes
				B[i][k], A[k][i] = B[i][k]-rate*dB[i][k], A[k][i]-rate*dA[k][i]
			}
		}
	}
}

func main() {
	// one column times one row, then two independent directions
	easy := cells{{1, 2}: 1, {1, 3}: 1, {3, 2}: 1, {3, 3}: 1,
		{5, 2}: 1, {5, 3}: 1, {7, 2}: 1, {7, 3}: 1}
	hard := cells{{0, 0}: 2, {1, 1}: 1}
	train("easy", easy, 1)
	train("hard", hard, 1)
	train("hard", hard, 2)
}
```

```js
const N = 8;
const matrix = (rows, cols, f) =>
  Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => f(i, j)));

function train(title, change, r, steps = 500, rate = 0.05) {
  const W = matrix(N, N, (i, j) => (i * j % 5) / 4); // frozen
  const target = matrix(N, N, (i, j) => W[i][j] + change(i, j));
  const A = matrix(r, N, (k, j) => ((k * 5 + j * 3) % 7 - 3) / 10);
  const B = matrix(N, r, () => 0); // starts at zero
  console.log(`${title}, rank ${r}: ${2 * N * r} of ${N * N} numbers`);
  for (let step = 0; step <= steps; step++) {
    const dA = matrix(r, N, () => 0), dB = matrix(N, r, () => 0);
    let loss = 0;
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        let e = W[i][j] - target[i][j]; // error of W + B*A
        for (let k = 0; k < r; k++) e += B[i][k] * A[k][j];
        loss += e * e;
        for (let k = 0; k < r; k++) {
          dB[i][k] += 2 * e * A[k][j];
          dA[k][j] += 2 * e * B[i][k];
        }
      }
    }
    if ([0, 10, steps].includes(step)) console.log(`  step ${step}: loss ${loss.toFixed(4)}`);
    for (let i = 0; i < N; i++) {
      for (let k = 0; k < r; k++) {
        B[i][k] -= rate * dB[i][k]; // W never changes
        A[k][i] -= rate * dA[k][i];
      }
    }
  }
}

const easy = (i, j) => (i % 2 === 1 && (j === 2 || j === 3) ? 1 : 0); // one column times one row
const hard = (i, j) => (i === j && i < 2 ? 2 - i : 0);                // two directions
train('easy', easy, 1);
train('hard', hard, 1);
train('hard', hard, 2);
```

```output
easy, rank 1: 16 of 64 numbers
  step 0: loss 8.0000
  step 10: loss 5.4956
  step 500: loss 0.0000
hard, rank 1: 16 of 64 numbers
  step 0: loss 5.0000
  step 10: loss 3.1508
  step 500: loss 1.0000
hard, rank 2: 32 of 64 numbers
  step 0: loss 5.0000
  step 10: loss 2.6958
  step 500: loss 0.0000
```

The hard change contains two independent directions, with the sizes 2 and 1. Rank 1 learns the larger one and can never learn the other. Its error of 1² = 1 stays, no matter how long you train. Rank 2 solves it.

**What differs between the languages.** All five use 64-bit numbers here, so the results agree. Real training uses 16-bit types for speed, and those exist as tensor types in libraries, not as normal number types in Python, Java, Go or JavaScript. In practice you use PyTorch with the PEFT library, and the inner loops run on the GPU.

## What goes wrong
- **Fine-tuning is used to add facts.** The model learns a style well and facts badly, and next month the facts are old. Use [[rag]] for knowledge that changes.
- **The chat template differs.** Training used one format for the user and assistant marks, and the server uses another. The adapter looks useless. Use the same template in both places.
- **B and A both start at zero.** Then both gradients are zero, and nothing ever learns. Only B may start at zero.
- **The training loss falls and the answers get worse.** The model learns your 300 examples by heart. Keep a separate test set, stop early, and use a smaller rank or fewer epochs.
- **The adapter meets another base model.** An adapter fits only the exact model that it was trained on. Store the name and version of the base next to it.

| Choose | When |
|---|---|
| A better prompt | Always first: it is free and fast to change |
| RAG | The model lacks facts |
| LoRA | Facts are fine, but form, tone or a narrow skill is not |
| Full fine-tuning | A large new domain, much data and the hardware for it |

## One level deeper
**LoRA is not always equal to full fine-tuning.** The study "LoRA Learns Less and Forgets Less" (2024) compared both on programming and mathematics. At the usual low ranks, LoRA learned clearly less. It also forgot less. The changes from full fine-tuning had a rank 10 to 100 times higher than typical adapters.

**Scaling at high rank.** With alpha / r, a large rank gets a very small factor. A variant called rsLoRA uses alpha / √r. In PEFT you switch it on with `use_rslora`.

**Many adapters, one base.** Servers such as vLLM keep one base model in memory and choose the adapter per request. Requests for different customers can even share one batch, because W x is the same work for all. Merging is faster for one adapter, but it ends this sharing.

**Merging into a quantized model is not exact.** The sum must be rounded to the small number type again, and a small change can vanish in the rounding. Merge into the 16-bit model, then quantize.

The subtle point: LoRA saves much training *memory* and only some *calculation*. The forward pass still runs through all of W, and the gradient still travels back through the layers. Only the step that computes a gradient for W itself falls away, roughly a third of the work.

## Check yourself
? What does LoRA train, and what stays fixed?
! It trains two thin matrices A and B next to chosen weight matrices. All original weights stay frozen.

? Why does B start at zero?
! Then the product B × A is zero, and training starts from exactly the behaviour of the base model. A must not be zero too, or no gradient would flow.

? How many numbers does an adapter of rank 8 have for a matrix of 4,000 × 1,000?
! A has 8 × 1,000 and B has 4,000 × 8. Together 40,000, which is 1% of the 4 million in the full matrix.

? The loss of your adapter stops at a high value, and more steps do not help. What do you try?
! The rank may be too small for the change, or the adapters sit on too few matrices. Raise r or add target matrices. Also check the learning rate and the data: contradictory examples cannot be learned at any rank.
