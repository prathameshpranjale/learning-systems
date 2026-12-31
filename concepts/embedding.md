short: An embedding is a list of numbers that stands for a text, an image or a word. Things with a similar meaning get similar lists, so a program can compare meaning with simple arithmetic.
lessons: llm-rag/2, llm-rag/19, llm-rag/8
---
## In plain words
On a map, each city has two numbers. From these numbers alone you can say that Pune is near Mumbai and far from London. You do not need to know anything else about the cities.

An embedding model makes such a map for meaning. Every text gets a point, and texts about the same thing lie close together. The map has not two directions but several hundred. In one sentence: an **embedding** is a vector, which means a fixed-length list of numbers, that a trained model computes so that a small distance stands for a similar meaning.

**Cosine similarity** is the usual way to measure this closeness.

## Why it exists
Computers compare text letter by letter. For them, "doctor" and "physician" have nothing in common, while "form" and "farm" are almost equal. A search for "money back" does not find a page about refunds.

An early fix was a hand-made list of synonyms. It is never complete, and it does not know the context. Another idea is to give each word its own position in a long list: 1 at this position, 0 everywhere else. This is called **one-hot**. It makes numbers, but every word is equally far from every other word. No meaning is stored.

The way out is an old idea from linguistics: words that appear in the same surroundings have a similar meaning. If you count or learn the surroundings, similarity comes out by itself, and nobody has to write a list.

## How it works
```flow
Text > Tokens > One start vector per token > Transformer layers > One vector per token > Average > Text vector
```

1. The [[tokenization|tokenizer]] cuts the text into tokens.
2. Each token number selects one row of a large table. This row is the start vector of the token. The table is learned.
3. The layers mix in the neighbours with [[attention]]. After that, "bank" in "river bank" has another vector than "bank" in "bank account".
4. The token vectors become **one** vector, often by their average. This step is called *pooling*.
5. Most systems scale the vector to length 1.

### How the model learns closeness
Training uses pairs that belong together, such as a question and its answer. In a batch of 64 pairs, each question has 1 right answer and 63 wrong ones. The loss is small when the right answer has the highest similarity. So training pulls the right pair together and pushes the 63 others away. This is **contrastive learning**.

### How closeness is measured
The **dot product** multiplies the numbers at the same position and adds the results. Cosine similarity divides it by both lengths:

cosine(a, b) = (a · b) ÷ (length of a × length of b)

The result lies between −1 and 1. 1 means the same direction, and 0 means a right angle. Only the direction counts, not the length. Real models seldom use the whole range, so unrelated texts do not always get 0.

## Worked example
Three numbers in place of 768. The question is q = [2, 1, 2]. Its length is √(4 + 1 + 4) = 3.

| Vector | Length | Dot product with q | Cosine | Squared distance to q |
|---|---|---|---|---|
| a = [4, 4, 2] | 6 | 8 + 4 + 4 = 16 | 16 ÷ 18 = 0.89 | 4 + 9 + 0 = 13 |
| b = [2, 2, 1] | 3 | 4 + 2 + 2 = 8 | 8 ÷ 9 = 0.89 | 0 + 1 + 1 = 2 |
| c = [0, 3, 4] | 5 | 0 + 3 + 8 = 11 | 11 ÷ 15 = 0.73 | 4 + 4 + 4 = 12 |

Which vector is the best match?

- Dot product: a, then c, then b. The long vector a wins.
- Cosine: a and b are equal, then c. Indeed a is b × 2, so both have the same direction.
- Distance: b, then c, then a.

Three measures give three rankings. Now scale all vectors to length 1. Then the dot product *is* the cosine, and the squared distance is 2 − 2 × cosine: 0.22, 0.22 and 0.53. All three measures now agree. That is why most systems normalise once, and then use the cheap dot product.

## In code
This is a simulation without a neural network. It counts for each word which words stand in the same sentence, and uses these counts as the vector. "doctor" and "physician" never meet in one sentence, but their neighbours are similar. A text gets the sum of its word vectors.

