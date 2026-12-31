short: Sequential I/O reads or writes neighbouring blocks in one go. Random I/O jumps to a new place for each small block. The same bytes can cost hundreds of times more when they are scattered.
lessons: storage-engines/0, storage-engines/16, system-design/21
---
## In plain words
You need 100 pages of text. If they are 100 pages of one book, you fetch the book once and read on. If they are single pages in 100 different books, you walk to the shelf 100 times. The reading takes the same time. The walking does not.

A storage device works in the same way. Each request has a fixed price for getting to the data, and then a small price per byte. **Sequential I/O** reads or writes blocks that lie next to each other, so many bytes share one fixed price. **Random I/O** touches small blocks at scattered places, so each block pays the fixed price again.

## Why it exists
"How fast is this disk?" has no single answer. A hard disk that reads 200 MB/s in order reads about 0.3 MB/s in random blocks of 4 KB. It is the same hardware. Only the order of the requests changed.

A lookup that takes 5 ms in a test is repeated 100,000 times in a report, and the report needs eight minutes.

Two different numbers describe a device, and you need both:

- **IOPS**: input/output operations per second. It limits many small requests.
- **Throughput**: megabytes per second. It limits few large requests.

Most storage designs try to turn random work into sequential work. A log appends. A [[b-tree|B+ tree]] packs hundreds of keys into one block. An [[lsm-tree|LSM tree]] collects random writes in memory and writes them out as one sorted file.

## How it works
The price of one request has two parts:

```
time = fixed price + bytes / throughput
```

### Hard disk (HDD)
The fixed price is mechanical. An arm moves to the right track (the **seek**, about 8 ms on average). Then the disk waits until the block turns under the head: about 4.2 ms on average at 7,200 turns per minute. Then 4 KB pass by in only 0.02 ms.

```bars
log
Seek: 8000 microseconds
Wait for the rotation: 4200 microseconds
Transfer of 4 KB: 20 microseconds
```

If the next block follows directly, the first two lines vanish.

### SSD
An SSD has no arm. The fixed price is the way through the operating system, the controller and the flash chip: about 100 microseconds for a random read. That is about 120 times better than the hard disk, but it is not zero.

An SSD also has many chips that work in parallel. If a program sends 32 requests at the same time, they overlap. The number of requests in progress is the **queue depth**.

```timeline
unit us
One at a time: 0-100 block A; 100-200 block B; 200-300 block C
Chip 1: 0-100 block A
Chip 2: 0-100 block B
Chip 3: 0-100 block C
```

So on an SSD, random reads are slow mainly when each one must **wait for the one before**. Following pointers is such a case: you do not know the next address until the current block has arrived.

### Who turns small requests into large ones?
1. The operating system sees that you read in order and loads the next blocks early. This is **readahead**. On Linux the usual limit is 128 KB per device (`read_ahead_kb`).
2. Written data waits in the [[page-cache]], so that neighbours can go to the device together.
3. The program can help: use large buffers, sort the addresses before reading, or append in place of overwriting.

## Worked example
A table has 10 GB in pages of 8 KB, so about 1.22 million pages. A query needs some rows, and each lies on a different page. Should the database read these pages one by one through an index, or read the whole table?

| | HDD | SSD, one at a time | SSD, 32 at a time |
|---|---|---|---|
| Throughput in order | 200 MB/s | 3,000 MB/s | 3,000 MB/s |
| Time for the whole table | 50 s | 3.33 s | 3.33 s |
| Time per random page | 12.2 ms | 0.1 ms | 0.1 ms / 32 |
| Pages in the time of a full scan | 4,100 | 33,300 | 1,070,000 |
| Share of the table | 0.3% | 2.7% | 87% |

Read the last line like this: on a hard disk, a query that needs more than 0.3% of the pages is faster with a full scan. On an SSD with one request at a time, the limit is about 3%. With a deep queue, random access is nearly as good as a scan.

This explains a common surprise. The index exists, the query wants 10% of the rows, and the [[query-planner]] still reads the whole table. It is often right.

## In code
This is a simulation with a simple cost model, not a measurement. A program needs 1,000 blocks of 4 KB from a file of 100,000 blocks. The seek takes 2 ms plus a part that grows with the distance. All times are whole microseconds, so the transfer of 4 KB from the SSD is rounded to 1.

```python
BLOCKS = 100_000

def hdd(order):
    time, head = 0, 0
    for block in order:
        if block != head:                                    # the arm moves, then the disk turns
            time += 2000 + 18000 * abs(block - head) // BLOCKS + 4200
        time += 20                                           # 4 KB at 200 MB/s
        head = block + 1
    return time

def ssd(requests, depth, blocks):
    rounds = (requests + depth - 1) // depth                 # requests of one round overlap
    return rounds * 100 + blocks                             # each 4 KB block: about 1 us

x, scattered = 7, []
for _ in range(1000):
    x = x * 48271 % 2147483647                               # the same numbers in every language
    scattered.append(x % BLOCKS)

print("HDD, random order:", hdd(scattered), "us")
print("HDD, sorted first:", hdd(sorted(scattered)), "us")
print("HDD, neighbours:", hdd(range(5000, 6000)), "us")
print("SSD, random, queue depth 1:", ssd(1000, 1, 1000), "us")
print("SSD, random, queue depth 32:", ssd(1000, 32, 1000), "us")
print("SSD, neighbours, 1 MB requests:", ssd(4, 1, 1000), "us")
```

