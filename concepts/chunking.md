short: Chunking cuts long documents into pieces before they are indexed. Each piece must be small enough to match one question precisely, and complete enough to be understood alone.
lessons: llm-rag/9, llm-rag/3, llm-rag/14, ai-tools/7
---
## In plain words
Imagine that you cut a cookbook into cards. A friend asks how long the bread bakes. If each card holds one line, you find "bake for 40 minutes", but you do not know what is baked. If each card holds a whole chapter, you find the right card, but your friend must still read twenty pages. One recipe per card is right.

**Chunking** is the step that cuts documents into such cards. A **chunk** is one piece of text that a search system stores, finds and hands to a language model as a unit.

## Why it exists
In [[rag]], a search finds text and a language model answers from it. Why not search whole documents? Three limits stand in the way.

- **The embedding model has a maximum input.** An [[embedding]] model turns text into one list of numbers. Some small models read only 256 or 512 tokens. Many libraries cut off the rest without an error.
- **One vector holds one meaning.** A 40-page handbook covers holidays, laptops and parking. Its single vector is a mix of all of them and lies close to no question.
- **The prompt has a price.** Every [[tokenization|token]] that you send costs money and time, and unrelated text distracts the model.

So the document must be cut. But each cut can separate a fact from the words that explain it.

## How it works
Chunking happens once per document, before any question arrives:

```flow
Parse the file > Split into units > Pack units into chunks > Add title and metadata > Embed > Store
```

### Fixed windows
The simplest method takes `size` tokens, moves forward by `size - overlap`, and repeats. The **overlap** is text that two neighbours share. It protects sentences at a border:

```timeline
unit tokens
Chunk 1: 0-400 tokens 0 to 400
Chunk 2: 340-740 tokens 340 to 740
Chunk 3: 680-1080 tokens 680 to 1080
```

Overlap gives a guarantee only for short text. A passage is certain to be whole in some chunk if it has at most `overlap + 1` tokens. A longer passage may be whole, but that is luck.

### Recursive splitting
This method knows a list of separators: empty line, line break, space. It first cuts at empty lines. Only a piece that is still too large is cut again with the next separator. Then small neighbours are joined until the limit is reached. Paragraphs stay whole whenever they fit.

### Splitting by structure
Headings, functions, table rows or clauses decide the border. This needs clean input, but the chunk is then a unit that the author made on purpose.

### Why the size changes the match
Here is a simplified model. Say the vector of a chunk is the average of its sentence vectors. One sentence fits the question exactly. The k others share one unrelated topic, at a right angle to the question. The cosine is then 1 ÷ √(1 + k²) and falls quickly:

```bars
max 1
1 fitting sentence alone: 1.00 cosine
plus 1 unrelated: 0.71 cosine
plus 3 unrelated: 0.32 cosine
plus 9 unrelated: 0.11 cosine
```

Real models are not this simple, but the direction is the same: more topics in a chunk weaken the match for each.

## Worked example
A handbook has 6,000 tokens. The number of chunks is (length − overlap) ÷ (size − overlap), rounded up. Each chunk after the first repeats `overlap` tokens, so the stored text is 6,000 + (chunks − 1) × overlap.

| Size | Overlap | Chunks | Stored tokens | Top 5 in the prompt |
|---|---|---|---|---|
| 100 | 15 | 5,985 ÷ 85 = 70.4, so 71 | 7,050 | 500 |
| 400 | 60 | 5,940 ÷ 340 = 17.5, so 18 | 7,020 | 2,000 |
| 400 | 200 | 5,800 ÷ 200 = 29 | 11,600 | 2,000 |
| 1,600 | 240 | 5,760 ÷ 1,360 = 4.2, so 5 | 6,960 | 6,960 |

The third row stores almost twice the text. In the last row, "top 5" is the entire handbook: the search no longer selects anything.

## In code
The program cuts a five-sentence policy in two ways. To keep it short, one word counts as one token. A real system counts with the tokenizer of its embedding model.

