short: Each process uses its own private addresses. The processor translates them to places in RAM with a page table, and keeps recent translations in a small cache, the TLB.
lessons: cpu-memory/10, linux/11, cpu-memory/11, cpu-memory/18
---
## In plain words
In a hotel, every guest group gets its own little floor plan with rooms 1, 2, 3 and so on. The reception has a list for each group: "your room 2 is really room 417". Nobody can enter a room that is not on the list of the group. The porter remembers the last few answers, so he does not ask the reception each time.

**Virtual memory** gives each process its own set of addresses. Hardware in the processor translates each one to a real place in RAM. The list is the **page table**. The memory of the porter is the **TLB**, the translation lookaside buffer.

## Why it exists
Imagine programs that use real RAM addresses directly. Three things go wrong:

- **No protection.** A wrong pointer in one program overwrites the data of another program, or of the kernel.
- **No free choice of place.** Two programs that both expect their data at address 4,000 cannot run together.
- **Holes.** After many starts and ends, 2 GB may be free, but in small pieces. A program that needs 1 GB in one piece cannot start.

A translation step solves all three. The process sees one large, continuous range. Behind it, the pieces can lie anywhere in RAM, on disk, or nowhere yet. And what is not in the table cannot be reached.

## How it works
Memory is cut into blocks of 4 KiB on x86-64. A block of virtual addresses is a **page**. A block of RAM is a **frame**. The translation changes only the page number. The position inside the block, the **offset**, stays the same.

An address on x86-64 normally uses 48 bits:

```fields
Level 4:9, Level 3:9, Level 2:9, Level 1:9, Offset:12
```

Some newer server processors can add a fifth level and use 57 bits.

### The table is a tree
One flat table for 2^36 pages with 8 bytes each would need 512 GiB per process. So the table is a tree with four levels. Each node is a page of 4 KiB with 512 entries. An empty branch costs nothing, because it does not exist.

```graph
node Address 0 0 user
node TLB 1 0
node Page walker 2 0
node Page table 3 0 store
node Frame in RAM 1 1 store
node Kernel 3 1
Address -> TLB: page number
TLB -> Frame in RAM: hit
TLB -> Page walker: miss
Page walker -> Page table: up to 4 reads
Page table -> Kernel: no entry
```

### One memory access
1. The core cuts the address into page number and offset.
2. It looks for the page number in the TLB. On a **hit**, the frame number and the access rights are there at once.
3. On a **miss**, a circuit called the **page walker** reads the tree from level 4 down to level 1. This needs up to four memory reads. The result goes into the TLB. The kernel is not involved.
4. The core checks the rights in the entry: may this process read, write or execute here?
5. If the entry is missing or the right is missing, the core stops the instruction and calls the kernel. This is a [[page-fault]].

Every load and every store goes this way. Without the TLB, one read of data could need five reads of memory. Where each read ends, in a cache or in slow DRAM, depends on the [[memory-hierarchy]].

## Worked example
Translate the address `0x5A10C3F27A68` by hand. One hex digit is 4 bits, so the last 3 digits are the 12 bits of the offset. The other 9 digits are the page number. Write them in binary and cut them into groups of 9.

`0101 1010 0001 0000 1100 0011 1111 0010 0111` becomes:

| Part | Bits | Value |
|---|---|---|
| Level 4 | 010110100 | 180 |
| Level 3 | 001000011 | 67 |
| Level 2 | 000011111 | 31 |
| Level 1 | 100100111 | 295 |
| Offset | `0xA68` | 2,664 |

If entry 295 of the last table says "frame 7", the real address is 7 × 4,096 + 2,664 = 31,336.

Now the size of the tree. A process uses 1 GiB in one aligned piece. That is 262,144 pages with 8 bytes each, so 2 MiB of level 1 tables. One such table covers 512 × 4 KiB = 2 MiB, so there are 512 of them. Above them we need one table on each of the three upper levels. The total is 515 pages, about 2 MiB, or 0.2% of the memory.

## In code
This is a **simulation** of the walk. The tree is built only where pages are mapped. The TLB has room for two entries and removes the older one. The last address was never mapped. The seven tables at the end are the root and three more for each of the two regions.

