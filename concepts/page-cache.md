short: The page cache is the memory in which the operating system keeps parts of files. Reads and writes go through it, so they are fast. fsync is the call that forces written data down to the device.
lessons: storage-engines/1, storage-engines/0, linux/24
---
## In plain words
A clerk works between you and a slow archive in the basement. When you ask for a sheet, he keeps it on his desk, because you may ask again. When you hand him a changed sheet, he says "done" at once and puts it on the desk. He carries it to the basement later, together with others.

The desk is the **page cache**: free memory that the operating system uses for pages of files, usually 4 KB each. A sheet that is newer on the desk than in the basement is a **dirty page**. If the building loses power now, the change is gone. **fsync** means: "Go down now, and tell me when it is in the archive."

## Why it exists
A read from an SSD takes about 100 microseconds. A copy from memory takes about one. Most programs read the same files again and again: libraries, configuration, the hot part of a database. Without a cache, each of these reads would wait for the device.

Writes have a second problem. A device writes whole blocks, and a program often writes 50 bytes. Without a cache, 100 small log lines would mean 100 writes to the device, most of them to the same block. With the cache, the lines gather in memory, and the block is written once.

The price is a gap. `write()` returns when the data is in **memory**, not when it is on the disk. For a log of page views that is fine. For a payment it is not. So the system needs a second call that closes the gap, and that call is `fsync`.

## How it works
### Reading
1. The program makes the [[system-call]] `read`. The kernel calculates which page of the file is meant.
2. **Hit**: the page is in memory. The kernel copies it to the program.
3. **Miss**: the thread sleeps. The device delivers the page, the kernel keeps it and copies it.
4. If you read in order, the kernel loads the next pages before you ask (**readahead**).

### Writing
```seq
Program -> Page cache: write 100 bytes
Page cache --> Program: OK, the page is dirty
Program -> Page cache: fsync
Page cache -> Device: all dirty pages of this file
Page cache -> Device: empty your own cache
Device --> Page cache: done
Page cache --> Program: OK, now it survives a power cut
```

Without `fsync`, kernel threads write dirty pages back later. On Linux they do it when a page has been dirty for about 30 seconds, or when dirty pages pass 10% of the available memory (`vm.dirty_background_ratio`). At 20% (`vm.dirty_ratio`) the program that writes must wait and help.

### Where the bytes can be lost
| The newest bytes are in | Process is killed | Power is cut |
|---|---|---|
| A buffer inside the program | Lost | Lost |
| The page cache | Safe | Lost |
| The device, after `fsync` | Safe | Safe |

The middle line is important. The page cache belongs to the kernel, not to your program. `kill -9` cannot remove data that `write()` has accepted.

### When memory is needed
The cache uses memory that nobody else wants. If a program needs more, the kernel drops clean pages at once, because the disk has the same content. Dirty pages must be written first.

## Worked example
A service appends log records of 100 bytes. It writes 100 records, so 10,000 bytes. With pages of 4,096 bytes this touches three pages:

| Page | Bytes in the file | New bytes |
|---|---|---|
| 0 | 0 to 4,095 | 4,096 |
| 1 | 4,096 to 8,191 | 4,096 |
| 2 | 8,192 to 9,999 | 1,808 |

**One `fsync` at the end**: 3 pages go to the device.

**One `fsync` after each record**: each time, the page with the newest record is written again. That is 100 pages. Two records lie across a page border (bytes 4,000 to 4,099, and bytes 8,100 to 8,199), so they need two pages. Together: 102 page writes.

If one `fsync` takes 1 ms, the first way waits 1 ms and the second 100 ms. The first way can lose all 100 records in a power cut. The second can lose one. Every durable system chooses a point between these two.

## In code
A small simulation of a kernel with a page cache. It counts what reaches the device, and then it shows what survives two kinds of failure. Three records are written: one with `fsync`, one with `write` only, and one that is still in the program's own buffer.

