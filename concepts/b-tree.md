short: A B+ tree keeps sorted keys in disk pages. Each page points to hundreds of others, so three or four steps are enough to find one row among hundreds of millions. It is the standard structure of database indexes.
lessons: storage-engines/6, sql/9, storage-engines/2, storage-engines/8
---
## In plain words
In a big library, a sign at the entrance says: "A to F first floor, G to M second floor". Another sign says which shelf, and a label says which board. After three signs you stand in front of the right books. The books are in order, so you can also walk along the shelf and take the next ones.

A **B+ tree** is a search tree made of pages. The **inner pages** are the signs: they hold only keys and pointers to pages below. The **leaf pages** at the bottom hold all keys in sorted order, together with the row or its address. Each leaf also points to the next leaf.

## Why it exists
[[binary-search|Binary search]] finds a key in a sorted array with few comparisons: 26 for 50 million keys. But a disk does not deliver single keys. It delivers pages, and [[disk-io|each random page read]] costs about 0.1 ms on an SSD and 12 ms on a hard disk. Binary search jumps around, and most of its first steps land on a new page each time.

A sorted array has a second problem: an insert in the middle moves everything after it.

A binary tree in memory allows fast inserts, but each node has only two children. 50 million keys need at least 26 levels. If each node lies on another page, that is up to 26 reads.

The B+ tree changes one thing: a node is as large as a page and has **hundreds** of children. One read then decides between hundreds of ways and not between two. The tree becomes very flat.

## How it works
### Search
1. Start at the root page. Find the right gap between its keys with a binary search inside the page.
2. Follow the pointer in this gap. Repeat until you reach a leaf.
3. Search inside the leaf. The key is there or nowhere.

For a **range** such as "35 to 72", search for 35 and then follow the links from leaf to leaf until a key is larger than 72.

```tree
Root: 70
  Inner page: 30, 50
    Leaf: 10, 20, 25
    Leaf: 30, 35, 40
    Leaf: 50, 60
  Inner page: 80
    Leaf: 70, 75
    Leaf: 80, 90
```

The key 70 in the root means: smaller keys are on the left, 70 and larger keys are on the right. So an inner page with 2 keys has 3 children, one for each gap.

### Insert and split
1. Go down to the leaf where the key belongs, and put it in its sorted place.
2. If the leaf has too many keys, **split** it: a new page takes the upper half.
3. The parent needs to know the new page. The first key of the new leaf is **copied** up as a separator. It must stay in the leaf too, because only leaves hold data.
4. If the parent is now too full, split it as well. Here the middle key **moves** up. An inner page is only a sign, and one sign is enough.
5. If the root splits, a new root is created above it.

The tree grows only at the root. So all leaves have the same depth, and every search takes the same number of steps.

## Worked example
### Follow one split
A page may hold 3 keys. The last insert into the tree of the program below is 75:

| Step | Page | Before | After |
|---|---|---|---|
| 1 | Leaf | 50, 60, 70 | 50, 60, 70, 75: too many |
| 2 | Leaf split | | 50, 60 and 70, 75. Copy 70 up |
| 3 | Parent | 30, 50, 80 | 30, 50, 70, 80: too many |
| 4 | Parent split | | 30, 50 and 80. Move 70 up |
| 5 | New root | | 70 |

After step 2, 70 is in a leaf and in the parent. After step 4, the parent has lost it, and the leaf still has it.

### How flat is a real tree?
Take pages of 4 KB. An entry has a key of 16 bytes and a pointer of 8 bytes: 24 bytes. 4,096 / 24 = 170 entries fit. Pages are not full, so count with 120. For 50 million keys:

| Level | Pages | Size |
|---|---|---|
| Leaves | 50,000,000 / 120 = 416,667 | 1.7 GB |
| Above | 416,667 / 120 = 3,473 | 14 MB |
| Above | 3,473 / 120 = 29 | 0.1 MB |
| Root | 1 | 4 KB |

A search reads 4 pages. The upper three levels need only about 14 MB, so they stay in memory. That leaves **one** disk read for the leaf. Four levels are enough for 120 x 120 x 120 x 120 = 207 million keys, and a fifth would reach 25 billion.

## In code
A small B+ tree in memory with at most 3 keys per page. The program builds the tree of the picture above and reports the splits. Then it prints every page that a lookup of 35 and a range from 35 to 72 have to read.

