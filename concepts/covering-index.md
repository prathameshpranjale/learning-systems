short: A composite index sorts rows by several columns, one after the other, so the order of the columns decides which queries it helps. It is covering for a query if it holds every column that the query needs.
lessons: sql/2, sql/16, sql/9, sql/18
---
## In plain words
A phone book is sorted by last name, and inside one last name by first name. "Garcia, Maria" is quick to find. "All Garcias" is quick too: they stand together. "Everybody named Maria" is slow, because the Marias are spread over the whole book. That is a **composite index**: one index over several columns, sorted by the first, then the second, then the third.

And if your question is only "what is Maria Garcia's phone number?", you never visit her house. The book already has the answer. That is a **covering index**: an index that contains every column a query uses, so the database does not have to read the table.

## Why it exists
A [[db-index|database index]] on one column often leaves too much work. An index on `project` finds all 50,000 tickets of a project. The query wants only the open ones of this month, so the database visits 50,000 rows and throws most of them away.

Two separate indexes, on `project` and on `state`, help only a little. The database must read both lists and compare the row addresses. One index that is sorted by both columns has all matches **next to each other**.

The second cost is the visit to the table. The index entries are neighbours, but their rows lie on many different pages. A covering index removes these visits.

## How it works
Take the index `(project, state, day)`. The database compares two entries by `project`. Only if these are equal, it looks at `state`, and only then at `day`.

```cells
project = 3 AND state = open: 2 open 9, 3 done 4, *3 open 2, *3 open 8, 4 done 1, 4 open 5
state = open: *2 open 9, 3 done 4, *3 open 2, *3 open 8, 4 done 1, *4 open 5
```

In the first line, the matches form one block. In the second they do not. This gives the rule of the **leftmost prefix**: an index helps fully if the conditions use its columns from the left, without a gap.

### Which part of the index is read?
1. Start at the left. Each column with an **equality** (`=`) makes the block smaller.
2. The first column with a **range** (`<`, `>`, `BETWEEN`) sets the start or the end of the block. Then the narrowing normally stops (an exception, the skip scan, comes below).
3. Conditions on later columns can still be checked **inside** the index. They save visits to the table, but not index entries.

| Condition | Block that is read |
|---|---|
| `project = 3 AND state = 'open' AND day > 5` | Exact |
| `project = 3 AND day > 5` | All of project 3, `day` is only checked |
| `project = 3 ORDER BY state, day` | All of project 3, no sort needed |
| `project = 3 ORDER BY day` | All of project 3, and a sort |
| `state = 'open'` | Usually the whole index, or the table |

So the usual recipe is: **equality columns first, then the column for the range or the sort.** The order of the conditions in the `WHERE` text does not matter.

### When the table is not needed
After the block is found, the database asks: are all columns of the query in the index, those in `SELECT`, `WHERE` and `ORDER BY`? If yes, it answers from the index alone. PostgreSQL calls this an **index-only scan**. MySQL shows `Using index`.

## Worked example
Project 3 has 50,000 tickets. 10% are open, and 10% are from the last 30 days, evenly mixed. `day` is a day number, and today is 365. The query:

```sql
SELECT day, points FROM tickets
WHERE project = 3 AND state = 'open' AND day > 335;
```

The result has 50,000 x 0.1 x 0.1 = 500 rows. In the worst case, each row lies on its own table page.

| Index | Entries read | Table visits |
|---|---|---|
| `(project)` | 50,000 | 50,000 |
| `(project, day, state)` | 5,000 | 500 |
| `(project, state, day)` | 500 | 500 |
| `(project, state, day)` plus `points` | 500 | 0 |

Line 2 has the range before the equality. The block holds all tickets of 30 days, and without a skip scan `state` is checked in each entry. Line 3 needs ten times fewer entries, only because two columns changed places. In line 4, 500 entries of about 40 bytes are 20 KB. That is three pages of 8 KB in place of 500 table visits.

## In code
A simulation of an index on `(project, state, prio)` with 1,000 tickets. Each condition is a value, or -1 for "no condition". The last argument is the column in the `SELECT`. The program narrows the block with the leftmost equalities, checks the rest inside the index, and visits the table only if the selected column is not in the index.

