short: Many GPUs train one model together. You can split the batch, the stored states, the matrices or the layers. Each way saves something different and pays with network traffic.
lessons: llm-architecture/6, llm-architecture/14, llm-architecture/10
---
## In plain words
A teacher must correct 800 exams. With seven colleagues, each person takes 100 exams, and in the evening they add up their notes. That works well, because the exams do not depend on each other. If one exam is too large for a single desk, splitting the pile does not help. Then two people must work on the same exam and talk all the time.

**Distributed training** means that many GPUs train one model together, because one is too slow or because the model does not fit into its memory. The price is the talking: data must travel between the GPUs.

## Why it exists
**Time.** Training runs the [[training-loop]] over trillions of tokens. One GPU would need many years.

**Memory.** Serving a model in 16 bits takes 2 bytes per parameter. Training needs about 16 with the usual AdamW optimizer in mixed precision:

```fields
Weights 16-bit:2, Gradients:2, Main copy 32-bit:4, Momentum:4, Variance:4
```

A model with 13 billion parameters therefore needs 13 × 16 = 208 GB before the first example is read. No single GPU with 80 GB can hold that. The *activations*, the intermediate results that the backward pass needs again, come on top.

## How it works
### Split the batch: data parallelism
Every GPU has a full copy of the model and works on other examples. After the backward pass each one has its own gradients. They are averaged over all GPUs, and every copy makes the same update. So copies that start equal stay equal, and nobody has to send weights during the run.

```graph
node Batch 0 1 store
node GPU 1 1 0
node GPU 2 1 2
node Average gradients 2 1 queue
node Same update 3 1
Batch -> GPU 1: examples 1-4
Batch -> GPU 2: examples 5-8
GPU 1 -> Average gradients: gradient
GPU 2 -> Average gradients: gradient
Average gradients -> Same update: to all
```

The averaging is an **all-reduce**: everybody puts in a list of numbers, and everybody gets the sum. Dividing it by the number of GPUs gives the average. In the *ring* version each GPU talks only to its neighbour. The list is cut into N parts for N GPUs. In N − 1 steps the sums are collected, and in N − 1 more steps the finished parts go around. Each GPU sends 2 × (N − 1) ÷ N times the list, so nearly twice the list, no matter how many GPUs take part.

### Split the states: ZeRO and FSDP
Plain data parallelism stores the same 16 bytes per parameter on every GPU. ZeRO removes these copies in three stages. Stage 1 splits the optimizer values, stage 2 also the gradients, and stage 3 also the weights. FSDP in PyTorch normally splits all three, like stage 3. Then the weights of a layer are collected from all GPUs before it runs, and released afterwards. This is like [[sharding]] a database: less storage per machine, more traffic.

### Split the matrices: tensor parallelism
Each GPU holds a part of every matrix and calculates a part of the result. The parts are combined inside every layer, for each step. This needs very fast links, so it normally stays inside one machine.

### Split the layers: pipeline parallelism
GPU 1 has the first layers, GPU 2 the next ones. Only the activations at the border, and their gradients on the way back, travel. So the traffic is small. The batch is cut into *micro-batches* that follow each other, so that several GPUs can work at once. But at the start and at the end some GPUs have nothing to do.

## Worked example
### A ring by hand
Three GPUs, three numbers each. In each step, every GPU sends one number to the next one, which adds it.

| | GPU 0 | GPU 1 | GPU 2 |
|---|---|---|---|
| Start | 1, 2, 3 | 10, 20, 30 | 100, 200, 300 |
| Step 1 | 1, 2, **303** | **11**, 20, 30 | 100, **220**, 300 |
| Step 2 | 1, **222**, 303 | 11, 20, **333** | **111**, 220, 300 |
| Steps 3 and 4: copy | 111, 222, 333 | 111, 222, 333 | 111, 222, 333 |

Each GPU has sent 4 numbers: 2 × (3 − 1) ÷ 3 × 3 = 4.

### Memory and traffic
| 8 GPUs with 80 GB | 3 billion parameters | 13 billion parameters |
|---|---|---|
| Data parallel, states per GPU | 48 GB | 208 GB, does not fit |
| FSDP, states per GPU | 6 GB | 26 GB |

