short: A hash table stores values under keys and finds them without a search. It calculates the place from the key, so a lookup takes about the same time with ten entries and with ten million.
lessons: dsa/1, java/8, python/5, c-cpp/10
---
## In plain words
A hotel reception has a wall with 100 boxes for letters. The rule: a guest's letters go in the box with the last two digits of the guest's phone number. When a guest asks, the clerk calculates the box and looks into one box only. If two guests share a box, the clerk reads the names on the letters.

A **hash table** is an array plus a [[hash-function]]. The function turns the key into an index of the array, and the entry is stored there. The table keeps the key next to the value, because two keys can lead to the same place. Python calls it `dict`, Java `HashMap`.

## Why it exists
You have a million users and need the one with ID 7,340,021.

- An unsorted list: 500,000 comparisons on average.
- In a sorted array, [[binary-search]] needs about 20 steps. But each insert must move all later entries.
- An array with the ID as the index needs one step. But it needs a place for **every possible** ID, and it does not work for text.

The hash table keeps the one step of the third idea and makes the array small. The price is that keys can collide, and that the order of the keys is lost.

## How it works
### The basic step
```flow
key > hash function > number > number mod table size > place in the array > compare the key
```

The comparison at the end is not optional. The hash only says where to look.

### Two ways to handle a collision
**Chaining.** Each place, called a **bucket**, holds a small list. Colliding entries hang behind each other. Java's `HashMap` and most versions of C++ `unordered_map` do this.

**Open addressing.** All entries live in the array itself. If the place is taken, try another one by a fixed rule. The simplest rule is **linear probing**: try the next place, and the next, until one is free. Python's `dict` uses open addressing with a rule that jumps, and Go uses it with groups of places.

```graph
node Bucket 2 0 0 store
node key 10 1 0
node key 18 2 0
node key 26 3 0
Bucket 2 -> key 10: chain
key 10 -> key 18: next
key 18 -> key 26: next
```

```cells
Open addressing: free, free, *10, *18, *26, free, free, free
```

### Get, put, delete
1. **Get:** go to the calculated place. Equal key: found. Other key: go on with the chain or the next place. End of the chain or an empty place: the key does not exist.
2. **Put:** do a get first. If the key exists, replace the value. If not, store it in the first free place.
3. **Delete:** with a chain, unlink the entry. With open addressing, leave a **mark**, also called a tombstone. The worked example shows why.

### Load factor and growth
The **load factor** is entries divided by places. A table with 6 entries in 8 places has 0.75. The fuller the table, the more collisions. So the table grows at a limit: it takes a larger array, usually double, and puts every entry in its new place. This is a **rehash**. That one insert costs O(n), but on average an insert stays O(1), as in a [[dynamic-array]].

## Worked example
Open addressing with 8 places, linear probing, and the hash is the key itself. The place is key mod 8.

| Step | Calculated place | Tried | Array, places 0 to 7 |
|---|---|---|---|
| put 10 | 2 | 2 | . . 10 . . . . . |
| put 18 | 2 | 2, 3 | . . 10 18 . . . . |
| put 26 | 2 | 2, 3, 4 | . . 10 18 26 . . . |
| put 11 | 3 | 3, 4, 5 | . . 10 18 26 11 . . |

Key 11 has another calculated place, but it still suffers. Such a group of full places is a **cluster**.

Now delete 18 and simply empty place 3. Then ask for 26. We look at place 2 (it holds 10), then at place 3. It is empty, so we stop and say "26 does not exist". **That is wrong:** 26 is in place 4.

With a mark (x) in place 3, the search walks over it and finds 26. A later insert may use the marked place again.

How much does the load factor matter? For linear probing with a good hash, Donald Knuth calculated the average number of places to look at:

| Load factor | Key exists | Key is missing |
|---|---|---|
| 0.5 | 1.5 | 2.5 |
| 0.75 | 2.5 | 8.5 |
| 0.9 | 5.5 | 50.5 |

The cost explodes near the end.

## In code
The table from the example, with marks and growth. It grows when more than 3/4 of the places would be used, and marks count as used. To keep it short, it stores only keys. A second array of the same size would hold the values at the same places. "Tried" is the number of places the search looked at.

