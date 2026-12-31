short: Two ways to stop one user from silently overwriting the work of another. Pessimistic locking makes the second one wait. Optimistic locking lets both work, and rejects the save that is based on old data.
lessons: sql/3, api-design/2, sql/10, storage-engines/11
---
## In plain words
Two editors want to change the same article. In the first office, there is one paper copy. Whoever takes it keeps it until the work is done, and the other one waits. That is **pessimistic locking**: you expect trouble, so you lock first.

In the second office, everybody gets a copy with a number, such as "version 5". When you return your text, the secretary looks at the original. If it is still version 5, your text is accepted and becomes version 6. If not, you must take a new copy and look again. That is **optimistic locking**: you expect no trouble, and check at the end.

Both prevent the **lost update**: a write that destroys another write that it never saw.

## Why it exists
Much code does three steps: read a row, calculate, write the result. This is a [[race-condition]]. If two requests read the same old value, the second write erases the first one, and nobody gets an error.

A [[transaction]] alone does not help. At read committed, the default [[isolation-levels|isolation level]] of PostgreSQL, both transactions commit without an error.

There is a second, longer case. A user opens a form, drinks a coffee, and saves after ten minutes. Two HTTP requests are two transactions, perhaps on two servers. No database lock should stay open that long. Something in the **data** must show that the form is old.

## How it works
### Pessimistic: SELECT ... FOR UPDATE
The read also locks the row. Another `FOR UPDATE`, `UPDATE` or `DELETE` on this row waits until your transaction ends. A plain `SELECT` does not wait.

```sql
BEGIN;
SELECT price FROM products WHERE id = 7 FOR UPDATE;
-- calculate in the application
UPDATE products SET price = 90 WHERE id = 7;
COMMIT;                                      -- the lock ends here
```

### Optimistic: a version column
Nothing is locked while you think. The write names the version that you read:

```sql
UPDATE products SET price = 90, version = version + 1
WHERE id = 7 AND version = 5;
```

Then look at the **number of changed rows**. 1 means success. 0 means that somebody was faster, or that the row is gone.

```seq
Ana -> DB: read price 100, version 5
Ben -> DB: read price 100, version 5
Ana -> DB: write 90 WHERE version = 5
DB --> Ana: 1 row, now version 6
Ben -> DB: write 120 WHERE version = 5
DB --> Ben: 0 rows
note: Ben must read again and decide again
```

Why can the check itself not go wrong? The database runs check and write as one statement and locks the row for that short moment. If two such updates meet, the second one waits, checks the condition again on the new row, and finds version 6. (In repeatable read, PostgreSQL reports an error instead.) It is a [[compare-and-swap]] on a table row.

## Worked example
You need the time `t` between read and write, and the number `r` of other **successful** writes per second to the same row. If they arrive at random, the chance that at least one falls into your gap is `1 - e^(-r x t)`.

| Row | r | t | Conflict |
|---|---|---|---|
| A user's profile | 0.001 per second | 50 ms | 0.005% |
| A product in the shop | 2 per second | 50 ms | 1 - e^-0.1 = 9.5% |
| Votes in a live show | 100 per second | 50 ms | 1 - e^-5 = 99.3% |

The first row is ideal for optimistic locking. The third is hopeless: if all 100 votes per second shall succeed, only 0.7% of the tries do. That means about 150 tries per vote, or 15,000 per second.

Does pessimistic locking save the third case? Each request holds the lock for 50 ms, so at most 1 / 0.05 = **20 per second** can pass. 100 arrive. The queue grows without end. Neither kind of locking helps here. The gap must become shorter: with one statement, `SET votes = votes + 1`, the lock lasts perhaps 1 ms, and there is no read before it.

## In code
A simulation of one row and the optimistic method: two workers add 5 and 3 to a stock of 10, first without and then with a version check. Then four workers add 1 a thousand times each. How often they retry changes from run to run, but the end result does not.

```python
import threading

class Row:
    def __init__(self, value):
        self.value, self.version = value, 1
        self.latch = threading.Lock()              # the short row lock of the database

    def read(self):
        with self.latch:
            return self.value, self.version

    def update(self, value, expected=None):        # returns the number of changed rows
        with self.latch:
            if expected is not None and expected != self.version:
                return 0
            self.value, self.version = value, self.version + 1
            return 1

def add(row, n):
    while True:
        value, version = row.read()                # a retry must read again
        if row.update(value + n, version):
            return

row = Row(10)
a, _ = row.read()
b, _ = row.read()
row.update(a + 5)
row.update(b + 3)
print("no check:", row.value)

row = Row(10)
(a, va), (b, vb) = row.read(), row.read()
print("first save:", row.update(a + 5, va), "row")
print("second save:", row.update(b + 3, vb), "rows")
add(row, 3)
print("after a retry:", row.value, "version", row.version)

row = Row(0)
workers = [threading.Thread(target=lambda: [add(row, 1) for _ in range(1000)]) for _ in range(4)]
for w in workers: w.start()
for w in workers: w.join()
print("four workers:", row.value, "version", row.version)
```