For the small model, the gradients have 3 billion × 2 bytes = 6 GB. Each GPU sends 2 × 7 ÷ 8 × 6 = **10.5 GB** per training step. Over a network with 100 Gbit/s (12.5 GB/s) this takes 0.84 seconds. Over the NVLink connections inside an A100 machine, about 300 GB/s in each direction, it takes 0.035 seconds. This is the thinking of [[gpu-limits]] with one more limit, the network. If the calculation of a step takes 0.5 seconds, the network decides the speed in the first case.

## In code
A simulation inside one program. Four workers calculate the gradients of a small linear model on their own examples and run a ring all-reduce. The program shows the sums. Real training divides them by the number of examples. The last line shows a classic mistake with shards of unequal size.

```python
N = 4                                       # workers, and also the number of weights
W = [1, 0, 2, -1]
X = [[1, 2, 0, 1], [0, 1, 1, 3], [2, 0, 1, 0], [1, 1, 1, 1],
     [3, 0, 0, 2], [0, 2, 1, 1], [1, 0, 2, 0], [2, 1, 0, 1]]
Y = [1, 2, 3, 0, 1, 2, 4, 1]

def gradient(rows):                         # sum over the examples of 2 * error * x
    g = [0] * N
    for i in rows:
        error = sum(w * x for w, x in zip(W, X[i])) - Y[i]
        for j in range(N):
            g[j] += 2 * error * X[i][j]
    return g

def ring_all_reduce(parts):
    sent = [0] * N
    for step in range(N - 1):               # phase 1: each part collects its sum
        for i in range(N):
            c = (i - step) % N
            parts[(i + 1) % N][c] += parts[i][c]
            sent[i] += 1
    for step in range(N - 1):               # phase 2: the finished parts go around
        for i in range(N):
            c = (i + 1 - step) % N
            parts[(i + 1) % N][c] = parts[i][c]
            sent[i] += 1
    return sent[0]

print("one GPU, full batch:", *gradient(range(8)))
workers = [gradient(range(2 * i, 2 * i + 2)) for i in range(N)]
for i, g in enumerate(workers):
    print(f"worker {i} alone:", *g)
sent = ring_all_reduce(workers)
print("worker 0 after the ring:", *workers[0])
print("all workers equal:", "yes" if all(g == workers[0] for g in workers) else "no")
print("numbers sent by each worker:", sent)

a, b = [2, 2, 2], [10]                      # gradients of single examples, unequal shards
right = sum(a + b) // 4
wrong = (sum(a) // 3 + sum(b) // 1) // 2
print(f"unequal shards: average {right}, average of averages {wrong}")
```

```java
import java.util.*;
import java.util.stream.*;

public class Main {
    static final int N = 4;                         // workers, and also the number of weights
    static final int[] W = {1, 0, 2, -1};
    static final int[][] X = {{1, 2, 0, 1}, {0, 1, 1, 3}, {2, 0, 1, 0}, {1, 1, 1, 1},
                              {3, 0, 0, 2}, {0, 2, 1, 1}, {1, 0, 2, 0}, {2, 1, 0, 1}};
    static final int[] Y = {1, 2, 3, 0, 1, 2, 4, 1};

    static int[] gradient(int from, int to) {       // sum over the examples of 2 * error * x
        var g = new int[N];
        for (int i = from; i < to; i++) {
            int error = -Y[i];
            for (int j = 0; j < N; j++) error += W[j] * X[i][j];
            for (int j = 0; j < N; j++) g[j] += 2 * error * X[i][j];
        }
        return g;
    }

    static int ringAllReduce(int[][] parts) {
        var sent = new int[N];
        for (int step = 0; step < N - 1; step++)    // phase 1: each part collects its sum
            for (int i = 0; i < N; i++) {
                int c = Math.floorMod(i - step, N);
                parts[(i + 1) % N][c] += parts[i][c];
                sent[i]++;
            }
        for (int step = 0; step < N - 1; step++)    // phase 2: the finished parts go around
            for (int i = 0; i < N; i++) {
                int c = Math.floorMod(i + 1 - step, N);
                parts[(i + 1) % N][c] = parts[i][c];
                sent[i]++;
            }
        return sent[0];
    }

    static String show(int[] g) {
        return Arrays.stream(g).mapToObj(String::valueOf).collect(Collectors.joining(" "));
    }

    public static void main(String[] args) {
        System.out.println("one GPU, full batch: " + show(gradient(0, 8)));
        var workers = new int[N][];
        for (int i = 0; i < N; i++) {
            workers[i] = gradient(2 * i, 2 * i + 2);
            System.out.println("worker " + i + " alone: " + show(workers[i]));
        }
        int sent = ringAllReduce(workers);
        boolean equal = Arrays.stream(workers).allMatch(g -> Arrays.equals(g, workers[0]));
        System.out.println("worker 0 after the ring: " + show(workers[0]));
        System.out.println("all workers equal: " + (equal ? "yes" : "no"));
        System.out.println("numbers sent by each worker: " + sent);

        int[] a = {2, 2, 2}, b = {10};              // gradients of single examples
        int sumA = IntStream.of(a).sum(), sumB = IntStream.of(b).sum();
        System.out.println("unequal shards: average " + (sumA + sumB) / 4
            + ", average of averages " + (sumA / 3 + sumB / 1) / 2);
    }
}
```

