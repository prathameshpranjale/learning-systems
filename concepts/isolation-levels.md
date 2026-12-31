short: An isolation level decides how much a running transaction notices of others that run at the same time. A weak level is fast but allows strange results. The strongest one behaves as if they ran one after another.
lessons: sql/10, sql/3, storage-engines/10, storage-engines/11
---
## In plain words
You count the money in two drawers. While you count the second drawer, a colleague moves 50 euros from the first to the second. You have counted those 50 euros twice. Each number that you wrote down was true at its moment, but the sum was never true.

You could work from a photo of both drawers. Or you could lock the room. The photo gives a correct sum. The locked room also stops two people from making decisions on the same old photo.

An **isolation level** is the setting of a [[transaction]] that says which of these effects of concurrent work it may see.

## Why it exists
If a database ran one transaction at a time, there would be no problem. But then everybody waits for the slowest one. Real databases run hundreds together, so their steps mix.

Full protection costs something: waiting, or cancelled transactions. Many tasks do not need it. A page that shows ten products can live with a price that is a moment old. So the SQL standard defines four levels, and you choose for each transaction.

## How it works
The standard describes the levels by the strange effects, the **anomalies**, that they allow:

- **Dirty read:** you read a value that was never committed.
- **Non-repeatable read:** you read one row twice and get two values.
- **Phantom read:** you run one search twice and get new rows.
- **Write skew:** two transactions read the same facts, change *different* rows, and together break a rule. The standard does not name it.

| Level in PostgreSQL | Dirty read | Non-repeatable | Phantom | Write skew |
|---|---|---|---|---|
| Read committed (default) | No | Possible | Possible | Possible |
| Repeatable read | No | No | No | Possible |
| Serializable | No | No | No | No |

The fourth level, read uncommitted, exists in name only there. It behaves like read committed. The SQL standard is weaker in one place: its repeatable read still allows phantoms.

### The mechanism: which photo do you look at?
PostgreSQL keeps several versions of each row, see [[mvcc]]. A **snapshot** is the photo: it decides which versions you see.

- Read committed takes a new snapshot for each **statement**.
- Repeatable read takes one snapshot for the whole transaction, at its first query, not at `BEGIN`.
- Serializable uses the same snapshot, and also watches what was read and written by whom.

```timeline
Other: 20-30 changes 100 to 40
Read committed: 0-30 reads 100; 30-60! reads 40
Repeatable read: 0-60 reads 100
```

A snapshot alone protects your **reads**. For **writes**, repeatable read adds a rule: if somebody else changed the row after your snapshot, your update fails with `could not serialize access due to concurrent update`.

## Worked example
Two accounts hold 100 each. A report adds them up while a transfer of 50 runs.

| Time | Report | Transfer |
|---|---|---|
| 1 | reads savings: 100 | |
| 2 | | savings 50, current 150, `COMMIT` |
| 3 | reads current | |

In read committed, step 3 sees 150, and the sum is **250**. In repeatable read, it sees 100, and the sum is **200**. No row was read twice here, and still the result is wrong. Two queries that belong together need one snapshot.

Now a couple shares both accounts. The bank's rule is: the **sum** may not fall below 0. Each partner takes 150.

| Time | Partner 1 | Partner 2 |
|---|---|---|
| 1 | reads 100 + 100 = 200, fine | |
| 2 | | reads 100 + 100 = 200, fine |
| 3 | savings = 100 - 150 = -50 | |
| 4 | | current = 100 - 150 = -50 |
| 5 | `COMMIT` | `COMMIT` |

The sum is now **-100**. Both worked on a correct photo, and they changed different rows, so repeatable read finds no conflict. Only serializable stops one of them.

## In code
The program is a simulation of the two partners, with a fixed order of steps and no threads. Partner 2 also reads the sum again after partner 1 has committed, but its decision stays the one from the first read. At the commit, repeatable read looks for newer versions of the rows that it **wrote**. (PostgreSQL does this earlier, at the `UPDATE`.) Serializable also checks the rows that it **read**.

