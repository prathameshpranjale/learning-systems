short: Pagination returns a long list in small parts. Offset pagination counts rows to skip. Cursor pagination remembers the last row and continues after it, which stays fast and correct.
lessons: api-design/7, api-design/1, api-design/19, sql/2
---
## In plain words
You read a long book over many evenings. You can remember "I have read 212 pages", or you can leave a bookmark at the last line. If somebody tears out ten pages from the beginning, your number is wrong, but the bookmark is still in the right place.

**Pagination** means that an API returns a long list in parts, called pages. With **offset pagination**, the client says how many rows to skip. With **cursor pagination**, it sends back a mark that names the last row it has seen, and the server continues after that row. The database technique behind the cursor is called **keyset pagination**.

## Why it exists
`GET /events` works well with 50 rows in the test database. In production the table has 2 million rows. At about 500 bytes each, one reply is 1 GB. The proxy stops waiting, and a phone cannot show it anyway.

So every list in a [[rest|REST]] API needs a limit from the first day. Adding one later breaks clients, because they believe that they receive everything.

The first idea is page numbers: `?page=5&size=20`. It maps directly to SQL, `LIMIT 20 OFFSET 80`, and a user can jump to any page. It has two weak points that no small test shows: deep pages are slow, and the list may move while somebody reads it.

## How it works
### Offset
The database cannot jump to row 80,001. An index is sorted by value, and it does not store the position of a row. So the database walks over 80,000 entries, throws them away, and returns the next 20.

### Keyset
The client sends the sort values of the last row. The database searches for that place in the [[b-tree]] index in a few steps, and then reads 20 neighbours.

```cells
Offset, page 3: skip, skip, skip, skip, skip, skip, *3, *2, *1
Keyset after row 4: -, -, -, -, -, jump, *3, *2, *1
```

Four rules make it work:

1. **The order must be unique.** Many events can share one time. Sort by `(created_at, id)`, so that no two rows are equal. Both columns must be `NOT NULL`, because a comparison with NULL is never true and such rows would disappear.
2. **An index must match.** Filter columns come first, then the sort columns: `(account_id, created_at, id)`. See [[db-index]].
3. **Compare all sort columns together.** A row comes after the cursor if its time is earlier, or if the time is equal and its ID is smaller.
4. **Ask for one row more than the limit.** If 21 rows come back for a limit of 20, there is a next page. Return 20.

```sql
SELECT id, created_at, title FROM events
WHERE account_id = 12
  AND (created_at, id) < ('2026-12-01 10:20', 7)
ORDER BY created_at DESC, id DESC
LIMIT 21;
```

The API encodes the last row as one string, often in Base64, and returns it as `next_cursor`. The client treats it as **opaque**: it sends it back and never looks inside. So you can change the content later.

## Worked example
Nine events, newest first, page size 3. Events 7 and 6 have the same time, 10:20. After page 1, somebody deletes event 8.

| | Offset | Keyset |
|---|---|---|
| Page 1 | 9, 8, 7 | 9, 8, 7 |
| Event 8 is deleted | 9, 7, 6, 5, 4, 3, 2, 1 | 9, 7, 6, 5, 4, 3, 2, 1 |
| Request for page 2 | skip 3 | after (10:20, 7) |
| Page 2 | 5, 4, 3 | 6, 5, 4 |
| Page 3 | 2, 1 | 3, 2, 1 |

With the offset, event 6 moved into the place that was already read. The client never sees it, and nobody gets an error. An insert at the top does the opposite: a row comes twice.

A cursor with only the time also fails here. `created_at < 10:20` skips event 6, because its time is equal, not smaller.

Now the cost. A script reads 1,000,000 rows in pages of 100, so it needs 10,000 requests:

- **Offset**: page p reads 100 × p rows. The sum is 100 × (10,000 × 10,001 / 2) = 5,000,500,000 rows.
- **Keyset**: about 101 rows per page, so about 1,010,000 rows.

That is a factor of about 5,000. Twice as many rows mean about four times the work with offset, but only twice the work with keyset.

