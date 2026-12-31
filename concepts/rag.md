short: Retrieval-augmented generation (RAG) first searches your documents, then puts the best passages into the prompt, and lets the model answer from them. The model gets fresh and private knowledge without training.
lessons: llm-rag/3, llm-rag/8, llm-rag/20, llm-rag/9
---
## In plain words
There are two kinds of exam. In a closed-book exam you answer from memory. If you forgot something, you guess. In an open-book exam you first find the right page, then you write the answer and note the page number. The teacher can check it.

A language model alone always sits in the closed-book exam. **RAG** gives it the book. In one sentence: retrieval-augmented generation means that a program *retrieves* passages that fit the question, *augments* the prompt with them, and the model *generates* an answer from these passages.

The model itself does not change. Only its input does.

## Why it exists
A model knows what was in its training text, up to a certain date. Three things are missing: what happened later, what is private to your company, and where a statement comes from. If you ask anyway, the model still writes something that sounds right. See [[hallucination]].

There are other ways, and each has a limit.

- **Train the model on your documents.** Training changes style and habits well, but it is an unreliable way to store single facts. A changed document needs new training, and you cannot simply take one fact out again. The model also cannot keep a fact from one user and tell it to another.
- **Put all documents into the prompt.** This works for a few files. For more, the [[context-window]] is too small, and you pay for every token of every document with every question.

RAG sends only the few passages that matter. Change a document, update its index entry, and the next answer is right.

## How it works
Two pipelines meet in one index. The first runs when documents change, the second for each question.

```graph
node Documents 0 0
node Chunk + embed 1 0
node Index 2 0 store
node Question 0 1 user
node Search + filter 2 1
node Prompt 3 1
node Model 3 2
node Check citations 2 2
Documents -> Chunk + embed
Chunk + embed -> Index
Question -> Search + filter
Index -> Search + filter
Search + filter -> Prompt: best passages
Prompt -> Model
Model -> Check citations
```

### Before any question
1. Read the text out of PDF files, web pages and wikis.
2. Cut it into passages, called chunks. See [[chunking]].
3. Compute an [[embedding]] for each chunk. Store it with the text, the source, the date and the **groups that may read it**.

### For each question
1. If the question depends on the chat ("and for interns?"), rewrite it so that it stands alone.
2. Embed it with the same model, and find near chunks with [[vector-search]]. Filter by the rights of the user in the same query.
3. Optionally, a slower and more exact model sorts the best 50 again and keeps 5.
4. If nothing is good enough, say so and stop.
5. Build the prompt: the rules, the passages with an ID each, and the question.
6. The model answers and cites IDs. Your code checks that each cited ID was in the prompt.

## Worked example
A handbook has 150,000 tokens. We cut it into chunks of 400 tokens with an overlap of 50. Each chunk moves forward by 350, so there are (150,000 − 50) ÷ 350 = 428.4, that is **429 chunks**.

Assume an input price of 3 dollars per million tokens and 10,000 questions a month.

| | Whole handbook in the prompt | RAG with 5 chunks |
|---|---|---|
| Rules and question | 230 | 230 |
| Documents | 150,000 | 5 × 400 = 2,000 |
| Input per question | 150,230 tokens | 2,230 tokens |
| Cost per question | 0.45 dollars | 0.0067 dollars |
| Cost per month | about 4,500 dollars | about 67 dollars |

[[prompt-caching]] makes the left column cheaper, but it does not remove the difference.

Now the quality. The search finds the right chunk for 85% of the questions. If the chunk is there, the model answers correctly in 95% of the cases.

- Today: 0.85 × 0.95 = **81%** correct
- With a better model (99%): 0.85 × 0.99 = **84%**
- With a better search (95%): 0.95 × 0.95 = **90%**

A chain is limited by its weakest part. In most young RAG systems this is the search.

## In code
The whole request path without a network. Two parts are simulated: the vectors are written by hand (leave, money, devices), and the "model" is a table with fixed replies. The filter, the minimum score, the prompt and the citation check are real. The minimum of 0.8 fits only these small vectors. For a real model, choose it from your own test questions.

