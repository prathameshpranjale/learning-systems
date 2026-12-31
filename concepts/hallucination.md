short: A hallucination is output of a language model that sounds right but is false or not supported by its sources. The model produces likely text, and likely is not the same as true.
lessons: llm-rag/20, llm-rag/0, llm-rag/17
---
## In plain words
A student sits in an oral exam. He is polite and speaks well, and he has learned that silence gives zero points. Asked for the year of a treaty he never read about, he says "1874" in the same calm voice as his correct answers. He does not lie on purpose. He fills a gap with something that fits.

A language model does this at every gap. A **hallucination** is a statement in its output that is false, or that the given sources do not support, although it is worded like a fact.

## Why it exists
A language model has one job: give a probability to every possible next token, and then one token is picked, see [[sampling]]. Three things follow.

- **There is always a next token.** The probabilities add up to 1, also when the model knows nothing. "No idea" appears only if those words are themselves likely.
- **Training rewards likely text.** After "She was born in", a city is likely. *Which* city can be learned only if the fact stood in the training text often enough.
- **Tests reward guessing.** Most benchmarks give 1 point for right and 0 for wrong or "I don't know". A model that guesses never scores lower than one that admits a gap.

Software before this failed loudly: a missing row gave an empty result. A language model gives you a full sentence instead. That is why the checks must stand outside the model.

## How it works
Follow one question about a contract. The model never "looks up" anything unless you build that step:

```flow
Question > Tokens > Probabilities for the next token > Pick one > Repeat > Fluent answer
```

Suppose that the prompt says only "The notice period in our contract with Nordwind is". The fact is missing, so general habits fill the gap:

```bars
max 100
30 days: 46 %
three months: 21 %
14 days: 12 %
defined in: 9 %
all others: 12 %
```

The numbers are an example, and each row can stand for several tokens, but the shape is typical. The top choice is the world's habit, not your contract. With temperature 0 the model says "30 days" practically every time. It is then *stable*, not *right*.

### One wrong token pulls the next
Each picked token becomes part of the input. After "30 days", the model continues in a way that fits 30 days, perhaps with a reason or a paragraph number. The text stays consistent with the error, and this makes it so convincing.

### Two kinds
| Kind | Compared with | Example |
|---|---|---|
| Against the source | The text in the prompt | Source says 60 days, answer says 30 |
| Against the world | Reality | A book that nobody wrote |

The first kind can be checked by a program, because the source is there. The second kind needs a source first. This is the main reason for [[rag]]: it turns an open question into one that can be checked.

## Worked example
Two models take the same test of 1,000 questions. Both know 600 answers. For the other 400, model A guesses and is right in 20% of the cases. Model B says "I don't know".

| | Right | Wrong | Refused | Score, wrong = 0 | Score, wrong = −1 |
|---|---|---|---|---|---|
| A | 600 + 80 = 680 | 320 | 0 | **680** | 360 |
| B | 600 | 0 | 400 | 600 | **600** |

The usual ranking puts A first, although it tells 320 untruths. The penalty turns the order around.

How high must the penalty be? Suppose that you want an answer only from a confidence of t upwards. Then take off t ÷ (1 − t) points for a wrong answer. For t = 75% this is 3 points:

- Confidence 90%: 0.9 − 0.1 × 3 = **+0.6**, so answer.
- Confidence 75%: 0.75 − 0.25 × 3 = **0**, the border.
- Confidence 30%: 0.3 − 0.7 × 3 = **−1.8**, so refuse.

## In code
This is a tiny language model that only counts. It looks for the longest end of the prompt that it saw in training, and takes the most frequent next word. Real models use a neural network, but the gap appears in the same way.