```python
PAGE, RECORD = 4096, 100

class Kernel:
    def __init__(self):
        self.cached, self.dirty = set(), set()
        self.size = self.disk_size = 0           # file size in memory and on the device
        self.reads = self.writes = 0             # pages moved from and to the device

    def read(self, page):
        if page not in self.cached:
            self.reads += 1
            self.cached.add(page)

    def append(self, count):                     # this is write(): memory only
        for page in range(self.size // PAGE, (self.size + count - 1) // PAGE + 1):
            self.cached.add(page)
            self.dirty.add(page)
        self.size += count

    def fsync(self):
        self.writes += len(self.dirty)
        self.dirty.clear()
        self.disk_size = self.size

    def power_cut(self):
        self.cached.clear()
        self.dirty.clear()
        self.size = self.disk_size

k = Kernel()
for _ in range(5):
    k.read(0)
print("5 reads of one page:", k.reads, "device read")

for every in (100, 10, 1):
    k = Kernel()
    for i in range(1, 101):
        k.append(RECORD)
        if i % every == 0:
            k.fsync()
    print(f"100 records, fsync after every {every}: {k.writes} page writes")

k = Kernel()
k.append(RECORD)
k.fsync()                                        # record 1: on the device
k.append(RECORD)                                 # record 2: in the page cache
own_buffer = RECORD                              # record 3: the kernel has never seen it
own_buffer = 0                                   # the process is killed, its memory is gone
print("after kill:", (k.size + own_buffer) // RECORD, "of 3 records")
k.power_cut()
print("after a power cut:", k.size // RECORD, "of 3 records")
```

```java
import java.util.*;

public class Main {
    static final int PAGE = 4096, RECORD = 100;

    static class Kernel {
        final Set<Integer> cached = new HashSet<>(), dirty = new HashSet<>();
        int size, diskSize;                      // file size in memory and on the device
        int reads, writes;                       // pages moved from and to the device

        void read(int page) { if (cached.add(page)) reads++; }

        void append(int count) {                 // this is write(): memory only
            for (int p = size / PAGE; p <= (size + count - 1) / PAGE; p++) {
                cached.add(p);
                dirty.add(p);
            }
            size += count;
        }
        void fsync() { writes += dirty.size(); dirty.clear(); diskSize = size; }

        void powerCut() { cached.clear(); dirty.clear(); size = diskSize; }
    }

    public static void main(String[] args) {
        var k = new Kernel();
        for (int i = 0; i < 5; i++) k.read(0);
        System.out.println("5 reads of one page: " + k.reads + " device read");

        for (int every : new int[]{100, 10, 1}) {
            k = new Kernel();
            for (int i = 1; i <= 100; i++) {
                k.append(RECORD);
                if (i % every == 0) k.fsync();
            }
            System.out.printf("100 records, fsync after every %d: %d page writes%n",
                every, k.writes);
        }

        k = new Kernel();
        k.append(RECORD);
        k.fsync();                               // record 1: on the device
        k.append(RECORD);                        // record 2: in the page cache
        int ownBuffer = RECORD;                  // record 3: the kernel has never seen it
        ownBuffer = 0;                           // the process is killed, its memory is gone
        System.out.println("after kill: " + (k.size + ownBuffer) / RECORD + " of 3 records");
        k.powerCut();
        System.out.println("after a power cut: " + k.size / RECORD + " of 3 records");
    }
}
```

