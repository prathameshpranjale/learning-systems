short: Attention does not know the order of its input. Position information adds it. RoPE, the common method today, turns queries and keys by an angle that grows with the position.
lessons: llm-rag/7, llm-architecture/4, llm-architecture/11
---
## In plain words
Someone gives you the words of a sentence on loose cards in a bag. You know every word, but "the cat chased the mouse" and "the mouse chased the cat" are the same bag. To restore the meaning, you write a number on each card.

[[attention]] sees such a bag. **Positional encoding** is any method that puts the place of a token into the calculation. **RoPE** (rotary position embedding) does it by turning. Think of the hand of a clock: each step in the text turns the query and the key a little further. When two hands are compared, only the angle between them counts, so the model sees **how far apart** two tokens are.

## Why it exists
Attention computes a sum: weight times value, over all tokens it may see. A sum does not care about the order. Exchange two earlier tokens, and one attention layer gives the last token the same result.

Older recurrent networks read one word after the other, so order was part of the process. Attention computes all positions at once and must get the order in another way.

Simple ideas have problems:

- **Add the number 1, 2, 3, ... to the vector.** At position 5,000 this number is far larger than the content and drowns it.
- **Learn one vector for each position.** BERT and GPT-2 do this. It works, but there is no vector for position 1,025 if the table ends at 1,024.

## How it works
The first transformer added a fixed pattern of sine and cosine values to each [[embedding]]. RoPE leaves the embedding alone and works inside each attention layer, on queries and keys.

```flow
Query and key > Cut into pairs > Turn by position × speed > Dot product > Softmax
```

1. Cut the query and the key into pairs. Each pair is a point on a flat sheet, so it can be turned like a clock hand.
2. Each pair has its own speed. For pair i, counted from 0, it is 10000^(−2i/d) radians per position, where d is how many numbers the key has. Pair 0 is the fastest, with 1 radian (57 degrees) per token.
3. Turn the query of the token at position m by m × speed, and the key at position n by n × speed.
4. Compute the dot product as usual. The values are **not** turned, because position should change *who is looked at*, not *what is passed on*.

### Why only the distance counts
The dot product of two arrows depends on their lengths and on the angle between them. Turning does not change the lengths. If the query is turned by 7 steps and the key by 4, the angle between them changes by 3 steps. At positions 107 and 104 it also changes by 3 steps. So with the same query and key, the score is the same.

### Why many speeds?
One fast hand is precise, but after a full turn it repeats, like a clock that shows the same time twice a day. A slow hand does not repeat, but it hardly moves between neighbours. Together they work like seconds, minutes and hours.

```bars
log
Pair 0: 6.3 tokens per turn
Pair 16: 63 tokens per turn
Pair 32: 628 tokens per turn
Pair 48: 6283 tokens per turn
```

The picture is for keys of 128 numbers, so pairs 0 to 63, and the base 10,000. A full turn is 2π = 6.28 radians. Pair 16 has the speed 10000^(−32/128) = 0.1, so it needs 62.8 tokens.

## Worked example
Take one pair, and a speed of 30 degrees per position. Before turning, the key is an arrow of length 2 and the query an arrow of length 3, both at 0 degrees. The dot product is length × length × cosine of the angle between them.

| Key at | Query at | Angle of key | Angle of query | Between them | Score |
|---|---|---|---|---|---|
| 1 | 1 | 30° | 30° | 0° | 2 × 3 × 1 = 6 |
| 1 | 3 | 30° | 90° | 60° | 2 × 3 × 0.5 = **3** |
| 11 | 13 | 330° | 390° | 60° | 2 × 3 × 0.5 = **3** |
| 1 | 5 | 30° | 150° | 120° | 2 × 3 × (−0.5) = −3 |
| 1 | 13 | 30° | 390° | 360° | 2 × 3 × 1 = 6 |

Rows 2 and 3 show the main property: same distance, same score. The last row shows why one speed is not enough. Distance 12 looks exactly like distance 0.

## In code
The last token looks at three earlier tokens. The program exchanges the first two of them, without and with RoPE. Then it prints the score of one query and one key at different places.