```cpp
#include <algorithm>
#include <array>
#include <iostream>

constexpr int N = 4;                                // workers, and also the number of weights
using Vec = std::array<int, N>;
constexpr Vec W{1, 0, 2, -1};
constexpr std::array<Vec, 8> X{{{1, 2, 0, 1}, {0, 1, 1, 3}, {2, 0, 1, 0}, {1, 1, 1, 1},
                                {3, 0, 0, 2}, {0, 2, 1, 1}, {1, 0, 2, 0}, {2, 1, 0, 1}}};
constexpr std::array Y{1, 2, 3, 0, 1, 2, 4, 1};

Vec gradient(int from, int to) {                    // sum over the examples of 2 * error * x
    Vec g{};
    for (int i = from; i < to; i++) {
        int error = -Y[i];
        for (int j = 0; j < N; j++) error += W[j] * X[i][j];
        for (int j = 0; j < N; j++) g[j] += 2 * error * X[i][j];
    }
    return g;
}

int ring_all_reduce(std::array<Vec, N>& parts) {
    Vec sent{};
    for (int step = 0; step < N - 1; step++)        // phase 1: each part collects its sum
        for (int i = 0; i < N; i++) {
            const int c = (i - step + N) % N;
            parts[(i + 1) % N][c] += parts[i][c];
            sent[i]++;
        }
    for (int step = 0; step < N - 1; step++)        // phase 2: the finished parts go around
        for (int i = 0; i < N; i++) {
            const int c = (i + 1 - step + N) % N;
            parts[(i + 1) % N][c] = parts[i][c];
            sent[i]++;
        }
    return sent[0];
}

std::ostream& operator<<(std::ostream& out, const Vec& g) {
    for (int v : g) out << ' ' << v;
    return out;
}

int main() {
    std::cout << "one GPU, full batch:" << gradient(0, 8) << '\n';
    std::array<Vec, N> workers;
    for (int i = 0; i < N; i++) {
        workers[i] = gradient(2 * i, 2 * i + 2);
        std::cout << "worker " << i << " alone:" << workers[i] << '\n';
    }
    const int sent = ring_all_reduce(workers);
    const bool equal = std::all_of(workers.begin(), workers.end(),
                                   [&](const Vec& g) { return g == workers[0]; });
    std::cout << "worker 0 after the ring:" << workers[0] << "\nall workers equal: "
              << (equal ? "yes" : "no") << "\nnumbers sent by each worker: " << sent << '\n';

    const int sum_a = 2 + 2 + 2, sum_b = 10;        // gradients of single examples
    std::cout << "unequal shards: average " << (sum_a + sum_b) / 4
              << ", average of averages " << (sum_a / 3 + sum_b / 1) / 2 << '\n';
}
```