```python
READ_COMMITTED, REPEATABLE_READ, SERIALIZABLE = 0, 1, 2

class DB:
    def __init__(self):
        self.now = 0                                # number of the last commit
        self.rows = {"savings": [(0, 100)], "current": [(0, 100)]}  # (commit, value)

class Tx:
    def __init__(self, db, level):
        self.db, self.level, self.snapshot = db, level, db.now
        self.reads, self.writes = set(), {}

    def read(self, key):
        self.reads.add(key)
        limit = self.db.now if self.level == READ_COMMITTED else self.snapshot
        return [value for commit, value in self.db.rows[key] if commit <= limit][-1]

    def total(self):
        return self.read("savings") + self.read("current")

    def changed(self, keys):                        # did somebody else commit a newer version?
        return any(self.db.rows[key][-1][0] > self.snapshot for key in keys)

    def commit(self):
        if self.level >= REPEATABLE_READ and self.changed(self.writes):
            return False
        if self.level == SERIALIZABLE and self.changed(self.reads):
            return False
        self.db.now += 1
        for key, value in self.writes.items():
            self.db.rows[key].append((self.db.now, value))
        return True

for level, name in enumerate(["read committed", "repeatable read", "serializable"]):
    db = DB()
    one, two = Tx(db, level), Tx(db, level)
    one.total()
    before = two.total()                            # both see 200 and decide: allowed
    one.writes["savings"] = one.read("savings") - 150
    one.commit()
    again = two.total()
    two.writes["current"] = two.read("current") - 150
    answer = "committed" if two.commit() else "refused"
    print(f"{name}: partner 2 sees {before}, then {again}, is {answer}, "
          f"sum {Tx(db, level).total()}")
```

```java
import java.util.*;

public class Main {
    static final int READ_COMMITTED = 0, REPEATABLE_READ = 1, SERIALIZABLE = 2;

    static class DB {
        int now = 0;                                        // number of the last commit
        final Map<String, TreeMap<Integer, Integer>> rows = Map.of(    // commit -> value
            "savings", new TreeMap<>(Map.of(0, 100)), "current", new TreeMap<>(Map.of(0, 100)));
    }

    static class Tx {
        final DB db;
        final int level, snapshot;
        final Set<String> reads = new HashSet<>();
        final Map<String, Integer> writes = new HashMap<>();
        Tx(DB db, int level) { this.db = db; this.level = level; snapshot = db.now; }

        int read(String key) {
            reads.add(key);
            int limit = level == READ_COMMITTED ? db.now : snapshot;
            return db.rows.get(key).floorEntry(limit).getValue();
        }
        int total() { return read("savings") + read("current"); }

        boolean changed(Set<String> keys) {     // did somebody else commit a newer version?
            return keys.stream().anyMatch(k -> db.rows.get(k).lastKey() > snapshot);
        }
        boolean commit() {
            if (level >= REPEATABLE_READ && changed(writes.keySet())) return false;
            if (level == SERIALIZABLE && changed(reads)) return false;
            db.now++;
            writes.forEach((k, v) -> db.rows.get(k).put(db.now, v));
            return true;
        }
    }

    public static void main(String[] args) {
        String[] names = {"read committed", "repeatable read", "serializable"};
        for (int level = 0; level < 3; level++) {
            var db = new DB();
            Tx one = new Tx(db, level), two = new Tx(db, level);
            one.total();
            int before = two.total();                       // both see 200 and decide: allowed
            one.writes.put("savings", one.read("savings") - 150);
            one.commit();
            int again = two.total();
            two.writes.put("current", two.read("current") - 150);
            String answer = two.commit() ? "committed" : "refused";
            System.out.printf("%s: partner 2 sees %d, then %d, is %s, sum %d%n",
                names[level], before, again, answer, new Tx(db, level).total());
        }
    }
}
```

