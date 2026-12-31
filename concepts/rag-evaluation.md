short: Evaluation turns "the answers look better" into numbers. A fixed set of questions is run through the system, search and answer are scored separately, and every change is compared with the version before.
lessons: llm-rag/10, llm-rag/4, ai-tools/17, llm-rag/20
---
## In plain words
A restaurant changes its soup recipe. The cook tastes one spoon and says "better". A careful cook does more: twenty guests taste both soups, and he notes who changed their mind and why. He also tastes the stock alone, because a bad stock ruins every recipe.

**Evaluating an LLM application** means the same: you run a fixed set of real questions through the system, score each part and the final answer by written rules, and compare the result with the previous version, question by question.

## Why it exists
Normal code has tests with one right output. A language model can answer one question in a thousand correct ways, and also in wrong ways that sound perfect. So `assert answer == "..."` does not work.

Without evaluation, teams change a prompt, try five questions and ship. Then two things happen. The change repairs the five questions and breaks others that nobody tried. And when an answer is wrong, nobody knows whether the search or the model is guilty, so people buy a bigger model for a search problem.

## How it works
```graph
node Golden set 0 1 store
node Search 1 1
node Model 2 1
node Search score 1 2
node Answer score 2 2
node Compare 2 3
Golden set -> Search: question
Search -> Model: chunks
Search -> Search score
Model -> Answer score
Answer score -> Compare
Search score -> Compare
```

### 1. Build a golden set
A **golden set** is a list of questions with what a right answer needs: the chunks that contain the evidence, and the facts that must appear. Take real questions, also short and badly written ones. Add questions that the documents *cannot* answer. Start with 50 to 100.

### 2. Score the search
[[rag|Retrieval-augmented generation]] first searches and then writes. The search needs no model to be scored, only the known chunks:

- **Recall@k**: which part of the needed chunks is in the first k results?
- **MRR**, mean reciprocal rank: 1 ÷ the place of the first needed chunk, averaged over all questions.
- **nDCG**: every needed chunk earns 1 ÷ log₂(place + 1). The sum is divided by the sum of the perfect order within the first k places.

Recall and precision come from classification, see [[machine-learning-basics]].

### 3. Score the answer
- **Faithfulness**: supported claims ÷ all claims. A claim is one single statement. If the sources support 3 of 4, the score is 0.75. It asks whether the *sources* say it, not whether it is true.
- **Correctness**: does the answer contain the expected facts?
- **Refusal**: does it say "not found" exactly when it should?

Use code where code is enough: numbers, dates, valid JSON, cited ids. For the rest, use an **LLM judge**: a second model that gets the answer, the source and one narrow question with a fixed scale.

### 4. Compare
Run the old and the new version on the same questions. Look at the questions that changed, not only at the average.

## Worked example
A system answers 200 golden questions. For each one we note two facts: was the evidence in the top 5, and was the answer correct?

| | Answer correct | Answer wrong | Sum |
|---|---|---|---|
| Evidence found | 146 | 18 | 164 |
| Evidence missing | 4 | 32 | 36 |
| Sum | 150 | 50 | 200 |

- The evidence was found for 164 ÷ 200 = **82%** of the questions.
- With evidence, the model is right in 146 ÷ 164 = **89%**.
- Overall, 150 ÷ 200 = **75%** are correct.

What is the best that each repair can bring? A perfect model turns the 18 into correct answers: 168 ÷ 200 = 84%. A perfect search gives evidence for the 36 as well. At 89%, about 32 of them become correct instead of 4: 178 ÷ 200 = 89%. So work on the search first.

The 4 answers in the lower left deserve a look. They were correct *without* evidence, so the model used its training or guessed. In a legal or medical tool that is a risk, not a success.

## In code
The program does three small evaluations with fixed data: search scores for four questions, a comparison of two versions on 20 questions, and a check of a judge against a person. The letters stand for: B both right, F fixed by the new version, X broken by it, W both wrong.