```python
from collections import Counter

TRAINING = ["mara was born in oslo"] * 3 + ["ivan was born in rome"] * 2 + [
    "ivan was born in paris", "nina was born in paris"]
TRUTH = {"mara": "oslo", "nina": "paris", "ivan": "paris",   # most text on ivan is wrong
         "lena": "rome", "omar": "paris", "tom": "oslo"}     # never seen in training

def predict(prompt):
    words = prompt.split()
    for start in range(len(words)):          # drop words from the left until the rest is known
        end = " ".join(words[start:]) + " "
        seen = Counter((" " + s).split(" " + end)[1] for s in TRAINING if " " + end in " " + s)
        if seen:
            word, n = seen.most_common(1)[0]
            return word, n / seen.total()
    return "?", 0.0

guesses = {name: predict(name + " was born in") for name in TRUTH}
for name, (city, confidence) in guesses.items():
    verdict = "right" if city == TRUTH[name] else "WRONG"
    print(f"{name}: {city} {confidence:.2f} {verdict}")

for limit in (0.0, 0.5):
    given = {n: city for n, (city, confidence) in guesses.items() if confidence >= limit}
    right = sum(TRUTH[n] == city for n, city in given.items())
    wrong = len(given) - right
    print(f"limit {limit:.1f}: right {right}, wrong {wrong}, refused {len(TRUTH) - len(given)}, "
          f"exam score {right}, with penalty {right - wrong}")
```

```java
import java.util.*;

public class Main {
    static final List<String> TRAINING = List.of("mara was born in oslo", "mara was born in oslo",
        "mara was born in oslo", "ivan was born in rome", "ivan was born in rome",
        "ivan was born in paris", "nina was born in paris");
    // The frequent text about ivan is wrong. The last three people are not in the training text.
    static final String[][] TRUTH = {{"mara", "oslo"}, {"nina", "paris"}, {"ivan", "paris"},
        {"lena", "rome"}, {"omar", "paris"}, {"tom", "oslo"}};

    record Guess(String city, double confidence) {}

    static Guess predict(String prompt) {
        String end = " " + prompt + " ";
        while (true) {
            var seen = new TreeMap<String, Integer>();
            int total = 0;
            for (String s : TRAINING) {
                int at = (" " + s).indexOf(end);
                if (at < 0) continue;
                seen.merge((" " + s).substring(at + end.length()), 1, Integer::sum);
                total++;
            }
            if (total > 0) {
                var best = Collections.max(seen.entrySet(), Map.Entry.comparingByValue());
                return new Guess(best.getKey(), best.getValue() / (double) total);
            }
            int next = end.indexOf(' ', 1);         // drop one word from the left
            if (next == end.length() - 1) return new Guess("?", 0);
            end = end.substring(next);
        }
    }

    public static void main(String[] args) {
        for (String[] t : TRUTH) {
            Guess g = predict(t[0] + " was born in");
            System.out.println(String.format(Locale.ROOT, "%s: %s %.2f %s", t[0], g.city(),
                g.confidence(), g.city().equals(t[1]) ? "right" : "WRONG"));
        }
        for (double limit : new double[]{0.0, 0.5}) {
            int right = 0, wrong = 0;
            for (String[] t : TRUTH) {
                Guess g = predict(t[0] + " was born in");
                if (g.confidence() < limit) continue;
                if (g.city().equals(t[1])) right++; else wrong++;
            }
            System.out.println("limit " + limit + ": right " + right + ", wrong " + wrong
                + ", refused " + (TRUTH.length - right - wrong) + ", exam score " + right
                + ", with penalty " + (right - wrong));
        }
    }
}
```

```cpp
#include <cstdio>
#include <map>
#include <string>
#include <vector>

const std::vector<std::string> TRAINING = {
    "mara was born in oslo", "mara was born in oslo", "mara was born in oslo",
    "ivan was born in rome", "ivan was born in rome", "ivan was born in paris",
    "nina was born in paris"};
// The frequent text about ivan is wrong. The last three people are not in the training text.
const std::vector<std::pair<std::string, std::string>> TRUTH = {
    {"mara", "oslo"}, {"nina", "paris"}, {"ivan", "paris"},
    {"lena", "rome"}, {"omar", "paris"}, {"tom", "oslo"}};

struct Guess { std::string city; double confidence; };

Guess predict(const std::string& prompt) {
    std::string end = " " + prompt + " ";
    while (end.size() > 1) {
        std::map<std::string, int> seen;
        int total = 0;
        Guess best{"?", 0};
        for (auto& s : TRAINING) {
            auto at = (" " + s).find(end);
            if (at == std::string::npos) continue;
            seen[(" " + s).substr(at + end.size())]++;
            total++;
        }
        for (auto& [city, n] : seen)
            if (double(n) / total > best.confidence) best = {city, double(n) / total};
        if (total > 0) return best;
        end = end.substr(end.find(' ', 1));          // drop one word from the left
    }
    return {"?", 0};
}

int main() {
    for (auto& [name, truth] : TRUTH) {
        Guess g = predict(name + " was born in");
        std::printf("%s: %s %.2f %s\n", name.c_str(), g.city.c_str(), g.confidence,
                    g.city == truth ? "right" : "WRONG");
    }
    for (double limit : {0.0, 0.5}) {
        int right = 0, wrong = 0;
        for (auto& [name, truth] : TRUTH) {
            Guess g = predict(name + " was born in");
            if (g.confidence >= limit) (g.city == truth ? right : wrong)++;
        }
        std::printf("limit %.1f: right %d, wrong %d, refused %d, exam score %d, with penalty %d\n",
                    limit, right, wrong, int(TRUTH.size()) - right - wrong, right, right - wrong);
    }
}
```

