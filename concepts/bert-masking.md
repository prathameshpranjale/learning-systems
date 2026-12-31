short: BERT learns language by filling gaps: some words of a text are hidden, and it guesses them from both sides. The result is a model that turns text into useful vectors for search, sorting and labelling.
lessons: llm-architecture/11, llm-architecture/1, llm-rag/7
---
## In plain words
You know the exercise from language class: "She put the ___ into the oven." You need the words on **both** sides of the gap. Whoever can fill thousands of such gaps has learned much about words, grammar and the world.

**BERT** is a model trained with this exercise. The method is called **masked language modelling** (MLM): hide some of the tokens (words or pieces of words) of a text, and train the model to predict the hidden ones from everything around them. BERT (Google, 2018) is an **encoder**. It does not write text. It reads a text and returns one vector, a list of numbers, for each token.

## Why it exists
Many tasks need understanding and not writing: is this letter a complaint, which product fits this search, where is the name in this sentence? Before 2018, teams often trained a separate model for each task, and labelled examples are expensive.

A model that predicts the next word can learn from unlabelled text, because the text itself contains the answer. But it reads only from left to right. In "the bank of the river" the important word comes after "bank", and at "bank" such a model has not seen it.

So why not simply let every token look in both directions and predict each word? Because then the model sees the word that it should predict, and copies it. **Masking solves this conflict.** The answer is removed from the input, and after that the model may look everywhere.

## How it works
The model is a stack of [[transformer-block|transformer blocks]] without a causal mask, so each token can attend to all others.

```graph
node Text 0 0
node Masked text 1 0
node 12 blocks 2 0
node Scores 3 0
node Hidden words 1 1 store
node Loss 3 1
Text -> Masked text: hide 15%
Text -> Hidden words
Masked text -> 12 blocks
12 blocks -> Scores: vectors at gaps
Scores -> Loss
Hidden words -> Loss: right answers
```

1. **Choose** 15% of the tokens at random. Special tokens such as `[CLS]` (start) and `[SEP]` (separator) are never chosen.
2. **Change** the chosen ones: 80% become the token `[MASK]`, 10% become a random word, 10% stay as they are.
3. **Run** the model over the whole text at once. The base version has 12 blocks, the large one 24.
4. **Compare** the vector at each chosen place with the vectors of all words in the vocabulary, about 30,000. [[softmax]] turns the scores into probabilities.
5. **Loss**: −ln of the probability of the original word, only at the chosen places. All other places are ignored.

```cells
Original: she, put, the, bread, into, the, hot, oven
Model sees: she, put, the, *[MASK], into, the, *river, oven
Must predict: -, -, -, *bread, -, -, *hot, *oven
```

The picture shows all three cases, so more than 15% are chosen here: a mask, a random word, and "oven", which stays.

### Why not 100% `[MASK]`?
When the model is used later, no `[MASK]` appears in the text. If the model had been tested only at `[MASK]`, it would not have to build good vectors for normal words. With the 80/10/10 rule, every visible word could be wrong, and an unchanged word can be tested too. So the model has to check each word against its context.

### After the training
The original BERT also learned a second exercise at the same time: does sentence B really follow sentence A? RoBERTa later dropped it without a loss in quality.

The part that scores words is removed. A small new layer takes its place, for example "vector of `[CLS]` → complaint or not". It is trained on some thousand labelled examples, together with small changes to the old weights. This second step is called **fine-tuning**.

## Worked example
A text has 128 tokens, including `[CLS]` and `[SEP]`. The original program takes 15% of the full length: 0.15 × 128 = 19.2, so **19** places.

| Group | Share | Expected number |
|---|---|---|
| Become `[MASK]` | 80% | 15.2 |
| Become a random word | 10% | 1.9 |
| Stay unchanged | 10% | 1.9 |
| Produce a loss | 100% of the chosen | 19 |
| Only give context | the other places | 109 |

