short: The buffer pool is the part of memory in which a database keeps pages of its tables and indexes. Every read and every change happens there first. The disk is only touched when a page is missing or must be saved.
lessons: storage-engines/4, storage-engines/5, storage-engines/2
---
## In plain words
A workshop has a huge store room and a small workbench. You cannot work in the store room. To repair a part, you carry it to the bench. The bench has few places, so sometimes you must put something back first. A part that somebody holds in his hands right now must stay. A part that was changed must go back to its shelf, not into the bin.

The **buffer pool** is that bench: a fixed number of places in the memory of a database, called **frames**. Each frame holds one **page**, a block of 8 KB in PostgreSQL or 16 KB in InnoDB, the storage engine of MySQL. All work on rows and index entries happens on pages in frames.

## Why it exists
A page in memory is reached in about a microsecond. The same page from an SSD takes about 100, and from a network volume about 1,000. A database that went to the disk for each row would be useless.

But the operating system already has a [[page-cache]]. Why does a database build its own? Because it knows more than the kernel:

- **Order of writing.** A changed page may reach the disk only after its log record. The kernel writes back pages when it wants and does not know this rule.
- **What is in use.** The database knows that a scan reads each page once, and that the upper pages of an index are needed all the time.
- **Cost.** Access through the page cache needs a [[system-call]] and a copy. A hit in the pool is a lookup and a pointer.

## How it works
The pool has two parts: the frames, and a [[hash-table]] called the **buffer table**. It says in which frame a page lies. It is not the [[virtual-memory|page table]] of the operating system, although some books use the same name. Each frame has a small header:

```layers
Page number | which page is in the frame now
Pin count | how many operations use it at this moment
Usage count | how often it was used lately
Dirty flag and LSN | is it newer than the disk, and which log record changed it last
```

An operation always follows the same four steps:

1. **Pin** the page: find it, or load it, and raise the pin count. From now on nobody can remove it.
2. Take a **latch**, a very short lock on the bytes of the frame. Read or change them.
3. If something changed, mark the frame **dirty** and store the position of the log record (the **LSN**, log sequence number).
4. Release the latch and **unpin** the page.

A change does not write the page to the disk. This is intended. A page that is changed 500 times in a minute is written once.

### When the page is missing
```graph
node Need page 7 0 0 user
node Find a victim 1 0
node Clean 2 0
node Dirty 2 1
node Load page 7 4 0
node Log to its LSN 3 1 store
node Write old page 4 1 store
Need page 7 -> Find a victim: miss
Find a victim -> Clean: often
Find a victim -> Dirty: slow path
Clean -> Load page 7: forget it
Dirty -> Log to its LSN: first
Log to its LSN -> Write old page: then
Write old page -> Load page 7: now clean
```

After the old page is written, the frame is clean too, and page 7 is loaded. So a single read can wait for two writes before it even starts. A **background writer** cleans pages early, so that this happens rarely.

### Which page must go?
Exact [[lru|LRU]] would change a shared list on every hit, and all processor cores would wait for it. PostgreSQL uses a **clock**. A hit raises the usage count (up to 5). A hand moves around the frames. A pinned frame is skipped. A count above 0 is lowered by 1. The first unpinned frame with 0 is the victim.

## Worked example
Three frames. A cell shows the page and its usage count. Page 2 is pinned by a long operation, marked with "p".

| Step | What the hand does | Frames after it | Disk work |
|---|---|---|---|
| Change 1 (LSN 10), pin 2, read 3 | Frames were empty | 1:1, 2:1p, 3:1 | 3 reads |
| Change 4 (LSN 20) | 1 to 0, skip 2, 3 to 0, take 1 | 4:1, 2:1p, 3:0 | Log to 10, write 1, read 4 |
| Read 4 | Hit | 4:2, 2:1p, 3:0 | None |
| Read 5 | Skip 2, take 3 | 4:2, 2:1p, 5:1 | Read 5 |

Page 1 was dirty and cost three disk operations. Page 3 was clean and cost one.

Now the size of the effect. A query touches 5,000 pages, a hit costs 1 microsecond, and a miss costs 1 ms more:

- Hit rate 99.8%: 10 misses, 5 ms + 10 ms = **15 ms**.
- Hit rate 98%: 100 misses, 5 ms + 100 ms = **105 ms**.

Both rates look good on a dashboard. The query is seven times slower.