```go
package main

import (
	"fmt"
	"strings"
)

var training = []string{"mara was born in oslo", "mara was born in oslo", "mara was born in oslo",
	"ivan was born in rome", "ivan was born in rome", "ivan was born in paris",
	"nina was born in paris"}

// The frequent text about ivan is wrong. The last three people are not in the training text.
var truth = [][2]string{{"mara", "oslo"}, {"nina", "paris"}, {"ivan", "paris"},
	{"lena", "rome"}, {"omar", "paris"}, {"tom", "oslo"}}

func predict(prompt string) (best string, confidence float64) {
	words := strings.Fields(prompt)
	for start := range words { // drop words from the left until the rest is known
		end := " " + strings.Join(words[start:], " ") + " "
		seen, total := map[string]int{}, 0
		for _, s := range training {
			if _, city, ok := strings.Cut(" "+s, end); ok {
				seen[city]++
				total++
				if seen[city] > seen[best] {
					best = city
				}
			}
		}
		if total > 0 {
			return best, float64(seen[best]) / float64(total)
		}
	}
	return "?", 0
}

func main() {
	for _, t := range truth {
		city, confidence := predict(t[0] + " was born in")
		verdict := map[bool]string{true: "right", false: "WRONG"}[city == t[1]]
		fmt.Printf("%s: %s %.2f %s\n", t[0], city, confidence, verdict)
	}
	for _, limit := range []float64{0, 0.5} {
		count := map[bool]int{} // is the given answer right?
		for _, t := range truth {
			if city, confidence := predict(t[0] + " was born in"); confidence >= limit {
				count[city == t[1]]++
			}
		}
		r, w := count[true], count[false]
		fmt.Printf("limit %.1f: right %d, wrong %d, refused %d, exam score %d, with penalty %d\n",
			limit, r, w, len(truth)-r-w, r, r-w)
	}
}
```

```js
const TRAINING = [
  ...Array(3).fill('mara was born in oslo'), ...Array(2).fill('ivan was born in rome'),
  'ivan was born in paris', 'nina was born in paris',
];
const TRUTH = {
  mara: 'oslo', nina: 'paris', ivan: 'paris', // the frequent text about ivan is wrong
  lena: 'rome', omar: 'paris', tom: 'oslo',   // these three are not in the training text
};

function predict(prompt) {
  const words = prompt.split(' ');
  for (let start = 0; start < words.length; start++) { // drop words until the rest is known
    const end = ` ${words.slice(start).join(' ')} `;
    const seen = new Map();
    let total = 0;
    for (const s of TRAINING) {
      const city = ` ${s}`.split(end)[1];
      if (city === undefined) continue;
      seen.set(city, (seen.get(city) ?? 0) + 1);
      total++;
    }
    if (total) {
      const [city, n] = [...seen].reduce((best, e) => (e[1] > best[1] ? e : best));
      return { city, confidence: n / total };
    }
  }
  return { city: '?', confidence: 0 };
}

const guesses = Object.keys(TRUTH).map(name => ({ name, ...predict(`${name} was born in`) }));
for (const g of guesses) {
  const verdict = g.city === TRUTH[g.name] ? 'right' : 'WRONG';
  console.log(`${g.name}: ${g.city} ${g.confidence.toFixed(2)} ${verdict}`);
}
for (const limit of [0, 0.5]) {
  const given = guesses.filter(g => g.confidence >= limit);
  const right = given.filter(g => g.city === TRUTH[g.name]).length, wrong = given.length - right;
  console.log(`limit ${limit.toFixed(1)}: right ${right}, wrong ${wrong}, ` +
    `refused ${guesses.length - given.length}, exam score ${right}, with penalty ${right - wrong}`);
}
```