```python
TEXT = ("Unused items can be returned within 45 days. Gift cards cannot be returned. "
        "Members get an extra 20 days for every return. "
        "Send the parcel with the printed label. Refunds take five working days.")
ANSWER = "Members get an extra 20 days for every return."

def fixed(text, size, overlap):
    words, chunks, start = text.split(), [], 0
    while True:
        chunks.append(" ".join(words[start:start + size]))
        if start + size >= len(words):      # the end is reached: no tiny extra chunk
            return chunks
        start += size - overlap

def by_sentence(text, size):
    chunks, current, count = [], [], 0
    for sentence in text.replace(". ", ".\n").split("\n"):
        n = len(sentence.split())
        if current and count + n > size:    # does not fit: close this chunk
            chunks.append(" ".join(current))
            current, count = [], 0
        current.append(sentence)
        count += n
    return chunks + [" ".join(current)]

def show(name, chunks):
    print(name)
    for i, c in enumerate(chunks, 1):
        print(f"  {i}: {c}")
    whole = [str(i) for i, c in enumerate(chunks, 1) if ANSWER in c]
    print("  answer whole in:", " ".join(whole) or "no chunk")

show("fixed 16, overlap 2", fixed(TEXT, 16, 2))
show("fixed 16, overlap 4", fixed(TEXT, 16, 4))
show("sentences, up to 16", by_sentence(TEXT, 16))
```

```java
import java.util.*;

public class Main {
    static final String ANSWER = "Members get an extra 20 days for every return.";
    static final String TEXT = "Unused items can be returned within 45 days. "
        + "Gift cards cannot be returned. " + ANSWER
        + " Send the parcel with the printed label. Refunds take five working days.";

    static List<String> fixed(String text, int size, int overlap) {
        List<String> words = List.of(text.split(" ")), chunks = new ArrayList<>();
        for (int start = 0; ; start += size - overlap) {
            int end = Math.min(start + size, words.size());
            chunks.add(String.join(" ", words.subList(start, end)));
            if (end == words.size()) return chunks;   // the end: no tiny extra chunk
        }
    }

    static List<String> bySentence(String text, int size) {
        List<String> chunks = new ArrayList<>(), current = new ArrayList<>();
        int count = 0;
        for (String sentence : text.split("(?<=\\.) ")) {
            int n = sentence.split(" ").length;
            if (!current.isEmpty() && count + n > size) {   // does not fit: close this chunk
                chunks.add(String.join(" ", current));
                current.clear();
                count = 0;
            }
            current.add(sentence);
            count += n;
        }
        chunks.add(String.join(" ", current));
        return chunks;
    }

    static void show(String name, List<String> chunks) {
        System.out.println(name);
        var whole = new StringJoiner(" ").setEmptyValue("no chunk");
        for (int i = 1; i <= chunks.size(); i++) {
            System.out.println("  " + i + ": " + chunks.get(i - 1));
            if (chunks.get(i - 1).contains(ANSWER)) whole.add("" + i);
        }
        System.out.println("  answer whole in: " + whole);
    }

    public static void main(String[] args) {
        show("fixed 16, overlap 2", fixed(TEXT, 16, 2));
        show("fixed 16, overlap 4", fixed(TEXT, 16, 4));
        show("sentences, up to 16", bySentence(TEXT, 16));
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <iterator>
#include <sstream>
#include <string>
#include <utility>
#include <vector>
using Strings = std::vector<std::string>;

const std::string ANSWER = "Members get an extra 20 days for every return.";
const std::string TEXT = "Unused items can be returned within 45 days. "
    "Gift cards cannot be returned. " + ANSWER + " Send the parcel with the printed label. "
    "Refunds take five working days.";

Strings split(const std::string& text) {
    std::istringstream in(text);
    return {std::istream_iterator<std::string>(in), {}};
}
std::string join(const Strings& words, size_t from, size_t to) {
    std::string s = words[from];
    while (++from < to) s += " " + words[from];
    return s;
}
Strings fixed(const Strings& words, size_t size, size_t overlap) {
    Strings chunks;
    for (size_t start = 0;; start += size - overlap) {
        chunks.push_back(join(words, start, std::min(start + size, words.size())));
        if (start + size >= words.size()) return chunks;   // the end: no tiny extra chunk
    }
}
Strings by_sentence(const Strings& words, size_t size) {
    Strings chunks;
    size_t start = 0, fits = 0;                   // the chunk so far is words[start, fits)
    for (size_t i = 0; i < words.size(); i++) {
        if (words[i].back() != '.') continue;     // not the end of a sentence
        if (i + 1 - start > size && fits > start)     // does not fit: close this chunk
            chunks.push_back(join(words, std::exchange(start, fits), fits));
        fits = i + 1;
    }
    chunks.push_back(join(words, start, fits));
    return chunks;
}
void show(const std::string& name, const Strings& chunks) {
    std::string whole, lines = name + "\n";
    for (size_t i = 0; i < chunks.size(); i++) {
        lines += "  " + std::to_string(i + 1) + ": " + chunks[i] + "\n";
        if (chunks[i].find(ANSWER) != std::string::npos) whole += " " + std::to_string(i + 1);
    }
    std::cout << lines << "  answer whole in:" << (whole.empty() ? " no chunk" : whole) << "\n";
}
int main() {
    show("fixed 16, overlap 2", fixed(split(TEXT), 16, 2));
    show("fixed 16, overlap 4", fixed(split(TEXT), 16, 4));
    show("sentences, up to 16", by_sentence(split(TEXT), 16));
}
```

