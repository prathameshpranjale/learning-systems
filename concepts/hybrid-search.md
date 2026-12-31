short: Hybrid search asks a keyword index (BM25) and a vector index the same question and merges both result lists. A reranker then reads the best candidates carefully and sorts them.
lessons: llm-rag/19, llm-rag/9, llm-rag/3, llm-rag/21
---
## In plain words
A large library has two librarians. One librarian knows every word on every page. He finds "E1042" at once, but he does not know that "car" and "vehicle" mean the same. A second librarian knows what each book is about, but she mixes up similar numbers. You ask both. Then a careful expert reads the 50 books on the table and picks the best five.

**Hybrid search** combines a keyword score, usually **BM25**, with a meaning score from vectors. **Reranking** is the last step, in which a slower and more exact model sorts the few candidates that are left.

## Why it exists
Each search is blind in its own way.

- **Keyword search** needs shared words. "The washer does not drain" and "water stays in the drum" have no important word in common, so it finds nothing.
- **[[vector-search|Vector search]]** compares [[embedding|embeddings]], lists of numbers that stand for meaning. Two error codes that differ in one digit look like almost the same meaning. New product names also have weak vectors, because the model hardly saw them in training.

Users type both kinds of question, often in one line. The two searches make *different* mistakes, and that is why a merge helps.

## How it works
```graph
node Question 0 1 user
node BM25 1 0 store
node Vectors 1 2 store
node Merge 2 1
node Reranker 3 1
node Model 4 1
Question -> BM25: words
Question -> Vectors: meaning
BM25 -> Merge: top 50
Vectors -> Merge: top 50
Merge -> Reranker: top 50
Reranker -> Model: top 5
```

### Step 1: BM25
An [[inverted-index]] holds, for each word, the list of chunks that contain it. For each word of the question, BM25 adds points to the chunks in its list. The points are `idf × tf part`:

- **idf**, the rarity: ln(1 + (N − n + 0.5) ÷ (n + 0.5)). N is the number of chunks, n the number that contain the word. Rare words count more.
- **tf part**: f × 2.2 ÷ (f + 1.2 × (0.25 + 0.75 × length ÷ average length)). Here f says how often the word stands in the chunk. The usual settings k1 = 1.2 and b = 0.75 are already filled in. More repeats help less and less, and long chunks lose some points.

### Step 2: vectors
The question becomes a vector, and the index returns the closest chunks.

### Step 3: merge
A BM25 score can be 1.4 or 38. A cosine is at most 1. Adding them makes no sense. **Reciprocal rank fusion** (RRF) ignores the scores and uses only the place: each list gives a chunk 1 ÷ (60 + place), and the points are added.

### Step 4: rerank
A **cross-encoder** reads the question and one chunk together and returns one number for the pair. It can see that "not covered by the warranty" answers another question than "covered". It must run once per pair, so nothing can be calculated in advance. That is why it gets 50 candidates and not 10 million. An embedding is cheaper but coarser: it had to press the chunk into one vector before anybody knew the question.

## Worked example
A washing machine manual has five chunks. The question is "E1042 water stays inside".

| Chunk | Text | Words |
|---|---|---|
| A | error E1042 means the filter is blocked | 7 |
| B | error E1024 means the door is open | 7 |
| C | clean the filter when water does not drain | 8 |
| D | the machine leaves water in the drum | 7 |
| E | how to order a new door | 6 |

The average length is 35 ÷ 5 = 7. "E1042" is in one chunk: ln(1 + 4.5 ÷ 1.5) = ln 4 = 1.39. "water" is in two: ln(1 + 3.5 ÷ 2.5) = ln 2.4 = 0.88. "stays" and "inside" are in none.

- A and D have the average length and the word once, so the tf part is 1. A gets **1.39**, D gets **0.88**.
- C is longer: 2.2 ÷ (1 + 1.2 × 1.107) = 0.945. It gets **0.83**.

Suppose that the vector search returns the order D, C, A, B, E. Now merge:

| Chunk | BM25 place | Vector place | RRF |
|---|---|---|---|
| D | 2 | 1 | 1/62 + 1/61 = **0.0325** |
| A | 1 | 3 | 1/61 + 1/63 = 0.0323 |
| C | 3 | 2 | 1/63 + 1/62 = 0.0320 |
| B | none | 4 | 1/64 = 0.0156 |
| E | none | 5 | 1/65 = 0.0154 |

