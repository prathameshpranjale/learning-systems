short: An LSM tree collects writes in memory, saves them as sorted files that never change, and merges the files later. Random writes become sequential ones. The price is more work for reads and for the merging.
lessons: storage-engines/7, storage-engines/8, storage-engines/16
---
## In plain words
An office gets hundreds of letters a day. Walking to the archive with each letter would take all day. So the clerk collects them in a tray, already sorted by name. When the tray is full, the whole stack goes into the archive as one new folder. Old folders are never opened to change them. To find a letter, you look in the tray first, then in the newest folder, then in older ones. At night, somebody merges the small folders into a big one.

An **LSM tree** (log-structured merge tree) stores data like this: a sorted table in memory, plus sorted files on disk that are written once and later merged.

## Why it exists
A [[b-tree|B+ tree]] changes data in place. To insert a random key, it must read the right leaf page, change it, and later write the whole page. If the table is much larger than memory, nearly every insert waits for a [[disk-io|random read]]. A row of 100 bytes can cost a page write of 8 KB.

Some systems write much more than they read: metrics, messages, events, sensor data. For them the order of the keys on disk is less urgent than taking the next write.

The simplest fast write is an append to a log. But a log is not sorted, so a search must read all of it. The LSM tree stands in the middle. It appends, but it appends **sorted blocks**, and it keeps their number small.

## How it works
### The parts
- **WAL**: every write is appended to a [[wal|write-ahead log]] first, so that the data in memory survives a crash.
- **Memtable**: a sorted structure in memory, often a [[skip-list]], often 64 MB.
- **SSTable** (sorted string table): a file with sorted keys. It is never changed after it was written.

```graph
node Put or delete 0 0 user
node Memtable 1 0
node WAL 1 1 store
node New files L0 2 0 store
node Level 1 3 0 store
node Level 2 4 0 store
Put or delete -> Memtable: insert
Put or delete -> WAL: append
Memtable -> New files L0: flush
New files L0 -> Level 1: merge
Level 1 -> Level 2: merge
```

### Write
1. Append the change to the WAL.
2. Put it into the memtable. The write is done. Nothing was read.
3. If the memtable is full, a new one takes over. The full one is written as an SSTable in the background. This is a **flush**: one long sequential write.

An update is only a new entry with the same key. The old value stays in its old file. A delete is an entry too: a marker called a **tombstone**, which says "this key is gone".

### Read
1. Look in the memtable, and in a full one that is still being flushed.
2. Look in the files, from the newest to the oldest. Stop at the first entry for the key. If it is a tombstone, the answer is "not found".

Several things keep this cheap. Each file knows its smallest and largest key. A [[bloom-filter]] says for most files "surely not here" without a disk read. And a small index in memory leads to the right block of a file.

### Merge
Without merging, there would be more files every hour. **Compaction** reads some sorted files in parallel, writes one new sorted file, keeps only the newest entry for each key, and deletes the old files. See [[compaction]] for the strategies.

## Worked example
The memtable holds 3 entries. The writes are: b=1, d=1, f=1, then b=2, delete d, a=1, then c=1.

```cells
Memtable: c=1
File 2, newer: a=1, *b=2, *d deleted
File 1, older: b=1, d=1, f=1
```

| Read | Memtable | File 2 | File 1 | Answer |
|---|---|---|---|---|
| c | found | | | 1 |
| b | no | found | not asked | 2 |
| d | no | tombstone | not asked | not found |
| f | no | no | found | 1 |
| x | no | no | no | not found |

The key that does not exist is the most expensive one: all files must say no. This is exactly the case in which Bloom filters help most.

Now merge both files. Six entries go in, and three come out: a=1, b=2, f=1. The old b, the old d and the tombstone are gone. The tombstone may only disappear because file 1 was the **oldest** file. If an even older file 0 with d=0 existed and did not take part, d would come back to life.

What did this save? 1 million random inserts of 100 bytes are 100 MB. As a flush, this is about 1 second at 100 MB/s. In a B+ tree that does not fit into memory, 1 million random reads of 0.1 ms, one after the other, take 100 seconds. The comparison is not complete: the WAL writes the data once more, and the merges rewrite it several times later. But these are long sequential writes, and no insert waits for a random read.

## In code
A small LSM tree with all "files" in memory and without WAL and Bloom filter. It flushes after 3 entries, counts how many files each read asks, and shows a merge that may not drop the tombstone and one that may.

