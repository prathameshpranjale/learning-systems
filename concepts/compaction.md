short: Compaction merges the sorted files of an LSM tree into fewer files and drops old values and deleted keys. It keeps reads fast and disk use low, and it pays for this with extra writes.
lessons: storage-engines/8, storage-engines/7, storage-engines/16
---
## In plain words
You keep a phone list on paper. You never erase. Each change goes on a new sheet: "Ana has a new number", "Ben: remove". After a month, one number may stand on any of forty sheets. So one evening you copy only the newest line for each person onto one clean sheet, and throw the old sheets away.

That is **compaction**: a background job that merges several sorted, immutable files into fewer ones, keeps only the newest version of each key, and removes what is deleted. "Immutable" means that a file never changes after it was written.

## Why it exists
An [[lsm-tree]] never changes data in place. It collects writes in memory and flushes them to disk as a new sorted file, an **SSTable**. This makes writes cheap, but it leaves two debts:

- **Reads get slower.** A key can be in any file. With 200 files, a lookup may ask 200 of them.
- **Garbage grows.** An update leaves the old value in an older file. A delete even adds data: it writes a **tombstone**, a small record that says "this key is gone".

Without compaction, 1 GB of live data that is overwritten once a day takes 30 GB after a month. Compaction pays both debts, but it must write data again to do so.

## How it works
1. The engine picks some input files. Each one is sorted by key.
2. It reads all of them from the front at the same time and always takes the smallest key. This is the merge step of [[sorting|merge sort]], so it needs little memory and only sequential I/O.
3. If several files contain the same key, only the version from the newest file survives.
4. It writes new files, makes them durable, and records the change in the list of valid files, the **manifest**. Then the input files can go.

```graph
node New file 0 0 store
node Old file 0 1 store
node Merge 1.5 0.5
node Merged file 3 0.5 store
node Garbage 1.5 1.5 bad
New file -> Merge: ant=2, dog=5
Old file -> Merge: ant=1, fox=3
Merge -> Merged file: ant=2, dog=5, fox=3
Merge -> Garbage: ant=1
```

### When may a tombstone go?
A tombstone hides older values in deeper files. So the merge may drop it only if no file outside this merge can hold an older version of the key. That is the case when the output goes to the deepest level. If you drop it too early, the deleted value becomes visible again.

### Two basic strategies
- **Tiered:** wait until there are, for example, four files of similar size, then merge them into one bigger file. Each byte is rewritten once per size class.
- **Levelled:** each level is one sorted sequence, cut into files that do not overlap, and each level is about ten times larger than the one above. A file moves down by a merge with the files in the next level that share its key range. Reads look at one file per level, but bytes are rewritten more often.

### The three costs
- **Write amplification:** bytes written to disk for each byte that the user writes.
- **Read amplification:** files or blocks read for each lookup.
- **Space amplification:** bytes on disk for each byte of live data.

Better in one usually means worse in another.

## Worked example
The memory buffer is flushed 16 times, 64 MB each: 1,024 MB of user data. All keys are different. We count the flushes and the merges, but not the [[wal]].

**Strategy A, tiered with four files per merge.**

| Step | Written |
|---|---|
| 16 flushes of 64 MB | 1,024 MB |
| 4 merges, each 4 x 64 MB into 256 MB | 1,024 MB |
| 1 merge, 4 x 256 MB into 1,024 MB | 1,024 MB |
| **Total** | **3,072 MB, factor 3** |

**Strategy B, always one file.** After each flush, merge it with the one big file. The merges write 2, 3, 4 ... 16 units of 64 MB, together 135 units. With the 16 flushes that is 151 units: 9,664 MB, factor **9.4**.

**Reads.** In strategy B a lookup asks one file. In strategy A, when the merges are finished, the worst moment is after flush 15: three files of 256 MB and three of 64 MB, so **six** files.

**Space**, if all flushes contain the *same* keys: a merged file is again 64 MB. After flush 15, strategy B holds 64 MB and strategy A six such files, 384 MB. That is factor 6.

The factor of B grows with every flush, because it always rewrites everything. Real levelled compaction avoids this: it rewrites only the files that overlap, so its factor grows with the number of levels.

