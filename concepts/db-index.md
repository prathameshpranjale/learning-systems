short: A database index is a second, sorted structure that maps column values to the places of the rows. It finds a few rows without reading the whole table, and it makes each write a little more expensive.
lessons: sql/2, sql/9, storage-engines/6, sql/16
---
## In plain words
A cookbook has 400 pages, in the order in which the author wrote them. You want all recipes with lentils. You could turn all 400 pages. Or you open the last pages, where every ingredient stands in alphabetical order with its page numbers: "lentils 31, 207, 388".

A **database index** is this list. It is a separate structure on disk that keeps the values of one or more columns **in sorted order**, each with the address of its row. The database searches the small sorted list, and then goes directly to the rows. If a recipe is added, somebody must also update the list. That is the price.

## Why it exists
A table is stored in **pages**, blocks of fixed size: 8 KB in PostgreSQL, 16 KB in MySQL InnoDB. In PostgreSQL a new row goes to any page with free space, so the rows have no useful order.

Without an index, `WHERE email = 'a@b.c'` has only one way: read every page and check every row. This is a **full table scan**. The work grows with the table. With 1,000 rows nobody notices it. With 50 million rows, one login reads gigabytes.

You could keep the table itself sorted by email. But a table can have only one physical order, and the next query asks for the date. Indexes solve this: one table, several sorted views of it.

## How it works
The usual index is a [[b-tree|B+ tree]]. The lowest level, the **leaves**, holds all entries in sorted order. The levels above only guide the search.

```graph
node Query 0 0 user
node Root page 1 0
node Inner page 2 0
node Leaf page 3 0
node Table page 3 1 store
Query -> Root page: id 7315
Root page -> Inner page: go down
Inner page -> Leaf page: go down
Leaf page -> Table page: page 812, slot 5
```

### Finding rows
1. Start at the root page. It says which child covers the value 7315. Go down until you reach a leaf.
2. Find the first matching entry in the leaf. It contains the value and a **row address**. In PostgreSQL this is a page number and a slot number in that page.
3. Read this table page and take the row.
4. Go to the next entry in the leaf. As long as it matches, repeat step 3. The leaves are linked, so a range such as `BETWEEN 7000 AND 7500` is also a short walk.

Because the entries are sorted, one index helps with `=`, `<`, `BETWEEN`, `ORDER BY`, `MIN` and `MAX`.

### Writing rows
An `INSERT` adds the row to the table, and then one entry to **every** index of the table. A table with six indexes needs seven changes for one new row. Each change also goes to the [[wal|write-ahead log]].

### When it pays off
The key word is **selectivity**: which part of the rows matches? The index is strong when few rows match. When many match, their addresses point to nearly every page of the table. Then the full scan is cheaper, because it reads each page once, in order, and skips the index.

## Worked example
A PostgreSQL table with 5,000,000 orders, 100 rows per page: 50,000 pages, about 400 MB.

The index on an 8-byte `id` needs about 20 bytes per entry. A leaf that is 90% full holds about 367 entries. That gives 5,000,000 / 367 = about 13,600 leaves, or about 110 MB. One inner page guides to more than 250 children, so about 50 inner pages and one root are enough: **three levels**.

| Query | Rows | Pages with index | Pages with full scan |
|---|---|---|---|
| `id = 7315` | 1 | 3 + 1 = 4 | 50,000 |
| `customer_id = 42` | 40 | 3 + up to 40 = 43 | 50,000 |
| `country = 'IN'` | 1,000,000 | under 3,000 + 50,000 | 50,000 |

In the last row, 20% match. With 100 rows per page, each page has about 20 matches, so no page can be skipped. The index only adds page reads.

```bars
log
id = 7315: 4 pages
customer_id = 42: 43 pages
Full scan: 50000 pages
```

## In code
A simulation: 1,200 rows in table pages of 20, and two indexes as sorted lists with 100 entries per leaf page, plus one root page. The program counts pages and does not measure time.

