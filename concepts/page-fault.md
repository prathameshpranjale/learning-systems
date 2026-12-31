short: A page fault is the moment when a program touches an address that has no usable entry in the page table. The kernel steps in, repairs the entry and continues, or it ends the program.
lessons: cpu-memory/11, linux/11, linux/21, cpu-memory/10
---
## In plain words
You order a book in a library from the catalogue. The catalogue lists many books that are not on the shelf in front of you. When you ask for one, the librarian stops you for a moment, fetches it, and then you go on reading. Sometimes the book is in the next room. Sometimes it must come from a store in another city. And if the title does not exist, you are sent away.

A **page fault** is this stop. The program uses an address, the processor finds no usable entry in the page table, and calls the kernel. Most page faults are normal and quick. The word "fault" does not mean a bug.

## Why it exists
With [[virtual-memory]], an address does not have to lead to RAM at once. The kernel uses this freedom to be lazy. It gives memory only when somebody really touches it. This is **demand paging**.

Without it, the start of a program would be expensive:

- A program file of 200 MB would be read completely, although one run uses perhaps 20 MB of it.
- `fork` would have to copy the whole memory of the process.
- Memory that was moved to disk could never come back without help from the program.

All of these need one mechanism: a way to stop a program at exactly the instruction that needs the page, do some work, and let it continue as if nothing had happened.

## How it works
```seq
Program -> CPU: read address X
CPU -> Kernel: no usable entry for X
note: Is X inside a region of this process? Is this access allowed?
Kernel -> Disk: read the page (only for a major fault)
Disk --> Kernel: data
Kernel -> Page table: write the entry
Kernel --> CPU: run the same instruction again
CPU --> Program: value
```

1. The processor stores the address and the reason (read, write or execute), and jumps into the kernel.
2. The kernel looks the address up in its list of **regions** of the process: heap, stack, program code, mapped files. The page table says what is there now. The region list says what is **allowed** to be there.
3. No region, or the access is forbidden: the kernel sends the signal SIGSEGV. Normally the process ends with "Segmentation fault".
4. Otherwise the kernel provides the page, writes the entry and returns.
5. The processor runs the **same instruction again**. This time it succeeds.

### The kinds
| Kind | Example | Rough cost |
|---|---|---|
| Minor | First touch of new heap memory. File page that is already in RAM | 0.1 to 2 µs |
| Major | File page or swapped page that must be read from disk | about 100 µs on an SSD, 10 ms on a hard disk |
| Copy | First write to a page that is shared after fork | 0.5 to 4 µs |
| Invalid | Null pointer, write to read-only memory | the process ends |

The third kind is [[copy-on-write]]. Linux counts it as a minor fault, because no disk is involved.

### Where the page comes from
- **Anonymous memory** (heap, stack): a new frame, filled with zeros. The zeros are a matter of security. Otherwise you could read old data of another process.
- **Mapped file**: the [[page-cache]]. If the page is not there, the disk.
- **Swapped page**: the [[swap]] area.

## Worked example
A service maps an index file of 400 MiB. Each request reads 50 random pages of it. We assume 100 µs for a major fault, 0.5 µs for a minor one, and no parallel reads.

| Situation | Faults per request | Time for faults |
|---|---|---|
| File is not in RAM | 50 major | 50 × 100 µs = 5 ms |
| File is in the page cache, process is new | 50 minor | 50 × 0.5 µs = 25 µs |
| Entries exist already | 0 | 0 |

The same code is 200 times slower in the first row than in the second.

Now the average for memory in general. A normal access takes 100 ns. One access in 1,000 is a major fault of 100 µs:

0.999 × 100 ns + 0.001 × 100,000 ns = 99.9 + 100 = **about 200 ns**

So one major fault in a thousand accesses makes memory twice as slow on average. This is why a server that uses swap for active data feels dead.

## In code
A program cannot see these events in a portable way, so this is a **simulation** of the decision in the kernel. A process has a heap, where writing is allowed, and a mapped file, which is read-only. On a major fault for the file, the kernel reads four pages at a time. The simulation goes on after SIGSEGV. A real process would normally end there.

