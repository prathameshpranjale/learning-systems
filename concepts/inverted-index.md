short: An inverted index stores, for each word, a sorted list of the documents that contain it. It finds documents by the words inside them without reading the documents.
lessons: storage-engines/9, llm-rag/19, case-studies/12
---
## In plain words
Open the last pages of a school book. There you find a list such as "photosynthesis: 14, 87, 203". You did not read 300 pages to find the word. Somebody read them once and wrote the list. To find a page about photosynthesis *and* light, you compare two short lists and look for the same number.

An **inverted index** is this list for a collection of documents. Normally a document leads to its words. The index turns the direction around: each word (a **term**) leads to a sorted list of document numbers, its **posting list**.

## Why it exists
A user types "slow disk" into a search box over 5 million support tickets. The first idea is `WHERE body LIKE '%slow disk%'`. A normal [[db-index]] cannot help. It sorts by the *beginning* of the text, and the word can stand anywhere. So the database reads every ticket. At 2 KB each, that is 10 GB for one search.

The query is also too strict. It misses "slow old disk" and, in PostgreSQL, also "Slow disk" with a capital letter. And it gives no order: which of 9,000 hits is the best one?

The inverted index does the reading once, when a document is saved. A search then touches only the lists of its own words.

## How it works
### Building
1. **Analyze** the text: split it into words, write them in lower case, and often reduce them to a stem, so that "disks" and "disk" become the same term.
2. Give the document a number. Numbers grow, so new entries go to the end of each list and the lists stay sorted.
3. Look each term up in the **dictionary**. In memory this can be a [[hash-table]]. On disk it is a sorted structure, which also allows searches by prefix, like a [[trie]].
4. Append the document number to the posting list. Most engines also store how often the word occurs (for ranking) and at which **positions** (for phrases).

```graph
node Search words 0 0.5 user
node disk 1 0
node slow 1 1
node 2, 4, 7, 9 2.5 0 store
node 1, 4, 5, 9 2.5 1 store
node Result 4, 9 4 0.5
Search words -> disk
Search words -> slow
disk -> 2, 4, 7, 9: postings
slow -> 1, 4, 5, 9: postings
2, 4, 7, 9 -> Result 4, 9: AND
1, 4, 5, 9 -> Result 4, 9: AND
```

### Searching
1. Analyze the search text with the **same** rules.
2. Fetch the posting list of each term.
3. **AND:** walk all lists together and keep the numbers that are in each of them. **OR:** merge the lists.
4. **Phrase:** for each document of the AND result, check that the positions follow one another.
5. Give each hit a score and return the best ones.

The AND works with [[two-pointers]]: both lists are sorted, so you always move the pointer with the smaller number. Start with the shortest list, because the result can never be longer than that.

## Worked example
**The AND.** The lists are `storage`: 2, 9, 14, 31, 40 and `engine`: 9, 10, 31, 55.

| Step | storage | engine | Action |
|---|---|---|---|
| 1 | 2 | 9 | 2 is smaller, move left pointer |
| 2 | 9 | 9 | **Hit 9**, move both |
| 3 | 14 | 10 | Move right pointer |
| 4 | 14 | 31 | Move left pointer |
| 5 | 31 | 31 | **Hit 31**, move both |
| 6 | 40 | 55 | Move left pointer, list ends |

Six comparisons, and no document was opened.

**The size.** A posting list holds 3, 7, 130, 135, 400. With 4 bytes per number, that is 20 bytes. But the list is sorted, so we can store only the gaps: 3, 4, 123, 5, 265. A **varint** is a number format that uses one byte for values up to 127 and two bytes up to 16,383. The gaps then need 1 + 1 + 1 + 1 + 2 = **6 bytes**. Frequent words have long lists, but also small gaps, so exactly the large lists shrink most.

## In code
A small index with positions. It answers AND queries and exact phrases. The analyzer only splits at spaces and writes lower case.