```python
GONE = None                                         # the tombstone

class LSM:
    def __init__(self):
        self.mem, self.files = {}, []               # files: newest first, each one sorted

    def put(self, key, value):
        self.mem[key] = value                       # no read, no change of an old file
        if len(self.mem) == 3:
            self.files.insert(0, sorted(self.mem.items()))
            self.mem = {}
            print("flush:", show(self.files[0]))

    def get(self, key):
        if key in self.mem:
            return print(f"get {key}: {self.mem[key]} from memory")
        for asked, file in enumerate(self.files, 1):
            entry = dict(file)                      # a real file uses a binary search
            if key in entry:                        # the newest entry wins, also a tombstone
                value = "deleted" if entry[key] is GONE else entry[key]
                return print(f"get {key}: {value}, files asked: {asked}")
        print(f"get {key}: not found, files asked: {len(self.files)}")

    def merge(self, count):
        """Merges the newest files."""
        merged = {}
        for file in reversed(self.files[:count]):   # old to new, so newer values overwrite
            merged.update(file)
        if count == len(self.files):                # nothing older is left that could come back
            merged = {k: v for k, v in merged.items() if v is not GONE}
        self.files[:count] = [sorted(merged.items())]
        print(f"merge {count} files:", show(self.files[0]))

def show(file):
    return " ".join(f"{k}={'deleted' if v is GONE else v}" for k, v in file)

db = LSM()
for key, value in [("d", 0), ("e", 0), ("g", 0), ("b", 1), ("d", 1), ("f", 1),
                   ("b", 2), ("d", GONE), ("a", 1), ("c", 1)]:
    db.put(key, value)
for key in "cbdfx":
    db.get(key)
db.merge(2)
db.merge(2)
db.get("d")
```

```java
import java.util.*;
import java.util.stream.Collectors;

public class Main {
    static final int GONE = -1;                      // the tombstone
    static TreeMap<String, Integer> mem = new TreeMap<>();
    static List<TreeMap<String, Integer>> files = new ArrayList<>();      // newest first

    static String text(int value) { return value == GONE ? "deleted" : "" + value; }

    static String show(Map<String, Integer> file) {
        return file.entrySet().stream().map(e -> e.getKey() + "=" + text(e.getValue()))
            .collect(Collectors.joining(" "));
    }

    static void put(String key, int value) {
        mem.put(key, value);                         // no read, no change of an old file
        if (mem.size() < 3) return;
        files.addFirst(mem);
        mem = new TreeMap<>();
        System.out.println("flush: " + show(files.getFirst()));
    }

    static String get(String key) {
        if (mem.containsKey(key)) return text(mem.get(key)) + " from memory";
        int asked = 0;
        for (var file : files) {                     // a real file uses a binary search
            asked++;                                 // the newest entry wins, also a tombstone
            if (file.containsKey(key)) return text(file.get(key)) + ", files asked: " + asked;
        }
        return "not found, files asked: " + asked;
    }

    static void merge(int count) {                   // merges the newest files
        var newest = files.subList(0, count);
        var merged = new TreeMap<String, Integer>();
        for (var file : newest.reversed()) merged.putAll(file);   // old to new: newer ones win
        if (count == files.size())                   // nothing older is left that could come back
            merged.values().removeIf(v -> v == GONE);
        newest.clear();
        files.addFirst(merged);
        System.out.println("merge " + count + " files: " + show(merged));
    }

    public static void main(String[] args) {
        for (String s : "d0 e0 g0 b1 d1 f1 b2 d- a1 c1".split(" "))
            put(s.substring(0, 1), s.endsWith("-") ? GONE : s.charAt(1) - '0');
        for (String key : "c b d f x".split(" "))
            System.out.println("get " + key + ": " + get(key));
        merge(2);
        merge(2);
        System.out.println("get d: " + get("d"));
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <string>
#include <vector>

constexpr int GONE = -1;                             // the tombstone
using Table = std::map<char, int>;                   // always sorted by key
Table mem;
std::vector<Table> files;                            // newest first

std::string text(int value) { return value == GONE ? "deleted" : std::to_string(value); }
void show(const Table& file) {
    for (auto& [key, value] : file) std::cout << " " << key << "=" << text(value);
    std::cout << "\n";
}
void put(char key, int value) {
    mem[key] = value;                                // no read, no change of an old file
    if (mem.size() < 3) return;
    files.insert(files.begin(), mem);
    mem.clear();
    std::cout << "flush:";
    show(files.front());
}

std::string get(char key) {
    if (mem.contains(key)) return text(mem[key]) + " from memory";
    int asked = 0;
    for (auto& file : files) {                       // a real file uses a binary search
        asked++;                                     // the newest entry wins, also a tombstone
        if (file.contains(key)) return text(file[key]) + ", files asked: " + std::to_string(asked);
    }
    return "not found, files asked: " + std::to_string(asked);
}

void merge(size_t count) {                           // merges the newest files
    Table merged;
    for (size_t i = 0; i < count; i++) merged.insert(files[i].begin(), files[i].end());
    if (count == files.size())                       // nothing older is left that could come back
        std::erase_if(merged, [](auto& entry) { return entry.second == GONE; });
    files.erase(files.begin(), files.begin() + static_cast<long>(count));
    files.insert(files.begin(), merged);
    std::cout << "merge " << count << " files:";
    show(merged);
}

int main() {
    for (auto [key, value] : std::vector<std::pair<char, int>>{{'d', 0}, {'e', 0}, {'g', 0},
             {'b', 1}, {'d', 1}, {'f', 1}, {'b', 2}, {'d', GONE}, {'a', 1}, {'c', 1}})
        put(key, value);
    for (char key : {'c', 'b', 'd', 'f', 'x'})
        std::cout << "get " << key << ": " << get(key) << "\n";
    merge(2);
    merge(2);
    std::cout << "get d: " << get('d') << "\n";
}
```