```python
from bisect import bisect_left

# (project, state, prio, row): 10 projects, 4 states, 5 priorities, 5 tickets for each mix
index = sorted((i % 10, i // 10 % 4, i // 40 % 5, i) for i in range(1000))

COLUMNS = ("project", "state", "prio")

def search(name, want, select):
    prefix = []
    for value in want:                   # the leftmost prefix ends at the first gap
        if value < 0:
            break
        prefix.append(value)
    start, end = 0, len(index)
    if prefix:
        start = bisect_left(index, tuple(prefix))
        prefix[-1] += 1                  # the first possible entry after the block
        end = bisect_left(index, tuple(prefix))
    hits = sum(all(w < 0 or w == e for w, e in zip(want, entry))
               for entry in index[start:end])
    visits = 0 if select in COLUMNS else hits        # covering: the index has the answer
    print(f"{name}: {end - start} entries read, {hits} match, {visits} table visits")

search("project, state, prio", (3, 2, 4), "title")
search("project, state", (3, 2, -1), "title")
search("project, prio", (3, -1, 4), "title")
search("state", (-1, 2, -1), "title")
search("project, state, covered", (3, 2, -1), "prio")
```

```java
import java.util.*;

public class Main {
    static final int[][] INDEX = new int[1000][];
    static final List<String> COLUMNS = List.of("project", "state", "prio");

    static int lowerBound(int[] key) {               // first entry >= key; a prefix is smaller
        int lo = 0, hi = INDEX.length;
        while (lo < hi) {
            int mid = (lo + hi) >>> 1;
            if (Arrays.compare(INDEX[mid], key) < 0) lo = mid + 1; else hi = mid;
        }
        return lo;
    }

    static void search(String name, int[] want, String select) {
        int n = 0;
        while (n < want.length && want[n] >= 0) n++; // the leftmost prefix ends at the first gap
        int start = 0, end = INDEX.length;
        if (n > 0) {
            int[] key = Arrays.copyOf(want, n);
            start = lowerBound(key);
            key[n - 1]++;                            // the first possible entry after the block
            end = lowerBound(key);
        }
        int hits = 0;
        for (int i = start; i < end; i++) {
            boolean ok = true;
            for (int c = 0; c < want.length; c++) ok &= want[c] < 0 || want[c] == INDEX[i][c];
            if (ok) hits++;
        }
        int visits = COLUMNS.contains(select) ? 0 : hits;    // covering: the index has the answer
        System.out.printf("%s: %d entries read, %d match, %d table visits%n",
            name, end - start, hits, visits);
    }

    public static void main(String[] args) {
        // (project, state, prio, row): 10 projects, 4 states, 5 priorities, 5 tickets each
        for (int i = 0; i < 1000; i++) INDEX[i] = new int[] {i % 10, i / 10 % 4, i / 40 % 5, i};
        Arrays.sort(INDEX, Arrays::compare);
        search("project, state, prio", new int[] {3, 2, 4}, "title");
        search("project, state", new int[] {3, 2, -1}, "title");
        search("project, prio", new int[] {3, -1, 4}, "title");
        search("state", new int[] {-1, 2, -1}, "title");
        search("project, state, covered", new int[] {3, 2, -1}, "prio");
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <string>
#include <vector>

using Key = std::vector<int>;            // vectors compare from left to right, like an index
std::vector<Key> table_index;
const std::vector<std::string> columns = {"project", "state", "prio"};

auto lower(const Key& key) {
    return std::lower_bound(table_index.begin(), table_index.end(), key);
}

void search(const std::string& name, const Key& want, const std::string& select) {
    Key prefix;
    for (int value : want) {             // the leftmost prefix ends at the first gap
        if (value < 0) break;
        prefix.push_back(value);
    }
    auto start = table_index.begin(), end = table_index.end();
    if (!prefix.empty()) {
        start = lower(prefix);
        ++prefix.back();                 // the first possible entry after the block
        end = lower(prefix);
    }
    const auto hits = std::count_if(start, end, [&](const Key& entry) {
        for (std::size_t c = 0; c < want.size(); ++c)
            if (want[c] >= 0 && want[c] != entry[c]) return false;
        return true;
    });
    // covering: the index has the answer
    const bool covered = std::find(columns.begin(), columns.end(), select) != columns.end();
    std::cout << name << ": " << end - start << " entries read, " << hits << " match, "
              << (covered ? 0 : hits) << " table visits\n";
}

int main() {
    // (project, state, prio, row): 10 projects, 4 states, 5 priorities, 5 tickets for each mix
    for (int i = 0; i < 1000; ++i) table_index.push_back({i % 10, i / 10 % 4, i / 40 % 5, i});
    std::sort(table_index.begin(), table_index.end());
    search("project, state, prio", {3, 2, 4}, "title");
    search("project, state", {3, 2, -1}, "title");
    search("project, prio", {3, -1, 4}, "title");
    search("state", {-1, 2, -1}, "title");
    search("project, state, covered", {3, 2, -1}, "prio");
}
```