```python
import math

SENTENCES = """doctor treats patient
physician treats patient
doctor works hospital
physician works hospital
doctor writes prescription
physician writes report
farmer grows mango
farmer grows banana
mango tastes sweet
banana tastes sweet
banana costs little"""

place = {}                                  # word -> its position in every vector
for word in SENTENCES.split():
    place.setdefault(word, len(place))

vectors = {word: [0] * len(place) for word in place}
for line in SENTENCES.splitlines():
    words = line.split()
    for word in words:
        for other in words:
            if other != word:
                vectors[word][place[other]] += 1

def embed(text):                            # pooling: add the vectors of the words
    return [sum(column) for column in zip(*(vectors[w] for w in text.split()))]

def cosine(a, b):
    dot = lambda x, y: sum(i * j for i, j in zip(x, y))
    return dot(a, b) / math.sqrt(dot(a, a) * dot(b, b))

print("doctor =", *vectors["doctor"])
for a, b in (("doctor", "physician"), ("mango", "banana"), ("doctor", "patient"),
             ("doctor", "banana"), ("doctor hospital", "physician patient"),
             ("doctor hospital", "farmer mango")):
    print(f"{a} / {b}: {cosine(embed(a), embed(b)):.2f}")
```

```java
import java.util.*;

public class Main {
    static final String SENTENCES = """
        doctor treats patient
        physician treats patient
        doctor works hospital
        physician works hospital
        doctor writes prescription
        physician writes report
        farmer grows mango
        farmer grows banana
        mango tastes sweet
        banana tastes sweet
        banana costs little""";
    static final Map<String, Integer> place = new HashMap<>();   // word -> position in every vector
    static final Map<String, int[]> vectors = new HashMap<>();

    static int[] embed(String text) {               // pooling: add the vectors of the words
        int[] sum = new int[place.size()];
        for (String w : text.split(" "))
            for (int i = 0; i < sum.length; i++) sum[i] += vectors.get(w)[i];
        return sum;
    }

    static double dot(int[] a, int[] b) {
        double sum = 0;
        for (int i = 0; i < a.length; i++) sum += a[i] * b[i];
        return sum;
    }

    public static void main(String[] args) {
        for (String w : SENTENCES.split("\\s+")) place.putIfAbsent(w, place.size());
        for (String w : place.keySet()) vectors.put(w, new int[place.size()]);
        for (String line : SENTENCES.split("\n"))
            for (String word : line.split(" "))
                for (String other : line.split(" "))
                    if (!other.equals(word)) vectors.get(word)[place.get(other)]++;

        var shown = new StringJoiner(" ", "doctor = ", "");
        for (int x : vectors.get("doctor")) shown.add("" + x);
        System.out.println(shown);
        String[][] pairs = {{"doctor", "physician"}, {"mango", "banana"}, {"doctor", "patient"},
            {"doctor", "banana"}, {"doctor hospital", "physician patient"},
            {"doctor hospital", "farmer mango"}};
        for (String[] p : pairs) {
            int[] a = embed(p[0]), b = embed(p[1]);
            double cosine = dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b));
            System.out.printf(Locale.ROOT, "%s / %s: %.2f%n", p[0], p[1], cosine);
        }
    }
}
```