```python
from bisect import bisect_right, insort

MAX_KEYS = 3

class Page:
    def __init__(self, keys, kids=None):
        self.keys, self.kids, self.next = keys, kids or [], None    # a leaf has no kids

def insert(page, key):
    """Returns (separator, new page) if this page was split."""
    if not page.kids:
        insort(page.keys, key)
    else:
        i = bisect_right(page.keys, key)
        if split := insert(page.kids[i], key):
            page.keys.insert(i, split[0])
            page.kids.insert(i + 1, split[1])
    if len(page.keys) <= MAX_KEYS:
        return None
    up = page.keys[2]
    print(f"insert {key}: split {'inner page' if page.kids else 'leaf'}, {up} goes up")
    if page.kids:                                    # inner page: the middle key moves up
        new = Page(page.keys[3:], page.kids[3:])
        page.kids = page.kids[:3]
    else:                                            # leaf: a copy goes up, the key stays
        new = Page(page.keys[2:])
        new.next, page.next = page.next, new
    page.keys = page.keys[:2]
    return up, new

def text(page):
    return "[" + " ".join(map(str, page.keys)) + "]"

def scan(page, low, high):
    path = text(page)
    while page.kids:                                 # down to the first leaf
        page = page.kids[bisect_right(page.keys, low)]
        path += " " + text(page)
    while page.keys[-1] <= high and page.next:       # then along the leaves
        page = page.next
        path += " " + text(page)
    print(f"{low} to {high} reads {path}")

root = Page([])
for key in [50, 20, 80, 10, 30, 70, 90, 40, 60, 25, 35, 75]:
    if split := insert(root, key):
        root = Page([split[0]], [root, split[1]])    # the tree grows at the top
scan(root, 35, 35)
scan(root, 35, 72)
```

```java
import java.util.*;

public class Main {
    static class Page {                              // a leaf has no kids
        List<Integer> keys = new ArrayList<>();
        List<Page> kids = new ArrayList<>();
        Page next;
        int gap(int key) { return (int) keys.stream().filter(k -> k <= key).count(); }
        public String toString() { return keys.toString().replace(",", ""); }
    }
    static int up;                                   // the separator of the last split

    static Page insert(Page p, int key) {            // returns the new page after a split
        int i = p.gap(key);
        boolean leaf = p.kids.isEmpty();
        Page kid = leaf ? null : insert(p.kids.get(i), key), page = new Page();
        if (leaf) p.keys.add(i, key);
        if (kid != null) { p.keys.add(i, up); p.kids.add(i + 1, kid); }
        if (p.keys.size() <= 3) return null;
        up = p.keys.get(2);
        System.out.println("insert " + key + ": split " + (leaf ? "leaf, " : "inner page, ")
            + up + " goes up");
        page.keys.addAll(p.keys.subList(leaf ? 2 : 3, 4));     // a leaf keeps the key, too
        p.keys.subList(2, 4).clear();
        if (leaf) { page.next = p.next; p.next = page; }
        else { page.kids.addAll(p.kids.subList(3, 5)); p.kids.subList(3, 5).clear(); }
        return page;
    }
    static void scan(Page p, int low, int high) {
        String path = low + " to " + high + " reads " + p;
        while (!p.kids.isEmpty()) {                  // down to the first leaf
            p = p.kids.get(p.gap(low));
            path += " " + p;
        }
        while (p.keys.getLast() <= high && p.next != null) {   // then along the leaves
            p = p.next;
            path += " " + p;
        }
        System.out.println(path);
    }
    public static void main(String[] args) {
        var root = new Page();
        for (int key : new int[]{50, 20, 80, 10, 30, 70, 90, 40, 60, 25, 35, 75}) {
            Page kid = insert(root, key), old = root;
            if (kid == null) continue;
            root = new Page();                       // the tree grows at the top
            root.keys.add(up);
            root.kids.addAll(List.of(old, kid));
        }
        scan(root, 35, 35);
        scan(root, 35, 72);
    }
}
```