## In code
Three sorted files as lists, and a real merge. The program keeps the tombstone, then drops it too early to show the bug, and at last merges into the bottom level.

```python
GONE = None                                  # the tombstone

def merge(newer, older, bottom):
    out, i, j = [], 0, 0
    while i < len(newer) or j < len(older):
        if j == len(older) or (i < len(newer) and newer[i][0] <= older[j][0]):
            if j < len(older) and newer[i][0] == older[j][0]:
                j += 1                       # same key: the older version is garbage
            entry = newer[i]
            i += 1
        else:
            entry = older[j]
            j += 1
        if entry[1] is GONE and bottom:
            continue                         # nothing older can exist below
        out.append(entry)
    return out

def get(key, files):                         # newest file first
    for f in files:
        for k, v in f:
            if k == key:
                return "not found" if v is GONE else v
    return "not found"

def show(title, f):
    print(title, *(f"{k}={'GONE' if v is GONE else v}" for k, v in f))

l0 = [("ant", 2), ("dog", 5)]
l1 = [("cat", GONE), ("dog", 4)]
l2 = [("ant", 1), ("cat", 9), ("fox", 3)]

safe = merge(l0, l1, False)
show("safe merge:", safe)
print("get cat:", get("cat", [safe, l2]))
wrong = merge(l0, l1, True)
show("tombstone dropped too early:", wrong)
print("get cat:", get("cat", [wrong, l2]))
final = merge(safe, l2, True)
show("bottom level:", final)
print("entries:", len(l0) + len(l1) + len(l2), "before,", len(final), "after")
```

```java
import java.util.*;

public class Main {
    record Entry(String key, Integer value) {                  // value null = tombstone
        public String toString() { return key + "=" + (value == null ? "GONE" : value); }
    }

    static List<Entry> merge(List<Entry> newer, List<Entry> older, boolean bottom) {
        var out = new ArrayList<Entry>();
        int i = 0, j = 0;
        while (i < newer.size() || j < older.size()) {
            int c = i == newer.size() ? 1 : j == older.size() ? -1
                  : newer.get(i).key().compareTo(older.get(j).key());
            Entry e = c <= 0 ? newer.get(i++) : older.get(j++);
            if (c == 0) j++;                                   // the older version is garbage
            if (e.value() == null && bottom) continue;         // nothing older can exist below
            out.add(e);
        }
        return out;
    }

    static String get(String key, List<List<Entry>> files) {   // newest file first
        for (var f : files)
            for (var e : f)
                if (e.key().equals(key)) return e.value() == null ? "not found" : "" + e.value();
        return "not found";
    }

    static void show(String title, List<Entry> f) {
        System.out.print(title);
        for (var e : f) System.out.print(" " + e);
        System.out.println();
    }

    public static void main(String[] args) {
        var l0 = List.of(new Entry("ant", 2), new Entry("dog", 5));
        var l1 = List.of(new Entry("cat", null), new Entry("dog", 4));
        var l2 = List.of(new Entry("ant", 1), new Entry("cat", 9), new Entry("fox", 3));

        var safe = merge(l0, l1, false);
        show("safe merge:", safe);
        System.out.println("get cat: " + get("cat", List.of(safe, l2)));
        var wrong = merge(l0, l1, true);
        show("tombstone dropped too early:", wrong);
        System.out.println("get cat: " + get("cat", List.of(wrong, l2)));
        var last = merge(safe, l2, true);
        show("bottom level:", last);
        int before = l0.size() + l1.size() + l2.size();
        System.out.println("entries: " + before + " before, " + last.size() + " after");
    }
}
```

