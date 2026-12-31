short: A full cache must throw something away. LRU throws away the entry that was not used for the longest time, and does it in constant time with a hash table and a linked list.
lessons: caching/6, case-studies/7, dsa/19
---
## In plain words
Imagine a small desk with room for four books. Each time you use a book, you put it back on the left. When a fifth book arrives, you remove the one at the far right. Nobody wrote down any times, but the book at the right is always the one you have not touched for the longest time. That is **LRU**: least recently used.

The rule is a guess about the future: what was used a moment ago will probably be used again soon.

## Why it exists
A cache is useful because it is small and fast. Small means that it fills up. At that moment every new entry needs a victim, and the choice of the victim decides the hit rate.

The perfect rule is known: remove the entry whose next use is furthest in the future (Belady's rule). No program can see the future, so real caches use the past in its place. LRU looks at **how recently** an entry was used. LFU looks at **how often**. FIFO looks only at the age and ignores use.

The second problem is cost. The cache does this bookkeeping on every single read. If finding the oldest entry means a search through all of them, the bookkeeping costs more than the cache saves.

## How it works
Two structures share the same entries:

- A [[hash-table]] finds an entry by its key in O(1).
- A doubly [[linked-list]] keeps all entries in order of use: newest at the head, oldest at the tail.

```graph
node Hash table 0 0
node A 1 0
node C 2 0
node B 3 0
node Next victim 4 0 store
Hash table -> A: newest
A -> C: next
C -> B: next
B -> Next victim: oldest
```

### On a read
1. Look the key up in the hash table. If it is missing, report a miss and stop.
2. Unlink the entry from its place in the list. This changes two pointers in its neighbours, so the length of the list does not matter.
3. Put it at the head. Return the value.

### On a write
1. If the key exists, change the value and move the entry to the head.
2. If it is new and the cache is full, remove the entry at the tail, and delete its key from the hash table too.
3. Insert the new entry at the head and in the hash table.

The list must be **doubly** linked. To unlink an entry you need the one before it, and only a back pointer gives you that without a walk. Each entry also stores its own key, because step 2 starts at the tail and must know which key to delete from the table.

## Worked example
Capacity 3. The newest entry is on the left.

| Step | Result | Cache afterwards |
|---|---|---|
| put A, put B, put C | | C, B, A |
| get A | hit | A, C, B |
| put D | B is removed | D, A, C |
| get B | miss | D, A, C |

With FIFO, `put D` would have removed A, the entry that was read one step before.

Now the case where LRU fails. The capacity is 3, and a program reads A, B, C, D again and again in this order. Each read finds that its entry was removed one step before. The hit rate is **0%**, although three of the four entries would fit. A rule that keeps A and B and never moves them would reach 50%.

## In code
The same steps in every language. Python, Java and JavaScript offer an ordered map that already contains the linked list. C++ and Go show the two structures separately.

```python
from collections import OrderedDict

class LRU:
    def __init__(self, capacity):
        self.capacity, self.data = capacity, OrderedDict()

    def get(self, key):
        if key not in self.data:
            return None
        self.data.move_to_end(key)          # now the newest
        return self.data[key]

    def put(self, key, value):
        self.data[key] = value
        self.data.move_to_end(key)
        if len(self.data) > self.capacity:
            old, _ = self.data.popitem(last=False)   # the oldest
            print("removed", old)

c = LRU(3)
for k in "ABC":
    c.put(k, k.lower())
print("get A:", c.get("A"))
c.put("D", "d")
print("get B:", c.get("B") or "miss")
print("newest first:", *reversed(c.data))
```

```java
import java.util.*;

public class Main {
    static class LRU<K, V> extends LinkedHashMap<K, V> {
        final int capacity;
        LRU(int capacity) { super(16, 0.75f, true); this.capacity = capacity; } // true = order of use

        @Override protected boolean removeEldestEntry(Map.Entry<K, V> e) {
            if (size() <= capacity) return false;
            System.out.println("removed " + e.getKey());
            return true;
        }
    }

    public static void main(String[] args) {
        var c = new LRU<String, String>(3);
        for (String k : List.of("A", "B", "C")) c.put(k, k.toLowerCase());
        System.out.println("get A: " + c.get("A"));
        c.put("D", "d");
        System.out.println("get B: " + Objects.requireNonNullElse(c.get("B"), "miss"));
        System.out.println("newest first: " + String.join(" ", c.sequencedKeySet().reversed()));
    }
}
```

```cpp
#include <iostream>
#include <list>
#include <string>
#include <unordered_map>

class LRU {
    using Entry = std::pair<std::string, std::string>;
    size_t capacity;
    std::list<Entry> order;                                          // front = newest
    std::unordered_map<std::string, std::list<Entry>::iterator> at;  // key -> place in the list
public:
    explicit LRU(size_t n) : capacity(n) {}

    std::string* get(const std::string& key) {
        auto it = at.find(key);
        if (it == at.end()) return nullptr;
        order.splice(order.begin(), order, it->second);   // moves the node, copies nothing
        return &it->second->second;
    }
    void put(const std::string& key, const std::string& value) {
        if (auto* v = get(key)) { *v = value; return; }
        if (order.size() == capacity) {
            std::cout << "removed " << order.back().first << "\n";
            at.erase(order.back().first);
            order.pop_back();
        }
        order.emplace_front(key, value);
        at[key] = order.begin();
    }
    void show() const { for (auto& e : order) std::cout << " " << e.first; }
};

int main() {
    LRU c(3);
    c.put("A", "a"); c.put("B", "b"); c.put("C", "c");
    std::cout << "get A: " << *c.get("A") << "\n";
    c.put("D", "d");
    auto* b = c.get("B");
    std::cout << "get B: " << (b ? *b : "miss") << "\nnewest first:";
    c.show();
    std::cout << "\n";
}
```

```go
package main

import (
	"container/list"
	"fmt"
)

type entry struct{ key, value string }

type LRU struct {
	capacity int
	order    *list.List               // front = newest
	at       map[string]*list.Element // key -> place in the list
}

func (c *LRU) Get(key string) (string, bool) {
	e, ok := c.at[key]
	if !ok {
		return "miss", false
	}
	c.order.MoveToFront(e)
	return e.Value.(*entry).value, true
}

func (c *LRU) Put(key, value string) {
	if e, ok := c.at[key]; ok {
		e.Value.(*entry).value = value
		c.order.MoveToFront(e)
		return
	}
	if c.order.Len() == c.capacity {
		old := c.order.Remove(c.order.Back()).(*entry)
		delete(c.at, old.key)
		fmt.Println("removed", old.key)
	}
	c.at[key] = c.order.PushFront(&entry{key, value})
}

func main() {
	c := &LRU{3, list.New(), map[string]*list.Element{}}
	c.Put("A", "a")
	c.Put("B", "b")
	c.Put("C", "c")
	a, _ := c.Get("A")
	fmt.Println("get A:", a)
	c.Put("D", "d")
	b, _ := c.Get("B")
	fmt.Println("get B:", b)
	fmt.Print("newest first:")
	for e := c.order.Front(); e != nil; e = e.Next() {
		fmt.Print(" ", e.Value.(*entry).key)
	}
	fmt.Println()
}
```

```js
class LRU {
  constructor(capacity) { this.capacity = capacity; this.data = new Map(); } // a Map keeps insertion order

  get(key) {
    if (!this.data.has(key)) return undefined;
    const value = this.data.get(key);
    this.data.delete(key);        // take it out and insert it again: now it is the newest
    this.data.set(key, value);
    return value;
  }
  put(key, value) {
    this.data.delete(key);
    this.data.set(key, value);
    if (this.data.size > this.capacity) {
      const old = this.data.keys().next().value; // the first key is the oldest
      this.data.delete(old);
      console.log('removed', old);
    }
  }
}

const c = new LRU(3);
for (const k of 'ABC') c.put(k, k.toLowerCase());
console.log('get A:', c.get('A'));
c.put('D', 'd');
console.log('get B:', c.get('B') ?? 'miss');
console.log('newest first:', ...[...c.data.keys()].reverse());
```

```output
get A: a
removed B
get B: miss
newest first: D A C
```

**What differs between the languages.** In Java the third constructor argument decides everything: with `false`, `LinkedHashMap` keeps the order of insertion, and you get FIFO by mistake. None of these versions is safe when several threads use it, because even a read changes the order.

## What goes wrong
- **A scan empties the cache.** A nightly report reads a million rows once. Each row becomes "newest", and the useful entries fall out. The hit rate is bad until the cache has warmed up again.
- **Every read is a write.** `get` changes pointers, so readers need an exclusive lock. With many threads the lock becomes the slowest part, even when all of them only read.
- **The limit counts entries, not bytes.** 10,000 entries of 200 bytes are 2 MB. 10,000 entries of 1 MB are 10 GB. Limit the total size when values differ a lot.
- **LRU does not mean fresh.** A popular entry is never removed, so it can stay wrong for days. Eviction needs a time limit or [[cache-invalidation]] next to it.

| Choose | When |
|---|---|
| LRU | Recent use predicts the next use: sessions, a user's open pages |
| LFU | A few entries stay popular for weeks, and scans happen |
| FIFO | The bookkeeping must be as cheap as possible |

## One level deeper
Large systems seldom use exact LRU, because the list costs two pointers per entry and a lock on each read. They approximate it.

- **Redis** has no list. It stores a 24-bit clock value in each object. When memory is full, it samples a few keys (`maxmemory-samples`, 5 by default) and removes the oldest of them. A pool of good candidates from earlier samples brings the result close to exact LRU.
- **CLOCK**, used for example by the [[buffer-pool]] of PostgreSQL in a version with a small counter, puts the entries in a circle. A read only sets a mark. A hand walks around, lowers marks, and removes the first entry without one. A read needs no list and no exclusive lock.
- **InnoDB** splits its list into a young and an old part. A page that was read for the first time enters the old part, three eighths from the end. Only a later second use moves it to the young part. A scan therefore pushes out other scan pages, not the useful ones.
- **W-TinyLFU**, used by Caffeine in Java, keeps approximate use counts in a [[count-min-sketch]]. A new entry gets in only if it is used more often than the entry that it would replace.

A processor cache has the same problem in hardware. Exact LRU for 8 ways would need too many bits per set, so real designs use tree-based approximations. See [[cache-mapping]].

## Check yourself
? Why is a hash table alone not enough?
! It finds an entry in O(1), but it does not know the order of use. To find the oldest entry you would have to look at all of them, which is O(n) on every insert into a full cache.

? Why must an entry in the list store its key?
! Eviction starts at the tail of the list. The same entry must also leave the hash table, and for that you need its key.

? A cache of 1,000 entries has a 95% hit rate. Every night at 02:00 it falls to 10% for a few minutes. What do you suspect, and what do you do?
! A job that reads many different entries once, such as a report or a backup. It fills the cache with entries that nobody reads again. Let the job skip the cache, or use a policy that asks for a second use before an entry counts as valuable.

? How would you make an LRU cache work well with 32 threads?
! First option: split it into shards by the hash of the key, each with its own lock and its own list. The order is then exact only inside a shard, which is fine in practice. Second option: record the reads in a buffer and let one thread replay them in batches, as Caffeine does. In a real project, use such a library.