```go
package main

import "fmt"

const N = 4 // workers, and also the number of weights

var (
	W = [N]int{1, 0, 2, -1}
	X = [8][N]int{{1, 2, 0, 1}, {0, 1, 1, 3}, {2, 0, 1, 0}, {1, 1, 1, 1},
		{3, 0, 0, 2}, {0, 2, 1, 1}, {1, 0, 2, 0}, {2, 1, 0, 1}}
	Y = [8]int{1, 2, 3, 0, 1, 2, 4, 1}
)

func gradient(from, to int) (g [N]int) { // sum over the examples of 2 * error * x
	for i := from; i < to; i++ {
		e := -Y[i]
		for j := range N {
			e += W[j] * X[i][j]
		}
		for j := range N {
			g[j] += 2 * e * X[i][j]
		}
	}
	return g
}

func ringAllReduce(parts *[N][N]int) int {
	var sent [N]int
	for step := range N - 1 { // phase 1: each part collects its sum
		for i := range N {
			c := (i - step + N) % N
			parts[(i+1)%N][c] += parts[i][c]
			sent[i]++
		}
	}
	for step := range N - 1 { // phase 2: the finished parts go around
		for i := range N {
			c := (i + 1 - step + N) % N
			parts[(i+1)%N][c] = parts[i][c]
			sent[i]++
		}
	}
	return sent[0]
}

func show(name string, g [N]int) { fmt.Println(name, g[0], g[1], g[2], g[3]) }

func main() {
	show("one GPU, full batch:", gradient(0, 8))
	var workers [N][N]int
	for i := range N {
		workers[i] = gradient(2*i, 2*i+2)
		show(fmt.Sprintf("worker %d alone:", i), workers[i])
	}
	sent, equal := ringAllReduce(&workers), "yes"
	for _, g := range workers {
		if g != workers[0] {
			equal = "no"
		}
	}
	show("worker 0 after the ring:", workers[0])
	fmt.Println("all workers equal:", equal)
	fmt.Println("numbers sent by each worker:", sent)

	sumA, sumB := 2+2+2, 10 // gradients of single examples, three on one worker
	fmt.Printf("unequal shards: average %d, average of averages %d\n",
		(sumA+sumB)/4, (sumA/3+sumB/1)/2)
}
```

```js
const N = 4;                                    // workers, and also the number of weights
const W = [1, 0, 2, -1];
const X = [[1, 2, 0, 1], [0, 1, 1, 3], [2, 0, 1, 0], [1, 1, 1, 1],
  [3, 0, 0, 2], [0, 2, 1, 1], [1, 0, 2, 0], [2, 1, 0, 1]];
const Y = [1, 2, 3, 0, 1, 2, 4, 1];
const sum = a => a.reduce((x, y) => x + y, 0);

function gradient(from, to) {                   // sum over the examples of 2 * error * x
  const g = Array(N).fill(0);
  for (let i = from; i < to; i++) {
    const error = sum(W.map((w, j) => w * X[i][j])) - Y[i];
    for (let j = 0; j < N; j++) g[j] += 2 * error * X[i][j];
  }
  return g;
}

function ringAllReduce(parts) {
  const sent = Array(N).fill(0);
  for (let step = 0; step < N - 1; step++) {    // phase 1: each part collects its sum
    for (let i = 0; i < N; i++) {
      const c = (i - step + N) % N;
      parts[(i + 1) % N][c] += parts[i][c];
      sent[i]++;
    }
  }
  for (let step = 0; step < N - 1; step++) {    // phase 2: the finished parts go around
    for (let i = 0; i < N; i++) {
      const c = (i + 1 - step + N) % N;
      parts[(i + 1) % N][c] = parts[i][c];
      sent[i]++;
    }
  }
  return sent[0];
}

console.log('one GPU, full batch:', ...gradient(0, 8));
const workers = Array.from({ length: N }, (_, i) => gradient(2 * i, 2 * i + 2));
workers.forEach((g, i) => console.log(`worker ${i} alone:`, ...g));
const sent = ringAllReduce(workers);
const equal = workers.every(g => g.every((v, j) => v === workers[0][j]));
console.log('worker 0 after the ring:', ...workers[0]);
console.log('all workers equal:', equal ? 'yes' : 'no');
console.log('numbers sent by each worker:', sent);

const a = [2, 2, 2], b = [10];                  // gradients of single examples, unequal shards
const right = sum([...a, ...b]) / 4;
const wrong = (sum(a) / a.length + sum(b) / b.length) / 2;
console.log(`unequal shards: average ${right}, average of averages ${wrong}`);
```