The three useful chunks are far ahead of the other two. But the user typed an exact code, and the chunk with this code is only second. RRF knows that A was first, not that it was first *by far*. So add a rule: chunks with a code from the question go first.

## In code
The program repeats the example. The BM25 part is real. The vectors are made by hand with three numbers (blockage, water, door), because a real model would not fit here.

```python
import math

DOCS = {"A": "error e1042 means the filter is blocked",
        "B": "error e1024 means the door is open",
        "C": "clean the filter when water does not drain",
        "D": "the machine leaves water in the drum", "E": "how to order a new door"}
VECTORS = {"A": (3, 1, 0), "B": (1, 0, 3), "C": (2, 2, 0), "D": (0, 3, 0), "E": (1, 0, 9)}
QUESTION, Q_VECTOR = "e1042 water stays inside".split(), (1, 3, 0)

words = {d: text.split() for d, text in DOCS.items()}
average = sum(map(len, words.values())) / len(words)

def bm25(doc):
    score = 0.0
    for w in QUESTION:
        n = sum(w in ws for ws in words.values())
        f = words[doc].count(w)
        idf = math.log(1 + (len(words) - n + 0.5) / (n + 0.5))
        score += idf * f * 2.2 / (f + 1.2 * (0.25 + 0.75 * len(words[doc]) / average))
    return score

def cosine(a, b):
    dot = sum(x * y for x, y in zip(a, b))
    return dot / math.sqrt(sum(x * x for x in a) * sum(y * y for y in b))

def ranked(scores):                       # best first, the name decides a tie
    return sorted(scores, key=lambda d: (-scores[d], d))

def show(name, scores, digits):
    print(name, *(f"{d}={scores[d]:.{digits}f}" for d in ranked(scores)))

keyword = {d: s for d in DOCS if (s := bm25(d)) > 0}    # no shared word: not a result
vector = {d: cosine(Q_VECTOR, VECTORS[d]) for d in DOCS}
merged = dict.fromkeys(DOCS, 0.0)
for result in (keyword, vector):
    for place, d in enumerate(ranked(result), 1):
        merged[d] += 1 / (60 + place)
show("bm25  ", keyword, 2)
show("vector", vector, 2)
show("rrf   ", merged, 4)
codes = [w for w in QUESTION if any(c.isdigit() for c in w)]
for d in merged:                          # an exact code beats every fused score
    merged[d] += any(c in words[d] for c in codes)
print("code rule:", *ranked(merged))
```

```java
import java.util.*;

public class Main {
    static final Map<String, List<String>> DOCS = new TreeMap<>(Map.of(
        "A", List.of("error e1042 means the filter is blocked".split(" ")),
        "B", List.of("error e1024 means the door is open".split(" ")),
        "C", List.of("clean the filter when water does not drain".split(" ")),
        "D", List.of("the machine leaves water in the drum".split(" ")),
        "E", List.of("how to order a new door".split(" "))));
    static final Map<String, int[]> VECTORS = Map.of("A", new int[]{3, 1, 0},
        "B", new int[]{1, 0, 3}, "C", new int[]{2, 2, 0}, "D", new int[]{0, 3, 0},
        "E", new int[]{1, 0, 9});
    static final List<String> QUESTION = List.of("e1042 water stays inside".split(" "));

    static double bm25(List<String> doc) {
        double score = 0, average = DOCS.values().stream().mapToInt(List::size).average().orElse(1);
        for (String w : QUESTION) {
            long n = DOCS.values().stream().filter(d -> d.contains(w)).count();
            int f = Collections.frequency(doc, w);
            double idf = Math.log(1 + (DOCS.size() - n + 0.5) / (n + 0.5));
            score += idf * f * 2.2 / (f + 1.2 * (0.25 + 0.75 * doc.size() / average));
        }
        return score;
    }
    static int dot(int[] a, int[] b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

    static List<String> ranked(Map<String, Double> s) {   // best first, the name decides a tie
        return s.keySet().stream().sorted(Comparator.<String>comparingDouble(d -> -s.get(d))
            .thenComparing(d -> d)).toList();
    }
    static void show(String name, Map<String, Double> s, int digits) {
        for (String d : ranked(s))
            name += String.format(Locale.ROOT, " %s=%." + digits + "f", d, s.get(d));
        System.out.println(name);
    }
    public static void main(String[] args) {
        Map<String, Double> keyword = new HashMap<>(), vector = new HashMap<>();
        Map<String, Double> merged = new HashMap<>();
        int[] q = {1, 3, 0};
        DOCS.forEach((d, text) -> {
            if (bm25(text) > 0) keyword.put(d, bm25(text));   // no shared word: not a result
            int[] v = VECTORS.get(d);
            vector.put(d, dot(q, v) / Math.sqrt(dot(q, q) * dot(v, v)));
        });
        for (var result : List.of(ranked(keyword), ranked(vector)))
            for (int i = 0; i < result.size(); i++)
                merged.merge(result.get(i), 1.0 / (61 + i), Double::sum);
        show("bm25  ", keyword, 2);
        show("vector", vector, 2);
        show("rrf   ", merged, 4);
        for (String w : QUESTION) if (w.matches(".*\\d.*"))   // exact code first
            merged.replaceAll((d, s) -> DOCS.get(d).contains(w) ? s + 1 : s);
        System.out.println("code rule: " + String.join(" ", ranked(merged)));
    }
}
```