```python
regions = {"heap": (100, 104, True), "file": (200, 208, False)}   # first, end, may write
present, page_cache, swapped = set(), set(), set()
count = {"none": 0, "minor": 0, "major": 0, "SIGSEGV": 0}

def touch(page, write=False):
    kind, why = "none", "entry exists"
    region = next((r for r, (a, b, _) in regions.items() if a <= page < b), None)
    if region is None:
        kind, why = "SIGSEGV", "no region"
    elif write and not regions[region][2]:
        kind, why = "SIGSEGV", "read-only"
    elif page not in present:
        if page in swapped:
            kind, why = "major", "read from swap"
            swapped.remove(page)
        elif region == "heap":
            kind, why = "minor", "new page of zeros"
        elif page in page_cache:
            kind, why = "minor", "already in the page cache"
        else:
            kind, why = "major", "read from disk"
            start = page - page % 4
            page_cache.update(range(start, start + 4))   # the neighbours come along
        present.add(page)                                # now the instruction can run again
    count[kind] += 1
    print(f"{'write' if write else 'read'} {page}: {kind}, {why}")

touch(100, True)
touch(100, True)
touch(201)
touch(202)
touch(206)
present.remove(100); swapped.add(100)                    # memory was short
touch(100)
touch(200, True)
touch(300)
print(" ".join(f"{k}={n}" for k, n in count.items()))
```

```java
import java.util.*;

public class Main {
    record Region(String name, int first, int end, boolean mayWrite) {}

    static final List<Region> regions =
            List.of(new Region("heap", 100, 104, true), new Region("file", 200, 208, false));
    static final Set<Integer> present = new HashSet<>(), pageCache = new HashSet<>(),
            swapped = new HashSet<>();
    static final Map<String, Integer> count = new LinkedHashMap<>();

    static String[] decide(int page, boolean write) {
        Region region = null;
        for (Region r : regions) if (r.first <= page && page < r.end) region = r;
        if (region == null) return new String[] {"SIGSEGV", "no region"};
        if (write && !region.mayWrite) return new String[] {"SIGSEGV", "read-only"};
        if (!present.add(page)) return new String[] {"none", "entry exists"};
        if (swapped.remove(page)) return new String[] {"major", "read from swap"};
        if (region.name.equals("heap")) return new String[] {"minor", "new page of zeros"};
        if (pageCache.contains(page)) return new String[] {"minor", "already in the page cache"};
        int start = page - page % 4;
        for (int p = start; p < start + 4; p++) pageCache.add(p);   // the neighbours come along
        return new String[] {"major", "read from disk"};
    }

    static void touch(int page, boolean write) {
        String[] d = decide(page, write);
        count.merge(d[0], 1, Integer::sum);
        System.out.printf("%s %d: %s, %s%n", write ? "write" : "read", page, d[0], d[1]);
    }

    public static void main(String[] args) {
        for (String k : List.of("none", "minor", "major", "SIGSEGV")) count.put(k, 0);
        touch(100, true);
        touch(100, true);
        touch(201, false);
        touch(202, false);
        touch(206, false);
        present.remove(100);                                        // memory was short
        swapped.add(100);
        touch(100, false);
        touch(200, true);
        touch(300, false);
        StringJoiner line = new StringJoiner(" ");
        count.forEach((k, n) -> line.add(k + "=" + n));
        System.out.println(line);
    }
}
```

