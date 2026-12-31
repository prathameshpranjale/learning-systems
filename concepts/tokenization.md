short: A tokenizer cuts text into pieces from a fixed list and gives each piece a number. A language model reads and writes only these numbers, so tokens decide its cost, its speed and its limits.
lessons: llm-rag/6, llm-rag/0
---
## In plain words
Think of a box of rubber stamps. Common words such as "the" have their own stamp. There are also stamps for common parts such as "ing", and one for every single letter. With this box you can print any text. A common word needs one stamp. A rare name needs many small ones.

A **token** is one stamp. The **tokenizer** is the program that chooses the stamps for a text. In one sentence: tokenization turns text into a list of whole numbers from a fixed **vocabulary**, and back into text.

The model never sees letters. For a model, "login" may be just one number, such as 15,010.

## Why it exists
A neural network calculates with numbers, so text must become numbers first. There are two simple ways, and both are bad.

- **One number per word.** The list never ends: names, typing errors, code, new words. Older systems replaced every unknown word by one token "unknown", and the information was lost.
- **One number per letter or byte.** Nothing is unknown, and the list is tiny. But the text becomes several times longer. The model does work for every token, so it gets slow, and the [[context-window]] fills up.

Pieces of words are the compromise. Frequent text becomes short, and rare text is still possible.

## How it works
The most common method is **byte pair encoding** (BPE). It has a training part, done once, and an encoding part, done for each text.

```flow
Training text > Count neighbour pairs > Join the most frequent pair > Repeat > Ordered list of merges
New text > Split into rough words > Bytes > Apply merges in order > Token numbers
```

### Training
1. Start with the 256 possible bytes as tokens 0 to 255.
2. Count how often each pair of neighbours occurs in the training text.
3. Give the most frequent pair a new number and replace it everywhere. This is one **merge**.
4. Repeat until the vocabulary has the size you want.

### Encoding
1. Split the text into rough words with a fixed pattern. A merge never crosses such a border.
2. Turn each part into bytes.
3. Apply the merges in the order in which they were learned. The earliest merge has the highest priority.

Decoding is simple: look up the bytes of every number and join them. With byte tokens, nothing is lost on the way. Each number then goes to the first layer of the model, which holds one vector per token. That is where an [[embedding]] begins.

## Worked example
Training text: `hand` 5 times, `sand` 4 times, `hands` 3 times, `an` 2 times.

| Step | Counts of the best pairs | New token |
|---|---|---|
| 1 | a+n 14, n+d 12, h+a 8 | `an` |
| 2 | an+d 12, h+an 8, s+an 4 | `and` |
| 3 | h+and 8, s+and 4, d+s 0 | `hand` |
| 4 | s+and 4, hand+s 3 | `sand` |

Why is d+s 0 in step 3? After step 2, the `d` in `hands` is a part of `and`. The pair is now and+s, with the count 3.

Now encode words that the training never saw:

| Word | After the merges | Tokens |
|---|---|---|
| brand | b, r, and | 3 |
| handy | hand, y | 2 |
| hat | h, a, t | 3 |

`hat` is shorter than `brand`, but it needs just as many tokens. Length in letters does not decide. Similarity to the training text does.

## In code
A complete small BPE on bytes: it learns four merges, encodes three texts and decodes them again. If two pairs have the same count, the pair with the smaller numbers wins. For simplicity, it does not split the text into rough words first.

```python
from collections import Counter

def merge(ids, pair, new):
    out, i = [], 0
    while i < len(ids):
        if tuple(ids[i:i + 2]) == pair:
            out.append(new)
            i += 2
        else:
            out.append(ids[i])
            i += 1
    return out

words = [(list(w.encode()), n) for w, n in (("login", 5), ("logs", 4), ("blog", 3), ("sing", 2))]
piece = {i: bytes([i]) for i in range(256)}     # token number -> its bytes
merges = []
for new in range(256, 260):
    count = Counter()
    for ids, n in words:
        for pair in zip(ids, ids[1:]):
            count[pair] += n
    best = min(count, key=lambda p: (-count[p], p))
    merges.append((best, new))
    piece[new] = piece[best[0]] + piece[best[1]]
    words = [(merge(ids, best, new), n) for ids, n in words]
    print(f"merge {new}: {piece[new].decode()} ({count[best]} times)")

for name, text in (("login", "login"), ("logging in", "logging in"), ("e with accent", "\u00e9")):
    ids = list(text.encode())
    for pair, new in merges:                    # the order of learning is the priority
        ids = merge(ids, pair, new)
    same = b"".join(piece[i] for i in ids).decode() == text
    print(f"{name}: {' '.join(map(str, ids))} | same text: {str(same).lower()}")
```