```cpp
#include <algorithm>
#include <cmath>
#include <iomanip>
#include <iostream>
#include <string>
#include <vector>
using Words = std::vector<std::string>;
struct Doc { char name; Words words; std::vector<double> v; double bm25 = 0, cosine = 0, rrf = 0; };

double dot(const std::vector<double>& a, const std::vector<double>& b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
void rank_by(std::vector<Doc>& docs, double Doc::*score) {   // best first, the name decides a tie
    std::ranges::sort(docs, [=](const Doc& a, const Doc& b) {
        return a.*score != b.*score ? a.*score > b.*score : a.name < b.name; });
}
void show(const std::string& name, std::vector<Doc>& docs, double Doc::*score, int digits) {
    rank_by(docs, score);
    std::cout << name << std::fixed << std::setprecision(digits);
    for (auto& d : docs) if (d.*score > 0)
        std::cout << " " << d.name << "=" << d.*score;
    std::cout << "\n";
}
int main() {
    std::vector<Doc> docs = {
        {'A', {"error", "e1042", "means", "the", "filter", "is", "blocked"}, {3, 1, 0}},
        {'B', {"error", "e1024", "means", "the", "door", "is", "open"}, {1, 0, 3}},
        {'C', {"clean", "the", "filter", "when", "water", "does", "not", "drain"}, {2, 2, 0}},
        {'D', {"the", "machine", "leaves", "water", "in", "the", "drum"}, {0, 3, 0}},
        {'E', {"how", "to", "order", "a", "new", "door"}, {1, 0, 9}}};
    const Words question = {"e1042", "water", "stays", "inside"};
    const std::vector<double> q = {1, 3, 0};
    double N = double(docs.size()), average = 0;
    for (auto& d : docs) average += double(d.words.size()) / N;
    for (auto& w : question) {
        auto f = [&](const Doc& d) { return double(std::ranges::count(d.words, w)); };
        double n = double(std::ranges::count_if(docs, [&](auto& d) { return f(d) > 0; }));
        for (auto& d : docs)
            d.bm25 += std::log(1 + (N - n + 0.5) / (n + 0.5)) * f(d) * 2.2
                / (f(d) + 1.2 * (0.25 + 0.75 * double(d.words.size()) / average));
    }
    for (auto& d : docs) d.cosine = dot(q, d.v) / std::sqrt(dot(q, q) * dot(d.v, d.v));
    show("bm25  ", docs, &Doc::bm25, 2);          // sorts the documents as well
    for (int i = 0; i < 5; i++) if (docs[i].bm25 > 0) docs[i].rrf += 1.0 / (61 + i);
    show("vector", docs, &Doc::cosine, 2);
    for (int i = 0; i < 5; i++) docs[i].rrf += 1.0 / (61 + i);
    show("rrf   ", docs, &Doc::rrf, 4);
    for (auto& w : question) if (w.find_first_of("0123456789") != std::string::npos)   // a code
        for (auto& d : docs) d.rrf += double(std::ranges::count(d.words, w));   // beats every score
    rank_by(docs, &Doc::rrf);
    std::cout << "code rule:";
    for (auto& d : docs) std::cout << " " << d.name;
    std::cout << "\n";
}
```

