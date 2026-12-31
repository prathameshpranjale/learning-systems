short: The application keeps copies of database rows in a fast cache. It asks the cache first, loads from the database on a miss, and deletes the copy after a write. Other strategies change who loads and who writes.
lessons: caching/4, system-design/2, caching/0
---
## In plain words
You often need the phone number of a colleague. The full list hangs in another building, so you keep a sticky note on your desk. First you look at the note. If the number is not there, you walk to the list and write it down. When a number changes, somebody corrects the list, and you throw your note away.

**Cache-aside** works the same way: the application reads the cache first, reads the database on a miss and stores the result in the cache. On a write, it changes the database and then deletes the cached copy. The cache stands *beside* the database.

## Why it exists
A query with joins may take 8 ms. A cache in memory answers in about 0.5 ms. This is the same idea as in the [[memory-hierarchy]]: keep a small, fast copy of what is used often.

Without a cache, the database repeats the same work for every visitor. If 4,000 users per second open popular products, it answers almost the same 4,000 questions every second.

But a copy brings two new questions. Who fills it? And who corrects it when the original changes? A **caching strategy** is a fixed answer to both questions.

## How it works
```graph
node App 0 0
node Cache 2 0 store
node Database 2 2 store
App -> Cache: 1. get, 3. set
App -> Database: 2. read on a miss
```

### The read
1. Ask the cache for the key, for example `product:7`.
2. On a **hit**, return the value. The database does nothing.
3. On a **miss**, read the row from the database.
4. Store it in the cache with a **TTL** (time to live), such as 300 seconds. After this time the cache drops the entry by itself.

### The write
1. Change the database and commit.
2. Delete the key in the cache. The next reader misses and loads the new row.

Why delete, and not store the new value? Two writers can reach the cache in another order than the database. The cache would then keep the older value. Two deletes give the same result in any order.

### The other strategies

| Strategy | What happens | Price |
|---|---|---|
| **Read-through** | The app asks only the cache. The cache calls a loader on a miss | The cache must know how to load |
| **Write-through** | A write goes to the database and the cache before the user gets "OK" | Each write waits for both |
| **Write-behind** | A write changes the cache and returns. The database gets it later, in groups | A crash loses confirmed writes |
| **Write-around** | A write changes only the database | Old copies live until the TTL ends |

The first is about reads, the others are about writes. A real system combines one of each.

## Worked example
A product page gets 4,000 reads per second. A cache access takes 0.5 ms, the query 8 ms, and the hit ratio is 95%.

| | Without a cache | With cache-aside |
|---|---|---|
| Database reads per second | 4,000 | 4,000 × 0.05 = 200 |
| Time of a hit | | 0.5 ms |
| Time of a miss | 8 ms | 0.5 + 8 + 0.5 = 9 ms |
| Average time | 8 ms | 0.95 × 0.5 + 0.05 × 9 = 0.925 ms |

Note two things. A miss is *slower* than no cache at all, because it pays for two extra trips. So a cache with a low hit ratio can make a system slower. And the database now sees one twentieth of the reads. If the hit ratio falls from 95% to 90%, the user hardly notices, but the database load doubles from 200 to 400.

Now a counter with write-behind. A video gets 300 views per second, and the cache writes to the database every 10 seconds. The database gets 1 write in place of 3,000. If the cache crashes just before the flush, 3,000 confirmed views are gone.

## In code
This is a simulation: two maps play the cache and the database. The first part runs cache-aside and then loses the whole cache. The second part counts views with write-behind: a plain variable plays the cached counter, and the crash comes before a flush.

```python
class Database:
    def __init__(self):
        self.rows, self.reads, self.writes = {}, 0, 0

    def read(self, key):
        self.reads += 1
        return self.rows.get(key, 0)

    def write(self, key, value):
        self.writes += 1
        self.rows[key] = value

db, cache = Database(), {}

def read(key):
    if key in cache:
        return f"{cache[key]} from the cache"
    cache[key] = db.read(key)               # miss: load and keep a copy
    return f"{cache[key]} from the database"

def write(key, value):
    db.write(key, value)                    # first the truth
    cache.pop(key, None)                    # then remove the old copy

print("cache-aside")
db.rows["price"] = 100
print("read:", read("price"))
print("read:", read("price"))
write("price", 120)
print("read after a write:", read("price"))
cache.clear()                               # the cache server restarts
print("read after a crash:", read("price"))
print("database reads:", db.reads)

print("write-behind")
views, db.writes = 0, 0
for _ in range(6):
    views += 1                              # confirmed, but only in memory
db.write("views", views)                    # the flush
print("6 views, database writes:", db.writes)
for _ in range(3):
    views += 1
lost, views = views - db.rows["views"], 0   # crash before the next flush
print("after a crash:", db.read("views"), "views, lost:", lost)
```