```java
import java.util.*;
import static java.nio.charset.StandardCharsets.*;

public class Main {
    record Pair(int a, int b) {}
    record Word(List<Integer> ids, int n) {}

    static List<Integer> bytes(String s) {      // Latin-1 maps each byte to one char, 0 to 255
        return new String(s.getBytes(UTF_8), ISO_8859_1).chars().boxed().toList();
    }

    static List<Integer> merge(List<Integer> ids, Pair p, int id) {
        var out = new ArrayList<Integer>();
        for (int i = 0; i < ids.size(); i++) {
            boolean hit = i + 1 < ids.size() && ids.get(i) == p.a() && ids.get(i + 1) == p.b();
            out.add(hit ? id : ids.get(i));
            if (hit) i++;
        }
        return out;
    }

    public static void main(String[] args) {
        var words = new ArrayList<>(List.of(new Word(bytes("login"), 5), new Word(bytes("logs"), 4),
            new Word(bytes("blog"), 3), new Word(bytes("sing"), 2)));
        var piece = new ArrayList<String>();    // token number -> its bytes, as Latin-1 text
        for (char c = 0; c < 256; c++) piece.add(String.valueOf(c));
        var merges = new ArrayList<Pair>();
        for (int id = 256; id < 260; id++) {
            var count = new HashMap<Pair, Integer>();
            for (Word w : words)
                for (int i = 1; i < w.ids().size(); i++)
                    count.merge(new Pair(w.ids().get(i - 1), w.ids().get(i)), w.n(), Integer::sum);
            Pair best = Collections.min(count.keySet(),
                Comparator.<Pair>comparingInt(p -> -count.get(p))
                .thenComparingInt(Pair::a).thenComparingInt(Pair::b));
            merges.add(best);
            piece.add(piece.get(best.a()) + piece.get(best.b()));
            int fresh = id;
            words.replaceAll(w -> new Word(merge(w.ids(), best, fresh), w.n()));
            System.out.printf("merge %d: %s (%d times)%n", id, piece.get(id), count.get(best));
        }
        String[][] tests = {{"login", "login"}, {"logging in", "logging in"},
            {"e with accent", "\u00e9"}};
        for (String[] t : tests) {
            List<Integer> ids = bytes(t[1]);    // the order of learning is the priority
            for (int m = 0; m < merges.size(); m++) ids = merge(ids, merges.get(m), 256 + m);
            var text = new StringBuilder();
            var shown = new StringJoiner(" ");
            for (int id : ids) { text.append(piece.get(id)); shown.add("" + id); }
            boolean same = new String(text.toString().getBytes(ISO_8859_1), UTF_8).equals(t[1]);
            System.out.println(t[0] + ": " + shown + " | same text: " + same);
        }
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <string>
#include <vector>

using Ids = std::vector<int>;
using Pair = std::pair<int, int>;

Ids bytes(const std::string& s) {               // unsigned char: a plain char may be negative
    return Ids(reinterpret_cast<const unsigned char*>(s.data()),
               reinterpret_cast<const unsigned char*>(s.data()) + s.size());
}

Ids merge(const Ids& ids, Pair p, int id) {
    Ids out;
    for (size_t i = 0; i < ids.size(); i++) {
        bool hit = i + 1 < ids.size() && ids[i] == p.first && ids[i + 1] == p.second;
        out.push_back(hit ? id : ids[i]);
        if (hit) i++;
    }
    return out;
}

int main() {
    std::vector<std::pair<Ids, int>> words = {
        {bytes("login"), 5}, {bytes("logs"), 4}, {bytes("blog"), 3}, {bytes("sing"), 2}};
    std::vector<std::string> piece;             // token number -> its bytes
    for (int i = 0; i < 256; i++) piece.emplace_back(1, static_cast<char>(i));
    std::vector<Pair> merges;
    for (int id = 256; id < 260; id++) {
        std::map<Pair, int> count;              // sorted by pair, so the first maximum wins a tie
        for (auto& [ids, n] : words)
            for (size_t i = 1; i < ids.size(); i++) count[{ids[i - 1], ids[i]}] += n;
        Pair best = count.begin()->first;
        for (auto& [p, n] : count) if (n > count[best]) best = p;
        merges.push_back(best);
        piece.push_back(piece[best.first] + piece[best.second]);
        for (auto& w : words) w.first = merge(w.first, best, id);
        std::cout << "merge " << id << ": " << piece.back() << " (" << count[best] << " times)\n";
    }
    std::vector<std::pair<std::string, std::string>> tests = {
        {"login", "login"}, {"logging in", "logging in"}, {"e with accent", "\xc3\xa9"}};
    for (auto& [name, text] : tests) {
        Ids ids = bytes(text);                  // the order of learning is the priority
        for (size_t m = 0; m < merges.size(); m++) ids = merge(ids, merges[m], 256 + int(m));
        std::string back;
        std::cout << name << ":";
        for (int id : ids) { back += piece[id]; std::cout << " " << id; }
        std::cout << " | same text: " << std::boolalpha << (back == text) << "\n";
    }
}
```