```python
docs = {1: "The quick brown fox", 2: "Brown bread and quick soup",
        3: "A slow brown dog", 4: "The quick dog and the brown fox"}

index = {}                                   # term -> list of (doc, positions)
for doc, text in docs.items():
    for pos, term in enumerate(text.lower().split()):
        postings = index.setdefault(term, [])
        if not postings or postings[-1][0] != doc:
            postings.append((doc, []))       # doc numbers grow, so the list stays sorted
        postings[-1][1].append(pos)

def intersect(a, b):
    out, i, j = [], 0, 0
    while i < len(a) and j < len(b):
        if a[i] == b[j]:
            out.append(a[i])
            i, j = i + 1, j + 1
        elif a[i] < b[j]:
            i += 1
        else:
            j += 1
    return out

def search(*terms):
    lists = sorted(([d for d, _ in index.get(t, [])] for t in terms), key=len)
    result = lists[0]                        # the shortest list first
    for other in lists[1:]:
        result = intersect(result, other)
    return result

def phrase(first, second):
    a, b = dict(index.get(first, [])), dict(index.get(second, []))
    return [d for d in search(first, second) if any(p + 1 in b[d] for p in a[d])]

def show(title, result):
    print(title, *(result or ["nothing"]))

show("brown:", search("brown"))
show("quick AND brown:", search("quick", "brown"))
show("brown AND fox AND quick:", search("brown", "fox", "quick"))
show('"quick brown":', phrase("quick", "brown"))
show('"brown fox":', phrase("brown", "fox"))
show("quick AND cat:", search("quick", "cat"))
```

```java
import java.util.*;

public class Main {
    // term -> doc -> positions. A TreeMap keeps the doc numbers sorted.
    static final Map<String, TreeMap<Integer, List<Integer>>> index = new HashMap<>();

    static void add(int doc, String text) {
        var words = text.toLowerCase(Locale.ROOT).split(" ");
        for (int pos = 0; pos < words.length; pos++)
            index.computeIfAbsent(words[pos], t -> new TreeMap<>())
                 .computeIfAbsent(doc, d -> new ArrayList<>()).add(pos);
    }

    static TreeMap<Integer, List<Integer>> postings(String term) {
        return index.getOrDefault(term, new TreeMap<>());
    }

    static List<Integer> intersect(List<Integer> a, List<Integer> b) {
        var out = new ArrayList<Integer>();
        for (int i = 0, j = 0; i < a.size() && j < b.size(); ) {
            int c = a.get(i).compareTo(b.get(j));
            if (c == 0) out.add(a.get(i));
            if (c <= 0) i++;
            if (c >= 0) j++;
        }
        return out;
    }

    static List<Integer> search(String... terms) {             // the shortest list first
        return Arrays.stream(terms).map(t -> List.copyOf(postings(t).keySet()))
                .sorted(Comparator.comparingInt(List::size)).reduce(Main::intersect).orElseThrow();
    }

    static List<Integer> phrase(String first, String second) {
        return search(first, second).stream().filter(d -> postings(first).get(d).stream()
                .anyMatch(p -> postings(second).get(d).contains(p + 1))).toList();
    }

    static void show(String title, List<Integer> result) {
        System.out.print(title + (result.isEmpty() ? " nothing" : ""));
        result.forEach(d -> System.out.print(" " + d));
        System.out.println();
    }

    public static void main(String[] args) {
        add(1, "The quick brown fox"); add(2, "Brown bread and quick soup");
        add(3, "A slow brown dog"); add(4, "The quick dog and the brown fox");
        show("brown:", search("brown"));
        show("quick AND brown:", search("quick", "brown"));
        show("brown AND fox AND quick:", search("brown", "fox", "quick"));
        show("\"quick brown\":", phrase("quick", "brown"));
        show("\"brown fox\":", phrase("brown", "fox"));
        show("quick AND cat:", search("quick", "cat"));
    }
}
```

