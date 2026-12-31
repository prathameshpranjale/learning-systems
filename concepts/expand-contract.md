short: A way to change a table while old and new versions of the code use it. First add the new form, then move the data and the code step by step, and remove the old form last. Until then, each step can be undone.
lessons: sql/17, system-design/25, microservices/16, storage-engines/14
---
## In plain words
A town replaces a bridge. It does not tear down the old bridge on Monday and open the new one in a year. It builds the new bridge **next to** the old one, moves the traffic lane by lane, waits until nobody drives over the old one, and only then removes it.

**Expand and contract** does the same with a database schema. You **expand** it, so that it supports the old and the new form at the same time. You move data and code in small steps. Then you **contract** it: you remove the old form. No step needs all programs to change at the same moment.

## Why it exists
The change looks like one line: `ALTER TABLE accounts RENAME COLUMN ...`. The database does it in milliseconds. But the code on 20 servers still asks for the old name, and every request fails until the last server has the new version.

You cannot switch the database and all servers in the same instant. A rolling release ([[deployment-strategies]]) takes minutes, and for all that time **two versions of the code use one schema**. If the new version has a fault, you roll back, and then the old code meets the new schema again.

The old answer was a maintenance window: stop everything at night, change, start. That works for a small shop. It does not work for a service with users in all time zones, or for a change that takes seven hours.

## How it works
One rule creates all the steps: **each state of the schema must work with the code version before it and the version after it.** Our example replaces the column `active` (true or false) by `status` (a text), because the business wants more states later.

```timeline
unit days
Column active: 0-9 in use; 9-12! unused; 12-13 dropped
Column status: 1-3 being filled; 3-5 checked; 5-13 in use
Code writes: 0-1 old; 1-9 both columns; 9-13 new
Code reads: 0-5 old column; 5-13 new column
```

1. **Expand.** Add `status`. It must allow NULL or have a default, because old code inserts rows without it. NULL is better here: it shows that the row is not filled yet, while a default looks like a real value.
2. **Write both.** Release code that writes both columns in the same statement and still reads `active`.
3. **Backfill.** Fill `status` for old rows, in small batches. Start the final pass only after the last server with the old code has stopped.
4. **Check.** Count the rows in which the two columns disagree. The result must be 0.
5. **Read new.** Release code that reads `status` and still writes both.
6. **Write new only.** Release code that does not know `active`. If `active` is NOT NULL without a default, relax that first.
7. **Contract.** Drop `active`.

Steps 2 and 5 look alike but must be separate releases. Otherwise a new server reads `status` while an old one still writes only `active`.

## Worked example
Which code works with which data? V1 is the original code. Read each row from left to right.

| Code | Reads | Writes | Safe when | Way back |
|---|---|---|---|---|
| V1 | active | active | No V3 is running | |
| V2 | active | both | `status` exists, and no V4 is running | V1. Then repeat the backfill |
| V3 | status | both | Backfill is done and checked | V2, nothing is lost |
| V4 | status | status | No V2 is running | V3, but **not** V2 |

The last cell is where many plans fail. V4 no longer writes `active`. After ten minutes, this column is out of date. V3 does not care, because it reads `status`. V2 would show old values. So wait some days with V3 before you release V4.

Now the time. The table has 80 million rows. A batch of 5,000 rows takes 0.2 s, and the job pauses 0.3 s after it, so that the replicas can follow.

- Batches: 80,000,000 / 5,000 = 16,000
- Time: 16,000 × 0.5 s = 8,000 s, about 2 hours and 13 minutes

One single `UPDATE` would be one [[transaction]]. It would hold locks on all changed rows until its end, and one error would undo everything.

```sql
UPDATE accounts SET status = CASE WHEN active THEN 'active' ELSE 'closed' END
WHERE id > 15000 AND id <= 20000
  AND status IS DISTINCT FROM CASE WHEN active THEN 'active' ELSE 'closed' END;
```

## In code
A simulation of the table in memory. During the release, a V1 and a V2 server run at the same time. The program compares three ways to backfill, and then shows two ways back.

