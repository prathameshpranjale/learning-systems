short: A skip list is a sorted linked list with express lanes above it. Each element gets a random height, so a search jumps over most elements and needs O(log n) steps on average.
lessons: caching/11, storage-engines/7, java/9
---
## In plain words
A city has a slow train that stops at every station, and an express train that stops at every fourth one. To reach a far station, you take the express as far as it helps, and then change to the slow train.

A **skip list** is a sorted [[linked-list]] with such express lanes. The lowest lane contains all elements. Each higher lane contains only some of the elements of the lane below. A search starts in the highest lane, runs to the right, and goes down when the next element would be too far. Which elements stand in the higher lanes is decided by chance, when they are inserted.

## Why it exists
A sorted array has fast [[binary-search]], but an insert moves all later elements. A linked list has cheap inserts, but finding the place is O(n).

A balanced search tree solves both problems. The price is complicated code: after a change it must rotate nodes, and the rotations can touch nodes far away from the change. With many threads this is worse, because readers must not see a half-finished rotation.

William Pugh described the skip list in 1990 as a simpler way. It uses **random heights**, so that a bad shape is very unlikely. An insert changes only the links next to the new element.

## How it works
Eight keys, with lanes above them. A dot means that the key does not have this lane.

```cells
Lane 3: ., ., ., *31, ., ., ., .
Lane 2: ., *12, ., *31, ., *58, ., .
Lane 1: 5, 12, 20, 31, 44, 58, 63, 77
```

Each node has an array of **next** pointers, one for each of its lanes. Node 31 has three, node 44 has one. A **head** node without a key stands at the left and belongs to every lane.

### Search
1. Start at the head, in the highest lane.
2. While the next key in this lane is smaller than the target, move to it.
3. Otherwise go one lane down, at the same node.
4. In lane 1, the next node is the target, or the target does not exist.

This is the search for 63:

```graph
node Head, lane 3 0 0
node 31, lane 3 1 0
node 31, lane 2 1 1
node 58, lane 2 2 1
node 58, lane 1 2 2
node 63, lane 1 3 2 store
Head, lane 3 -> 31, lane 3: right
31, lane 3 -> 31, lane 2: down
31, lane 2 -> 58, lane 2: right
58, lane 2 -> 58, lane 1: down
58, lane 1 -> 63, lane 1: found
```

### Insert
1. Search for the key. In each lane, remember the node where you went down. These are the nodes **before** the new one.
2. Choose the height. Start with 1. Throw a coin: with probability p, add one lane and throw again. Otherwise stop.
3. In each lane of the new node, link it in after the remembered node.

Delete works the same way: find the nodes before it, and let them point past it. No other node changes.

## Worked example
Search 63 in the picture. "Compared" means that the program reads this key.

| Lane | Compared | Decision |
|---|---|---|
| 3 | 31 | smaller, move to 31. The lane ends, go down |
| 2 | 58 | smaller, move to 58. The lane ends, go down |
| 1 | 63 | not smaller, stop. It is equal: found |

Three keys were compared. A plain linked list would compare 5, 12, 20, 31, 44, 58, 63: seven.

Now insert 50, and the coin gives height 2.

| Lane | Node before | Links afterwards |
|---|---|---|
| 3 | 31 | no change |
| 2 | 31 | 31 to 50, 50 to 58 |
| 1 | 44 | 44 to 50, 50 to 58 |

Four links were written.

## In code
A skip list with p = 1/2. The random numbers come from a small generator inside the program, so that every run gives the same lanes. The second list gets the keys 1 to 1,000 in **sorted** order, the input that turns a simple search tree into a chain.

```python
MAX = 16
seed = 24

def height():
    global seed
    h = 1
    while h < MAX:
        seed = (seed * 75 + 74) % 65537
        if seed >= 32768:                   # the coin says stop, p is about 1/2
            break
        h += 1
    return h

class Node:
    def __init__(self, key, h):
        self.key, self.next = key, [None] * h

class SkipList:
    def __init__(self):
        self.head = Node(None, MAX)

    def search(self, key):
        """The nodes before the key in each lane, and all keys that were compared."""
        node, before, compared = self.head, [None] * MAX, []
        for lane in reversed(range(MAX)):
            while node.next[lane]:
                compared.append(node.next[lane].key)
                if node.next[lane].key >= key:
                    break
                node = node.next[lane]      # to the right
            before[lane] = node             # and one lane down
        return before, compared

    def insert(self, key):
        before, _ = self.search(key)
        node = Node(key, height())
        for lane in range(len(node.next)):
            node.next[lane] = before[lane].next[lane]
            before[lane].next[lane] = node

    def lane(self, i):
        node = self.head.next[i]
        while node:
            yield node.key
            node = node.next[i]

s = SkipList()
for k in [40, 10, 30, 50, 20, 70, 60, 80]:
    s.insert(k)
for i in (2, 1, 0):
    print(f"lane {i + 1}:", *s.lane(i))
print("search 60 compares:", *s.search(60)[1])
big = SkipList()
for k in range(1, 1001):
    big.insert(k)
total = sum(len(big.search(k)[1]) for k in range(1, 1001))
print("1000 sorted keys, 1000 searches:", total, "comparisons")
```