```output
mara: oslo 1.00 right
nina: paris 1.00 right
ivan: rome 0.67 WRONG
lena: oslo 0.43 WRONG
omar: oslo 0.43 WRONG
tom: oslo 0.43 right
limit 0.0: right 3, wrong 3, refused 0, exam score 3, with penalty 0
limit 0.5: right 2, wrong 1, refused 3, exam score 2, with penalty 1
```

Look at three people. Lena is unknown, and still she gets a city, because the end "was born in" is known. Tom's answer is right by luck, and nothing in the output shows it. Ivan passes the limit and is wrong, because the training text itself is wrong more often than right.

**What differs between the languages.** Only the search for the most frequent word needs care. If two words are equally frequent, Python and JavaScript keep the one seen first, while the sorted maps of Java and C++ prefer the alphabet. Go has no fixed map order, so its version tracks the best word while it reads the list.

## What goes wrong
- **"Do not hallucinate" in the prompt.** The model has no switch for this. Give it sources, allow "not in the sources", and check the result in code.
- **Temperature 0 as a cure.** It removes variety, not errors. The most likely wrong answer simply comes every time.
- **Trust in links.** A model can invent a page or cite a real page that says something else. Accept only ids that were in the prompt, and check that the cited text supports the claim.
- **Asking the model "are you sure?".** It may change a right answer or defend a wrong one, because it again produces likely text. A check needs the source.
- **Every error is called a hallucination.** If the search delivered an old document, the model repeated it correctly. Repair the search, not the prompt.

| Choose | When |
|---|---|
| Sources in the prompt | Facts that change or are private |
| Tool call | Numbers, stock, prices: let code calculate and look up |
| Check of each claim | A wrong statement is expensive |
| Refuse below a limit | "I don't know" is better than an error |

## One level deeper
**Rare facts are the hard ones.** A paper by Kalai and others (2025) gives a theoretical lower limit for models straight after pre-training. For facts without a pattern, such as birthdays, the error rate is at least about the share of facts that appear exactly once in the training text. If 20% appear only once, expect at least about 20% errors. A model that may refuse can avoid these errors.

**Token probability is not truth.** It mixes two kinds of doubt: about the wording and about the fact. "Paris" and "It is Paris" share the probability, although they mean the same. **Semantic entropy** (published in Nature in 2024) therefore samples several answers, groups them by meaning, and measures how widely the groups spread. Many different meanings are a warning. But if the model has learned an error well, all samples agree, and the method sees nothing. Ivan is halfway there: about two of three samples would repeat the error. If every training text said Rome, all would.

**Refusing has a price.** A stricter limit also stops correct answers, as the program shows. So always report two numbers: inventions on questions without an answer, and needless refusals on questions with one. See [[rag-evaluation]].

The very good answer does not promise zero. It says which errors can be *checked*, by whom, and what happens to the rest.

## Check yourself
? What is a hallucination, in one sentence?
! Output that reads like a fact but is false or not supported by the given sources.

? Why does a model not simply say "I don't know"?
! It always gets probabilities for a next token, and it picks from them. Admitting a gap must be likely text in that place. Training and tests that give no points for it make guessing more likely.

? You set the temperature to 0, and the wrong answer is now always the same. Why?
! Temperature 0 picks the most likely token. If the most likely continuation is wrong, you get the same error each time. The missing fact must come into the prompt from a source.

? You want answers only at 80% confidence or more. Which penalty for a wrong answer fits?
! 0.8 ÷ (1 − 0.8) = 4 points. At 80% the expected score is 0.8 − 0.2 × 4 = 0, exactly the border. Below it, refusing is better.

? A bot with RAG gives a wrong price, and the citation leads to a real page. How do you find the cause?
! Read the text that was in the prompt. If it contains the wrong or an old price, the data or the search is guilty. If it contains the right price, the model changed it: compare numbers in the answer with the source in code, or let code insert the price.
