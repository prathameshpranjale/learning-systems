short: The part of a transformer block that processes each token alone: widen the vector, bend it with a non-linear function, make it narrow again. It holds most of the weights of a typical language model.
lessons: llm-architecture/0, llm-architecture/4, llm-architecture/12
---
## In plain words
Imagine a meeting, and then the work after it. In the meeting people exchange information. Afterwards each person goes back to a desk, looks at the notes and draws conclusions alone. Nobody talks in this second phase.

In a transformer, [[attention]] is the meeting. The **feed-forward layer** is the desk work. It takes the vector (a list of numbers) of **one** token, multiplies it by a matrix to get a longer list, passes each number through a simple bent function, and multiplies again to return to the old length. The same weights serve every token, but no token sees another one here.

## Why it exists
Attention mixes. Its output is a weighted sum of vectors, and the weights come from a [[softmax]]. That is good for collecting facts from other places. It is weak at computing something new from the collected facts, such as "if A is present and B is not, then C".

More matrices alone do not help. Two matrix multiplications in a row equal **one** multiplication by another matrix. A stack of a hundred such layers can still only do what one layer does: a **linear** map, where the output grows in a straight line with the input. Such a map cannot even answer "exactly one of these two is on" (XOR).

A non-linear function between the two matrices breaks this rule. It is called the **activation function**.

## How it works
The classic layer has two matrices. `d` is the vector length of the model, and the middle is usually about four times wider.

```graph
node Token, d 0 0
node Up matrix 1 0
node Activation 2 0
node Down matrix 3 0
node Change, d 4 0
Token, d -> Up matrix
Up matrix -> Activation: 4d
Activation -> Down matrix: 4d
Down matrix -> Change, d
```

1. **Up.** Each middle number has its own list of weights in the first matrix, which asks one question about the token. The dot product is the answer: a high number means "yes, this pattern is here".
2. **Activation.** It lets the clear "yes" answers through and holds the others back.
3. **Down.** Each middle number has its own output vector. The layer adds up these vectors, each one scaled by its number.
4. The result is a **change**. The [[transformer-block]] adds it to the token's old vector.

### Three activation functions
| Input | ReLU | GELU | SiLU |
|---|---|---|---|
| −3 | 0 | −0.004 | −0.142 |
| −1 | 0 | −0.159 | −0.269 |
| 1 | 1 | 0.841 | 0.731 |
| 3 | 3 | 2.996 | 2.858 |

**ReLU** is max(0, x). It was used in the first transformer. **GELU** has a soft bend in place of a corner, and BERT and GPT-2 use it. **SiLU** is x × sigmoid(x), where sigmoid presses any number into the range 0 to 1. It is also called Swish.

### SwiGLU: a layer with a gate
Many current models, for example Llama and Mistral, have three matrices. Two of them read the token. One result goes through SiLU and becomes a **gate**. The two results are multiplied number by number:

```graph
node Token 0 1
node Gate matrix 1 0
node Up matrix 1 2
node SiLU 2 0
node Multiply 3 1
node Down matrix 4 1
Token -> Gate matrix
Token -> Up matrix
Gate matrix -> SiLU
SiLU -> Multiply: how much
Up matrix -> Multiply: what
Multiply -> Down matrix
```

So the token itself decides how much of each middle number may pass.

## Worked example
A tiny layer: 2 numbers in, 3 in the middle, 2 out, ReLU, no bias (an extra number that is added).

| Middle number | Question (up row) | Output vector (down) |
|---|---|---|
| h1 | x1 − x2 | [0.5, 1] |
| h2 | x1 + x2 | [−1, 0] |
| h3 | −x1 | [4, 4] |

Now send two tokens through it:

| Step | Token [1, −2] | Token [1, 2] |
|---|---|---|
| Up | 3, −1, −1 | −1, 3, −1 |
| ReLU | 3, 0, 0 | 0, 3, 0 |
| Down | 3 × [0.5, 1] = [1.5, 3] | 3 × [−1, 0] = [−3, 0] |
| Add the old vector | **[2.5, 1]** | **[−2, 2]** |

Different middle numbers opened for the two tokens, so each token got a different change from the same weights.