```java
import java.util.stream.IntStream;

public class Main {
    static final int BLOCKS = 100_000;

    static long hdd(int[] order) {
        long time = 0, head = 0;
        for (int block : order) {
            if (block != head)                               // the arm moves, then the disk turns
                time += 2000 + 18000 * Math.abs(block - head) / BLOCKS + 4200;
            time += 20;                                      // 4 KB at 200 MB/s
            head = block + 1;
        }
        return time;
    }

    static long ssd(int requests, int depth, int blocks) {
        int rounds = (requests + depth - 1) / depth;         // requests of one round overlap
        return rounds * 100L + blocks;                       // each 4 KB block: about 1 us
    }

    public static void main(String[] args) {
        long x = 7;
        int[] scattered = new int[1000];
        for (int i = 0; i < scattered.length; i++) {
            x = x * 48271 % 2147483647;                      // the same numbers in every language
            scattered[i] = (int) (x % BLOCKS);
        }
        int[] sorted = IntStream.of(scattered).sorted().toArray();
        System.out.println("HDD, random order: " + hdd(scattered) + " us");
        System.out.println("HDD, sorted first: " + hdd(sorted) + " us");
        System.out.println("HDD, neighbours: "
            + hdd(IntStream.range(5000, 6000).toArray()) + " us");
        System.out.println("SSD, random, queue depth 1: " + ssd(1000, 1, 1000) + " us");
        System.out.println("SSD, random, queue depth 32: " + ssd(1000, 32, 1000) + " us");
        System.out.println("SSD, neighbours, 1 MB requests: " + ssd(4, 1, 1000) + " us");
    }
}
```

```cpp
#include <algorithm>
#include <cstdlib>
#include <iostream>
#include <numeric>
#include <vector>

constexpr long long BLOCKS = 100'000;

long long hdd(const std::vector<long long>& order) {
    long long time = 0, head = 0;
    for (long long block : order) {
        if (block != head)                                   // the arm moves, then the disk turns
            time += 2000 + 18000 * std::llabs(block - head) / BLOCKS + 4200;
        time += 20;                                          // 4 KB at 200 MB/s
        head = block + 1;
    }
    return time;
}

long long ssd(int requests, int depth, int blocks) {
    int rounds = (requests + depth - 1) / depth;             // requests of one round overlap
    return rounds * 100LL + blocks;                          // each 4 KB block: about 1 us
}

int main() {
    long long x = 7;
    std::vector<long long> scattered(1000), neighbours(1000);
    for (auto& block : scattered) {
        x = x * 48271 % 2147483647;                          // the same numbers in every language
        block = x % BLOCKS;
    }
    std::iota(neighbours.begin(), neighbours.end(), 5000);
    std::cout << "HDD, random order: " << hdd(scattered) << " us\n";
    std::sort(scattered.begin(), scattered.end());
    std::cout << "HDD, sorted first: " << hdd(scattered) << " us\n"
              << "HDD, neighbours: " << hdd(neighbours) << " us\n"
              << "SSD, random, queue depth 1: " << ssd(1000, 1, 1000) << " us\n"
              << "SSD, random, queue depth 32: " << ssd(1000, 32, 1000) << " us\n"
              << "SSD, neighbours, 1 MB requests: " << ssd(4, 1, 1000) << " us\n";
}
```

```go
package main

import (
	"fmt"
	"slices"
)

const blocks = 100_000

func hdd(order []int) int {
	time, head := 0, 0
	for _, block := range order {
		if block != head { // the arm moves, then the disk turns
			distance := max(block-head, head-block)
			time += 2000 + 18000*distance/blocks + 4200
		}
		time += 20 // 4 KB at 200 MB/s
		head = block + 1
	}
	return time
}

func ssd(requests, depth, count int) int {
	rounds := (requests + depth - 1) / depth // requests of one round overlap
	return rounds*100 + count                // each 4 KB block: about 1 us
}

func main() {
	x := 7
	var scattered, neighbours []int
	for i := range 1000 {
		x = x * 48271 % 2147483647 // the same numbers in every language
		scattered = append(scattered, x%blocks)
		neighbours = append(neighbours, 5000+i)
	}
	fmt.Println("HDD, random order:", hdd(scattered), "us")
	slices.Sort(scattered)
	fmt.Println("HDD, sorted first:", hdd(scattered), "us")
	fmt.Println("HDD, neighbours:", hdd(neighbours), "us")
	fmt.Println("SSD, random, queue depth 1:", ssd(1000, 1, 1000), "us")
	fmt.Println("SSD, random, queue depth 32:", ssd(1000, 32, 1000), "us")
	fmt.Println("SSD, neighbours, 1 MB requests:", ssd(4, 1, 1000), "us")
}
```