```python
tables = [{}]                               # table 0 is the root (level 4)
tlb = {}                                    # page number -> frame, oldest first

def indexes(page):
    return [page >> shift & 511 for shift in (27, 18, 9, 0)]

def map_page(address, frame):
    *upper, last = indexes(address >> 12)
    t = 0
    for i in upper:
        if i not in tables[t]:
            tables.append({})               # a branch exists only if somebody needs it
            tables[t][i] = len(tables) - 1
        t = tables[t][i]
    tables[t][last] = frame

def access(address):
    page, offset = address >> 12, address & 4095
    how = "TLB hit"
    if page not in tlb:
        value = 0
        for i in indexes(page):             # four dependent reads
            value = tables[value].get(i)
            if value is None:
                print(f"{address:x}: page fault")
                return
        if len(tlb) == 2:
            del tlb[next(iter(tlb))]
        tlb[page], how = value, "walk"
    print(f"{address:x}: {how}, frame {tlb[page]}, offset {offset}")

map_page(0x5A10C3F27000, 7)
map_page(0x5A10C3F28000, 3)
map_page(0x7FFD4E201000, 9)                 # the stack, far away
print("indexes:", *indexes(0x5A10C3F27A68 >> 12))
for a in (0x5A10C3F27A68, 0x5A10C3F27A70, 0x5A10C3F28010,
          0x7FFD4E2019C0, 0x5A10C3F27A68, 0x5A10C3F29000):
    access(a)
print("tables:", len(tables))
```

```java
import java.util.*;

public class Main {
    static final List<Map<Integer, Integer>> tables = new ArrayList<>(List.of(new HashMap<>()));
    static final Map<Long, Integer> tlb = new LinkedHashMap<>() {   // oldest first
        @Override protected boolean removeEldestEntry(Map.Entry<Long, Integer> e) {
            return size() > 2;
        }
    };

    static int[] indexes(long page) {
        return new int[] {(int) (page >> 27 & 511), (int) (page >> 18 & 511),
                          (int) (page >> 9 & 511), (int) (page & 511)};
    }

    static void mapPage(long address, int frame) {
        int[] ix = indexes(address >> 12);
        int t = 0;
        for (int level = 0; level < 3; level++) {
            Integer next = tables.get(t).get(ix[level]);
            if (next == null) {                     // a branch exists only if somebody needs it
                next = tables.size();
                tables.add(new HashMap<>());
                tables.get(t).put(ix[level], next);
            }
            t = next;
        }
        tables.get(t).put(ix[3], frame);
    }

    static void access(long address) {
        long page = address >> 12;
        Integer frame = tlb.get(page);
        String how = frame == null ? "walk" : "TLB hit";
        if (frame == null) {
            frame = 0;
            for (int i : indexes(page)) {           // four dependent reads
                frame = tables.get(frame).get(i);
                if (frame == null) {
                    System.out.printf("%x: page fault%n", address);
                    return;
                }
            }
            tlb.put(page, frame);
        }
        System.out.printf("%x: %s, frame %d, offset %d%n", address, how, frame, address & 4095);
    }

    public static void main(String[] args) {
        mapPage(0x5A10C3F27000L, 7);
        mapPage(0x5A10C3F28000L, 3);
        mapPage(0x7FFD4E201000L, 9);                // the stack, far away
        int[] x = indexes(0x5A10C3F27A68L >> 12);
        System.out.printf("indexes: %d %d %d %d%n", x[0], x[1], x[2], x[3]);
        for (long a : new long[] {0x5A10C3F27A68L, 0x5A10C3F27A70L, 0x5A10C3F28010L,
                                  0x7FFD4E2019C0L, 0x5A10C3F27A68L, 0x5A10C3F29000L}) access(a);
        System.out.println("tables: " + tables.size());
    }
}
```

