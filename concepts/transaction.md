short: A transaction groups several reads and writes into one unit. Either all changes count, or none of them does, even if the program or the server crashes in the middle.
lessons: sql/3, sql/23, storage-engines/5, sql/11
---
## In plain words
You fill in a form for a new flat: name, address, bank, signature. Until you sign, you can tear the form up, and nothing has happened. After you sign, all of it counts. There is no state in which only your address counts.

A **transaction** is this form for a database. You write `BEGIN`, then several statements, then `COMMIT`. Before the commit, `ROLLBACK` cancels everything. After the commit, everything stays.

The promises have a short name, **ACID**: atomicity, consistency, isolation and durability. A transaction is a group of statements that the database treats as one step, with these four promises.

## Why it exists
One action of a user often changes several tables. A purchase creates an order, lowers the stock and takes money from a wallet. Each is one statement. Between two statements, anything can happen: the process is killed, the network breaks, or a rule rejects the third change.

Without a transaction, the first two changes stay. The order exists, but nobody paid. Your code would have to find and repair every half-finished case, and the repair code can crash too.

The second problem is other users. While your purchase is half done, a report could read the new stock and the old wallet. So a transaction also hides unfinished work from others.

## How it works
| Letter | Promise | Who keeps it |
|---|---|---|
| Atomicity | All changes or none | The database, with an undo log or old row versions |
| Consistency | Every commit leaves valid data | Constraints in the [[relational-model]], and **your code** |
| Isolation | Transactions running together do not disturb each other, up to a chosen level | Locks and row versions, see [[isolation-levels]] |
| Durability | A commit survives a crash | The write-ahead log, see [[wal]] |

A transaction moves through few states:

```graph
node Active 0 0
node Committed 2 0 store
node Failed 0 1
node Rolled back 2 1 store
Active -> Committed: COMMIT, log on disk
Active -> Failed: error
Active -> Rolled back: ROLLBACK
Failed -> Rolled back: ROLLBACK
```

### One way to get "all or nothing"
1. Before each change, write the **old value** into an undo log.
2. Change the row.
3. On `COMMIT`, write a commit record to the write-ahead log on disk (see below), then answer "OK".
4. On `ROLLBACK`, read the undo log **backwards** and put each old value back.

Backwards matters. If a row changed twice, 5 to 3 and then 3 to 1, the last value you restore must be 5.

### And after a crash?
The database must know which transactions had committed. The write-ahead log is a file that receives a description of every change before the tables on disk do, and each commit is one record in it. If the record is on disk, the transaction counts. If not, it never happened. At the restart, InnoDB repeats the changes from this log, and then undoes all transactions that have no commit record. A large group of changes becomes valid through **one** small write, and that is the trick behind atomicity.

## Worked example
A shop has 5 lamps. A customer has 100 euros. Two lamps cost 60. The wallet has the rule `CHECK (balance >= 0)`. The customer buys two lamps, twice.

| Step | Orders | Stock | Wallet | Undo log |
|---|---|---|---|---|
| Start | 0 | 5 | 100 | |
| Purchase 1, commit | 1 | 3 | 40 | emptied |
| Purchase 2: add order | 2 | 3 | 40 | orders was 1 |
| Purchase 2: lower stock | 2 | 1 | 40 | orders was 1, stock was 3 |
| Purchase 2: pay 60, error: -20 is not allowed | 2 | 1 | 40 | orders was 1, stock was 3 |
| Rollback | 1 | 3 | 40 | used backwards, now empty |

Without a transaction, the data would stay in the fifth line: two orders, one lamp on the shelf, and only one payment.

## In code
The program is a simulation of the table above. A small store keeps an undo log, and runs the same two purchases without and with a transaction.

```python
class Store:
    def __init__(self):
        self.rows = {"orders": 0, "stock": 5, "wallet": 100}
        self.undo = []

    def add(self, name, change):
        new = self.rows[name] + change
        if new < 0:
            raise ValueError(name + " would be " + str(new))
        self.undo.append((name, self.rows[name]))   # the old value first
        self.rows[name] = new

    def commit(self):
        self.undo.clear()

    def rollback(self):
        while self.undo:                            # backwards: newest change first
            name, old = self.undo.pop()
            self.rows[name] = old
            print("  undo:", name, "=", old)

def buy(store, atomic):
    try:
        store.add("orders", 1)
        store.add("stock", -2)
        store.add("wallet", -60)
        store.commit()
        print("  bought")
    except ValueError as error:
        print("  error:", error)
        if atomic:
            store.rollback()

for atomic in (False, True):
    print("with a transaction" if atomic else "without a transaction")
    s = Store()
    buy(s, atomic)
    buy(s, atomic)
    print("  end:", *[f"{k}={v}" for k, v in s.rows.items()])
```