```python
import math

GOLDEN = [("a", "abc"), ("de", "fgd"), ("h", "ijk"), ("mn", "mno")]   # needed chunks, top 3

def gain(places):
    return sum(1 / math.log2(p + 1) for p in places)

recall = mrr = ndcg = 0.0
for needed, found in GOLDEN:
    places = [p for p, chunk in enumerate(found, 1) if chunk in needed]
    recall += len(places) / len(needed) / len(GOLDEN)
    mrr += (1 / places[0] if places else 0) / len(GOLDEN)
    ndcg += gain(places) / gain(range(1, min(len(needed), len(found)) + 1)) / len(GOLDEN)
print(f"recall@3={recall:.3f} mrr={mrr:.3f} ndcg@3={ndcg:.3f}")

RUNS = "BBFBBFBXBFBFWBBFBFBW"
fixed, broken, both = (RUNS.count(c) for c in "FXB")
print(f"old {both + broken}/20, new {both + fixed}/20, fixed {fixed}, broken {broken}")
# Sign test: if fixed and broken were equally likely, how often is it at least this one-sided?
changed = fixed + broken
tail = sum(math.comb(changed, i) for i in range(min(fixed, broken) + 1))
print(f"chance of this by luck: {min(1, 2 * tail / 2 ** changed):.3f}")

HUMAN = "PPPPFPPPPFPPPFPPPPFP"          # P = pass, F = fail
JUDGE = "PPPPFPPFPPPPPFPPPPPP"
agree = sum(h == j for h, j in zip(HUMAN, JUDGE)) / 20
h, j = HUMAN.count("P") / 20, JUDGE.count("P") / 20
luck = h * j + (1 - h) * (1 - j)        # agreement if both guess with these pass rates
caught = sum(a == b == "F" for a, b in zip(HUMAN, JUDGE))
print(f"judge agrees {agree:.2f}, kappa {(agree - luck) / (1 - luck):.2f}")
print(f"bad answers caught: {caught} of {HUMAN.count('F')}")
```

```java
import java.util.*;
import java.util.stream.*;

public class Main {
    static final String[][] GOLDEN = {{"a", "abc"}, {"de", "fgd"}, {"h", "ijk"}, {"mn", "mno"}};

    static double gain(List<Integer> places) {
        return places.stream().mapToDouble(p -> Math.log(2) / Math.log(p + 1)).sum();
    }
    static int count(String s, char c) { return (int) s.chars().filter(x -> x == c).count(); }

    static void print(String format, Object... values) {
        System.out.println(String.format(Locale.ROOT, format, values));
    }

    public static void main(String[] args) {
        double recall = 0, mrr = 0, ndcg = 0, n = GOLDEN.length;
        for (String[] g : GOLDEN) {               // needed chunks, top 3
            var places = IntStream.rangeClosed(1, g[1].length())
                .filter(p -> g[0].indexOf(g[1].charAt(p - 1)) >= 0).boxed().toList();
            var ideal = IntStream.rangeClosed(1, Math.min(g[0].length(), g[1].length()))
                .boxed().toList();
            recall += places.size() / (double) g[0].length() / n;
            mrr += places.isEmpty() ? 0 : 1.0 / places.getFirst() / n;
            ndcg += gain(places) / gain(ideal) / n;
        }
        print("recall@3=%.3f mrr=%.3f ndcg@3=%.3f", recall, mrr, ndcg);

        String runs = "BBFBBFBXBFBFWBBFBFBW";
        int fixed = count(runs, 'F'), broken = count(runs, 'X'), both = count(runs, 'B');
        print("old %d/20, new %d/20, fixed %d, broken %d",
            both + broken, both + fixed, fixed, broken);
        // Sign test: if both were equally likely, how often is it at least this one-sided?
        int changed = fixed + broken;
        double tail = 0, ways = 1;                // ways to choose i of the changed questions
        for (int i = 0; i <= Math.min(fixed, broken); i++) {
            tail += ways;
            ways = ways * (changed - i) / (i + 1);
        }
        print("chance of this by luck: %.3f", Math.min(1, 2 * tail / Math.pow(2, changed)));

        String human = "PPPPFPPPPFPPPFPPPPFP", judge = "PPPPFPPFPPPPPFPPPPPP";   // P = pass
        int same = 0, caught = 0;
        for (int i = 0; i < 20; i++) {
            if (human.charAt(i) != judge.charAt(i)) continue;
            same++;
            if (human.charAt(i) == 'F') caught++;
        }
        double h = count(human, 'P') / 20.0, j = count(judge, 'P') / 20.0;
        double luck = h * j + (1 - h) * (1 - j);  // if both guess with these pass rates
        print("judge agrees %.2f, kappa %.2f", same / 20.0, (same / 20.0 - luck) / (1 - luck));
        print("bad answers caught: %d of %d", caught, count(human, 'F'));
    }
}
```

