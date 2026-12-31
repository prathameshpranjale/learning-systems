short: A trie stores words letter by letter in a tree. Words with the same beginning share the same path, so one short walk answers a question about all words with this prefix.
lessons: dsa/8, networks/12, storage-engines/9
---
## In plain words
Think of a telephone menu. "For English press 1. For orders press 2. For the status of an order press 3." Each key takes you one step deeper, and everybody who pressed 1, 2 stands at the same point, whatever they press next.

A **trie** (usually said like "try") works like this with letters. It is a tree in which each edge carries one letter, and the path from the root to a node spells the beginning of a word, a **prefix**. A mark on a node says "a complete word ends here". All words with the same prefix share the same first nodes.

## Why it exists
A [[hash-table]] answers "is `card` in the list?" very fast. But it cannot answer "which words start with `car`?". A good hash function sends `card` and `care` to places that have nothing to do with each other. You would have to look at every word.

A sorted list can do it: a [[binary-search]] finds the first word with the prefix, and the others follow. This is a good solution for fixed data. But each comparison may read many letters again, and an insert moves elements.

A trie reads each letter of the question once. Its cost depends on the length of the word and not on the number of words. `card` always needs four steps.

## How it works
Here are the words `car`, `card`, `care`, `cat` and `dog`. A `*` marks the end of a word.

```tree
root
  c
    a
      r*
        d*
        e*
      t*
  d
    o
      g*
```

A node does not need to store its own word. Its position in the tree is the word. It stores three things:

- **Children**: a table from the next letter to the next node.
- **End mark**: true if a word ends here. Without it, you could not know that `car` is a word and `ca` is not.
- Often a **count** or a value, for example how many words pass through this node.

### The operations
1. **Insert.** Start at the root. For each letter, go to the child. If it does not exist, create it. Mark the last node.
2. **Search.** Walk in the same way. A missing child means "no". At the last letter, the end mark decides.
3. **Prefix question.** Walk to the end of the prefix. If you arrive, words with this prefix exist. The subtree below holds all of them. To list them, use a preorder [[tree-traversal|traversal]] that visits the children in letter order. The output is then sorted.
4. **Delete.** Remove the end mark. Then remove nodes that no other word needs, from the end of the word upwards.

### Longest matching prefix
Walk along a text and remember the last end mark that you passed. When you cannot go on, this mark is the longest stored word at the beginning of the text. In the picture, `cards` gives `card`, and `carbon` gives `car`. Routers use exactly this question.

## Worked example
Insert `to`, `tea`, `ten`, `in`, `inn` into an empty trie.

| Word | Path that exists | New nodes | Nodes in total |
|---|---|---|---|
| to | none | t, o | 2 |
| tea | t | e, a | 4 |
| ten | t, e | n | 5 |
| in | none | i, n | 7 |
| inn | i, n | n | 8 |

The words have 2 + 3 + 3 + 2 + 3 = 13 letters. The trie needs 8 nodes, because 5 letters are shared.

Fewer nodes than letters sounds like less memory. It is not. With an array of 26 pointers of 8 bytes, one node takes at least 208 bytes. The eight nodes, without the root, take 1,664 bytes to store 13 letters.

## In code
Each node counts how many words pass through it, so the number of words with a prefix is known without visiting them. One function `walk` answers two questions: where does this prefix end, and what was the last complete word on the way? The program handles the letters a to z.