## In code
A simulation of a pool with three frames, without real files. It continues the example above. Before page 7 arrives, a commit has made the log durable up to 30, so page 4 can be written without waiting for the log.

```python
class Frame:
    def __init__(self):
        self.page = self.pins = self.usage = self.lsn = 0    # lsn 0 = clean

class Pool:
    def __init__(self, size):
        self.frames, self.where = [Frame() for _ in range(size)], {}
        self.hand = self.log_on_disk = 0

    def victim(self):                        # a real pool gives up if all frames are pinned
        while True:
            f = self.frames[self.hand]
            self.hand = (self.hand + 1) % len(self.frames)
            if f.pins == 0 and f.usage == 0:
                return f
            if f.pins == 0:
                f.usage -= 1                 # used lately: one more round

    def pin(self, page):
        f, note = self.where.get(page), "hit"
        if f is None:
            f, note = self.victim(), "miss"
            if f.lsn > self.log_on_disk:     # the log must be on disk before the page
                self.log_on_disk = f.lsn
                note += f", log to {f.lsn}"
            if f.page:
                note += f", {'write' if f.lsn else 'drop'} {f.page}"
                del self.where[f.page]
            f.page, f.usage, f.lsn = page, 0, 0
            self.where[page] = f
        f.pins += 1
        f.usage = min(f.usage + 1, 5)
        print(f"page {page}: {note}")
        return f

    def use(self, page, lsn=0):              # lsn > 0 means that the page is changed
        f = self.pin(page)
        f.lsn = lsn or f.lsn
        f.pins -= 1

pool = Pool(3)
pool.use(1, 10)
pool.pin(2)                                  # a long operation keeps page 2
for page, lsn in [(3, 0), (4, 20), (4, 0), (5, 0), (6, 0)]:
    pool.use(page, lsn)
pool.log_on_disk = 30                        # a commit has written the log
pool.use(7)
pool.use(2)
```

```java
import java.util.*;

public class Main {
    static class Frame { int page, pins, usage, lsn; }       // lsn 0 = clean

    static class Pool {
        final Frame[] frames;
        final Map<Integer, Frame> where = new HashMap<>();
        int hand, logOnDisk;
        Pool(int size) { frames = new Frame[size]; Arrays.setAll(frames, i -> new Frame()); }

        Frame victim() {                     // a real pool gives up if all frames are pinned
            while (true) {
                Frame f = frames[hand];
                hand = (hand + 1) % frames.length;
                if (f.pins == 0 && f.usage == 0) return f;
                if (f.pins == 0) f.usage--;  // used lately: one more round
            }
        }
        Frame pin(int page) {
            Frame f = where.get(page);
            String note = "hit";
            if (f == null) {
                f = victim();
                note = "miss";
                if (f.lsn > logOnDisk) {     // the log must be on disk before the page
                    logOnDisk = f.lsn;
                    note += ", log to " + f.lsn;
                }
                if (f.page != 0) note += (f.lsn > 0 ? ", write " : ", drop ") + f.page;
                where.remove(f.page);
                f.page = page; f.usage = 0; f.lsn = 0;
                where.put(page, f);
            }
            f.pins++;
            f.usage = Math.min(f.usage + 1, 5);
            System.out.println("page " + page + ": " + note);
            return f;
        }
        void use(int page, int lsn) {        // lsn > 0 means that the page is changed
            Frame f = pin(page);
            if (lsn > 0) f.lsn = lsn;
            f.pins--;
        }
    }
    public static void main(String[] args) {
        var pool = new Pool(3);
        pool.use(1, 10);
        pool.pin(2);                         // a long operation keeps page 2
        for (int[] s : new int[][]{{3, 0}, {4, 20}, {4, 0}, {5, 0}, {6, 0}}) pool.use(s[0], s[1]);
        pool.logOnDisk = 30;                 // a commit has written the log
        pool.use(7, 0);
        pool.use(2, 0);
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <unordered_map>
#include <utility>
#include <vector>

struct Frame { int page = 0, pins = 0, usage = 0, lsn = 0; };    // lsn 0 = clean

struct Pool {
    std::vector<Frame> frames;
    std::unordered_map<int, Frame*> where;
    size_t hand = 0;
    int log_on_disk = 0;
    explicit Pool(size_t size) : frames(size) {}

    Frame* victim() {                        // a real pool gives up if all frames are pinned
        while (true) {
            Frame& f = frames[hand];
            hand = (hand + 1) % frames.size();
            if (f.pins == 0 && f.usage == 0) return &f;
            if (f.pins == 0) f.usage--;      // used lately: one more round
        }
    }
    Frame* pin(int page) {
        Frame* f = where.contains(page) ? where[page] : nullptr;
        std::cout << "page " << page << (f ? ": hit" : ": miss");
        if (!f) {
            f = victim();
            if (f->lsn > log_on_disk)        // the log must be on disk before the page
                std::cout << ", log to " << (log_on_disk = f->lsn);
            if (f->page) std::cout << (f->lsn ? ", write " : ", drop ") << f->page;
            where.erase(f->page);
            *f = Frame{page, 0, 0, 0};
            where[page] = f;
        }
        std::cout << "\n";
        f->pins++;
        f->usage = std::min(f->usage + 1, 5);
        return f;
    }
    void use(int page, int lsn = 0) {        // lsn > 0 means that the page is changed
        Frame* f = pin(page);
        if (lsn) f->lsn = lsn;
        f->pins--;
    }
};
int main() {
    Pool pool(3);
    pool.use(1, 10);
    pool.pin(2);                             // a long operation keeps page 2
    for (auto [page, lsn] : {std::pair{3, 0}, {4, 20}, {4, 0}, {5, 0}, {6, 0}}) pool.use(page, lsn);
    pool.log_on_disk = 30;                   // a commit has written the log
    pool.use(7);
    pool.use(2);
}
```

