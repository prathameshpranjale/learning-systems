short: A small draft model guesses the next few tokens, and the large model checks all of them in one pass. Right guesses are kept, so one pass can give several tokens, with the same output quality as before.
lessons: llm-architecture/15, llm-architecture/7
---
## In plain words
An experienced lawyer dictates slowly. Her assistant knows her style and types the next few words before she says them. She looks at the line once: the first three words are right, the fourth is not. She corrects the fourth, and the assistant guesses again. The letter is exactly what she would have written, but it is finished sooner.

**Speculative decoding** does this with two models. A small, fast **draft model** proposes several tokens. The large **target model** checks them together in one pass, keeps the correct beginning and adds one token of its own.

## Why it exists
A language model writes one token after the other. Each new token depends on the one before, so 500 tokens need 500 passes through the model.

Each pass is also a waste. With few users, the time of a pass goes into reading the weights from memory, not into calculating ([[gpu-limits]]). A model with 28 GB of weights needs about 14 ms per pass on a card that reads 2 TB per second.

So checking five tokens in one pass costs nearly the same as making one. The problem is only that you do not have five tokens to check. Somebody has to guess them, and much text is easy to guess: the end of a common phrase, closing brackets, a name that was used before.

## How it works
```seq
note: The draft model guesses 4 tokens, one by one
Draft model -> Target model: t1 t2 t3 t4
note: One pass of the target gives its own choice after every position
Target model -> Check: probabilities for all positions
Check --> Draft model: t1 t2 kept, t3 replaced, t4 dropped
note: 3 new tokens from one large pass
```

1. The draft model writes k tokens, for example 4.
2. The target model reads all of them in one pass. For each position it returns the probabilities of the next token. This is the same mechanism as reading a prompt.
3. Go through the guesses from left to right. Keep a guess, or reject it. After the first rejection, all later guesses are worthless, because they continue a text that does not exist.
4. The target model gives one more token: a correction after a rejection, or a **bonus token** if all guesses were kept. So each pass gives between 1 and k + 1 tokens.
5. Both models cut their [[kv-cache]] back to the accepted length.

### The acceptance rule
With *greedy* decoding, which always takes the most probable token, the rule is simple: keep a guess if the target would have chosen the same token.

With [[sampling]], the choice is random, and the result must follow the probabilities of the target. Let q be the probability that the draft gives to its guess, and p the one of the target:

- Accept the guess with probability p ÷ q. If p is larger than q, always accept.
- After a rejection, draw a new token from the **rest**. For each token this is p − q, or 0 if negative, scaled so that the sum is 1.

## Worked example
### The rule keeps the target exactly
There are three possible tokens.

| | the | a | one |
|---|---|---|---|
| Target p | 40% | 40% | 20% |
| Draft q | 60% | 30% | 10% |
| Guessed and accepted: smaller of both | 40% | 30% | 10% |
| Rest: p − q, not below 0 | 0% | 10% | 10% |
| Drawn after a rejection | 0% | 10% | 10% |
| **Final result** | **40%** | **40%** | **20%** |

The accepted parts add up to 80%. So 20% of the guesses are rejected, all of them "the". This 20% is shared between "a" and "one" in the ratio 10 to 10. The final row is the target again.

### Is it faster?
Assume that each guess is right with probability a, independent of the others. The expected number of tokens per pass with k guesses is 1 + a + a² + ... up to a to the power of k.

- a = 0.7 and k = 3: 1 + 0.7 + 0.49 + 0.343 = **2.53 tokens**. Assume that one draft step costs 5% of a large pass. Then the cost is 1 + 3 × 0.05 = 1.15. Speedup: 2.53 ÷ 1.15 = **2.2 times**.
- a = 0.4 and k = 3: 1 + 0.4 + 0.16 + 0.064 = 1.62 tokens. On a busy server the calculators have no free time. Assume that a pass with the extra tokens takes 1.6 times as long as a normal one. Speedup: 1.62 ÷ (1.6 + 0.15) = **0.93**. It is slower than before.

## In code
The first part calculates the final probabilities for the table above, and also for a common wrong rule. The second part runs the greedy loop with two toy models: the "target" is a formula, and the "draft" is wrong after some tokens. The program calls `target()` once per position. In a real model, all these answers come out of the one pass that is counted.