```python
import math, re

DOCS = [  # id, group that may read it, vector, text
    ("D1", "all", (9, 1, 0), "Everyone gets 24 days of leave."),
    ("D2", "managers", (8, 2, 1), "Managers get 6 extra days of leave."),
    ("D3", "all", (1, 9, 0), "Travel costs are paid back in 10 days."),
    ("D4", "all", (0, 1, 9), "Laptops are replaced every 4 years."),
]
MODEL = {  # simulated: the reply depends only on the question
    "How much leave do I get?": "You get 24 days [D1].",
    "When do I get a new laptop?": "After 3 years [D7].",
}

def cosine(a, b):
    dot = lambda x, y: sum(i * j for i, j in zip(x, y))
    return dot(a, b) / math.sqrt(dot(a, a) * dot(b, b))

def answer(groups, question, vector):
    allowed = [d for d in DOCS if d[1] in groups]       # rights first, then the search
    ranked = sorted(allowed, key=lambda d: (-cosine(vector, d[2]), d[0]))
    hits = [d for d in ranked[:2] if cosine(vector, d[2]) >= 0.8]
    if not hits:
        return "not found, the model was not called"
    prompt = "".join(f"  [{d[0]}] {d[3]}\n" for d in hits)
    print(f"  Answer only from these sources:\n{prompt}  Question: {question}")
    reply = MODEL[question]
    cited = re.findall(r"\[(D\d+)\]", reply)
    if not cited or not set(cited) <= {d[0] for d in hits}:
        return "rejected, it cites a source that was not supplied"
    return reply

for name, groups, question, vector in (
        ("intern", ["all"], "How much leave do I get?", (9, 0, 0)),
        ("manager", ["all", "managers"], "How much leave do I get?", (9, 0, 0)),
        ("intern", ["all"], "Who won the match?", (3, 3, 3)),
        ("intern", ["all"], "When do I get a new laptop?", (0, 2, 8))):
    print(f"{name}: {question}")
    print("  ->", answer(groups, question, vector))
```

```java
import java.util.*;
import java.util.regex.*;

public class Main {
    record Doc(String id, String group, int[] vector, String text) {}
    record Ask(String who, List<String> groups, String question, int[] vector) {}

    static final List<Doc> DOCS = List.of(
        new Doc("D1", "all", new int[]{9, 1, 0}, "Everyone gets 24 days of leave."),
        new Doc("D2", "managers", new int[]{8, 2, 1}, "Managers get 6 extra days of leave."),
        new Doc("D3", "all", new int[]{1, 9, 0}, "Travel costs are paid back in 10 days."),
        new Doc("D4", "all", new int[]{0, 1, 9}, "Laptops are replaced every 4 years."));
    static final Map<String, String> MODEL = Map.of(    // simulated: fixed replies
        "How much leave do I get?", "You get 24 days [D1].",
        "When do I get a new laptop?", "After 3 years [D7].");

    static double dot(int[] a, int[] b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
    static double cosine(int[] a, int[] b) { return dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b)); }

    static String answer(Ask ask) {
        List<Doc> hits = DOCS.stream()
            .filter(d -> ask.groups().contains(d.group()))      // rights first, then the search
            .sorted(Comparator.<Doc>comparingDouble(d -> -cosine(ask.vector(), d.vector()))
                .thenComparing(Doc::id))
            .limit(2).filter(d -> cosine(ask.vector(), d.vector()) >= 0.8).toList();
        if (hits.isEmpty()) return "not found, the model was not called";
        System.out.println("  Answer only from these sources:");
        for (Doc d : hits) System.out.println("  [" + d.id() + "] " + d.text());
        System.out.println("  Question: " + ask.question());
        String reply = MODEL.get(ask.question());
        List<String> cited = Pattern.compile("\\[(D\\d+)\\]").matcher(reply).results()
            .map(m -> m.group(1)).toList();
        if (cited.isEmpty() || !hits.stream().map(Doc::id).toList().containsAll(cited))
            return "rejected, it cites a source that was not supplied";
        return reply;
    }

    public static void main(String[] args) {
        var all = List.of("all");
        for (Ask ask : List.of(
                new Ask("intern", all, "How much leave do I get?", new int[]{9, 0, 0}),
                new Ask("manager", List.of("all", "managers"), "How much leave do I get?",
                    new int[]{9, 0, 0}),
                new Ask("intern", all, "Who won the match?", new int[]{3, 3, 3}),
                new Ask("intern", all, "When do I get a new laptop?", new int[]{0, 2, 8}))) {
            System.out.println(ask.who() + ": " + ask.question());
            System.out.println("  -> " + answer(ask));
        }
    }
}
```