```python
ROWS, PER_PAGE, PER_LEAF = 1200, 20, 100
customer = [(i * 37) % 400 for i in range(ROWS)]    # 3 rows per customer, spread out
region = [i % 4 for i in range(ROWS)]               # 300 rows per region

def build(column):
    return sorted((value, row) for row, value in enumerate(column))

def lower_bound(index, value):                      # first entry with key >= value
    lo, hi = 0, len(index)
    while lo < hi:
        mid = (lo + hi) // 2
        if index[mid][0] < value:
            lo = mid + 1
        else:
            hi = mid
    return lo

def show(name, index, low, high):
    start, end = lower_bound(index, low), lower_bound(index, high + 1)
    table_pages = {row // PER_PAGE for _, row in index[start:end]}
    leaves = (end - 1) // PER_LEAF - start // PER_LEAF + 1
    total = 1 + leaves + len(table_pages)           # 1 is the root
    print(f"{name}: {end - start} rows, {1 + leaves} index + {len(table_pages)} table "
          f"= {total} pages")

by_customer, by_region = build(customer), build(region)
print(f"full scan: {ROWS // PER_PAGE} pages")
show("customer = 42", by_customer, 42, 42)
show("customer 10 to 14", by_customer, 10, 14)
show("region = 2", by_region, 2, 2)
```

```java
import java.util.*;

public class Main {
    static final int ROWS = 1200, PER_PAGE = 20, PER_LEAF = 100;
    record Entry(int key, int row) {}

    static List<Entry> build(int[] column) {
        var index = new ArrayList<Entry>();
        for (int row = 0; row < column.length; row++) index.add(new Entry(column[row], row));
        index.sort(Comparator.comparingInt(Entry::key).thenComparingInt(Entry::row));
        return index;
    }

    static int lowerBound(List<Entry> index, int value) {   // first entry with key >= value
        int lo = 0, hi = index.size();
        while (lo < hi) {
            int mid = (lo + hi) >>> 1;
            if (index.get(mid).key() < value) lo = mid + 1; else hi = mid;
        }
        return lo;
    }

    static void show(String name, List<Entry> index, int low, int high) {
        int start = lowerBound(index, low), end = lowerBound(index, high + 1);
        var tablePages = new HashSet<Integer>();
        for (Entry e : index.subList(start, end)) tablePages.add(e.row() / PER_PAGE);
        int leaves = (end - 1) / PER_LEAF - start / PER_LEAF + 1, pages = tablePages.size();
        System.out.printf("%s: %d rows, %d index + %d table = %d pages%n",
            name, end - start, 1 + leaves, pages, 1 + leaves + pages);   // 1 is the root
    }

    public static void main(String[] args) {
        int[] customer = new int[ROWS], region = new int[ROWS];
        for (int i = 0; i < ROWS; i++) {
            customer[i] = i * 37 % 400;                     // 3 rows per customer, spread out
            region[i] = i % 4;                              // 300 rows per region
        }
        var byCustomer = build(customer);
        var byRegion = build(region);
        System.out.println("full scan: " + ROWS / PER_PAGE + " pages");
        show("customer = 42", byCustomer, 42, 42);
        show("customer 10 to 14", byCustomer, 10, 14);
        show("region = 2", byRegion, 2, 2);
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <set>
#include <string>
#include <utility>
#include <vector>

constexpr int ROWS = 1200, PER_PAGE = 20, PER_LEAF = 100;
using Index = std::vector<std::pair<int, int>>;     // (key, row)

Index build(const std::vector<int>& column) {
    Index index;
    for (int row = 0; row < ROWS; ++row) index.emplace_back(column[row], row);
    std::sort(index.begin(), index.end());          // pairs compare key first, then row
    return index;
}

int lower_bound(const Index& index, int value) {    // first entry with key >= value
    int lo = 0, hi = static_cast<int>(index.size());
    while (lo < hi) {
        const int mid = lo + (hi - lo) / 2;
        if (index[mid].first < value) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}

void show(const std::string& name, const Index& index, int low, int high) {
    const int start = lower_bound(index, low), end = lower_bound(index, high + 1);
    std::set<int> table_pages;
    for (int i = start; i < end; ++i) table_pages.insert(index[i].second / PER_PAGE);
    const int leaves = (end - 1) / PER_LEAF - start / PER_LEAF + 1;
    const int pages = static_cast<int>(table_pages.size());
    std::cout << name << ": " << end - start << " rows, " << 1 + leaves << " index + "
              << pages << " table = " << 1 + leaves + pages << " pages\n";   // 1 is the root
}

int main() {
    std::vector<int> customer, region;
    for (int i = 0; i < ROWS; ++i) {
        customer.push_back(i * 37 % 400);           // 3 rows per customer, spread out
        region.push_back(i % 4);                    // 300 rows per region
    }
    const Index by_customer = build(customer), by_region = build(region);
    std::cout << "full scan: " << ROWS / PER_PAGE << " pages\n";
    show("customer = 42", by_customer, 42, 42);
    show("customer 10 to 14", by_customer, 10, 14);
    show("region = 2", by_region, 2, 2);
}
```