At three of these places the model gives the right word these probabilities:

| Place | Probability | Loss = −ln(p) |
|---|---|---|
| `[MASK]`, was "bread" | 0.50 | 0.693 |
| "river", was "hot" | 0.20 | 1.609 |
| "oven", unchanged | 0.80 | 0.223 |

The average loss is 2.526 ÷ 3 = **0.842**.

A model such as GPT gets a target at each of the first 127 places of the same text, about seven times as many. That is the price of masking: fewer exercises per text, but each with full context.

## In code
The first part is the real masking rule, applied to a text of 10 words with number ids, then to 10,000 such texts. Here each word has its own 15% chance, as in many libraries, so the number per text varies. The second part is a simulation without a neural network: it guesses a word after "red" by counting in a small text, first with the left side only, then with both sides.

```python
from collections import Counter

FIRST_WORD, VOCAB, MASK = 1000, 30522, 103   # lower ids are special: [CLS] 101, [SEP] 102
KINDS = ["mask", "random", "kept"]
seed = 5

def rnd(n):                                  # a small generator: 0 .. n-1
    global seed
    seed = seed * 48271 % 2147483647
    return seed % n

def corrupt(ids, count):
    seen, labels = list(ids), [-100] * len(ids)      # -100 means: no loss here
    for i, word in enumerate(ids):
        if word < FIRST_WORD or rnd(100) >= 15:
            continue
        labels[i] = word                     # the model is tested only here
        kind = max(0, rnd(10) - 7)           # 0..7 -> mask, 8 -> random, 9 -> kept
        if kind == 0:
            seen[i] = MASK
        elif kind == 1:
            seen[i] = FIRST_WORD + rnd(VOCAB - FIRST_WORD)
        count[kind] += 1
    return seen, labels

ids, count = [101, *range(2001, 2011), 102], [0, 0, 0]
seen, labels = corrupt(ids, count)
print("model sees:", *seen)
print("labels:", *labels)
for _ in range(9999):
    corrupt(ids, count)
print("of 100000 words:", *(f"{k} {n}" for k, n in zip(KINDS, count)))

words = ("the red apple falls . the red apple rots . the red apple shines . "
         "the red car stops . the old car stops . a red car stops .").split()
left, both = Counter(), Counter()
for a, b, c in zip(words, words[1:], words[2:]):
    left[b] += a == "red"
    both[b] += a == "red" and c == "stops"
print("red ___ (left side only):", max(left, key=left.get))
print("red ___ stops (both sides):", max(both, key=both.get))
```