```go
package main

import (
	"fmt"
	"strings"
)

const answer = "Members get an extra 20 days for every return."
const text = "Unused items can be returned within 45 days. Gift cards cannot be returned. " +
	answer + " Send the parcel with the printed label. Refunds take five working days."

func fixed(words []string, size, overlap int) (chunks []string) {
	for start := 0; ; start += size - overlap {
		end := min(start+size, len(words))
		chunks = append(chunks, strings.Join(words[start:end], " "))
		if end == len(words) { // the end is reached: no tiny extra chunk
			return chunks
		}
	}
}

func bySentence(text string, size int) (chunks []string) {
	var current []string
	count := 0
	for _, sentence := range strings.SplitAfter(text, ". ") {
		sentence = strings.TrimSpace(sentence)
		n := len(strings.Fields(sentence))
		if count > 0 && count+n > size { // does not fit: close this chunk
			chunks = append(chunks, strings.Join(current, " "))
			current, count = nil, 0
		}
		current = append(current, sentence)
		count += n
	}
	return append(chunks, strings.Join(current, " "))
}

func show(name string, chunks []string) {
	fmt.Println(name)
	whole := " no chunk"
	for i, c := range chunks {
		fmt.Printf("  %d: %s\n", i+1, c)
		if strings.Contains(c, answer) {
			whole = fmt.Sprintf(" %d", i+1) // in this text at most one
		}
	}
	fmt.Println("  answer whole in:" + whole)
}

func main() {
	show("fixed 16, overlap 2", fixed(strings.Fields(text), 16, 2))
	show("fixed 16, overlap 4", fixed(strings.Fields(text), 16, 4))
	show("sentences, up to 16", bySentence(text, 16))
}
```

```js
const ANSWER = 'Members get an extra 20 days for every return.';
const TEXT = 'Unused items can be returned within 45 days. Gift cards cannot be returned. ' +
  ANSWER + ' Send the parcel with the printed label. Refunds take five working days.';

function fixed(text, size, overlap) {
  const words = text.split(' '), chunks = [];
  for (let start = 0; ; start += size - overlap) {
    chunks.push(words.slice(start, start + size).join(' '));
    if (start + size >= words.length) return chunks; // the end is reached: no tiny extra chunk
  }
}

function bySentence(text, size) {
  const chunks = [];
  let current = [], count = 0;
  for (const sentence of text.split(/(?<=\.) /)) {
    const n = sentence.split(' ').length;
    if (current.length && count + n > size) { // does not fit: close this chunk
      chunks.push(current.join(' '));
      current = [];
      count = 0;
    }
    current.push(sentence);
    count += n;
  }
  return [...chunks, current.join(' ')];
}

function show(name, chunks) {
  console.log(name);
  chunks.forEach((c, i) => console.log(`  ${i + 1}: ${c}`));
  const whole = chunks.flatMap((c, i) => (c.includes(ANSWER) ? [i + 1] : []));
  console.log('  answer whole in:', whole.join(' ') || 'no chunk');
}

show('fixed 16, overlap 2', fixed(TEXT, 16, 2));
show('fixed 16, overlap 4', fixed(TEXT, 16, 4));
show('sentences, up to 16', bySentence(TEXT, 16));
```

```output
fixed 16, overlap 2
  1: Unused items can be returned within 45 days. Gift cards cannot be returned. Members get an
  2: get an extra 20 days for every return. Send the parcel with the printed label. Refunds
  3: label. Refunds take five working days.
  answer whole in: no chunk
fixed 16, overlap 4
  1: Unused items can be returned within 45 days. Gift cards cannot be returned. Members get an
  2: returned. Members get an extra 20 days for every return. Send the parcel with the printed
  3: parcel with the printed label. Refunds take five working days.
  answer whole in: 2
sentences, up to 16
  1: Unused items can be returned within 45 days. Gift cards cannot be returned.
  2: Members get an extra 20 days for every return. Send the parcel with the printed label.
  3: Refunds take five working days.
  answer whole in: 2
```