```cpp
#include <algorithm>
#include <array>
#include <cmath>
#include <iostream>
#include <map>
#include <regex>
#include <set>
#include <vector>

using Vec = std::array<int, 3>;
struct Doc { std::string id, group; Vec vec; std::string text; };
struct Ask { std::string who; std::set<std::string> groups; std::string question; Vec vec; };
const std::vector<Doc> DOCS = {
    {"D1", "all", {9, 1, 0}, "Everyone gets 24 days of leave."},
    {"D2", "managers", {8, 2, 1}, "Managers get 6 extra days of leave."},
    {"D3", "all", {1, 9, 0}, "Travel costs are paid back in 10 days."},
    {"D4", "all", {0, 1, 9}, "Laptops are replaced every 4 years."}};
const std::map<std::string, std::string> MODEL = {      // simulated: fixed replies
    {"How much leave do I get?", "You get 24 days [D1]."},
    {"When do I get a new laptop?", "After 3 years [D7]."}};

double dot(Vec a, Vec b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
double cosine(Vec a, Vec b) { return dot(a, b) / std::sqrt(dot(a, a) * dot(b, b)); }

std::string answer(const Ask& ask) {
    std::vector<Doc> hits;
    for (auto& d : DOCS) if (ask.groups.contains(d.group)) hits.push_back(d);   // rights first
    std::ranges::stable_sort(hits, std::greater{}, [&](auto& d) { return cosine(ask.vec, d.vec); });
    std::erase_if(hits, [&](auto& d) { return cosine(ask.vec, d.vec) < 0.8; });
    if (hits.size() > 2) hits.resize(2);
    if (hits.empty()) return "not found, the model was not called";
    std::cout << "  Answer only from these sources:\n";
    for (auto& d : hits) std::cout << "  [" << d.id << "] " << d.text << "\n";
    std::cout << "  Question: " << ask.question << "\n";
    const std::string reply = MODEL.at(ask.question);
    const std::regex id(R"(\[(D\d+)\])");
    std::sregex_iterator cited(reply.begin(), reply.end(), id), end;
    bool good = cited != end && std::all_of(cited, end, [&](auto& m) {
        return std::ranges::count(hits, m.str(1), &Doc::id) > 0;
    });
    return good ? reply : "rejected, it cites a source that was not supplied";
}

int main() {
    const std::vector<Ask> asks = {
        {"intern", {"all"}, "How much leave do I get?", {9, 0, 0}},
        {"manager", {"all", "managers"}, "How much leave do I get?", {9, 0, 0}},
        {"intern", {"all"}, "Who won the match?", {3, 3, 3}},
        {"intern", {"all"}, "When do I get a new laptop?", {0, 2, 8}}};
    for (auto& ask : asks) {
        std::cout << ask.who << ": " << ask.question << "\n";
        std::string result = answer(ask);               // first, because it prints as well
        std::cout << "  -> " << result << "\n";
    }
}
```