```cpp
#include <cmath>
#include <cstdio>
#include <map>
#include <numeric>
#include <sstream>
#include <string>
#include <vector>

using Vec = std::vector<int>;
const std::string SENTENCES = "doctor treats patient\nphysician treats patient\n"
    "doctor works hospital\nphysician works hospital\ndoctor writes prescription\n"
    "physician writes report\nfarmer grows mango\nfarmer grows banana\n"
    "mango tastes sweet\nbanana tastes sweet\nbanana costs little\n";
std::map<std::string, size_t> place;                // word -> its position in every vector
std::map<std::string, Vec> vectors;

std::vector<std::string> split(const std::string& text) {
    std::istringstream in(text);
    std::vector<std::string> out;
    for (std::string w; in >> w;) out.push_back(w);
    return out;
}

Vec embed(const std::string& text) {                // pooling: add the vectors of the words
    Vec sum(place.size());
    for (auto& w : split(text))
        for (size_t i = 0; i < sum.size(); i++) sum[i] += vectors.at(w)[i];
    return sum;
}

double dot(const Vec& a, const Vec& b) {
    return std::inner_product(a.begin(), a.end(), b.begin(), 0.0);
}

int main() {
    for (auto& w : split(SENTENCES)) place.try_emplace(w, place.size());
    for (auto& [w, i] : place) vectors[w] = Vec(place.size());
    std::istringstream in(SENTENCES);
    for (std::string line; std::getline(in, line);)
        for (auto& word : split(line))
            for (auto& other : split(line))
                if (other != word) vectors[word][place[other]]++;
    std::printf("doctor =");
    for (int x : vectors["doctor"]) std::printf(" %d", x);
    std::printf("\n");
    std::pair<std::string, std::string> pairs[] = {{"doctor", "physician"}, {"mango", "banana"},
        {"doctor", "patient"}, {"doctor", "banana"}, {"doctor hospital", "physician patient"},
        {"doctor hospital", "farmer mango"}};
    for (auto& [x, y] : pairs) {
        Vec a = embed(x), b = embed(y);
        double cosine = dot(a, b) / std::sqrt(dot(a, a) * dot(b, b));
        std::printf("%s / %s: %.2f\n", x.c_str(), y.c_str(), cosine);
    }
}
```

```go
package main

import (
	"fmt"
	"math"
	"strings"
)

const sentences = `doctor treats patient,physician treats patient,doctor works hospital,
physician works hospital,doctor writes prescription,physician writes report,farmer grows mango,
farmer grows banana,mango tastes sweet,banana tastes sweet,banana costs little`

var place = map[string]int{}       // word -> its position in every vector
var vectors = map[string][32]int{} // 32 is more than the number of words

func embed(text string) (sum [32]int) { // pooling: add the vectors of the words
	for _, w := range strings.Fields(text) {
		for i, x := range vectors[w] {
			sum[i] += x
		}
	}
	return
}
func dot(a, b [32]int) (sum float64) {
	for i := range a {
		sum += float64(a[i] * b[i])
	}
	return
}
func main() {
	for _, line := range strings.Split(sentences, ",") {
		for _, word := range strings.Fields(line) {
			if _, known := place[word]; !known {
				place[word] = len(place)
			}
		}
		for _, word := range strings.Fields(line) {
			v := vectors[word] // an array is a value: change the copy, then store it
			for _, other := range strings.Fields(line) {
				if other != word {
					v[place[other]]++
				}
			}
			vectors[word] = v
		}
	}
	v := vectors["doctor"]
	fmt.Println("doctor =", strings.Trim(fmt.Sprint(v[:len(place)]), "[]"))
	for _, p := range [][2]string{{"doctor", "physician"}, {"mango", "banana"},
		{"doctor", "patient"}, {"doctor", "banana"}, {"doctor hospital", "physician patient"},
		{"doctor hospital", "farmer mango"}} {
		a, b := embed(p[0]), embed(p[1])
		fmt.Printf("%s / %s: %.2f\n", p[0], p[1], dot(a, b)/math.Sqrt(dot(a, a)*dot(b, b)))
	}
}
```

```js
const SENTENCES = `doctor treats patient
physician treats patient
doctor works hospital
physician works hospital
doctor writes prescription
physician writes report
farmer grows mango
farmer grows banana
mango tastes sweet
banana tastes sweet
banana costs little`;

const words = [...new Set(SENTENCES.split(/\s+/))];     // a Set keeps the order of insertion
const place = new Map(words.map((w, i) => [w, i]));     // word -> its position in every vector
const vectors = new Map(words.map((w) => [w, words.map(() => 0)]));
for (const line of SENTENCES.split('\n')) {
  for (const word of line.split(' ')) {
    for (const other of line.split(' ')) {
      if (other !== word) vectors.get(word)[place.get(other)]++;
    }
  }
}

// pooling: add the vectors of the words
const embed = (text) => text.split(' ').map((w) => vectors.get(w))
  .reduce((a, b) => a.map((x, i) => x + b[i]));
const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
const cosine = (a, b) => dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b));

console.log('doctor =', ...vectors.get('doctor'));
for (const [a, b] of [['doctor', 'physician'], ['mango', 'banana'], ['doctor', 'patient'],
  ['doctor', 'banana'], ['doctor hospital', 'physician patient'],
  ['doctor hospital', 'farmer mango']]) {
  console.log(`${a} / ${b}: ${cosine(embed(a), embed(b)).toFixed(2)}`);
}
```