### Where the weights are
GPT-2 small has d = 768 and a middle of 3,072. Per block, without biases:

- Feed-forward: 2 × 768 × 3,072 = 4,718,592.
- Attention: four matrices of 768 × 768 = 2,359,296.

That is exactly two to one. A gated layer has three matrices, so designers often make the middle 2/3 as wide: 3 × d × (8/3)d = 8d², the same as 2 × d × 4d.

## In code
A layer with fixed weights solves XOR for four tokens. Then the activation is removed, and the two matrices are merged into one to prove that nothing was lost. The last line changes the order of the tokens. In this code `UP[i][h]` is the weight from input i to middle number h, so the question of one middle number is a *column*.

```python
UP = [[1, 1], [1, 1]]            # 2 inputs -> 2 middle numbers
BIAS = [0, -1]
DOWN = [1, -2]                   # 2 middle numbers -> 1 output

def feed_forward(token, activation):
    out = 0
    for h in range(2):
        z = token[0] * UP[0][h] + token[1] * UP[1][h] + BIAS[h]
        out += activation(z) * DOWN[h]
    return out

def relu(z):
    return max(0, z)

def nothing(z):
    return z

def merged(token):               # both matrices multiplied together in advance
    m = [sum(UP[i][h] * DOWN[h] for h in range(2)) for i in range(2)]
    b = sum(BIAS[h] * DOWN[h] for h in range(2))
    return token[0] * m[0] + token[1] * m[1] + b

tokens = [(0, 0), (0, 1), (1, 0), (1, 1)]
print("with ReLU:         ", *(feed_forward(t, relu) for t in tokens))
print("without activation:", *(feed_forward(t, nothing) for t in tokens))
print("one merged matrix: ", *(merged(t) for t in tokens))
print("ReLU, new order:   ", *(feed_forward(tokens[i], relu) for i in (1, 3, 0, 2)))
```

```java
import java.util.function.IntUnaryOperator;
import java.util.function.ToIntFunction;

public class Main {
    static final int[][] UP = {{1, 1}, {1, 1}};   // 2 inputs -> 2 middle numbers
    static final int[] BIAS = {0, -1};
    static final int[] DOWN = {1, -2};            // 2 middle numbers -> 1 output
    static final int[][] TOKENS = {{0, 0}, {0, 1}, {1, 0}, {1, 1}};

    static int feedForward(int[] token, IntUnaryOperator activation) {
        int out = 0;
        for (int h = 0; h < 2; h++) {
            int z = token[0] * UP[0][h] + token[1] * UP[1][h] + BIAS[h];
            out += activation.applyAsInt(z) * DOWN[h];
        }
        return out;
    }

    static int merged(int[] token) {              // both matrices multiplied in advance
        int m0 = 0, m1 = 0, b = 0;
        for (int h = 0; h < 2; h++) {
            m0 += UP[0][h] * DOWN[h];
            m1 += UP[1][h] * DOWN[h];
            b += BIAS[h] * DOWN[h];
        }
        return token[0] * m0 + token[1] * m1 + b;
    }

    static void show(String name, ToIntFunction<int[]> layer, int... order) {
        var line = new StringBuilder(name);
        for (int i : order) line.append(' ').append(layer.applyAsInt(TOKENS[i]));
        System.out.println(line);
    }

    public static void main(String[] args) {
        IntUnaryOperator relu = z -> Math.max(0, z);
        show("with ReLU:         ", t -> feedForward(t, relu), 0, 1, 2, 3);
        show("without activation:", t -> feedForward(t, z -> z), 0, 1, 2, 3);
        show("one merged matrix: ", Main::merged, 0, 1, 2, 3);
        show("ReLU, new order:   ", t -> feedForward(t, relu), 1, 3, 0, 2);
    }
}
```