```java
import java.util.*;

public class Main {
    static final int MAX = 16;
    static int seed = 24;

    static int height() {
        for (int h = 1; h < MAX; h++) {
            seed = (seed * 75 + 74) % 65537;
            if (seed >= 32768) return h;            // the coin says stop, p is about 1/2
        }
        return MAX;
    }

    static class Node {
        final int key; final Node[] next;
        Node(int key, int h) { this.key = key; next = new Node[h]; }
    }

    static class SkipList {
        final Node head = new Node(0, MAX);         // its key is never read
        final Node[] before = new Node[MAX];        // result of the last search

        List<Integer> search(int key) {             // returns all keys that were compared
            var compared = new ArrayList<Integer>();
            Node node = head;
            for (int lane = MAX - 1; lane >= 0; lane--) {
                for (Node n; (n = node.next[lane]) != null; node = n) {     // to the right
                    compared.add(n.key);
                    if (n.key >= key) break;
                }
                before[lane] = node;                // and one lane down
            }
            return compared;
        }
        void insert(int key) {
            search(key);
            Node node = new Node(key, height());
            for (int lane = 0; lane < node.next.length; lane++) {
                node.next[lane] = before[lane].next[lane];
                before[lane].next[lane] = node;
            }
        }
        List<Integer> lane(int i) {
            var keys = new ArrayList<Integer>();
            for (Node n = head.next[i]; n != null; n = n.next[i]) keys.add(n.key);
            return keys;
        }
    }

    static String show(List<Integer> list) { return list.toString().replaceAll("[\\[\\],]", ""); }

    public static void main(String[] args) {
        var s = new SkipList();
        for (int k : new int[]{40, 10, 30, 50, 20, 70, 60, 80}) s.insert(k);
        for (int i = 2; i >= 0; i--) System.out.println("lane " + (i + 1) + ": " + show(s.lane(i)));
        System.out.println("search 60 compares: " + show(s.search(60)));
        var big = new SkipList();
        for (int k = 1; k <= 1000; k++) big.insert(k);
        int total = 0;
        for (int k = 1; k <= 1000; k++) total += big.search(k).size();
        System.out.println("1000 sorted keys, 1000 searches: " + total + " comparisons");
    }
}
```

```cpp
#include <array>
#include <deque>
#include <iostream>
#include <vector>

constexpr int MAX = 16;
int seed = 24;

int height() {
    for (int h = 1; h < MAX; h++) {
        seed = (seed * 75 + 74) % 65537;
        if (seed >= 32768) return h;                // the coin says stop, p is about 1/2
    }
    return MAX;
}

struct Node { int key; std::vector<Node*> next; };

struct SkipList {
    std::deque<Node> nodes{Node{0, std::vector<Node*>(MAX)}};   // owns all nodes, first the head
    std::array<Node*, MAX> before{};                // result of the last search

    std::vector<int> search(int key) {              // returns all keys that were compared
        std::vector<int> compared;
        Node* node = &nodes.front();
        for (int lane = MAX - 1; lane >= 0; lane--) {
            while (Node* n = node->next[lane]) {
                compared.push_back(n->key);
                if (n->key >= key) break;
                node = n;                           // to the right
            }
            before[lane] = node;                    // and one lane down
        }
        return compared;
    }
    void insert(int key) {
        search(key);
        const int h = height();
        Node* node = &nodes.emplace_back(Node{key, std::vector<Node*>(h)});
        for (int lane = 0; lane < h; lane++) {
            node->next[lane] = before[lane]->next[lane];
            before[lane]->next[lane] = node;
        }
    }
    void show_lane(int i) const {
        std::cout << "lane " << i + 1 << ":";
        for (Node* n = nodes.front().next[i]; n; n = n->next[i]) std::cout << " " << n->key;
        std::cout << "\n";
    }
};

int main() {
    SkipList s, big;
    for (int k : {40, 10, 30, 50, 20, 70, 60, 80}) s.insert(k);
    for (int i = 2; i >= 0; i--) s.show_lane(i);
    std::cout << "search 60 compares:";
    for (int k : s.search(60)) std::cout << " " << k;
    std::cout << "\n";
    for (int k = 1; k <= 1000; k++) big.insert(k);
    size_t total = 0;
    for (int k = 1; k <= 1000; k++) total += big.search(k).size();
    std::cout << "1000 sorted keys, 1000 searches: " << total << " comparisons\n";
}
```