```python
def text(active):
    return "active" if active else "closed"

def write_v1(t, id, active):                      # does not know the column status
    t.setdefault(id, {"status": None})["active"] = active

def write_v2(t, id, active):                      # V2 and V3 write both columns
    t[id] = {"active": active, "status": text(active)}

def write_v4(t, id, active):
    t[id]["status"] = text(active)                # active is no longer written

def backfill(t, only_empty):
    for row in t.values():
        if row["status"] is None or not only_empty:
            row["status"] = text(row["active"])

def differ(t):                                    # the check before reads are switched
    return " ".join(str(i) for i in sorted(t) if t[i]["status"] != text(t[i]["active"])) or "none"

def rollout(early, only_empty):
    t = {}
    for id in (1, 2, 3):
        write_v1(t, id, id != 2)
    write_v2(t, 1, False)                         # a V2 server closes account 1
    if early:
        backfill(t, only_empty)
    write_v1(t, 1, True)                          # a V1 server opens it again
    write_v1(t, 4, True)                          # and creates account 4. Then V1 stops
    if not early:
        backfill(t, only_empty)
    return t

print("early, only empty rows: wrong", differ(rollout(True, True)))
print("late, only empty rows:  wrong", differ(rollout(False, True)))
table = rollout(False, False)
print("late, all rows:         wrong", differ(table))
write_v2(table, 3, False)
print("back from V3 to V2:     wrong", differ(table))
write_v4(table, 2, True)
print("back from V4 to V2:     wrong", differ(table))
```

```java
import java.util.*;
import java.util.stream.Collectors;

public class Main {
    static class Row { boolean active; String status; }

    static String text(boolean active) { return active ? "active" : "closed"; }

    static void writeV1(Map<Integer, Row> t, int id, boolean active) {
        t.computeIfAbsent(id, k -> new Row()).active = active;   // does not know status
    }
    static void writeV2(Map<Integer, Row> t, int id, boolean active) {
        writeV1(t, id, active);                   // V2 and V3 write both columns
        t.get(id).status = text(active);
    }
    static void writeV4(Map<Integer, Row> t, int id, boolean active) {
        t.get(id).status = text(active);          // active is no longer written
    }
    static void backfill(Map<Integer, Row> t, boolean onlyEmpty) {
        for (Row r : t.values())
            if (r.status == null || !onlyEmpty) r.status = text(r.active);
    }
    static String differ(Map<Integer, Row> t) {   // the check before reads are switched
        String ids = t.entrySet().stream()
                .filter(e -> !text(e.getValue().active).equals(e.getValue().status))
                .map(e -> e.getKey().toString()).collect(Collectors.joining(" "));
        return ids.isEmpty() ? "none" : ids;
    }
    static Map<Integer, Row> rollout(boolean early, boolean onlyEmpty) {
        var t = new TreeMap<Integer, Row>();
        for (int id = 1; id <= 3; id++) writeV1(t, id, id != 2);
        writeV2(t, 1, false);                     // a V2 server closes account 1
        if (early) backfill(t, onlyEmpty);
        writeV1(t, 1, true);                      // a V1 server opens it again
        writeV1(t, 4, true);                      // and creates account 4. Then V1 stops
        if (!early) backfill(t, onlyEmpty);
        return t;
    }
    public static void main(String[] args) {
        System.out.println("early, only empty rows: wrong " + differ(rollout(true, true)));
        System.out.println("late, only empty rows:  wrong " + differ(rollout(false, true)));
        var table = rollout(false, false);
        System.out.println("late, all rows:         wrong " + differ(table));
        writeV2(table, 3, false);
        System.out.println("back from V3 to V2:     wrong " + differ(table));
        writeV4(table, 2, true);
        System.out.println("back from V4 to V2:     wrong " + differ(table));
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <optional>
#include <string>

struct Row { bool active = false; std::optional<std::string> status; };   // empty = NULL
using Table = std::map<int, Row>;

std::string text(bool active) { return active ? "active" : "closed"; }

void write_v1(Table& t, int id, bool active) { t[id].active = active; }  // does not know status
void write_v2(Table& t, int id, bool active) { t[id] = {active, text(active)}; }   // both
void write_v4(Table& t, int id, bool active) { t[id].status = text(active); }      // only new

void backfill(Table& t, bool only_empty) {
    for (auto& [id, row] : t)
        if (!row.status || !only_empty) row.status = text(row.active);
}

std::string differ(const Table& t) {              // the check before reads are switched
    std::string ids;
    for (auto& [id, row] : t)
        if (row.status != text(row.active)) ids += " " + std::to_string(id);
    return ids.empty() ? " none" : ids;
}

Table rollout(bool early, bool only_empty) {
    Table t;
    for (int id : {1, 2, 3}) write_v1(t, id, id != 2);
    write_v2(t, 1, false);                        // a V2 server closes account 1
    if (early) backfill(t, only_empty);
    write_v1(t, 1, true);                         // a V1 server opens it again
    write_v1(t, 4, true);                         // and creates account 4. Then V1 stops
    if (!early) backfill(t, only_empty);
    return t;
}

int main() {
    std::cout << "early, only empty rows: wrong" << differ(rollout(true, true)) << "\n";
    std::cout << "late, only empty rows:  wrong" << differ(rollout(false, true)) << "\n";
    Table table = rollout(false, false);
    std::cout << "late, all rows:         wrong" << differ(table) << "\n";
    write_v2(table, 3, false);
    std::cout << "back from V3 to V2:     wrong" << differ(table) << "\n";
    write_v4(table, 2, true);
    std::cout << "back from V4 to V2:     wrong" << differ(table) << "\n";
}
```