```cpp
#include <algorithm>
#include <array>
#include <iostream>
#include <string>
#include <vector>

using Token = std::array<int, 2>;
constexpr int UP[2][2] = {{1, 1}, {1, 1}};       // 2 inputs -> 2 middle numbers
constexpr int BIAS[2] = {0, -1};
constexpr int DOWN[2] = {1, -2};                 // 2 middle numbers -> 1 output
constexpr Token TOKENS[4] = {{0, 0}, {0, 1}, {1, 0}, {1, 1}};

template <class Activation>                      // the compiler can inline the function
int feed_forward(const Token& t, Activation activation) {
    int out = 0;
    for (int h = 0; h < 2; h++)
        out += activation(t[0] * UP[0][h] + t[1] * UP[1][h] + BIAS[h]) * DOWN[h];
    return out;
}

int merged(const Token& t) {                     // both matrices multiplied in advance
    int m0 = 0, m1 = 0, b = 0;
    for (int h = 0; h < 2; h++) {
        m0 += UP[0][h] * DOWN[h];
        m1 += UP[1][h] * DOWN[h];
        b += BIAS[h] * DOWN[h];
    }
    return t[0] * m0 + t[1] * m1 + b;
}

template <class Layer>
void show(const std::string& name, Layer layer, const std::vector<int>& order) {
    std::cout << name;
    for (int i : order) std::cout << ' ' << layer(TOKENS[i]);
    std::cout << '\n';
}

int main() {
    auto relu = [](int z) { return std::max(0, z); };
    auto nothing = [](int z) { return z; };
    auto with_relu = [&](const Token& t) { return feed_forward(t, relu); };
    show("with ReLU:         ", with_relu, {0, 1, 2, 3});
    show("without activation:", [&](const Token& t) { return feed_forward(t, nothing); },
         {0, 1, 2, 3});
    show("one merged matrix: ", merged, {0, 1, 2, 3});
    show("ReLU, new order:   ", with_relu, {1, 3, 0, 2});
}
```

```go
package main

import "fmt"

var (
	up     = [2][2]int{{1, 1}, {1, 1}} // 2 inputs -> 2 middle numbers
	bias   = [2]int{0, -1}
	down   = [2]int{1, -2} // 2 middle numbers -> 1 output
	tokens = [4][2]int{{0, 0}, {0, 1}, {1, 0}, {1, 1}}
)

func feedForward(t [2]int, activation func(int) int) int {
	out := 0
	for h := range 2 {
		z := t[0]*up[0][h] + t[1]*up[1][h] + bias[h]
		out += activation(z) * down[h]
	}
	return out
}

func merged(t [2]int) int { // both matrices multiplied together in advance
	m0, m1, b := 0, 0, 0
	for h := range 2 {
		m0 += up[0][h] * down[h]
		m1 += up[1][h] * down[h]
		b += bias[h] * down[h]
	}
	return t[0]*m0 + t[1]*m1 + b
}

func show(name string, layer func([2]int) int, order ...int) {
	fmt.Print(name)
	for _, i := range order {
		fmt.Print(" ", layer(tokens[i]))
	}
	fmt.Println()
}

func main() {
	relu := func(z int) int { return max(0, z) }
	nothing := func(z int) int { return z }
	withRelu := func(t [2]int) int { return feedForward(t, relu) }
	show("with ReLU:         ", withRelu, 0, 1, 2, 3)
	show("without activation:", func(t [2]int) int { return feedForward(t, nothing) }, 0, 1, 2, 3)
	show("one merged matrix: ", merged, 0, 1, 2, 3)
	show("ReLU, new order:   ", withRelu, 1, 3, 0, 2)
}
```

```js
const UP = [[1, 1], [1, 1]];     // 2 inputs -> 2 middle numbers
const BIAS = [0, -1];
const DOWN = [1, -2];            // 2 middle numbers -> 1 output

function feedForward(token, activation) {
  let out = 0;
  for (let h = 0; h < 2; h++) {
    const z = token[0] * UP[0][h] + token[1] * UP[1][h] + BIAS[h];
    out += activation(z) * DOWN[h];
  }
  return out;
}

const relu = z => Math.max(0, z);
const nothing = z => z;

function merged(token) {         // both matrices multiplied together in advance
  const m = UP.map(row => row[0] * DOWN[0] + row[1] * DOWN[1]);
  const b = BIAS[0] * DOWN[0] + BIAS[1] * DOWN[1];
  return token[0] * m[0] + token[1] * m[1] + b;
}

const tokens = [[0, 0], [0, 1], [1, 0], [1, 1]];
console.log('with ReLU:         ', ...tokens.map(t => feedForward(t, relu)));
console.log('without activation:', ...tokens.map(t => feedForward(t, nothing)));
console.log('one merged matrix: ', ...tokens.map(merged));
console.log('ReLU, new order:   ', ...[1, 3, 0, 2].map(i => feedForward(tokens[i], relu)));
```