```python
EMPTY, DELETED = -1, -2                     # real keys are 0 or larger

class Table:
    def __init__(self, places):
        self.keys = [EMPTY] * places
        self.used = 0                       # entries and marks

    def find(self, key):                    # (place or -1, number of places tried)
        i, tried = key % len(self.keys), 1
        while self.keys[i] != EMPTY:        # a mark does not stop the search
            if self.keys[i] == key:
                return i, tried
            i, tried = (i + 1) % len(self.keys), tried + 1
        return -1, tried

    def add(self, key):
        if self.find(key)[0] >= 0:
            return
        if (self.used + 1) * 4 > len(self.keys) * 3:
            self.grow()
        i = key % len(self.keys)
        while self.keys[i] >= 0:            # an empty or a marked place is fine
            i = (i + 1) % len(self.keys)
        self.used += self.keys[i] == EMPTY
        self.keys[i] = key

    def grow(self):
        old = self.keys
        self.__init__(len(old) * 2)         # the new table has no marks
        for key in old:
            if key >= 0:
                self.add(key)

    def show(self, title):
        print(title, *("." if k == EMPTY else "x" if k == DELETED else k for k in self.keys))

    def get(self, key):
        i, tried = self.find(key)
        print(f"get {key}: {f'place {i}' if i >= 0 else 'missing'}, tried {tried}")

t = Table(8)
for k in (10, 18, 26, 11): t.add(k)
t.show("start: "); t.get(26); t.get(34)
t.keys[t.find(18)[0]] = DELETED             # delete leaves a mark
t.show("delete:"); t.get(18); t.get(26)
for k in (3, 5, 6): t.add(k)
t.show("full:  "); t.add(7); t.show("grown: "); t.get(26)
```

```java
import java.util.Arrays;

public class Main {
    static final int EMPTY = -1, DELETED = -2;          // real keys are 0 or larger
    static int[] keys;
    static int used, tried;                             // used = entries and marks

    static void create(int places) {
        keys = new int[places];
        Arrays.fill(keys, EMPTY);
        used = 0;
    }
    static int find(int key) {                          // the place, or -1
        int i = key % keys.length;
        for (tried = 1; keys[i] != EMPTY; tried++) {    // a mark does not stop the search
            if (keys[i] == key) return i;
            i = (i + 1) % keys.length;
        }
        return -1;
    }
    static void add(int... newKeys) {
        for (int key : newKeys) {
            if (find(key) >= 0) continue;
            if ((used + 1) * 4 > keys.length * 3) grow();
            int i = key % keys.length;
            while (keys[i] >= 0) i = (i + 1) % keys.length;  // empty or marked is fine
            if (keys[i] == EMPTY) used++;
            keys[i] = key;
        }
    }

    static void grow() {
        int[] old = keys;
        create(old.length * 2);                         // the new table has no marks
        for (int key : old) if (key >= 0) add(key);
    }

    static void show(String title) {
        for (int k : keys) title += k == EMPTY ? " ." : k == DELETED ? " x" : " " + k;
        System.out.println(title);
    }

    static void get(int key) {
        String place = find(key) < 0 ? "missing" : "place " + find(key);
        System.out.println("get " + key + ": " + place + ", tried " + tried);
    }

    public static void main(String[] args) {
        create(8);
        add(10, 18, 26, 11); show("start: "); get(26); get(34);
        keys[find(18)] = DELETED;                       // delete leaves a mark
        show("delete:"); get(18); get(26);
        add(3, 5, 6); show("full:  "); add(7); show("grown: "); get(26);
    }
}
```