```cpp
#include <iostream>
#include <set>
#include <string>
#include <vector>

enum Kind { NONE, MINOR, MAJOR, SEGV };
const std::string NAMES[] = {"none", "minor", "major", "SIGSEGV"};
struct Region { bool heap; int first, end; bool may_write; };
struct Result { Kind kind; std::string why; };

const std::vector<Region> regions{{true, 100, 104, true}, {false, 200, 208, false}};
std::set<int> present, page_cache, swapped;
int counts[4];

Result decide(int page, bool write) {
    const Region* region = nullptr;
    for (auto& r : regions) if (r.first <= page && page < r.end) region = &r;
    if (!region) return {SEGV, "no region"};
    if (write && !region->may_write) return {SEGV, "read-only"};
    if (!present.insert(page).second) return {NONE, "entry exists"};
    if (swapped.erase(page)) return {MAJOR, "read from swap"};
    if (region->heap) return {MINOR, "new page of zeros"};
    if (page_cache.contains(page)) return {MINOR, "already in the page cache"};
    int start = page - page % 4;
    for (int p = start; p < start + 4; p++) page_cache.insert(p);   // the neighbours come along
    return {MAJOR, "read from disk"};
}

void touch(int page, bool write = false) {
    auto [kind, why] = decide(page, write);
    counts[kind]++;
    std::cout << (write ? "write " : "read ") << page << ": " << NAMES[kind] << ", " << why << "\n";
}

int main() {
    touch(100, true);
    touch(100, true);
    touch(201);
    touch(202);
    touch(206);
    present.erase(100);                                             // memory was short
    swapped.insert(100);
    touch(100);
    touch(200, true);
    touch(300);
    for (int k = NONE; k <= SEGV; k++) std::cout << (k ? " " : "") << NAMES[k] << "=" << counts[k];
    std::cout << "\n";
}
```

```go
package main

import "fmt"

type region struct {
	name       string
	first, end int
	mayWrite   bool
}

var regions = []region{{"heap", 100, 104, true}, {"file", 200, 208, false}}
var present, pageCache, swapped = map[int]bool{}, map[int]bool{}, map[int]bool{}
var count = map[string]int{}

func decide(page int, write bool) (kind, why string) {
	var r *region
	for i := range regions {
		if regions[i].first <= page && page < regions[i].end {
			r = &regions[i]
		}
	}
	switch {
	case r == nil:
		return "SIGSEGV", "no region"
	case write && !r.mayWrite:
		return "SIGSEGV", "read-only"
	case present[page]:
		return "none", "entry exists"
	}
	present[page] = true // now the instruction can run again
	switch {
	case swapped[page]:
		delete(swapped, page)
		return "major", "read from swap"
	case r.name == "heap":
		return "minor", "new page of zeros"
	case pageCache[page]:
		return "minor", "already in the page cache"
	}
	start := page - page%4
	for p := start; p < start+4; p++ {
		pageCache[p] = true // the neighbours come along
	}
	return "major", "read from disk"
}

func touch(verb string, page int) {
	kind, why := decide(page, verb == "write")
	count[kind]++
	fmt.Printf("%s %d: %s, %s\n", verb, page, kind, why)
}

func main() {
	touch("write", 100)
	touch("write", 100)
	touch("read", 201)
	touch("read", 202)
	touch("read", 206)
	delete(present, 100) // memory was short
	swapped[100] = true
	touch("read", 100)
	touch("write", 200)
	touch("read", 300)
	fmt.Printf("none=%d minor=%d major=%d SIGSEGV=%d\n",
		count["none"], count["minor"], count["major"], count["SIGSEGV"])
}
```

```js
const regions = [
  { name: 'heap', first: 100, end: 104, mayWrite: true },
  { name: 'file', first: 200, end: 208, mayWrite: false },
];
const present = new Set(), pageCache = new Set(), swapped = new Set();
const count = { none: 0, minor: 0, major: 0, SIGSEGV: 0 };

function decide(page, write) {
  const region = regions.find(r => r.first <= page && page < r.end);
  if (!region) return ['SIGSEGV', 'no region'];
  if (write && !region.mayWrite) return ['SIGSEGV', 'read-only'];
  if (present.has(page)) return ['none', 'entry exists'];
  present.add(page);                       // now the instruction can run again
  if (swapped.delete(page)) return ['major', 'read from swap'];
  if (region.name === 'heap') return ['minor', 'new page of zeros'];
  if (pageCache.has(page)) return ['minor', 'already in the page cache'];
  const start = page - page % 4;
  for (let p = start; p < start + 4; p++) pageCache.add(p); // the neighbours come along
  return ['major', 'read from disk'];
}

function touch(page, write = false) {
  const [kind, why] = decide(page, write);
  count[kind]++;
  console.log(`${write ? 'write' : 'read'} ${page}: ${kind}, ${why}`);
}

touch(100, true);
touch(100, true);
touch(201);
touch(202);
touch(206);
present.delete(100);                       // memory was short
swapped.add(100);
touch(100);
touch(200, true);
touch(300);
console.log(Object.entries(count).map(([k, n]) => `${k}=${n}`).join(' '));
```