```cpp
#include <iostream>
#include <set>

constexpr int PAGE = 4096, RECORD = 100;

struct Kernel {
    std::set<int> cached, dirty;
    int size = 0, disk_size = 0;                 // file size in memory and on the device
    int reads = 0, writes = 0;                   // pages moved from and to the device

    void read(int page) { if (cached.insert(page).second) reads++; }

    void append(int count) {                     // this is write(): memory only
        for (int p = size / PAGE; p <= (size + count - 1) / PAGE; p++) {
            cached.insert(p);
            dirty.insert(p);
        }
        size += count;
    }
    void fsync() { writes += static_cast<int>(dirty.size()); dirty.clear(); disk_size = size; }

    void power_cut() { cached.clear(); dirty.clear(); size = disk_size; }
};

int main() {
    Kernel a;
    for (int i = 0; i < 5; i++) a.read(0);
    std::cout << "5 reads of one page: " << a.reads << " device read\n";

    for (int every : {100, 10, 1}) {
        Kernel k;
        for (int i = 1; i <= 100; i++) {
            k.append(RECORD);
            if (i % every == 0) k.fsync();
        }
        std::cout << "100 records, fsync after every " << every << ": " << k.writes
                  << " page writes\n";
    }

    Kernel k;
    k.append(RECORD);
    k.fsync();                                   // record 1: on the device
    k.append(RECORD);                            // record 2: in the page cache
    int own_buffer = RECORD;                     // record 3: the kernel has never seen it
    own_buffer = 0;                              // the process is killed, its memory is gone
    std::cout << "after kill: " << (k.size + own_buffer) / RECORD << " of 3 records\n";
    k.power_cut();
    std::cout << "after a power cut: " << k.size / RECORD << " of 3 records\n";
}
```

```go
package main

import "fmt"

const page, record = 4096, 100

type Kernel struct {
	cached, dirty  map[int]bool
	size, diskSize int // file size in memory and on the device
	reads, writes  int // pages moved from and to the device
}

func boot() *Kernel { return &Kernel{cached: map[int]bool{}, dirty: map[int]bool{}} }

func (k *Kernel) Read(p int) {
	if !k.cached[p] {
		k.reads++
		k.cached[p] = true
	}
}
func (k *Kernel) Append(count int) { // this is write(): memory only
	for p := k.size / page; p <= (k.size+count-1)/page; p++ {
		k.cached[p], k.dirty[p] = true, true
	}
	k.size += count
}
func (k *Kernel) Fsync()    { k.writes += len(k.dirty); clear(k.dirty); k.diskSize = k.size }
func (k *Kernel) PowerCut() { clear(k.cached); clear(k.dirty); k.size = k.diskSize }

func main() {
	k := boot()
	for range 5 {
		k.Read(0)
	}
	fmt.Println("5 reads of one page:", k.reads, "device read")
	for _, every := range []int{100, 10, 1} {
		k = boot()
		for i := 1; i <= 100; i++ {
			k.Append(record)
			if i%every == 0 {
				k.Fsync()
			}
		}
		fmt.Printf("100 records, fsync after every %d: %d page writes\n", every, k.writes)
	}
	k = boot()
	k.Append(record)
	k.Fsync()           // record 1: on the device
	k.Append(record)    // record 2: in the page cache
	ownBuffer := record // record 3: the kernel has never seen it
	ownBuffer = 0       // the process is killed, its memory is gone
	fmt.Println("after kill:", (k.size+ownBuffer)/record, "of 3 records")
	k.PowerCut()
	fmt.Println("after a power cut:", k.size/record, "of 3 records")
}
```

```js
const PAGE = 4096, RECORD = 100;

class Kernel {
  cached = new Set(); dirty = new Set();
  size = 0; diskSize = 0;                        // file size in memory and on the device
  reads = 0; writes = 0;                         // pages moved from and to the device

  read(page) {
    if (!this.cached.has(page)) { this.reads++; this.cached.add(page); }
  }
  append(count) {                                // this is write(): memory only
    const last = Math.floor((this.size + count - 1) / PAGE);
    for (let p = Math.floor(this.size / PAGE); p <= last; p++) {
      this.cached.add(p);
      this.dirty.add(p);
    }
    this.size += count;
  }
  fsync() { this.writes += this.dirty.size; this.dirty.clear(); this.diskSize = this.size; }

  powerCut() { this.cached.clear(); this.dirty.clear(); this.size = this.diskSize; }
}

let k = new Kernel();
for (let i = 0; i < 5; i++) k.read(0);
console.log('5 reads of one page:', k.reads, 'device read');

for (const every of [100, 10, 1]) {
  k = new Kernel();
  for (let i = 1; i <= 100; i++) {
    k.append(RECORD);
    if (i % every === 0) k.fsync();
  }
  console.log(`100 records, fsync after every ${every}: ${k.writes} page writes`);
}

k = new Kernel();
k.append(RECORD);
k.fsync();                                       // record 1: on the device
k.append(RECORD);                                // record 2: in the page cache
let ownBuffer = RECORD;                          // record 3: the kernel has never seen it
ownBuffer = 0;                                   // the process is killed, its memory is gone
console.log('after kill:', (k.size + ownBuffer) / RECORD, 'of 3 records');
k.powerCut();
console.log('after a power cut:', k.size / RECORD, 'of 3 records');
```