```cpp
#include <algorithm>
#include <cctype>
#include <iostream>
#include <iterator>
#include <map>
#include <sstream>
#include <string>
#include <unordered_map>
#include <vector>

using Docs = std::vector<int>;
std::unordered_map<std::string, std::map<int, std::vector<int>>> words;  // term -> doc -> positions

void add(int doc, std::string text) {
    for (char& c : text) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    std::istringstream in(text);
    std::string term;
    for (int pos = 0; in >> term; pos++) words[term][doc].push_back(pos);
}

Docs search(const std::vector<std::string>& terms) {
    std::vector<Docs> lists;
    for (auto& t : terms) {
        lists.emplace_back();
        auto it = words.find(t);                               // words[t] would insert t
        if (it == words.end()) continue;
        for (auto& [doc, pos] : it->second) lists.back().push_back(doc);
    }
    std::ranges::sort(lists, {}, &Docs::size);                 // the shortest list first
    Docs result = lists[0];
    for (size_t i = 1; i < lists.size(); i++) {
        Docs both;                                             // walks both sorted lists once
        std::ranges::set_intersection(result, lists[i], std::back_inserter(both));
        result = both;
    }
    return result;
}

Docs phrase(const std::string& first, const std::string& second) {
    Docs out;
    for (int d : search({first, second}))
        if (std::ranges::any_of(words[first][d], [&](int p) {
                return std::ranges::count(words[second][d], p + 1) > 0; })) out.push_back(d);
    return out;
}

void show(const std::string& title, const Docs& result) {
    std::cout << title << (result.empty() ? " nothing" : "");
    for (int d : result) std::cout << " " << d;
    std::cout << "\n";
}

int main() {
    add(1, "The quick brown fox"); add(2, "Brown bread and quick soup");
    add(3, "A slow brown dog"); add(4, "The quick dog and the brown fox");
    show("brown:", search({"brown"}));
    show("quick AND brown:", search({"quick", "brown"}));
    show("brown AND fox AND quick:", search({"brown", "fox", "quick"}));
    show("\"quick brown\":", phrase("quick", "brown"));
    show("\"brown fox\":", phrase("brown", "fox"));
    show("quick AND cat:", search({"quick", "cat"}));
}
```

```go
package main

import (
	"fmt"
	"slices"
	"strings"
)

type key struct {
	term string
	doc  int
}

var docs = map[string][]int{}   // term -> sorted doc numbers
var positions = map[key][]int{} // term and doc -> positions

func add(doc int, text string) {
	for pos, term := range strings.Fields(strings.ToLower(text)) {
		k := key{term, doc}
		if positions[k] == nil {
			docs[term] = append(docs[term], doc) // doc numbers grow, so the list stays sorted
		}
		positions[k] = append(positions[k], pos)
	}
}

func intersect(a, b []int) (out []int) {
	for _, x := range a {
		for len(b) > 0 && b[0] < x {
			b = b[1:]
		}
		if len(b) > 0 && b[0] == x {
			out = append(out, x)
		}
	}
	return out
}

func search(terms ...string) []int {
	slices.SortFunc(terms, func(a, b string) int { return len(docs[a]) - len(docs[b]) })
	result := docs[terms[0]] // the shortest list first
	for _, t := range terms[1:] {
		result = intersect(result, docs[t])
	}
	return result
}

func phrase(first, second string) []int {
	return slices.DeleteFunc(search(first, second), func(d int) bool {
		next := func(p int) bool { return slices.Contains(positions[key{second, d}], p+1) }
		return !slices.ContainsFunc(positions[key{first, d}], next)
	})
}

func show(title string, result []int) {
	if len(result) == 0 {
		title += " nothing"
	}
	fmt.Println(strings.TrimSpace(title + " " + strings.Trim(fmt.Sprint(result), "[]")))
}

func main() {
	add(1, "The quick brown fox")
	add(2, "Brown bread and quick soup")
	add(3, "A slow brown dog")
	add(4, "The quick dog and the brown fox")
	show("brown:", search("brown"))
	show("quick AND brown:", search("quick", "brown"))
	show("brown AND fox AND quick:", search("brown", "fox", "quick"))
	show(`"quick brown":`, phrase("quick", "brown"))
	show(`"brown fox":`, phrase("brown", "fox"))
	show("quick AND cat:", search("quick", "cat"))
}
```

```js
const docs = ['The quick brown fox', 'Brown bread and quick soup',
  'A slow brown dog', 'The quick dog and the brown fox'];

const index = new Map();                       // term -> Map(doc -> positions)
docs.forEach((text, i) => text.toLowerCase().split(' ').forEach((term, pos) => {
  if (!index.has(term)) index.set(term, new Map());
  const postings = index.get(term);
  if (!postings.has(i + 1)) postings.set(i + 1, []); // a Map keeps the order: doc numbers grow
  postings.get(i + 1).push(pos);
}));

function intersect(a, b) {
  const out = [];
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    const x = a[i], y = b[j];
    if (x === y) out.push(x);
    if (x <= y) i++;
    if (y <= x) j++;
  }
  return out;
}

const search = (...terms) => terms
  .map(t => [...(index.get(t)?.keys() ?? [])])
  .sort((a, b) => a.length - b.length)         // the shortest list first
  .reduce(intersect);

const phrase = (first, second) => search(first, second).filter(d =>
  index.get(first).get(d).some(p => index.get(second).get(d).includes(p + 1)));

const show = (title, result) => console.log(title, ...(result.length ? result : ['nothing']));

show('brown:', search('brown'));
show('quick AND brown:', search('quick', 'brown'));
show('brown AND fox AND quick:', search('brown', 'fox', 'quick'));
show('"quick brown":', phrase('quick', 'brown'));
show('"brown fox":', phrase('brown', 'fox'));
show('quick AND cat:', search('quick', 'cat'));
```