```output
doctor = 0 1 1 0 1 1 1 1 0 0 0 0 0 0 0 0 0
doctor / physician: 0.83
mango / banana: 0.82
doctor / patient: 0.33
doctor / banana: 0.00
doctor hospital / physician patient: 0.69
doctor hospital / farmer mango: 0.00
```

**What differs between the languages.** A real vector should lie in one block of memory as 32-bit floats: `float[]` in Java, `std::vector<float>` in C++, `[]float32` in Go, `Float32Array` in JavaScript, a NumPy array in Python. A Python list or a Java `List<Float>` stores a pointer per number, which costs several times the memory and stops the processor from using [[simd]].

## What goes wrong
- **Two models are mixed.** The index was built with model A, and the question is embedded with model B. No error appears when the lengths are equal, but the results are random. Store the model name and version with every vector. After a change, embed everything again.
- **Long text is cut silently.** Each model has a maximum input. The small open model all-MiniLM-L6-v2 cuts after 256 word pieces by default. The rest of the page is simply not in the vector. This is one reason for [[chunking]].
- **A fixed limit such as "0.8 is similar".** The usual range differs from model to model. In some, unrelated texts already get 0.7. Choose the limit from your own labelled pairs.
- **Similar is read as equal.** "The refund was approved" and "The refund was not approved" are close, because the topic is the same. The model that reads the text later must decide such details.

| Search for | Use |
|---|---|
| Meaning, other words, other languages | Embeddings |
| Error codes, names, part numbers | Keyword search |
| Both | [[hybrid-search]] |

## One level deeper
**Two kinds of embedding.** The table inside a language model has one vector per token. For the smallest GPT-2 this table has 50,257 rows of 768 numbers: 38.6 million of its 124 million parameters. A text embedding is the *output* of a whole model. People use the same word for both, so say which one you mean.

**Why many dimensions work.** Two random directions in a space with d dimensions have a cosine near 0, with a typical deviation of 1 ÷ √d. For 768 dimensions this is about 0.036. There is room for a huge number of topics that hardly disturb one another. In two dimensions this is impossible.

**Questions and answers look different.** "How long is the notice period?" and "Employees must give 60 days' notice" have a different form. So some models want a sign in front, for example `query: ` and `passage: ` in the E5 family. If you forget it, nothing fails, but the results get a little worse.

**Fewer numbers.** Models with *Matryoshka* training put the most important information into the first dimensions. You may cut 1,536 numbers to 512, but you must normalise again. With other models, cutting destroys more.

**The limit that good answers mention:** one vector has a fixed size, for a sentence or for ten pages. A long text with five topics becomes the average of five directions and is close to none of them. No index can repair this later. After that, finding the nearest vectors quickly is the job of [[vector-search]].

## Check yourself
? Why does cosine similarity ignore the length of a vector?
! It divides the dot product by both lengths. What remains is the cosine of the angle, so only the direction counts.

? Calculate the cosine of [1, 2, 2] and [2, 0, 0].
! The dot product is 2. The lengths are 3 and 2. The cosine is 2 ÷ 6 = 0.33.

? When do dot product, cosine and Euclidean distance give the same ranking?
! When all vectors have the length 1. Then the dot product is the cosine, and the squared distance is 2 − 2 × cosine, so a higher cosine always means a smaller distance.

? You change to a better embedding model. New documents are found well, old ones almost never. What happened?
! The old documents still have vectors from the old model. Both sets lie in one index but on two different maps. Embed all documents with the new model into a new index, test it, and then switch over.