```cpp
#include <iostream>
#include <string>
#include <vector>
constexpr int EMPTY = -1, DELETED = -2;                 // real keys are 0 or larger

struct Table {
    std::vector<int> keys;
    int used = 0, tried = 0;                            // used = entries and marks

    explicit Table(int places) : keys(places, EMPTY) {}
    int home(int key) const { return key % static_cast<int>(keys.size()); }

    int find(int key) {                                 // the place, or -1
        int i = home(key);
        for (tried = 1; keys[i] != EMPTY; ++tried) {    // a mark does not stop the search
            if (keys[i] == key) return i;
            i = home(i + 1);
        }
        return -1;
    }
    void add(int key) {
        if (find(key) >= 0) return;
        if ((used + 1) * 4 > static_cast<int>(keys.size()) * 3) grow();
        int i = home(key);
        while (keys[i] >= 0) i = home(i + 1);           // an empty or a marked place is fine
        if (keys[i] == EMPTY) ++used;
        keys[i] = key;
    }
    void grow() {
        Table larger(static_cast<int>(keys.size()) * 2);  // has no marks
        for (int key : keys) if (key >= 0) larger.add(key);
        *this = std::move(larger);
    }
    void show(std::string line) const {
        for (int k : keys)
            line += " " + (k == EMPTY ? "." : k == DELETED ? "x" : std::to_string(k));
        std::cout << line << "\n";
    }
    void get(int key) {
        int i = find(key);
        std::cout << "get " << key << ": " << (i < 0 ? "missing" : "place " + std::to_string(i))
                  << ", tried " << tried << "\n";
    }
};

int main() {
    Table t(8);
    for (int k : {10, 18, 26, 11}) t.add(k);
    t.show("start: "); t.get(26); t.get(34);
    t.keys[t.find(18)] = DELETED;                       // delete leaves a mark
    t.show("delete:"); t.get(18); t.get(26);
    for (int k : {3, 5, 6}) t.add(k);
    t.show("full:  "); t.add(7); t.show("grown: "); t.get(26);
}
```

```go
package main

import (
	"fmt"
	"strings"
)

const empty, deleted = 0, -1 // real keys are 1 or larger here, because Go fills with zeros

var table, used, tried = make([]int, 8), 0, 0 // used = entries and marks

func find(key int) int { // the place of the key, or the empty place at the end
	i := key % len(table)
	for tried = 1; table[i] != key && table[i] != empty; tried++ { // a mark does not stop it
		i = (i + 1) % len(table)
	}
	return i
}
func add(keys ...int) {
	for _, key := range keys {
		if key <= 0 || table[find(key)] == key { // never search for a mark: -1 % 8 is -1
			continue // empty, a mark, or already there
		}
		if (used+1)*4 > len(table)*3 {
			old := table
			table, used = make([]int, len(old)*2), 0
			add(old...) // skips the marks
		}
		i := key % len(table)
		for table[i] > 0 { // an empty or a marked place is fine
			i = (i + 1) % len(table)
		}
		if table[i] == empty {
			used++
		}
		table[i] = key
	}
}
func show(title string, ask ...int) {
	marks := strings.NewReplacer("-1", "x", " 0", " .", "[0", ".", "[", "", "]", "")
	fmt.Println(title, marks.Replace(fmt.Sprint(table)))
	for _, key := range ask {
		if i := find(key); table[i] == key {
			fmt.Printf("get %d: place %d, tried %d\n", key, i, tried)
		} else {
			fmt.Printf("get %d: missing, tried %d\n", key, tried)
		}
	}
}

func main() {
	add(10, 18, 26, 11)
	show("start: ", 26, 34)
	table[3] = deleted // delete 18: its place gets a mark
	show("delete:", 18, 26)
	add(3, 5, 6)
	show("full:  ")
	add(7)
	show("grown: ", 26)
}
```

```js
const EMPTY = -1, DELETED = -2; // real keys are 0 or larger

class Table {
  constructor(places) {
    this.keys = new Array(places).fill(EMPTY);
    this.used = 0; // entries and marks
  }
  find(key) { // [place or -1, number of places tried]
    let i = key % this.keys.length, tried = 1;
    for (; this.keys[i] !== EMPTY; tried++) { // a mark does not stop the search
      if (this.keys[i] === key) return [i, tried];
      i = (i + 1) % this.keys.length;
    }
    return [-1, tried];
  }
  add(...keys) {
    for (const key of keys) {
      if (this.find(key)[0] >= 0) continue;
      if ((this.used + 1) * 4 > this.keys.length * 3) this.grow();
      let i = key % this.keys.length;
      while (this.keys[i] >= 0) i = (i + 1) % this.keys.length; // empty or marked is fine
      if (this.keys[i] === EMPTY) this.used++;
      this.keys[i] = key;
    }
  }
  grow() {
    const larger = new Table(this.keys.length * 2); // has no marks
    larger.add(...this.keys.filter((key) => key >= 0));
    Object.assign(this, larger);
  }
  show(title) {
    console.log(title, ...this.keys.map((k) => (k === EMPTY ? '.' : k === DELETED ? 'x' : k)));
  }
  get(key) {
    const [i, tried] = this.find(key);
    console.log(`get ${key}: ${i < 0 ? 'missing' : 'place ' + i}, tried ${tried}`);
  }
}

const t = new Table(8);
t.add(10, 18, 26, 11); t.show('start: '); t.get(26); t.get(34);
t.keys[t.find(18)[0]] = DELETED; // delete leaves a mark
t.show('delete:'); t.get(18); t.get(26);
t.add(3, 5, 6); t.show('full:  '); t.add(7); t.show('grown: '); t.get(26);
```