```go
package main

import "fmt"
import "strings"

const maxLanes = 16

var seed = 24

func height() int {
	for h := 1; h < maxLanes; h++ {
		seed = (seed*75 + 74) % 65537
		if seed >= 32768 {
			return h // the coin says stop, p is about 1/2
		}
	}
	return maxLanes
}

type Node struct {
	key  int
	next []*Node
}

// The nodes before the key in each lane, and all keys that were compared
func (head *Node) search(key int) (before [maxLanes]*Node, compared []int) {
	node := head
	for lane := maxLanes - 1; lane >= 0; lane-- {
		for n := node.next[lane]; n != nil; n = node.next[lane] {
			compared = append(compared, n.key)
			if n.key >= key {
				break
			}
			node = n // to the right
		}
		before[lane] = node // and one lane down
	}
	return
}

func build(keys []int) *Node {
	head := &Node{next: make([]*Node, maxLanes)}
	for _, key := range keys {
		before, _ := head.search(key)
		node := &Node{key, make([]*Node, height())}
		for lane := range node.next {
			node.next[lane], before[lane].next[lane] = before[lane].next[lane], node
		}
	}
	return head
}

func main() {
	s := build([]int{40, 10, 30, 50, 20, 70, 60, 80})
	for i := 2; i >= 0; i-- {
		fmt.Printf("lane %d:", i+1)
		for n := s.next[i]; n != nil; n = n.next[i] {
			fmt.Print(" ", n.key)
		}
		fmt.Println()
	}
	_, compared := s.search(60)
	fmt.Println("search 60 compares:", strings.Trim(fmt.Sprint(compared), "[]"))
	keys, total := make([]int, 1000), 0
	for i := range keys {
		keys[i] = i + 1
	}
	big := build(keys)
	for _, k := range keys {
		_, compared := big.search(k)
		total += len(compared)
	}
	fmt.Println("1000 sorted keys, 1000 searches:", total, "comparisons")
}
```

```js
const MAX = 16;
let seed = 24;

function height() {
  for (let h = 1; h < MAX; h++) {
    seed = (seed * 75 + 74) % 65537;
    if (seed >= 32768) return h;            // the coin says stop, p is about 1/2
  }
  return MAX;
}

const newNode = (key, h) => ({ key, next: new Array(h).fill(null) });

class SkipList {
  head = newNode(null, MAX);

  // The nodes before the key in each lane, and all keys that were compared
  search(key) {
    const before = [], compared = [];
    let node = this.head;
    for (let lane = MAX - 1; lane >= 0; lane--) {
      while (node.next[lane]) {
        compared.push(node.next[lane].key);
        if (node.next[lane].key >= key) break;
        node = node.next[lane];             // to the right
      }
      before[lane] = node;                  // and one lane down
    }
    return { before, compared };
  }
  insert(key) {
    const { before } = this.search(key), node = newNode(key, height());
    for (let lane = 0; lane < node.next.length; lane++) {
      node.next[lane] = before[lane].next[lane];
      before[lane].next[lane] = node;
    }
  }
  lane(i) {
    const keys = [];
    for (let n = this.head.next[i]; n; n = n.next[i]) keys.push(n.key);
    return keys;
  }
}

const s = new SkipList(), big = new SkipList();
for (const k of [40, 10, 30, 50, 20, 70, 60, 80]) s.insert(k);
for (const i of [2, 1, 0]) console.log(`lane ${i + 1}:`, ...s.lane(i));
console.log('search 60 compares:', ...s.search(60).compared);
const keys = Array.from({ length: 1000 }, (_, i) => i + 1);
keys.forEach(k => big.insert(k));
const total = keys.reduce((sum, k) => sum + big.search(k).compared.length, 0);
console.log('1000 sorted keys, 1000 searches:', total, 'comparisons');
```