```go
package main

import "fmt"

type Frame struct{ page, pins, usage, lsn int } // lsn 0 = clean
type Pool struct {
	frames          []Frame
	where           map[int]*Frame
	hand, logOnDisk int
}

func (p *Pool) Pin(page int) *Frame {
	f, note := p.where[page], "hit"
	if f == nil {
		for note = "miss"; ; { // find a victim; a real pool gives up if all frames are pinned
			f = &p.frames[p.hand]
			p.hand = (p.hand + 1) % len(p.frames)
			if f.pins == 0 && f.usage == 0 {
				break
			} else if f.pins == 0 {
				f.usage-- // used lately: one more round
			}
		}
		if f.lsn > p.logOnDisk { // the log must be on disk before the page
			p.logOnDisk = f.lsn
			note += fmt.Sprint(", log to ", f.lsn)
		}
		if f.page > 0 {
			verb := map[bool]string{true: "write", false: "drop"}[f.lsn > 0]
			note += fmt.Sprintf(", %s %d", verb, f.page)
		}
		delete(p.where, f.page)
		*f = Frame{page: page}
		p.where[page] = f
	}
	f.pins, f.usage = f.pins+1, min(f.usage+1, 5)
	fmt.Printf("page %d: %s\n", page, note)
	return f
}
func (p *Pool) Use(page, lsn int) { // lsn > 0 means that the page is changed
	f := p.Pin(page)
	f.lsn = max(f.lsn, lsn)
	f.pins--
}
func main() {
	pool := &Pool{frames: make([]Frame, 3), where: map[int]*Frame{}}
	pool.Use(1, 10)
	pool.Pin(2) // a long operation keeps page 2
	for _, s := range [][2]int{{3, 0}, {4, 20}, {4, 0}, {5, 0}, {6, 0}} {
		pool.Use(s[0], s[1])
	}
	pool.logOnDisk = 30 // a commit has written the log
	pool.Use(7, 0)
	pool.Use(2, 0)
}
```