```java
import java.util.*;

public class Main {
    static final Map<String, Integer> rows = new HashMap<>(), cache = new HashMap<>();
    static int dbReads = 0, dbWrites = 0;

    static int dbRead(String key) { dbReads++; return rows.getOrDefault(key, 0); }
    static void dbWrite(String key, int value) { dbWrites++; rows.put(key, value); }

    static String read(String key) {
        Integer hit = cache.get(key);
        if (hit != null) return hit + " from the cache";
        int value = dbRead(key);
        cache.put(key, value);                      // miss: load and keep a copy
        return value + " from the database";
    }
    static void write(String key, int value) {
        dbWrite(key, value);                        // first the truth
        cache.remove(key);                          // then remove the old copy
    }

    public static void main(String[] args) {
        System.out.println("cache-aside");
        rows.put("price", 100);
        System.out.println("read: " + read("price"));
        System.out.println("read: " + read("price"));
        write("price", 120);
        System.out.println("read after a write: " + read("price"));
        cache.clear();                              // the cache server restarts
        System.out.println("read after a crash: " + read("price"));
        System.out.println("database reads: " + dbReads);

        System.out.println("write-behind");
        int views = 0;
        dbWrites = 0;
        for (int i = 0; i < 6; i++) views++;        // confirmed, but only in memory
        dbWrite("views", views);                    // the flush
        System.out.println("6 views, database writes: " + dbWrites);
        for (int i = 0; i < 3; i++) views++;
        int lost = views - rows.get("views");       // crash before the next flush
        System.out.println("after a crash: " + dbRead("views") + " views, lost: " + lost);
    }
}
```

```cpp
#include <iostream>
#include <string>
#include <unordered_map>

using Map = std::unordered_map<std::string, int>;

struct Database {
    Map rows;
    int reads = 0, writes = 0;
    int read(const std::string& key) { ++reads; return rows[key]; }
    void write(const std::string& key, int value) { ++writes; rows[key] = value; }
};

Database db;
Map cache;

std::string read(const std::string& key) {
    if (auto it = cache.find(key); it != cache.end())
        return std::to_string(it->second) + " from the cache";
    int value = cache[key] = db.read(key);          // miss: load and keep a copy
    return std::to_string(value) + " from the database";
}

void write(const std::string& key, int value) {
    db.write(key, value);                           // first the truth
    cache.erase(key);                               // then remove the old copy
}

int main() {
    std::cout << "cache-aside\n";
    db.rows["price"] = 100;
    std::cout << "read: " << read("price") << "\n";
    std::cout << "read: " << read("price") << "\n";
    write("price", 120);
    std::cout << "read after a write: " << read("price") << "\n";
    cache.clear();                                  // the cache server restarts
    std::cout << "read after a crash: " << read("price") << "\n";
    std::cout << "database reads: " << db.reads << "\n";

    std::cout << "write-behind\n";
    int views = 0;
    db.writes = 0;
    for (int i = 0; i < 6; i++) views++;            // confirmed, but only in memory
    db.write("views", views);                       // the flush
    std::cout << "6 views, database writes: " << db.writes << "\n";
    for (int i = 0; i < 3; i++) views++;
    int lost = views - db.rows["views"];            // crash before the next flush
    std::cout << "after a crash: " << db.read("views") << " views, lost: " << lost << "\n";
}
```

```go
package main

import "fmt"

type Database struct {
	rows          map[string]int
	reads, writes int
}

func (d *Database) Read(key string) int { d.reads++; return d.rows[key] }

func (d *Database) Write(key string, value int) { d.writes++; d.rows[key] = value }

var db = &Database{rows: map[string]int{"price": 100}}
var cache = map[string]int{}

func read(key string) string {
	if v, ok := cache[key]; ok {
		return fmt.Sprint(v, " from the cache")
	}
	v := db.Read(key)
	cache[key] = v // miss: load and keep a copy
	return fmt.Sprint(v, " from the database")
}

func write(key string, value int) {
	db.Write(key, value) // first the truth
	delete(cache, key)   // then remove the old copy
}

func main() {
	fmt.Println("cache-aside")
	fmt.Println("read:", read("price"))
	fmt.Println("read:", read("price"))
	write("price", 120)
	fmt.Println("read after a write:", read("price"))
	clear(cache) // the cache server restarts
	fmt.Println("read after a crash:", read("price"))
	fmt.Println("database reads:", db.reads)

	fmt.Println("write-behind")
	views := 0
	db.writes = 0
	for i := 0; i < 6; i++ {
		views++ // confirmed, but only in memory
	}
	db.Write("views", views) // the flush
	fmt.Println("6 views, database writes:", db.writes)
	for i := 0; i < 3; i++ {
		views++
	}
	lost := views - db.rows["views"] // crash before the next flush
	fmt.Println("after a crash:", db.Read("views"), "views, lost:", lost)
}
```