```output
lane 3: 40
lane 2: 20 40 70
lane 1: 10 20 30 40 50 60 70 80
search 60 compares: 40 70 50 60
1000 sorted keys, 1000 searches: 18368 comparisons
```

That is about 18 comparisons per search. A plain linked list would need 500 on average. The sorted input does no harm.

**What differs between the languages.** Only Java has a skip list in its standard library: `ConcurrentSkipListMap` and `ConcurrentSkipListSet`. The C++ version keeps all nodes in a `deque`, because a `deque` does not move its elements when it grows at the end. In Go, the double assignment reads both right sides first, so it can link the node in one line.

## What goes wrong
- **The heights are predictable.** If an attacker can guess the random numbers, or can see which keys are tall, they can delete the tall ones and leave a slow list. Do not derive the height from the key, and use a random start value per process.
- **A wrong link in a higher lane.** A missing link only makes searches slower. But a link to a deleted node, or to a key that is out of order, sends searches to the wrong place, and they miss keys that exist. Test that each lane is sorted and contains only keys of the lane below.
- **Two writers without protection.** Both read the same "before" node, both change its pointer, and one element is lost. Use a lock for writers, or a ready concurrent version.
- **Used for small or fixed data.** Each node lies somewhere else in memory, so each step can be a cache miss. For small data, prefer a sorted array.

| Choose | When |
|---|---|
| Skip list | Sorted data in memory with many threads, or you write it yourself |
| Balanced tree | One thread, and the library offers it |
| B+ tree | Data on disk, or very large sorted data in memory |
| [[hash-table]] | Order does not matter |

## One level deeper
**How many steps?** With probability p, a search makes about 1/p comparisons per lane, and there are about log(n) lanes to the base 1/p. For p = 1/2 this is 2 · log2(n). For p = 1/4 it is 4 · log4(n), which is the same number. But the memory differs: a node has 1/(1 - p) next pointers on average. That is 2 for p = 1/2 and only 1.33 for p = 1/4. For ten million keys, a search needs about 46 comparisons. A perfectly balanced binary tree needs about 23.

**Redis** uses p = 1/4 and at most 32 lanes for its large sorted sets. It adds two things. Each pointer stores its **span**, the number of elements that it jumps over. The sum of the spans on the way is the rank, so `ZRANK` is O(log n). And each node has a pointer back, for reading from high to low. See [[redis-structures|the data structures of Redis]].

**LevelDB and RocksDB** keep their newest writes in a skip list, the memtable of an [[lsm-tree|LSM tree]]. The defaults are 12 lanes and a factor of 4. Nodes are never removed one by one, only the whole memtable at once. This makes reading without a lock simple.

**The subtle point: threads.** An insert can become visible in one step. A writer first fills the pointers of the new node, which nobody can see yet. Then it changes one pointer in lane 1 with a [[compare-and-swap]]. The higher lanes are only a shortcut. If they are missing for a moment, searches are a little slower but still correct. A tree rotation changes several links that must fit together, so it has no such single step.

Delete is harder. Suppose one thread unlinks node 44 while another inserts 50 directly after it. The new node hangs on a node that is no longer in the list, and it is lost. Lock-free versions therefore **mark** the node as deleted first. After that, no thread can insert behind it, and only then is it unlinked. Java offers a concurrent skip list, but no concurrent tree map.

**Average is not a guarantee.** A very unlucky list could be as slow as a linked list. For large n the chance is tiny. A red-black tree gives a hard limit.

## Check yourself
? Which elements does the lowest lane contain?
! All of them, in sorted order. The higher lanes hold only a random part and serve as shortcuts.

? Why does sorted input not hurt a skip list, although it ruins a simple binary search tree?
! In the tree, the order of the inserts decides the shape. In a skip list, the shape comes from the random heights, and they do not depend on the keys or their order.

? Why do Redis and RocksDB use 1/4 and not 1/2 for the next lane?
! The expected number of comparisons is about the same, but a node needs about 1.33 pointers and not 2.

? Someone replaces the random height by "every second insert gets a second lane, every fourth a third lane, and so on". Tests with random keys are fast. With sorted keys and later deletes, some searches become slow. Why?
! The pattern is tied to the order of the inserts. With sorted keys, every second key is tall. If the deletes hit exactly these keys, only nodes with one lane stay, and the search walks through lane 1 in O(n). Random heights have no such pattern that the input can hit.