## In code
A simulation of the table above. The sorted list plays the index. `read` counts the rows that the "database" touches, and each page asks for one extra row.

```python
from bisect import bisect_right

SIZE = 3

def fresh():     # (minute, id), newest first; events 7 and 6 share a minute
    return [(50, 9), (30, 8), (20, 7), (20, 6), (15, 5), (12, 4), (9, 3), (5, 2), (1, 1)]

def by_offset(rows, skip):
    taken = rows[skip:skip + SIZE + 1]
    return taken, min(skip, len(rows)) + len(taken)      # skipped rows are read too

def by_cursor(rows, cursor):
    start = 0
    if cursor:                                           # binary search, like an index
        start = bisect_right(rows, (-cursor[0], -cursor[1]), key=lambda r: (-r[0], -r[1]))
    taken = rows[start:start + SIZE + 1]
    return taken, len(taken)

def walk(name, use_cursor):
    rows, out, read, skip, cursor = fresh(), [], 0, 0, None
    while True:
        taken, cost = by_cursor(rows, cursor) if use_cursor else by_offset(rows, skip)
        read += cost
        page = taken[:SIZE]
        out.append(" ".join(str(r[1]) for r in page))
        if len(taken) <= SIZE:                           # no extra row: this was the last page
            break
        cursor, skip = page[-1], skip + SIZE
        rows = [r for r in rows if r[1] != 8]            # somebody deletes event 8
    print(f"{name}: {' | '.join(out)}  (rows read: {read})")

walk("offset", False)
walk("cursor", True)
```

```java
import java.util.*;

public class Main {
    static final int SIZE = 3;
    record Event(int minute, int id) {}

    static final Comparator<Event> NEWEST_FIRST =
        Comparator.comparingInt(Event::minute).thenComparingInt(Event::id).reversed();

    static List<Event> fresh() {                 // events 7 and 6 share a minute
        int[] minutes = {1, 5, 9, 12, 15, 20, 20, 30, 50};
        var rows = new ArrayList<Event>();
        for (int id = 9; id >= 1; id--) rows.add(new Event(minutes[id - 1], id));
        return rows;
    }

    static int firstAfter(List<Event> rows, Event cursor) {    // binary search, like an index
        if (cursor == null) return 0;
        int at = Collections.binarySearch(rows, cursor, NEWEST_FIRST);
        return at >= 0 ? at + 1 : -at - 1;                     // the row may be deleted by now
    }

    static void walk(String name, boolean useCursor) {
        var rows = fresh();
        var out = new ArrayList<String>();
        Event cursor = null;
        for (int skip = 0, read = 0; ; skip += SIZE) {
            int from = useCursor ? firstAfter(rows, cursor) : Math.min(skip, rows.size());
            int to = Math.min(from + SIZE + 1, rows.size());   // one row more than a page
            read += useCursor ? to - from : to;                // offset reads skipped rows too
            var page = List.copyOf(rows.subList(from, Math.min(from + SIZE, to)));
            out.add(String.join(" ", page.stream().map(e -> "" + e.id()).toList()));
            if (to - from <= SIZE) {                           // no extra row: the last page
                System.out.printf("%s: %s  (rows read: %d)%n", name, String.join(" | ", out), read);
                return;
            }
            cursor = page.getLast();
            rows.removeIf(e -> e.id() == 8);                   // somebody deletes event 8
        }
    }

    public static void main(String[] args) {
        walk("offset", false);
        walk("cursor", true);
    }
}
```