```cpp
#include <algorithm>
#include <deque>
#include <iostream>
#include <vector>

struct Page {                                        // a leaf has no kids
    std::vector<int> keys;
    std::vector<Page*> kids;
    Page* next = nullptr;
    long gap(int key) { return std::upper_bound(keys.begin(), keys.end(), key) - keys.begin(); }
};
std::deque<Page> file(1);                            // owns all pages, never moves them
int up;                                              // the separator of the last split

Page* insert(Page* p, int key) {                     // returns the new page after a split
    long i = p->gap(key);
    if (p->kids.empty()) p->keys.insert(p->keys.begin() + i, key);
    else if (Page* kid = insert(p->kids[i], key)) {
        p->keys.insert(p->keys.begin() + i, up);
        p->kids.insert(p->kids.begin() + i + 1, kid);
    }
    if (p->keys.size() <= 3) return nullptr;
    bool leaf = p->kids.empty();
    up = p->keys[2];
    std::cout << "insert " << key << (leaf ? ": split leaf, " : ": split inner page, ") << up
              << " goes up\n";
    Page* page = &file.emplace_back();               // a leaf keeps the key, too
    page->keys.assign(p->keys.begin() + (leaf ? 2 : 3), p->keys.end());
    p->keys.resize(2);
    if (leaf) { page->next = p->next; p->next = page; }
    else { page->kids.assign(p->kids.begin() + 3, p->kids.end()); p->kids.resize(3); }
    return page;
}
void print(Page* p) {
    for (int k : p->keys) std::cout << (k == p->keys[0] ? " [" : " ") << k;
    std::cout << "]";
}
void scan(Page* p, int low, int high) {
    std::cout << low << " to " << high << " reads";
    for (print(p); !p->kids.empty(); print(p)) p = p->kids[p->gap(low)];     // down to a leaf
    while (p->keys.back() <= high && p->next) print(p = p->next);            // along the leaves
    std::cout << "\n";
}
int main() {
    Page* root = &file[0];
    for (int key : {50, 20, 80, 10, 30, 70, 90, 40, 60, 25, 35, 75})
        if (Page* kid = insert(root, key))           // the tree grows at the top
            root = &file.emplace_back(Page{{up}, {root, kid}});
    scan(root, 35, 35);
    scan(root, 35, 72);
}
```

```go
package main

import "fmt"
import "slices"

type Page struct {
	keys []int
	kids []*Page // a leaf has no kids
	next *Page
}

func (p *Page) gap(key int) int { i, _ := slices.BinarySearch(p.keys, key+1); return i }
func insert(p *Page, key int) (up int, page *Page) { // the separator and the new page
	i, kind, from := p.gap(key), "leaf", 2
	if p.kids == nil {
		p.keys = slices.Insert(p.keys, i, key)
	} else if up, kid := insert(p.kids[i], key); kid != nil {
		p.keys, p.kids = slices.Insert(p.keys, i, up), slices.Insert(p.kids, i+1, kid)
	}
	if len(p.keys) <= 3 {
		return 0, nil
	}
	up, page = p.keys[2], &Page{next: p.next}
	if p.kids != nil { // inner page: the middle key moves up. In a leaf it stays, too
		kind, from = "inner page", 3
		page.kids, p.kids = slices.Clone(p.kids[3:]), p.kids[:3]
	}
	page.keys, p.keys, p.next = slices.Clone(p.keys[from:]), p.keys[:2], page
	fmt.Printf("insert %d: split %s, %d goes up\n", key, kind, up)
	return up, page
}

func scan(p *Page, low, high int) {
	fmt.Print(low, " to ", high, " reads ", p.keys)
	for p.kids != nil { // down to the first leaf
		p = p.kids[p.gap(low)]
		fmt.Print(" ", p.keys)
	}
	for p.keys[len(p.keys)-1] <= high && p.next != nil { // then along the leaves
		p = p.next
		fmt.Print(" ", p.keys)
	}
	fmt.Println()
}

func main() {
	root := &Page{}
	for _, key := range []int{50, 20, 80, 10, 30, 70, 90, 40, 60, 25, 35, 75} {
		if up, kid := insert(root, key); kid != nil { // the tree grows at the top
			root = &Page{keys: []int{up}, kids: []*Page{root, kid}}
		}
	}
	scan(root, 35, 35)
	scan(root, 35, 72)
}
```

