short: MVCC (multi-version concurrency control) keeps several versions of each row. Every reader sees the versions that fit its own point in time, so readers and writers do not block each other.
lessons: storage-engines/10, sql/11, sql/10
---
## In plain words
A printed price list hangs in a shop. The owner wants to change a price while a customer is reading. She does not take the list away. She hangs a new list beside it, with a number. Customers who came earlier finish with the old list. New customers get the new one. When the last early customer has left, she removes the old list.

That is **MVCC**: an update creates a new version of the row, and each transaction reads the version that was valid at its own moment, called its **snapshot**.

## Why it exists
A database runs many transactions at once. With only one copy of each row, a reader could see half of another transaction's work. The old solution is locks: a reader takes a shared lock, a writer takes an exclusive lock, and each waits for the other. See [[read-write-lock]].

This is correct, but slow in practice. A report that reads a table for ten minutes would stop every update for ten minutes. One long update would stop all readers.

MVCC removes this conflict. Readers never wait for writers, and writers never wait for readers. Two writers of the same row still wait for each other. The price is old versions that somebody must clean up. It is also the usual way to build the [[isolation-levels]] "read committed" and "repeatable read".

## How it works
We follow PostgreSQL, because its rule is easy to see. Each [[transaction]] that writes gets a growing number. Each row version carries two of these numbers:

- **xmin**: the transaction that created this version.
- **xmax**: the transaction that deleted or replaced it. 0 means nobody.

INSERT writes a version. DELETE only sets xmax. UPDATE does both: it sets xmax on the old version and writes a new one.

```seq
Reader -> Row versions: take snapshot, read
Row versions --> Reader: price 12
Writer -> Row versions: update to 15 and commit
Reader -> Row versions: read again, same snapshot
Row versions --> Reader: price 12
note: a new snapshot would read 15
```

### The snapshot
A snapshot is a short note with three facts:

1. The next number that will be given out. This number and all above it are the future.
2. The list of transactions that are running now.
3. The oldest running number. Everything below it is finished. This only makes the check faster.

PostgreSQL stores a slightly different limit in point 1: one more than the highest *finished* number. The result is the same, because a running transaction above that limit counts as the future.

A transaction counts as **seen** if it committed, is not in the future, and is not in the list.

### The visibility rule
A version is visible if its creator is seen **and** its deleter is not seen. One addition: a transaction always sees its own changes.

### The clean-up
A version is dead when its deleter is seen by *every* open snapshot. **VACUUM** removes dead versions. A version whose creator rolled back is dead at once.

## Worked example
One product row has four versions. Transaction 62 is long and works on another table, and so does 65, which is short.

- Snapshot S was taken while 62 and 64 were running. The next number was 65.
- Then 64 committed. Then 66 changed the price and rolled back.
- Snapshot N was taken after that. Only 62 is running. The next number is 67.

| Version | xmin | xmax | S sees it? | N sees it? |
|---|---|---|---|---|
| price 10 | 50 | 61 | No, deleter 61 is seen | No, deleter 61 is seen |
| price 12 | 61 | 64 | **Yes**, 64 was running | No, deleter 64 is seen |
| price 15 | 64 | 66 | No, creator 64 was running | **Yes**, 66 rolled back |
| price 9 | 66 | 0 | No, 66 is the future | No, 66 rolled back |

Each snapshot sees exactly one version. The rollback of 66 changed nothing in the rows. Only a note in the transaction status says "66 aborted", and that is enough.

What may vacuum remove while S is open? "Price 10", because everybody sees that 61 deleted it. And "price 9", because its creator failed. "Price 12" must stay for S.

## In code
A small model of the PostgreSQL rule for one row. Reader A keeps its snapshot, as in repeatable read. B and C take new ones. The model leaves out "sees its own changes" and locks between writers. Its vacuum checks every snapshot exactly. PostgreSQL uses a simpler limit, see "One level deeper".