```js
const db = {
  rows: new Map([['price', 100]]), reads: 0, writes: 0,
  read(key) { this.reads++; return this.rows.get(key) ?? 0; },
  write(key, value) { this.writes++; this.rows.set(key, value); },
};
const cache = new Map();

function read(key) {
  if (cache.has(key)) return `${cache.get(key)} from the cache`;
  const value = db.read(key);
  cache.set(key, value);                  // miss: load and keep a copy
  return `${value} from the database`;
}
function write(key, value) {
  db.write(key, value);                   // first the truth
  cache.delete(key);                      // then remove the old copy
}

console.log('cache-aside');
console.log('read:', read('price'));
console.log('read:', read('price'));
write('price', 120);
console.log('read after a write:', read('price'));
cache.clear();                            // the cache server restarts
console.log('read after a crash:', read('price'));
console.log('database reads:', db.reads);

console.log('write-behind');
let views = 0;
db.writes = 0;
for (let i = 0; i < 6; i++) views++;      // confirmed, but only in memory
db.write('views', views);                 // the flush
console.log('6 views, database writes:', db.writes);
for (let i = 0; i < 3; i++) views++;
const lost = views - db.rows.get('views'); // crash before the next flush
console.log('after a crash:', db.read('views'), 'views, lost:', lost);
```

```output
cache-aside
read: 100 from the database
read: 100 from the cache
read after a write: 120 from the database
read after a crash: 120 from the database
database reads: 3
write-behind
6 views, database writes: 1
after a crash: 6 views, lost: 3
```

**What differs between the languages.** The test for "is it in the cache?" is the usual trap. In Java, `get` returns `null` for a missing key. In Go you need the second result `ok`, because a missing key gives 0. In C++, `cache[key]` *inserts* a 0 for a missing key, so use `find`. In Python and JavaScript, do not write `if cache.get(key)`: a stored 0 would count as a miss every time.

## What goes wrong
- **The delete gets lost.** The process crashes between the commit and the delete. The old value stays until the TTL ends. So give *every* entry a TTL, even when you delete on each write. See [[cache-invalidation]] for stronger tools.
- **The delete comes before the commit.** Another reader loads the old row again and stores it. Always commit first.
- **A popular entry expires.** Hundreds of requests miss together and all run the same query. This is a [[cache-stampede]].
- **The cache is slow, not down.** Each request waits for it, and then for the database. Set a short [[timeout]], such as 50 ms, and treat it as a miss. Also limit how many requests may go to the database at once.
- **An error is stored as a value.** The database fails once, and the cache repeats "not found" for five minutes. Store only clear answers.

| Choose | When |
|---|---|
| Cache-aside | The normal case: many reads, few writes |
| Read-through | Many places in the code load the same data |
| Write-through | Users read a value directly after they write it |
| Write-behind | Very many small writes, and a small loss is acceptable |

## One level deeper
The same strategies exist far below your application. A processor cache is normally **write-back**, another name for write-behind: a store changes the cache line, and memory gets it later. The Linux [[page-cache]] does the same with files. A `write()` returns when the data is in memory, and the kernel writes it to disk later. That is why a database calls `fsync` on its log before it confirms a commit.

This also shows how to make write-behind safe: write each change to a durable log *before* you confirm it. Databases do exactly that with a [[wal]]. Their data pages in memory are a write-behind cache, but a crash loses nothing, because the log can repeat the changes.

Read-through has one real advantage over cache-aside: the loader is in **one place**. Caffeine in Java (`LoadingCache`) uses this to run only one load per key at a time. With cache-aside, each place in your code must solve this itself.

The subtle point is that cache-aside is **not consistent**, even without a crash. A reader misses and reads the old row. Before it stores the row, a writer commits and deletes the key. Then the reader stores the old row. Deleting after the commit makes this rare, not impossible. A very good answer names this gap, says how long it can last (the TTL), and says which reads must therefore go to the database, such as the price at checkout.

## Check yourself
? What are the steps of a read with cache-aside?
! Ask the cache. On a hit, return the value. On a miss, read the database, store the result in the cache with a TTL, and return it.

? Why does a write delete the key and not store the new value?
! Two writers can reach the database in one order and the cache in the other order. The cache would keep the older value. Deletes give the same result in any order. You also do not build values that nobody reads.

? The hit ratio falls from 98% to 94%. Users see almost no change, but the database is at its limit. Why?
! The database sees only the misses. They grew from 2% to 6% of all reads, which is three times the load. Watch the miss ratio, not only the hit ratio.

? For which data would you accept write-behind, and for which not?
! Accept it for view counts or "last seen" times, where a few lost seconds do no harm. Do not use it for payments or orders. They need a commit in the database before the user sees "OK".

? A user changes a profile picture and still sees the old one for some minutes, but never longer than five. What do you suspect?
! The delete after the write did not happen or did not work, or a slow reader stored the old row again. The TTL of 300 seconds then repaired it. Check for a different key in the read and the write path, a delete before the commit, and errors of the cache client that nobody logs.