```cpp
#include <iostream>
#include <optional>
#include <string>
#include <vector>

struct Entry { std::string key; std::optional<int> value; };   // no value = tombstone
using File = std::vector<Entry>;

File merge(const File& newer, const File& older, bool bottom) {
    File out;
    size_t i = 0, j = 0;
    while (i < newer.size() || j < older.size()) {
        int c = i == newer.size() ? 1 : j == older.size() ? -1
              : newer[i].key.compare(older[j].key);
        const Entry& e = c <= 0 ? newer[i++] : older[j++];
        if (c == 0) j++;                                       // the older version is garbage
        if (!e.value && bottom) continue;                      // nothing older can exist below
        out.push_back(e);
    }
    return out;
}

std::string get(const std::string& key, const std::vector<File>& files) {  // newest first
    for (auto& f : files)
        for (auto& e : f)
            if (e.key == key) return e.value ? std::to_string(*e.value) : "not found";
    return "not found";
}

void show(const std::string& title, const File& f) {
    std::cout << title;
    for (auto& e : f)
        std::cout << " " << e.key << "=" << (e.value ? std::to_string(*e.value) : "GONE");
    std::cout << "\n";
}

int main() {
    File l0{{"ant", 2}, {"dog", 5}}, l1{{"cat", std::nullopt}, {"dog", 4}};
    File l2{{"ant", 1}, {"cat", 9}, {"fox", 3}};

    File safe = merge(l0, l1, false);
    show("safe merge:", safe);
    std::cout << "get cat: " << get("cat", {safe, l2}) << "\n";
    File wrong = merge(l0, l1, true);
    show("tombstone dropped too early:", wrong);
    std::cout << "get cat: " << get("cat", {wrong, l2}) << "\n";
    File last = merge(safe, l2, true);
    show("bottom level:", last);
    std::cout << "entries: " << l0.size() + l1.size() + l2.size() << " before, "
              << last.size() << " after\n";
}
```

```go
package main

import "fmt"

type entry struct {
	key   string
	value any // nil = tombstone
}

func merge(newer, older []entry, bottom bool) (out []entry) {
	for len(newer) > 0 || len(older) > 0 {
		var e entry
		if len(newer) == 0 || (len(older) > 0 && older[0].key < newer[0].key) {
			e, older = older[0], older[1:]
		} else {
			e, newer = newer[0], newer[1:]
			if len(older) > 0 && older[0].key == e.key {
				older = older[1:] // the older version is garbage
			}
		}
		if e.value != nil || !bottom { // at the bottom nothing older can exist below
			out = append(out, e)
		}
	}
	return out
}

func get(key string, files ...[]entry) any { // newest file first
	for _, f := range files {
		for _, e := range f {
			if e.key == key && e.value != nil {
				return e.value
			} else if e.key == key {
				return "not found"
			}
		}
	}
	return "not found"
}

func show(title string, f []entry) {
	fmt.Print(title)
	for _, e := range f {
		if e.value == nil {
			e.value = "GONE" // e is a copy, the file does not change
		}
		fmt.Printf(" %s=%v", e.key, e.value)
	}
	fmt.Println()
}

func main() {
	l0, l1 := []entry{{"ant", 2}, {"dog", 5}}, []entry{{"cat", nil}, {"dog", 4}}
	l2 := []entry{{"ant", 1}, {"cat", 9}, {"fox", 3}}
	safe, wrong := merge(l0, l1, false), merge(l0, l1, true)
	show("safe merge:", safe)
	fmt.Println("get cat:", get("cat", safe, l2))
	show("tombstone dropped too early:", wrong)
	fmt.Println("get cat:", get("cat", wrong, l2))
	last := merge(safe, l2, true)
	show("bottom level:", last)
	fmt.Println("entries:", len(l0)+len(l1)+len(l2), "before,", len(last), "after")
}
```

```js
const GONE = null; // the tombstone

function merge(newer, older, bottom) {
  const out = [];
  let i = 0, j = 0;
  while (i < newer.length || j < older.length) {
    let entry;
    if (j === older.length || (i < newer.length && newer[i][0] <= older[j][0])) {
      entry = newer[i++];
      if (j < older.length && older[j][0] === entry[0]) j++; // the older version is garbage
    } else {
      entry = older[j++];
    }
    if (entry[1] === GONE && bottom) continue;               // nothing older can exist below
    out.push(entry);
  }
  return out;
}

function get(key, files) {                                   // newest file first
  for (const f of files) {
    const e = f.find(([k]) => k === key);
    if (e) return e[1] ?? 'not found';
  }
  return 'not found';
}

const show = (title, f) => console.log(title, ...f.map(([k, v]) => `${k}=${v ?? 'GONE'}`));

const l0 = [['ant', 2], ['dog', 5]];
const l1 = [['cat', GONE], ['dog', 4]];
const l2 = [['ant', 1], ['cat', 9], ['fox', 3]];

const safe = merge(l0, l1, false);
show('safe merge:', safe);
console.log('get cat:', get('cat', [safe, l2]));
const wrong = merge(l0, l1, true);
show('tombstone dropped too early:', wrong);
console.log('get cat:', get('cat', [wrong, l2]));
const last = merge(safe, l2, true);
show('bottom level:', last);
console.log('entries:', l0.length + l1.length + l2.length, 'before,', last.length, 'after');
```