```cpp
#include <algorithm>
#include <functional>
#include <iostream>
#include <optional>
#include <string>
#include <utility>
#include <vector>

using Event = std::pair<int, int>;             // minute, id: a pair compares both in order
using Rows = std::vector<Event>;
constexpr size_t SIZE = 3;

Rows take(const Rows& rows, size_t from) {     // one row more than a page
    from = std::min(from, rows.size());
    size_t to = std::min(from + SIZE + 1, rows.size());
    Rows out;
    for (size_t i = from; i < to; i++) out.push_back(rows[i]);
    return out;
}

void walk(const std::string& name, bool use_cursor) {
    Rows rows = {{50, 9}, {30, 8}, {20, 7}, {20, 6}, {15, 5}, {12, 4}, {9, 3}, {5, 2}, {1, 1}};
    std::optional<Event> cursor;
    size_t read = 0;
    std::cout << name << ": ";
    for (size_t skip = 0;; skip += SIZE) {
        size_t from = skip;
        if (use_cursor) {                      // binary search, like an index
            from = 0;
            if (cursor) {
                auto it = std::upper_bound(rows.begin(), rows.end(), *cursor, std::greater<>());
                from = static_cast<size_t>(it - rows.begin());
            }
        } else {
            read += std::min(skip, rows.size());   // skipped rows are read too
        }
        Rows taken = take(rows, from);
        read += taken.size();
        size_t n = std::min(SIZE, taken.size());
        for (size_t i = 0; i < n; i++) std::cout << (i ? " " : "") << taken[i].second;
        if (taken.size() <= SIZE) break;       // no extra row: this was the last page
        std::cout << " | ";
        cursor = taken[SIZE - 1];
        std::erase_if(rows, [](const Event& e) { return e.second == 8; });  // event 8 is deleted
    }
    std::cout << "  (rows read: " << read << ")\n";
}

int main() {
    walk("offset", false);
    walk("cursor", true);
}
```

```go
package main

import (
	"fmt"
	"slices"
	"sort"
	"strings"
)

const size = 3

type event struct{ minute, id int }

func (e event) after(c event) bool { // e stands behind c in the order "newest first"
	return e.minute < c.minute || e.minute == c.minute && e.id < c.id
}

func walk(name string, useCursor bool) {
	rows := []event{{50, 9}, {30, 8}, {20, 7}, {20, 6}, {15, 5}, {12, 4}, {9, 3}, {5, 2}, {1, 1}}
	var out []string
	var cursor *event
	read := 0
	for skip := 0; ; skip += size {
		from := 0
		if !useCursor {
			from = min(skip, len(rows))
			read += from // skipped rows are read too
		} else if cursor != nil { // binary search, like an index
			from = sort.Search(len(rows), func(i int) bool { return rows[i].after(*cursor) })
		}
		taken := rows[from:min(from+size+1, len(rows))] // one row more than a page
		read += len(taken)
		var ids []string
		for _, e := range taken[:min(size, len(taken))] {
			ids = append(ids, fmt.Sprint(e.id))
		}
		out = append(out, strings.Join(ids, " "))
		if len(taken) <= size { // no extra row: this was the last page
			break
		}
		last := taken[size-1] // a copy, because the delete below moves the rows
		cursor = &last
		rows = slices.DeleteFunc(rows, func(e event) bool { return e.id == 8 }) // event 8 is deleted
	}
	fmt.Printf("%s: %s  (rows read: %d)\n", name, strings.Join(out, " | "), read)
}

func main() {
	walk("offset", false)
	walk("cursor", true)
}
```

```js
const SIZE = 3;
const fresh = () => // [minute, id], newest first; events 7 and 6 share a minute
  [[50, 9], [30, 8], [20, 7], [20, 6], [15, 5], [12, 4], [9, 3], [5, 2], [1, 1]];

function firstAfter(rows, [minute, id]) { // binary search, like an index
  let lo = 0, hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1, [m, i] = rows[mid];
    if (m < minute || (m === minute && i < id)) hi = mid; else lo = mid + 1;
  }
  return lo;
}

function walk(name, useCursor) {
  let rows = fresh(), cursor = null, read = 0;
  const out = [];
  for (let skip = 0; ; skip += SIZE) {
    let from = 0;
    if (!useCursor) {
      from = Math.min(skip, rows.length);
      read += from;                                 // skipped rows are read too
    } else if (cursor) from = firstAfter(rows, cursor);
    const taken = rows.slice(from, from + SIZE + 1); // one row more than a page
    read += taken.length;
    const page = taken.slice(0, SIZE);
    out.push(page.map(([, id]) => id).join(' '));
    if (taken.length <= SIZE) break;                // no extra row: this was the last page
    cursor = page.at(-1);
    rows = rows.filter(([, id]) => id !== 8);       // somebody deletes event 8
  }
  console.log(`${name}: ${out.join(' | ')}  (rows read: ${read})`);
}

walk('offset', false);
walk('cursor', true);
```