```go
package main

import (
	"cmp"
	"fmt"
)

type row struct {
	active bool
	status string // "" stands for NULL
}
type table map[int]row

func text(active bool) string { return map[bool]string{true: "active", false: "closed"}[active] }

func (t table) writeV1(id int, active bool) { t[id] = row{active, t[id].status} } // keeps status
func (t table) writeV2(id int, active bool) { t[id] = row{active, text(active)} } // both
func (t table) writeV4(id int, active bool) { t[id] = row{t[id].active, text(active)} }
func (t table) backfill(now, onlyEmpty bool) {
	for id, r := range t {
		if now && (r.status == "" || !onlyEmpty) {
			t[id] = row{r.active, text(r.active)}
		}
	}
}
func (t table) show(name string) { // the check before reads are switched
	ids := ""
	for id := 1; id <= len(t); id++ { // a Go map has no order, so count up
		if t[id].status != text(t[id].active) {
			ids += fmt.Sprint(" ", id)
		}
	}
	fmt.Printf("%-23s wrong%s\n", name, cmp.Or(ids, " none"))
}

func rollout(early, onlyEmpty bool) table {
	t := table{1: {active: true}, 2: {active: false}, 3: {active: true}}
	t.writeV2(1, false) // a V2 server closes account 1
	t.backfill(early, onlyEmpty)
	t.writeV1(1, true) // a V1 server opens it again
	t.writeV1(4, true) // and creates account 4. Then V1 stops
	t.backfill(!early, onlyEmpty)
	return t
}

func main() {
	rollout(true, true).show("early, only empty rows:")
	rollout(false, true).show("late, only empty rows:")
	t := rollout(false, false)
	t.show("late, all rows:")
	t.writeV2(3, false)
	t.show("back from V3 to V2:")
	t.writeV4(2, true)
	t.show("back from V4 to V2:")
}
```

```js
const text = active => (active ? 'active' : 'closed');

// V1 does not know the column status, V2 and V3 write both, V4 writes only the new one
const writeV1 = (t, id, active) => t.set(id, { status: null, ...t.get(id), active });
const writeV2 = (t, id, active) => t.set(id, { active, status: text(active) });
const writeV4 = (t, id, active) => t.set(id, { ...t.get(id), status: text(active) });

function backfill(t, onlyEmpty) {
  for (const row of t.values()) {
    if (row.status === null || !onlyEmpty) row.status = text(row.active);
  }
}

function differ(t) {                              // the check before reads are switched
  const ids = [...t.keys()].filter(id => t.get(id).status !== text(t.get(id).active));
  return ids.join(' ') || 'none';
}

function rollout(early, onlyEmpty) {
  const t = new Map();
  for (const id of [1, 2, 3]) writeV1(t, id, id !== 2);
  writeV2(t, 1, false);                           // a V2 server closes account 1
  if (early) backfill(t, onlyEmpty);
  writeV1(t, 1, true);                            // a V1 server opens it again
  writeV1(t, 4, true);                            // and creates account 4. Then V1 stops
  if (!early) backfill(t, onlyEmpty);
  return t;
}

console.log('early, only empty rows: wrong', differ(rollout(true, true)));
console.log('late, only empty rows:  wrong', differ(rollout(false, true)));
const table = rollout(false, false);
console.log('late, all rows:         wrong', differ(table));
writeV2(table, 3, false);
console.log('back from V3 to V2:     wrong', differ(table));
writeV4(table, 2, true);
console.log('back from V4 to V2:     wrong', differ(table));
```