```output
safe merge: ant=2 cat=GONE dog=5
get cat: not found
tombstone dropped too early: ant=2 dog=5
get cat: 9
bottom level: ant=2 dog=5 fox=3
entries: 7 before, 3 after
```

**What differs between the languages.** The question is how to say "deleted" so that nobody confuses it with a value. C++ has `std::optional`, and the others use `None`, `null` or `nil`. A real engine gives each record a type byte (put or delete), because even an empty value is legal.

## What goes wrong
- **Compaction falls behind.** Users write 60 MB/s and the write amplification is 15, so the disk must write 900 MB/s. If it cannot, files pile up in level 0 and the engine slows or stops the writers. Give it more threads or a faster disk, or choose a tiered strategy.
- **The disk is full, so compaction cannot run.** A merge needs space for the output before it deletes the input. A tiered merge of the largest files can need as much free space as the data itself. Alert early.
- **A queue in an LSM table.** Insert, read the oldest, delete. The search for the oldest row walks over all the tombstones. Use a real [[message-queue]], or drop whole time ranges.
- **Deletes free no space at first.** Tombstones must travel to the deepest level. Wait, or compact that key range by hand.

| Choose | When |
|---|---|
| Levelled | Many reads, many updates of the same keys, disk space is expensive |
| Tiered | Many more writes than reads, and free disk space |
| By time window | Metrics and logs that expire. Whole files are deleted without a merge |

## One level deeper
**RocksDB** uses levelled compaction by default. Level 0 is special: its files come directly from memory, so their key ranges overlap. A merge into level 1 starts at 4 files. At 20 files writes are slowed, and at 36 they stop. By default, each level is 10 times larger than the one above. A [[bloom-filter]] per file lets a lookup skip most files without I/O, but you must configure it: the default is no filter.

**Snapshots keep garbage alive.** If a reader has an open snapshot, the merge must keep the version that this reader sees. Vacuum in [[mvcc]] has the same problem.

**In a cluster, tombstones need time.** Cassandra keeps each one for at least `gc_grace_seconds`, 10 days by default. Suppose a replica was down during the delete and still has the old value. If the others forget the tombstone before a repair, that old value looks like new data and spreads again. So repair more often than this period.

**The subtle point.** People say that LSM trees write less than a [[b-tree]]. Levelled ones often rewrite each byte 10 times or more. The reason is the size ratio: a file of 64 MB moves into a level that is ten times larger, so it overlaps about ten files there. The merge writes up to 11 files to move one, and this repeats on each level. The advantage of LSM trees is that the writes are large and sequential, and that the files are densely packed.

## Check yourself
? What does compaction do, in two sentences?
! It merges sorted files into fewer files. It keeps the newest version of each key and drops old versions and, where it is safe, tombstones.

? Why does the merge need little memory, even for files of many GB?
! All inputs are sorted. The merge needs only the current block of each input and one output buffer.

? Why can a tombstone not be removed in the first merge that sees it?
! A deeper level may still hold an older value of this key. Without the tombstone, a read would find that value.

? A load test of ten minutes is fast. In production, writes jump from 0.2 ms to 2 s after three hours, with the same traffic. What do you suspect?
! Compaction debt. Flushes create files faster than the merges remove them. When level 0 reaches its limit, the engine throttles the writers. Compare user bytes x write amplification with the disk throughput, and test for hours.

? A deleted customer appears again in a Cassandra table two weeks after the delete. How can this happen?
! One replica missed the delete. No repair ran within the 10 days of `gc_grace_seconds`, so the other replicas removed the tombstone. Then a read or a late repair copied the old value back.