```go
package main

import (
	"fmt"
	"slices"
)

var index [][]int
var columns = []string{"project", "state", "prio"}

func lower(key []int) int { // first entry >= key; a prefix is smaller than the full entry
	pos, _ := slices.BinarySearchFunc(index, key, slices.Compare[[]int])
	return pos
}

func search(name string, want []int, selected string) {
	n := 0
	for n < len(want) && want[n] >= 0 { // the leftmost prefix ends at the first gap
		n++
	}
	start, end := 0, len(index)
	if n > 0 {
		key := slices.Clone(want[:n])
		start = lower(key)
		key[n-1]++ // the first possible entry after the block
		end = lower(key)
	}
	hits := 0
	for _, entry := range index[start:end] {
		ok := true
		for c, w := range want {
			ok = ok && (w < 0 || w == entry[c])
		}
		if ok {
			hits++
		}
	}
	visits := hits
	if slices.Contains(columns, selected) { // covering: the index has the answer
		visits = 0
	}
	fmt.Printf("%s: %d entries read, %d match, %d table visits\n", name, end-start, hits, visits)
}

func main() {
	// (project, state, prio, row): 10 projects, 4 states, 5 priorities, 5 tickets for each mix
	for i := range 1000 {
		index = append(index, []int{i % 10, i / 10 % 4, i / 40 % 5, i})
	}
	slices.SortFunc(index, slices.Compare[[]int])
	search("project, state, prio", []int{3, 2, 4}, "title")
	search("project, state", []int{3, 2, -1}, "title")
	search("project, prio", []int{3, -1, 4}, "title")
	search("state", []int{-1, 2, -1}, "title")
	search("project, state, covered", []int{3, 2, -1}, "prio")
}
```

```js
// Compares from left to right. If the key is only a prefix, its columns decide alone.
function compare(entry, key) {
  for (let c = 0; c < key.length; c++) if (entry[c] !== key[c]) return entry[c] - key[c];
  return 0;
}

// (project, state, prio, row): 10 projects, 4 states, 5 priorities, 5 tickets for each mix
const index = Array.from({ length: 1000 }, (_, i) =>
  [i % 10, Math.floor(i / 10) % 4, Math.floor(i / 40) % 5, i]).sort(compare);

function lower(key) {                    // first entry >= key
  let lo = 0, hi = index.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (compare(index[mid], key) < 0) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

const COLUMNS = ['project', 'state', 'prio'];

function search(name, want, select) {
  const gap = want.findIndex(w => w < 0);  // the leftmost prefix ends at the first gap
  const key = gap < 0 ? [...want] : want.slice(0, gap);
  let start = 0, end = index.length;
  if (key.length > 0) {
    start = lower(key);
    key[key.length - 1]++;               // the first possible entry after the block
    end = lower(key);
  }
  const hits = index.slice(start, end)
    .filter(entry => want.every((w, c) => w < 0 || w === entry[c])).length;
  const visits = COLUMNS.includes(select) ? 0 : hits;   // covering: the index has the answer
  console.log(`${name}: ${end - start} entries read, ${hits} match, ${visits} table visits`);
}

search('project, state, prio', [3, 2, 4], 'title');
search('project, state', [3, 2, -1], 'title');
search('project, prio', [3, -1, 4], 'title');
search('state', [-1, 2, -1], 'title');
search('project, state, covered', [3, 2, -1], 'prio');
```