```output
early, only empty rows: wrong 1 4
late, only empty rows:  wrong 1
late, all rows:         wrong none
back from V3 to V2:     wrong none
back from V4 to V2:     wrong 2
```

**What differs between the languages.** Each one shows "no value yet" in its own way: `None`, `null`, an empty `optional`, or an empty string in Go, where `sql.NullString` is the usual type for a real column. Account 1 is the interesting row. It was not empty, only old, so `WHERE status IS NULL` did not find it.

## What goes wrong
- **The small change that stops the site.** `ALTER TABLE` in PostgreSQL waits behind a long query, and all new queries wait behind the `ALTER`. Set `lock_timeout` to a few seconds and try again.
- **`SELECT *` and code that lists columns.** Many ORMs (libraries that map rows to objects) read the column list at the start. After the drop, they still ask for the old column. First release code that ignores it.
- **A new value too early.** Somebody writes `status = 'paused'` while V2 can still come back. V2 knows only true and false. New meanings must wait until the old column is out of use.
- **The forgotten writer.** A nightly script or a report writes to the table directly. Search for the column name, and check the statistics or logs of the database before the drop.
- **The contract step never comes.** After a year, nobody knows which column is right. Create the task for the drop on the first day.

## One level deeper
**Which steps are cheap?** In PostgreSQL, adding a column that allows NULL, or has a constant default (since version 11), changes only the catalog, the list of tables and columns. `DROP COLUMN` only hides the column, so it is quick too, but it frees no space at once. For `NOT NULL`, first add the constraint as `NOT VALID` (since version 18), then run `VALIDATE CONSTRAINT`. Validation reads the whole table, but normal reads and writes continue. In older versions, do the same with `CHECK (status IS NOT NULL)`. After it is validated, `SET NOT NULL` needs no second scan (since version 12).

**A backfill is not free.** With [[mvcc]], each updated row becomes a new row version. Filling 80 million rows writes them all again, makes the table larger, and sends everything to the replicas. Pause when the replicas fall behind.

**Triggers instead of code.** A trigger can keep the two columns equal. Then also forgotten writers are covered, and only one release must change. The price is hidden logic and slower writes.

**The subtle point: writing to two places is safe only inside one transaction.** Here both columns are in one row and one statement, so they change together or not at all. If the new form lies in **another database**, the second write can fail alone, and two parallel requests can arrive in a different order. Then use the change log of the old database, or an [[outbox]], and compare versions when you copy.

The same pattern works for every interface with users that you do not control at the same moment: fields of an API ([[api-versioning]]), events in a queue, keys in a cache.

## Check yourself
? Why can you not simply rename a column during a rolling release?
! For some minutes, old and new code run together. After the rename, all requests of the old code fail. Before it, all requests of the new code fail. No moment is right for both.

? Why must the new column allow NULL or have a default?
! The old code still inserts rows and does not name the new column. Without a default, NOT NULL would reject all these inserts.

? The backfill finished without errors. The check still finds 300 rows with different values. Where do they come from?
! Probably from servers that still ran the old code during or after the backfill. They changed only the old column. Make sure that no old writer is left, also no script, and run the backfill again for all rows that differ, not only for empty ones.

? V4 has been running for an hour and has a serious fault. Can you go back?
! To V3, yes: it reads the new column. Not to V2, because V4 did not write the old column, and V2 would read old values. If you must go to V2, first fill the old column from the new one.