```output
with ReLU:          0 1 1 0
without activation: 2 1 1 0
one merged matrix:  2 1 1 0
ReLU, new order:    1 0 0 1
```

**What differs between the languages.** All five pass the activation as a function. In C++ the template lets the compiler insert the function body into the loop. The other languages may call it through a reference for every number, unless their compiler removes the call. Real libraries avoid the question: they apply the activation to a whole tensor (a large block of numbers) in one call.

## What goes wrong
- **The activation is forgotten.** The model trains without any error message, but its loss stops too high. Test the layer alone, with the bias set to zero: for some inputs, `f(a + b)` must differ from `f(a) + f(b)`.
- **The wrong width.** Someone builds a Llama-like model with three matrices and keeps the width of 4d. The layer is then 50% larger than planned. Read `intermediate_size` in the config, and count.
- **The wrong activation after a conversion.** GELU has an exact form and a tanh approximation, and SiLU looks similar. The weights load without an error, but the answers become slightly worse. Compare the raw scores of both versions on the same input.
- **Dead ReLU units.** After a step that was too large, a middle number can be negative for every token. Its output is 0 and its gradient is 0, so it cannot recover. A lower learning rate helps, and so do GELU or SiLU, which still pass a small signal for moderate negative inputs.

| Choose | When |
|---|---|
| ReLU | Teaching, small models, very cheap hardware |
| GELU | You extend a model of the BERT or GPT-2 family |
| SwiGLU | A new language model: about the same cost, usually a slightly better loss |
| [[mixture-of-experts]] | You want more weights without more work per token |

## One level deeper
**What is stored there?** A study by Geva and others (2021) describes the layer as a memory. The up weights of one middle number are a *key* that reacts to a pattern in the text. The matching part of the down matrix is a *value* that pushes the prediction towards certain words. Lower layers reacted more to surface patterns, and upper layers more to meaning. These "keys" have nothing to do with the keys of attention. It is a useful picture, not a full explanation: one middle number often reacts to several unrelated patterns.

**Why does the gate help?** Shazeer's paper from 2020 measured the improvement and openly offers no explanation. In an interview, "it works better in tests at equal size" is the honest answer.

**Real widths are rounded.** The code of Llama 3 takes 4d, multiplies by 2/3, applies an optional factor, and rounds up to a multiple of a chosen number. For the 8B model: 4 × 4,096 = 16,384, then 10,922, then × 1.3 = 14,198, rounded up to a multiple of 1,024: 14,336.

**Cost while writing.** Each new token costs the same feed-forward work, whether the text has 10 or 100,000 tokens. Attention has to look back at more and more tokens. That is why the layer needs no entry in the [[kv-cache]]: nothing from earlier tokens is read here.

## Check yourself
? What is the difference between attention and the feed-forward layer?
! Attention moves information between tokens. The feed-forward layer processes each token alone, with the same weights for every token.

? What happens if you remove the activation function?
! The two matrices collapse into one matrix. The layer can then only compute a linear map. It keeps all its weights and its cost, but loses most of its ability.

? Why is the middle of a SwiGLU layer often about 2.7 times d and not 4 times?
! It has three matrices in place of two. With 8/3 of d the number of weights is 8d², the same as in the classic layer with 4d.

? You swap two tokens in the input of a feed-forward layer. What happens to the output?
! The two outputs are swapped too, and their values do not change. The layer knows neither neighbours nor positions.

? A converted model answers a little worse than the original, and all weights are identical. What do you check in this layer?
! The activation function, for example exact GELU against its approximation, or SiLU. Also check that the gate matrix and the up matrix were not swapped, because both have the same shape and load without an error.