```cpp
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <string>
#include <utility>

int count(const std::string& s, char c) { return int(std::ranges::count(s, c)); }

int main() {
    const std::pair<std::string, std::string> golden[] = {   // needed chunks, top 3
        {"a", "abc"}, {"de", "fgd"}, {"h", "ijk"}, {"mn", "mno"}};
    double recall = 0, mrr = 0, ndcg = 0;
    for (auto& [needed, found] : golden) {
        double hits = 0, first = 0, gain = 0, ideal = 0;
        for (size_t i = 0; i < found.size(); i++) {
            if (needed.find(found[i]) == std::string::npos) continue;
            if (hits++ == 0) first = 1.0 / double(i + 1);
            gain += 1 / std::log2(double(i + 2));            // place i + 1
        }
        for (size_t i = 0; i < std::min(needed.size(), found.size()); i++)
            ideal += 1 / std::log2(double(i + 2));
        recall += hits / double(needed.size()) / 4;
        mrr += first / 4;
        ndcg += gain / ideal / 4;
    }
    std::printf("recall@3=%.3f mrr=%.3f ndcg@3=%.3f\n", recall, mrr, ndcg);

    const std::string runs = "BBFBBFBXBFBFWBBFBFBW";
    int fixed = count(runs, 'F'), broken = count(runs, 'X'), both = count(runs, 'B');
    std::printf("old %d/20, new %d/20, fixed %d, broken %d\n",
                both + broken, both + fixed, fixed, broken);
    // Sign test: if fixed and broken were equally likely, how often is it at least this one-sided?
    int changed = fixed + broken;
    double tail = 0, ways = 1;                               // ways to choose i of the changed
    for (int i = 0; i <= std::min(fixed, broken); i++) {
        tail += ways;
        ways = ways * (changed - i) / (i + 1);
    }
    std::printf("chance of this by luck: %.3f\n", std::min(1.0, 2 * tail / std::pow(2, changed)));

    const std::string human = "PPPPFPPPPFPPPFPPPPFP";        // P = pass, F = fail
    const std::string judge = "PPPPFPPFPPPPPFPPPPPP";
    int same = 0, caught = 0;
    for (size_t i = 0; i < human.size(); i++) {
        same += human[i] == judge[i];
        caught += human[i] == 'F' && judge[i] == 'F';
    }
    double h = count(human, 'P') / 20.0, j = count(judge, 'P') / 20.0, agree = same / 20.0;
    double luck = h * j + (1 - h) * (1 - j);                 // if both guess with these rates
    std::printf("judge agrees %.2f, kappa %.2f\n", agree, (agree - luck) / (1 - luck));
    std::printf("bad answers caught: %d of %d\n", caught, count(human, 'F'));
}
```