```go
package main

import (
	"fmt"
	"maps"
	"slices"
	"strings"
)

const gone = "deleted" // the tombstone

type entry struct{ key, value string }

func (e entry) String() string { return e.key + "=" + e.value }

var mem = map[string]string{}
var files [][]entry // newest first, each one sorted

func newFile(table map[string]string) (file []entry) {
	for _, key := range slices.Sorted(maps.Keys(table)) {
		file = append(file, entry{key, table[key]})
	}
	return file
}
func show(file []entry) string { return strings.Trim(fmt.Sprint(file), "[]") }

func put(key, value string) {
	mem[key] = value // no read, no change of an old file
	if len(mem) == 3 {
		files, mem = slices.Insert(files, 0, newFile(mem)), map[string]string{}
		fmt.Println("flush:", show(files[0]))
	}
}
func get(key string) string {
	if value, ok := mem[key]; ok {
		return value + " from memory"
	}
	order := func(e entry, key string) int { return strings.Compare(e.key, key) }
	for i, file := range files { // the newest entry wins, also a tombstone
		if at, ok := slices.BinarySearchFunc(file, key, order); ok {
			return fmt.Sprintf("%s, files asked: %d", file[at].value, i+1)
		}
	}
	return fmt.Sprint("not found, files asked: ", len(files))
}
func merge(count int) { // merges the newest files
	merged := map[string]string{}
	for _, file := range slices.Backward(files[:count]) { // old to new: newer values overwrite
		for _, e := range file {
			merged[e.key] = e.value
		}
	}
	if count == len(files) { // nothing older is left that could come back
		maps.DeleteFunc(merged, func(_, value string) bool { return value == gone })
	}
	files = slices.Replace(files, 0, count, newFile(merged))
	fmt.Printf("merge %d files: %s\n", count, show(files[0]))
}

func main() {
	for _, s := range strings.Fields("d=0 e=0 g=0 b=1 d=1 f=1 b=2 d=deleted a=1 c=1") {
		put(s[:1], s[2:])
	}
	for _, key := range strings.Fields("c b d f x") {
		fmt.Printf("get %s: %s\n", key, get(key))
	}
	merge(2)
	merge(2)
	fmt.Println("get d:", get("d"))
}
```

```js
const GONE = null;                                   // the tombstone
const text = value => (value === GONE ? 'deleted' : String(value));
const show = file => [...file].map(([k, v]) => `${k}=${text(v)}`).join(' ');
const sorted = map => new Map([...map].sort(([a], [b]) => (a < b ? -1 : 1)));

let mem = new Map();
const files = [];                                    // newest first, each one sorted

function put(key, value) {
  mem.set(key, value);                               // no read, no change of an old file
  if (mem.size < 3) return;
  files.unshift(sorted(mem));
  mem = new Map();
  console.log('flush:', show(files[0]));
}

function get(key) {
  if (mem.has(key)) return `${text(mem.get(key))} from memory`;
  for (const [i, file] of files.entries()) {         // the newest entry wins, also a tombstone
    if (file.has(key)) return `${text(file.get(key))}, files asked: ${i + 1}`;
  }
  return `not found, files asked: ${files.length}`;
}

function merge(count) {                              // merges the newest files
  const all = count === files.length;
  let merged = files.splice(0, count).reverse().flatMap(file => [...file]);  // old to new
  merged = sorted(new Map(merged));                  // for equal keys, a Map keeps the last value
  if (all) {                                         // nothing older is left that could come back
    for (const [key, value] of merged) if (value === GONE) merged.delete(key);
  }
  files.unshift(merged);
  console.log(`merge ${count} files:`, show(merged));
}

const writes = [['d', 0], ['e', 0], ['g', 0], ['b', 1], ['d', 1], ['f', 1],
  ['b', 2], ['d', GONE], ['a', 1], ['c', 1]];
for (const [key, value] of writes) put(key, value);
for (const key of 'cbdfx') console.log(`get ${key}: ${get(key)}`);
merge(2);
merge(2);
console.log(`get d: ${get('d')}`);
```