```go
package main

import (
	"cmp"
	"fmt"
	"maps"
	"math"
	"slices"
	"strings"
)

type scores map[string]float64

var docs = map[string]string{"A": "error e1042 means the filter is blocked",
	"B": "error e1024 means the door is open", "C": "clean the filter when water does not drain",
	"D": "the machine leaves water in the drum", "E": "how to order a new door"}
var vectors = map[string][]float64{
	"A": {3, 1, 0}, "B": {1, 0, 3}, "C": {2, 2, 0}, "D": {0, 3, 0}, "E": {1, 0, 9}}
var question, qVector = strings.Fields("e1042 water stays inside"), []float64{1, 3, 0}

func count(d, w string) float64  { return float64(strings.Count(" "+docs[d]+" ", " "+w+" ")) }
func dot(a, b []float64) float64 { return a[0]*b[0] + a[1]*b[1] + a[2]*b[2] }

func bm25(doc string) (score float64) {
	for _, w := range question {
		N, n, total := float64(len(docs)), 0.0, 0.0
		for d, text := range docs {
			total += float64(len(strings.Fields(text)))
			n += min(count(d, w), 1)
		}
		f, length := count(doc, w), float64(len(strings.Fields(docs[doc])))
		idf := math.Log(1 + (N-n+0.5)/(n+0.5))
		score += idf * f * 2.2 / (f + 1.2*(0.25+0.75*length/(total/N)))
	}
	return score
}
func show(title, format string, s scores) []string { // prints and returns the names, best first
	names := slices.Sorted(maps.Keys(s)) // the stable sort keeps this order in a tie
	slices.SortStableFunc(names, func(a, b string) int { return cmp.Compare(s[b], s[a]) })
	for _, d := range names {
		title += fmt.Sprintf(format, d, s[d])
	}
	fmt.Println(title)
	return names
}
func main() {
	keyword, vector, merged := scores{}, scores{}, scores{}
	for d, v := range vectors {
		keyword[d] = bm25(d)
		vector[d] = dot(qVector, v) / math.Sqrt(dot(qVector, qVector)*dot(v, v))
	}
	maps.DeleteFunc(keyword, func(_ string, s float64) bool { return s == 0 }) // not a result
	byWord, byMeaning := show("bm25  ", " %s=%.2f", keyword), show("vector", " %s=%.2f", vector)
	for _, names := range [][]string{byWord, byMeaning} {
		for i, d := range names {
			merged[d] += 1 / float64(61+i)
		}
	}
	show("rrf   ", " %s=%.4f", merged)
	for _, w := range question {
		if strings.ContainsAny(w, "0123456789") {
			for d := range merged {
				merged[d] += count(d, w) // an exact code beats every fused score
			}
		}
	}
	show("code rule:", " %[1]s", merged)
}
```

```js
const DOCS = {
  A: 'error e1042 means the filter is blocked', B: 'error e1024 means the door is open',
  C: 'clean the filter when water does not drain', D: 'the machine leaves water in the drum',
  E: 'how to order a new door',
};
const VECTORS = { A: [3, 1, 0], B: [1, 0, 3], C: [2, 2, 0], D: [0, 3, 0], E: [1, 0, 9] };
const QUESTION = 'e1042 water stays inside'.split(' '), Q_VECTOR = [1, 3, 0];

const names = Object.keys(DOCS);
const words = Object.fromEntries(names.map(d => [d, DOCS[d].split(' ')]));
const average = names.reduce((sum, d) => sum + words[d].length, 0) / names.length;

function bm25(doc) {
  let score = 0;
  for (const w of QUESTION) {
    const n = names.filter(d => words[d].includes(w)).length;
    const f = words[doc].filter(x => x === w).length;
    const idf = Math.log(1 + (names.length - n + 0.5) / (n + 0.5));
    score += idf * f * 2.2 / (f + 1.2 * (0.25 + 0.75 * words[doc].length / average));
  }
  return score;
}
const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
const cosine = (a, b) => dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b));

// best first, the name decides a tie
const ranked = s => Object.keys(s).sort((a, b) => s[b] - s[a] || (a < b ? -1 : 1));
const show = (name, s, digits) =>
  console.log(name, ...ranked(s).map(d => `${d}=${s[d].toFixed(digits)}`));

const keyword = {}, vector = {}, merged = {};
for (const d of names) {
  if (bm25(d) > 0) keyword[d] = bm25(d); // no shared word: not a result
  vector[d] = cosine(Q_VECTOR, VECTORS[d]);
}
for (const result of [keyword, vector]) {
  ranked(result).forEach((d, i) => { merged[d] = (merged[d] ?? 0) + 1 / (61 + i); });
}
show('bm25  ', keyword, 2);
show('vector', vector, 2);
show('rrf   ', merged, 4);
// an exact code beats every fused score
const codes = QUESTION.filter(w => /\d/.test(w));
for (const d of names) if (codes.some(c => words[d].includes(c))) merged[d] += 1;
console.log('code rule:', ...ranked(merged));
```