```java
import java.util.*;

public class Main {
    static final int FIRST_WORD = 1000, VOCAB = 30522, MASK = 103;  // [CLS] 101, [SEP] 102
    static long seed = 5;

    static int rnd(int n) {                          // a small generator: 0 .. n-1
        seed = seed * 48271 % 2147483647;
        return (int) (seed % n);
    }

    static void corrupt(int[] seen, int[] labels, int[] count) {
        Arrays.fill(labels, -100);                   // -100 means: no loss here
        for (int i = 0; i < seen.length; i++) {
            if (seen[i] < FIRST_WORD || rnd(100) >= 15) continue;
            labels[i] = seen[i];                     // the model is tested only here
            int kind = Math.max(0, rnd(10) - 7);     // 0..7 -> mask, 8 -> random, 9 -> kept
            if (kind == 0) seen[i] = MASK;
            else if (kind == 1) seen[i] = FIRST_WORD + rnd(VOCAB - FIRST_WORD);
            count[kind]++;
        }
    }

    static void show(String name, int[] a) {
        var line = new StringBuilder(name);
        for (int x : a) line.append(' ').append(x);
        System.out.println(line);
    }

    static String best(Map<String, Integer> count) {
        return Collections.max(count.entrySet(), Map.Entry.comparingByValue()).getKey();
    }

    public static void main(String[] args) {
        int[] ids = {101, 2001, 2002, 2003, 2004, 2005, 2006, 2007, 2008, 2009, 2010, 102};
        int[] count = new int[3], seen = ids.clone(), labels = new int[ids.length];
        corrupt(seen, labels, count);
        show("model sees:", seen);
        show("labels:", labels);
        for (int n = 0; n < 9999; n++) corrupt(ids.clone(), labels, count);
        System.out.println("of 100000 words: mask " + count[0] + " random " + count[1]
                + " kept " + count[2]);

        String[] w = ("the red apple falls . the red apple rots . the red apple shines . "
                + "the red car stops . the old car stops . a red car stops .").split(" ");
        Map<String, Integer> left = new HashMap<>(), both = new HashMap<>();
        for (int i = 1; i + 1 < w.length; i++) {
            if (!w[i - 1].equals("red")) continue;
            left.merge(w[i], 1, Integer::sum);
            if (w[i + 1].equals("stops")) both.merge(w[i], 1, Integer::sum);
        }
        System.out.println("red ___ (left side only): " + best(left));
        System.out.println("red ___ stops (both sides): " + best(both));
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <map>
#include <sstream>
#include <string>
#include <vector>

constexpr int FIRST_WORD = 1000, VOCAB = 30522, MASK = 103;   // [CLS] 101, [SEP] 102
long long seed = 5;

int rnd(int n) {                                 // a small generator: 0 .. n-1
    seed = seed * 48271 % 2147483647;
    return static_cast<int>(seed % n);
}

std::vector<int> corrupt(std::vector<int>& seen, int (&count)[3]) {
    std::vector<int> labels(seen.size(), -100);  // -100 means: no loss here
    for (size_t i = 0; i < seen.size(); i++) {
        if (seen[i] < FIRST_WORD || rnd(100) >= 15) continue;
        labels[i] = seen[i];                     // the model is tested only here
        int kind = std::max(0, rnd(10) - 7);     // 0..7 -> mask, 8 -> random, 9 -> kept
        if (kind == 0) seen[i] = MASK;
        else if (kind == 1) seen[i] = FIRST_WORD + rnd(VOCAB - FIRST_WORD);
        count[kind]++;
    }
    return labels;
}

int main() {
    const std::vector<int> ids{101,  2001, 2002, 2003, 2004, 2005,
                               2006, 2007, 2008, 2009, 2010, 102};
    int count[3] = {};
    auto seen = ids;
    auto labels = corrupt(seen, count);
    std::cout << "model sees:";
    for (int x : seen) std::cout << ' ' << x;
    std::cout << "\nlabels:";
    for (int x : labels) std::cout << ' ' << x;
    for (int n = 0; n < 9999; n++) { auto copy = ids; corrupt(copy, count); }
    std::cout << "\nof 100000 words: mask " << count[0] << " random " << count[1]
              << " kept " << count[2] << '\n';

    std::istringstream text("the red apple falls . the red apple rots . the red apple shines . "
                            "the red car stops . the old car stops . a red car stops .");
    std::map<std::string, int> left, both;
    for (std::string a, b, c; text >> c; a = b, b = c)
        if (a == "red") { left[b]++; both[b] += c == "stops"; }
    auto best = [](auto& m) {
        return std::ranges::max_element(m, {}, [](auto& e) { return e.second; })->first;
    };
    std::cout << "red ___ (left side only): " << best(left)
              << "\nred ___ stops (both sides): " << best(both) << '\n';
}
```