```output
one GPU, full batch: 8 -10 2 -18
worker 0 alone: -2 -10 -6 -20
worker 1 alone: 8 4 6 4
worker 2 alone: 0 -4 -2 -2
worker 3 alone: 2 0 4 0
worker 0 after the ring: 8 -10 2 -18
all workers equal: yes
numbers sent by each worker: 6
unequal shards: average 4, average of averages 6
```

**What differs between the languages.** The index `(i - step) % N` can become negative. In Python the result of `%` is still between 0 and N − 1. In Java, C++, Go and JavaScript it is negative, so these versions add N first or use `Math.floorMod`.

## What goes wrong
- **Average of averages.** One GPU has 3 examples and another has 1. If each averages alone first, the single example counts too much. `DistributedDataParallel` in PyTorch does exactly this: it averages over processes and does not know how many examples each one had. For text, the number of real tokens differs too. Sum the losses and the token counts over all GPUs, and divide once.
- **One slow GPU.** All of them wait at every step. Record the time per step for each GPU, not only the average.
- **Everything hangs without an error.** One process skips an all-reduce, for example because its data ended earlier or an `if` took another path. The others wait for it. Every process must make the same collective calls in the same order.
- **More GPUs, same learning rate.** If each GPU keeps its batch size, 8 GPUs make the total batch 8 times larger. The learning rate usually needs a new setting.

| Choose | When |
|---|---|
| Data parallelism | The model with all its training states fits on one GPU |
| FSDP or ZeRO | The states do not fit, but a single layer does |
| Tensor parallelism | Single layers are too large, and the GPUs have very fast links |
| Pipeline parallelism | The model needs several machines with slower links between them |

## One level deeper
**Overlap hides the network.** `DistributedDataParallel` does not wait for the whole backward pass. It groups gradients into buckets of 25 MiB by default, and starts the all-reduce of a bucket as soon as it is ready. The GPU calculates the earlier layers meanwhile. The network costs time only if it needs longer than that.

**Gradient checkpointing** is a memory tool on each GPU. It has nothing to do with saved files. Normally the forward pass keeps the activations of all layers. With checkpointing it keeps only some, and calculates the rest again during the backward pass. The paper from 2016 showed that memory can grow with the square root of the number of layers, for the price of about one extra forward pass. In its test with 1,000 layers, memory fell from 48 GB to 7 GB, with about 30% more running time.

**The gap in a pipeline can be calculated.** With p stages and m micro-batches, the idle part is (p − 1) ÷ (m + p − 1). Four stages with 4 micro-batches lose 3 ÷ 7 = 43%. With 16 micro-batches it is 3 ÷ 19 = 16%.

**How often should you save the run?** With many machines, failures are normal. A known approximation is the square root of 2 × time to save × average time between failures. With 2 minutes to save and a failure every 240 minutes, that is the square root of 960, about 31 minutes.

**The subtle point:** the methods solve different problems, so large runs combine them. First ask what does not fit or what is too slow, and only then name a method.

## Check yourself
? Why do all copies of the model stay equal in data parallelism?
! They start with the same weights, receive the same averaged gradient, and make the same update. The weights themselves need not be sent.

? A model needs 16 GB for serving in 16 bits. Why can you not train it fully on one card with 80 GB?
! 16 GB at 2 bytes means 8 billion parameters. Training with AdamW in mixed precision needs about 16 bytes for each, so 128 GB, plus the activations.

? You go from 1 to 8 GPUs with data parallelism, and training is only 3 times faster. Where do you look?
! First at the time for the gradient exchange compared with the calculation: size of the gradients, speed of the network. Then at the slowest GPU, since all wait for it. Then at the data loading: if the CPU or the disk delivers examples too slowly, more GPUs only wait more.

? The run stops with "out of memory" in the forward pass, although the weights and optimizer states fit well. What helps?
! The activations are too large. Use a smaller batch per GPU with gradient accumulation (add up the gradients of several small batches before one update), switch on gradient checkpointing, or limit the length of the longest example.