Look at chunk 2 of the first run. It offers 20 extra days but no longer says that they are for members. A model that reads it may promise them to everybody. The second run keeps the sentence whole, but only by its lucky position: it has 9 words, and an overlap of 4 guarantees only 5. The third run needs no luck. Its weak point is a sentence longer than the limit, which stays one chunk that is too large. A real splitter then cuts it at spaces.

**What differs between the languages.** Java and JavaScript can split after a full stop with a lookbehind, `(?<=\.)`. The regular expressions of Go and of the C++ standard library have no lookbehind, so Go uses `SplitAfter`, and the C++ version walks over the words. All five break on "Dr. Smith" or "e.g. this". For real text, use a sentence splitter made for the language of the text.

## What goes wrong
- **The size counts the wrong unit.** `RecursiveCharacterTextSplitter` in LangChain counts characters by default, not tokens. A size of 500 is then only about 125 tokens of English. Pass a token counter as the length function.
- **The tail is lost.** Chunks have 800 tokens, but the embedding model reads 512. The last 288 are stored and shown, but no question can find them. Compare the size with the limit in the model card.
- **A useless last chunk.** A loop that runs until `start` passes the end can add a chunk that lies completely inside the one before. Stop as soon as a chunk touches the end.
- **Chunks without a subject.** "It rose by 3%" matches nothing useful. Put the document title and the section heading in front of each chunk before you embed it.
- **Copies fill the results.** With a large overlap, the top 5 can be three versions of one paragraph. Remove near copies, or join neighbours after the search.

| Choose | When |
|---|---|
| Recursive, 300 to 800 tokens | A first version for normal prose |
| By structure | Contracts, manuals, source code, Markdown |
| Small for search, large for the model | Precise facts that need their context |
| No chunking | Short items: tickets, product texts, questions with answers |

## One level deeper
**Defaults differ a lot.** LangChain's base splitter starts with 4,000 characters and 200 overlap. LlamaIndex's `SentenceSplitter` uses 1,024 tokens and 200 overlap. The file search of OpenAI uses 800 tokens and 400 overlap. None of these numbers knows your documents, so treat them as a start.

**Search unit and reading unit can differ.** Parent-child retrieval stores small pieces for the search, each with the id of its section. The model receives the section. If two pieces of one section match, send that section once.

**Late chunking** changes the order. A long-context embedding model first reads the whole document and produces one vector per token. Only then are the token vectors averaged per chunk. The vector of "It rose by 3%" now contains some knowledge of what "it" is.

**Chunk ids need care.** If the id is "document + position", one new paragraph at the top moves every border, and all chunks must be embedded again. Borders at headings and an id made from a hash of the content keep unchanged chunks unchanged.

The very good answer in an interview is not a number. It is a method: take 50 real questions, mark the passage that answers each, and measure how often the search returns it for three or four settings. See [[rag-evaluation]]. Compare settings with the same number of *tokens* in the prompt, not the same number of chunks. Otherwise the larger size wins only because it sends more text.

## Check yourself
? What is a chunk, and why not index whole documents?
! A chunk is one piece of text that is stored, found and given to the model as a unit. A whole document has one mixed vector that matches no question well, may exceed the input limit of the embedding model, and fills the prompt with unrelated text.

? A text has 2,000 tokens. The size is 300 and the overlap 50. How many chunks?
! (2,000 − 50) ÷ (300 − 50) = 7.8, so 8 chunks. The last one is shorter.

? Does an overlap of 50 tokens guarantee that no sentence is cut?
! No. It guarantees that every passage of up to 51 tokens is whole in at least one chunk. A longer sentence can be cut in all chunks. Cutting at sentence borders solves this better than more overlap.

? The bot says "you get 20 extra days", but this is true only for members. The document is correct. Where do you look first?
! At the text of the retrieved chunk. The condition was probably cut off and stands in the neighbour chunk or in the heading. Split at sentence or section borders, put the heading into the chunk, or give the model the parent section.

? You double the chunk size, and the search finds the right passage more often. Is the new size better?
! Not proven. With the same top 5 you now send twice as much text, so finding the passage is easier. Compare at an equal token budget, and check the correctness of the answers, the cost and the response time too.