```python
P, Q = [40, 40, 20], [60, 30, 10]             # target and draft, in percent

accepted = [min(p, q) for p, q in zip(P, Q)]
rejected = 100 - sum(accepted)
rest = [max(p - q, 0) for p, q in zip(P, Q)]
print("target:", *P)
print("with the rule:", *(a + rejected * r // sum(rest) for a, r in zip(accepted, rest)))
print("redraw from target:", *(a + rejected * p // 100 for a, p in zip(accepted, P)))

def target(t):
    return (t * 5 + 3) % 16

def draft(t):
    return 0 if t % 4 == 3 else target(t)     # a cheap copy that is sometimes wrong

def plain(n):
    text = [0]
    while len(text) <= n:
        text.append(target(text[-1]))         # one large pass for each token
    return text

def speculative(n, k):
    text, passes, wasted = [0], 0, 0
    while len(text) <= n:
        guesses, t = [], text[-1]
        for _ in range(k):
            t = draft(t)
            guesses.append(t)
        passes += 1                           # one large pass checks all k guesses
        kept = 0
        while kept < k and guesses[kept] == target(text[-1]):
            text.append(guesses[kept])
            kept += 1
        text.append(target(text[-1]))         # the correction or the bonus token
        wasted += k - kept
    print(f"k={k}: {passes} large passes, {wasted} guesses wasted,",
          "same text" if text[:n + 1] == plain(n) else "DIFFERENT")

print("plain: 24 large passes")
for k in (1, 3, 8):
    speculative(24, k)
```

```java
import java.util.*;

public class Main {
    static int target(int t) { return (t * 5 + 3) % 16; }
    static int draft(int t) { return t % 4 == 3 ? 0 : target(t); } // cheap, sometimes wrong

    static List<Integer> plain(int n) {
        var text = new ArrayList<>(List.of(0));
        while (text.size() <= n) text.add(target(text.getLast())); // one large pass per token
        return text;
    }

    static void speculative(int n, int k) {
        var text = new ArrayList<>(List.of(0));
        int passes = 0, wasted = 0;
        while (text.size() <= n) {
            var guesses = new int[k];
            int t = text.getLast();
            for (int i = 0; i < k; i++) guesses[i] = t = draft(t);
            passes++;                                  // one large pass checks all k guesses
            int kept = 0;
            while (kept < k && guesses[kept] == target(text.getLast())) text.add(guesses[kept++]);
            text.add(target(text.getLast()));          // the correction or the bonus token
            wasted += k - kept;
        }
        boolean same = text.subList(0, n + 1).equals(plain(n));
        System.out.printf("k=%d: %d large passes, %d guesses wasted, %s%n",
            k, passes, wasted, same ? "same text" : "DIFFERENT");
    }

    public static void main(String[] args) {
        int[] p = {40, 40, 20}, q = {60, 30, 10};      // target and draft, in percent
        int rejected = 100, restSum = 0;
        for (int i = 0; i < 3; i++) {
            rejected -= Math.min(p[i], q[i]);
            restSum += Math.max(p[i] - q[i], 0);
        }
        var all = new StringBuilder("target:");
        var rule = new StringBuilder("with the rule:");
        var wrong = new StringBuilder("redraw from target:");
        for (int i = 0; i < 3; i++) {
            int accepted = Math.min(p[i], q[i]), rest = Math.max(p[i] - q[i], 0);
            all.append(' ').append(p[i]);
            rule.append(' ').append(accepted + rejected * rest / restSum);
            wrong.append(' ').append(accepted + rejected * p[i] / 100);
        }
        System.out.println(all + "\n" + rule + "\n" + wrong);
        System.out.println("plain: 24 large passes");
        for (int k : new int[]{1, 3, 8}) speculative(24, k);
    }
}
```