```go
package main

import "fmt"

func bytes(s string) (ids []int) {
	for _, b := range []byte(s) { // a range over the string itself would give code points
		ids = append(ids, int(b))
	}
	return
}
func merge(ids []int, pair, id int) (out []int) { // a pair is one number: first * 1000 + second
	for i := 0; i < len(ids); i++ {
		next := ids[i]
		if i+1 < len(ids) && ids[i]*1000+ids[i+1] == pair {
			next, i = id, i+1 // the pair is used up, so skip its second half
		}
		out = append(out, next)
	}
	return
}
func main() {
	times := []int{5, 4, 3, 2}
	words := [][]int{bytes("login"), bytes("logs"), bytes("blog"), bytes("sing")}
	piece, merges := []string{}, []int{} // piece: token number -> its bytes
	for i := range 256 {
		piece = append(piece, string([]byte{byte(i)}))
	}
	for id := 256; id < 260; id++ {
		count, best := map[int]int{}, 0
		for w, ids := range words {
			for i := 1; i < len(ids); i++ {
				p := ids[i-1]*1000 + ids[i]
				count[p] += times[w]
				if count[p] > count[best] || count[p] == count[best] && p < best {
					best = p
				}
			}
		}
		merges, piece = append(merges, best), append(piece, piece[best/1000]+piece[best%1000])
		for w := range words {
			words[w] = merge(words[w], best, id)
		}
		fmt.Printf("merge %d: %s (%d times)\n", id, piece[id], count[best])
	}
	names := []string{"login", "logging in", "e with accent"}
	for t, text := range []string{"login", "logging in", "\u00e9"} {
		ids, shown, back := bytes(text), "", ""
		for m, pair := range merges { // the order of learning is the priority
			ids = merge(ids, pair, 256+m)
		}
		for _, id := range ids {
			shown, back = shown+fmt.Sprint(" ", id), back+piece[id]
		}
		fmt.Printf("%s:%s | same text: %t\n", names[t], shown, back == text)
	}
}
```

```js
const bytes = (s) => [...Buffer.from(s, 'utf8')];

function merge(ids, [a, b], id) {
  const out = [];
  for (let i = 0; i < ids.length; i++) {
    if (ids[i] === a && ids[i + 1] === b) { out.push(id); i++; } else out.push(ids[i]);
  }
  return out;
}

let words = [['login', 5], ['logs', 4], ['blog', 3], ['sing', 2]].map(([w, n]) => [bytes(w), n]);
const piece = Array.from({ length: 256 }, (_, i) => [i]);   // token number -> its bytes
const merges = [];
for (let id = 256; id < 260; id++) {
  const count = new Map();              // text keys: two equal arrays are different Map keys
  for (const [ids, n] of words) {
    for (let i = 1; i < ids.length; i++) {
      const key = ids[i - 1] + ',' + ids[i];
      count.set(key, (count.get(key) ?? 0) + n);
    }
  }
  const [best, times] = [...count]
    .map(([key, n]) => [key.split(',').map(Number), n])
    .sort(([p, n], [q, m]) => m - n || p[0] - q[0] || p[1] - q[1])[0];
  merges.push(best);
  piece.push([...piece[best[0]], ...piece[best[1]]]);
  words = words.map(([ids, n]) => [merge(ids, best, id), n]);
  console.log(`merge ${id}: ${Buffer.from(piece[id])} (${times} times)`);
}

const tests = [['login', 'login'], ['logging in', 'logging in'], ['e with accent', '\u00e9']];
for (const [name, text] of tests) {
  let ids = bytes(text);                // the order of learning is the priority
  merges.forEach((pair, m) => { ids = merge(ids, pair, 256 + m); });
  const same = Buffer.from(ids.flatMap((id) => piece[id])).toString('utf8') === text;
  console.log(`${name}: ${ids.join(' ')} | same text: ${same}`);
}
```