```go
package main

import (
	"fmt"
	"math"
	"strings"
)

func main() {
	golden := [][2]string{{"a", "abc"}, {"de", "fgd"}, {"h", "ijk"}, {"mn", "mno"}} // needed, top 3
	recall, mrr, ndcg, n := 0.0, 0.0, 0.0, float64(len(golden))
	for _, g := range golden {
		hits, first, gain, ideal := 0.0, 0.0, 0.0, 0.0
		for i, chunk := range g[1] {
			if strings.ContainsRune(g[0], chunk) {
				hits++
				first = max(first, 1/float64(i+1))
				gain += 1 / math.Log2(float64(i+2)) // place i + 1
			}
		}
		for i := range min(len(g[0]), len(g[1])) {
			ideal += 1 / math.Log2(float64(i+2))
		}
		recall += hits / float64(len(g[0])) / n
		mrr += first / n
		ndcg += gain / ideal / n
	}
	fmt.Printf("recall@3=%.3f mrr=%.3f ndcg@3=%.3f\n", recall, mrr, ndcg)

	runs := "BBFBBFBXBFBFWBBFBFBW"
	fixed, broken := strings.Count(runs, "F"), strings.Count(runs, "X")
	both := strings.Count(runs, "B")
	fmt.Printf("old %d/20, new %d/20, fixed %d, ", both+broken, both+fixed, fixed)
	fmt.Println("broken", broken)
	// Sign test: if fixed and broken were equally likely, how often is it at least this one-sided?
	changed, tail, ways := fixed+broken, 0.0, 1.0
	for i := 0; i <= min(fixed, broken); i++ {
		tail += ways // ways to choose i of the changed questions
		ways = ways * float64(changed-i) / float64(i+1)
	}
	fmt.Printf("chance of this by luck: %.3f\n", min(1, 2*tail/math.Pow(2, float64(changed))))

	human, judge := "PPPPFPPPPFPPPFPPPPFP", "PPPPFPPFPPPPPFPPPPPP" // P = pass, F = fail
	agree, caught := 0.0, 0
	for i := range human {
		if human[i] == judge[i] {
			agree += 1.0 / 20
			caught += strings.Count(human[i:i+1], "F")
		}
	}
	h, j := float64(strings.Count(human, "P"))/20, float64(strings.Count(judge, "P"))/20
	luck := h*j + (1-h)*(1-j) // agreement if both guess with these pass rates
	fmt.Printf("judge agrees %.2f, kappa %.2f\n", agree, (agree-luck)/(1-luck))
	fmt.Printf("bad answers caught: %d of %d\n", caught, strings.Count(human, "F"))
}
```

```js
const GOLDEN = [['a', 'abc'], ['de', 'fgd'], ['h', 'ijk'], ['mn', 'mno']]; // needed chunks, top 3

const gain = places => places.reduce((sum, p) => sum + 1 / Math.log2(p + 1), 0);
const count = (s, c) => s.split(c).length - 1;

let recall = 0, mrr = 0, ndcg = 0;
for (const [needed, found] of GOLDEN) {
  const places = [...found].flatMap((chunk, i) => (needed.includes(chunk) ? [i + 1] : []));
  const ideal = [...needed.slice(0, found.length)].map((_, i) => i + 1);
  recall += places.length / needed.length / GOLDEN.length;
  mrr += (places.length ? 1 / places[0] : 0) / GOLDEN.length;
  ndcg += gain(places) / gain(ideal) / GOLDEN.length;
}
console.log(`recall@3=${recall.toFixed(3)} mrr=${mrr.toFixed(3)} ndcg@3=${ndcg.toFixed(3)}`);

const RUNS = 'BBFBBFBXBFBFWBBFBFBW';
const [fixed, broken, both] = [...'FXB'].map(c => count(RUNS, c));
console.log(`old ${both + broken}/20, new ${both + fixed}/20, fixed ${fixed}, broken ${broken}`);
// Sign test: if fixed and broken were equally likely, how often is it at least this one-sided?
const changed = fixed + broken;
let tail = 0, ways = 1; // ways to choose i of the changed questions
for (let i = 0; i <= Math.min(fixed, broken); i++) {
  tail += ways;
  ways = ways * (changed - i) / (i + 1);
}
console.log('chance of this by luck:', Math.min(1, 2 * tail / 2 ** changed).toFixed(3));

const HUMAN = 'PPPPFPPPPFPPPFPPPPFP'; // P = pass, F = fail
const JUDGE = 'PPPPFPPFPPPPPFPPPPPP';
const same = [...HUMAN].filter((c, i) => c === JUDGE[i]);
const agree = same.length / 20, h = count(HUMAN, 'P') / 20, j = count(JUDGE, 'P') / 20;
const luck = h * j + (1 - h) * (1 - j); // agreement if both guess with these pass rates
console.log(`judge agrees ${agree.toFixed(2)}, kappa ${((agree - luck) / (1 - luck)).toFixed(2)}`);
console.log(`bad answers caught: ${same.filter(c => c === 'F').length} of ${count(HUMAN, 'F')}`);
```