```python
class Node:
    def __init__(self):
        self.next, self.count, self.end = {}, 0, False

def insert(root, word):                     # the word must be new
    node = root
    for c in word:
        node = node.next.setdefault(c, Node())
        node.count += 1                     # one more word passes here
    node.end = True

def walk(root, text):
    """The node at the end of text (or None), and the longest word at its beginning."""
    node, best = root, 0
    for i, c in enumerate(text):
        node = node.next.get(c)
        if node is None:
            break
        if node.end:
            best = i + 1
    return node, text[:best]

def words(node, prefix):
    found = [prefix] if node.end else []
    for c in sorted(node.next):             # sorted children give sorted words
        found += words(node.next[c], prefix + c)
    return found

root = Node()
for w in ["dog", "cat", "card", "car", "care"]:
    insert(root, w)
print("all words:", *words(root, ""))
for prefix in ["ca", "car", "cow"]:
    node, _ = walk(root, prefix)
    if node is None:
        print(prefix + ": no word begins like this")
    else:
        kind = "a word" if node.end else "only a prefix"
        print(f"{prefix}: {kind}, {node.count} words begin with it:", *words(node, prefix))
for text in ["cards", "carbon", "bird"]:
    print("longest word at the start of", text + ":", walk(root, text)[1] or "none")
```

```java
import java.util.*;

public class Main {
    static class Node {
        final Map<Character, Node> next = new TreeMap<>();   // keeps the letters sorted
        int count;
        boolean end;
    }

    static void insert(Node root, String word) {             // the word must be new
        Node node = root;
        for (char c : word.toCharArray()) {
            node = node.next.computeIfAbsent(c, k -> new Node());
            node.count++;                                    // one more word passes here
        }
        node.end = true;
    }

    /** node: the end of the text, or null. longest: the longest word at its beginning. */
    record Result(Node node, String longest) {}

    static Result walk(Node root, String text) {
        Node node = root;
        int best = 0;
        for (int i = 0; i < text.length(); i++) {
            node = node.next.get(text.charAt(i));
            if (node == null) break;
            if (node.end) best = i + 1;
        }
        return new Result(node, text.substring(0, best));
    }

    static String words(Node node, String prefix) {
        var out = new StringBuilder(node.end ? " " + prefix : "");
        node.next.forEach((c, child) -> out.append(words(child, prefix + c)));
        return out.toString();
    }

    public static void main(String[] args) {
        Node root = new Node();
        for (String w : List.of("dog", "cat", "card", "car", "care")) insert(root, w);
        System.out.println("all words:" + words(root, ""));
        for (String prefix : List.of("ca", "car", "cow")) {
            Node node = walk(root, prefix).node();
            System.out.println(prefix + (node == null ? ": no word begins like this"
                : (node.end ? ": a word, " : ": only a prefix, ") + node.count
                    + " words begin with it:" + words(node, prefix)));
        }
        for (String text : List.of("cards", "carbon", "bird")) {
            String word = walk(root, text).longest();
            System.out.println("longest word at the start of " + text + ": "
                + (word.isEmpty() ? "none" : word));
        }
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <string>

struct Node {
    std::map<char, Node> next;              // sorted children, owned by this node
    int count = 0;
    bool end = false;
};
void insert(Node& root, const std::string& word) {      // the word must be new
    Node* node = &root;
    for (char c : word) {
        node = &node->next[c];              // [] creates a missing child
        node->count++;                      // one more word passes here
    }
    node->end = true;
}

struct Result { const Node* node; std::string longest; };

// The node at the end of text (or null), and the longest word at its beginning
Result walk(const Node& root, const std::string& text) {
    const Node* node = &root;
    size_t best = 0;
    for (size_t i = 0; i < text.size(); i++) {
        auto it = node->next.find(text[i]);
        if (it == node->next.end()) return {nullptr, text.substr(0, best)};
        node = &it->second;
        if (node->end) best = i + 1;
    }
    return {node, text.substr(0, best)};
}

std::string words(const Node& node, const std::string& prefix) {
    std::string out = node.end ? " " + prefix : "";
    for (const auto& [c, child] : node.next) out += words(child, prefix + c);
    return out;
}

int main() {
    Node root;
    for (auto w : {"dog", "cat", "card", "car", "care"}) insert(root, w);
    std::cout << "all words:" << words(root, "") << "\n";
    for (std::string prefix : {"ca", "car", "cow"}) {
        const Node* node = walk(root, prefix).node;
        if (!node) std::cout << prefix << ": no word begins like this\n";
        else std::cout << prefix << (node->end ? ": a word, " : ": only a prefix, ") << node->count
                       << " words begin with it:" << words(*node, prefix) << "\n";
    }
    for (std::string text : {"cards", "carbon", "bird"}) {
        std::string word = walk(root, text).longest;
        std::cout << "longest word at the start of " << text << ": "
                  << (word.empty() ? "none" : word) << "\n";
    }
}
```