```output
5 reads of one page: 1 device read
100 records, fsync after every 100: 3 page writes
100 records, fsync after every 10: 12 page writes
100 records, fsync after every 1: 102 page writes
after kill: 2 of 3 records
after a power cut: 1 of 3 records
```

**What differs between the languages.** The real call is `f.flush()` plus `os.fsync(f.fileno())` in Python, `FileChannel.force(true)` in Java, `File.Sync()` in Go and `fs.fsyncSync(fd)` in Node. Standard C++ has no such call: `std::flush` only moves the data into the page cache, and you need `fsync` or, on Windows, `FlushFileBuffers`. In every language, "flush" and "sync" are two different steps.

## What goes wrong
- **"The write succeeded, but the file is empty."** The machine lost power before the pages were written back. For important files: write to a temporary file, `fsync` it, rename it, then `fsync` the directory.
- **`fsync` after every small record.** At 1 ms each, one thread can never pass 1,000 records per second. Let many records share one `fsync`. That is how the [[wal]] of a database works.
- **"Linux has eaten my memory."** `free` shows little memory under "free" and much under "buff/cache". That is normal. Look at the column "available".
- **Sudden pauses during a big copy.** Writing is fast until too many pages are dirty. Then writers wait for the disk. Set `vm.dirty_background_bytes` to a small value such as 64 MB (it replaces the ratio), so that the writing starts earlier and in smaller portions.

## One level deeper
**A failed fsync must not be repeated.** On Linux, after a write error the kernel may mark the page as clean. A second `fsync` can then return success, although the data never arrived. PostgreSQL therefore stops with a PANIC and recovers from its log.

**fsync is not the same everywhere.** On macOS, plain `fsync` does not make the drive empty its own cache. The stronger call is `fcntl` with `F_FULLFSYNC`. Go's `File.Sync` uses it there.

**A small write can cause a read.** The cache holds whole pages. If you change 100 bytes in the middle of a page that is not in memory, the kernel must first load the other 3,996 bytes from the device. An append to a new page does not need this.

**Going around the cache.** With `O_DIRECT` a program moves data directly between its own memory and the device. Databases with a large [[buffer-pool]] use this to avoid keeping pages twice. `O_DIRECT` alone does not make data durable, because the drive has a cache too.

**mmap uses the same pages.** A mapped file appears as memory, and the first access to a page is a [[page-fault]]. Two processes that map the same library share one copy in the page cache. This is also why a second start of a program is faster than the first.

**Containers.** The page cache that a container fills counts towards its memory limit. The kernel drops clean pages before it kills anything, so high usage alone is no alarm. But a limit that leaves no room for the cache makes file reads slow.

## Check yourself
? A program calls write() and is killed one millisecond later. Is the data lost?
! No. The data is in the page cache, which belongs to the kernel. The kernel will write it back. Only a crash of the machine or a power cut in the next seconds can lose it.

? What does fsync do that flush does not?
! Flush moves data from a buffer inside the program into the page cache. fsync sends the dirty pages of the file from the page cache to the device, and waits until the device reports them as stored.

? The first run of a report takes 40 seconds, and each further run takes 3. Nothing in the program caches anything. Why?
! The first run read the files from the disk and filled the page cache. The later runs found the pages in memory. To measure the slow case again, you must empty the cache or use new data.

? A server writes 200 MB/s, and its disk can store 100 MB/s. What will you see?
! For a while everything looks fast, because memory takes the difference. Dirty pages grow by 100 MB per second. When they reach the limit, the writers are stopped, and write latency jumps. The cache hides peaks, but it cannot fix a disk that is too slow on average.