```output
recall@3=0.625 mrr=0.583 ndcg@3=0.577
old 12/20, new 17/20, fixed 6, broken 1
chance of this by luck: 0.125
judge agrees 0.85, kappa 0.48
bad answers caught: 2 of 4
```

Two results should surprise you. A jump from 60% to 85% can still be luck, because only 7 questions changed. If both versions were equally good, 12.5% of comparisons with 7 changed questions would look at least this one-sided. This number is called the p-value, and a common limit is 5%. And a judge that agrees in 85% of the cases misses half of the bad answers.

**What differs between the languages.** Java has no `Math.log2`, so its version divides two logarithms. Python has `math.comb` for the number of combinations, and the others build it step by step. In practice this work is often done in Python, but the scores are simple arithmetic, so a service in any language can test itself.

## What goes wrong
- **Only the average is reported.** It rises by two points while questions in Hindi get much worse. Report per language, topic and question type.
- **The set is too clean.** The team wrote the questions while looking at the documents, so they use the same words. Real users do not. Add failures from production each week.
- **The team learns the set by heart.** After 50 prompt changes tuned on the same 100 questions, the score is too optimistic for new questions. This is overfitting. Keep a second set that you open only before a release.
- **Nobody checks the judge.** Judges tend to prefer long answers, the first of two options, and text in their own style. Compare with human labels, and swap the order of the options.
- **Faithful is read as correct.** An answer that repeats an outdated policy word for word has a perfect faithfulness of 1.0.

| Choose | When |
|---|---|
| Code check | Numbers, format, ids, forbidden words |
| LLM judge | Meaning, tone, support by a source; many answers |
| Person | To calibrate the judge, and for law, medicine and money |

## One level deeper
**Agreement is not enough.** If 80% of the answers are good, a judge that always says "pass" agrees with people in 80% of the cases. **Cohen's kappa** subtracts the agreement that luck alone gives: 0 means no better than luck, 1 means perfect. Report also how many *bad* answers the judge catches, because that is its job. The MT-Bench study of 2023 found that GPT-4 agreed with people in 85% of the comparisons without a tie, and people agreed with each other in 81%. That is a result for one task and not a promise for yours.

**Pair the runs.** Both versions answer the same questions, so questions with the same result carry no information about the difference. Only the changed ones count. This is the idea of the sign test above and of McNemar's test.

**The system itself varies.** The same prompt can pass once and fail once, because of [[sampling]]. Run important questions several times and record the share of passes.

**Split the budget.** Let cheap code checks and search metrics run on every commit. Run the judge on each merge. Release to a few users first, see [[deployment-strategies]], and watch repeated questions and handovers to a person.

The very good answer names the limit: an evaluation set measures only the questions in it. See [[hallucination]] for the failure that it most often misses.

## Check yourself
? Why do you score the search and the answer separately?
! They fail for different reasons and need different repairs. If the evidence was not found, no prompt helps. If it was found and the answer is still wrong, look first at the prompt and the model.

? The needed chunks are at places 2 and 3 of the top 3, and there are only these two. What are recall@3 and the reciprocal rank?
! Recall@3 is 2 ÷ 2 = 1. The reciprocal rank is 1 ÷ 2 = 0.5, because the first needed chunk is at place 2.

? An answer has a faithfulness of 1.0, and the customer says it is wrong. How is that possible?
! Faithfulness compares only with the retrieved text. The source can be outdated, belong to another product, or be cut off. Check the date, the filter and the chunk borders.

? Your judge agrees with people in 92% of the cases. Can you trust it?
! Not yet. Ask how many answers were bad. If only 8% were bad, a judge that always says "pass" also reaches 92%. Look at kappa and at the share of bad answers that it catches.

? The new prompt fixes 9 questions and breaks 8. The average rises by 0.5 points on 200 questions. Do you ship?
! There is no evidence of an improvement: 9 against 8 is what a coin would give. But behaviour changed for 17 questions. Read the 8 broken ones first, because they often show one common cause.