```go
package main

import (
	"cmp"
	"fmt"
	"slices"
)

const rows, perPage, perLeaf = 1200, 20, 100
type entry struct{ key, row int }

func build(column []int) []entry {
	index := make([]entry, 0, len(column))
	for row, key := range column {
		index = append(index, entry{key, row})
	}
	slices.SortFunc(index, func(a, b entry) int { return cmp.Or(a.key-b.key, a.row-b.row) })
	return index
}

func lowerBound(index []entry, value int) int { // first entry with key >= value
	lo, hi := 0, len(index)
	for lo < hi {
		if mid := (lo + hi) / 2; index[mid].key < value {
			lo = mid + 1
		} else {
			hi = mid
		}
	}
	return lo
}

func show(name string, index []entry, low, high int) {
	start, end := lowerBound(index, low), lowerBound(index, high+1)
	tablePages := map[int]bool{}
	for _, e := range index[start:end] {
		tablePages[e.row/perPage] = true
	}
	inIndex, pages := 1+(end-1)/perLeaf-start/perLeaf+1, len(tablePages) // 1 is the root
	fmt.Printf("%s: %d rows, %d index + %d table = %d pages\n",
		name, end-start, inIndex, pages, inIndex+pages)
}

func main() {
	var customer, region []int
	for i := range rows {
		// 3 rows per customer, spread out, and 300 rows per region
		customer, region = append(customer, i*37%400), append(region, i%4)
	}
	byCustomer := build(customer)
	fmt.Printf("full scan: %d pages\n", rows/perPage)
	show("customer = 42", byCustomer, 42, 42)
	show("customer 10 to 14", byCustomer, 10, 14)
	show("region = 2", build(region), 2, 2)
}
```

```js
const ROWS = 1200, PER_PAGE = 20, PER_LEAF = 100;
const customer = Array.from({ length: ROWS }, (_, i) => (i * 37) % 400); // 3 rows each, spread
const region = Array.from({ length: ROWS }, (_, i) => i % 4);            // 300 rows each

const build = column => column.map((key, row) => ({ key, row }))
  .sort((a, b) => a.key - b.key || a.row - b.row);

function lowerBound(index, value) {        // first entry with key >= value
  let lo = 0, hi = index.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (index[mid].key < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function show(name, index, low, high) {
  const start = lowerBound(index, low), end = lowerBound(index, high + 1);
  const page = (n, size) => Math.floor(n / size);
  const tablePages = new Set(index.slice(start, end).map(e => page(e.row, PER_PAGE))).size;
  const leaves = page(end - 1, PER_LEAF) - page(start, PER_LEAF) + 1;
  const total = 1 + leaves + tablePages;   // 1 is the root
  console.log(`${name}: ${end - start} rows, ${1 + leaves} index + ${tablePages} table ` +
    `= ${total} pages`);
}

const byCustomer = build(customer), byRegion = build(region);
console.log(`full scan: ${ROWS / PER_PAGE} pages`);
show('customer = 42', byCustomer, 42, 42);
show('customer 10 to 14', byCustomer, 10, 14);
show('region = 2', byRegion, 2, 2);
```