```output
start:  . . 10 18 26 11 . .
get 26: place 4, tried 3
get 34: missing, tried 5
delete: . . 10 x 26 11 . .
get 18: missing, tried 5
get 26: place 4, tried 3
full:   . . 10 3 26 11 5 6
grown:  . . . 3 . 5 6 7 . . 10 26 11 . . .
get 26: place 11, tried 2
```

Key 3 took the marked place. Key 7 would have been the seventh of eight places, so the table grew first. Now 26 mod 16 is 10, and the search is shorter.

**What differs between the languages.** The order of iteration is the trap. Python's `dict` and JavaScript's `Map` return keys in the order of insertion. A plain JavaScript object puts keys that look like whole numbers first. Java's `HashMap` and C++ `unordered_map` follow the buckets, so the order can change after a rehash. Go starts each loop at a random point on purpose, so that nobody relies on an order. In C++, even reading `m[key]` **inserts** a missing key.

## What goes wrong
- **A key changes after the insert.** Its hash now leads to another place, and nobody finds the entry. Fix: use immutable keys. See [[equals-hashcode]].
- **One slow insert.** A rehash with millions of entries can take hundreds of milliseconds. Fix: give the expected size at the start, with `reserve(n)` in C++ or `make(map[K]V, n)` in Go.
- **Bad spread.** Many keys land in few places, and O(1) becomes O(n). Fix: a better hash function.
- **Several threads write.** Java's `HashMap` loses entries without an error. Go stops the program when it notices it. Fix: a lock or a [[concurrent-hash-map]].

| Choose | When |
|---|---|
| Hash table | Find, count or remove by exact key |
| Sorted tree or [[b-tree]] | Ranges ("all from 10 to 20"), smallest key, sorted output |
| Plain array | Keys are small numbers without large gaps |
| [[bloom-filter]] | Only "surely not here" is needed, with very little memory |

## One level deeper
Real tables choose different limits:

| Table | Collisions | Grows above |
|---|---|---|
| Java `HashMap` | Chains; from 8 entries a tree, if there are at least 64 buckets | 0.75 |
| CPython `dict` | Open addressing with jumps | 2/3 |
| GCC `unordered_map` | Chains | 1.0 |
| Go `map` since 1.24 | Open addressing in groups of 8 | 7/8 |

**Why chains lose on modern processors.** Each step in a chain follows a pointer to another place in memory, often a cache miss of about 100 ns. Linear probing reads the neighbour, which is usually in the same [[cache-line]]. But C++ promises that a pointer to an element of `unordered_map` stays valid during a rehash. That practically forces separate nodes.

**Swiss tables** are how Go and Rust can run so full. For each place there is one extra byte: empty, deleted, or 7 bits of the hash. One processor instruction or a trick with 64-bit numbers compares 8 or 16 of these bytes at once. Only places with a matching byte are read, and a wrong match has a chance of 1 in 128 per place.

**Marks fill a table.** After many inserts and deletes, a table can hold few entries and many marks. Searches for missing keys get slow. Good tables count marks as used, as our code does, and rebuild at the **same** size if there are few real entries.

**Growing without a pause.** Redis keeps the old and the new array for a while and moves a few entries with each command. Go splits a large map into tables of at most 1,024 places and grows them one by one.

## Check yourself
? Why does the table store the key and not only the value?
! Several keys can lead to the same place. Only a comparison with the stored key shows whether this is the right entry.

? In a table with open addressing, why can you not just empty the place of a deleted entry?
! The search stops at an empty place. Entries that were pushed further by the deleted one would no longer be found. A mark says "go on".

? A table has 1,000 places with chains and 750 entries. How many entries does a search for a missing key compare on average?
! 0.75, the load factor, if the hash spreads well.

? A service answers in 2 ms. A few times after each start, one request takes 400 ms. Later it does not happen again. A large map is filled at that time. What do you suspect?
! Rehashes. Each doubling moves all entries inside one insert. When the map has its final size, they stop. Reserve the size before you fill it.