```go
package main

import "cmp"
import "fmt"

type Node struct {
	next  [26]*Node // a place for each letter from a to z
	count int
	end   bool
}

func (n *Node) insert(word string) { // the word must be new
	for _, c := range word {
		if n.next[c-'a'] == nil {
			n.next[c-'a'] = &Node{}
		}
		n = n.next[c-'a']
		n.count++ // one more word passes here
	}
	n.end = true
}

// The node at the end of text (or nil), and the longest word at its beginning
func (n *Node) walk(text string) (_ *Node, longest string) {
	for i := 0; i < len(text) && n != nil; i++ {
		if n = n.next[text[i]-'a']; n != nil && n.end {
			longest = text[:i+1]
		}
	}
	return n, longest
}

func (n *Node) words(prefix string) (out string) {
	if n.end {
		out = " " + prefix
	}
	for i, child := range n.next {
		if child != nil {
			out += child.words(prefix + string(rune('a'+i)))
		}
	}
	return out
}

func main() {
	root := &Node{}
	for _, w := range []string{"dog", "cat", "card", "car", "care"} {
		root.insert(w)
	}
	fmt.Println("all words:" + root.words(""))
	for _, p := range []string{"ca", "car", "cow"} {
		if n, _ := root.walk(p); n == nil {
			fmt.Println(p + ": no word begins like this")
		} else {
			kind := map[bool]string{true: "a word", false: "only a prefix"}[n.end]
			fmt.Printf("%s: %s, %d words begin with it:%s\n", p, kind, n.count, n.words(p))
		}
	}
	for _, text := range []string{"cards", "carbon", "bird"} {
		_, word := root.walk(text)
		fmt.Printf("longest word at the start of %s: %s\n", text, cmp.Or(word, "none"))
	}
}
```

```js
class Node {
  next = new Map();
  count = 0;
  end = false;
}

function insert(root, word) {              // the word must be new
  let node = root;
  for (const c of word.split('')) {        // the same units as text[i] in walk
    if (!node.next.has(c)) node.next.set(c, new Node());
    node = node.next.get(c);
    node.count++;                          // one more word passes here
  }
  node.end = true;
}

// The node at the end of text (or undefined), and the longest word at its beginning
function walk(root, text) {
  let node = root, best = 0;
  for (let i = 0; i < text.length; i++) {
    node = node.next.get(text[i]);
    if (!node) break;
    if (node.end) best = i + 1;
  }
  return { node, longest: text.slice(0, best) };
}

function words(node, prefix) {
  const found = node.end ? [prefix] : [];
  for (const c of [...node.next.keys()].sort()) {   // a Map keeps the order of insertion
    found.push(...words(node.next.get(c), prefix + c));
  }
  return found;
}

const root = new Node();
for (const w of ['dog', 'cat', 'card', 'car', 'care']) insert(root, w);
console.log('all words:', ...words(root, ''));
for (const prefix of ['ca', 'car', 'cow']) {
  const { node } = walk(root, prefix);
  if (!node) { console.log(prefix + ': no word begins like this'); continue; }
  const kind = node.end ? 'a word' : 'only a prefix';
  console.log(`${prefix}: ${kind}, ${node.count} words begin with it:`, ...words(node, prefix));
}
for (const text of ['cards', 'carbon', 'bird']) {
  console.log(`longest word at the start of ${text}:`, walk(root, text).longest || 'none');
}
```