```output
flush: d=0 e=0 g=0
flush: b=1 d=1 f=1
flush: a=1 b=2 d=deleted
get c: 1 from memory
get b: 2, files asked: 1
get d: deleted, files asked: 1
get f: 1, files asked: 2
get x: not found, files asked: 3
merge 2 files: a=1 b=2 d=deleted f=1
merge 2 files: a=1 b=2 e=0 f=1 g=0
get d: not found, files asked: 1
```

The program starts with one more, older file that contains d=0. So the first merge keeps the tombstone, and the second one drops it. The program prints "deleted" to show the tombstone. A real store answers "not found". One more simplification: the merge collects everything in a map. A real one walks through the sorted files side by side and always takes the smallest key, so it needs little memory even for huge files.

**What differs between the languages.** Java and C++ have sorted maps (`TreeMap`, `std::map`), which fit the memtable directly. Python, Go and JavaScript sort at the flush, which is fine here, but a real memtable must also answer range queries while it fills. In C++ the merge goes from new to old, because `insert` does not overwrite an existing key.

## What goes wrong
- **Used as a queue.** Jobs are inserted, read and deleted. The question "what is the oldest job?" must walk over all tombstones before it finds a live entry. Use a real queue, or one partition per hour that is dropped as a whole.
- **Merging falls behind.** The writes come faster than the merges finish. Files pile up in level 0, and each read asks more of them. RocksDB then slows down writers, and stops them at 36 files by default. Watch this number, and give the merges more disk or threads.
- **Short load tests.** For ten minutes, all is fast, because the merge debt is not visible yet. Test for hours.
- **Deleted data does not free space.** The old value and its tombstone stay until a merge brings them together. Plan free disk space for the merges too.

| Choose | When |
|---|---|
| LSM tree | Many writes with random keys, lookups by key, data larger than memory |
| B+ tree | Many reads, long ranges, updates of the same rows, steady latency |

## One level deeper
**Three costs.** Write amplification is the number of bytes written to disk per byte from the user, because merges copy data again and again. Read amplification is the number of blocks per lookup. Space amplification is the outdated data. A setting that improves one of them makes another worse. That is the real choice between engines, not "fast or slow".

**Levels.** In RocksDB, files in level 0 can overlap, because each is a full memtable. From level 1 on, the files of one level do not overlap, so a lookup needs at most one file per level. Each level is 10 times larger than the one above.

**Range scans** need an iterator on each overlapping file and merge them on the fly. A normal Bloom filter cannot help, because it answers only for exact keys.

**How safe is a write?** By default, RocksDB writes the WAL without `fsync`. A crash of the process loses nothing, because the [[page-cache]] still has the bytes. A power cut can lose the newest writes. Set `sync = true` for data that must survive.

**No torn pages.** Files are never changed, so a crash cannot damage old data. A half-written new file is simply not in the list of valid files and is removed at the start.

## Check yourself
? Why are writes fast in an LSM tree?
! A write appends to a log and changes a structure in memory. It does not read or change a page on disk. The later flush is one sequential write for many entries.

? Why does a delete write something?
! The old value lies in a file that is never changed. The tombstone hides it, because reads go from new to old and stop at the first entry for the key.

? When may a merge drop a tombstone?
! Only if no older file outside the merge can still contain the key. Otherwise the old value would be visible again.

? A database with constant traffic suddenly has write latencies of seconds. The CPU is fine, and the disk is at its limit. What do you suspect?
! The merges are too slow for the writes. Too many files have collected in level 0, and the engine stops the writers to protect itself. Look at the number of level 0 files and the bytes that wait for compaction.