```python
import math

def rope(v, position):
    out = []
    for i in range(0, len(v), 2):
        angle = position * 10000 ** (-i / len(v))        # each pair has its own speed
        c, s = math.cos(angle), math.sin(angle)
        out += [v[i] * c - v[i + 1] * s, v[i] * s + v[i + 1] * c]
    return out

def dot(a, b):
    return sum(x * y for x, y in zip(a, b))

QUERY = [1, 2, 1, 1]
TOKENS = {"A": ([2, 1, 1, 2], 10), "B": ([1, 0, 0, 1], 20), "C": ([0, 1, 1, 0], 30)}

def attend(order, use_rope):
    weights, total = [], 0
    for position, name in enumerate(order):
        key, value = TOKENS[name]
        q = rope(QUERY, len(order)) if use_rope else QUERY   # the query stands at the end
        k = rope(key, position) if use_rope else key         # the value is never turned
        weights.append(math.exp(dot(q, k) / 2))              # 2 = square root of 4 numbers
        total += weights[-1] * value
    return total / sum(weights)

for name, use_rope in (("no position", False), ("RoPE", True)):
    print(f"{name}: ABC {attend('ABC', use_rope):.3f}, BAC {attend('BAC', use_rope):.3f}")

key = TOKENS["A"][0]
print(f"score without RoPE: {dot(QUERY, key):.3f}")
for m, n in ((7, 4), (107, 104), (9, 4)):
    print(f"query at {m}, key at {n}: {dot(rope(QUERY, m), rope(key, n)):.3f}")
```

```java
import java.util.*;

public class Main {
    record Token(double[] key, double value) {}

    static final double[] QUERY = {1, 2, 1, 1};
    static final Map<Character, Token> TOKENS = Map.of(
        'A', new Token(new double[]{2, 1, 1, 2}, 10),
        'B', new Token(new double[]{1, 0, 0, 1}, 20),
        'C', new Token(new double[]{0, 1, 1, 0}, 30));

    static double[] rope(double[] v, int position) {
        double[] out = new double[v.length];
        for (int i = 0; i < v.length; i += 2) {
            double angle = position * Math.pow(10000, -(double) i / v.length); // speed of this pair
            double c = Math.cos(angle), s = Math.sin(angle);
            out[i] = v[i] * c - v[i + 1] * s;
            out[i + 1] = v[i] * s + v[i + 1] * c;
        }
        return out;
    }
    static double dot(double[] a, double[] b) {
        double sum = 0;
        for (int i = 0; i < a.length; i++) sum += a[i] * b[i];
        return sum;
    }
    static double attend(String order, boolean useRope) {
        double sum = 0, total = 0;
        for (int p = 0; p < order.length(); p++) {
            Token t = TOKENS.get(order.charAt(p));
            double[] q = useRope ? rope(QUERY, order.length()) : QUERY; // the query is at the end
            double[] k = useRope ? rope(t.key(), p) : t.key();          // the value is never turned
            double weight = Math.exp(dot(q, k) / 2);                    // 2 = root of 4 numbers
            sum += weight;
            total += weight * t.value();
        }
        return total / sum;
    }

    public static void main(String[] args) {
        for (boolean useRope : new boolean[]{false, true})
            System.out.printf(Locale.ROOT, "%s: ABC %.3f, BAC %.3f%n",
                useRope ? "RoPE" : "no position", attend("ABC", useRope), attend("BAC", useRope));
        double[] key = TOKENS.get('A').key();
        System.out.printf(Locale.ROOT, "score without RoPE: %.3f%n", dot(QUERY, key));
        for (int[] at : new int[][]{{7, 4}, {107, 104}, {9, 4}})
            System.out.printf(Locale.ROOT, "query at %d, key at %d: %.3f%n", at[0], at[1],
                dot(rope(QUERY, at[0]), rope(key, at[1])));
    }
}
```

