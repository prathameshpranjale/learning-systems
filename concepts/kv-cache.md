short: While a language model writes, it stores the keys and values of all earlier tokens in GPU memory. Each new token then needs only its own calculation. The price is memory that grows with every token.
lessons: llm-architecture/13, llm-rag/7, llm-architecture/7, caching/16
---
## In plain words
You translate a long letter. For each sentence you must remember what came before. You could read the whole letter again before every sentence. Or you could keep short notes on each page and look only at the notes. The notes save time, and they fill your desk.

A language model writes one **token** (a piece of a word) at a time. For each earlier token it needs two vectors, a **key** and a **value**, in every layer. The **KV cache** is the place in GPU memory where these vectors stay, so that the model calculates them once and not again for every new token.

## Why it exists
In [[attention]], the newest token sends out a **query**. It is compared with the key of every earlier token, and the result says how much of each value to take. So the model needs all old keys and values, for each new token, in each layer.

Without a cache, the model must run over the whole text again for every token. For token 1,001 it processes 1,000 tokens, for token 1,002 it processes 1,001. The total work grows with the square of the length.

Almost all of that work repeats an earlier calculation. The cache removes the repetition.

## How it works
Why may old keys and values be reused at all? Because of the **causal mask**: a token may look only at itself and at tokens before it. A new token at the end therefore changes nothing for the old ones. Their vectors are final.

```graph
node New token 0 1
node Query 1 0
node Key and value 1 2
node KV cache 2 2 store
node Attention 3 0
New token -> Query
New token -> Key and value
Key and value -> KV cache: append
Query -> Attention
KV cache -> Attention: all K and V
```

### Prefill
The model processes all prompt tokens together and fills the cache. This phase decides how long the user waits for the first token.

### Decode
1. Take the token that was written last. Only this one goes through the layers.
2. In each layer, calculate its query, key and value.
3. Append the key and the value to the cache of this layer.
4. Compare the query with **all** cached keys, and mix the cached values.
5. After the last layer, choose the next token and repeat.

The query is not stored. It is used once, by its own token, and nobody asks for it later.

### What it costs
Each layer has several attention heads (see [[multi-head-attention]]), and each KV head stores its own pair:

```
bytes per token = 2 (K and V) × layers × KV heads × head size × bytes per number
```

The vocabulary, the feed-forward width and the number of query heads do not appear in this formula.

## Worked example
Llama 3.1 70B has 80 layers, 64 query heads, 8 KV heads of size 128, and uses 2 bytes per number.

- Per token: 2 × 80 × 8 × 128 × 2 = 327,680 bytes = **320 KiB**.
- A chat with 8,192 tokens: 8,192 × 320 KiB = **2.5 GiB**.
- 40 such chats at once: **100 GiB**, more than one GPU with 80 GB can hold, before a single weight is loaded.
- With 64 KV heads in place of 8, each chat would need 20 GiB.

Now the work. The prompt has 1,000 tokens, the answer 500. We count how many tokens go through the layers:

| Step | Without a cache | With a cache |
|---|---|---|
| First token of the answer | 1,000 | 1,000 |
| Second token | 1,001 | 1 |
| Third token | 1,002 | 1 |
| Token 500 | 1,499 | 1 |
| **Total** | **624,750** | **1,499** |

That is about 417 times less. The last written token is never processed, because no token follows it.

## In code
A toy decoder with two layers writes six tokens after a prompt of five. To keep it short, every vector has only **one** number, and the weights are fixed constants. So the answer has no meaning. The point is that both ways give the **same** answer with a different amount of work. The only difference is whether the program keeps the cache between two tokens.

```python
import math

Q, K, V = [1.5, -0.7], [0.9, 1.1], [0.8, -1.3]     # one weight per layer
WORDS = 12
work = 0

def step(token, cache):                 # process one token, return the next word
    global work
    pos = len(cache[0])                 # the cache also tells us the position
    x = math.sin(token + 1) + math.cos(pos)
    for l in range(2):
        cache[l].append((x * K[l], x * V[l]))
        work += 1
        q = x * Q[l]
        weights = [math.exp(q * key) for key, _ in cache[l]]
        mixed = sum(w * value for w, (_, value) in zip(weights, cache[l]))
        x += mixed / sum(weights)       # attention result, added to the old vector
    return int(abs(x) * 100) % WORDS    # stands in for "the word with the best score"

def generate(name, keep):
    global work
    work = 0
    text, cache = [3, 1, 4, 1, 5], [[], []]
    for _ in range(6):
        if not keep:
            cache = [[], []]
        for token in text[len(cache[0]):]:      # only tokens that are not cached yet
            word = step(token, cache)
        text.append(word)
    print(name, *text[5:])
    print("  K/V pairs computed:", work)

generate("forget it:", False)
generate("keep the cache:", True)
```