```python
status, versions, next_id = {}, [], 101      # status: running, committed, aborted

def begin():
    global next_id
    status[next_id] = "running"
    next_id += 1
    return next_id - 1

def snapshot():
    return next_id, {t for t, s in status.items() if s == "running"}

def seen(tx, snap):
    future, running = snap
    return status.get(tx) == "committed" and tx < future and tx not in running

def read(snap):
    for v in versions:
        if seen(v["xmin"], snap) and not seen(v["xmax"], snap):
            return v["value"]

def replace(tx, value):                      # None = delete
    versions[-1]["xmax"] = tx
    if value is not None:
        versions.append({"xmin": tx, "xmax": 0, "value": value})

def vacuum(open_snaps):
    snaps = open_snaps + [snapshot()]        # a future reader counts too
    keep = [v for v in versions if status[v["xmin"]] != "aborted"
            and not all(seen(v["xmax"], s) for s in snaps)]
    removed = len(versions) - len(keep)
    versions[:] = keep
    return removed

status[100] = "committed"
versions.append({"xmin": 100, "xmax": 0, "value": 5})
t1 = begin()
replace(t1, 4)
a = snapshot()
print("t1 is running: A reads", read(a))
status[t1] = "committed"
print("t1 committed: A reads", read(a), "and B reads", read(snapshot()))
t2 = begin()
replace(t2, None)
status[t2] = "aborted"
print("delete rolled back: C reads", read(snapshot()))
print("vacuum while A is open removes", vacuum([a]))
print("vacuum after A has ended removes", vacuum([]))
print("versions left:", len(versions))
```

```java
import java.util.*;

public class Main {
    static class Version {
        final int xmin, value; int xmax;
        Version(int xmin, int value) { this.xmin = xmin; this.value = value; }
    }
    record Snapshot(int future, Set<Integer> running) {}

    static final Map<Integer, String> status = new HashMap<>(Map.of(100, "committed"));
    static final List<Version> versions = new ArrayList<>(List.of(new Version(100, 5)));
    static int nextId = 101;

    static int begin() { status.put(nextId, "running"); return nextId++; }

    static Snapshot snapshot() {
        var running = new HashSet<Integer>();
        status.forEach((tx, s) -> { if (s.equals("running")) running.add(tx); });
        return new Snapshot(nextId, running);
    }
    static boolean seen(int tx, Snapshot s) {
        return "committed".equals(status.get(tx)) && tx < s.future() && !s.running().contains(tx);
    }
    static int read(Snapshot s) {
        for (var v : versions) if (seen(v.xmin, s) && !seen(v.xmax, s)) return v.value;
        throw new NoSuchElementException("no visible version");
    }
    static int vacuum(List<Snapshot> open) {
        var snaps = new ArrayList<>(open);
        snaps.add(snapshot());                                 // a future reader counts too
        int before = versions.size();
        versions.removeIf(v -> status.get(v.xmin).equals("aborted")
                || snaps.stream().allMatch(s -> seen(v.xmax, s)));
        return before - versions.size();
    }

    public static void main(String[] args) {
        int t1 = begin();                                      // update 5 to 4
        versions.getLast().xmax = t1;
        versions.add(new Version(t1, 4));
        var a = snapshot();
        System.out.println("t1 is running: A reads " + read(a));
        status.put(t1, "committed");
        System.out.println("t1 committed: A reads " + read(a) + " and B reads " + read(snapshot()));
        int t2 = begin();                                      // delete, then roll back
        versions.getLast().xmax = t2;
        status.put(t2, "aborted");
        System.out.println("delete rolled back: C reads " + read(snapshot()));
        System.out.println("vacuum while A is open removes " + vacuum(List.of(a)));
        System.out.println("vacuum after A has ended removes " + vacuum(List.of()));
        System.out.println("versions left: " + versions.size());
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <map>
#include <set>
#include <vector>

enum class Status { running, committed, aborted };
struct Version { int xmin, xmax, value; };
struct Snapshot { int future; std::set<int> running; };

std::map<int, Status> status{{100, Status::committed}};
std::vector<Version> versions{{100, 0, 5}};
int next_id = 101;

int begin_tx() { status[next_id] = Status::running; return next_id++; }

Snapshot snapshot() {
    Snapshot s{next_id, {}};
    for (auto& [tx, st] : status) if (st == Status::running) s.running.insert(tx);
    return s;
}
bool seen(int tx, const Snapshot& s) {
    auto it = status.find(tx);
    return it != status.end() && it->second == Status::committed
        && tx < s.future && !s.running.contains(tx);
}
int read(const Snapshot& s) {
    for (auto& v : versions) if (seen(v.xmin, s) && !seen(v.xmax, s)) return v.value;
    return -1;
}
size_t vacuum(std::vector<Snapshot> snaps) {
    snaps.push_back(snapshot());                       // a future reader counts too
    return std::erase_if(versions, [&](const Version& v) {
        return status[v.xmin] == Status::aborted
            || std::ranges::all_of(snaps, [&](auto& s) { return seen(v.xmax, s); });
    });
}

int main() {
    int t1 = begin_tx();                               // update 5 to 4
    versions.back().xmax = t1;
    versions.push_back({t1, 0, 4});
    Snapshot a = snapshot();
    std::cout << "t1 is running: A reads " << read(a) << "\n";
    status[t1] = Status::committed;
    std::cout << "t1 committed: A reads " << read(a) << " and B reads " << read(snapshot()) << "\n";
    int t2 = begin_tx();                               // delete, then roll back
    versions.back().xmax = t2;
    status[t2] = Status::aborted;
    std::cout << "delete rolled back: C reads " << read(snapshot()) << "\n";
    std::cout << "vacuum while A is open removes " << vacuum({a}) << "\n";
    std::cout << "vacuum after A has ended removes " << vacuum({}) << "\n";
    std::cout << "versions left: " << versions.size() << "\n";
}
```

