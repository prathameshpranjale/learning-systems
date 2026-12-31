short: Cache invalidation means removing or replacing a cached copy when the original changes. It is hard because the database and the cache change in two separate steps, and other requests run in between.
lessons: caching/5, caching/3, dns/2
---
## In plain words
A school prints the timetable and hangs a copy in every classroom. Then one lesson moves to another room. The office corrects its own list, but the copies are now wrong. Somebody must walk to every classroom and take the old paper down. If one room is forgotten, the students there follow the old plan.

**Cache invalidation** is that walk: when the original data changes, you remove or replace every copy. A copy that no longer matches the original is called **stale data**.

## Why it exists
A cache is fast because it does *not* ask the original. For the same reason it cannot know that the original changed. So somebody must tell it, or the copy must have an end date.

The simplest answer is the end date, a **TTL** (time to live). [[dns-ttl|DNS]] works only this way: a server keeps an answer for the given number of seconds, and nobody can call it back. That is fine when old data is acceptable for some minutes. It is not fine when a shop shows "8 in stock" after the last one was sold.

So you also want to remove the copy at the moment of the change. With [[cache-aside]] this is one line: delete the key after the write. The difficult part is that the database and the cache are two systems without a common transaction. Between any two steps another request can run, so this is a [[race-condition]].

## How it works
Four ways end the life of a copy:

- **Expire**: the entry has a TTL and disappears by itself.
- **Delete**: the writer removes the key after its commit.
- **Replace**: the writer stores the new value. This needs a version check, because two writers can arrive in the wrong order.
- **Rename**: the key contains a version, such as `menu:v18`. A change creates a new key, and nobody asks for the old one again.

### The order of the steps matters
Here a writer deletes the key too early, inside its transaction:

```seq
Writer -> Database: UPDATE stock to 7, not committed
Writer -> Cache: DELETE stock
Reader -> Cache: GET stock, a miss
Reader -> Database: SELECT, still sees 8
Reader -> Cache: SET stock = 8
Writer -> Database: COMMIT
note: Database 7, cache 8, until the TTL ends
```

Other transactions do not see an update before its commit. So the reader makes no mistake, and the result is still wrong. The fix is to delete **after** the commit.

### The copy that comes back
Deleting after the commit is not always enough. Many systems read from a **replica**, a second database that follows the first one, the **primary**, with a small delay. The writer commits and deletes the key. A fast reader misses, reads the old row from the replica and stores it again. The replica is correct a moment later. The cache is not.

## Worked example
A replica is 200 ms behind. The key `stock:7` gets 50 reads per second, and its TTL is 10 minutes.

| Time | Event | Database | Replica | Cache |
|---|---|---|---|---|
| 0 ms | The writer commits | 7 | 8 | 8 |
| 2 ms | The writer deletes the key | 7 | 8 | empty |
| 20 ms | A reader misses and reads the replica | 7 | 8 | 8 |
| 200 ms | The change reaches the replica | 7 | 7 | 8 |
| 600,020 ms | The TTL ends | 7 | 7 | empty |

With 50 reads per second there is one read every 20 ms, so about 10 reads fall into the 200 ms. It is almost certain that one of them brings the old value back. A delay of 0.2 seconds became an error of 10 minutes, which is **3,000 times longer**. The cache preserves the mistake.

Now delete again, 1 second after the first. The old copy lives from 20 ms to about 1,002 ms, so less than one second. The price is one more miss. The second delete must come later than the longest delay of the replica, otherwise the old value can return once more.

## In code
This is a simulation. It runs the steps of a writer and a reader in a fixed order. The writer changes the stock from 8 to 7. `sync` means that the change reaches the replica. The last step is always a read by the next user.

```python
def run(name, steps):
    db = replica = cache = 8
    pending = 8
    answer = None
    for step in steps.split():
        if step == "update":
            pending = 7                 # only this transaction sees it
        elif step == "commit":
            db = pending
        elif step == "sync":
            replica = db                # the replica follows later
        elif step == "delete":
            cache = None
        elif step == "read":
            if cache is None:
                cache = replica         # a miss fills the cache
            answer = cache
    state = "ok" if answer == db else "STALE"
    print(f"{name}: database {db}, user sees {answer}, {state}")

run("delete before commit", "update delete read commit sync read")
run("delete after commit", "update commit sync delete read")
run("replica is behind", "update commit delete read sync read")
run("second delete later", "update commit delete read sync delete read")
run("crash before delete", "update commit sync read")
```