```output
bm25   A=1.39 D=0.88 C=0.83
vector D=0.95 C=0.89 A=0.60 B=0.10 E=0.03
rrf    D=0.0325 A=0.0323 C=0.0320 B=0.0156 E=0.0154
code rule: A D C B E
```

**What differs between the languages.** The danger is the tie. Java's `HashMap` promises no order, and Go changes the order of a map on purpose at each loop. If two chunks have the same score, a search without a second sort key can return them in a different order each time. All five versions therefore sort by score and then by name.

## What goes wrong
- **Scores are added directly.** A BM25 score of 14 drowns a cosine of 0.8, so the vectors have no influence. Use RRF, or bring both scores to the range 0 to 1 first.
- **Chunks with zero points get a place.** If chunks without a shared word stay in the keyword list, RRF rewards them for nothing. Only real hits belong in the list.
- **The analyser breaks the codes.** The analyser turns text into index words. If it splits `E-1042` into `e` and `1042`, exact search becomes vague.
- **The reranker gets the blame.** It can only sort what it receives. If the right chunk is among the 50 candidates for 87% of the questions, the final result cannot exceed 87%. Measure this number first.
- **Long chunks are cut.** Many cross-encoders read at most 512 tokens for question and chunk together. The rest is ignored.

| Choose | When |
|---|---|
| Only BM25 | Codes, names, log lines; no budget for a model |
| Only vectors | Long questions in free language, or several languages |
| Hybrid with RRF | Mixed questions and no labelled data. A good start |
| Hybrid and reranker | Quality counts more than some 100 ms |

## One level deeper
**BM25 is not the same everywhere.** Lucene, the library under Elasticsearch and OpenSearch, leaves out the constant factor k1 + 1 = 2.2 above the line. The order stays the same, but the scores differ from the textbook. The built-in `ts_rank` of PostgreSQL is not BM25 at all: it uses no numbers about the whole collection, so a rare word counts no more than a common one.

**Why 60?** The constant comes from the paper that introduced RRF in 2009, and Elasticsearch uses it as the default. A small constant lets first places dominate: with 1, place 1 gives 0.50 and place 2 gives 0.33. With 60 the values are 0.0164 and 0.0161, so being in *both* lists counts more than being first in one.

**The other way to merge** keeps the scores. Weaviate, since version 1.24, by default scales each list to 0 to 1 and adds the values with a weight. This keeps the information "first by far".

**Filters must apply to both searches.** If the permission filter exists only on the vector side, the keyword side leaks documents.

The very good answer names the reason for each stage: the first stage is for **recall**, so that the right chunk is somewhere in the list. The reranker is for **precision**, so that it stands at the top. Each has its own metric, see [[rag-evaluation]].

## Check yourself
? Which question does BM25 answer better than vectors, and which one worse?
! Better: exact strings such as error codes, article numbers and rare names. Worse: questions that use other words than the document, such as "money back" for "refund".

? Why does RRF use places and not scores?
! BM25 scores have no fixed upper limit: it changes with the words of the question and with the collection. Cosine values lie between −1 and 1. They cannot be compared, but "first" and "second" mean the same in both lists.

? A chunk is at place 1 in one list and missing in the other. Another is at place 10 in both. Who wins?
! The second one: 2 ÷ 70 = 0.0286 against 1 ÷ 61 = 0.0164. RRF rewards agreement. If a single clear hit must win, such as an exact code, add a rule for it.

? Why not run the cross-encoder over all chunks and skip the first stage?
! It needs one model run per pair of question and chunk, and nothing can be prepared in advance. At 4 ms per pair, 10 million chunks take about 11 hours per question.

? After you add a reranker, the results hardly change. What do you check?
! First, whether the right chunk is among its candidates at all. If not, repair chunking or the first stage. Then whether the chunks are cut to fit its limit.