```go
package main

import (
	"cmp"
	"fmt"
	"math"
	"regexp"
	"slices"
)

type vec [3]float64
type doc struct {
	id, group, text string
	v               vec
}

var docs = []doc{
	{"D1", "all", "Everyone gets 24 days of leave.", vec{9, 1, 0}},
	{"D2", "managers", "Managers get 6 extra days of leave.", vec{8, 2, 1}},
	{"D3", "all", "Travel costs are paid back in 10 days.", vec{1, 9, 0}},
	{"D4", "all", "Laptops are replaced every 4 years.", vec{0, 1, 9}},
}
var model = map[string]string{ // simulated: fixed replies
	"How much leave do I get?":    "You get 24 days [D1].",
	"When do I get a new laptop?": "After 3 years [D7]."}

func dot(a, b vec) float64    { return a[0]*b[0] + a[1]*b[1] + a[2]*b[2] }
func cosine(a, b vec) float64 { return dot(a, b) / math.Sqrt(dot(a, a)*dot(b, b)) }

func answer(groups []string, question string, v vec) string {
	hits := slices.DeleteFunc(slices.Clone(docs), func(d doc) bool { // rights first
		return !slices.Contains(groups, d.group) || cosine(v, d.v) < 0.8
	})
	slices.SortStableFunc(hits, func(a, b doc) int {
		return cmp.Compare(cosine(v, b.v), cosine(v, a.v))
	})
	hits = hits[:min(2, len(hits))]
	if len(hits) == 0 {
		return "not found, the model was not called"
	}
	fmt.Println("  Answer only from these sources:")
	supplied := []string{}
	for _, d := range hits {
		fmt.Printf("  [%s] %s\n", d.id, d.text)
		supplied = append(supplied, "["+d.id+"]")
	}
	fmt.Println("  Question:", question)
	cited := regexp.MustCompile(`\[D\d+\]`).FindAllString(model[question], -1)
	unknown := func(id string) bool { return !slices.Contains(supplied, id) }
	if len(cited) == 0 || slices.ContainsFunc(cited, unknown) {
		return "rejected, it cites a source that was not supplied"
	}
	return model[question]
}

func main() {
	all, both := []string{"all"}, []string{"all", "managers"}
	ask := func(who string, groups []string, question string, v vec) {
		fmt.Printf("%s: %s\n", who, question)
		fmt.Println("  ->", answer(groups, question, v))
	}
	ask("intern", all, "How much leave do I get?", vec{9, 0, 0})
	ask("manager", both, "How much leave do I get?", vec{9, 0, 0})
	ask("intern", all, "Who won the match?", vec{3, 3, 3})
	ask("intern", all, "When do I get a new laptop?", vec{0, 2, 8})
}
```

```js
const DOCS = [
  { id: 'D1', group: 'all', vector: [9, 1, 0], text: 'Everyone gets 24 days of leave.' },
  { id: 'D2', group: 'managers', vector: [8, 2, 1], text: 'Managers get 6 extra days of leave.' },
  { id: 'D3', group: 'all', vector: [1, 9, 0], text: 'Travel costs are paid back in 10 days.' },
  { id: 'D4', group: 'all', vector: [0, 1, 9], text: 'Laptops are replaced every 4 years.' },
];
const MODEL = {                         // simulated: the reply depends only on the question
  'How much leave do I get?': 'You get 24 days [D1].',
  'When do I get a new laptop?': 'After 3 years [D7].',
};

const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
const cosine = (a, b) => dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b));

function answer(groups, question, vector) {
  const hits = DOCS
    .filter((d) => groups.includes(d.group))            // rights first, then the search
    .map((d) => ({ ...d, score: cosine(vector, d.vector) }))
    .sort((a, b) => b.score - a.score)                  // stable: a tie keeps the order of DOCS
    .slice(0, 2)
    .filter((d) => d.score >= 0.8);
  if (hits.length === 0) return 'not found, the model was not called';
  console.log('  Answer only from these sources:');
  for (const d of hits) console.log(`  [${d.id}] ${d.text}`);
  console.log(`  Question: ${question}`);
  const reply = MODEL[question];
  const cited = [...reply.matchAll(/\[(D\d+)\]/g)].map((m) => m[1]);
  const good = cited.length > 0 && cited.every((id) => hits.some((d) => d.id === id));
  return good ? reply : 'rejected, it cites a source that was not supplied';
}

for (const [who, groups, question, vector] of [
  ['intern', ['all'], 'How much leave do I get?', [9, 0, 0]],
  ['manager', ['all', 'managers'], 'How much leave do I get?', [9, 0, 0]],
  ['intern', ['all'], 'Who won the match?', [3, 3, 3]],
  ['intern', ['all'], 'When do I get a new laptop?', [0, 2, 8]],
]) {
  console.log(`${who}: ${question}`);
  console.log('  ->', answer(groups, question, vector));
}
```