```java
public class Main {
    static void run(String name, String steps) {
        int db = 8, replica = 8, pending = 8, answer = 0;
        Integer cache = 8;                               // null = not in the cache
        for (String step : steps.split(" ")) {
            switch (step) {
                case "update" -> pending = 7;            // only this transaction sees it
                case "commit" -> db = pending;
                case "sync" -> replica = db;             // the replica follows later
                case "delete" -> cache = null;
                case "read" -> {
                    if (cache == null) cache = replica;  // a miss fills the cache
                    answer = cache;
                }
                default -> throw new IllegalArgumentException(step);
            }
        }
        String state = answer == db ? "ok" : "STALE";
        System.out.println(name + ": database " + db + ", user sees " + answer + ", " + state);
    }

    public static void main(String[] args) {
        run("delete before commit", "update delete read commit sync read");
        run("delete after commit", "update commit sync delete read");
        run("replica is behind", "update commit delete read sync read");
        run("second delete later", "update commit delete read sync delete read");
        run("crash before delete", "update commit sync read");
    }
}
```

```cpp
#include <iostream>
#include <optional>
#include <sstream>
#include <string>

void run(const std::string& name, const std::string& steps) {
    int db = 8, replica = 8, pending = 8, answer = 0;
    std::optional<int> cache = 8;                    // empty = not in the cache
    std::istringstream in(steps);
    for (std::string step; in >> step;) {
        if (step == "update") pending = 7;           // only this transaction sees it
        else if (step == "commit") db = pending;
        else if (step == "sync") replica = db;       // the replica follows later
        else if (step == "delete") cache.reset();
        else if (step == "read") {
            if (!cache) cache = replica;             // a miss fills the cache
            answer = *cache;
        }
    }
    std::cout << name << ": database " << db << ", user sees " << answer << ", "
              << (answer == db ? "ok" : "STALE") << "\n";
}

int main() {
    run("delete before commit", "update delete read commit sync read");
    run("delete after commit", "update commit sync delete read");
    run("replica is behind", "update commit delete read sync read");
    run("second delete later", "update commit delete read sync delete read");
    run("crash before delete", "update commit sync read");
}
```

```go
package main

import (
	"fmt"
	"strings"
)

func run(name, steps string) {
	db, replica, pending, answer := 8, 8, 8, 0
	cache, cached := 8, true
	for _, step := range strings.Fields(steps) {
		switch step {
		case "update":
			pending = 7 // only this transaction sees it
		case "commit":
			db = pending
		case "sync":
			replica = db // the replica follows later
		case "delete":
			cached = false
		case "read":
			if !cached {
				cache, cached = replica, true // a miss fills the cache
			}
			answer = cache
		}
	}
	state := "ok"
	if answer != db {
		state = "STALE"
	}
	fmt.Printf("%s: database %d, user sees %d, %s\n", name, db, answer, state)
}

func main() {
	run("delete before commit", "update delete read commit sync read")
	run("delete after commit", "update commit sync delete read")
	run("replica is behind", "update commit delete read sync read")
	run("second delete later", "update commit delete read sync delete read")
	run("crash before delete", "update commit sync read")
}
```

```js
function run(name, steps) {
  let db = 8, replica = 8, pending = 8, answer;
  let cache = 8;                                  // undefined = not in the cache
  const actions = {
    update: () => { pending = 7; },               // only this transaction sees it
    commit: () => { db = pending; },
    sync: () => { replica = db; },                // the replica follows later
    delete: () => { cache = undefined; },
    read: () => {
      cache ??= replica;                          // a miss fills the cache
      answer = cache;
    },
  };
  for (const step of steps.split(' ')) actions[step]();
  const state = answer === db ? 'ok' : 'STALE';
  console.log(`${name}: database ${db}, user sees ${answer}, ${state}`);
}

run('delete before commit', 'update delete read commit sync read');
run('delete after commit', 'update commit sync delete read');
run('replica is behind', 'update commit delete read sync read');
run('second delete later', 'update commit delete read sync delete read');
run('crash before delete', 'update commit sync read');
```