```cpp
#include <array>
#include <cstdint>
#include <iostream>
#include <map>
#include <vector>

std::vector<std::map<int, int>> tables(1);      // table 0 is the root (level 4)
std::map<uint64_t, int> tlb;                    // page number -> frame
std::vector<uint64_t> loaded;                   // pages in the TLB, oldest first

std::array<int, 4> indexes(uint64_t page) {
    return {int(page >> 27 & 511), int(page >> 18 & 511), int(page >> 9 & 511), int(page & 511)};
}

void map_page(uint64_t address, int frame) {
    auto ix = indexes(address >> 12);
    int t = 0;
    for (int level = 0; level < 3; level++) {
        if (!tables[t].contains(ix[level])) {   // a branch exists only if somebody needs it
            tables[t][ix[level]] = int(tables.size());
            tables.emplace_back();
        }
        t = tables[t][ix[level]];
    }
    tables[t][ix[3]] = frame;
}

void access(uint64_t address) {
    uint64_t page = address >> 12;
    std::cout << std::hex << address << std::dec << ": ";
    const char* how = "TLB hit";
    if (!tlb.contains(page)) {
        int value = 0;
        for (int i : indexes(page)) {           // four dependent reads
            auto entry = tables[value].find(i);
            if (entry == tables[value].end()) { std::cout << "page fault\n"; return; }
            value = entry->second;
        }
        if (tlb.size() == 2) {
            tlb.erase(loaded.front());
            loaded.erase(loaded.begin());
        }
        tlb[page] = value;
        loaded.push_back(page);
        how = "walk";
    }
    std::cout << how << ", frame " << tlb[page] << ", offset " << (address & 4095) << "\n";
}

int main() {
    map_page(0x5A10C3F27000, 7);
    map_page(0x5A10C3F28000, 3);
    map_page(0x7FFD4E201000, 9);                // the stack, far away
    std::cout << "indexes:";
    for (int i : indexes(0x5A10C3F27A68 >> 12)) std::cout << " " << i;
    std::cout << "\n";
    for (uint64_t a : {0x5A10C3F27A68, 0x5A10C3F27A70, 0x5A10C3F28010,
                       0x7FFD4E2019C0, 0x5A10C3F27A68, 0x5A10C3F29000}) access(a);
    std::cout << "tables: " << tables.size() << "\n";
}
```

```go
package main

import "fmt"

var tables = []map[int]int{{}} // table 0 is the root (level 4)
var tlb = map[uint64]int{}     // page number -> frame
var loaded []uint64            // pages in the TLB, oldest first

func indexes(page uint64) [4]int {
	return [4]int{int(page >> 27 & 511), int(page >> 18 & 511),
		int(page >> 9 & 511), int(page & 511)}
}

func mapPage(address uint64, frame int) {
	ix := indexes(address >> 12)
	t := 0
	for _, i := range ix[:3] {
		if _, ok := tables[t][i]; !ok { // a branch exists only if somebody needs it
			tables = append(tables, map[int]int{})
			tables[t][i] = len(tables) - 1
		}
		t = tables[t][i]
	}
	tables[t][ix[3]] = frame
}

func access(address uint64) {
	page, how := address>>12, "TLB hit"
	frame, hit := tlb[page]
	if !hit {
		for _, i := range indexes(page) { // four dependent reads
			next, ok := tables[frame][i]
			if !ok {
				fmt.Printf("%x: page fault\n", address)
				return
			}
			frame = next
		}
		if len(tlb) == 2 {
			delete(tlb, loaded[0])
			loaded = loaded[1:]
		}
		tlb[page], how = frame, "walk"
		loaded = append(loaded, page)
	}
	fmt.Printf("%x: %s, frame %d, offset %d\n", address, how, frame, address&4095)
}

func main() {
	mapPage(0x5A10C3F27000, 7)
	mapPage(0x5A10C3F28000, 3)
	mapPage(0x7FFD4E201000, 9) // the stack, far away
	x := indexes(0x5A10C3F27A68 >> 12)
	fmt.Println("indexes:", x[0], x[1], x[2], x[3])
	for _, a := range []uint64{0x5A10C3F27A68, 0x5A10C3F27A70, 0x5A10C3F28010,
		0x7FFD4E2019C0, 0x5A10C3F27A68, 0x5A10C3F29000} {
		access(a)
	}
	fmt.Println("tables:", len(tables))
}
```

```js
const tables = [new Map()];                 // table 0 is the root (level 4)
const tlb = new Map();                      // page number -> frame, oldest first

// >> and & cut numbers to 32 bits in JavaScript, so we divide
const pageOf = address => Math.floor(address / 4096);
const indexes = page => [27, 18, 9, 0].map(s => Math.floor(page / 2 ** s) % 512);

function mapPage(address, frame) {
  const ix = indexes(pageOf(address)), last = ix.pop();
  let t = 0;
  for (const i of ix) {
    if (!tables[t].has(i)) {                // a branch exists only if somebody needs it
      tables.push(new Map());
      tables[t].set(i, tables.length - 1);
    }
    t = tables[t].get(i);
  }
  tables[t].set(last, frame);
}

function access(address) {
  const page = pageOf(address), name = address.toString(16);
  let frame = tlb.get(page), how = 'TLB hit';
  if (frame === undefined) {
    frame = 0;
    how = 'walk';
    for (const i of indexes(page)) {        // four dependent reads
      frame = tables[frame].get(i);
      if (frame === undefined) return console.log(`${name}: page fault`);
    }
    if (tlb.size === 2) tlb.delete(tlb.keys().next().value);
    tlb.set(page, frame);
  }
  console.log(`${name}: ${how}, frame ${frame}, offset ${address % 4096}`);
}

mapPage(0x5A10C3F27000, 7);
mapPage(0x5A10C3F28000, 3);
mapPage(0x7FFD4E201000, 9);                 // the stack, far away
console.log('indexes:', ...indexes(pageOf(0x5A10C3F27A68)));
[0x5A10C3F27A68, 0x5A10C3F27A70, 0x5A10C3F28010,
  0x7FFD4E2019C0, 0x5A10C3F27A68, 0x5A10C3F29000].forEach(access);
console.log('tables:', tables.length);
```