```java
public class Main {
    record Copy(int value, int version) {}

    static class Row {
        private int value, version = 1;
        Row(int value) { this.value = value; }

        synchronized Copy read() { return new Copy(value, version); }

        synchronized int update(int newValue, int expected) {  // returns the changed rows
            if (expected != version) return 0;
            return updateBlindly(newValue);
        }
        synchronized int updateBlindly(int newValue) {
            value = newValue;
            version++;
            return 1;
        }
    }

    static void add(Row row, int n) {
        Copy c;
        do c = row.read();                                     // a retry must read again
        while (row.update(c.value + n, c.version) == 0);
    }

    public static void main(String[] args) throws InterruptedException {
        var row = new Row(10);
        Copy a = row.read(), b = row.read();
        row.updateBlindly(a.value + 5);
        row.updateBlindly(b.value + 3);
        System.out.println("no check: " + row.read().value);

        row = new Row(10);
        a = row.read();
        b = row.read();
        System.out.println("first save: " + row.update(a.value + 5, a.version) + " row");
        System.out.println("second save: " + row.update(b.value + 3, b.version) + " rows");
        add(row, 3);
        System.out.println("after a retry: " + row.value + " version " + row.version);

        var shared = new Row(0);
        var workers = new Thread[4];
        for (int i = 0; i < 4; i++)
            workers[i] = Thread.ofPlatform().start(() -> {
                for (int k = 0; k < 1000; k++) add(shared, 1);
            });
        for (Thread w : workers) w.join();
        Copy end = shared.read();
        System.out.println("four workers: " + end.value + " version " + end.version);
    }
}
```

```cpp
#include <iostream>
#include <mutex>
#include <thread>
#include <vector>

struct Copy { int value, version; };

class Row {
    Copy data;
    std::mutex latch;                              // the short row lock of the database
public:
    explicit Row(int value) : data{value, 1} {}

    Copy read() { std::lock_guard g(latch); return data; }

    int update(int value, int expected) {          // returns the number of changed rows
        std::lock_guard g(latch);
        if (expected != data.version) return 0;
        data = {value, data.version + 1};
        return 1;
    }
    void update_blindly(int value) {
        std::lock_guard g(latch);
        data = {value, data.version + 1};
    }
};

void add(Row& row, int n) {
    for (;;) {
        Copy c = row.read();                       // a retry must read again
        if (row.update(c.value + n, c.version)) return;
    }
}

int main() {
    Row r1(10);
    Copy a = r1.read(), b = r1.read();
    r1.update_blindly(a.value + 5);
    r1.update_blindly(b.value + 3);
    std::cout << "no check: " << r1.read().value << "\n";

    Row r2(10);
    a = r2.read(), b = r2.read();
    std::cout << "first save: " << r2.update(a.value + 5, a.version) << " row\n";
    std::cout << "second save: " << r2.update(b.value + 3, b.version) << " rows\n";
    add(r2, 3);
    std::cout << "after a retry: " << r2.read().value << " version " << r2.read().version << "\n";

    Row r3(0);
    std::vector<std::thread> workers;
    for (int i = 0; i < 4; i++)
        workers.emplace_back([&] { for (int k = 0; k < 1000; k++) add(r3, 1); });
    for (auto& w : workers) w.join();
    std::cout << "four workers: " << r3.read().value << " version " << r3.read().version << "\n";
}
```

```go
package main

import (
	"fmt"
	"sync"
)

type Row struct {
	latch          sync.Mutex // the short row lock of the database
	value, version int
}

func (r *Row) read() (int, int) {
	r.latch.Lock()
	defer r.latch.Unlock()
	return r.value, r.version
}

// update returns the number of changed rows; expected 0 means "do not check"
func (r *Row) update(value, expected int) int {
	r.latch.Lock()
	defer r.latch.Unlock()
	if expected != 0 && expected != r.version {
		return 0
	}
	r.value, r.version = value, r.version+1
	return 1
}

func add(r *Row, n int) {
	for value, version := r.read(); r.update(value+n, version) == 0; {
		value, version = r.read() // a retry must read again
	}
}

func main() {
	r1 := &Row{value: 10, version: 1}
	a, va := r1.read()
	b, vb := r1.read()
	r1.update(a+5, 0)
	r1.update(b+3, 0)
	fmt.Println("no check:", r1.value)
	r2 := &Row{value: 10, version: 1} // the same start, so a, b, va and vb are still right
	fmt.Println("first save:", r2.update(a+5, va), "row")
	fmt.Println("second save:", r2.update(b+3, vb), "rows")
	add(r2, 3)
	fmt.Println("after a retry:", r2.value, "version", r2.version)
	r3 := &Row{version: 1}
	var workers sync.WaitGroup
	for range 4 {
		workers.Go(func() {
			for range 1000 {
				add(r3, 1)
			}
		})
	}
	workers.Wait()
	fmt.Println("four workers:", r3.value, "version", r3.version)
}
```