```output
offset: 9 8 7 | 5 4 3 | 2 1  (rows read: 19)
cursor: 9 8 7 | 6 5 4 | 3 2 1  (rows read: 11)
```

Event 6 is missing in the first line. The offset version also read 19 rows to return 8.

**What differs between the languages.** A pair in C++ and a tuple in Python compare field by field, exactly like the SQL row `(created_at, id)`. In JavaScript, `[20, 6] < [20, 7]` also runs, but it compares the arrays as text, so `[9, 3] < [15, 5]` is false. Write the two conditions by hand there.

## What goes wrong
- **The sort order is not unique.** Rows with equal values change places between two queries, so some come twice and others never. Fix: add the ID as the last sort column, also with offset.
- **The sort value changes.** In a list sorted by `updated_at`, a row can jump in front of or behind the cursor. Fix: sort by a value that never changes, or use a change feed for synchronisation.
- **No maximum.** A client sends `limit=1000000`. Fix: cap the limit on the server and document it.
- **The total is counted on every page.** `COUNT(*)` with a filter must visit all matching rows, and this can cost more than the page. Fix: leave it out, or return an estimate.
- **The cursor is trusted.** Clients can decode and change it. Fix: check permissions on every request, and take the account from the login, not from the cursor.

| Choose | When |
|---|---|
| Offset | Small tables, admin screens, users who need "page 7 of 12" |
| Cursor | Feeds, exports, public APIs, anything that grows |

## One level deeper
**The comparison must fit the index.** PostgreSQL uses `(created_at, id) < (x, y)` directly as a start point in a matching index. The MySQL manual warns that a row comparison after an equal condition may use only the first column of the index. It recommends the long form: `created_at < x OR (created_at = x AND id < y)`. In PostgreSQL the long form has the opposite problem: because of the `OR`, it is normally only a filter, not a start point. Adding `AND created_at <= x` gives the index a place to start. Look at the plan in your database. With mixed directions, such as price ascending and ID descending, the short form is wrong everywhere, and you need the long form.

**Precision loses rows.** PostgreSQL stores microseconds, a JavaScript `Date` only milliseconds. If the cursor passes through a `Date`, 10:20:00.123456 becomes 10:20:00.123. Now the cursor is a little too early, and in a descending list, rows between the two values are skipped. Build the cursor from the exact database value.

**A cursor is not a snapshot.** It guarantees that rows which stay unchanged come exactly once. New rows behind the cursor do appear, new rows in front of it do not. Elasticsearch shows both ideas: `from` plus `size` is limited to 10,000 hits by default. Beyond that, you use `search_after`, together with a "point in time" if you need a fixed view.

**Offset has a cheaper form.** A [[covering-index]] lets the database skip entries without reading the table rows. This lowers the cost per skipped row, but the number of skipped rows stays.

## Check yourself
? Why is page 5,000 slow with offset, although an index exists?
! The index is sorted by value and does not know positions. The database must walk over all entries of the 4,999 pages before it and throw them away.

? Why does the cursor contain the ID and not only the time?
! Several rows can have the same time. With only the time, "smaller than" skips the rest of that group. The ID makes every position unique.

? A designer wants page numbers and a "last page" button on a list with 50 million rows. What do you say?
! Deep page numbers are slow and the total is expensive to count. Offer next and previous, plus filters and a jump to a date. A jump to a date is a cursor, so it is fast.

? A nightly export by page number sometimes misses a few rows. No errors are logged. Why?
! Rows are deleted while the export runs. Later rows move forward into pages that were already read. The export must continue from the last row it has seen, not from a number.