```go
package main

import (
	"fmt"
	"slices"
)

type version struct{ xmin, xmax, value int }
type snap struct {
	future  int
	running map[int]bool
}

var status = map[int]string{100: "committed"}
var versions = []version{{100, 0, 5}}

func snapshot() snap {
	s := snap{100 + len(status), map[int]bool{}} // ids have no gaps: 100, 101, ...
	for tx, st := range status {
		s.running[tx] = st == "running"
	}
	return s
}

func seen(tx int, s snap) bool {
	return status[tx] == "committed" && tx < s.future && !s.running[tx]
}

func read(s snap) int {
	return versions[slices.IndexFunc(versions, func(v version) bool {
		return seen(v.xmin, s) && !seen(v.xmax, s)
	})].value
}

func vacuum(open ...snap) int {
	open, before := append(open, snapshot()), len(versions) // a future reader counts too
	versions = slices.DeleteFunc(versions, func(v version) bool {
		needed := slices.ContainsFunc(open, func(s snap) bool { return !seen(v.xmax, s) })
		return status[v.xmin] == "aborted" || !needed
	})
	return before - len(versions)
}

func main() {
	status[101], versions[0].xmax = "running", 101 // t1 = 101: update 5 to 4
	versions = append(versions, version{101, 0, 4})
	a := snapshot()
	fmt.Println("t1 is running: A reads", read(a))
	status[101] = "committed"
	fmt.Println("t1 committed: A reads", read(a), "and B reads", read(snapshot()))
	versions[1].xmax, status[102] = 102, "aborted" // t2 = 102: delete, then roll back
	fmt.Println("delete rolled back: C reads", read(snapshot()))
	fmt.Println("vacuum while A is open removes", vacuum(a))
	fmt.Println("vacuum after A has ended removes", vacuum())
	fmt.Println("versions left:", len(versions))
}
```

```js
const status = new Map([[100, 'committed']]);
let versions = [{ xmin: 100, xmax: 0, value: 5 }];
let nextId = 101;

const begin = () => { status.set(nextId, 'running'); return nextId++; };

const snapshot = () => ({
  future: nextId,
  running: new Set([...status].filter(([, s]) => s === 'running').map(([tx]) => tx)),
});

const seen = (tx, s) =>
  status.get(tx) === 'committed' && tx < s.future && !s.running.has(tx);

const read = s => versions.find(v => seen(v.xmin, s) && !seen(v.xmax, s))?.value;

function vacuum(open) {
  const snaps = [...open, snapshot()];               // a future reader counts too
  const before = versions.length;
  versions = versions.filter(v =>
    status.get(v.xmin) !== 'aborted' && !snaps.every(s => seen(v.xmax, s)));
  return before - versions.length;
}

const t1 = begin();                                  // update 5 to 4
versions.at(-1).xmax = t1;
versions.push({ xmin: t1, xmax: 0, value: 4 });
const a = snapshot();
console.log('t1 is running: A reads', read(a));
status.set(t1, 'committed');
console.log('t1 committed: A reads', read(a), 'and B reads', read(snapshot()));
const t2 = begin();                                  // delete, then roll back
versions.at(-1).xmax = t2;
status.set(t2, 'aborted');
console.log('delete rolled back: C reads', read(snapshot()));
console.log('vacuum while A is open removes', vacuum([a]));
console.log('vacuum after A has ended removes', vacuum([]));
console.log('versions left:', versions.length);
```