```cpp
#include <cstdio>
#include <map>
#include <set>
#include <string>

enum Level { READ_COMMITTED, REPEATABLE_READ, SERIALIZABLE };

struct DB {
    int now = 0;                                            // number of the last commit
    std::map<std::string, std::map<int, int>> rows{         // commit -> value
        {"savings", {{0, 100}}}, {"current", {{0, 100}}}};
};

struct Tx {
    DB& db; Level level;
    int snapshot;
    std::set<std::string> reads{};
    std::map<std::string, int> writes{};
    Tx(DB& d, Level l) : db(d), level(l), snapshot(d.now) {}

    int read(const std::string& key) {
        reads.insert(key);
        int limit = level == READ_COMMITTED ? db.now : snapshot;
        return std::prev(db.rows[key].upper_bound(limit))->second;
    }
    int total() { return read("savings") + read("current"); }

    bool changed(const std::string& key) {      // did somebody else commit a newer version?
        return db.rows[key].rbegin()->first > snapshot;
    }
    bool commit() {
        for (auto& [k, v] : writes) if (level >= REPEATABLE_READ && changed(k)) return false;
        for (auto& k : reads) if (level == SERIALIZABLE && changed(k)) return false;
        db.now++;
        for (auto& [k, v] : writes) db.rows[k][db.now] = v;
        return true;
    }
};

int main() {
    const char* names[] = {"read committed", "repeatable read", "serializable"};
    for (Level level : {READ_COMMITTED, REPEATABLE_READ, SERIALIZABLE}) {
        DB db;
        Tx one(db, level), two(db, level);
        one.total();
        int before = two.total();                           // both see 200 and decide: allowed
        one.writes["savings"] = one.read("savings") - 150;
        one.commit();
        int again = two.total();
        two.writes["current"] = two.read("current") - 150;
        const char* answer = two.commit() ? "committed" : "refused";
        std::printf("%s: partner 2 sees %d, then %d, is %s, sum %d\n",
                    names[level], before, again, answer, Tx(db, level).total());
    }
}
```

```go
package main

import "fmt"

const readCommitted, repeatableRead, serializable = 0, 1, 2

type version struct{ commit, value int }

type DB struct {
	now  int                  // number of the last commit
	rows map[string][]version // newest version last
}

type Tx struct {
	db              *DB
	level, snapshot int
	reads           map[string]bool
	writes          map[string]int
}

func begin(db *DB, level int) *Tx {
	return &Tx{db, level, db.now, map[string]bool{}, map[string]int{}}
}

func (t *Tx) read(key string) int {
	t.reads[key] = true
	versions := t.db.rows[key]
	i := len(versions) - 1
	for t.level != readCommitted && versions[i].commit > t.snapshot {
		i-- // too new for this snapshot
	}
	return versions[i].value
}

func (t *Tx) total() int { return t.read("savings") + t.read("current") }

func (t *Tx) commit() string {
	for key, versions := range t.db.rows { // did somebody else commit a newer version?
		_, wrote := t.writes[key]
		check := wrote && t.level >= repeatableRead || t.reads[key] && t.level == serializable
		if check && versions[len(versions)-1].commit > t.snapshot {
			return "refused"
		}
	}
	t.db.now++
	for key, value := range t.writes {
		t.db.rows[key] = append(t.db.rows[key], version{t.db.now, value})
	}
	return "committed"
}

func main() {
	for level, name := range []string{"read committed", "repeatable read", "serializable"} {
		db := &DB{rows: map[string][]version{"savings": {{0, 100}}, "current": {{0, 100}}}}
		one, two := begin(db, level), begin(db, level)
		one.total()
		before := two.total() // both see 200 and decide: allowed
		one.writes["savings"] = one.read("savings") - 150
		one.commit()
		again := two.total()
		two.writes["current"] = two.read("current") - 150
		fmt.Printf("%s: partner 2 sees %d, then %d, is %s, sum %d\n",
			name, before, again, two.commit(), begin(db, level).total())
	}
}
```

```js
const READ_COMMITTED = 0, REPEATABLE_READ = 1, SERIALIZABLE = 2;

class DB {
  now = 0;                                        // number of the last commit
  rows = { savings: [[0, 100]], current: [[0, 100]] }; // [commit, value]
}

class Tx {
  reads = new Set();
  writes = new Map();
  constructor(db, level) { this.db = db; this.level = level; this.snapshot = db.now; }

  read(key) {
    this.reads.add(key);
    const limit = this.level === READ_COMMITTED ? this.db.now : this.snapshot;
    return this.db.rows[key].findLast(([commit]) => commit <= limit)[1];
  }
  total() { return this.read('savings') + this.read('current'); }

  changed(keys) {                                 // did somebody else commit a newer version?
    return [...keys].some(key => this.db.rows[key].at(-1)[0] > this.snapshot);
  }
  commit() {
    if (this.level >= REPEATABLE_READ && this.changed(this.writes.keys())) return false;
    if (this.level === SERIALIZABLE && this.changed(this.reads)) return false;
    this.db.now++;
    for (const [key, value] of this.writes) this.db.rows[key].push([this.db.now, value]);
    return true;
  }
}

['read committed', 'repeatable read', 'serializable'].forEach((name, level) => {
  const db = new DB();
  const one = new Tx(db, level), two = new Tx(db, level);
  one.total();
  const before = two.total();                     // both see 200 and decide: allowed
  one.writes.set('savings', one.read('savings') - 150);
  one.commit();
  const again = two.total();
  two.writes.set('current', two.read('current') - 150);
  const answer = two.commit() ? 'committed' : 'refused';
  const sum = new Tx(db, level).total();
  console.log(`${name}: partner 2 sees ${before}, then ${again}, is ${answer}, sum ${sum}`);
});
```