```js
const BLOCKS = 100_000;

function hdd(order) {
  let time = 0, head = 0;
  for (const block of order) {
    if (block !== head) {                                    // the arm moves, then the disk turns
      time += 2000 + Math.floor(18000 * Math.abs(block - head) / BLOCKS) + 4200;
    }
    time += 20;                                              // 4 KB at 200 MB/s
    head = block + 1;
  }
  return time;
}

function ssd(requests, depth, blocks) {
  const rounds = Math.ceil(requests / depth);                // requests of one round overlap
  return rounds * 100 + blocks;                              // each 4 KB block: about 1 us
}

let x = 7;
const scattered = Array.from({ length: 1000 }, () => {
  x = x * 48271 % 2147483647;                                // the same numbers in every language
  return x % BLOCKS;
});
const sorted = scattered.toSorted((a, b) => a - b);
const neighbours = Array.from({ length: 1000 }, (_, i) => 5000 + i);

console.log('HDD, random order:', hdd(scattered), 'us');
console.log('HDD, sorted first:', hdd(sorted), 'us');
console.log('HDD, neighbours:', hdd(neighbours), 'us');
console.log('SSD, random, queue depth 1:', ssd(1000, 1, 1000), 'us');
console.log('SSD, random, queue depth 32:', ssd(1000, 32, 1000), 'us');
console.log('SSD, neighbours, 1 MB requests:', ssd(4, 1, 1000), 'us');
```

```output
HDD, random order: 12208585 us
HDD, sorted first: 6131940 us
HDD, neighbours: 27100 us
SSD, random, queue depth 1: 101000 us
SSD, random, queue depth 32: 4200 us
SSD, neighbours, 1 MB requests: 1400 us
```

**What differs between the languages.** For real files, look at the buffer. Python's `open`, Java's `BufferedInputStream` and Go's `bufio.Reader` collect small reads into larger ones. Java's plain `FileInputStream`, Go's `os.File` and Node's `fs.readSync` do not: reading one byte at a time costs one [[system-call]] per byte. In JavaScript, `sort` without a compare function sorts numbers as text, so block 1000 would come before block 9.

## What goes wrong
- **A benchmark that measures memory.** The test file is small, so all reads come from the page cache and the "disk" does a million IOPS. Use a file much larger than memory, or a tool such as `fio` with `direct=1`.
- **The number on the box.** An SSD is sold with 1,000,000 IOPS. That needs a deep queue. A loop that reads one block, waits and reads the next gets about 10,000.
- **The wrong limit in the cloud.** A volume has 3,000 IOPS and 125 MiB/s. With random 8 KB reads you get only 3,000 x 8 KB, about 24 MB/s. Paying for more throughput changes nothing, because the IOPS are the limit.
- **One query per row.** A loop fetches 5,000 rows by id, one after the other. At 1 ms per read on a network volume, that is 5 seconds. Ask for all ids in one query, so that the database can sort and overlap the reads.

## One level deeper
**PostgreSQL** has this difference in its settings. `seq_page_cost` is 1 and `random_page_cost` is 4 by default. The factor is lower than the real one of a hard disk, because many random reads are expected to hit memory. On SSDs, many teams set it to about 1.1.

A **bitmap scan** in PostgreSQL is the "sort first" trick of the program above. It collects all row addresses from the index, puts them in page order, and then reads each page once. Since version 18, PostgreSQL can also start several reads and go on working while they run.

**Random writes on an SSD have a second price.** Flash cannot be overwritten in place. The drive writes the new version elsewhere and later moves valid pages away to erase a whole block. Scattered small writes leave blocks half valid, so the drive copies more. Large sequential writes that are deleted together leave blocks that can be erased at once.

The subtle point: "sequential" is a property at the device, not in your code. Two programs that each read their own file in order look like random access to a shared hard disk. In memory the same rule returns at a smaller size: a [[cache-line]] rewards neighbours too.

## Check yourself
? What is the difference between IOPS and throughput?
! IOPS counts requests per second, throughput counts bytes per second. Many small random requests reach the IOPS limit first. Few large requests reach the throughput limit first.

? SSDs have no moving parts. Why is sequential access still faster?
! Each request has a fixed price for the software, the controller and the flash read. A request for 1 MB pays it once, 256 requests of 4 KB pay it 256 times. Readahead also needs a predictable order.

? A query wants 15% of a large table. There is a fitting index, but the plan shows a full scan. Is this a bug?
! Probably not. The rows lie on many scattered pages. Reading them one by one can take longer than reading the whole table in order. An index that contains all needed columns would change the picture, because its entries are neighbours.

? A nightly job reads 200,000 rows by id and takes 200 seconds. The CPU is idle, and the disk is far below its limits. What do you suspect?
! The reads run one after the other: 200 s / 200,000 = 1 ms per read, which is one network round trip or one disk read. The device is mostly waiting. Fetch the ids in batches, run several requests in parallel, or read the table in order.