```java
import java.util.*;

public class Main {
    record KV(double key, double value) {}
    static final double[] Q = {1.5, -0.7}, K = {0.9, 1.1}, V = {0.8, -1.3};  // one per layer
    static final int WORDS = 12;
    static int work;

    static int step(int token, List<List<KV>> cache) {   // process one token, return the next
        int pos = cache.get(0).size();                   // the cache also tells the position
        double x = Math.sin(token + 1) + Math.cos(pos);
        for (int l = 0; l < 2; l++) {
            cache.get(l).add(new KV(x * K[l], x * V[l]));
            work++;
            double q = x * Q[l], mixed = 0, total = 0;
            for (KV old : cache.get(l)) {
                double w = Math.exp(q * old.key());
                mixed += w * old.value();
                total += w;
            }
            x += mixed / total;              // attention result, added to the old vector
        }
        return (int) (Math.abs(x) * 100) % WORDS;   // stands in for "the best score"
    }

    static List<List<KV>> emptyCache() { return List.of(new ArrayList<>(), new ArrayList<>()); }

    static void generate(String name, boolean keep) {
        work = 0;
        var text = new ArrayList<>(List.of(3, 1, 4, 1, 5));
        var cache = emptyCache();
        for (int n = 0; n < 6; n++) {
            if (!keep) cache = emptyCache();
            int word = 0;
            for (int t = cache.get(0).size(); t < text.size(); t++)   // only what is not cached
                word = step(text.get(t), cache);
            text.add(word);
        }
        System.out.print(name);
        for (int t : text.subList(5, 11)) System.out.print(" " + t);
        System.out.println("\n  K/V pairs computed: " + work);
    }

    public static void main(String[] args) {
        generate("forget it:", false);
        generate("keep the cache:", true);
    }
}
```

```cpp
#include <array>
#include <cmath>
#include <iostream>
#include <string>
#include <vector>

struct KV { double key, value; };
using Cache = std::array<std::vector<KV>, 2>;
constexpr double Q[] = {1.5, -0.7}, K[] = {0.9, 1.1}, V[] = {0.8, -1.3};  // one per layer
constexpr int WORDS = 12;
int work = 0;

int step(int token, Cache& cache) {          // process one token, return the next word
    auto pos = static_cast<double>(cache[0].size());   // the cache also tells the position
    double x = std::sin(token + 1) + std::cos(pos);
    for (size_t l = 0; l < 2; l++) {
        cache[l].push_back({x * K[l], x * V[l]});
        work++;
        double q = x * Q[l], mixed = 0, total = 0;
        for (const KV& old : cache[l]) {
            double w = std::exp(q * old.key);
            mixed += w * old.value;
            total += w;
        }
        x += mixed / total;                  // attention result, added to the old vector
    }
    return static_cast<int>(std::abs(x) * 100) % WORDS;   // stands in for "the best score"
}

void generate(const std::string& name, bool keep) {
    work = 0;
    std::vector<int> text{3, 1, 4, 1, 5};
    Cache cache;
    for (int n = 0; n < 6; n++) {
        if (!keep) cache = Cache{};
        int word = 0;
        for (size_t t = cache[0].size(); t < text.size(); t++)   // only what is not cached
            word = step(text[t], cache);
        text.push_back(word);
    }
    std::cout << name;
    for (size_t t = 5; t < text.size(); t++) std::cout << ' ' << text[t];
    std::cout << "\n  K/V pairs computed: " << work << '\n';
}

int main() {
    generate("forget it:", false);
    generate("keep the cache:", true);
}
```

```go
package main

import (
	"fmt"
	"math"
)

type kv struct{ key, value float64 }

var Q, K, V = [2]float64{1.5, -0.7}, [2]float64{0.9, 1.1}, [2]float64{0.8, -1.3} // per layer
const words = 12

var work int

func step(token int, cache *[2][]kv) int { // process one token, return the next word
	pos := len(cache[0]) // the cache also tells us the position
	x := math.Sin(float64(token+1)) + math.Cos(float64(pos))
	for l := range cache {
		cache[l] = append(cache[l], kv{x * K[l], x * V[l]})
		work++
		q, mixed, total := x*Q[l], 0.0, 0.0
		for _, old := range cache[l] {
			w := math.Exp(q * old.key)
			mixed += w * old.value
			total += w
		}
		x += mixed / total // attention result, added to the old vector
	}
	return int(math.Abs(x)*100) % words // stands in for "the word with the best score"
}

func generate(name string, keep bool) {
	work = 0
	text, cache := []int{3, 1, 4, 1, 5}, [2][]kv{}
	for range 6 {
		if !keep {
			cache = [2][]kv{}
		}
		word := 0
		for _, token := range text[len(cache[0]):] { // only tokens that are not cached yet
			word = step(token, &cache)
		}
		text = append(text, word)
	}
	fmt.Println(append([]any{name}, text[5], text[6], text[7], text[8], text[9], text[10])...)
	fmt.Println("  K/V pairs computed:", work)
}

func main() {
	generate("forget it:", false)
	generate("keep the cache:", true)
}
```