```output
all words: car card care cat dog
ca: only a prefix, 4 words begin with it: car card care cat
car: a word, 3 words begin with it: car card care
cow: no word begins like this
longest word at the start of cards: card
longest word at the start of carbon: car
longest word at the start of bird: none
```

**What differs between the languages.** The Go version uses an array of 26 pointers. It is fast and already sorted, but a capital letter would crash it. The other four use a map per node, which accepts every character. But one step is not always one visible character: C++ steps through bytes, Java and JavaScript through 16-bit units, and Python through Unicode code points. Python dictionaries and JavaScript maps keep the order of insertion, so the program sorts the letters. `TreeMap` and `std::map` are always sorted.

## What goes wrong
- **No end mark.** `ca` is reported as a word because the path exists. "The path exists" and "a word ends here" are two different answers.
- **Memory explodes.** Ten million nodes with 26 pointers each need more than 2 GB. Use a small map or a sorted array per node, or a compressed trie as described below.
- **Delete cuts too much.** Someone deletes `car` and removes its node, and `card` and `care` are gone as well. Clear the end mark first. Remove a node only if it has no children and no end mark.
- **Autocomplete lists the whole subtree.** After one letter, thousands of words lie below. Store the best few suggestions in each node, and update them when you rebuild the trie.
- **Letters are not bytes.** Accents, emoji and capital letters do not fit into `c - 'a'`. Normalise the text first, or build the trie over UTF-8 bytes with up to 256 children.

| Choose | When |
|---|---|
| [[hash-table]] | Only complete words are looked up |
| Sorted array | Prefix questions, and the data seldom changes |
| Trie | Prefix questions, longest match, or many patterns against one text |

## One level deeper
**Compressed tries.** Long words create chains of nodes with one child each. A **radix tree** joins such a chain into one node that holds several letters. It never joins past an end mark. In the worked example, `i` and `n` would become one node `in`, and the last `n` of `inn` stays a separate node below it. If a new word leaves the chain in the middle, the node is split again. A radix tree with n words has at most about 2n nodes, no matter how long the words are.

**Adaptive nodes.** The *adaptive radix tree* reads one byte per level and gives a node 4, 16, 48 or 256 places, as many as it needs. DuckDB uses it for its indexes.

**Routing.** A router must find the **longest** prefix that matches an address. The letters are now bits. If the table contains 10.0.0.0/8 and 10.1.0.0/16, the address 10.1.2.3 matches both, and the longer one wins. A normal hash table cannot do this with one lookup. The Linux kernel stores its IPv4 routes in a compressed trie (`fib_trie`). See [[routing|IP routing]].

**Search engines.** Lucene keeps a small index of term prefixes in front of its term dictionary, the sorted word list of an [[inverted-index]]. For many years this was a *finite state transducer*, which shares common beginnings, as a trie does, and also common endings. Since version 10.3 it is a specialised trie.

**The subtle point.** "O(L), independent of the number of words" counts letters, not time. Each step follows a pointer to another place in memory, which can be a cache miss of about 100 ns. A hash table also reads all L letters to compute the hash, but then needs only one or two such jumps. So for complete words the hash table usually wins. A trie wins when it can stop early, or when it answers a question that a hash table cannot.

## Check yourself
? What is the end mark for?
! It separates complete words from prefixes. After inserting `card`, the path for `car` exists, but `car` is a word only if somebody inserted it.

? How long does a search for a word of 6 letters take in a trie with 50 million words?
! At most 6 steps. The number of words does not matter. It only decides how much memory the trie needs.

? You must check 5,000 forbidden words against a long text. Why is a trie better than 5,000 separate searches?
! One walk from each position checks all words at the same time, and it stops as soon as no word continues like this. The Aho-Corasick algorithm adds links between the nodes, so that the text is read only once.

? Your autocomplete is fast for `inter` and slow for `i`. The walk is shorter for `i`. Why is it slower?
! The walk is not the cost. The program then collects all words in the subtree, and the one below `i` is huge. Store the top suggestions in each node, or stop after a fixed number of results.