```output
delete before commit: database 7, user sees 8, STALE
delete after commit: database 7, user sees 7, ok
replica is behind: database 7, user sees 8, STALE
second delete later: database 7, user sees 7, ok
crash before delete: database 7, user sees 8, STALE
```

**What differs between the languages.** Each language has another way to say "no entry": `None`, `null`, an empty `std::optional`, a second `bool` in Go, `undefined`. Do not use 0 for it, because 0 is a valid stock. In Java, web frameworks make the first bug easy to write: a cache delete inside a method that is one transaction runs *before* the commit. Spring offers `@TransactionalEventListener` and Django offers `transaction.on_commit` to run it afterwards.

## What goes wrong
- **The delete is lost.** The process stops after the commit, or the cache does not answer. No later step repairs this. Use a TTL on every entry as the last safety net.
- **One key is forgotten.** A price is part of the product page, the search list and the basket. The writer deletes only the first. Keep the list of keys for a table in one place in the code.
- **A layer above still has the copy.** Redis is clean, but the CDN or the browser has its own copy. Your server cannot reach into a browser and delete something there. Use a short lifetime. See [[http-cache]].
- **Everything is deleted to be safe.** A full purge sends all traffic to the database at once. Delete only what changed.

| Choose | When |
|---|---|
| Only a TTL | Old data for some minutes harms nobody |
| Delete after commit plus TTL | The normal case |
| Second delete, or read from the primary | Reads go to replicas |
| Events from the database log | Many services write, or a lost delete is not acceptable |
| Version in the key | Files and values that never change after they are written |

## One level deeper
To never lose a delete, the delete must be part of the transaction. You cannot put Redis into a database transaction, but you can write the *intention* there. That is the [[outbox]]: the same commit stores the change and a row "delete key stock:7". A worker reads these rows and repeats each delete until it works. Reading the database's own change log (**change data capture**) gives the same guarantee and also sees changes made by hand in SQL.

This still leaves one gap. A slow reader may hold an old value in its memory and store it *after* the delete, however reliable the delete is. To close this gap, the **cache itself** must refuse the old value. Facebook added **leases** to Memcached for this: a miss gives the reader a token, a delete cancels the token, and a store without a valid token is refused. A version number that only grows can do the same job, but the cache must remember the newest version even after the delete. With an empty key there is nothing to compare, and the old value gets in.

Leases do not repair the replica case. A reader that misses *after* the delete gets a valid token and can still read the old row from a replica. There you need the primary, a later second delete, or a version check.

A useful trick for groups is a **generation number**. All lists of shop 7 have keys such as `shop:7:g12:page3`. To invalidate all of them, raise one number from 12 to 13. The old entries are out of reach at once and leave later by TTL or eviction.

The point that separates a very good answer: do not promise a cache that is always correct. Say how old the data may be, for each use. The product page may be one minute old. The checkout reads the primary database inside its transaction.

## Check yourself
? Why does a cached copy become wrong without any error?
! The cache answers without asking the original. When the original changes, nothing tells the cache, so it continues to return the old value as a normal hit.

? Why must the delete come after the commit?
! Before the commit, other transactions still read the old row. If the key is already deleted, a reader loads the old row and stores it again. After the commit no delete follows, so the old value stays until the TTL ends.

? The delete worked, but the old value was back 30 ms later. How is this possible?
! A reader missed, read the old row and stored it. Either it read from a replica that was behind, or it read before the commit and was slow to store. Against the replica, read from the primary for a short time after a write, or delete a second time later. Against the slow reader, use leases or versions.

? How do you invalidate 10,000 cached list pages of one shop in one step?
! Put a generation number into all their keys and raise it. Readers then build new keys and miss. The old pages are never read again and disappear by TTL or eviction. Expect many misses at once.

? A colleague wants to remove the TTL, because "we delete on every write". What do you answer?
! A delete can get lost through a crash, a network error or a forgotten key. Without a TTL such an error lasts for ever. With a TTL it has a known end.