```output
full scan: 60 pages
customer = 42: 3 rows, 2 index + 3 table = 5 pages
customer 10 to 14: 15 rows, 2 index + 15 table = 17 pages
region = 2: 300 rows, 4 index + 60 table = 64 pages
```

**What differs between the languages.** The search is written by hand here to show the mechanism. Real programs use `bisect_left` in Python, `std::lower_bound` in C++ and `slices.BinarySearchFunc` in Go. `Collections.binarySearch` in Java is different: with equal keys it may return any of them, not the first one. JavaScript has no binary search, and its `sort` without a function compares numbers as text, so 10 comes before 9.

## What goes wrong
- **The query hides the column.** `WHERE lower(email) = 'a@b.c'` cannot use an index on `email`, because the index is sorted by `email`, not by `lower(email)`. Fix: an index on the expression, `CREATE INDEX ON users (lower(email))`, or a condition on the plain column.
- **A foreign key without an index.** PostgreSQL does not create an index on the referencing column. Deleting one customer then scans the whole `orders` table to check for orders. MySQL InnoDB creates this index itself.
- **Too many indexes.** Inserts become slow, and the indexes push useful pages out of memory. Look at `idx_scan` in `pg_stat_user_indexes`. Remove indexes with 0 uses, but check the replicas too, and keep those that enforce a `UNIQUE` rule.
- **`CREATE INDEX` on a live table.** In PostgreSQL it blocks all writes until it is ready. Use `CREATE INDEX CONCURRENTLY`. If that fails, it leaves an invalid index that you must drop.

| Choose | When |
|---|---|
| B+ tree index | The default: equality, ranges, sorting |
| Partial index, `WHERE status = 'open'` | You always ask for the same small part |
| GIN index | Words in a text, keys in JSON, elements of an array |
| No index | Small tables, or conditions that match a large part of the rows |

## One level deeper
**Where the row lives.** PostgreSQL keeps rows in an unsorted heap, and all indexes are equal: each points to page and slot. InnoDB stores the table **inside** the primary key index. Its other indexes hold the primary key instead of an address, so a lookup walks down two trees. A long primary key therefore makes every other index larger.

**The way between.** For a medium number of matches, PostgreSQL uses a **bitmap scan**. It first collects all row addresses from the index, arranges them by page, and then reads each table page once, in order. So even `country = 'IN'` never reads a page twice, and the CPU checks fewer rows than in a full scan. Where exactly the full scan wins is a question of cost.

**Updates.** PostgreSQL writes a new version of a row on each update, see [[mvcc]]. Normally every index then gets a new entry, even if its column did not change. There is a shortcut, the **heap-only tuple** (HOT): if no indexed column changed and the same page has room, no B+ tree index is touched. So one extra index on a column such as `last_seen` can make every update of that column much more expensive.

**The subtle point.** An index does not make a query "O(log n)". Going down the tree costs three or four pages, and the upper ones are nearly always in memory. The real cost is the visit to the table, once per match. The **physical order** of the rows matters here. Orders are usually inserted by date, so the rows of one week lie together: 10,000 matches may need only about 100 pages. For 10,000 orders of one country, it can be 10,000 pages. A [[covering-index]] avoids it, and the [[query-planner]] estimates it.

A `PRIMARY KEY` or `UNIQUE` constraint of the [[relational-model]] always creates an index, because without one, each insert would have to scan the table for duplicates.

## Check yourself
? What does an index store?
! The values of the indexed columns in sorted order, each with the address of the row, or with the primary key in InnoDB.

? Why not put an index on every column?
! Each insert and delete, and many updates, must change every index. Indexes also need disk space and memory. Most of them would never be used, because their columns match too many rows.

? The column `active` is true for 95% of the rows. You add an index, and the database ignores it for `WHERE active = true`. Is this a bug?
! No. The matches lie on almost every page, so the scan is cheaper. For `active = false` the index can help. A partial index with `WHERE active = false` is much smaller and does the same work.

? After a new index on `last_seen`, updates became slow, although each update changes only this one column. Why?
! Before, the updates were heap-only in PostgreSQL and touched no index. Now an indexed column changes, so each update must add an entry to **every** index of the table.