```java
import java.util.*;

public class Main {
    record Old(String name, int value) {}

    static class Store {
        final Map<String, Integer> rows =
                new TreeMap<>(Map.of("orders", 0, "stock", 5, "wallet", 100));
        final Deque<Old> undo = new ArrayDeque<>();

        void add(String name, int change) {
            int old = rows.get(name);
            if (old + change < 0)
                throw new IllegalStateException(name + " would be " + (old + change));
            undo.push(new Old(name, old));          // the old value first
            rows.put(name, old + change);
        }
        void commit() { undo.clear(); }

        void rollback() {
            while (!undo.isEmpty()) {               // backwards: newest change first
                Old o = undo.pop();
                rows.put(o.name, o.value);
                System.out.println("  undo: " + o.name + " = " + o.value);
            }
        }
    }

    static void buy(Store store, boolean atomic) {
        try {
            store.add("orders", 1);
            store.add("stock", -2);
            store.add("wallet", -60);
            store.commit();
            System.out.println("  bought");
        } catch (IllegalStateException e) {
            System.out.println("  error: " + e.getMessage());
            if (atomic) store.rollback();
        }
    }

    public static void main(String[] args) {
        for (boolean atomic : new boolean[] {false, true}) {
            System.out.println(atomic ? "with a transaction" : "without a transaction");
            var s = new Store();
            buy(s, atomic);
            buy(s, atomic);
            System.out.print("  end:");
            s.rows.forEach((k, v) -> System.out.print(" " + k + "=" + v));
            System.out.println();
        }
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <stdexcept>
#include <string>
#include <vector>

struct Store {
    std::map<std::string, int> rows{{"orders", 0}, {"stock", 5}, {"wallet", 100}};
    std::vector<std::pair<std::string, int>> undo;

    void add(const std::string& name, int change) {
        int next = rows[name] + change;
        if (next < 0) throw std::runtime_error(name + " would be " + std::to_string(next));
        undo.emplace_back(name, rows[name]);         // the old value first
        rows[name] = next;
    }
    void commit() { undo.clear(); }
    void rollback() {
        while (!undo.empty()) {                      // backwards: newest change first
            auto [name, old] = undo.back();
            undo.pop_back();
            rows[name] = old;
            std::cout << "  undo: " << name << " = " << old << "\n";
        }
    }
};

void buy(Store& store, bool atomic) {
    try {
        store.add("orders", 1);
        store.add("stock", -2);
        store.add("wallet", -60);
        store.commit();
        std::cout << "  bought\n";
    } catch (const std::runtime_error& e) {
        std::cout << "  error: " << e.what() << "\n";
        if (atomic) store.rollback();
    }
}

int main() {
    for (bool atomic : {false, true}) {
        std::cout << (atomic ? "with a transaction\n" : "without a transaction\n");
        Store s;
        buy(s, atomic);
        buy(s, atomic);
        std::cout << "  end:";
        for (auto& [k, v] : s.rows) std::cout << " " << k << "=" << v;
        std::cout << "\n";
    }
}
```

```go
package main

import "fmt"

type item struct {
	name  string
	value int
}

type Store struct {
	rows map[string]int
	undo []item
}

func (s *Store) add(name string, change int) error {
	next := s.rows[name] + change
	if next < 0 {
		return fmt.Errorf("%s would be %d", name, next)
	}
	s.undo = append(s.undo, item{name, s.rows[name]}) // the old value first
	s.rows[name] = next
	return nil
}

func (s *Store) rollback() {
	for i := len(s.undo) - 1; i >= 0; i-- { // backwards: newest change first
		o := s.undo[i]
		s.rows[o.name] = o.value
		fmt.Println("  undo:", o.name, "=", o.value)
	}
	s.undo = nil
}

func (s *Store) buy(atomic bool) {
	for _, c := range []item{{"orders", 1}, {"stock", -2}, {"wallet", -60}} {
		if err := s.add(c.name, c.value); err != nil {
			fmt.Println("  error:", err)
			if atomic {
				s.rollback()
			}
			return
		}
	}
	s.undo = nil // commit
	fmt.Println("  bought")
}

func main() {
	for i, title := range []string{"without a transaction", "with a transaction"} {
		fmt.Println(title)
		s := &Store{rows: map[string]int{"orders": 0, "stock": 5, "wallet": 100}}
		s.buy(i == 1)
		s.buy(i == 1)
		r := s.rows
		fmt.Printf("  end: orders=%d stock=%d wallet=%d\n", r["orders"], r["stock"], r["wallet"])
	}
}
```