```go
package main

import (
	"fmt"
	"strings"
)

const firstWord, vocab, mask = 1000, 30522, 103 // lower ids are special: [CLS] 101, [SEP] 102
var seed = 5

func rnd(n int) int { // a small generator: 0 .. n-1
	seed = seed * 48271 % 2147483647
	return seed % n
}

func corrupt(ids [12]int, count *[3]int) (seen, labels [12]int) { // ids is a copy
	for i, word := range ids {
		labels[i] = -100 // means: no loss here
		if word < firstWord || rnd(100) >= 15 {
			continue
		}
		labels[i] = word          // the model is tested only here
		kind := max(0, rnd(10)-7) // 0..7 -> mask, 8 -> random, 9 -> kept
		if kind == 0 {
			ids[i] = mask
		} else if kind == 1 {
			ids[i] = firstWord + rnd(vocab-firstWord)
		}
		count[kind]++
	}
	return ids, labels
}

func best(count map[string]int) (word string) { // no ties here, so the map order is harmless
	for w, n := range count {
		if n > count[word] { // a missing key counts as 0
			word = w
		}
	}
	return word
}

func main() {
	ids := [12]int{101, 2001, 2002, 2003, 2004, 2005, 2006, 2007, 2008, 2009, 2010, 102}
	var count [3]int
	seen, labels := corrupt(ids, &count)
	fmt.Println("model sees:", strings.Trim(fmt.Sprint(seen), "[]"))
	fmt.Println("labels:", strings.Trim(fmt.Sprint(labels), "[]"))
	for range 9999 {
		corrupt(ids, &count)
	}
	fmt.Println("of 100000 words: mask", count[0], "random", count[1], "kept", count[2])

	w := strings.Fields(`the red apple falls . the red apple rots . the red apple shines .
		the red car stops . the old car stops . a red car stops .`)
	left, both := map[string]int{}, map[string]int{}
	for i, word := range w[:len(w)-2] {
		if word == "red" {
			left[w[i+1]]++
			if w[i+2] == "stops" {
				both[w[i+1]]++
			}
		}
	}
	fmt.Println("red ___ (left side only):", best(left))
	fmt.Println("red ___ stops (both sides):", best(both))
}
```

```js
const FIRST_WORD = 1000, VOCAB = 30522, MASK = 103;   // lower ids: [CLS] 101, [SEP] 102
let seed = 5;

function rnd(n) {                            // a small generator: 0 .. n-1
  seed = seed * 48271 % 2147483647;
  return seed % n;
}

function corrupt(ids, count) {
  const seen = [...ids], labels = ids.map(() => -100);   // -100 means: no loss here
  ids.forEach((word, i) => {
    if (word < FIRST_WORD || rnd(100) >= 15) return;
    labels[i] = word;                        // the model is tested only here
    const kind = Math.max(0, rnd(10) - 7);   // 0..7 -> mask, 8 -> random, 9 -> kept
    if (kind === 0) seen[i] = MASK;
    else if (kind === 1) seen[i] = FIRST_WORD + rnd(VOCAB - FIRST_WORD);
    count[kind]++;
  });
  return [seen, labels];
}

const ids = [101, 2001, 2002, 2003, 2004, 2005, 2006, 2007, 2008, 2009, 2010, 102];
const count = [0, 0, 0];
const [seen, labels] = corrupt(ids, count);
console.log('model sees:', ...seen);
console.log('labels:', ...labels);
for (let n = 0; n < 9999; n++) corrupt(ids, count);
console.log(`of 100000 words: mask ${count[0]} random ${count[1]} kept ${count[2]}`);

const w = ('the red apple falls . the red apple rots . the red apple shines . ' +
  'the red car stops . the old car stops . a red car stops .').split(' ');
const left = {}, both = {};
w.forEach((word, i) => {
  if (w[i - 1] !== 'red') return;
  left[word] = (left[word] ?? 0) + 1;
  if (w[i + 1] === 'stops') both[word] = (both[word] ?? 0) + 1;
});
const best = o => Object.keys(o).reduce((a, b) => (o[b] > o[a] ? b : a));
console.log('red ___ (left side only):', best(left));
console.log('red ___ stops (both sides):', best(both));
```