```output
indexes: 180 67 31 295
5a10c3f27a68: walk, frame 7, offset 2664
5a10c3f27a70: TLB hit, frame 7, offset 2672
5a10c3f28010: walk, frame 3, offset 16
7ffd4e2019c0: walk, frame 9, offset 2496
5a10c3f27a68: walk, frame 7, offset 2664
5a10c3f29000: page fault
tables: 7
```

**What differs between the languages.** In JavaScript, `>>` and `&` work on 32 bits and would destroy a 48-bit address without a warning. In Java, `int` is too small as well, so the addresses need `long` and the letter `L`. When you print a pointer in C++ or Go, you see a virtual address, never the place in RAM.

## What goes wrong
- **VSZ is read as memory use.** A process shows 20 GB of virtual size, and somebody raises an alarm. Virtual size counts all reserved addresses, used or not. Look at **RSS**, the part that is in RAM.
- **"Segmentation fault" is a mystery.** It means that the program used an address with no valid mapping, or wrote to a read-only page. Look for a null pointer, a freed object or an index outside the array.
- **Too many mappings.** Linux allows 65,530 separate mapped areas per process in the kernel default (`vm.max_map_count`). Some distributions set a higher value. At the limit, `mmap` fails with "Cannot allocate memory", although RAM is free. Raise the limit.
- **Many processes, large shared memory.** Each process has its own page table. If 100 database processes each touch the same 8 GiB, each one needs 16 MiB of tables, so 1.6 GB together. Use huge pages and fewer connections.

## One level deeper
**TLB reach.** This is the amount of memory that the TLB can translate without a walk: entries × page size. With 1,536 entries and pages of 4 KiB, the reach is 6 MiB. A hash table of 10 GiB with random access misses nearly always. With **huge pages** of 2 MiB, the same entries cover 3 GiB, and the walk has one level less. This is why databases and large JVMs use them.

**Not everything is 4 KiB.** macOS on Apple M chips uses pages of 16 KiB. Linux on ARM can be built with 4, 16 or 64 KiB. Code should ask the system for the page size.

**Changing the process.** The same virtual address means something else in the next process. Older processors had to empty the TLB at each switch. Newer ones mark each entry with a small number for the address space (PCID on x86, ASID on ARM), so old entries can stay. Threads of one process share one table. So a [[context-switch]] between them is cheaper.

**Removing a mapping is the expensive direction.** Each core has its own TLB. When one thread unmaps memory, other cores may still hold the old translation. On x86, the kernel usually interrupts these cores and waits until they have dropped it. This is a **TLB shootdown**.

**Virtual machines translate twice.** The guest translates to what it believes is RAM, and the host translates again. With four levels on both sides, one miss can need up to 24 reads. Large pages help more there than on real hardware.

## Check yourself
? Two processes both print the address `0x5A10C3F27A68` for a variable. Do they share it?
! Not because of that. Each process has its own page table, so the same number can lead to different frames. They share memory only if both tables point to the same frame, as with a shared library.

? Why is the page table a tree and not an array?
! An array for 48-bit addresses would need 512 GiB per process. A process uses only a few regions, so a tree with only the used branches is tiny. The price is up to four reads for each walk.

? What is the difference between a TLB miss and a page fault?
! On a TLB miss the translation exists in the page table. The hardware reads it in some tens of cycles. On a page fault there is no valid entry, or the right is missing. The kernel must act, which takes from under a microsecond to milliseconds.

? A service reads random entries of a 40 GiB index in RAM. The profile shows no system calls and no disk, but each read is slower than you expect. What do you check?
! The index is far larger than the TLB reach, so nearly every read needs a page walk, and the level 1 entries alone take 80 MiB. I count the misses with `perf stat -e dTLB-load-misses` and test huge pages.