```js
class Row {
  version = 1;
  constructor(value) { this.value = value; }

  async read() { return { value: this.value, version: this.version }; }

  async update(value, expected = this.version) {   // returns the number of changed rows
    if (expected !== this.version) return 0;
    this.value = value;
    this.version++;
    return 1;
  }
}

async function add(row, n) {
  for (;;) {
    const { value, version } = await row.read();   // a retry must read again
    if (await row.update(value + n, version)) return;
  }
}

async function main() {
  let row = new Row(10);
  let a = await row.read(), b = await row.read();
  await row.update(a.value + 5);
  await row.update(b.value + 3);
  console.log('no check:', row.value);

  row = new Row(10);
  a = await row.read();
  b = await row.read();
  console.log('first save:', await row.update(a.value + 5, a.version), 'row');
  console.log('second save:', await row.update(b.value + 3, b.version), 'rows');
  await add(row, 3);
  console.log('after a retry:', row.value, 'version', row.version);

  row = new Row(0);
  const worker = async () => { for (let k = 0; k < 1000; k++) await add(row, 1); };
  await Promise.all([worker(), worker(), worker(), worker()]);
  console.log('four workers:', row.value, 'version', row.version);
}
main();
```

```output
no check: 13
first save: 1 row
second save: 0 rows
after a retry: 18 version 3
four workers: 4000 version 4001
```

**What differs between the languages.** JavaScript has one thread and needs no lock around the row. But each `await` lets another worker run, so the lost update still exists between `read` and `update`. The other four need a short lock inside the row, which is the part that a real database does for you.

## What goes wrong
- **Nobody looks at the row count.** An `UPDATE` that changes 0 rows is not an error in SQL. The app says "saved", and the change is lost.
- **The version is read again at save time.** Then it always fits, and the check is useless. The form must carry the version that the user **saw**, in a hidden field or as an `ETag`.
- **Some writers skip the version.** One script updates the row without raising the number, and all others miss the change. A trigger can raise it for everybody.
- **A time as version.** Two writes in the same millisecond look equal. Use a counter.
- **Locks in a different order.** Two transactions lock rows 1 and 2 in opposite order and block each other. This [[deadlock]] ends with an error for one of them. Lock in id order.

| Choose | When |
|---|---|
| One atomic `UPDATE` | The new value can be calculated in SQL |
| Optimistic | Conflicts are rare, or a person thinks between read and write |
| Pessimistic | Conflicts are common, the work is short, and a repeat is expensive |

## One level deeper
**In real tools.** JPA and Hibernate do all of this with a `@Version` field, and throw an `OptimisticLockException`. In HTTP, the client sends the `ETag` back in `If-Match`, and an old one gets status 412. DynamoDB has condition expressions for the same check.

**Waiting has options.** `FOR UPDATE NOWAIT` fails at once, and `SKIP LOCKED` takes the next free row, which is useful for job queues. PostgreSQL waits without a limit by default, so set `lock_timeout`. InnoDB gives up after 50 seconds.

**FOR UPDATE can lock too much.** In PostgreSQL, inserting a child row takes a weak lock on the parent row for the foreign key check. `FOR UPDATE` on the parent blocks it. `FOR NO KEY UPDATE` does not, and is enough if you do not change the key.

**The subtle point: where you retry.** In repeatable read, a second `SELECT` in the same transaction returns the same old snapshot. On InnoDB, a retry loop inside the transaction reads version 5 for ever and never succeeds. End the transaction, start a new one, and then read.

## Check yourself
? What is a lost update?
! Two clients read the same value, both calculate a new one, and both write. The second write replaces the first, which is lost without any error.

? Does optimistic locking use no locks at all?
! It holds no lock between read and write. The final `UPDATE` still takes a normal row lock until its transaction ends.

? An `UPDATE ... WHERE id = 7 AND version = 5` changes 0 rows. What does the app do?
! It reads the row again. If the row is gone, it reports that. If a program made the change, it calculates again and retries a few times. If a person made it, it shows both versions and lets the user decide.

? After a sale starts, CPU use triples, and the log is full of version conflicts on one product. What do you change?
! One row is too popular, so most tries fail and are repeated. Replace read and write by one atomic `UPDATE products SET stock = stock - 1 WHERE id = 7 AND stock > 0`. If this is still too slow, split the stock over several rows.