```output
project, state, prio: 5 entries read, 5 match, 5 table visits
project, state: 25 entries read, 25 match, 25 table visits
project, prio: 100 entries read, 20 match, 20 table visits
state: 1000 entries read, 250 match, 250 table visits
project, state, covered: 25 entries read, 25 match, 0 table visits
```

**What differs between the languages.** Python tuples and C++ vectors compare from left to right by themselves, exactly like index entries. Java needs `Arrays.compare`, and Go needs `slices.Compare`. JavaScript has nothing for this: `<` on two arrays compares them as **text**, so `[10] < [9]` is true.

## What goes wrong
- **The range comes first.** `(day, state)` for `state = 'open' AND day > 335` reads all tickets of the period. Fix: `(state, day)`.
- **"The most selective column first."** This old advice misleads. If all columns have an equality, their order does not change the size of the block. Put the column first that more of your queries use alone.
- **`SELECT *` destroys the covering index.** One more column, and every row needs a table visit again.
- **An index that another one replaces.** `(project)` is usually unnecessary next to `(project, state, day)`. It costs time on every write. But keep it if it is `UNIQUE`, because it enforces a rule.

| Choose | When |
|---|---|
| Column in the key | You filter or sort by it |
| Column in `INCLUDE` | You only return it |
| Leave it out | It is wide, or it changes often |

## One level deeper
**Payload columns.** PostgreSQL (since version 11) and SQL Server can write `CREATE INDEX ON tickets (project, state, day) INCLUDE (points)`. The column `points` is stored only in the leaves and is not part of the order. This also works with a `UNIQUE` index: the rule applies only to the key columns. MySQL has no `INCLUDE`, so there you add the column at the end of the key. But each InnoDB index already contains the primary key. If that is `id`, an index on `(email)` covers `SELECT id FROM users WHERE email = ...`.

**Index-only is not always only.** In PostgreSQL an index entry does not say which transactions may see the row, see [[mvcc]]. So the scan looks into the **visibility map**, which has a bit for each table page: "everything here is visible to all". If the bit is missing, the database must visit the table. The plan shows this as `Heap Fetches: 48210`. `VACUUM` sets the bits, and since PostgreSQL 19 normal table scans can set them too. Each change of a row clears the bit of its page, so a table with constant updates profits little from a covering index.

**Skip scan.** "Without the first column, the index is useless" is no longer always true. If the first column has few different values, the database can jump to each of them and search there. PostgreSQL since 18, SQLite (after `ANALYZE`) and MySQL since 8.0.13 (only if the index covers the query) can do this. With 4 projects it means about 4 short searches. With 100,000 projects it does not pay. PostgreSQL can also jump over a gap in the middle: for `project = 3 AND day > 5` it searches once per state. Do not design for it.

**Direction.** An index can be read backwards, so `(state, day)` also serves `ORDER BY state DESC, day DESC`. But `ORDER BY state ASC, day DESC` needs an index with `day DESC` to avoid a sort.

The [[query-planner]] decides by cost which index is used. The structure below is the [[b-tree]].

## Check yourself
? An index is on `(a, b, c)`. Which conditions can use it fully: `a = 1`, `b = 2`, `a = 1 AND b = 2`, `a = 1 AND c = 3`?
! `a = 1` and `a = 1 AND b = 2` use a prefix without a gap. `a = 1 AND c = 3` narrows only by `a` and checks `c` in each entry. `b = 2` has no prefix. Only a skip scan can do better in these two cases.

? What makes an index covering?
! It is a property of the pair of index and query. All columns that the query uses must be in the index. The same index can cover one query and not another.

? Design an index for `WHERE user_id = ? AND created_at > ? ORDER BY created_at`.
! `(user_id, created_at)`. The equality comes first, then the range. Inside one user, the entries are already sorted by time, so there is no sort.

? The plan says "Index Only Scan", but the query is slow and shows `Heap Fetches: 900000`. What happened?
! Many table pages are not marked in the visibility map, because rows changed since the last `VACUUM`. The scan visits the table for them. Run `VACUUM`, and let autovacuum run more often for this table.