```js
const Q = [1.5, -0.7], K = [0.9, 1.1], V = [0.8, -1.3];   // one weight per layer
const WORDS = 12;
let work = 0;

function step(token, cache) {              // process one token, return the next word
  const pos = cache[0].length;             // the cache also tells us the position
  let x = Math.sin(token + 1) + Math.cos(pos);
  for (let l = 0; l < 2; l++) {
    cache[l].push({ key: x * K[l], value: x * V[l] });
    work++;
    const q = x * Q[l];
    let mixed = 0, total = 0;
    for (const old of cache[l]) {
      const w = Math.exp(q * old.key);
      mixed += w * old.value;
      total += w;
    }
    x += mixed / total;                    // attention result, added to the old vector
  }
  return Math.floor(Math.abs(x) * 100) % WORDS;   // stands in for "the best score"
}

function generate(name, keep) {
  work = 0;
  const text = [3, 1, 4, 1, 5];
  let cache = [[], []];
  for (let n = 0; n < 6; n++) {
    if (!keep) cache = [[], []];
    let word;
    for (const token of text.slice(cache[0].length)) word = step(token, cache);  // not cached yet
    text.push(word);
  }
  console.log(name, ...text.slice(5));
  console.log('  K/V pairs computed:', work);
}

generate('forget it:', false);
generate('keep the cache:', true);
```

```output
forget it: 2 6 5 6 7 6
  K/V pairs computed: 90
keep the cache: 2 6 5 6 7 6
  K/V pairs computed: 20
```

**What differs between the languages.** The cache is a growing list in all five. When such a list is full, the program usually has to move it to a larger place and copy the entries. C++ and Go show this most openly, with `reserve` and `make` to ask for the space in advance. A GPU server avoids the copying. It reserves the full length at the start, or it uses small blocks of fixed size. The counts are easy to check: (5 + 6 + 7 + 8 + 9 + 10) × 2 layers = 90, and (5 + 5) × 2 = 20.

## What goes wrong
- **Out of memory in the middle of an answer.** The weights fit, and the first users are fine. Then answers grow, and the cache grows with them. Plan with the maximum length of input **plus** output, times the number of simultaneous users.
- **Wrong position after a cache hit.** The new token must get position n, not position 0. If the code counts from the start of the *new* input, the text turns into nonsense although no error appears. In the program above, `pos` comes from the length of the cache.
- **Text removed from the middle.** An agent deletes an old tool result to save space. All later keys and values were calculated while that text was visible, and at other positions. The cache is valid only up to the first change. Remove things rarely, and in one large step.
- **A batch with padding.** Short prompts are filled up to equal length. If the mask does not hide the filling, its keys take part in attention. Compare one prompt alone with the same prompt in a batch.

| To save memory | What you pay |
|---|---|
| Fewer KV heads (grouped-query attention) | Fixed when the model is trained |
| Sliding window | Details from far back can get lost |
| 8-bit cache, see [[quantization]] | Small errors, test with long inputs |
| Shorter context | Less information in the prompt |

## One level deeper
**The cache changes the limit.** Prefill has many tokens to calculate at once, so the speed of the arithmetic units decides. Decode has one token per request, but it must read all weights and the whole cache of that request from memory. There, memory bandwidth decides. This is why servers process many requests in one step: they share the reading of the weights. See [[gpu-limits]] and [[continuous-batching]].

**The work per token is small, but not constant.** The new query still meets every cached key. With 100,000 tokens of context, our 70B example reads about 33 GB of cache for each written token.

**Where it lies.** The reference code of Llama 3 reserves one large array for the maximum batch and the maximum length. That is simple and wastes space when chats are short. The library Transformers lets its default cache grow token by token, and offers a static one that suits compilers better. vLLM cuts the memory into blocks with a table for each request, like [[virtual-memory]]. The unused rest is then smaller than one block per request, and requests with the same beginning can share blocks. Sharing between requests is the idea behind [[prompt-caching]].

**Compressing the pair.** DeepSeek-V2 introduced *multi-head latent attention*. In each layer it stores one short vector per token, from which the keys and values of all heads can be derived, plus one small extra key that carries the position.

**A subtle point.** In theory, the answers with and without a cache are identical. On a GPU they can differ in the last digits, because sums are added in another order. When two words have nearly the same score, the text can then take another path. So do not test a cache by comparing long texts only. Compare the scores with a small tolerance.

## Check yourself
? What exactly is stored in the KV cache?
! One key vector and one value vector for every token, for every layer and every KV head. Queries, scores and the text itself are not in it.

? Why does BERT have no use for a KV cache?
! Its tokens look in both directions, so a new word would change the vectors of all earlier ones. Besides that, it needs only one pass and does not write token by token.

? A model has 48 layers, 4 KV heads of size 128 and 2 bytes per number. How much does a chat of 10,000 tokens need?
! 2 × 48 × 4 × 128 × 2 = 98,304 bytes, or 96 KiB per token. Times 10,000 that is about 983 MB, or 0.92 GiB.

? The first token of a long prompt takes 4 seconds, the following ones 30 ms each. Explain both numbers.
! The first number contains prefill: all prompt tokens are processed, and the cache is filled. After that, each step processes only one token and reuses the cache.

? The whole prompt is already in the cache. Why must the model still process at least one token?
! The cache holds keys and values, but not the scores for the next word. To get these scores, the last token has to pass through the layers again.