```cpp
#include <algorithm>
#include <array>
#include <iostream>
#include <vector>

int target(int t) { return (t * 5 + 3) % 16; }
int draft(int t) { return t % 4 == 3 ? 0 : target(t); }   // a cheap copy, sometimes wrong

std::vector<int> plain(size_t n) {
    std::vector<int> text{0};
    while (text.size() <= n) text.push_back(target(text.back()));  // one large pass per token
    return text;
}

void speculative(size_t n, size_t k) {
    std::vector<int> text{0};
    size_t passes = 0, wasted = 0;
    while (text.size() <= n) {
        std::vector<int> guesses;
        for (int t = text.back(); guesses.size() < k;) guesses.push_back(t = draft(t));
        passes++;                                  // one large pass checks all k guesses
        size_t kept = 0;
        while (kept < k && guesses[kept] == target(text.back())) text.push_back(guesses[kept++]);
        text.push_back(target(text.back()));       // the correction or the bonus token
        wasted += k - kept;
    }
    text.resize(n + 1);
    std::cout << "k=" << k << ": " << passes << " large passes, " << wasted
              << " guesses wasted, " << (text == plain(n) ? "same text" : "DIFFERENT") << '\n';
}

int main() {
    const std::array p{40, 40, 20}, q{60, 30, 10};   // target and draft, in percent
    std::array<int, 3> accepted{}, rest{};
    int rejected = 100, rest_sum = 0;
    for (size_t i = 0; i < 3; i++) {
        accepted[i] = std::min(p[i], q[i]);
        rest[i] = std::max(p[i] - q[i], 0);
        rejected -= accepted[i];
        rest_sum += rest[i];
    }
    std::cout << "target:";
    for (int v : p) std::cout << ' ' << v;
    std::cout << "\nwith the rule:";
    for (size_t i = 0; i < 3; i++) std::cout << ' ' << accepted[i] + rejected * rest[i] / rest_sum;
    std::cout << "\nredraw from target:";
    for (size_t i = 0; i < 3; i++) std::cout << ' ' << accepted[i] + rejected * p[i] / 100;
    std::cout << "\nplain: 24 large passes\n";
    for (size_t k : {1, 3, 8}) speculative(24, k);
}
```

```go
package main

import (
	"fmt"
	"slices"
)

func target(t int) int { return (t*5 + 3) % 16 }

func draft(t int) int { // a cheap copy that is sometimes wrong
	if t%4 == 3 {
		return 0
	}
	return target(t)
}

func last(s []int) int { return s[len(s)-1] }

func plain(n int) []int {
	text := []int{0}
	for len(text) <= n {
		text = append(text, target(last(text))) // one large pass for each token
	}
	return text
}

func speculative(n, k int) {
	text, passes, wasted := []int{0}, 0, 0
	for len(text) <= n {
		guesses, t := []int{}, last(text)
		for range k {
			t = draft(t)
			guesses = append(guesses, t)
		}
		passes++ // one large pass checks all k guesses
		kept := 0
		for kept < k && guesses[kept] == target(last(text)) {
			text = append(text, guesses[kept])
			kept++
		}
		text = append(text, target(last(text))) // the correction or the bonus token
		wasted += k - kept
	}
	result := "DIFFERENT"
	if slices.Equal(text[:n+1], plain(n)) {
		result = "same text"
	}
	fmt.Printf("k=%d: %d large passes, %d guesses wasted, %s\n", k, passes, wasted, result)
}

func main() {
	p, q := []int{40, 40, 20}, []int{60, 30, 10} // target and draft, in percent
	rejected, restSum := 100, 0
	for i := range p {
		rejected -= min(p[i], q[i])
		restSum += max(p[i]-q[i], 0)
	}
	rule, wrong := make([]int, 3), make([]int, 3)
	for i := range p {
		accepted := min(p[i], q[i])
		rule[i] = accepted + rejected*max(p[i]-q[i], 0)/restSum
		wrong[i] = accepted + rejected*p[i]/100
	}
	fmt.Println("target:", p[0], p[1], p[2])
	fmt.Println("with the rule:", rule[0], rule[1], rule[2])
	fmt.Println("redraw from target:", wrong[0], wrong[1], wrong[2])
	fmt.Println("plain: 24 large passes")
	for _, k := range []int{1, 3, 8} {
		speculative(24, k)
	}
}
```

```js
const P = [40, 40, 20], Q = [60, 30, 10];        // target and draft, in percent
const sum = a => a.reduce((x, y) => x + y, 0);

const accepted = P.map((p, i) => Math.min(p, Q[i]));
const rest = P.map((p, i) => Math.max(p - Q[i], 0));
const rejected = 100 - sum(accepted);
console.log('target:', ...P);
console.log('with the rule:', ...accepted.map((a, i) => a + rejected * rest[i] / sum(rest)));
console.log('redraw from target:', ...accepted.map((a, i) => a + rejected * P[i] / 100));

const target = t => (t * 5 + 3) % 16;
const draft = t => (t % 4 === 3 ? 0 : target(t)); // a cheap copy that is sometimes wrong

function plain(n) {
  const text = [0];
  while (text.length <= n) text.push(target(text.at(-1))); // one large pass for each token
  return text;
}

function speculative(n, k) {
  const text = [0];
  let passes = 0, wasted = 0;
  while (text.length <= n) {
    const guesses = [];
    for (let t = text.at(-1); guesses.length < k;) guesses.push(t = draft(t));
    passes++;                                    // one large pass checks all k guesses
    let kept = 0;
    while (kept < k && guesses[kept] === target(text.at(-1))) text.push(guesses[kept++]);
    text.push(target(text.at(-1)));              // the correction or the bonus token
    wasted += k - kept;
  }
  const same = text.slice(0, n + 1).join() === plain(n).join();
  console.log(`k=${k}: ${passes} large passes, ${wasted} guesses wasted,`,
    same ? 'same text' : 'DIFFERENT');
}

console.log('plain: 24 large passes');
for (const k of [1, 3, 8]) speculative(24, k);
```