```js
const emptyFrame = () => ({ page: 0, pins: 0, usage: 0, lsn: 0 });   // lsn 0 = clean

class Pool {
  constructor(size) {
    this.frames = Array.from({ length: size }, emptyFrame);
    this.where = new Map();
    this.hand = this.logOnDisk = 0;
  }
  victim() {                                 // a real pool gives up if all frames are pinned
    for (;;) {
      const f = this.frames[this.hand];
      this.hand = (this.hand + 1) % this.frames.length;
      if (f.pins === 0 && f.usage === 0) return f;
      if (f.pins === 0) f.usage--;           // used lately: one more round
    }
  }
  pin(page) {
    let f = this.where.get(page), note = 'hit';
    if (!f) {
      f = this.victim();
      note = 'miss';
      if (f.lsn > this.logOnDisk) {          // the log must be on disk before the page
        this.logOnDisk = f.lsn;
        note += `, log to ${f.lsn}`;
      }
      if (f.page) note += `, ${f.lsn ? 'write' : 'drop'} ${f.page}`;
      this.where.delete(f.page);
      Object.assign(f, emptyFrame(), { page });
      this.where.set(page, f);
    }
    f.pins++;
    f.usage = Math.min(f.usage + 1, 5);
    console.log(`page ${page}: ${note}`);
    return f;
  }
  use(page, lsn = 0) {                       // lsn > 0 means that the page is changed
    const f = this.pin(page);
    f.lsn = lsn || f.lsn;
    f.pins--;
  }
}

const pool = new Pool(3);
pool.use(1, 10);
pool.pin(2);                                 // a long operation keeps page 2
for (const [page, lsn] of [[3], [4, 20], [4], [5], [6]]) pool.use(page, lsn);
pool.logOnDisk = 30;                         // a commit has written the log
pool.use(7);
pool.use(2);
```

```output
page 1: miss
page 2: miss
page 3: miss
page 4: miss, log to 10, write 1
page 4: hit
page 5: miss, drop 3
page 6: miss, drop 5
page 7: miss, write 4
page 2: hit
```

**What differs between the languages.** A forgotten unpin blocks a frame for ever, and each language has its own protection: a context manager (`with`) in Python, try-with-resources in Java, `defer` in Go, `try/finally` in JavaScript. In C++ a small guard object unpins in its destructor, see [[raii]]. In C++ the pointers into the vector stay valid only because the vector never grows.

## What goes wrong
- **The working set no longer fits.** The working set is the group of pages in regular use. While it fits, the disk is idle. When it grows a little beyond the pool, disk reads multiply. Watch physical reads per second, not only the hit rate.
- **The pool is empty after a restart.** Every query goes to the disk, and requests pile up. Load the hot pages first (`pg_prewarm` in PostgreSQL, the automatic dump and load in InnoDB), or raise the traffic slowly.
- **The default was never changed.** `shared_buffers` in PostgreSQL and `innodb_buffer_pool_size` in MySQL both start at 128 MB, also on a server with 64 GB. Common starting points are 25% of the memory for PostgreSQL and up to 80% for InnoDB on a machine of its own.
- **The pool is too large.** Connections, sorts and joins need memory as well. If the system starts to [[swap]], a "hit" can wait for the disk.

## One level deeper
**Scans.** One report over a big table could push out all useful pages. PostgreSQL gives a large scan a small ring of buffers that it uses again and again. InnoDB puts new pages into the "old" part of its list. They move to the front only if they are used again after more than one second.

**Two caches.** PostgreSQL normally reads files through the page cache, so a page can be in memory twice. That is one reason for the advice of 25%. In `EXPLAIN (ANALYZE, BUFFERS)`, `read` means only "not in shared buffers". The page may still have come from the kernel in microseconds. InnoDB on Linux skips the kernel cache with `O_DIRECT`, the default since MySQL 8.4, so the pool gets most of the memory.

**Checkpoints.** Dirty pages could stay in the pool for hours. But then the [[wal]] would grow, and a crash would mean a long recovery. A checkpoint writes all pages that were dirty when it began.

**Latch and lock are different things.** A latch protects the bytes of a page for microseconds. A lock protects a row for a [[transaction]], perhaps for seconds. And a pin protects neither. It only says: do not remove this page from its frame.

## Check yourself
? What is the difference between a pinned page and a dirty page?
! Pinned means that somebody uses the page now, so it must stay in its frame. Dirty means that it is newer than the version on disk, so it must be written before the frame is reused. A page can be both, one of them, or none.

? Why does COMMIT not write the changed pages to the disk?
! The log already contains the change and is on disk. That is enough to repeat the change after a crash. Writing the pages later saves work, because many changes to one page become one write.

? Why must the log be written before a dirty page is evicted?
! The page may contain a change of a transaction that is not finished. If the page reached the disk without its log record, a crash would leave a change that nobody can explain or undo.

? The hit rate fell from 99.5% to 98.5%, and the database is much slower. Why does one percent matter?
! Look at the misses. They grew from 0.5% to 1.5%, so the disk gets three times as many reads. A miss costs a hundred to a thousand times more than a hit, so the misses decide the time.