```js
class Store {
  rows = { orders: 0, stock: 5, wallet: 100 };
  undo = [];

  add(name, change) {
    const next = this.rows[name] + change;
    if (next < 0) throw new RangeError(`${name} would be ${next}`);
    this.undo.push([name, this.rows[name]]);   // the old value first
    this.rows[name] = next;
  }
  commit() { this.undo = []; }

  rollback() {
    while (this.undo.length) {                 // backwards: newest change first
      const [name, old] = this.undo.pop();
      this.rows[name] = old;
      console.log(`  undo: ${name} = ${old}`);
    }
  }
}

function buy(store, atomic) {
  try {
    store.add('orders', 1);
    store.add('stock', -2);
    store.add('wallet', -60);
    store.commit();
    console.log('  bought');
  } catch (e) {
    if (!(e instanceof RangeError)) throw e;   // a bug is not a business error
    console.log(`  error: ${e.message}`);
    if (atomic) store.rollback();
  }
}

for (const atomic of [false, true]) {
  console.log(atomic ? 'with a transaction' : 'without a transaction');
  const s = new Store();
  buy(s, atomic);
  buy(s, atomic);
  console.log('  end:', Object.entries(s.rows).map(([k, v]) => `${k}=${v}`).join(' '));
}
```

```output
without a transaction
  bought
  error: wallet would be -20
  end: orders=2 stock=1 wallet=40
with a transaction
  bought
  error: wallet would be -20
  undo: stock = 3
  undo: orders = 1
  end: orders=1 stock=3 wallet=40
```

**What differs between the languages.** In Python, Java, C++ and JavaScript, an exception jumps to the place that rolls back. In Go, you must check each error, and one forgotten check can commit half of the work. The usual Go pattern is `defer tx.Rollback()` directly after `Begin`: after a successful commit, it does nothing.

## What goes wrong
- **Autocommit.** Without `BEGIN`, most databases commit each statement alone. Two statements next to each other in the code are **two** transactions. Open the transaction explicitly.
- **A remote call inside.** The code charges a card between two updates. A rollback cannot take the payment back, and row locks stay while you wait for the network. Keep only database work inside. For the rest, use an [[outbox]] or a [[saga]].
- **A swallowed error.** Spring's `@Transactional` rolls back on unchecked exceptions by default, but **commits** on a checked one. Set `rollbackFor`, and do not catch an error without throwing it again.
- **A forgotten commit.** The session stays `idle in transaction`. It keeps its locks, and PostgreSQL may not be able to remove old row versions. Set `idle_in_transaction_session_timeout`.
- **MySQL commits by itself at DDL.** `CREATE TABLE` or `ALTER TABLE` ends the open transaction. In PostgreSQL, you can roll back most DDL.

## One level deeper
**Two ways to undo.** InnoDB changes the row in place and keeps the old version in an undo log, much like our program. So a rollback of a million changes takes long. PostgreSQL never restores anything. An `UPDATE` writes a new row version, and a rollback only marks the transaction as aborted. Its versions stay invisible until `VACUUM` removes them. This is part of [[mvcc]].

**After an error.** PostgreSQL refuses every further statement with "current transaction is aborted" until you roll back. MySQL usually undoes only the failed statement and lets you continue, so your code must decide. A **savepoint** lets you go back to a point inside the transaction.

**The price of a commit.** A commit waits until the log is on disk. If this takes 1 ms, one session can do at most 1,000 commits per second. So insert 10,000 rows in one transaction, not in 10,000. PostgreSQL's `synchronous_commit = off` skips the wait. A crash can then lose the last moments of commits, but never leaves half a transaction.

**The subtle point: the unknown commit.** You send `COMMIT`, and the connection breaks before the answer comes. Did it work? You cannot know. A blind retry may buy twice. Give each request its own unique key in the table, so that a repeat is rejected. This is [[idempotency]], and no isolation level replaces it.

## Check yourself
? What does the A in ACID promise, and what does it not promise?
! All changes of the transaction count, or none. It does not say what other transactions see meanwhile. That is isolation.

? Who is responsible for the C?
! Mostly you. The database checks the constraints that you declared. It does not know a rule that exists only in your head, such as "an order needs at least one item".

? Why does an undo log have to be read backwards?
! If one row was changed twice, the log holds the oldest value first. Backwards, that oldest value is written last, so it remains.

? An import inserts 50,000 rows, one commit per row, and takes 60 seconds. The CPU is almost idle. What do you suspect?
! Each commit waits for the disk, here about 1.2 ms. Put some thousand rows into one transaction. Then there are only a few waits.

? The app gets a timeout on `COMMIT` and shows "failed, please try again". Why is this dangerous?
! The commit may have succeeded, and only the answer was lost. The second try does the work twice. Save a unique request id in the same transaction, and check it on a repeat.