```output
target: 40 40 20
with the rule: 40 40 20
redraw from target: 48 38 14
plain: 24 large passes
k=1: 12 large passes, 0 guesses wasted, same text
k=3: 7 large passes, 2 guesses wasted, same text
k=8: 7 large passes, 37 guesses wasted, same text
```

**What differs between the languages.** The loop is the same everywhere. The comparison at the end is not: Python and C++ compare lists by content with `==`. Java needs `equals`, because `==` asks only whether both are the same object. Go needs `slices.Equal`, and in JavaScript `===` on two arrays compares only whether they are the same object. That is why the JavaScript version joins them into text first.

## What goes wrong
- **Redraw from the target after a rejection.** It sounds right, but the output above shows the damage: 48, 38, 14 in place of 40, 40, 20. A token that the draft likes too much gets a second chance. Draw from the rest p − q.
- **Too many guesses.** In the output, k = 8 needs as many passes as k = 3 and wastes 37 guesses. Measure the acceptance rate, and lower k when it falls.
- **Turned on for a busy server.** With many users, the batch already shares the weights, and the spare calculation is needed for prefill. Test at your real load, not with one request.
- **The models do not fit together.** The classic method needs the same vocabulary in both models. A draft from another model family usually has another [[tokenization|tokenizer]].
- **Settings applied to one side only.** Temperature and top-p change the probabilities. The rule must use the values of the target *after* these settings. The draft may use others, but q must be the probability that it really used.

| Choose | When |
|---|---|
| Speculative decoding | Few users per GPU, predictable text such as code, and speed per user matters |
| Larger batch without it | Many users, and total tokens per second matter |
| Lookup in the prompt | Editing and summarising, where much of the answer already stands in the input |

## One level deeper
**Measured gains.** Two groups published the method independently, in late 2022 and early 2023. Google reported 2 to 3 times lower latency for T5-XXL with 11 billion parameters. DeepMind reported 2 to 2.5 times for Chinchilla with 70 billion. Both keep the distribution of the target.

**A draft without a second model.** A separate draft needs its own memory and cache. Some variants avoid that:

- *Prompt lookup* searches the last few tokens in the text so far and proposes what followed there. It costs almost nothing.
- *Medusa* adds small extra heads to the target model, which guess the tokens after the next one. Its usual acceptance rule is looser: it takes any guess that the target finds likely enough. With sampling, the distribution then differs from the target.
- *EAGLE* trains a small network that works on the internal vectors of the target, not only on its tokens.

**Why the rule works, and what limits the speed.** A token can appear in two ways: accepted, with probability min(p, q), or drawn from the rest, with probability max(p − q, 0). The sum of both is always p. The share of accepted guesses is the sum of min(p, q) over all tokens, 80% in the table. A bad draft makes the method slow, but never wrong.

**What "the same result" means.** With greedy decoding, the text is the same token for token. With sampling, only the *distribution* is the same. Even with greedy decoding, small rounding differences can appear, because the GPU groups the calculation differently for 5 tokens than for 1. When two tokens have nearly equal scores, this can change the choice.

**The cache after a rejection.** The target has already stored keys and values for the wrong guesses. They must go. With [[continuous-batching]], the requests of one batch advance by different numbers of tokens in the same step, for example 1, 3 or 5, and the scheduler must handle that.

## Check yourself
? Why can the large model check four tokens in one pass, but not write four tokens in one pass?
! To check, it already has all four tokens as input, so it can calculate all positions together, as with a prompt. To write token 2, it must first know token 1.

? What happens to guesses 3 and 4 when guess 2 is rejected?
! They are thrown away, even if they look good. The target supplies the correct second token, and the draft starts again from there.

? The draft gives a token 50%, and the target gives it 20%. What is the probability that this guess is accepted?
! 0.20 ÷ 0.50 = 40%.

? In your test with one user the feature doubles the speed. In production, at the peak hour, the total throughput falls. Explain it.
! With one user, the GPU waits for memory and has free calculators, so checking is nearly free. At the peak, the calculators are needed for the batch and for prefill. Rejected guesses waste a part of them. Turn the feature off above a certain load, or use fewer guesses.