```output
model sees: 101 2001 2002 2003 2004 2005 2006 16970 103 2009 2010 102
labels: -100 -100 -100 -100 -100 -100 -100 2007 2008 -100 -100 -100
of 100000 words: mask 11851 random 1500 kept 1457
red ___ (left side only): apple
red ___ stops (both sides): car
```

**What differs between the languages.** The masking must never change the original text, because the labels come from it. Go copies an array parameter. C++ copies a vector too, unless the parameter is a reference, as it is here. In Python, Java and JavaScript the function always works on the list of the caller, so the program must copy it. About 14.8% of the words were chosen, close to the planned 15%, and 80% of these became a mask.

## What goes wrong
- **Loss at all places.** Someone forgets to set the label of the unchosen places to "ignore" (−100 in PyTorch). The model then earns a very low loss by copying the visible words, and learns almost nothing. A masked loss that is near zero after minutes is a warning sign.
- **The mask is fixed once.** If the hidden places are chosen while the data is prepared, every round over the data shows the same gaps. Choose them anew each time a text is loaded. RoBERTa did this and found it equal or slightly better.
- **Using raw BERT for similarity search.** Two sentence vectors from a model that was only pre-trained often look similar although the meanings differ. Take a model that was trained for sentence comparison, see [[embedding]].
- **The wrong tokenizer.** Ids from another vocabulary are valid numbers, so there is no error, only bad results. Always load the model and its [[tokenization]] together.

| Choose | When |
|---|---|
| BERT-like encoder | The output is a label, a score or a vector, and the volume is high |
| GPT-like decoder | The output is text, or the task changes often |

## One level deeper
**Pieces of words leak the answer.** A rare word is cut into pieces, for example the name Philammon into `phil`, `##am` and `##mon`. If only the middle piece is hidden, the other two make the exercise easy. *Whole word masking* hides all pieces of a word together. With the same amount of masking, Google's large uncased model improved from 91.0 to 92.8 F1 on the question answering test SQuAD 1.1.

**The numbers are choices, not laws.** 15% balances two needs: many exercises per text, and enough context for each. A study from 2022 (Wettig and others) found that a large model did better with 40%. At that rate, plain `[MASK]` for all chosen tokens beat the 80/10/10 rule on most tests, because fine-tuning gets the model used to normal text anyway.

**Use every token.** ELECTRA changes the task. A small model replaces some words, and the main model decides for *each* token: original or replaced? Every place gives a signal, so the training needs less computing for the same quality.

**The gaps are guessed independently.** In "she flew to [MASK] [MASK]", BERT predicts both words at once, each without knowing the other choice. It could combine "New" with "Francisco". This is one reason why BERT is no good writer. A decoder chooses one word and then uses it for the next.

**The training itself is ordinary.** Only the data and the mask differ from a GPT-like model. The rest is the usual [[training-loop]].

## Check yourself
? Why can BERT look at both sides, while GPT cannot?
! BERT predicts words that were removed from the input, so looking everywhere does not reveal them. GPT predicts the next word at every place. If it could look to the right, it would read the answer.

? Why are 10% of the chosen tokens left unchanged?
! The model does not know which visible words are tested. So it must also build a good vector for a word that looks normal. In real use, all words look normal.

? A text has 200 tokens. How many get a loss in BERT, and how many in GPT?
! BERT: 15%, so 30. But the original program also has an upper limit per text, 20 by default. Unless you raise it, only 20 places are chosen. GPT: 199, because each token except the last one has a next token as target.

? Your masked training reaches a loss of 0.01 after ten minutes. What do you check first?
! Whether the answer is visible: labels at all places and not only at the chosen ones, or the original ids given to the model in place of the changed ones.

? You need to sort 5 million short messages per day into 12 groups. Why is a fine-tuned encoder a good choice?
! It needs one pass per message and gives a score for each group directly. It is small and runs in large batches. Some thousand labelled messages are enough to start.