```cpp
#include <cmath>
#include <cstdio>
#include <map>
#include <numeric>
#include <string>
#include <utility>
#include <vector>
using Vec = std::vector<double>;

struct Token { Vec key; double value; };
const Vec QUERY{1, 2, 1, 1};
const std::map<char, Token> TOKENS{
    {'A', {{2, 1, 1, 2}, 10}}, {'B', {{1, 0, 0, 1}, 20}}, {'C', {{0, 1, 1, 0}, 30}}};

Vec rope(const Vec& v, double position) {
    Vec out(v.size());
    for (size_t i = 0; i < v.size(); i += 2) {
        double speed = std::pow(10000.0, -double(i) / double(v.size())); // one speed per pair
        double c = std::cos(position * speed), s = std::sin(position * speed);
        out[i] = v[i] * c - v[i + 1] * s;
        out[i + 1] = v[i] * s + v[i + 1] * c;
    }
    return out;
}
double dot(const Vec& a, const Vec& b) {
    return std::inner_product(a.begin(), a.end(), b.begin(), 0.0);
}
double attend(const std::string& order, bool use_rope) {
    double sum = 0, total = 0, end = double(order.size());
    for (size_t p = 0; p < order.size(); p++) {
        const Token& t = TOKENS.at(order[p]);
        Vec q = use_rope ? rope(QUERY, end) : QUERY;         // the query stands at the end
        Vec k = use_rope ? rope(t.key, double(p)) : t.key;   // the value is never turned
        double weight = std::exp(dot(q, k) / 2);             // 2 = square root of 4 numbers
        sum += weight;
        total += weight * t.value;
    }
    return total / sum;
}

int main() {
    for (bool use_rope : {false, true})
        std::printf("%s: ABC %.3f, BAC %.3f\n", use_rope ? "RoPE" : "no position",
                    attend("ABC", use_rope), attend("BAC", use_rope));
    const Vec& key = TOKENS.at('A').key;
    std::printf("score without RoPE: %.3f\n", dot(QUERY, key));
    for (auto [m, n] : {std::pair{7, 4}, {107, 104}, {9, 4}})
        std::printf("query at %d, key at %d: %.3f\n", m, n, dot(rope(QUERY, m), rope(key, n)));
}
```

```go
package main

import (
	"fmt"
	"math"
)

type vec [4]float64
type token struct {
	key   vec
	value float64
}

var query = vec{1, 2, 1, 1}
var tokens = map[rune]token{
	'A': {vec{2, 1, 1, 2}, 10}, 'B': {vec{1, 0, 0, 1}, 20}, 'C': {vec{0, 1, 1, 0}, 30}}

func rope(v vec, position int) (out vec) {
	for i := 0; i < len(v); i += 2 {
		speed := math.Pow(10000, -float64(i)/float64(len(v))) // each pair has its own speed
		s, c := math.Sincos(float64(position) * speed)
		out[i], out[i+1] = v[i]*c-v[i+1]*s, v[i]*s+v[i+1]*c
	}
	return
}

func dot(a, b vec) float64 {
	return a[0]*b[0] + a[1]*b[1] + a[2]*b[2] + a[3]*b[3]
}

func attend(order string, useRope bool) float64 {
	sum, total := 0.0, 0.0
	for p, name := range order {
		q, k := query, tokens[name].key
		if useRope {
			q, k = rope(q, len(order)), rope(k, p) // the query stands at the end
		}
		weight := math.Exp(dot(q, k) / 2) // 2 = square root of 4 numbers
		sum += weight
		total += weight * tokens[name].value // the value is never turned
	}
	return total / sum
}

func main() {
	fmt.Printf("no position: ABC %.3f, BAC %.3f\n", attend("ABC", false), attend("BAC", false))
	fmt.Printf("RoPE: ABC %.3f, BAC %.3f\n", attend("ABC", true), attend("BAC", true))
	key := tokens['A'].key
	fmt.Printf("score without RoPE: %.3f\n", dot(query, key))
	for _, at := range [][2]int{{7, 4}, {107, 104}, {9, 4}} {
		score := dot(rope(query, at[0]), rope(key, at[1]))
		fmt.Printf("query at %d, key at %d: %.3f\n", at[0], at[1], score)
	}
}
```