```output
brown: 1 2 3 4
quick AND brown: 1 2 4
brown AND fox AND quick: 1 4
"quick brown": 1
"brown fox": 1 4
quick AND cat: nothing
```

**What differs between the languages.** C++ has the walk over two sorted lists in the standard library, `std::set_intersection`. In JavaScript, a plain `sort()` compares numbers as text, so 10 comes before 9: always pass a compare function. Lower case is also not neutral: in Java, use `Locale.ROOT`, because a Turkish system turns "I" into another letter.

## What goes wrong
- **Two different analyzers.** The index stores "run" for "running", but the query is not reduced and looks for "running". The result is empty, without an error. Use the same analyzer on both sides. In PostgreSQL, the expression in the query must match the one in the index, for example `to_tsvector('english', body)`.
- **Changed rules, old index.** You add a synonym or a new stemmer, but the stored terms were made with the old rules. Build a new index and switch to it.
- **An id is split into words.** "AB-1234" becomes "ab" and "1234", and an exact filter finds wrong rows. Store ids as an untouched value. In Elasticsearch this is a `keyword` field in place of `text`.
- **Slow writes.** One document with 300 different terms changes 300 lists. Write in batches.

| Choose | When |
|---|---|
| B+ tree index | Exact value, range, or beginning of a text |
| Inverted index | Words inside a text, tags, keys in JSON |
| Trigram index | Parts of words and small typing errors |
| [[vector-search]] | Same meaning with other words |

## One level deeper
**Lucene**, the library inside Elasticsearch and OpenSearch, never changes a list on disk. It writes small immutable **segments**, each a complete index, and merges them in the background, like [[compaction]]. A delete only marks the document. An update is a delete plus an insert. A new document can be found after the next **refresh**, by default within about one second.

**PostgreSQL GIN** keeps each list inside one shared index. New entries first go to an unsorted pending list, which is merged later. GIN stores no word positions. So for a phrase, the index gives candidates, and PostgreSQL reads the rows to check them. Ranking with `ts_rank` also needs the rows, so a very common word is slow even with an index.

**Skipping.** Suppose one list has 10 entries and the other one million. A walk needs up to a million steps. So engines store lists in blocks with the largest number of each block, and jump over blocks that cannot match. With a [[binary-search]], 10 x 20 = 200 steps are enough.

**Ranking.** The usual formula is BM25. A rare word counts more than a common one, repeated words count less each time, and long documents get a small penalty. See [[hybrid-search]].

**The subtle point.** The top 10 do not need a score for every hit. If each block also stores its best possible score, the engine skips blocks that cannot reach the current top 10. This is why "the first ten" is fast and "the exact number of hits" can be slow. Elasticsearch by default counts exactly only up to 10,000 hits.

## Check yourself
? Why is it called "inverted"?
! The normal direction is from a document to its words. This index stores the other direction, from a word to its documents.

? Why are posting lists sorted by document number?
! Two sorted lists can be intersected in one walk. Sorted numbers can also be stored as small gaps, which saves most of the space.

? What must the index store so that it can answer the phrase "new york"?
! The positions of each word in each document. Then it can check that "york" stands directly after "new". Without positions it must read the documents again.

? A user saves a document, searches for it at once and does not find it. Two seconds later it is there. Why?
! The engine makes new documents visible only at a refresh, for example each second. For this one user, read the document by its id, or let the write wait for the next refresh. Do not force a refresh on every write, because that creates many tiny segments.

? Users search for "Running shoes", and the page is empty although such products exist. What do you check first?
! The analysis on both sides. Print the terms that the index stored for one product and the terms that the query produces. A difference in lower case or stemming gives zero hits.