```js
const MAX_KEYS = 3;
const newPage = (keys, kids = []) => ({ keys, kids, next: null });   // a leaf has no kids
const gap = (page, key) => page.keys.filter(k => k <= key).length;   // the way down

function insert(page, key) {                         // returns [separator, new page] after a split
  const i = gap(page, key), leaf = page.kids.length === 0;
  if (leaf) {
    page.keys.splice(i, 0, key);
  } else {
    const split = insert(page.kids[i], key);
    if (split) {
      page.keys.splice(i, 0, split[0]);
      page.kids.splice(i + 1, 0, split[1]);
    }
  }
  if (page.keys.length <= MAX_KEYS) return null;
  const up = page.keys[2];
  console.log(`insert ${key}: split ${leaf ? 'leaf' : 'inner page'}, ${up} goes up`);
  // leaf: a copy goes up, the key stays. inner page: the middle key moves up
  const right = newPage(page.keys.slice(leaf ? 2 : 3), page.kids.splice(3));
  page.keys.length = 2;
  if (leaf) { right.next = page.next; page.next = right; }
  return [up, right];
}

const text = page => `[${page.keys.join(' ')}]`;

function scan(page, low, high) {
  let path = text(page);
  while (page.kids.length) {                         // down to the first leaf
    page = page.kids[gap(page, low)];
    path += ' ' + text(page);
  }
  while (page.keys.at(-1) <= high && page.next) {    // then along the leaves
    page = page.next;
    path += ' ' + text(page);
  }
  console.log(`${low} to ${high} reads ${path}`);
}

let root = newPage([]);
for (const key of [50, 20, 80, 10, 30, 70, 90, 40, 60, 25, 35, 75]) {
  const split = insert(root, key);
  if (split) root = newPage([split[0]], [root, split[1]]);              // the tree grows at the top
}
scan(root, 35, 35);
scan(root, 35, 72);
```

```output
insert 10: split leaf, 50 goes up
insert 90: split leaf, 80 goes up
insert 40: split leaf, 30 goes up
insert 75: split leaf, 70 goes up
insert 75: split inner page, 70 goes up
35 to 35 reads [70] [30 50] [30 35 40]
35 to 72 reads [70] [30 50] [30 35 40] [50 60] [70 75]
```

**What differs between the languages.** The Go version clones the upper half. Without this, both pages would share one array, and an `append` to the left page could overwrite keys of the right one. For sorted data in memory you seldom write this yourself: Java has `TreeMap` and C++ has `std::map`, usually red-black trees. Python, Go and JavaScript have no sorted map in the standard library.

## What goes wrong
- **Random keys.** With random UUIDs, each insert lands on another leaf. Many leaves become dirty, and once the index is larger than memory, many inserts wait for a read. Use keys that grow with time, such as UUID version 7.
- **All writers want the same leaf.** This is the opposite case. With growing keys, very many parallel writers queue for the last page. Then partition the table by a hash.
- **The index stays large after deletes.** Free space inside a leaf helps only new keys of the same range. PostgreSQL can use a page elsewhere in the index only when it is completely empty, so a few old rows per page keep it alive. Rebuild it with `REINDEX INDEX CONCURRENTLY`.
- **Wide keys.** An index on a text of 200 bytes has far fewer entries per page, so it is larger and has more levels. Index a shorter column, or a hash of the text if you only search for equality.

| Choose | When |
|---|---|
| B+ tree | Lookups, ranges and sorted output, more reads than writes |
| Index as a [[hash-table]] | Only exact lookups |
| [[lsm-tree]] | Very many writes with random keys |

## One level deeper
**B-tree or B+ tree?** In the original B-tree, inner pages hold rows as well. In a B+ tree only leaves do, so more keys fit into an inner page. Databases say "B-tree" and mean this one.

**What is in the leaf?** InnoDB stores the whole row in the leaf of the primary key. Its other indexes store the primary key as the address, so such a lookup goes through two trees, and a long primary key makes every index larger. PostgreSQL stores the position of the row in a separate table file, the heap.

**Splits are not always in the middle.** With growing keys, the left half would stay half empty for ever. PostgreSQL notices inserts at the right end and leaves the old leaf 90% full.

**Many threads.** A reader must not get lost while a page splits. PostgreSQL stores in each page its highest allowed key and a link to the right neighbour. A search that arrives too late sees that its key is larger, and follows the link.

**Crash.** A split changes at least three pages. If only one reached the disk, the tree would be broken. So the [[wal]] gets the changes first.

## Check yourself
? Why are the nodes as large as a page?
! The disk delivers whole pages anyway. If a page is full of keys, one read decides between hundreds of children. The tree has three to five levels and not 26.

? Why is a range query cheap in a B+ tree?
! The leaves are sorted and linked. One search finds the start. After that, the query reads leaf after leaf, without going back to the upper levels.

? Why does a leaf split copy the key, but an inner split moves it?
! Leaves hold the data, so the key must stay there. The parent only needs a separator. In an inner page the key is only a separator, and after the split it does this job one level higher.

? A table grew from 10 million to 1 billion rows. A lookup by key takes almost the same time. Why?
! With a few hundred keys per page, a factor of 100 adds about one level. The upper levels are in memory in both cases, so there is still about one read for the leaf and one for the row.