```output
merge 256: lo (12 times)
merge 257: log (12 times)
merge 258: in (7 times)
merge 259: login (5 times)
login: 259 | same text: true
logging in: 257 103 258 103 32 258 | same text: true
e with accent: 195 169 | same text: true
```

**What differs between the languages.** BPE works on UTF-8 bytes, and "length" means something else in each language. For the one letter `é`, `len` gives 1 in Python and 2 in Go. Java and JavaScript give 1, and `std::string::size` in C++ gives 2 for UTF-8 text. For most emoji, Python says 1, and Java and JavaScript say 2 (UTF-16 units). UTF-8 needs 4 bytes. None of these numbers is the token count.

## What goes wrong
- **Tokens are estimated from letters.** "4 letters per token" is only about right for English. The Hindi word हिन्दी has 6 code points and 18 bytes in UTF-8, so in the worst case it needs 18 tokens. Count with the tokenizer of your model before you promise a price or a limit.
- **Text is cut at a token border.** One letter can be spread over several tokens. If you decode a cut list, or a stream token by token, you see the sign � for broken UTF-8. Keep incomplete bytes until the next token arrives.
- **The wrong tokenizer or chat template is used.** The numbers are valid, but they mean other pieces, so the model gets nonsense. Always load the tokenizer together with the model.
- **A user types a special token.** Text such as `<|endoftext|>` in user input must be encoded as normal text. If it becomes the real control token, a user can fake the end of a message. See [[prompt-injection]].

| Vocabulary | Effect |
|---|---|
| Small | More tokens per text, slower generation, smaller first and last layer |
| Large | Fewer tokens per text, more parameters, more rare tokens that are poorly trained |

## One level deeper
**Real sizes.** GPT-2 has 50,257 tokens: 256 bytes, 50,000 merges and one special token. The later OpenAI vocabularies `cl100k_base` and `o200k_base` have about 100,000 and 200,000. A larger list helps most for languages other than English.

**The space belongs to the word.** In GPT-style tokenizers, " login" with a space in front is another token than "login". This is why a prompt that ends with a space can give worse results: the model now has to continue with a word without its usual space.

**Numbers are cut in odd places.** The pattern of `cl100k_base` takes digits in groups of at most three, from the left. So 12345 becomes 123 and 45, while 345 alone is one token. The same digit has a different place value each time. This is one reason why models make mistakes in long additions. Let a tool calculate.

**Other methods.** WordPiece, used by BERT, prefers a pair that is frequent *compared with its two parts*, not only frequent. It encodes by taking the longest matching piece from the left. A word that it cannot build becomes `[UNK]` (unknown), so here text can get lost. The Unigram method starts with a large list and removes pieces that help least. SentencePiece is a library that offers BPE and Unigram, and it treats the space as a normal sign.

**The subtle point.** The tokenizer is trained before the model, often on different data. A piece can be frequent there and almost absent in the model's own training text. Its vector is then nearly untrained, and the model behaves strangely when it meets this token. Such *glitch tokens* were found in GPT-2 and GPT-3.

## Check yourself
? Why do models not simply use one token per word?
! The list would never be complete. New words, names and typing errors would become "unknown". Pieces of words can represent everything with a fixed list.

? The merges are, in this order: a+t, c+at, h+at. How is `chat` encoded?
! First a+t gives c, h, at. The second rule needs c directly before at, but h stands between them. The third rule gives c, hat. So there are two tokens.

? Why is it hard for a model to count the letter r in a word?
! It receives token numbers, not letters. A word of ten letters may be two numbers. The model can only know the spelling if it learned it from the training text.

? You translate your prompts from English into Hindi. The meaning is the same, but the bill doubles. Why?
! The tokenizer saw less Hindi than English in its training, so fewer Hindi pieces are in the vocabulary. The same meaning needs more tokens, and you pay per token. Measure it, and compare with a model that has a larger or more multilingual vocabulary.