```output
read committed: partner 2 sees 200, then 50, is committed, sum -100
repeatable read: partner 2 sees 200, then 200, is committed, sum -100
serializable: partner 2 sees 200, then 200, is refused, sum 50
```

**What differs between the languages.** The database does this work, so your language matters in one place: how you ask for the level. Java has `setTransactionIsolation`, and Go has `sql.TxOptions`. In every language you can also send `SET TRANSACTION ISOLATION LEVEL ...`: in PostgreSQL directly after `BEGIN`, in MySQL before the transaction starts. Set it for one transaction. A changed level can stay on a connection that goes back to the pool.

## What goes wrong
- **Read, calculate, write in read committed.** Two requests read 100, both add 10, both write 110. One deposit is lost. Use one atomic `UPDATE ... SET x = x + 10`, or see [[optimistic-locking]].
- **Serializable without a retry.** Errors with SQLSTATE `40001` are normal at the higher levels. Run the **whole** transaction again, with its reads. Repeating only the last statement would use the old decision.
- **A long report in repeatable read.** Its snapshot stays open for an hour, and `VACUUM` cannot remove versions that it may still need. Tables grow. Run it on a copy, or in smaller parts.
- **One transaction at a weaker level.** PostgreSQL protects a rule only if all transactions that touch it are serializable.

| Choose | When |
|---|---|
| Read committed | Single statements, atomic updates, most web requests |
| Repeatable read | Several queries must fit together, such as a report |
| Serializable | A rule covers several rows and no constraint can express it |

## One level deeper
**The same name, different promises.** This is where good answers separate from very good ones.

- **InnoDB in MySQL** uses repeatable read by default. Plain reads use a snapshot, but an `UPDATE` works on the newest committed row. So a lost update passes silently, where PostgreSQL reports an error. MariaDB reports one too since version 11.6.2, where `innodb_snapshot_isolation` is on by default.
- **Oracle** has a level called serializable that is really snapshot isolation. Write skew is possible.

**Two ways to be serializable.** InnoDB uses locks: inside a transaction, plain reads take shared locks, so readers and writers wait for each other. PostgreSQL uses serializable snapshot isolation (SSI). Nobody waits because of a read. It records who read what another one changed, and cancels a transaction when these dependencies could form a circle. Our program is stricter and simpler: it refuses as soon as anything it read has changed.

**Order is not real time.** Serializable promises *some* order, as if the transactions ran one by one. It does not promise the order in which users pressed the button. That needs [[linearizability]] as well.

## Check yourself
? What is the difference between a non-repeatable read and a phantom?
! A non-repeatable read concerns a row that you already read: its value changed. A phantom is a row that was not in your first result and now fits your condition.

? Why does repeatable read not prevent write skew?
! Both transactions read from a correct snapshot and then change different rows. No row has two writers, so there is no conflict to find. The broken rule covers both rows together.

? A monthly report shows a total that never existed, but every single row is correct. What do you suspect?
! Several queries ran in read committed, and each had its own snapshot. A transfer committed in between. Run the report in one repeatable read transaction.

? After a move from PostgreSQL to MySQL, both on repeatable read, stock counts are sometimes too high. Why?
! The code reads a number, subtracts in the app and writes it back. PostgreSQL stopped the second writer with an error and the app retried. InnoDB lets it overwrite the first one. Subtract inside the `UPDATE`.