```output
t1 is running: A reads 5
t1 committed: A reads 5 and B reads 4
delete rolled back: C reads 4
vacuum while A is open removes 0
vacuum after A has ended removes 1
versions left: 1
```

**What differs between the languages.** The snapshot must be a *copy* of the running list. If you store a reference to the live list, reader A changes its view as soon as t1 commits, and repeatable read is broken. Building a new set, as all five programs do, avoids this mistake.

## What goes wrong
- **A forgotten open transaction.** If it has written something, or runs under repeatable read, it holds back the clean-up. It keeps every later dead version alive, in all tables of the database. Tables and indexes grow, and vacuum runs without effect. Set `idle_in_transaction_session_timeout` (off by default in PostgreSQL), and alert on old transactions.
- **Read, calculate, write back.** Two sessions read stock 5 and both write 4. Under read committed, MVCC does not stop this lost update. Use `UPDATE ... SET stock = stock - 1`, `SELECT ... FOR UPDATE`, or [[optimistic-locking]].
- **Write skew.** Two doctors are on call. Each transaction checks "is another doctor on call?", sees yes, and signs its own doctor out. They change different rows, so no conflict appears, and nobody is on call. Use the level serializable, or lock the rows that the decision depends on.
- **No retry.** Under repeatable read, PostgreSQL rejects an update of a row that changed after the snapshot, with error 40001. The program must run the whole transaction again.

## One level deeper
There are two main designs. **PostgreSQL** keeps old versions in the table. A rollback is instant, but dead versions make the table bigger, and a new version may need new entries in every index. If no indexed column changed and the page has room, PostgreSQL avoids the index entries (a **HOT** update). **InnoDB** (MySQL) changes the row in place and writes the old values to an undo log. The table stays compact, but a reader with an old snapshot must rebuild the old version step by step, and a large rollback takes long. Oracle also uses undo. If the undo data was already overwritten, the query fails with "snapshot too old".

**Reads can write.** The first PostgreSQL reader of a new row looks up the status of its creator and stores the answer as a **hint bit** in the row. So a plain `SELECT` after a large import can cause many disk writes.

**Counting is slow for a reason.** Different snapshots can see different numbers of rows, so there is no single stored count. `COUNT(*)` must check visibility. A **visibility map** marks pages where all rows are visible to everybody, and lets a [[covering-index]] answer without the table.

**The numbers run out.** They have 32 bits and are compared in a circle, so only about 2 billion can count as "the past". Vacuum therefore also **freezes** old versions: it marks them as visible to everybody.

**The subtle point.** The question for vacuum is not "does somebody read this table?" It is "how old is the oldest snapshot?" In the example above, transaction 62 never touches the product row. But new snapshots list 62 as running, so PostgreSQL uses 62 as its limit and keeps "price 12", although no snapshot needs it after S has ended.

## Check yourself
? What problem does MVCC solve?
! Readers and writers of the same row no longer block each other. A reader uses an older version while a writer creates a new one.

? What does an UPDATE do in PostgreSQL?
! It marks the old version with its own number in xmax and writes a complete new version with its number in xmin. The old one stays until vacuum removes it.

? Why is a rollback in PostgreSQL fast, even after a million updated rows?
! Nothing in the rows is changed back. The transaction is marked as aborted, and the visibility rule then ignores its versions and its deletes. Vacuum cleans up later.

? Read committed and repeatable read use the same versions. What is the difference?
! The moment of the snapshot. Read committed takes a new one for each statement. Repeatable read takes one at the first statement and keeps it until the end.

? A table has 1 million rows, but takes the space of 30 million. Autovacuum runs every few minutes. What do you check?
! Something old that holds back the limit: a long or idle transaction, a prepared transaction, or a replication slot. Look at `backend_xmin` and `xact_start` in `pg_stat_activity`, and also at `pg_prepared_xacts` and `pg_replication_slots`. End the cause, then vacuum can free the space for new rows. To shrink the file, the table must be rewritten.