```output
write 100: minor, new page of zeros
write 100: none, entry exists
read 201: major, read from disk
read 202: minor, already in the page cache
read 206: major, read from disk
read 100: major, read from swap
write 200: SIGSEGV, read-only
read 300: SIGSEGV, no region
none=1 minor=2 major=3 SIGSEGV=2
```

**What differs between the languages.** A bad pointer in C++ usually gives SIGSEGV and ends the program. If it happens to point into a valid region, there is no fault, and the program goes on with wrong data. Go turns the fault of a nil pointer into a panic. The JVM on Linux goes further: it often leaves out the null check, lets the fault happen, and turns the signal into a `NullPointerException`. In JavaScript and pure Python you cannot create a bad address yourself.

## What goes wrong
- **The first requests are slow.** After a start, heap and files are not mapped yet. Send some typical requests before the health check says "ready". For Java, `-XX:+AlwaysPreTouch` touches the initial heap at the start. Set `-Xms` equal to `-Xmx`, so that this is the whole heap.
- **A mapped file blocks an event loop.** Reading a variable looks harmless, but with a memory-mapped file it can wait for the disk. An [[event-loop]] then stops for all users. Do such reads in other threads.
- **A cut file kills the reader.** One process maps a file and another one makes it shorter. A read of a page that lies completely behind the new end gives the signal SIGBUS, not a normal error. Write a new file and rename it.
- **malloc succeeds, the program dies later.** Linux may promise more memory than it has. The shortage appears at a page fault, and there is no return value to check. The [[oom-killer]] ends a process.

| You see | Meaning |
|---|---|
| Many minor faults | New memory is touched, or an allocator gives memory back and takes it again |
| Many major faults | Files are read for the first time, or RAM is short |
| Major faults together with `si` in `vmstat` | Active data lives in swap |

## One level deeper
**Fault-around.** One fault per 4 KiB would be slow for files. On a read fault in a mapped file, Linux also maps neighbour pages that are already in the page cache, 64 KiB by default. So 16 pages can cost one fault.

**Reading and writing new memory differ.** If a program only **reads** new anonymous memory, Linux can map one shared page full of zeros. The first write then causes a second fault, which provides a real page. A benchmark that only reads a fresh array may therefore measure one single page of RAM.

**Threads can disturb each other.** A fault needs the region list, and `mmap` changes it. For a long time, one lock per process protected both. Since Linux 6.4, faults in anonymous memory can lock only their own region. Later versions do this for more kinds of faults.

**How to measure.** `ps -o min_flt,maj_flt -p PID` shows the totals of a process. `/usr/bin/time -v command` prints both numbers for one run. `perf trace -F all` shows each fault with its address.

**How to avoid them.** `MAP_POPULATE` fills a mapping at the start. `mlock` keeps pages in RAM, which is useful for keys and for real-time code. With huge pages of 2 MiB, one fault covers 512 small pages.

## Check yourself
? Is a page fault an error?
! Usually not. It is the way in which the kernel gives memory on demand. Only a fault for an address that is not allowed becomes a segmentation fault.

? What is the difference between a minor and a major fault?
! A minor fault needs no disk: the kernel takes a free frame or finds the page in RAM. A major fault waits for a read from the disk or from swap. The difference is a factor of about 100 or more.

? A machine has 8 GB of RAM, and 2 GB are free. A program calls `malloc` for 6 GB, and it succeeds. Why?
! The call only reserves addresses. Frames are taken at the first touch of each page. If the program really touches more than the kernel can free, the kernel ends a process. With strict overcommit settings, `malloc` can also fail at once.

? A database is fast all day. After each reboot it is slow for ten minutes, and CPU use is low. What happens?
! The page cache is empty, so reads and mapped pages cause major faults and wait for the disk. Low CPU use fits, because the threads sleep. Check `maj_flt` and the reads per second in `iostat`. Load the important files before you send traffic.