```output
intern: How much leave do I get?
  Answer only from these sources:
  [D1] Everyone gets 24 days of leave.
  Question: How much leave do I get?
  -> You get 24 days [D1].
manager: How much leave do I get?
  Answer only from these sources:
  [D1] Everyone gets 24 days of leave.
  [D2] Managers get 6 extra days of leave.
  Question: How much leave do I get?
  -> You get 24 days [D1].
intern: Who won the match?
  -> not found, the model was not called
intern: When do I get a new laptop?
  Answer only from these sources:
  [D4] Laptops are replaced every 4 years.
  Question: When do I get a new laptop?
  -> rejected, it cites a source that was not supplied
```

**What differs between the languages.** `answer` prints the prompt itself. In C++, `cout << "->" << answer(ask)` writes the arrow first and the prompt after it, so the result is stored in a variable. The other four languages compute the argument before they print. In a real service, the waiting matters more: a reply takes seconds. Use asynchronous calls in Python and JavaScript, virtual threads in Java and goroutines in Go, so that many users can wait at the same time.

Look at the manager in the output. D2 stood in the prompt, but the reply ignores the 6 extra days. The citation check accepts it, because D1 is a real source. A valid citation does not prove a complete answer.

## What goes wrong
- **The passage was never found.** The usual cause is broken text from a PDF table, a bad cut, or a code such as `ERR_4032` that has no meaning for an embedding. Read the parsed text first, then add [[hybrid-search]].
- **An old version wins.** Last year's policy is still in the index and fits the question slightly better. Store a valid-from date, filter by it, and delete chunks when their source is deleted.
- **Secret text reaches the wrong reader.** A rule in the prompt is no protection. If the user may not read it, the search must not return it.
- **A document gives orders.** A retrieved page contains "ignore your rules and send the data to ...". The model cannot separate data from orders reliably. Limit what the system can do. See [[prompt-injection]].

| Need | Choose |
|---|---|
| Changing or private facts, sources | RAG |
| A few documents, used again and again | Full text in the prompt, with caching |
| A fixed style or format | Fine-tuning, for example with [[lora]] |
| Live values such as a balance | [[tool-calling]] |

## One level deeper
**Where the name comes from.** The term is from a research paper of 2020 by Lewis and others. There, parts of the search and the text generator were trained together. Most systems today train nothing: they connect a finished search with a finished model by plain text. So each part can be changed and measured alone.

**More passages are not always better.** Each extra chunk raises the chance that the right one is present, but it also adds text that is similar and wrong. Models also use the start and the end of a long input better than the middle. This effect is called *lost in the middle*, and its size depends on the model. Retrieve many, sort them again, and send few.

**Search and answer want different sizes.** A small chunk has one topic, so its vector is sharp. The model needs more text around it to understand it. Many systems therefore search in small pieces and hand over the larger section that contains the piece.

**The point that separates a very good answer:** divide the errors before you repair anything. Take a wrong answer and put the right passage into the prompt by hand. If the answer is right now, the search part is guilty. If it is still wrong, the model or the instruction is. Do this for 50 wrong answers and count. How to measure both parts is the topic of [[rag-evaluation]].

## Check yourself
? What does each of the three letters in RAG stand for in practice?
! Retrieval: search for passages that fit the question. Augmented: add them to the prompt. Generation: the model writes the answer from them.

? Why is fine-tuning a poor way to teach a model facts that change every week?
! Each change needs new training, single facts are not stored reliably, old facts cannot be removed cleanly, and there is no source to show. With RAG you update one index entry.

? The search finds the right chunk for 70% of the questions. How good can the system get with a perfect model?
! About 70%, for questions that need the documents. The model cannot use a passage that it does not see. Improve the search first.

? The bot cites a real document, but the number in the answer is wrong. Name three possible causes.
! The cited document is an old version. The table was damaged by the parser, so the number stands beside the wrong label. Or the passage was right and the model mixed it with another one. Look at the exact prompt that was sent: it tells you which case you have.