```js
const QUERY = [1, 2, 1, 1];
const TOKENS = {
  A: { key: [2, 1, 1, 2], value: 10 },
  B: { key: [1, 0, 0, 1], value: 20 },
  C: { key: [0, 1, 1, 0], value: 30 },
};

function rope(v, position) {
  const out = [];
  for (let i = 0; i < v.length; i += 2) {
    const angle = position * 10000 ** (-i / v.length); // each pair has its own speed
    const c = Math.cos(angle), s = Math.sin(angle);
    out.push(v[i] * c - v[i + 1] * s, v[i] * s + v[i + 1] * c);
  }
  return out;
}

const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);

function attend(order, useRope) {
  let sum = 0, total = 0;
  [...order].forEach((name, position) => {
    const { key, value } = TOKENS[name];
    const q = useRope ? rope(QUERY, order.length) : QUERY; // the query stands at the end
    const k = useRope ? rope(key, position) : key;         // the value is never turned
    const weight = Math.exp(dot(q, k) / 2);                // 2 = square root of 4 numbers
    sum += weight;
    total += weight * value;
  });
  return total / sum;
}

for (const [name, useRope] of [['no position', false], ['RoPE', true]]) {
  const [abc, bac] = ['ABC', 'BAC'].map((order) => attend(order, useRope).toFixed(3));
  console.log(`${name}: ABC ${abc}, BAC ${bac}`);
}
const key = TOKENS.A.key;
console.log('score without RoPE:', dot(QUERY, key).toFixed(3));
for (const [m, n] of [[7, 4], [107, 104], [9, 4]]) {
  console.log(`query at ${m}, key at ${n}: ${dot(rope(QUERY, m), rope(key, n)).toFixed(3)}`);
}
```

```output
no position: ABC 12.898, BAC 12.898
RoPE: ABC 27.078, BAC 26.667
score without RoPE: 7.000
query at 7, key at 4: -1.355
query at 107, key at 104: -1.355
query at 9, key at 4: 7.058
```

**What differs between the languages.** Go returns sine and cosine from one call, `math.Sincos`, and Python and JavaScript have the power operator `**`. The scores for (7, 4) and (107, 104) are equal in the printed digits, but not always in the last bits, because the sine of a large angle is rounded.

## What goes wrong
- **Text longer than the training length.** The slow pairs reach angles that the model has never seen, and the output turns into nonsense. Nothing crashes, because RoPE accepts any position. Respect the limit in the config.
- **Positions restart while a cache is used.** With a [[kv-cache]], the next token after 500 cached ones has position 500, not 0. If the code counts from 0 again, the first answer token is fine and the rest is broken.
- **Padding on the left moves all positions.** With a learned vector per position, as in GPT-2, a short text in a batch then gets the wrong vectors, and its answer changes. Compute positions from the padding mask, not from the column number. RoPE forgives an equal shift of all tokens, because distances stay the same. It does not forgive a prompt that is counted in one way and new tokens that are counted in another.
- **Two layouts of the pairs.** Some programs pair neighbours (0 with 1), others pair the first half with the second half. Both are correct, but weights made for one layout give wrong results in the other.

## One level deeper
| Method | Where it enters | Used by |
|---|---|---|
| Sine and cosine | Added to the embedding | The transformer of 2017 |
| Learned vector per position | Added to the embedding | BERT, GPT-2 |
| ALiBi | A penalty on the score that grows with distance | BLOOM |
| RoPE | Turns queries and keys | Llama, Mistral, Qwen |

**Making the context longer.** A larger base makes the slow pairs slower, so they stay in a known range for longer. Llama 3 uses the base 500,000 and not 10,000. Llama 3.1 goes from 8,192 to 131,072 positions with `rope_scaling`: slow pairs turn 8 times slower, fast pairs stay unchanged, and those between get a mix. Such a change normally needs some further training on long texts. And a long [[context-window]] does not promise that the model uses every part of it equally well.

**The subtle point.** People say that RoPE makes the score "depend only on distance". This is true for a fixed query and key. The content still matters, and the learned matrices decide how much each pair counts. RoPE also does not force near tokens to win: in the program, distance 5 scores higher than distance 3.

**Is a decoder without positions blind to order?** Not fully. With a causal mask, token 2 sees two tokens and token 5 sees five. Deeper layers can use this weak hint, and experiments trained such models with success. An encoder without a mask has no hint at all.

## Check yourself
? Why does attention need position information?
! Its result is a weighted sum, and a sum does not depend on the order. Without positions, two sentences with the same words in another order would give each word the same result (in an encoder).

? RoPE turns two of the three vectors Q, K and V. Which, and why not the third?
! Queries and keys. Position should influence the score, which comes from Q and K. The value is the content, and it should arrive unchanged.

? Why does RoPE use many speeds and not one?
! A fast pair separates neighbours but repeats after a few tokens. A slow pair covers long distances but hardly sees neighbours. Together they describe both.

? The first generated token is correct, and all later ones are nonsense. The bug appears only when the KV cache is on. What do you suspect?
! The position of the new token. With the cache the model receives one token at a time, and the code probably gives it position 0. It must continue counting after the cached tokens.
