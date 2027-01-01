# Storage Engines: From Disk to Database
> What happens between a write in your code and bits on a device: page cache, pages, logs, B+ trees, LSM trees, row versions, locks, object storage, and how to choose.
@@lesson What a disk really does: HDD, SSD and cloud volumes
Every database is a set of tricks to hide one fact: durable storage is far slower than memory, and it works in blocks, not in bytes. To understand the tricks, start with the device.

## The path in one picture
```layers
Your code | a row or an object, some bytes
Database engine | pages of 8 or 16 KB, a log, a buffer pool
Operating system | page cache, file system, 4 KB pages
Device | SSD pages and erase blocks, or HDD sectors
```

Each layer groups small things into larger ones. The rest of this topic walks through these layers from the bottom up.

## Hard disk: a mechanical arm
An **HDD** has rotating plates and an arm with a read head. To read a random block, it needs two movements:

1. **Seek**: the arm moves to the right track, a circle on the plate. Roughly 8 ms on a normal server disk.
2. **Rotation**: the disk waits until the block passes under the head. At 7,200 turns per minute one turn takes 60,000 / 7,200 = 8.3 ms, so half a turn, the average wait, is 4.2 ms.

Together that is about 12 ms, so one disk does about 1,000 / 12.2 = **82 random reads per second**. With 4 KB each, that is 0.3 MB/s. If the blocks lie next to each other, there is no movement, and the same disk gives about 200 MB/s. Sequential is about 600 times faster than random. Old database designs come from this number: append to a log, sort before writing, keep trees flat.

## SSD: fast, but it cannot overwrite
An **SSD** has flash chips and no moving parts. A random 4 KB read takes roughly 100 microseconds. **NVMe** is the protocol for an SSD that is connected directly to PCIe, the fast internal connection of the computer. It allows many parallel request queues.

Flash has one strange rule:

- It reads and writes in **pages** of about 4 to 16 KB.
- A page that contains data cannot be overwritten. It must be erased first.
- Erasing works only on a whole **erase block**, which has hundreds of pages, several megabytes in total.

So what happens when you overwrite 4 KB? A small program inside the drive, the **FTL** (flash translation layer), writes the new data to another page. It keeps a map from the block number that the computer (the **host**) uses to the real flash page. Nothing is changed in place.

```flow
Host writes block 7 > FTL picks an empty page > Data goes there > Map: block 7 is now at the new page > Old page marked invalid
```

Invalid pages must be collected at some point. That is **garbage collection** inside the drive. In this small example, an erase block has four pages:

```graph
node Host 0 0.5 server
node Erase block A 1 0 memory-stick
node Erase block B 1 1 memory-stick
Host -> Erase block A
Host -> Erase block B
Erase block A -> Erase block B
start Erase block A: P, Q, R, S
start Erase block B: free, free, free, free
step Erase block A is full of valid data: the pages P, Q, R and S. Erase block B is empty. | *Erase block A
step The host overwrites Q. The new Q goes to an empty page, and the old one becomes invalid. | Host -> Erase block B: new Q | Erase block A: P, !old Q, R, S | Erase block B: *Q, free, free, free
step The same happens with S. Half of block A is waste now, but single pages cannot be erased. | Host -> Erase block B: new S | Erase block A: P, !old Q, R, !old S | Erase block B: Q, *S, free, free
step So the drive first saves what is still valid. It copies P and R to block B. | Erase block A -> Erase block B: P and R | Erase block A: !old P, !old Q, !old R, !old S | Erase block B: Q, S, *P, *R
step Now nothing in block A is needed any more. The drive erases it, and four pages are free again. | Erase block A: *free, *free, *free, *free | Erase block B: Q, S, P, R
step The host wrote two pages, Q and S. The flash had to write four. | *Host | *Erase block B
```

The copies of P and R are extra writes that nobody asked for.

## Write amplification, calculated
**Write amplification** is bytes written to flash divided by bytes written by the host. Take an erase block with 256 pages.

- If 50% is still valid, the drive copies 128 pages to win 128 free ones. For 128 pages of new data it writes 256: a factor of 2.
- If 75% is still valid, it copies 192 pages to win 64. For 64 pages of new data it writes 256: a factor of **4**.

A fuller drive means more valid pages per block, so more copying, slower writes and more wear. That is why drives keep hidden spare space, and why a drive at 95% feels slow. The command **TRIM** tells the drive which blocks the file system has deleted, so they need not be copied. Flash cells survive only a limited number of erases, so the FTL also spreads the erases over all blocks. This is **wear levelling**.

## Queue depth: one at a time, or many?
**Queue depth** is the number of requests that are waiting inside the device at the same time. An SSD has many chips that work in parallel. The result is counted in **IOPS**, I/O operations per second. By Little's law, IOPS = requests in progress / time per request:

```bars
log
Queue depth 1, 100 microseconds each: 10,000 IOPS
Queue depth 32, 100 microseconds each: 320,000 IOPS
```

The number on the box is for a deep queue. A program that reads one block, waits, and reads the next gets the first line. A tree lookup is such a chain, because each page tells you where the next one is. A table scan can ask for many pages ahead. PostgreSQL 18 added an asynchronous I/O system for exactly this: a process queues several reads and does not wait for each.

## Cloud disks are network disks
A cloud **block volume** (such as Amazon EBS) looks like a disk, but each request goes over a network to a storage service that keeps copies.

| | Local NVMe | Network volume |
|---|---|---|
| Read latency | About 0.1 ms | About 0.5 to 2 ms |
| Machine dies | Data is gone with it | Attach the volume to a new machine |
| Limit | The hardware | IOPS and MB/s that you pay for |
| Good for | Caches, replicated databases | A single primary database |

The older volume type gp2 gives 3 IOPS per GiB. For a while it can do more, up to 3,000. This is a **burst**, and it is paid from credits that the volume saved in quiet times. Follow a 100 GiB volume:

1. The baseline is 100 x 3 = 300 IOPS.
2. The credit bucket holds 5.4 million credits. A burst uses 3,000 - 300 = 2,700 per second.
3. 5,400,000 / 2,700 = 2,000 seconds. After **33 minutes**, the volume falls from 3,000 to 300 IOPS.
4. An empty bucket refills at 300 per second when idle: 18,000 seconds, or 5 hours.

```timeline
unit min
Volume: 0-33 3,000 IOPS from credits; 33-60! 300 IOPS, all queries wait
step 0 The traffic rises. The bucket is full of credits, so the volume gives 3,000 IOPS, ten times its baseline.
step 10 A load test of ten minutes would end here. Everything was fast, and nobody sees a problem.
step 33 The bucket is empty. The volume falls to its baseline of 300 IOPS at once.
step 45 The traffic is the same as before, but now requests wait in a queue. Nothing in the code has changed.
```

So a load test of ten minutes will never show this. The newer gp3 has no credits: 3,000 IOPS and 125 MiB/s are the base, and you buy more (2026: up to 80,000 IOPS).

## What to watch
- `iostat -x 1` on Linux: `r_await` and `w_await` (ms per request) and `aqu-sz` (average queue). High wait with a long queue means the device is full.
- `%util` near 100 is **not** proof for an SSD. It only says that at least one request was in progress all the time.
- In the cloud: the burst balance, and throttled IOPS or MB/s.

> For system design: count I/O operations, not only bytes. "20,000 random reads per second" decides the disk, the cache size and the engine.

```real
Where: The database of a food delivery app on a small cloud volume. The app is quiet all day, and for two hours in the evening every order, payment and driver position is written and read.
Problem: Every evening after about half an hour, all queries become ten times slower at the same moment. CPU is low, no query changed, and at night everything is fast again. The burst credits of the volume are used up.
Fix: Put the burst balance on a dashboard with an alert at 30%. Move to a volume type with a fixed number of IOPS, chosen from the measured evening peak and not from the size of the data.
Problem: A team puts its only database on fast local NVMe to save money. The cloud provider replaces the broken host, and the disk is empty.
Fix: Use local disks only when another copy exists: a replicated database, a cache, or a mirror on a network volume. Test the loss of one machine before launch.
Story: Discord measured about 1 to 2 ms per operation on network disks and about 0.5 ms on local SSDs. It joined both: local SSDs striped for reads, mirrored to a network disk that takes the writes too, so a lost local disk loses no data. | https://discord.com/blog/how-discord-supercharges-network-disks-for-extreme-low-latency
```

@@lesson From write() to durable: page cache, fsync and atomic rename
`write()` returned without an error. Is the data safe? No. It was copied from one part of memory to another. This lesson follows the bytes and says at each point what you lose if something dies.

## The stations
```flow
Your variable > User buffer in the process > Page cache in the kernel > Cache in the drive > Flash or disk
```

1. **User buffer.** Python's `open()`, C's `FILE *` and Java's `BufferedOutputStream` collect small writes in the memory of your process, often 8 KB. This saves system calls.
2. **Page cache.** `write()` copies the bytes into kernel memory, in pages of 4 KB. The page is now **dirty**: newer than the disk. The call returns, usually in microseconds.
3. **Drive cache.** The kernel sends the page to the device later. Many drives answer when the data is in their own RAM.
4. **Media.** Only here it survives a power cut. Server SSDs often have capacitors that keep their RAM alive long enough to save it, so their cache counts as safe.

**fsync(fd)** means: write all dirty pages of this file, tell the drive to empty its cache, and return when that is done.

| The bytes are in | Your process crashes | The OS crashes | Power is cut |
|---|---|---|---|
| User buffer | Lost | Lost | Lost |
| Page cache | **Safe** | Lost | Lost |
| Drive cache without protection | Safe | Usually safe | Lost |
| Media, or a protected cache | Safe | Safe | Safe |

The second row surprises many people. After `write()`, a `kill -9`, which ends your program at once, loses nothing. The kernel, the core of the operating system, still has the page. A power cut is different:

```graph
node Program 0 0 server
node Page cache 1 0 memory-stick
node Drive 1 1 store
Program -> Page cache
Page cache -> Drive
start Program: order 1
step The program calls write(). The bytes are copied to the page cache, and the call returns without an error. | Program -> Page cache: order 1 | Page cache: *order 1
step A kill -9 ends the program. The page cache belongs to the kernel, so order 1 is still there. | !Program | Program: -
step The power fails before the kernel has written the page. Memory is empty now, and order 1 is lost. | !Page cache | Page cache: -
step The machine runs again. This time the program writes order 2 and then calls fsync. | +Program | +Page cache | Program: order 2, waits for fsync | Program -> Page cache: order 2 | Page cache: *order 2
step The page goes to the drive and is stored there for good. Only then does fsync return. | Page cache -> Drive: order 2 | Page cache: order 2 | Drive: *order 2 | Program: order 2 is safe
step The power fails again. The memory is empty, but order 2 is on the drive. | !Program | !Page cache | Program: - | Page cache: - | *Drive
```

## See it yourself
This program writes 13 bytes and dies at once, without any clean-up:

```python
import os, sys
mode = sys.argv[1]
f = open("die.log", "wb")
f.write(b"order 1 paid\n")
if mode != "none":
    f.flush()              # user buffer -> page cache
if mode == "fsync":
    os.fsync(f.fileno())   # page cache -> device
os._exit(1)                # die at once
```

File size afterwards: `none` gives **0 bytes**, `flush` gives 13 and `fsync` gives 13. So flush protects against your own crash. The difference between flush and fsync appears only when the machine dies, which no unit test shows.

## The page cache in detail
**Read, hit.** The page is in memory. The kernel copies it, in about a microsecond.

**Read, miss.** The thread sleeps, the device reads the page, the kernel keeps it and copies it to you. If you read in order, the kernel notices and does **readahead**: it loads the next pages before you ask.

**Write.** The page becomes dirty. Kernel threads write old dirty pages back, on Linux by default when they are about 30 seconds old or when dirty pages pass 10% of available memory. At 20%, writers are stopped and must help. That is a classic latency spike: writes are "free" for a while, then everything waits.

**Memory is short.** Clean pages are dropped at once. Dirty pages must be written first.

Measured on a laptop SSD in WSL2, Ubuntu 24.04 (one short run, so trust the ratio):

```bars
log
Random 4 KB read, page cache miss: 274 microseconds
Random 4 KB read, page cache hit: 1.7 microseconds
```

## What fsync costs
On the same laptop under Windows, 200 appends of 100 bytes took on average 0.02 ms with flush only and **0.9 ms** with fsync. One thread that calls fsync for each record can never exceed about 1,000 records per second there, however fast the CPU is. Batching is the only way out, as the lesson on the write-ahead log shows.

| Call | Meaning |
|---|---|
| `fsync` | Data and all metadata of the file (facts about it, such as size and time) |
| `fdatasync` | Data, and only the metadata needed to read it (such as a new size) |
| `O_DIRECT` | Skip the page cache. Buffers must be aligned. **Not** durable alone: the drive cache is still there. |
| `O_DSYNC` | Each write behaves like write plus fdatasync |
| `mmap` | The file appears as memory. A miss is a page fault. `msync` makes it durable. |

`mmap` looks elegant, but the kernel decides when a dirty page is written, and an I/O error arrives as a signal and not as a return code. Most large database engines therefore manage their own memory.

## Replace a file safely
Overwriting a config file in place is dangerous. A crash in the middle leaves half old, half new. The correct recipe uses the fact that **rename is atomic**: other programs see the old file or the new one, never a mix.

1. Write everything to a temporary file in the same directory.
2. fsync the temporary file.
3. Rename it over the old name.
4. fsync the **directory**, because the name itself is data of the directory.

If you skip step 2, the new name can become durable before the content, and after a power cut you have an empty file. In three languages:

```python
import os

def save(directory, name, data: bytes):
    tmp = os.path.join(directory, name + ".tmp")
    with open(tmp, "wb") as f:
        f.write(data)
        f.flush()                  # flush is not fsync: both are needed
        os.fsync(f.fileno())
    os.replace(tmp, os.path.join(directory, name))
    if os.name == "posix":         # Windows cannot open a directory like this
        d = os.open(directory, os.O_RDONLY)
        try:
            os.fsync(d)
        finally:
            os.close(d)
```

```java
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.file.*;
import static java.nio.file.StandardOpenOption.*;

static void save(Path dir, String name, byte[] data) throws IOException {
    Path tmp = dir.resolve(name + ".tmp");
    try (FileChannel ch = FileChannel.open(tmp, CREATE, WRITE, TRUNCATE_EXISTING)) {
        ByteBuffer buf = ByteBuffer.wrap(data);
        while (buf.hasRemaining()) ch.write(buf);
        ch.force(true);            // this is fsync; OutputStream.flush() is not
    }
    Files.move(tmp, dir.resolve(name), StandardCopyOption.ATOMIC_MOVE);
    try (FileChannel d = FileChannel.open(dir, READ)) {
        d.force(true);             // works on Linux, throws on Windows
    }
}
```

```c
#include <fcntl.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

int write_all(int fd, const char *p, size_t n) {
    while (n > 0) {
        ssize_t w = write(fd, p, n);     /* may write less than asked */
        if (w < 0) return -1;
        p += w; n -= (size_t)w;
    }
    return 0;
}

int save(const char *dir, const char *tmp, const char *name, const char *text) {
    int fd = open(tmp, O_WRONLY | O_CREAT | O_TRUNC, 0644);
    if (fd < 0) return -1;
    if (write_all(fd, text, strlen(text)) || fsync(fd)) { close(fd); return -1; }
    if (close(fd) || rename(tmp, name)) return -1;
    int d = open(dir, O_RDONLY | O_DIRECTORY);
    if (d < 0) return -1;
    int r = fsync(d);                    /* makes the new name durable */
    close(d);
    return r;
}
```

C++ streams have the same trap: `std::flush` and `std::endl` only reach the page cache, and the standard library offers no fsync. You need the file descriptor.

## What the file system adds
A **journalling** file system such as ext4 or XFS writes changes of its own structures (names, sizes, block lists) to a journal first. After a crash the file system is consistent. Your data is a different matter: in the default ext4 mode, only metadata is in the journal.

A **torn page** is a page that was half written when the power went. A database page of 8 KB is two 4 KB blocks for the device, and it may finish only the first. Databases must detect and repair this themselves.

## When fsync fails
Suppose fsync returns an I/O error. Try again? On Linux that is wrong. The kernel may mark the failed pages as clean, or drop them. The second fsync then finds nothing to do and reports success, and the data is gone. The only safe reaction is to stop and rebuild from a log.

```seq
Database -> Kernel: write page 7
Database -> Kernel: fsync
Kernel -> Disk: page 7
Disk --> Kernel: I/O error
Kernel --> Database: error, page 7 now counts as clean
Database -> Kernel: fsync again
Kernel --> Database: OK (nothing dirty left)
note: page 7 never reached the disk
```

```real
Where: A small service on one server that stores its settings and the last processed message number in a JSON file. It rewrites this file every few seconds, and has done so for two years.
Problem: After a power cut in the data centre, the file exists but has 0 bytes. The service cannot start, and it has forgotten which messages it processed.
Fix: Write to a temporary file, fsync, rename, fsync the directory. Better still, keep the state in SQLite, which does all this correctly and is tested for it.
Problem: To be safe, a developer adds fsync after each log line. The request time grows by several milliseconds and the disk is busy all day.
Fix: Decide per file what a lost second costs. Debug logs need no fsync. Payments need one per commit, shared by many requests at once.
Story: In 2018 PostgreSQL developers learned that a failed fsync on Linux could be followed by a successful one although the data was lost. Since version 12, and in updates for 9.4 to 11, the server stops with a PANIC on such an error and recovers from its log. | https://wiki.postgresql.org/wiki/Fsync_Errors
```

@@lesson Pages and records: how a row lies on disk
A table is a file. The file is an array of fixed-size **pages**, 8 KB in PostgreSQL and 16 KB in InnoDB, the normal storage engine of MySQL. The page is the unit of reading, caching, locking in memory and writing. Change one byte, and the whole page is dirty: it differs from the disk and must be written again as a whole. This lesson opens one page.

## The slotted page
Rows have different lengths, and they grow and shrink. If an index stored "byte 5,120 of page 3", every move inside the page would break the index. The solution is a small table of **slots** at the start:

```layers
Page header, 24 bytes | LSN of the last change, checksum, start and end of the free space
Slot array, 4 bytes each | slot 1 points to byte 8,144; slot 2 to byte 8,096; grows downwards
Free space | the page is full when the two sides meet
Rows | row 2, row 1; new rows are added from the end upwards
```

The **LSN** in the header is a position in the log of the database. It tells which change reached this page last, and the lesson on the write-ahead log needs it.

An index entry stores (page number, slot number), called the **ctid** in PostgreSQL. The page can move its rows around to close holes, and it only changes the offset in the slot. No index notices.

**Reading ctid (3, 2), step by step**

1. Get page 3: from the buffer pool (the database's own cache of pages in memory), or from disk on a miss.
2. Read slot 2: offset 8,096 and length.
3. Read the row header there and check whether this version is visible to you (lesson on row versions).
4. Walk to the column you want.

**Inserting, when the page is full.** The engine asks the **free space map**, a small structure that remembers roughly how much room each page has, for another page. If there is none, the file grows by a page.

## Inside one row
Take a table `users(id bigint, age int, name text, city text)` with the row 7, 31, 'Asha', NULL in PostgreSQL:

```fields
row header:23, NULL bits:1, id:8, age:4, name:5
```

- The **header** has 23 bytes: which transaction created and deleted the row, flags, and the offset of the data.
- The **NULL bitmap** has one bit per column. A NULL takes one bit and no space in the data. It exists only if the row has at least one NULL.
- `name` needs 5 bytes: 1 for the length and 4 for the letters.

The total is 23 + 1 + 8 + 4 + 5 = 41 bytes. Rows start at multiples of 8, so it takes 48, plus 4 for the slot: 52 bytes for 17 bytes of data. A page has 8,192 - 24 = 8,168 usable bytes, so it holds 8,168 / 52 = **157 rows**. Small rows are mostly overhead. That matters when you estimate storage: a table with a billion tiny rows needs about 50 GB, not 17.

**Column order matters.** A bigint must start at a multiple of 8. The order bool, bigint, bool, bigint needs 1 + 7 empty + 8 + 1 + 7 empty + 8 = 32 bytes. The order bigint, bigint, bool, bool needs 18. In a billion rows, that is some gigabytes for free. Put wide fixed columns first.

**Reading a late column costs CPU.** Columns after the first variable-length one have no fixed offset. The engine must walk through the lengths before it. `SELECT *` also pays this for columns you do not use.

## Values that do not fit
A row must fit into one page. What about a 3 MB JSON document?

| Engine | Method |
|---|---|
| PostgreSQL | **TOAST**: when a row passes about 2 KB, large values are compressed, and if that is not enough, cut into chunks of about 2,000 bytes in a hidden second table. The row keeps an 18 byte pointer. |
| InnoDB | Long columns move to **overflow pages**. The row keeps a 20 byte pointer. |

The step by step for `SELECT body FROM docs WHERE id = 7` with a 3 MB body: index, heap page, find a pointer, search the index of the hidden table, read about 1,500 chunks, join them, decompress. Without `body` in the select list, all this is skipped. That is a real reason against `SELECT *`.

An UPDATE of another column reuses the old chunks. But if you change **one key** inside a large `jsonb`, the whole value is written again, and it goes into the log too.

## Heap or clustered table
Where do the rows live?

```graph
node Index on email 0 0
node Heap page 2 0 store
node Email index 0 1
node Primary key tree 2 1
node Row in its leaf 4 1 store
Index on email -> Heap page: page and slot
Email index -> Primary key tree: primary key 7
Primary key tree -> Row in its leaf: descend
```

| | Heap (PostgreSQL) | Clustered (InnoDB, SQL Server by default) |
|---|---|---|
| Order of rows | Wherever there was space | Sorted by primary key |
| Lookup by primary key | Index, then one heap page | The leaf **is** the row |
| Lookup by another index | Index, then one heap page | Two tree searches |
| Range over the primary key | Pages may be scattered | Neighbours: very fast |
| Long primary key | Costs only its own index | Copied into **every** secondary index |
| Row moves | All indexes change (see HOT later) | Secondary indexes stay |

**Design consequence**: in InnoDB, the primary key is a decision about data placement. For "all messages of one chat, newest first", a primary key `(chat_id, message_id)` puts them on neighbouring pages. 50 messages may need 1 or 2 page reads and not 50. In PostgreSQL the same query needs a covering index, one that contains all columns of the query, or may read up to 50 heap pages.

## Leave some room: fill factor
The **fill factor** is how full a page is packed at first. With 100, there is no room for a second version of a row, so each update goes to another page, and every index needs a new entry for it. With 85, an updated row can stay beside the old one. This helps tables with many updates and wastes space in tables with none.

> Interview shortcut: "Small rows cost about 28 extra bytes each in PostgreSQL. Big values are stored elsewhere. The clustered key decides which rows are neighbours."

```real
Where: A payment platform with one large table per month. Each payment is inserted once and then updated about nine times, while it moves from "created" to "settled".
Problem: The pages are packed full by the inserts at the start of the month. Every update must place the new row version on a different page and add entries to all indexes, so the log and the table grow quickly.
Fix: Create the next month's partition with a lower fill factor, compare the two months, and watch the share of HOT updates in `pg_stat_user_tables` (`n_tup_hot_upd` against `n_tup_upd`).
Problem: A `SELECT *` in an ORM loads a document column of several MB for a list page that shows only titles. The database is fine, and the network and the app memory are not.
Fix: Name the columns in list queries. Move large documents to their own table or to object storage.
Story: Adyen changed the fill factor of one monthly partition from 100 to 85. HOT updates rose from 63.9% to 92.2%, and the log of the whole cluster fell from 3.15 TB to 2.80 TB per day. | https://www.adyen.com/knowledge-hub/postgresql-hot-updates
```

@@lesson Row against column storage: encodings and Parquet
A row store keeps the columns of one row together. A **column store** keeps the values of one column together. The data is the same. The bill is very different, depending on the question.

```cells
Row layout on disk: *id 1, *Pune, *40, id 2, Delhi, 90, id 3, Pune, 75
Column layout on disk: id 1, id 2, id 3, *Pune, *Delhi, *Pune, 40, 90, 75
```

"Give me order 1" touches one place in the first line and three in the second. "Sum of all amounts" touches the whole first line, but only the last third of the second.

## The same query, calculated
100 million orders, 20 columns of 8 bytes each: 160 bytes per row, 16 GB in total. The query is `SELECT SUM(amount)`. The disk reads 1 GB/s.

```bars
Row store reads: 16 GB, about 16 s
Column store reads: 0.8 GB, about 0.8 s
```

Compression makes the gap larger, because neighbours in a column look alike. Then the CPU helps too: a tight loop over one array of numbers can process several values with one instruction.

The opposite case: insert one order. A row store changes one page. A column store would have to change 20 places. So column stores collect inserts, sort them, and write large batches.

## Encodings: how a column becomes small
An **encoding** uses what is known about the values. It is different from general compression (Snappy, ZSTD), which comes after it.

| Encoding | Idea | Good for |
|---|---|---|
| Dictionary | Store each distinct value once, then small codes | City, status, country |
| Run-length (RLE) | Store value and count | Sorted or repeated values |
| Bit packing | Use 3 bits if the largest code is 7 | Small numbers |
| Delta | Store the difference from the previous value | Timestamps, ids |

In plain Python, for understanding:

```python
from itertools import groupby

def dictionary(values):
    words = sorted(set(values))
    code = {w: i for i, w in enumerate(words)}
    return words, [code[v] for v in values]

def run_length(values):
    return [(v, len(list(run))) for v, run in groupby(values)]

def delta(values):
    return values[0], [b - a for a, b in zip(values, values[1:])]

words, codes = dictionary(["Pune", "Pune", "Pune", "Delhi", "Delhi", "Pune"])
print(words, codes)                       # ['Delhi', 'Pune'] [1, 1, 1, 0, 0, 1]
print(run_length(codes))                  # [(1, 3), (0, 2), (1, 1)]
print(delta([1700000000, 1700000002, 1700000003, 1700000006]))
# (1700000000, [2, 1, 3])
```

**Worked example, one million rows.** The city column has 600,000 times Pune, 300,000 times Delhi and 100,000 times Mumbai.

1. Plain text with one length byte: 3.0 + 1.8 + 0.7 = 5.5 MB.
2. Dictionary: three values need 2 bits each. 1,000,000 x 2 / 8 = 250 KB. That is 22 times smaller.
3. If the table is **sorted by city**, RLE needs only three pairs: a few bytes.

A timestamp column in time order, with steps of 1 to 3 seconds: plain needs 8 MB. The differences minus the smallest one are 0, 1 or 2, so 2 bits each: 250 KB, 32 times smaller.

So the **sort order** is the most important decision in a column store. Sort by the columns that you filter on and that repeat a lot.

## Skipping data
Column files also store the smallest and largest value of each part. A query for March can skip a part whose dates go from January to February without reading it. This is called a **zone map** or min/max pruning. It works only if the data is roughly sorted by that column. With random order, every part contains every month, and nothing can be skipped.

## Parquet: a column format in one file
**Parquet** is the common file format for analytics on object storage.

```tree
orders.parquet
  Row group 1 | rows 1 to 1,000,000
    Column chunk: city | dictionary page, data pages
    Column chunk: amount | data pages
  Row group 2 | rows 1,000,001 to 2,000,000
    Column chunk: city
    Column chunk: amount
  Footer | schema, position of each chunk, min and max of each
```

How an engine reads `SUM(amount) WHERE city = 'Pune'`:

1. Read the **footer** at the end of the file. It is small.
2. Compare the min and max of `city` in each row group. Skip the groups that cannot match.
3. For the others, fetch only the two chunks, with two range requests to object storage.
4. Translate 'Pune' into its dictionary code once, and compare codes, not strings.
5. Add the amounts for the matching positions.

The rows are cut into row groups first, so that one row's values stay near each other and a file can be written in pieces. The Parquet project recommends 512 MB to 1 GB per row group; many writers use 128 MB.

**Updates.** A Parquet file is never changed. Table formats such as Apache Iceberg and Delta Lake add a metadata layer: a list of the files that make up the table now. An update writes new files, or a small file with deleted positions, and then switches the list atomically.

**The small file problem.** A job that writes one file per minute creates 1,440 files a day, each with its own footer and request. Queries spend their time on opening files. A **compaction** job merges them.

## Which one, when
| Question | Row store | Column store |
|---|---|---|
| Load one user with all fields | Best | Poor |
| Update one row often | Best | Poor |
| Sum over 500 million rows | Poor | Best |
| Many small transactions | Best | Poor |
| Examples | PostgreSQL, MySQL | ClickHouse, BigQuery, DuckDB, Parquet |

Most companies have both. The row store takes the orders, and a stream of changes fills the column store some seconds or minutes later.

```graph
node App 0 0 user
node Row store 1 0 store
node Column store 2 0 store
node Dashboard 3 0 user
App -> Row store: orders
Row store -> Column store: change stream
Column store -> Dashboard: sums
```

```real
Where: The "sales by region" page of a retail chain. It runs directly on the PostgreSQL database that also serves the cash desks, and it adds up two years of receipts.
Problem: Each time a manager opens the page, 200 GB of rows are read to add one column. The buffer pool fills with old receipts, and the cash desks get slow.
Fix: Stream the changes into a column store, or export them to Parquet each hour. The report reads two columns, and the cash desk database never sees it.
Problem: The Parquet files are written in arrival order. Every query for one shop still opens all files, because each file contains every shop.
Fix: Partition by day and sort inside the file by shop. Then the min and max values let the engine skip nearly everything.
Story: Uber tested how the row order changes the size of its Parquet data. Sorting by four columns in the right order made it 32% smaller than unsorted data, with the same rows and the same codec. | https://www.uber.com/blog/cost-efficiency-big-data/
```

@@lesson The buffer pool: hit, miss, pin, dirty, evict
The **buffer pool** is the database's own cache of pages in memory. All reads and writes of table and index pages go through it. In PostgreSQL its size is `shared_buffers` (a common start is 25% of the memory), in InnoDB `innodb_buffer_pool_size` (up to 80% on a dedicated server). It decides more about the speed of a database than any other setting.

## The parts
```layers
Page table | a hash table in memory: (file, page number) to frame number
Frames | slots of 8 or 16 KB, each holds one page
Frame header | pin count, dirty flag, usage count, LSN of the last change, latch
```

- **Pin count**: how many operations use the frame now. A pinned page cannot be evicted.
- **Dirty flag**: the page was changed and is newer than the disk.
- **LSN**: the position in the log of the last change to this page (see the next lesson).
- **Latch**: a short lock that protects the bytes in the frame while somebody changes them. It is held for microseconds and has nothing to do with the row locks of a transaction.

## The three paths
A query asks the buffer pool for a page. If the page is there, this is a **hit**. If not, it is a **miss**, and another page, the **victim**, must leave to make room.

**Hit.** Look up the page table, raise the pin count, take the latch, read, release. Well below a microsecond to a few microseconds.

**Miss, with a clean victim.** Choose a frame that is not pinned. Its page is unchanged, so forget it. Read the new page from disk (about 100 microseconds on NVMe, 1 ms on a network volume), check its checksum, enter it into the page table.

**Miss, with a dirty victim.** This is the slow path. Before the frame can be reused, the old page must go to disk. And before that, the log up to the LSN of that page must be on disk (the rule of the next lesson). So one read can wait for two writes.

```seq
Query -> Buffer pool: page 42
note: miss, the victim is page 9 and it is dirty
Buffer pool -> Log: make durable up to the LSN of page 9
Buffer pool -> Data file: write page 9
Buffer pool -> Data file: read page 42
Buffer pool --> Query: page 42, pinned
```

To avoid the slow path, a **background writer** cleans pages early, so that a miss usually finds a clean victim.

## Why the hit rate is so sensitive
Take 1 microsecond for a hit and 100 more for a miss. The average is 1 + miss rate x 100:

```bars
99% hits: 2 microseconds
95% hits: 6 microseconds
90% hits: 11 microseconds
```

From 99% to 95% sounds harmless. It is **three times slower** per page, and the disk gets five times the reads. This is why a database "suddenly" becomes slow. The data grows a little every day, and one day the **working set**, meaning the pages in regular use, no longer fits.

## Which page goes? The clock
Real **LRU** (evict the least recently used) must change a shared list on each hit. With many cores, all wait for that list. PostgreSQL uses a **clock**. Each frame has a small counter. A hit raises it (up to 5). When a page must go, a hand moves over the frames in a circle, like the hand of a clock. A counter above 0 is lowered by one, and the first frame with 0 is evicted. So a page that is used often survives several rounds.

```python
class ClockPool:
    def __init__(self, frames):
        self.pages = [None] * frames      # page in each frame
        self.usage = [0] * frames         # raised on a hit, lowered by the hand
        self.hand = 0

    def read(self, page):
        if page in self.pages:            # a real pool uses a hash table here
            i = self.pages.index(page)
            self.usage[i] = min(self.usage[i] + 1, 5)
            return "hit"
        while self.usage[self.hand] > 0:  # give it another round
            self.usage[self.hand] -= 1
            self.hand = (self.hand + 1) % len(self.pages)
        old = self.pages[self.hand]
        self.pages[self.hand] = page
        self.usage[self.hand] = 1
        self.hand = (self.hand + 1) % len(self.pages)
        return f"miss, replaces {old}"

pool = ClockPool(3)
for p in "AABCDA":
    print(p, pool.read(p), pool.pages, pool.usage)
```

Trace of A, A, B, C, D, A with three frames. The number behind each page is its counter:

```cells
Read A, miss: *A 1, empty, empty
Read A, hit: *A 2, empty, empty
Read B, miss: A 2, *B 1, empty
Read C, miss: A 2, B 1, *C 1
Read D, hand goes round: *A 1, *B 0, *C 0
Hand goes on, D goes in: A 0, *D 1, C 0
Read A, hit: *A 1, D 1, C 0
step Page A is not in memory. It is loaded into the first empty frame, with the counter 1.
step A is used again. This is a hit, and the counter rises to 2.
step B is loaded into the next empty frame.
step C takes the last one. All frames are full now, and the hand is back at the first frame.
step D needs a frame. The hand finds no 0, so it lowers each counter by one and comes back to A.
step A still has 1, so it is lowered to 0 and stays. The next frame has 0: B must go, and D takes its place.
step A is read again, and it is still in memory. A hit, without any disk read.
```

A was used twice and survived. B was used once and had to go. That is the purpose.

## The scan problem
A nightly report reads a table larger than memory. With plain LRU, each page of the scan is "the most recently used". It pushes out all hot pages, although it will never be read again.

| Engine | Protection |
|---|---|
| InnoDB | **Midpoint insertion**: a new page enters at 3/8 from the end of the list, in the "old" part. It moves to the front only if it is used again after a delay (1 second by default). |
| PostgreSQL | A big scan gets a small private **ring** of buffers (256 KB for reads up to version 17; since 18 it adds room for the reads in progress and can grow to about 2.3 MB, less when `shared_buffers` is small) and reuses only those |

A small simulation shows the effect. Pool of 80 pages, 40 hot pages, then one scan over 1,000 pages. Hits in the next 200 reads of hot pages: plain LRU 160, midpoint 200. LRU had to load each of the 40 hot pages again.

```cells
LRU after the scan: s997, s998, s999, s1000
Midpoint, young part: *hot 1, *hot 2, *hot 3
Midpoint, old part: s999, s1000
```

You can compare the policies step by step in the topic Caching in Systems.

## Two caches for one page
PostgreSQL reads files through the page cache of the operating system. So a page can be in memory twice: in `shared_buffers` and in the kernel. This is **double buffering**. It wastes some memory, but the kernel does useful work, such as readahead. That is one reason for the advice to start with 25% and not 80%.

InnoDB uses `O_DIRECT` on Linux by default since MySQL 8.4. The kernel cache is skipped, so the buffer pool should get most of the memory.

## Dirty pages and the checkpoint
Changed pages stay in memory for seconds or minutes, and that is good: a page that is changed 500 times is written once. But they cannot stay for ever, because recovery after a crash would take too long. A **checkpoint** writes all pages that were dirty at its start. The next lesson explains why this makes recovery short.

## What to watch
| Question | PostgreSQL | MySQL |
|---|---|---|
| Hit rate | `blks_hit` and `blks_read` in `pg_stat_database` | `Innodb_buffer_pool_reads` against `Innodb_buffer_pool_read_requests` |
| Per query | `EXPLAIN (ANALYZE, BUFFERS)`: `shared hit` and `read` | `EXPLAIN ANALYZE` plus status counters |
| Who fills it | Extension `pg_buffercache` | `INNODB_BUFFER_PAGE` (slow to read) |

In PostgreSQL, `read` means "not in shared_buffers". The page may still come from the kernel cache in microseconds.

> After a restart the pool is empty. A database that needs 99% hits cannot take full traffic at once. Warm it up (`pg_prewarm`, or the InnoDB dump and load of the pool), or let traffic in slowly.

```real
Where: A ticket shop with a 64 GB database server. For two years the active data fits into memory, and the disk is nearly idle.
Problem: The shop adds a search over old orders. The working set grows from 50 to 70 GB. The hit rate falls from 99.5% to 97%, which looks fine on the dashboard, but the disk reads rise six times and all pages slow down.
Fix: Alert on physical reads per second, not on the hit rate. Then make the working set smaller: a better index, old orders in their own partition, or a covering index. More memory is the quick answer.
Problem: The primary fails over at noon. The new primary has a cold pool, every query goes to disk, requests pile up, and it looks as if the new machine is broken too.
Fix: Send some read traffic to the standby all the time, so its pool is warm. After a failover, limit the traffic for the first minutes.
```

@@lesson The write-ahead log: commit, checkpoint, crash recovery
The lesson "Under the hood: join algorithms, row versions and the log" in SQL and Databases gave the idea: write the change to a log first. Here is how it works in detail, and why it survives a crash at **any** moment.

## Two problems, one tool
A transaction changes three pages in memory.

1. **Durability.** After COMMIT, a crash must not lose it. Writing three scattered pages at each commit would be slow.
2. **Atomicity.** The buffer pool may write a dirty page before the commit, because it needs the frame. After a crash, half of a transaction may be on disk.

The **WAL** (write-ahead log; InnoDB says **redo log**) solves the first. **Undo** information, which means the old values, solves the second: with it, a half-finished transaction can be taken back. The rule that gives the log its name:

> The log record of a change must be on disk **before** the changed page is. And a commit is done only when its commit record is on disk.

## What is in the log
Each record has an **LSN** (log sequence number): its position in the log, always growing. It names the transaction, the page, and what changed.

```cells
Log: 10 T1 page 1 A 100 to 50, 20 T2 page 2 B 7 to 8, *30 T1 COMMIT, 40 T2 page 1 C 1 to 2
```

Every data page stores the LSN of the last change applied to it, the **page LSN**. This little number is the key to recovery. It tells for each page which part of the log is already in it.

## A commit, step by step
```seq
App -> Backend: UPDATE, then COMMIT
Backend -> Buffer pool: change the page, mark it dirty
Backend -> WAL buffer: append the record
Backend -> WAL buffer: append the commit record
Backend -> WAL file: write and fsync up to this LSN
Backend --> App: COMMIT OK
note: the data page is written later, by a checkpoint
```

The log is written in one place, at the end. Three scattered page writes became one sequential write.

## Group commit
If one fsync takes 1 ms, one connection can commit 1,000 times per second. With many connections, is the limit still 1,000? No. While one fsync runs, the others add their records to the buffer. The next fsync covers all of them.

```timeline
unit ms
fsync 1: 0-1 T1
fsync 2: 1-2 T2 to T51 together
fsync 3: 2-3 T52 to T101 together
step 0 Transaction T1 commits. The disk is free, so its fsync starts at once.
step 0.5 T2 to T51 commit while the disk is busy. Their records wait together in the buffer.
step 1 The first fsync is done, and T1 gets its OK. The next fsync takes all 50 waiting records at once.
step 2 One fsync has made 50 commits durable. T52 to T101 arrived in the meantime and share the next one.
step 3 101 commits in 3 ms. With one fsync for each commit, it would be 101 ms.
```

50 commits per fsync give 50,000 commits per second, with the same disk. This happens by itself under load.

Measured with SQLite 3.50 in WAL mode on a laptop SSD (Windows, one short run), when the application does the grouping:

| Rows per transaction | Rows per second |
|---|---|
| 1 | 890 |
| 10 | 9,900 |
| 100 | 73,000 |
| 1,000 | 188,000 |

"Insert in batches" is the cheapest performance advice in this whole topic.

## The settings, and what each one risks
| Setting | What it does | After a power cut |
|---|---|---|
| PostgreSQL `synchronous_commit = on` | fsync before OK | Nothing lost |
| `synchronous_commit = off` | OK first, fsync within about 0.6 s | Newest commits lost, database **consistent** |
| `fsync = off` | No fsync at all | Possible **corruption** of everything |
| InnoDB `innodb_flush_log_at_trx_commit = 1` | fsync at each commit | Nothing lost |
| `= 2` | write at commit, fsync each second | About 1 s lost |
| `= 0` | write and fsync each second | About 1 s lost, also if only MySQL crashes |

Know the difference between the second and third lines. One loses the last moments. The other can destroy the database. In PostgreSQL you can set `synchronous_commit` per transaction: off for page view counters, on for payments.

The same choice in SQLite, one row per transaction, measured on the same laptop: WAL mode with `synchronous=FULL` took 0.93 ms per commit, and with `NORMAL` 0.08 ms. NORMAL may lose the last commits after a power cut, but does not corrupt the file. In the old rollback journal mode, a commit took about 6 ms, because it must create, sync and delete a second file.

## Checkpoint
The log cannot grow for ever, and reading a month of log after a crash would take hours. A **checkpoint** does this:

1. Note the current log position. This is the **redo point**.
2. Write all pages that are dirty now, spread over time to avoid a peak.
3. fsync the data files.
4. Write "checkpoint complete, redo starts at this point" to the log.
5. Older log files are no longer needed for crash recovery and can be reused.

PostgreSQL does this every 5 minutes, or earlier when the log approaches `max_wal_size` (1 GB by default). Rare checkpoints mean less writing and a longer recovery. Frequent ones mean the opposite. For a busy server, the default of 1 GB is usually too small.

## Torn pages
A log record says "change byte 100 of page 7". If page 7 itself is torn, half old and half new, this repair is built on sand. Two solutions:

| Engine | Method | Cost |
|---|---|---|
| PostgreSQL | **Full-page write**: the first change to a page after a checkpoint puts the whole 8 KB page into the log | Much more log just after each checkpoint |
| InnoDB | **Doublewrite buffer**: write a batch of pages to a separate area, fsync, then to their real place | Pages are written twice, but the first time in one sequential write |

## Recovery, traced by hand
**ARIES** is the classic recovery method. Many engines follow it. Take the log above. The machine dies after LSN 40, which had already reached the log on disk. On disk, page 2 was written with LSN 20. Page 1 was never written.

**1. Analysis.** Read the log from the last checkpoint. T1 has a commit record: a winner. T2 does not: a loser.

**2. Redo.** Repeat **everything**, also for losers, wherever the page is older than the record:

| LSN | Page | Page LSN before this step | Action | Result |
|---|---|---|---|---|
| 10 | 1 | 0 | 0 is less than 10: apply | A = 50 |
| 20 | 2 | 20 | Already there: skip | B = 8 |
| 40 | 1 | 10 | Apply | C = 2 |

After the first line, page 1 carries LSN 10 in memory. After the last line, memory looks exactly as it did at the crash.

**3. Undo.** Walk back through the losers, newest first: 40 sets C back to 1, and 20 sets B back to 7. Each undo step is logged too. If the machine dies again during recovery, the work continues and is not repeated.

The end: A = 50, B = 7, C = 1. T1 is complete, and T2 never happened.

PostgreSQL needs no undo pass. Its old row versions are still in the table, and the row of a transaction that never committed is simply invisible. InnoDB does redo and then undo.

Try it: press Update and Commit, then Update again without Commit, then Crash and Recover. The first change comes back from the log. The second was only in memory, so there is nothing to undo. Then repeat it with a Checkpoint before the crash. Now the unfinished change is on disk, and recovery must take it back.

```viz wal
```

## The log feeds others
The log is an ordered list of all changes. So it is useful outside of recovery:

- **Replication**: a standby receives the log and repeats it.
- **Point-in-time recovery**: an old backup plus the archived log gives any moment in between.
- **CDC** (change data capture): a tool such as Debezium decodes the log into events, "row 7 of orders changed", for a search index or a warehouse. Unlike a second write in the app, it cannot forget a change.

MySQL has two logs: the InnoDB redo log for crash recovery, and the **binlog** for replicas and CDC. Both must agree, so a commit prepares in one, writes the other, and then finishes.

A PostgreSQL **replication slot** remembers how far a consumer has read, and keeps all log after that point. If the consumer dies, the log is kept without limit, by default, until the disk is full and the primary stops.

> For system design: "I write the order and an event in one transaction, and a CDC reader publishes the event from the log" solves the problem of two writes that can disagree.

```real
Where: An order system. A connector reads the PostgreSQL log through a replication slot and sends each change to the search index and the warehouse.
Problem: The connector is switched off in a test project, and nobody removes its slot. The log directory grows for weeks. One night the disk of the primary is full, and no order can be saved.
Fix: Alert on the size of the log that each slot holds back (`pg_replication_slots`), and set `max_slot_wal_keep_size`. Then a dead consumer breaks itself and not the shop.
Problem: Write latency jumps every few minutes in a regular pattern. The log is full so often that checkpoints run one after the other, and each one starts a new wave of full-page writes.
Fix: Raise `max_wal_size` until checkpoints come from the timer and not from the size. Check the counters for timed and requested checkpoints.
Problem: An import of 2 million rows runs for an hour, because each row is its own transaction.
Fix: Commit every 1,000 to 5,000 rows, or use the bulk load command (`COPY`).
```

@@lesson The B+ tree at page level: searches, splits and bloat
The lesson "Inside a B+ tree, and reading EXPLAIN line by line" in SQL and Databases showed the shape. This one counts the I/O, follows a split to the disk, and explains why the same index can be fast in one app and slow in another.

## How many reads for one row?
Estimate a PostgreSQL index on a `bigint`. An entry takes 8 bytes for the key, 8 for its header and pointer, and 4 for the slot: 20 bytes. A page of 8 KB holds about 400, and since pages are not full, count with 300. For 100 million rows:

| Level | Pages | Size |
|---|---|---|
| Leaves | 100,000,000 / 300 = 333,334 | 2.7 GB |
| Above | 333,334 / 300 = 1,112 | 9 MB |
| Above | 4 | 32 KB |
| Root | 1 | 8 KB |

All levels above the leaves together have 1,117 pages, about 9 MB. They are always in memory. So a lookup reads four index pages, but only the leaf can miss, and then the row in the heap can miss:

- Everything cached: 0 disk reads, some microseconds.
- Large table, random key: **2 disk reads**, about 0.2 ms on NVMe or 2 ms on a network volume.
- A covering index: 1 disk read.

With ten times the rows, there are still four or five levels. That is why "the table is big" is no reason for a slow lookup.

## Insert, step by step
1. Descend from the root to the right leaf.
2. Take the write latch of the leaf, a very short lock on this one page in memory.
3. If there is room, put the entry into its sorted place, write a log record, mark the page dirty. Done.
4. If the leaf is full, **split**: get a new page, move half of the entries, link the neighbours, and add a key for the new page to the parent.
5. If the parent is full too, split it as well. If the root splits, the tree grows one level. This is the only way a B+ tree grows in height, and so all leaves always have the same depth.

A split changes at least three pages, and all of them go into the log. With full-page writes, one unlucky insert can cost 24 KB of log.

## Where to split, and the fill factor
If keys always grow, half-and-half would be a waste. The left half would stay 50% full for ever, because no key comes there again. So engines detect inserts at the right end and leave the old page nearly full. PostgreSQL fills it to the **fill factor**, 90% by default.

A simulation with 300,000 inserts and 100 entries per page:

```bars
max 100
Growing keys: 90 % full
Random keys: 70 % full
```

Random keys give pages about 70% full on average, so the index is almost 30% larger. And size is the smaller problem.

## Random against ordered keys: UUID v4 and v7
**UUID v4** is random. **UUID v7** starts with the time in milliseconds, so new ids are the largest so far.

```graph
node New v7 ids 0 0 user
node Last leaf 2 0 store
node New v4 ids 0 1 user
node Leaf 17 2 1 store
node Leaf 902 2 2 store
New v7 ids -> Last leaf: all of them
New v4 ids -> Leaf 17: some
New v4 ids -> Leaf 902: others
```

A random insert has two costs. Insert 1,000 rows into a table with 6,900 leaves:

- v7: the rows fill about 35 pages at the end. They are in memory.
- v4: the rows land on about 930 different leaves. Each becomes dirty, is logged, and is written back. This cost is **always** there.
- And if a leaf is not in memory, it must first be read from disk. This cost is added when the index outgrows the cache.

Measured: 200,000 rows of 116 bytes in SQLite (clustered table, Python 3.14 on a laptop, one short run):

| Key | 2 MB cache | 100 MB cache |
|---|---|---|
| UUID v7 | 0.8 s | 0.8 s |
| UUID v4 | 19.4 s | 11.5 s |

The finished file has 28 MB, so it fits completely into the 100 MB cache, and v4 is **still** about 14 times slower. The reason is in the log. In a second run without checkpoints, the same 200,000 rows wrote 35 MB of log with v7 and 941 MB with v4, because SQLite logs each changed page as a whole. The small cache adds the reads on top. (Both files had the same size here, because SQLite shares entries between neighbours before it splits.)

PostgreSQL logs only the change for most inserts, but the first change to a page after a checkpoint logs the whole page. So random keys raise its log volume too. The jump that people notice comes later, when the index no longer fits into memory and every insert waits for a disk read. PostgreSQL has `uuidv7()` since version 18, and Python has `uuid.uuid7()` since 3.14. Note that v7 shows the creation time to everybody who sees the id.

## Latches: how many threads share one tree
A reader must not see a page in the middle of a split. **Latch coupling** (also "crabbing"): latch the parent, latch the child, release the parent. An insert keeps the parent only if the child might split.

PostgreSQL uses a **B-link tree**. Each page also stores its highest key and a link to the right neighbour. If a search arrives and its key is larger than the highest key of the page, a split has just happened, and it follows the link to the right. So searches hold only one latch at a time.

A growing key has a weakness here: all inserts want the **same last page**. With very many parallel writers, they queue for its latch. Then partition by a hash, or accept some randomness.

## Delete, and why indexes do not shrink
Deleting a row does not remove its index entry at once in PostgreSQL. It stays until **vacuum**, the clean-up job of PostgreSQL (see the lesson on row versions), or until a scan notices that it is dead. Entries leave holes. A page is given back for reuse only when it is **completely** empty. InnoDB merges a page with its neighbour when it falls below half.

Imagine a queue table: insert at the right, delete at the left, but 1% of the rows stay for ever. After a year nearly every old leaf holds some entries and is 99% empty. That is index **bloat**. The fix is to build the index again without blocking: `REINDEX INDEX CONCURRENTLY` in PostgreSQL.

## Which columns, which kind
| Kind | What is in the leaf | Use |
|---|---|---|
| Multicolumn `(a, b)` | Sorted by a, then b | Equality on a, range or order on b |
| Covering `(a) INCLUDE (c)` | c is stored, not sorted | Answer without the table |
| Partial `WHERE status = 'open'` | Only some rows | 1% of the rows are asked for all the time |
| Unique | At most one live entry per key | A rule, and a lookup |

The classic rule says that an index on `(a, b)` cannot help for `b = 5` alone. PostgreSQL 18 added the **skip scan**: if `a` has only few distinct values, it searches `(a1, 5)`, `(a2, 5)` and so on. With thousands of values of `a`, the old rule still holds.

An **index-only scan** has a condition in PostgreSQL. The index does not know which row versions are visible. If the page is marked "all visible" in the visibility map, the table is skipped. If not, the row is read anyway. A table that is updated all the time gets little from covering indexes until vacuum has run.

> For system design: say how many disk reads each main query needs. "Index leaf plus heap page, two reads, and the hot part is cached" is a much better answer than "it is indexed".

```real
Where: A continuous integration service with very busy tables. Each build creates many jobs, and all of them have ids that appear in URLs and in several indexes.
Problem: The team wants ids that can be created without the database and do not reveal counts, and chooses random UUIDs. Months later the log volume and the write I/O are far higher than the number of rows explains.
Fix: Use time-ordered UUIDs (version 7) as the primary key. New entries go to the end of each index, and the hot part stays small.
Problem: An index on a job table is 40 GB, while the table has 2 GB of live rows. Queries through it read many nearly empty pages.
Fix: Compare the index size with the number of rows on a dashboard. Rebuild it with `REINDEX INDEX CONCURRENTLY`, and use partitions that can be dropped as a whole.
Story: Buildkite reported a 50% reduction of the write-ahead log rate of its primary database after moving to time-ordered ids. Other changes were made in the same six weeks, so the ids were not the only cause. | https://buildkite.engineering/goodbye-integers-hello-uuids/
```

@@lesson The LSM tree: memtable, SSTable, Bloom filter, tombstone
A B+ tree changes pages in place. An **LSM tree** (log-structured merge tree) never changes a file. It collects writes in memory, writes them out as sorted files, and merges those files in the background. RocksDB, Cassandra, ScyllaDB, HBase and many newer databases work this way.

**The problem it solves**: with random keys, a B+ tree touches one page per insert. With an LSM tree, a thousand random inserts become one sequential write.

## The parts
```graph
node Write 0 0 user
node WAL file 1.5 1 store
node Memtable 1.5 0
node L0 files 3 0 store
node L1 files 4.5 0 store
node L2 files 6 0 store
Write -> WAL file: 1. append
Write -> Memtable: 2. insert
Memtable -> L0 files: 3. flush
L0 files -> L1 files: 4. compact
L1 files -> L2 files: 5. compact
```

- **WAL**: the same idea as in the last lessons. It protects what is only in memory.
- **Memtable**: a sorted structure in memory, usually a **skip list** (a linked list with extra links that jump ahead, so searches are fast). Often 64 MB.
- **SSTable** (sorted string table): a file with keys in sorted order. It is written once and never changed.
- **Levels**: L0 has fresh files, and their key ranges **overlap**. In L1 and below (with levelled compaction), the files of one level do not overlap, so each key is in at most one file per level.

## The write path
1. Append the record to the WAL. fsync it, or not, depending on the setting.
2. Insert it into the memtable with a growing **sequence number**. Answer OK.
3. When the memtable is full, it becomes read-only and a new one takes over. Writers do not wait.
4. A background thread writes the old one as an SSTable to L0: one big sequential write.
5. When the file is safe, its part of the WAL is deleted.

An update is the same as an insert. The old value stays in an older file. Nothing is read first, which is why writes are cheap.

A **delete** is also a write: a marker called a **tombstone**, "key 7 was deleted at sequence number 900". The old value is in a deeper file, and only the marker hides it.

## Inside an SSTable
```layers
Data blocks | sorted keys and values, about 4 KB each, compressed
Filter block | a Bloom filter over all keys in the file
Index block | the last key of each data block and its position
Footer | where the index and the filter are
```

To read key K from one file: check the smallest and largest key of the file (kept in memory), ask the Bloom filter, do a binary search in the index block, read **one** data block, search inside it. With the index and the filter cached, that is at most one disk read per file.

## The Bloom filter
A **Bloom filter** is a bit array that answers "certainly not here" or "maybe here". To add a key, compute k hashes and set these bits. To check, look at the same bits. One zero means that the key was never added.

```python
import hashlib

class Bloom:
    def __init__(self, keys, bits_per_key=10, hashes=7):
        self.m, self.k = len(keys) * bits_per_key, hashes
        self.bits = bytearray(self.m // 8 + 1)
        for key in keys:
            for p in self._places(key):
                self.bits[p // 8] |= 1 << p % 8

    def _places(self, key):
        d = hashlib.blake2b(key, digest_size=16).digest()
        a, b = int.from_bytes(d[:8], "big"), int.from_bytes(d[8:], "big")
        return [(a + i * b) % self.m for i in range(self.k)]

    def may_contain(self, key):
        return all(self.bits[p // 8] >> p % 8 & 1 for p in self._places(key))

stored = [b"user:%d" % i for i in range(100_000)]
f = Bloom(stored)
print(all(f.may_contain(k) for k in stored))                       # True: never misses a stored key
wrong = sum(f.may_contain(b"ghost:%d" % i) for i in range(100_000))
print(wrong / 100_000)                                             # 0.00824
```

| Bits per key | Hashes | Wrong "maybe" |
|---|---|---|
| 5 | 3 | 9.2% |
| 10 | 7 | 0.8% |
| 15 | 10 | 0.07% |

10 bits per key is the usual choice. For 1 billion keys that is 1.25 GB, and it should be in memory.

## The read path
`Get(K)` asks from new to old, and stops at the first answer:

1. The memtable, then the read-only memtable.
2. Every L0 file, newest first, because they overlap.
3. One file in L1, one in L2, and so on.

**Found early**: a recently written key costs no disk read. **Found deep**: with 4 files in L0 and 4 deeper levels, there are 8 candidates. Without filters, up to 8 block reads. With filters, 1 real read plus 7 x 0.008 = 0.06 wrong ones: about **1.06 reads**.

**Not found at all** is the worst case without filters, since every file must be asked. With filters it is the cheapest: 8 x 0.008 = 0.06 reads.

**Found a tombstone**: stop and answer "not found".

```cells
Get 42 looks in: memtable no, L0 c: filter no, L0 b: filter no, L1: filter no, *L2: found
```

**Range scan.** "All keys from 40 to 60" cannot use the Bloom filter, because it answers only for exact keys. The engine opens an iterator on every overlapping file and merges them. So long ranges cost more than in a B+ tree, which walks from leaf to leaf.

Try it: Put five or six keys, press Flush, Put some of them again and Flush again. Then Get an old key and look at which files the Bloom filter skipped. Delete a key and Get it: the tombstone answers. Then press Flush and Compact, and see the tombstone disappear.

```viz lsm
```

## Tombstones: the hidden cost of deletes
A tombstone may be dropped only when **no older file can still contain the key**. Otherwise the old value comes back to life. In a replicated database there is a second danger. A replica that was down during the delete still has the value and could copy it back to the others:

```graph
node Client 0 0.5 user
node Replica A 1 0 store
node Replica B 1 1 store
Client -> Replica A
Client -> Replica B
Replica A -> Replica B
start Replica A: key 7 = pink
start Replica B: key 7 = pink
step Normal: both replicas store key 7. Then replica B goes down. | *Replica A | !Replica B
step The client deletes key 7. Only replica A hears about it and writes a tombstone. | Client -> Replica A: delete 7 | Client -x Replica B: delete 7 | Replica A: *7 deleted
step Suppose A drops the tombstone too early. Now it knows nothing about key 7, not even that it was deleted. | Replica A: -
step Replica B comes back. It still has the old value. | +Replica B | *Replica B
step The replicas compare their data. To A, key 7 looks like a write that it missed, so A takes it over. The deleted key is back. | Replica B -> Replica A: 7 = pink | Replica A: !key 7 = pink
step Now with the rule. A has the delete again, and this time it keeps the tombstone for 10 days. | Replica A: *7 deleted
step B is repaired within this time. The tombstone is newer than the value, so the delete wins on both. | Replica A -> Replica B: 7 deleted | Replica A: 7 deleted | Replica B: *7 deleted
```

Therefore Cassandra keeps tombstones for 10 days by default (`gc_grace_seconds`), and each node must be repaired within that time. A **repair** compares the replicas and copies what is missing.

Until then, a range scan reads every tombstone and throws it away. A queue in Cassandra is the well-known mistake. "Give me the oldest job" must walk over a hundred thousand tombstones of finished jobs to find one live row.

## After a crash
1. Read the **manifest**, a small log that lists which SSTables are valid now.
2. Delete files that are not in the list, such as a half-finished flush.
3. Read the WAL and put its records into a new memtable. Stop at a record with a wrong checksum: that is the torn end.

There is no undo and no torn page problem for the data, because files are never changed.

> For system design: an LSM tree is a good default for "very many writes, lookup by key". Ask at once: how are rows deleted, and are there long range scans?

```real
Where: The message store of a chat service on a wide-column database. Messages are written once, read mostly when they are new, and sometimes deleted by the users.
Problem: A clean-up bot deletes nearly all messages of a big channel. Opening that channel now takes 20 seconds, although it is almost empty, because the read walks over all the tombstones.
Fix: Do not scan from the beginning of a partition. Remember which time buckets are empty and skip them, or start at the newest known message id.
Problem: A team uses the database as a job queue: insert, read the oldest, delete. It is fast for a week and then slower each day.
Fix: Use a real queue. Or give each hour its own partition and drop old ones as a whole, so that no tombstones are read.
Story: Discord found a public channel with only 1 message left, after its users had deleted millions through the API. Cassandra scanned the tombstones, and ran into 10-second garbage collection pauses. Discord shortened the tombstone lifetime from 10 to 2 days, with repairs every night, and made queries skip empty buckets. | https://discord.com/blog/how-discord-stores-billions-of-messages
```

@@lesson Compaction, amplification, and B+ tree against LSM tree
Files pile up. Without help, a read would ask hundreds of them, and old values would fill the disk. **Compaction** merges files and drops what is outdated. It decides whether an LSM database is pleasant or painful in production.

## One compaction by hand
```cells
L0 file, newer: *3 = blue, 7 deleted
L1 file, older: 1 = red, 3 = green, 7 = pink, 9 = gold
New L1 file: 1 = red, *3 = blue, 9 = gold
```

Both inputs are sorted, so this is the merge step of merge sort: read both from the front, take the smaller key, and on equal keys keep the newer one. Key 7 and its tombstone both disappear, but only if no deeper level can hold key 7. If a level L2 has older data, the tombstone must be kept and moved down.

The old files are deleted after the new one is durable and is listed in the manifest.

## Three kinds of amplification
| Name | Question | Bad when |
|---|---|---|
| **Write amplification** | How many bytes go to disk per byte written by the user? | The disk is busy, the SSD wears out |
| **Read amplification** | How many blocks are read per lookup? | Reads are slow |
| **Space amplification** | How many bytes on disk per byte of live data? | The bill grows |

You can improve two of them, and the third gets worse. This trade is the heart of every storage engine.

## Strategies
**Levelled.** Each level is about 10 times larger than the one above, and has non-overlapping files. A file from L1 is merged with the files in L2 that share its key range, about 10 of them.

**Tiered** (size-tiered, universal). Collect several files of similar size, and merge them into one bigger file. Each byte is rewritten only once per size class, but several files may contain the same key.

**FIFO.** Do not merge. Delete the oldest file when it is too old or the total is too large. Good for metrics that expire.

**A model with numbers.** The database has 1 TB of live data, L1 is 1 GB, and the factor is 10. So L2 is 10 GB, L3 is 100 GB and L4 is 1 TB.

Levelled, worst case per byte:

1. 1 for the WAL, 1 for the flush to L0, about 2 for the merge into L1.
2. For each of the three steps down (L1 to L2, L2 to L3, L3 to L4), the byte moves together with up to 10 bytes that are already there: about 11 each, 33 in total.
3. Sum: 1 + 1 + 2 + 33 = **37**. In practice it is often half of that or less, because the files below are only partly full.

Tiered with the same factor: 1 for the WAL, 1 for the flush, and about 1 for each of the size classes: about **6**.

```bars
Levelled, worst case: 37 bytes written per byte
Tiered: 6 bytes written per byte
```

And the space? Levelled: the upper levels have 1 + 10 + 100 = 111 GB, which may all be newer versions of keys in L4. That is a factor of 1.11. Tiered: during the merge of the largest files, the old and the new files exist together, so you need **twice** the space for a while, and outdated versions stay longer.

| | Levelled | Tiered | FIFO |
|---|---|---|---|
| Write amplification | High | Low | Lowest |
| Read amplification | Low, 1 file per level | Higher, several files per size | High |
| Space amplification | About 1.1 | 2 or more at times | None extra |
| Choose for | Reads, updates of the same keys | Heavy inserts | Time-limited logs and metrics |

RocksDB uses levelled compaction by default. Cassandra began with size-tiered. Its version 5 adds a unified strategy that can be moved between both.

## Write stalls: when compaction falls behind
The user writes 50 MB/s. With a write amplification of 20, the disk must write 1,000 MB/s. If it can do only 800, files pile up in L0. Each read must ask each of them. To protect itself, the engine slows the writers, and in the end it stops them. This is a **write stall**:

```graph
node Writers 0 0 user
node L0 files 1 0 store
node L1 files 1 1 store
Writers -> L0 files
L0 files -> L1 files
start Writers: full speed
start L0 files: 2 files
start L1 files: merged files
step Normal: flushes add files to L0, and compaction moves them down to L1 just as fast. | Writers -> L0 files: flush | L0 files -> L1 files: compact
step The writers now send more than compaction can move. L0 grows, and each read must ask more files. | Writers -> L0 files: many flushes | L0 files: !12 files
step At 20 files, the engine slows down each write, to give compaction time. | Writers: !slowed | L0 files: !20 files
step That was not enough. At 36 files, all writes stop. For the app, the database seems to hang. | Writers: !stopped | L0 files: !36 files
step Compaction catches up, because no new files arrive. Below the limits, writes run at full speed again. | L0 files -> L1 files: compact | L0 files: 10 files | Writers: full speed
```

The numbers 20 and 36 are defaults in RocksDB (`level0_slowdown_writes_trigger`, `level0_stop_writes_trigger`). It also stalls when memtables wait for a flush or when too many bytes wait for compaction. From outside it looks strange: the traffic is constant, and write latency jumps from 0.1 ms to seconds.

What to do: watch the number of L0 files and the pending compaction bytes. Give compaction more threads. Choose a faster disk, a larger memtable or a tiered strategy. And test for **hours**, since a ten minute test ends before the debt is visible.

## B+ tree against LSM tree
Compare a random update of a 100 byte row. A B+ tree must at some point write the page of 8 KB: 8,192 / 100 = 82 times amplification, plus the log and the full-page image. But if ten rows of the same page change before it is written, it is 8 times. So it depends on the **locality** of the writes.

| | B+ tree | LSM tree |
|---|---|---|
| Write | Read the page, change it in place | Append, sort in memory, merge later |
| Random inserts, larger than memory | Slow, one page read each | Fast |
| Lookup by key | 1 or 2 reads, predictable | About 1 with filters, more in the tail |
| Long range scan | Fast | Slower, merges several files |
| Space | Pages about 70% full, plus bloat | About 1.1, and compresses better |
| Background work | Vacuum or purge, checkpoints | Compaction, needs constant I/O reserve |
| Delete | Mark, clean later | Tombstone, clean much later |
| Transactions and locks | Mature | Possible, more often simple |
| Examples | PostgreSQL, InnoDB, SQL Server, SQLite | RocksDB, Cassandra, ScyllaDB, HBase |

A myth to avoid: "LSM trees have low write amplification." Levelled ones do not. Their advantage is that they turn random writes into sequential ones and that they pack data densely. Another one: "only LSM trees have a WAL." Both have one.

## Choosing
1. Working set fits in memory, mixed queries, transactions: **B+ tree**.
2. Many more writes than reads, random keys, data far larger than memory: **LSM, levelled or tiered**.
3. Append by time, delete by age: LSM with FIFO or time windows, or B+ tree tables partitioned by day.
4. Long scans over a few columns: neither. Use a column store.

```real
Where: A social network with a huge MySQL installation on flash disks. The disks are full long before the CPUs are busy, so the number of servers is decided by space alone.
Problem: InnoDB pages are partly empty after random inserts, and compressed pages have fixed sizes. A page that compresses to 5 KB still takes 8 KB. Half of the paid space holds nothing useful.
Fix: Move this workload to an LSM engine under the same MySQL interface. Files are written once and packed densely, with no holes for later inserts.
Problem: After such a move, a nightly import runs into write stalls. In the test it ran for ten minutes and was fast.
Fix: Load sorted data directly as SSTables where the engine supports it, limit the import rate, and alert on pending compaction bytes.
Story: Facebook built MyRocks, which is MySQL on RocksDB. In 2016 it reported 50% less storage than compressed InnoDB for the same user data, and 3.5 times less than uncompressed InnoDB in a benchmark. | https://engineering.fb.com/2016/08/31/core-infra/myrocks-a-space-and-write-optimized-mysql-database/
```

@@lesson Beyond the B+ tree: hash, inverted, spatial, BRIN and vector indexes
A B+ tree needs one thing: values that can be put in one sorted line. Text to search, points on a map, arrays and embeddings do not fit into one line. For each of them there is an index with another idea. For every index, ask the same three questions: how does it find a row, what does it cost on a write, and what can it **not** answer?

## Hash index
```flow
Key 'asha@x.in' > hash function > bucket 5 > bucket page: hash and row address > check the row
```

1. Compute the hash of the key. The last bits choose a bucket.
2. Read the bucket page. If it overflowed, follow the chain to the next page.
3. Compare the full key, since two keys can have the same hash.

The number of steps does not grow with the table. In practice it saves little, because the upper levels of a B+ tree are in memory anyway. It cannot do ranges, sorting or prefixes. PostgreSQL has hash indexes (safe after a crash since version 10). A good case: equality on very long strings, because only the 4 byte hash is stored. Inside caches and key-value engines, hash tables in memory are everywhere.

## Inverted index (GIN, Lucene)
The question is "which documents contain *flash* and *disk*?". A B+ tree on the text can find only documents that **start** with a word. An **inverted index** turns it around: from each word to a sorted list of documents, the **posting list**.

```cells
cache: 2, 5, 9
disk: 1, *2, 4, *7, 9
flash: *2, 3, *7, 8
```

**Lookup, step by step**

1. Split the search text into words, in the same way as the documents (lower case, word stems).
2. Find each word in the dictionary, which is itself a B-tree or a similar sorted structure.
3. Walk both lists together and keep the numbers that are in both: 2 and 7.
4. Load these rows, or first rank them by how rare the words are and how often they occur.

**Writes are expensive.** One document with 300 different words changes 300 lists. PostgreSQL's **GIN** therefore puts new entries into an unsorted **pending list** first and merges them later, at vacuum or when the list reaches its limit (4 MB by default). Two effects follow. A search must also read the pending list, and one unlucky insert has to do the whole merge and is very slow. Turn it off with `fastupdate = off` if you need steady write times.

Lucene (the library inside Elasticsearch and OpenSearch) solves it like an LSM tree. It writes small immutable **segments** and merges them. A new document becomes searchable only at the next refresh. Elasticsearch does one every second by default, but only for an index that was searched in the last 30 seconds. That is why search is "slightly behind".

GIN also serves `jsonb` and arrays. There the "words" are keys and values.

## Spatial: R-tree, GiST and geohash
"Restaurants within 2 km." With an index on latitude, you get a stripe around the whole earth. Longitude has the same problem.

**R-tree** (in PostgreSQL built with **GiST**, a framework for such trees): each node stores a **bounding box**, the smallest rectangle around everything below it.

```tree
Box: whole city
  Box: north | does not touch the search circle, skipped
    Points 1 to 90
  Box: centre | touches it, go down
    Box: market | touches it
    Box: station | skipped
```

The search goes into **every** child whose box touches the search area. Boxes can overlap, so it may need several paths, unlike a B+ tree. Results are candidates: the last step checks the real distance.

**Geohash** makes one line out of two dimensions. Cut the world in half by longitude, then by latitude, and so on, and write one bit for each cut. Five bits make one character. Points near each other often share a prefix:

| Place | Geohash, 7 characters |
|---|---|
| Pune, 18.5204, 73.8567 | tek92es |
| About 1 km north | tek92th |
| Delhi, 28.6139, 77.2090 | ttnfucj |

Now a normal B+ tree can do it: `WHERE geohash LIKE 'tek92%'`. The weak point is the border. Two shops on the two sides of a cell border can have different prefixes, so always search the 8 neighbour cells too. The case study with nearby drivers uses the same idea.

## BRIN: a tiny index for ordered tables
A log table grows by time. Page 1 has January and the last page has today. **BRIN** (block range index) stores only the minimum and maximum for each group of 128 pages.

```cells
Pages 1 to 128: 01 Jan to 02 Jan
Pages 129 to 256: *02 Jan to 04 Jan
Pages 257 to 384: 04 Jan to 05 Jan
```

`WHERE day = '03 Jan'`: check all summaries, keep the ranges that **may** contain the value, read all their pages, and check each row.

Numbers: 100 million rows at 100 rows per page are 1 million pages, so 1,000,000 / 128 = 7,813 small entries. That is some hundred kilobytes against 2.7 GB for a B+ tree. The price is that each lookup reads at least 128 pages. And it works only while the order on disk follows the column. If old rows are updated and move, or data arrives in random order, every range covers everything, and the index is useless without any warning.

## Vectors: HNSW and IVF
An **embedding** is a list of, for example, 768 numbers that stands for the meaning of a text or a picture. Similar meanings have similar numbers. So "find similar texts" becomes "find the nearest lists". Such lists cannot be sorted into one line, so exact search compares with every row. The index gives **approximate** answers. The topic AI Engineering: LLMs and RAG introduces both methods. Here is their storage side:

| | IVF | HNSW |
|---|---|---|
| Structure | Vectors grouped into clusters | Graph in layers: each vector links to near ones |
| Search | Compare with all cluster centres, then read the nearest few clusters | Start at the top layer, walk to the nearer neighbour, go down |
| Access pattern | Reads neighbours in blocks, fine for disk | Random jumps, wants to be in memory |
| Insert | Cheap, but the clusters age | Expensive: a search plus new links |
| Dial | Number of clusters to probe | Size of the candidate list |

IVF, calculated: 1 million vectors in 1,000 clusters. Probe 10. That is 1,000 comparisons with the centres and about 10,000 with vectors, not 1,000,000: about 90 times less.

HNSW, calculated: 10 million vectors x 768 numbers x 4 bytes = 31 GB, plus the links, roughly 32 numbers of 4 bytes each per vector: 1.3 GB. It should all be in memory. This number decides the machine.

## All of them in one table
| Index | Finds a row by | Cannot do | Write cost |
|---|---|---|---|
| B+ tree | Walking down a sorted tree | Search inside a text | One leaf |
| Hash | Computing the bucket | Ranges, order | One bucket |
| Inverted (GIN) | Intersecting lists | Order by value, cheap updates | One list per word |
| R-tree (GiST) | Following boxes that touch | A guarantee of a single path | One path, boxes may grow |
| BRIN | Skipping page ranges | Single rows quickly | Almost nothing |
| Bitmap | A bit per row and value, AND and OR | Many distinct values, frequent updates | High |
| Vector (HNSW, IVF) | Getting nearer step by step | Exact answers | High, or low with ageing |

```sql
CREATE INDEX ON docs    USING gin (to_tsvector('english', body));
CREATE INDEX ON places  USING gist (position);                -- point or PostGIS geometry
CREATE INDEX ON events  USING brin (created_at);
CREATE INDEX ON sessions USING hash (token);
```

> For system design: name the **question** first, and then the index. "Prefix search on names" is a B+ tree. "Contains a word" is an inverted index. "Near me" is spatial. "Similar meaning" is a vector index.

```real
Where: The measurements of a factory: one append-only table with 5 billion rows, asked for one machine and one day at a time.
Problem: The B+ tree on the time column alone is larger than the memory, and every insert has to update it.
Fix: Use BRIN on the time column, since rows arrive in time order. Partition by month as well, so that old data can be dropped.
Problem: Somebody corrects the data of last year with a mass update. The new row versions land in free pages all over the table. Queries for one day now read half of the table, and no error appears anywhere.
Fix: Compare the pages read by a typical query each week. Load corrections as a rewritten partition, sorted by time, and swap it in.
Problem: A search box uses `LIKE '%term%'`. It is fine with 10,000 products and takes seconds with 5 million.
Fix: Use an inverted index: full text for words, or trigrams (`pg_trgm`) for parts of words. Move to a search engine when you need ranking, typos and facets.
```

@@lesson MVCC in depth: which version of a row do you see?
**MVCC** (multi-version concurrency control) keeps old versions of rows, so that readers do not block writers. The SQL topic showed the idea. Here is the exact rule for who sees what, how the garbage is removed, and how two databases do it in opposite ways.

## PostgreSQL: versions in the table
Each row version (a **tuple**) has two hidden numbers in its header:

- **xmin**: the transaction that created this version.
- **xmax**: the transaction that deleted or replaced it. 0 if nobody did.

An UPDATE is a delete plus an insert. It sets xmax on the old version and writes a new one:

```cells
After INSERT by 100: *xmin 100, xmax 0, stock 5
Old version after UPDATE by 105: xmin 100, *xmax 105, stock 5
New version: *xmin 105, xmax 0, stock 4
```

You can look: `SELECT xmin, xmax, ctid, * FROM products`. A rollback changes nothing in the table. Transaction 105 is only marked as aborted in a small status file, and from then on everybody ignores its versions. So a rollback in PostgreSQL is instant, even after a million rows.

## The snapshot
A **snapshot** is a small note taken at one moment. It has three parts:

- `xmin`: all transactions below this number are finished.
- `xmax`: one more than the highest finished number. This and everything above is the future.
- A list of the transactions in between that are still running.

These two names are the same as in the row header, but the meaning is different. Do not mix them up in an interview.

**The rule.** A transaction counts as *seen* if it committed, and is not in the future, and is not in the running list. A version is visible if its creator is seen (or is yourself) **and** its deleter is not.

**Traced by hand.** Transaction 105 is running, and 106 has already finished. We take the snapshot (105, 107, running: 105). Later, 105 commits.

| Version | Creator | Deleter | Visible? |
|---|---|---|---|
| stock 5 | 100 is below 105: seen | 105 is in the running list: not seen | **Yes** |
| stock 4 | 105: not seen | none | No |

We read 5, also after 105 has committed, because the snapshot does not change. A new snapshot (107, 107, nobody) has 105 as seen, so it reads 4.

**Read committed** takes a new snapshot for each statement. **Repeatable read** takes one at the first statement and keeps it.

This also changes what an UPDATE does if another transaction has changed the row and committed after the snapshot. Read committed takes the newest version, checks the `WHERE` condition again and goes on. Repeatable read cannot do that. It fails with "could not serialize access due to concurrent update" (error 40001), and the application must run the whole transaction again.

Try it: choose Repeatable Read, press T1 begin and T1 read, then T2 update and T2 commit, then T1 read again. Press Vacuum while T1 is still open, and see that the old version must stay. Then do the same with Read Committed and compare.

```viz mvcc
```

## Indexes and HOT updates
Index entries in PostgreSQL carry no visibility information. They point to a version. So a new version normally needs a new entry in **every** index, even in those whose column did not change.

A **HOT update** (heap-only tuple) avoids this when two things are true:

1. No indexed column changed (BRIN indexes do not count, since version 16).
2. The new version fits into the **same page**.

Then the old version points to the new one inside the page, and the indexes stay as they are. The next reader of the page can also remove dead versions in the chain, without vacuum. So an index on a column that changes all the time, such as `last_seen`, has a hidden price: it switches off HOT for every update of that column.

## Vacuum
Old versions that no snapshot can see are **dead tuples**. **VACUUM** removes them:

1. Scan the pages that may have dead tuples. A **visibility map** (two bits per page) allows it to skip the rest.
2. Collect the addresses of the dead ones.
3. Remove the entries from all indexes that point to them.
4. Free their slots in the pages. The space is reused by the table, but the file usually does not shrink.
5. Mark pages where all rows are visible to everybody, which makes index-only scans possible.

Autovacuum starts when the dead rows pass 50 + 20% of the table. For a table with 100 million rows, that is **20 million** dead rows. Since version 18 there is also an upper limit of 100 million dead rows, which matters for tables above 500 million rows. Set a lower factor for large, busy tables, for example 1%.

What stops vacuum? Everything that holds an old snapshot: a report that runs for hours, an open transaction that has written something or runs in repeatable read, an abandoned replication slot, a forgotten prepared transaction. (A session in read committed that has only read holds no snapshot between its statements.) Vacuum runs and removes nothing, because "somebody could still need it".

```timeline
unit min
Long report: 0-90 one snapshot
Updates: 0-90 1,000 per second
Vacuum: 20-25! removes nothing new; 60-65! removes nothing new; 92-97 removes all
step 0 A report starts and takes its snapshot. Each second, updates leave 1,000 dead versions behind.
step 20 Vacuum runs. The report could still need every version that died after its start, so they all stay.
step 60 The same again. There are 3.6 million dead versions now, and every scan must pass them.
step 90 The report ends, and its snapshot is gone. Nobody can need the old versions any more.
step 92 The next vacuum removes them. The space can be used again, but the file stays large.
```

1,000 updates per second for 90 minutes are 5.4 million dead versions.

To give space back to the operating system, the table must be rewritten: `VACUUM FULL` (locks out everybody), the extension `pg_repack`, or in PostgreSQL 19 the command `REPACK (CONCURRENTLY)`.

## Wraparound
Transaction numbers have 32 bits, about 4.3 billion. They are compared in a circle: 2.1 billion are "the past" and 2.1 billion "the future". If a row's xmin became too old, it would suddenly lie in the future, and the row would vanish.

So vacuum **freezes** old rows: a flag says "visible to all, whatever the number". If freezing falls behind, PostgreSQL protects the data by force. In version 19 it warns when fewer than 100 million numbers are left, and accepts no new writing transactions when fewer than 3 million are left.

At 5,000 writing transactions per second, 2^31 numbers last 2,147,483,648 / 5,000 = 429,497 seconds: **5 days**. So a busy database depends on vacuum every single day. Watch `age(datfrozenxid)` and alert at some hundred millions.

## InnoDB: one row, and a way back
InnoDB changes the row **in place** and writes the old values to an **undo log**. Each row has two hidden fields: the last transaction (6 bytes) and a pointer to its undo record (7 bytes).

```graph
node Row in the leaf 0 0 store
node Undo record 2 1.5 0 store
node Undo record 1 3 0 store
Row in the leaf -> Undo record 2: stock was 5
Undo record 2 -> Undo record 1: stock was 6
```

A reader with an old snapshot finds the row, sees that the last transaction is too new, and walks back along the chain until a version fits. **Purge** threads remove undo records that nobody needs.

| | PostgreSQL | InnoDB |
|---|---|---|
| Old versions | In the table | In the undo log |
| Reading the newest | May pass dead versions | Direct |
| Reading an old one | Direct | Rebuilt step by step |
| Rollback | Instant | Must undo each change |
| Rows that move | All indexes touched, unless HOT | Secondary indexes store the primary key |
| Danger of a long transaction | Bloated tables and indexes | Long undo chains, slow reads |
| Clean-up | Vacuum | Purge |

> The sentence to remember: "Readers and writers do not block each other, and the price is garbage. One old snapshot keeps all of it alive."

```real
Where: The database of a booking platform. A developer opens a transaction in a database tool on Friday, updates one test row, forgets to commit, and goes home. The laptop stays on.
Problem: On Monday, queries on the small but busy `sessions` table take 50 times longer. It has 2,000 live rows and 30 million dead ones. Autovacuum has been running all weekend without any effect.
Fix: End the session. Then set `idle_in_transaction_session_timeout`, for example to one minute, and alert on the age of the oldest transaction.
Problem: Autovacuum is set to be gentle, so that it does not disturb the users. It never finishes on the largest table, and the transaction age rises for weeks.
Fix: The other way round: make it run more often and faster, with a low scale factor and a higher cost limit for this table. Small, frequent runs disturb less.
Story: On 20 July 2015 Sentry was down for most of the US working day. PostgreSQL had stopped accepting writes to prevent transaction ID wraparound. The team waited nearly three hours for vacuums, and at the end truncated one large, less important table to get back online. | https://blog.sentry.io/transaction-id-wraparound-in-postgres/
```

@@lesson Locks, deadlock detection and serializable, from the inside
MVCC removes the waiting between readers and writers. Two **writers** of the same row still need a lock. The SQL topic traced the isolation problems. This lesson shows where a lock lives, what it covers, and how the database finds a deadlock or a write skew.

## Latch, lock, transaction
| | Latch | Lock |
|---|---|---|
| Protects | A page in memory | Rows, tables, ranges |
| Held for | Microseconds | Until the end of the transaction |
| Deadlock | Avoided by the code of the engine | Detected, one transaction is cancelled |
| Seen by you | Only as wait events | `pg_locks`, `performance_schema.data_locks` |

## Table locks and row locks together
Every UPDATE takes two kinds of lock: a weak one on the table and a strong one on the row. The weak one is called an **intention lock** in InnoDB (`IX`: "I will lock some rows here"). Its use: when somebody wants to lock the whole table, the database checks one table entry and not a million rows.

What blocks what in PostgreSQL, in short:

| Command | Blocks reads | Blocks writes |
|---|---|---|
| `SELECT` | No | No |
| `INSERT`, `UPDATE`, `DELETE` | No | Only of the same row |
| `VACUUM`, `CREATE INDEX CONCURRENTLY` | No | No |
| `CREATE INDEX` | No | **Yes**, the whole table |
| Many forms of `ALTER TABLE`, `DROP`, `TRUNCATE`, `VACUUM FULL` | **Yes** | **Yes** |

## Where is a row lock stored?
In **PostgreSQL**, in the row itself. The locker writes its transaction number into xmax, the same field that a delete uses. Extra bits say that the row is only locked and not deleted. There is no limit on the number of locked rows and no memory for them. The price is that locking a row makes its page dirty. A second writer sees the number, looks up that this transaction is still running, and waits for that **transaction** to end.

In **InnoDB**, in memory: a lock structure per page and transaction, with one bit per row. And InnoDB locks **index entries**, not rows. If an UPDATE has no useful index, it reads and locks every entry it passes. One missing index can lock the whole table.

## Gap locks and next-key locks
InnoDB's default level, repeatable read, must stop phantoms for locking reads. So it also locks places where a row **could** appear. Take an index with the values 10, 20 and 30:

```cells
Record lock on 20: 10, *20, 30
Gap lock before 20: 10, *(10 to 20), 20, 30
Next-key lock on 20: 10, *(10 to 20), *20, 30
```

- **Record lock**: the entry itself.
- **Gap lock**: only the space before an entry. It stops inserts, nothing else.
- **Next-key lock**: both. This is what a range scan with `FOR UPDATE` takes.
- **Insert intention lock**: "I wait to insert into this gap". Two inserts at different places of the same gap do not disturb each other.

Gap locks do not conflict with **each other**. This gives a famous deadlock. The code says: "lock the row, and insert it if it is missing". Key 15 does not exist:

```seq
T1 -> InnoDB: SELECT id 15 FOR UPDATE
note: no row, so T1 gets a gap lock on (10, 20)
T2 -> InnoDB: SELECT id 16 FOR UPDATE
note: T2 gets a gap lock on the same gap
T1 -> InnoDB: INSERT 15, waits for T2
T2 -> InnoDB: INSERT 16, waits for T1
InnoDB --> T2: deadlock, rolled back
```

The solution: insert first and handle the duplicate (`INSERT ... ON DUPLICATE KEY UPDATE`), or use read committed, which takes almost no gap locks.

## How a deadlock is found
The database draws a **wait-for graph**: an arrow from each waiting transaction to the one it waits for. A circle is a deadlock.

| | PostgreSQL | InnoDB |
|---|---|---|
| When it checks | After a lock wait of 1 second (`deadlock_timeout`) | At once, at each lock wait |
| Who is cancelled | The one that finds the circle | The one with the fewest changed rows |
| Limit for normal waiting | None by default, set `lock_timeout` | 50 seconds, and by default only the statement is rolled back |

The last cell is a trap. After a lock wait timeout in MySQL, the transaction is still **open** with its earlier changes. The code must roll back itself.

## Advisory locks
An **advisory lock** is a lock on a number that you choose. The database only keeps the list. Good for "only one server runs this job":

```sql
SELECT pg_try_advisory_lock(4711);      -- true for exactly one session
-- run the job
SELECT pg_advisory_unlock(4711);
```

The lock disappears if the connection dies, so there are no forgotten locks. A trap: behind a pooler in transaction mode, the unlock may go to **another** connection. Use `pg_advisory_xact_lock`, which ends with the transaction.

## A queue in a table: SKIP LOCKED
```sql
BEGIN;
SELECT id FROM jobs WHERE status = 'new'
ORDER BY id LIMIT 1
FOR UPDATE SKIP LOCKED;
-- do the work, then
UPDATE jobs SET status = 'done' WHERE id = 42;
COMMIT;
```

Without `SKIP LOCKED`, ten workers all want the first row and nine wait. With it, each takes the next free one. If a worker dies, its transaction ends and the row is free again:

```graph
node Worker 1 0 0 server
node Jobs 1 0.5 store
node Worker 2 0 1 server
Worker 1 -> Jobs
Worker 2 -> Jobs
start Jobs: job 1, job 2, job 3
step Worker 1 asks for the first new job. It gets job 1 and holds the lock on this row. | Jobs -> Worker 1: job 1 | Worker 1: does job 1 | Jobs: *job 1 locked, job 2, job 3
step Worker 2 asks too. It skips the locked row and takes job 2 without waiting. | Jobs -> Worker 2: job 2 | Worker 2: does job 2 | Jobs: job 1 locked, *job 2 locked, job 3
step Worker 1 is finished. It sets the status to done and commits, which also ends its lock. | Worker 1 -> Jobs: job 1 done | Worker 1: - | Jobs: ~job 1 done, job 2 locked, job 3
step Worker 2 crashes in the middle of job 2. Its connection breaks. | !Worker 2 | Worker 2: -
step The database rolls its transaction back. The lock is gone, and the status is still new. | Jobs: ~job 1 done, *job 2, job 3
step Worker 1 asks again and gets job 2. No job is lost, but a part of job 2 may be done twice. | Jobs -> Worker 1: job 2 | Worker 1: does job 2 | Jobs: ~job 1 done, *job 2 locked, job 3
```

This is often enough, and you need no extra queue system: thousands of short jobs per second, or some hundreds if the transaction stays open while the work is done.

## How serializable works: SSI
In the lesson "Two sessions side by side: isolation problems traced" in SQL and Databases, two doctors both left their shift, because each saw the other one still on call. That is **write skew**. A snapshot cannot prevent it. How can a database notice it without blocking?

PostgreSQL uses **SSI** (serializable snapshot isolation):

1. Each transaction works on a snapshot, as in repeatable read. Readers and writers do not wait for each other. (Two writers of the same row still do.)
2. Reads leave a mark (`SIReadLock`): "T1 has read the rows with on_call = true". It blocks nobody.
3. When another transaction writes something that T1 has read, the database notes an arrow from T1 to T2: "T1 did not see the write of T2, so T1 must come first".
4. A transaction with an arrow in **and** an arrow out is dangerous. If the pattern cannot be put in an order, one transaction fails with error 40001.

```graph
node T1 Asha leaves 0 0
node T2 Ravi leaves 2 0
T1 Asha leaves -> T2 Ravi leaves: read what T2 changed
T2 Ravi leaves -> T1 Asha leaves: read what T1 changed
```

Each must come before the other. No order exists, so one is cancelled. SSI sometimes cancels a harmless transaction, above all when a sequential scan marks a whole table as read. So it needs good indexes, short transactions, and **code that retries**.

InnoDB's serializable is the older method, two-phase locking. Inside a transaction, every plain SELECT takes shared locks, so readers and writers block each other. (A single SELECT with autocommit on stays a normal snapshot read.)

SQLite shows the snapshot conflict in a few lines. Connection A opens a transaction and reads. Connection B changes the row and commits. When A now tries to write, it gets `database is locked` with the code `SQLITE_BUSY_SNAPSHOT`. Its snapshot is old, and waiting cannot help. Start with `BEGIN IMMEDIATE` if a transaction will write.

> Choose in this order: a constraint, one atomic UPDATE, `FOR UPDATE` on a row that stands for the group, and serializable with retries when the rule covers rows that you cannot name.

```real
Where: A warehouse app on MySQL. Hundreds of scanners report boxes at the same time, and the code first checks whether a box is known and inserts it if not.
Problem: Under load, the log is full of deadlocks between boxes that have nothing to do with each other. Each scanner locked a gap for a box that did not exist yet.
Fix: Insert first and let the unique key decide, with `INSERT ... ON DUPLICATE KEY UPDATE`. Find the pair of statements with `SHOW ENGINE INNODB STATUS`.
Problem: A mass update without an index on its condition locks every row that it reads, and the whole site waits.
Fix: Add the index, and update by primary key in batches of some thousand rows.
Story: From June 2021, GitLab.com stalled for minutes at a time. SAVEPOINT creates subtransactions, and together with a long transaction they slowed lookups on the replicas. In a test, a replica fell from about 360,000 to 50,000 transactions per second. GitLab removed the savepoints from its code. | https://about.gitlab.com/blog/why-we-spent-the-last-month-eliminating-postgresql-subtransactions/
```

@@lesson Running a query: iterators, spills, bad plans and connections
A query becomes a tree of small workers. This lesson shows how rows move through it, what happens when memory is not enough, why the planner sometimes chooses badly, and what a connection costs.

## The iterator model
Each step of the plan is an object with one method: `next()`, "give me one row". The top calls the step below, which calls the one below that. This is the **iterator** or Volcano model. Python generators work in the same way: `yield` hands out one row and pauses until somebody asks for the next one.

```python
def scan(table):
    for row in table:
        yield row

def where(rows, test):
    for row in rows:
        if test(row):
            yield row

def limit(rows, n):
    for _, row in zip(range(n), rows):
        yield row

def hash_join(build, probe, key):
    table = {}
    for row in build:                       # build side: read completely first
        table.setdefault(row[key], []).append(row)
    for row in probe:                       # probe side: one row at a time
        for match in table.get(row[key], []):
            yield {**match, **row}

customers = [{"cust": 1, "name": "Asha"}, {"cust": 2, "name": "Ravi"}]
orders = [{"cust": 1, "total": 40}, {"cust": 2, "total": 90}, {"cust": 1, "total": 75}]
plan = limit(where(hash_join(scan(customers), scan(orders), "cust"), lambda r: r["total"] > 50), 1)
print(list(plan))        # [{'cust': 2, 'name': 'Ravi', 'total': 90}]
```

Follow the rows of this plan. The question "next row, please" goes down, and the rows come up:

```graph
node Limit 0.5 0
node Where 0.5 1
node Hash join 0.5 2
node Customers 0 3 store
node Orders 1 3 store
Limit -> Where
Where -> Hash join
Hash join -> Customers
Hash join -> Orders
start Customers: 1 Asha, 2 Ravi
start Orders: cust 1 total 40, cust 2 total 90, cust 1 total 75
step Limit needs one row. It asks Where, and Where asks the hash join. Nothing has been read yet. | Limit -> Where: next() | Where -> Hash join: next()
step The hash join must first read its whole build side, here both customers, into a hash table. | Customers -> Hash join: both rows | Hash join: 1 Asha, 2 Ravi | Customers: ~1 Asha, ~2 Ravi
step Now it reads only one order and finds its customer. The joined row goes up to Where. | Orders -> Hash join: cust 1 total 40 | Hash join -> Where: Asha 40 | Where: Asha 40 | Orders: ~cust 1 total 40, cust 2 total 90, cust 1 total 75
step 40 is not more than 50. Where drops the row and asks for the next one. | Where: !Asha 40 | Where -> Hash join: next()
step The second order is read and joined. 90 is more than 50, so Where passes the row on. | Orders -> Hash join: cust 2 total 90 | Hash join -> Where: Ravi 90 | Where -> Limit: Ravi 90 | Where: - | Limit: *Ravi 90 | Orders: ~cust 1 total 40, ~cust 2 total 90, cust 1 total 75
step Limit has its one row and stops asking. The third order is never read. | Limit: Ravi 90 | *Orders
```

This is how `LIMIT` saves work.

But some steps are **blocking**. A sort must read all its input before it can return the first row. A hash join must read the whole build side. If there is a sort below your `LIMIT 10`, the limit saves nothing below it.

**Vectorised** engines (DuckDB, ClickHouse) pass a batch of some thousand values of one column in each call. The cost of the call is shared by all values, and the CPU works on a compact array. For sums over many rows, that is often ten times faster or more. For a query that returns one row, it makes no difference.

## The three joins and their memory
The SQL topic says when each join is chosen. This is what each one holds in memory:

| Join | Memory | When it does not fit |
|---|---|---|
| Nested loop | One outer row. The inner side is an index lookup, or a scan for each row | The join itself never spills. It only gets slow: outer rows x cost of one lookup |
| Merge join | One row of each sorted input, plus the group of equal keys | The **sorts** before it spill. With two indexes that give the order, no sort is needed |
| Hash join | The whole build side, so the planner takes the smaller input | It splits into batches on disk |

## When memory is not enough
Each sort and each hash table has a limit: `work_mem`, 4 MB by default in PostgreSQL. A hash table may use twice that (`hash_mem_multiplier` is 2). Above it, the step **spills** to temporary files.

**External sort.** Sort 1 GB with 4 MB: write 1,024 / 4 = 256 sorted pieces, then merge them. The merge needs a read buffer for each open piece. If all 256 buffers fit into memory, one pass is enough. If not, the engine merges in groups, and the data goes to disk again for each extra pass.

**Hash join with batches.** The build side needs 1 GB and may use 8 MB. Split both sides by hash into 1,024 / 8 = 128 batches. Rows with the same key always land in the same batch number. So each batch can be joined alone:

```graph
node Build side 0 0 store
node Probe side 0 1 store
node Memory 1 0 memory-stick
node Temp files 1 1 store
Build side -> Memory
Build side -> Temp files
Probe side -> Memory
Probe side -> Temp files
Temp files -> Memory
start Build side: smaller table
start Probe side: larger table
step The build side is read and split by hash. Batch 1 stays in memory, and the other 127 go to disk. | Build side -> Memory: batch 1 | Build side -> Temp files: batches 2 to 128 | Memory: build 1 | Temp files: build 2 to 128
step The probe side is split in the same way. Its batch 1 is joined at once, and the rest goes to disk too. | Probe side -> Memory: batch 1 | Probe side -> Temp files: batches 2 to 128 | Memory: build 1, *result 1 | Temp files: build 2 to 128, probe 2 to 128
step Batch 1 is finished and leaves the memory. Batch 2 of the build side comes back from disk. | Temp files -> Memory: build 2 | Memory: *build 2 | Temp files: build 3 to 128, probe 2 to 128
step The probe rows of batch 2 follow. All their partners are in memory now, so they can be joined. | Temp files -> Memory: probe 2 | Memory: build 2, *result 2 | Temp files: build 3 to 128, probe 3 to 128
step This goes on until batch 128 is joined. Every batch except the first was written to disk and read again. | Temp files -> Memory: one by one | Memory: build 128, *result 128 | Temp files: -
```

Nearly all rows of **both** tables go to disk and back. So a query can become many times slower, only because the table grew a little over the limit. In the plan: `Sort Method: external merge  Disk: 1048576kB`, or `Batches: 128`.

**Skew**: if one key has half of all rows, its batch does not fit however often you split it.

Why not set `work_mem` to 1 GB? It is a limit **per step and per connection**, not per server:

- 64 MB x 4 sorts and hashes per query x 200 connections = 51,200 MB = **50 GB** in the worst case.

A server with 32 GB is then killed by the OOM killer. Keep the global value small, and raise it for one report with `SET LOCAL work_mem = '256MB'`.

## Statistics, and how a good planner goes wrong
The planner does not know your data. It has a sample, taken by `ANALYZE`: the most common values with their share, a histogram of the rest, the number of distinct values, and how well the order on disk follows the column.

The estimate for `city = 'Pune'` is the share of Pune x the number of rows. For two conditions, it **multiplies**, as if they were independent:

1. 1% of the rows have city = 'Pune'. 10% have state = 'Maharashtra'.
2. The planner calculates 1% x 10% = 0.1%.
3. In reality every Pune row is in Maharashtra, so the answer is 1%. The estimate is **10 times** too low.

After three joins, such errors multiply too. The planner expects 5 rows, chooses a nested loop, and runs it 50,000 times. The cure for this case is `CREATE STATISTICS` on both columns together.

| Sign in `EXPLAIN ANALYZE` | Cause | Fix |
|---|---|---|
| Estimated and actual rows differ by 10 or more | Old or missing statistics | `ANALYZE`, larger statistics target |
| Only with two conditions | Columns depend on each other | `CREATE STATISTICS` |
| Bad just after a bulk load | Autovacuum has not analysed yet | Run `ANALYZE` at the end of the load |
| Fast for one customer, slow for another | Skewed data, one plan for all | See the next section |

## The plan cache
Planning takes time, often 0.1 to some milliseconds. A **prepared statement** can reuse a plan. In PostgreSQL, the first five runs get a **custom** plan for their exact values. Then a **generic** plan, made without knowing the value, is compared. If it does not look much more expensive, it is used from then on.

This explains a strange report: "the query is fast five times and slow from the sixth on". The tenant with 80% of all rows needs a scan, and the small ones need the index, but they share one plan. Set `plan_cache_mode = force_custom_plan` for such queries.

## What a connection costs
| Model | Example | One connection is | Many idle connections |
|---|---|---|---|
| Process per connection | PostgreSQL | An operating system process with some megabytes | Expensive |
| Thread per connection | MySQL | A thread | Cheaper, still not free |
| Pooled by the engine | SQL Server | A session, worked on by a thread pool | Cheap |

Opening one costs TCP, TLS, login, and in PostgreSQL a new process. So put a pool in the app, and with many app instances a **pooler** such as PgBouncer in front of the database:

| Mode | A server connection is lent for | Breaks |
|---|---|---|
| Session | The whole client session | Nothing, but saves little |
| **Transaction** | One transaction | `SET`, `LISTEN`, session advisory locks, SQL `PREPARE` |
| Statement | One statement | Also transactions with several statements |

In transaction mode, prepared statements of the driver protocol work since PgBouncer 1.21 (2023), if `max_prepared_statements` is not 0. It is 200 by default since version 1.24 (2025).

**How large should the pool be?** The database can do only as many things at once as it has CPU cores and disk channels. A server with 16 cores, queries that need 2 ms of CPU:

- Maximum: 16 / 0.002 s = 8,000 queries per second, already with about 16 busy connections.
- With 500 active connections, it is still 8,000 at best. By Little's law, each query now takes 500 / 8,000 = 62 ms and not 2 ms.

```bars
16 active connections: 2 ms per query
100 active connections: 12.5 ms per query
500 active connections: 62.5 ms per query
```

More connections do not add capacity. They move the queue from the pool into the database, where it also costs memory and lock time. Start with about 2 connections per core plus a few for disk waits, here 30 to 40 **for all app servers together**, and measure.

```real
Where: A company with 40 small services and one shared PostgreSQL server. Each service has a pool of 20, "to be safe".
Problem: At the peak, 800 connections are open and hundreds are active. Every query gets slower, so requests hold connections longer, so more connections become active. The database is at 100% CPU and does less useful work than before.
Fix: Put PgBouncer in transaction mode in front, with some tens of server connections. Requests that do not get one wait outside, which costs nothing.
Problem: After the change, one service sometimes shows data in the wrong language. It used `SET` once per connection, and in transaction mode the next user inherits it.
Fix: Use `SET LOCAL` inside the transaction, or pass the value in the query. Search the code for `SET`, `LISTEN` and session locks before you switch.
Story: OpenAI described running ChatGPT's PostgreSQL with one primary and nearly 50 read replicas. In its benchmark, PgBouncer cut the average time to get a connection from 50 ms to 5 ms. | https://openai.com/index/scaling-postgresql/
```

@@lesson Object storage from the inside: parts, erasure coding, consistency
**Object storage** (Amazon S3, Google Cloud Storage, Azure Blob, MinIO) stores whole objects under a key, over HTTP. There is no "write 100 bytes in the middle". You replace an object, or you do not. This limit is what makes it so large and so cheap.

## Object, file or block?
| | Block volume | File system | Object store |
|---|---|---|---|
| Unit | 4 KB block | File, any byte range | Whole object |
| Access | One machine, usually | Mounted by several | HTTP from anywhere |
| First byte | About 1 ms | About 1 to 10 ms | Tens of milliseconds |
| Change in place | Yes | Yes | No |
| Size limit | Per volume | Per file system | Practically none |
| Use | Databases | Shared folders | Images, video, backups, data lakes |

## The parts inside
Four parts work together. The client talks only to the first one:

- **Front end**: stateless servers, which means that they keep no data between two requests. They check the signature, split and join the data, and compute checksums.
- **Metadata index**: a huge sorted key-value store. It maps bucket + key + version to size, checksum and the places of the pieces. This is the hard part of the system.
- **Placement**: decides which disks in which zones get the pieces.
- **Storage nodes**: append pieces into large files on many disks. Millions of small objects share one big file, so the disk does not need one file per object.

**PUT, step by step**

1. Check the request and stream the body, with a checksum.
2. Cut it into chunks, encode each one (see below), and send the pieces to different racks and zones.
3. Wait until enough pieces are durable.
4. Write the metadata record. **This is the commit.** Before it, nobody can see the object.
5. Answer 200.

If the server dies between 3 and 4, some pieces have no owner. A background job finds and deletes them.

Here is one upload that works, and one that breaks off:

```graph
node Client 0 0 user
node Front end 0 1 server
node Placement 1 0
node Storage nodes 1 1 store
node Metadata index 1 2 store
Client -> Front end
Front end -> Placement
Front end -> Storage nodes
Front end -> Metadata index
step The client uploads a photo. The front end checks the request and cuts the data into pieces. | Client -> Front end: PUT a.jpg | Front end: pieces of a.jpg
step The front end asks where the pieces should go. Placement names disks in different racks and zones. | Front end -> Placement: where to? | Placement -> Front end: these disks
step The pieces are stored and durable. But a GET for a.jpg still finds nothing, because the index does not know it. | Front end -> Storage nodes: pieces | Front end: - | Storage nodes: *pieces of a.jpg
step The front end writes the metadata record. This is the commit: from now on, everybody can read a.jpg. | Front end -> Metadata index: a.jpg is here | Storage nodes: pieces of a.jpg | Metadata index: *a.jpg
step Only now does the client get its 200. | Front end -> Client: 200 OK | Metadata index: a.jpg
step The next upload is b.jpg. The pieces are stored, and then the front end dies before the commit. | Client -> Front end: PUT b.jpg | Front end -> Storage nodes: pieces | Storage nodes: pieces of a.jpg, !pieces of b.jpg | !Front end
step The index has no record of b.jpg, so nobody ever sees half a photo. A background job deletes the pieces. | Storage nodes: pieces of a.jpg | *Metadata index
```

**GET**: look up the key in the index, fetch the pieces, check the checksum, send. If a piece is missing or damaged, use the others and repair it in the background.

A "folder" does not exist. `photos/2026/a.jpg` is one key, and listing a prefix is a range scan in the sorted index. Therefore renaming a "folder" with a million objects means a million copies and deletes.

## Replication or erasure coding
How do you survive dead disks? The simple way is three copies: 1 PB of data needs 3 PB of disk.

**Erasure coding** cuts the data into k pieces and calculates m more. **Any** k of the k + m pieces are enough to rebuild everything. The smallest example is k = 2, m = 1 with **XOR**, which gives 1 if two bits are different and 0 if they are equal:

```cells
Data A: 1, 0, 1, 1
Data B: 0, 0, 1, 0
Parity P = A xor B: *1, *0, *0, *1
B is lost, A xor P: *0, *0, *1, *0
```

Real systems use Reed-Solomon codes, which allow more than one lost piece.

| Scheme | Disk per byte | Pieces that may be lost | 1 PB needs |
|---|---|---|---|
| 3 copies | 3.0 | 2 | 3 PB |
| 10 + 4 | 1.4 | **4** | 1.4 PB |
| 17 + 3 (Backblaze) | 1.18 | 3 | 1.18 PB |

So why would anybody still use copies?

- **Repair.** A lost copy is read from one other copy. A lost piece in 10 + 4 needs **10** pieces to be read over the network. One dead disk of 20 TB then causes about 200 TB of traffic.
- **Small objects.** A 1 KB object in 14 pieces is mostly overhead. They are packed together first, or copied.
- **Latency.** A read waits for the slowest of 10 disks, not for one. Systems ask for a few extra pieces and use the first 10.

Typical: copies for new and hot data, erasure coding for warm and cold data.

## Consistency
Since December 2020, S3 gives **strong read-after-write consistency**. After a successful PUT or DELETE, each GET and LIST shows the new state. An update of one key is atomic: a reader gets the old object or the new one, never a mix.

What you do **not** get:

- No transaction over several keys.
- No lock. Of two PUTs at the same time, the later timestamp wins, and the other one is silently lost.

For the second problem, there are **conditional writes**. `If-None-Match: *` means "only if the key does not exist", and `If-Match` with an ETag (a version tag of the content) means "only if nobody changed it since I read it". A failure gives 412 (sometimes 409, if another request for the same key runs at that moment: then try again). This is optimistic locking, and table formats and job systems use it to commit safely without a database.

## Large files: multipart upload
```seq
App -> S3: CreateMultipartUpload
S3 --> App: upload id
App -> S3: part 1, part 2, part 3 in parallel
S3 --> App: an ETag for each
note: part 2 fails, and only part 2 is sent again
App -> S3: CompleteMultipartUpload with all ETags
note: only now the object exists
```

The limits of S3: up to 10,000 parts, each from 5 MiB to 5 GiB (the last may be smaller). 10,000 x 5 GiB = 48.8 TiB, which is the largest object.

**Choose the part size.** A video of 100 GB with parts of 5 MiB would need 100,000,000,000 / 5,242,880 = 19,074 parts. That is above 10,000, and the upload fails near the middle. Use 16 MiB: 5,961 parts.

If an upload is never completed, its parts stay, invisible in listings, and you pay for them. Add a rule that aborts incomplete uploads after some days.

## Lifecycle and classes
Colder classes cost less per GB and more per read, and some need minutes or hours before the first byte. **Lifecycle rules** move or delete objects by age: standard for 30 days, infrequent access until day 180, then archive. Check two things before: a minimum storage time that is billed anyway, and a price per object for the move. For billions of tiny objects, moving can cost more than it saves.

**Versioning** keeps the old object when it is overwritten or deleted. It protects against bugs in your code, which erasure coding does not. Without a rule that expires old versions, the bill grows for ever.

> In a design interview: "Files go to object storage. The database keeps the key, size, checksum and owner. The client uploads directly with a pre-signed URL. A row is marked ready only after the upload is confirmed, and a job removes objects without a row."

```real
Where: A photo app. Users upload directly to object storage, and the database has one row for each picture.
Problem: The bill is 40% higher than the sum of all visible objects. Phones lose their connection during large uploads, and the parts of unfinished uploads have been collecting for two years.
Fix: A lifecycle rule that aborts incomplete multipart uploads after 7 days, and one that expires old versions. Compare the billed bytes with the database once a month.
Problem: Two workers update the same JSON file with "read, change, write". Now and then, one of the changes is missing.
Fix: Write with `If-Match` and the ETag from the read, and repeat on 412. Better, write one object per event, or keep this state in a database.
Story: Facebook built f4 for photos and videos that are read less often. It stored over 65 PB of data in 2014. It cut the effective number of copies from 3.6 to 2.8 and then 2.1 with erasure coding, which saved over 53 PB of disk. | https://files.usenix.org/s3fs-public/cdn/osdi14-paper-muralidhar.pdf
```

@@lesson Backups, silent corruption and schema changes on a live table
Replication, RAID and erasure coding protect against dead hardware. They do not protect against `DELETE` without `WHERE`: that is copied to every replica within a second. This lesson is about the days when the data itself is wrong.

## Three kinds of protection
| Danger | Replica | Snapshot, backup | Log archive |
|---|---|---|---|
| A disk or machine dies | **Yes** | Yes, slowly | Yes, slowly |
| Wrong DELETE or a bug | No | Yes, to the last backup | **Yes, to the second before** |
| A page is silently damaged | Often not | Only if the backup is older | Yes |
| Account deleted or ransomware | No | Only in another account | Only in another account |

## Logical and physical backup
- **Logical** (`pg_dump`, `mysqldump`): SQL statements or rows. Works between versions, and one table can be restored. Slow for large data, because every index must be built again.
- **Physical** (`pg_basebackup`, Percona XtraBackup, volume snapshots): a copy of the files. Fast, same major version only, and always everything.

A physical backup is copied while the database is writing, so the copied files are not from one moment. That is fine: the copy together with the log from that time is brought to a consistent state by the same redo as after a crash.

## Point-in-time recovery
**PITR** = a base backup (a physical copy of all files) plus all log files since then. To undo a mistake at 14:32:

1. Restore the base backup from 02:00 on a **new** server.
2. Tell it to replay the archived log up to 14:31:50.
3. Check the data. Copy the missing rows back, or switch over.

**How long does it take?** This is your **RTO** (time until you work again). 2 TB from object storage at 200 MB/s is 2,000,000 / 200 = 10,000 seconds: 2.8 hours. Then 12.5 hours of log must be replayed. If it replays 5 times faster than it was written, that is 2.5 hours more. So more than 5 hours, although "we have backups":

```timeline
unit h
Base backup: 2-3 copy of the files
Log archive: 2-15 every change, sent all the time
Main database: 2-14.5 works normally; 14.5-20.3! rows are missing
New server: 15-17.8 loads the backup; 17.8-20.3 replays the log
step 2 The base backup copies all files, while the database keeps working.
step 8 Each change is also sent to the log archive. Backup and log together cover every moment since the backup ended.
step 14.5 The wrong DELETE runs. A replica repeats it within a second, so it cannot help.
step 15 Somebody has noticed it. A new server starts to load the base backup, which takes 2.8 hours.
step 17.8 The files are there, as they were in the night. Now the server replays the log of the day.
step 20.3 It stops at 14:31:50, just before the mistake. The missing rows can be copied back.
```

If this is too long: take base backups more often, use snapshots of the volume, or keep a **delayed replica** that is always one hour behind.

The **RPO** (how much you may lose) is the age of the last archived log. PostgreSQL sends a log file when its 16 MB are full. On a quiet system that can take hours, so set `archive_timeout`, or stream the log.

## A backup that was never restored is a hope
- Restore **automatically**, every week, on an empty machine. Run some queries: number of rows, newest order.
- Measure how long it takes, and write the number down.
- Alert when the newest backup is too old **or too small**. A job that writes a file of 0 bytes also ends without an error.
- Rule **3-2-1**: three copies, on two kinds of storage, one of them elsewhere, best in another account that the app cannot delete from.

## Silent corruption
Disks, controllers, cables, memory and firmware sometimes return wrong bytes without an error. This is called **bit rot**. The disk says "OK", and only a checksum can prove otherwise.

```flow
Write: compute a checksum and store it in the page > Read: compute again > Different: do not use the page > Take it from a replica or a backup
```

- PostgreSQL has page checksums, on by default for new clusters since version 18. InnoDB has them by default.
- A checksum **detects**. Only a second copy **repairs**.
- Data that nobody reads is never checked. So a **scrub** reads everything from time to time. ZFS, Ceph and object stores do it. For PostgreSQL with checksums on, `pg_basebackup` checks the pages that it copies, and `pg_checksums` checks a stopped copy. A full `pg_dump` reads only the tables, not the user indexes.
- A checksum computed by the database does not find a value that was wrong before it arrived. For files, let the client send its own checksum with the upload.

## Schema changes: which lock, how long?
The SQL topic explains expand and contract, and the lock queue that turns a short lock into an outage. Here is what happens inside. Three ways exist to change a table:

1. **Only the catalog**, the internal list of all tables and columns. "Column `note` exists now. Old rows do not have it, so return the default." Milliseconds for any table size.
2. **Scan.** Read all rows to check a new rule, such as `NOT NULL`.
3. **Rewrite.** Write every row again in the new format. Needs hours, and space for a second copy.

| Change | PostgreSQL | MySQL 8.4 |
|---|---|---|
| Add a column | Catalog only, also with a constant default | `INSTANT` |
| Drop a column | Catalog only, space stays used | `INSTANT` |
| Change `int` to `bigint` | Rewrite, blocks everything | `COPY`, blocks writes |
| Add an index | `CREATE INDEX CONCURRENTLY` | `INPLACE`, writes continue |
| Add `NOT NULL` | First `NOT VALID` (since 18), then `VALIDATE` | Rebuild in place |

In MySQL, write the algorithm into the statement: `ALTER TABLE t ADD COLUMN c INT, ALGORITHM=INSTANT`. If it is not possible, the statement fails at once and does not lock you out for an hour. MySQL 8.4 allows 64 instant changes per table before it must be rebuilt.

**How an index is built without blocking.** `CREATE INDEX CONCURRENTLY` works in steps:

1. Enter the index in the catalog as "not ready", and wait for transactions that are changing the table.
2. Read the table and build the index. Writes do not maintain it yet.
3. Mark it as "ready". From now on, every write also updates it. Wait again for running transactions.
4. Read the table a second time and add the rows that were missed.
5. Wait until no old snapshot is left, and mark the index as valid. Now queries may use it.

If it fails, an **invalid** index stays. Queries ignore it, but writes still pay for it. Drop it and start again. And because it waits for old transactions, one forgotten session can hold it up for ever.

**How a big rewrite is done online.** Tools such as gh-ost and pt-online-schema-change (MySQL) and pg_repack (PostgreSQL) share one idea:

```flow
Create an empty new table > Copy old rows in small batches > Apply new changes as well > Swap the names in one short lock
```

pt-online-schema-change catches new changes with triggers, and gh-ost reads them from the binlog, so it can pause without loading the table.

> For system design, add one sentence to every design with a database: "Backups are physical plus the log archive, restored automatically each week. We can go back to any second of the last 14 days, in about X hours."

```real
Where: A clinic software company with one database, a replica, and a nightly dump to object storage. The dump has been running for three years.
Problem: A migration deletes the wrong 30,000 appointments. The replica has the same hole one second later. The last dump is 19 hours old, and nobody has ever measured the restore: it takes 9 hours.
Fix: Add a log archive for point-in-time recovery. Restore weekly on a test server by a job, with a check of the newest rows, and put the duration on the dashboard.
Problem: A page of a rarely used table is damaged. It is found eight months later in a yearly report, and all backups are only 30 days old.
Fix: Turn on checksums, read everything once a month (a new `pg_basebackup` does it and checks each page), and keep some monthly backups for a year.
Story: In March 2012 a deletion pipeline of Google Music removed about 600,000 audio references by mistake. The team recalled over 5,000 tapes and restored about 1.5 petabytes. Around 161,000 of the tracks had never been backed up and needed other ways. | https://sre.google/sre-book/data-integrity/
```

@@lesson Build a tiny storage engine: append-only log and hash index
Nothing teaches storage like writing it. In about 80 lines you get a key-value store that survives a crash. The design is called **Bitcask**, after the engine that Riak used. It combines three ideas from the earlier lessons: append to a log, keep an index in memory, and compact.

## The design
```graph
node put and get 0 0.5 user
node Index in memory 2 0
node Log file 2 1 store
put and get -> Index in memory: key to position
put and get -> Log file: append, or read once
```

- **Write**: append a record to the end of the file. Then remember in a hash map where the value is.
- **Read**: find the position in the hash map, and read exactly there. At most one disk read.
- **Delete**: append a tombstone.
- **Limit**: all **keys** must fit into memory. The values need not.

## The record
```fields
crc:4, key length:4, value length:4, key:8, value:12
```

The header has 12 bytes. The **CRC** is a checksum over everything after it. A value length of -1 means "deleted".

## The code
```python
import os, struct, zlib

HEAD = struct.Struct("<IIi")          # crc, key length, value length (-1 = deleted)

class TinyKV:
    def __init__(self, path):
        self.path, self.index = path, {}       # key -> (offset of value, length)
        if os.path.exists(path + ".tmp"):      # a compaction that never finished
            os.remove(path + ".tmp")
        self.f = open(path, "a+b")
        good = self._load()
        self.f.truncate(good)                  # cut the torn tail before appending
        self.f.seek(0, os.SEEK_END)

    def _load(self):
        self.f.seek(0)
        pos = 0
        while True:
            head = self.f.read(HEAD.size)
            if len(head) < HEAD.size:
                return pos
            crc, klen, vlen = HEAD.unpack(head)
            body = self.f.read(klen + max(vlen, 0))
            if len(body) < klen + max(vlen, 0) or zlib.crc32(head[4:] + body) != crc:
                return pos
            key = body[:klen]
            if vlen < 0:
                self.index.pop(key, None)
            else:
                self.index[key] = (pos + HEAD.size + klen, vlen)
            pos += HEAD.size + len(body)

    @staticmethod
    def _record(key, value):
        body = key + (value or b"")
        rest = struct.pack("<Ii", len(key), -1 if value is None else len(value))
        return struct.pack("<I", zlib.crc32(rest + body)) + rest + body

    def _append(self, key, value):
        pos = self.f.seek(0, os.SEEK_END)
        self.f.write(self._record(key, value))
        self.f.flush()                         # program buffer -> page cache
        os.fsync(self.f.fileno())              # page cache -> device
        return pos

    def put(self, key, value):
        pos = self._append(key, value)
        self.index[key] = (pos + HEAD.size + len(key), len(value))

    def delete(self, key):
        if key in self.index:
            self._append(key, None)            # a tombstone
            del self.index[key]

    def get(self, key):
        if key not in self.index:              # a miss costs no disk read
            return None
        pos, size = self.index[key]
        self.f.seek(pos)
        return self.f.read(size)

    def compact(self):
        with open(self.path + ".tmp", "wb") as out:
            for key in self.index:
                out.write(self._record(key, self.get(key)))
            out.flush()
            os.fsync(out.fileno())             # the new file is safe first
        self.f.close()                         # Windows cannot replace an open file
        os.replace(self.path + ".tmp", self.path)      # atomic switch
        sync_dir(os.path.dirname(os.path.abspath(self.path)))
        self.__init__(self.path)

def sync_dir(path):
    if os.name == "posix":                     # not possible on Windows
        fd = os.open(path, os.O_RDONLY)
        os.fsync(fd)
        os.close(fd)
```

## A run, byte by byte
```python
db = TinyKV("demo.log")
db.put(b"city", b"Pune")       # 12 + 4 + 4 = 20 bytes, at 0
db.put(b"city", b"Delhi")      # 12 + 4 + 5 = 21 bytes, at 20
db.put(b"name", b"Asha")       # 20 bytes, at 41
db.delete(b"name")             # 12 + 4 = 16 bytes, at 61
print(db.get(b"city"), db.get(b"name"))        # b'Delhi' None
```

The log file after each call. The number in front of each record is its position in the file:

```cells
put city, Pune: *0 city=Pune
put city, Delhi: 0 city=Pune (old), *20 city=Delhi
put name, Asha: 0 city=Pune (old), 20 city=Delhi, *41 name=Asha
delete name: 0 city=Pune (old), 20 city=Delhi, 41 name=Asha (old), *61 name deleted
compact: *0 city=Delhi
step The first record goes to the start of the file. The index notes where the value of city is.
step A new value is a new record at the end. The old one stays, but the index now points to the new one.
step Another key, again at the end of the file. The index has two entries.
step Even a delete adds a record, the tombstone. The index forgets name. The file has 77 bytes.
step Compaction writes only what the index still knows into a new file: 21 bytes in place of 77.
```

Before the compaction, the index has one entry: `city`, offset 36, length 5. The offset is 20 + 12 + 4 = 36. Reading 5 bytes there gives `Delhi`. No search, no scan.

## Crash recovery
What if the machine dies in the middle of an append? The file ends with half a record. `_load` reads from the start and stops at the first record that is too short or has a wrong checksum. Then comes the line that beginners forget: **cut the tail off**. Without `truncate`, new records would be written after the garbage, and the next start would stop at the garbage and lose them all. Here the log has one good record of 21 bytes, and the crash comes after 9 of the next 20:

```cells
After the crash: 0 city=Delhi, *21 half a record
No cut, next put: 0 city=Delhi, 21 half a record, *30 name=Asha
No cut, next start: *0 city=Delhi, 21 half a record, 30 name=Asha (lost)
With the cut, next put: 0 city=Delhi, *21 name=Asha
step The machine died in the middle of an append. The end of the file is garbage.
step Without the cut, the next put goes behind the garbage. For now, everything seems to work.
step At the next start, reading stops at the garbage. The good record behind it is never found.
step With the cut, the garbage is removed first. The new record follows the last good one and is found again.
```

The code above was tested in the way that database authors do it, with every possible crash:

1. Write 60 random operations: 1,446 bytes.
2. For each length from 0 to 1,446, cut the file there, open it, and compare. The result must be exactly the operations that were complete. All 1,447 cuts passed.
3. Flip one bit in each of the 1,446 bytes. The damage was found every time, and never returned as a value.
4. Crash just before and just after the rename in `compact`. Both times, all data was there.

## Why compact is safe
| Crash at | Files on disk | At the next start |
|---|---|---|
| While writing the new file | Old log, partial `.tmp` | Delete `.tmp`, use the old log |
| After fsync, before the rename | Old log, complete `.tmp` | The same. Work lost, no data lost |
| After the rename | Only the new log | Use it |

At no moment is there only one incomplete file. Tombstones are dropped here, which is allowed only because **all** data is in this one file. With several files, an older one could still have the key.

## How fast?
On the laptop from the earlier lessons (Python 3.14, Windows, SSD): a `put` with fsync took 0.96 ms, and without it 0.016 ms. So 98% of the time is the fsync. A `get` from memory took below a microsecond.

## What is missing
- **One write per fsync.** Add group commit: collect records for a millisecond, sync once, answer all.
- **One file.** Start a new file at 1 GB, and compact only closed files in the background. Bitcask writes a small **hint file** next to each one, with keys and positions, so that a start need not read all values.
- **No ranges.** A hash map has no order. Keep the keys sorted in memory and write sorted files, and you have an LSM tree.
- **One process and one thread.** Two writers would mix their positions. Use a lock file and a mutex.
- **Damage in the middle.** This engine throws away everything after the first bad record. That is right for a torn end. It is wrong for bit rot in the middle, where a real engine must stop and ask for a replica.

> In an interview, "design a key-value store" can start with exactly this: log, hash map, compaction, recovery. Then add sorted files, replication and sharding as answers to the interviewer's questions.

```real
Where: A device that counts people at the door of a shop. It must keep its counts when somebody pulls the plug, and it has no database.
Problem: The first version rewrites one JSON file for each person. After a power cut the file is empty, and the day is lost.
Fix: Append small records with a checksum. At the start, read up to the last good record and cut the rest. Compact once a night.
Problem: The log is never compacted. After a year, a start takes four minutes, because every record since the first day is read.
Fix: Compact when old records are more than half of the file, and store hint files or snapshots of the index.
Story: The Bitcask paper reports 5,000 to 6,000 writes per second in early tests on a laptop with slow disks, with a dataset more than 10 times larger than memory. Reads need at most one disk seek, and all keys must fit into memory. | https://riak.com/assets/bitcask-intro.pdf
```

@@lesson Choosing storage in a system design interview
"Which database?" is asked in every design round. The weak answer is a product name. The strong answer goes from the **access pattern** to the engine, with one number and one downside. All earlier lessons come together here.

## Five questions, in this order
1. **How is it read?** By key, by range, by many conditions, by text, by distance, or as a sum over millions of rows?
2. **How is it written?** How many per second, new rows or changes, random keys or in time order?
3. **How large, and how large is the hot part?** Does the working set fit into memory?
4. **What must be true together?** One record, several records in one transaction, or nothing?
5. **How does it end?** Deleted one by one, by age, or never?

## The families: engine idea and best use
| Family | Engine idea | Best at | Weak at | Examples |
|---|---|---|---|---|
| Relational | B+ tree pages, WAL, MVCC | Transactions, joins, new questions | Writes beyond one primary | PostgreSQL, MySQL |
| Key-value | Hash or LSM tree, partitioned by key | Lookup by key at any size | Any other question | DynamoDB, RocksDB, Redis |
| Document | B+ tree over whole documents | Nested data read as one | Rules across documents | MongoDB |
| Wide-column | LSM tree, partition key plus sort key | Huge writes, "latest N of X" | Joins, new queries, deletes | Cassandra, ScyllaDB |
| Time-series | Partitions by time, delta encoding | Metrics, dropping old data | Updates | TimescaleDB, InfluxDB, Prometheus |
| Column store | Compressed columns, vectorised | Sums over billions | Single-row changes | ClickHouse, BigQuery |
| Search | Inverted index in segments | Words, ranking, facets | Being the only copy | Elasticsearch, OpenSearch |
| Graph | Records that point to neighbours | Paths of several steps | Sums over everything | Neo4j |
| Vector | HNSW or IVF | Similar meaning | Exact answers | pgvector, Milvus |
| Object | Pieces on many disks, key index | Large files, cheap | Small changes, latency | S3 |

Some details that interviewers ask for:

- **Document**: MongoDB's engine WiredTiger uses B-trees with compressed blocks and a journal. For a small change the engine can keep only the difference in memory and in the journal, but on disk the block with the document is written again.
- **Time-series**: values change little, so the delta of the delta is often 0 and takes one bit. Facebook's Gorilla paper describes this. Old data is dropped as a whole partition, not row by row.
- **Graph**: a relation is stored as a direct pointer (index-free adjacency). "Friends of friends of friends" follows pointers, while SQL does one index lookup per edge. For one or two steps, SQL is fine.

## Numbers to have ready
Orders of magnitude for one common cloud server, for a first estimate:

| Quantity | Roughly |
|---|---|
| Page from the buffer pool | 1 microsecond |
| Random read, local NVMe | 100 microseconds |
| Random read, network volume | 1 ms |
| First byte from object storage | Tens of ms |
| fsync | 0.1 to 1 ms on server SSDs, 1 to 3 ms on network volumes |
| Simple transactions per second, one primary | Thousands to some tens of thousands |
| Bloom filter | 10 bits per key, 0.8% wrong |
| B+ tree height | 4 levels for 100 million rows |

## Decision guide
```tree
Large files, read as a whole | object storage, key in the database
Records
  Need transactions over several records | relational
  Lookup only by key, very many writes | key-value or wide-column (LSM)
  Newest N of one owner, huge volume | wide-column, or relational clustered by owner
  Sums over many rows | column store, fed by CDC
  Words, typos, ranking | search engine, fed by CDC
  Similar meaning | vector index, first inside the database you have
Values with a time, deleted by age | time partitions, FIFO or a time-series engine
```

The default is **one relational database**, until a number says no. Each extra store brings its own backups, alerts, and a pipeline that can fall behind.

## Worked example: measurements from 100,000 devices
**"Each device sends a value every 10 seconds. We show the last 24 hours of one device, and a daily average for all. Data is kept for one year."**

1. **Writes**: 100,000 / 10 = 10,000 per second.
2. **Size**: 100 bytes each: 1 MB/s, 86.4 GB per day, 31.5 TB per year before compression.
3. **Read A**: one device, 24 hours: 8,640 values. If they are stored in arrival order, they are spread over 8,640 pages. At 0.1 ms each that is 0.9 seconds. If they are **sorted by (device, time)**, they are 8,640 x 100 bytes = 0.86 MB in a row: some milliseconds.
4. **Read B**: an average over 864 million values per day. Only one column is needed.
5. **End**: delete by age, so whole partitions.

Pages touched for read A, by the order of the rows (4 KB pages, 40 rows each when sorted):

```bars
log
Stored by arrival: 8,640 pages
Sorted by device and time: 216 pages
```

How do the engines look?

| Option | Write | Read A | Read B | Verdict |
|---|---|---|---|---|
| One B+ tree on (device, time) | Works: one hot leaf (the page where its new rows go) per device, 100,000 x 8 KB = 0.8 GB in memory. But much log, and many half-full leaves | Good | Slow, reads all columns | No, mainly for B and the size |
| Heap with BRIN on time | Cheapest | Bad, all devices are mixed | Slow | No |
| LSM tree, key (device, day) + time | Sequential | Good, one partition | Slow | Good for A |
| Column store, sorted by (device, time) | In batches | Good | **Good** | Good for both |

```graph
node Devices 0 0 user
node Queue 1 0 queue
node Workers 2 0
node Column store 3 0 store
node PostgreSQL 2 1 store
Devices -> Queue: 10,000 per s
Queue -> Workers: batches
Workers -> Column store: 10,000 rows
Workers -> PostgreSQL: who owns it?
```

**Answer to give**: "Devices send to a queue. Workers write batches of 10,000 rows into a column store with daily partitions, sorted by device and time. Delta encoding should bring 31.5 TB to a few TB; I would measure the factor. Old days are dropped as partitions. The list of devices and their owners stays in PostgreSQL. The downside is that new values are visible some seconds late."

## Sentences that show depth
- "The primary key decides which rows are neighbours, so I choose it for the most frequent read."
- "Search and analytics are **derived** data. I can rebuild them from the primary, so I do not back them up in the same way."
- "I accept losing 200 ms of clicks, so I commit them asynchronously. For payments, each commit waits for the disk and one replica."
- "This table grows by 86 GB a day. Deleting by row would be as much work as inserting, so I partition by day."

## Mistakes
1. "NoSQL, because it scales", without a number. 500 writes per second fit on a laptop.
2. Files in database rows. They fill the buffer pool, the log and the backups.
3. A search engine as the only copy of the data.
4. Forgetting how data is deleted.
5. Choosing by the average and not by the hottest key.

```real
Where: A start-up designs the back end of a fitness app: users, subscriptions, workouts, photos, a leaderboard and a feed. It has 5,000 users.
Problem: The first plan has six databases, one for each family above. Three people must run, upgrade and back up all of them, and most of the bugs are differences between the copies.
Fix: PostgreSQL for everything except photos, which go to object storage. Write down the number at which each part would move out, such as "search moves when full text takes over 200 ms".
Problem: Two years later the workout samples, one per second, are 95% of the database. Backups take all night, and vacuum runs without end on data that never changes.
Fix: Move only the samples, by month, to compressed column files on object storage. The rest stays where it is. The split follows the access pattern and not the fashion.
```

@@lesson Mock interview: storage engines
Answer aloud before you read. The interviewer goes one level deeper with each question.

## Chain 1: "Saved" means what?
**Your service answers "saved" to the user. What has happened by then?**
The database has written the commit record to its log and called fsync. The changed page itself is still only in memory.

**The server loses power one millisecond later. Is the data there?**
Yes. At the restart, the database reads the log from the last checkpoint and repeats the change on the page.

**Why not write the page itself at commit?**
A transaction changes several pages in different places. The log is one append, and many commits share one fsync. The page can collect more changes and is written once.

**I set `synchronous_commit = off`. What changes?**
The answer comes before the fsync. A crash can lose the last commits, up to about 0.6 seconds. The database stays consistent. That is very different from `fsync = off`, which can destroy it.

**And if the disk itself dies?**
Then the log on it is gone too. For that I need a second machine: a synchronous replica for no loss, and backups for mistakes.

A weak answer: "The data is in the database, so it is safe," with no word about the log.

## Chain 2: the slow insert
**Inserts into a table with 200 million rows were fast and now are slow. The primary key is a UUID v4. What do you think of?**
Random keys touch random leaves. From the start, that meant more dirty pages and more log than needed. But the pages were in memory, so nobody noticed. Now the index is larger than the memory, and each insert must also wait for a read from disk.

**How do you prove it?**
I compare the size of the index with the buffer pool, and look at the physical reads during inserts. I expect many reads for a workload that only writes.

**How do you fix it?**
UUID v7 for new rows. They go to the right end of the index, so the active part is small. Old rows can keep their ids.

**Would an LSM engine fix it too?**
Yes, random writes are its strength. But I would not change the database for a key format. It has costs: compaction, and slower range scans.

**Does v7 have a downside?**
The id shows when it was created. And at extreme rates, all inserts fight for the same last page.

A weak answer: "Add an index." Each index makes inserts slower.

## Chain 3: the table that never shrinks
**A PostgreSQL table has 1 million rows and takes 80 GB. Why?**
Bloat. Updates and deletes leave dead versions, and vacuum has not kept up.

**Autovacuum is on. Why did it not help?**
Something holds an old snapshot: a transaction that wrote something and was never finished, a long report, or an unused replication slot. Vacuum may not remove what that snapshot could still see.

**You end that session. Is the file small now?**
No. Vacuum makes the space free for new rows, but the file stays large. To shrink it, the table must be rewritten: `pg_repack`, or `REPACK (CONCURRENTLY)` in version 19. `VACUUM FULL` blocks all reads and writes.

**Would MySQL have the same problem?**
In another form. InnoDB keeps old versions in the undo log. A long transaction makes the undo chains long, and reads slow, but the table itself does not grow in the same way.

A weak answer: "Run `VACUUM FULL` every night."

## Chain 4: design a key-value store
**Store 1 billion keys with values of 1 KB on one node. Many writes. What do you build?**
1 TB of data. An LSM tree: write-ahead log, memtable, sorted files, compaction.

**How many disk reads for one get?**
About one. The index blocks and Bloom filters are in memory. With 10 bits per key, the filters need 1.25 GB and are wrong in 0.8% of the cases.

**And for a key that does not exist?**
Nearly zero. The filters say no in each file.

**The client writes 50 MB/s. What does the disk see?**
With levelled compaction and a write amplification of, say, 20, about 1,000 MB/s. If the disk cannot do that, files collect in level 0 and writes stall. I could use tiered compaction, which writes less and needs more space.

**A user deletes a key. When is it really gone?**
First there is only a tombstone. The value is gone when compaction has reached the deepest file with that key. If the law asks for a deadline, I must force compaction or delete an encryption key.

A weak answer: "A hash map with a file," with no idea what happens after a crash.

## Chain 5: pictures
**Where do you store 500 TB of user photos?**
In object storage, with the key and metadata in the database.

**The storage team offers 3 copies or erasure coding 10 + 4. Compare.**
Copies need 1.5 PB and survive two losses. 10 + 4 needs 700 TB and survives four. Repair is more expensive with 10 + 4, since ten pieces are read for one that is lost.

**The upload works, and then your service crashes before it writes the row.**
There is an object without an owner. I write the row first with the state "uploading", and set "ready" after the upload. A job cleans up what stays in "uploading" for a day.

A weak answer: "In the database as BLOB, then the transaction covers it." It is true for the transaction, and very expensive for memory, log and backups.

## Chain 6: the restore
**You have a replica. Why do you need backups?**
A wrong DELETE reaches the replica at once.

**The mistake was at 14:32. What can you do?**
Restore the last base backup on a new server, and replay the archived log until just before 14:32.

**How long does that take?**
For 2 TB at 200 MB/s, about 2.8 hours for the copy, plus the replay. I would know the exact number, because we restore every week.

**The business says 30 minutes at most.**
Then I add a delayed replica that is one hour behind, or volume snapshots. For most mistakes, I only need to copy some rows back.

A weak answer: "We have never needed it."

## How to use this
Each chain goes from a product to a mechanism: log, page, version, file, piece. When you feel lost, ask yourself: where are the bytes now, and what happens if the power goes out at this moment?

@@quiz
? A program calls write(), gets no error, and is killed with kill -9 one second later. The machine keeps running. Is the data in the file?
- No, fsync was never called
+ Yes, the kernel holds it in the page cache
- Only if the file was opened with O_DIRECT
- Only the first 4 KB
! Process death does not touch the page cache. Only an OS crash or a power cut before writeback loses it.
? Why does an SSD copy pages that no program has asked it to copy?
- To keep two copies of each page in case one of the chips fails
- To sort the data by block number
- To warm up its internal cache
+ To free an erase block that still has valid pages
! Flash is erased in large blocks. Valid pages must move out first. That is garbage collection, and it causes write amplification.
? A gp2 style volume of 200 GiB has a baseline of 600 IOPS and 5.4 million credits. How long can it run at 3,000 IOPS?
- 30 minutes
+ 37.5 minutes
- 2.5 hours
- Without a limit
! It uses 3,000 - 600 = 2,400 credits per second. 5,400,000 / 2,400 = 2,250 seconds, which is 37.5 minutes.
? You write a temporary file and rename it over the old one, without fsync. What can a power cut leave behind?
+ The new name with empty or partial content
- Always the old file, complete
- A mix of old and new lines
- Two files with the same name in one directory
! The rename can become durable before the data. fsync the file first, then rename, then fsync the directory.
? On Linux, fsync returns an I/O error. What is the safe reaction of a database?
- Call fsync again until it succeeds
- Ignore it, because the drive will retry by itself
+ Stop and recover from the log
- Switch to O_DIRECT and continue
! The kernel may have marked the failed pages as clean, so a second fsync can report success although the data is lost.
? Why does an index entry point to a slot and not to a byte position in the page?
- A slot is shorter to store than a number
- Slots are sorted by primary key
- The disk can only address slots and never single bytes in a page
+ Rows can move inside the page without changing any index
! Only the offset in the slot changes when the page is tidied up.
? In InnoDB, the primary key is a 36 character string, and the table has six secondary indexes. What is the hidden cost?
- Secondary indexes can no longer be used for sorting the results
+ Every secondary index entry contains the 36 characters
- Each lookup needs six tree searches
- The rows are stored in no order
! Secondary indexes store the primary key as the pointer to the row, so a long key is copied into each.
? A query reads 2 of 40 equally wide columns over all rows. How much less does a column store read, before compression?
- Half
- 2 times less
- 10 times less
+ 20 times less
! It reads 2/40 of the data. Compression usually makes the difference larger.
? A Parquet file has min and max values per row group, but a filter on customer_id skips nothing. Why?
+ The rows are not sorted by customer_id
- Parquet has min and max only for dates
- The dictionary is too small
- The footer is read last
! With random order, every group contains nearly the full range of customers. Sorting makes the ranges narrow.
? A hit costs 1 microsecond, and a miss adds 100. The hit rate falls from 99% to 98%. The average time per page goes from 2 to about
- 2.02 microseconds
- 2.5 microseconds
+ 3 microseconds
- 98 microseconds
! 1 + 0.02 x 100 = 3. One percent more misses makes it 50% slower.
? A nightly full scan should not push the hot pages out of memory. What does InnoDB do about it?
- It locks the hot pages in memory until the scan has ended completely
+ It inserts new pages in the middle of the list, not at the front
- It runs scans without the buffer pool
- It doubles the pool during a scan
! A page must be used again after a delay before it moves to the young part.
? What does "write-ahead" mean in write-ahead log?
- The log record is sent to the replicas before the commit is answered
- The log is stored on a faster disk
- Pages are written in advance of being changed
+ The log record is on disk before the changed page is
! Otherwise a page on disk could contain a change that no log can explain or undo.
? After a crash, a page on disk has LSN 80. Redo reaches a log record with LSN 60 for this page. What happens?
+ It is skipped, the page already contains it
- It is applied again
- Recovery stops with an error
- The page is set back to LSN 60, and redo continues from there
! The page LSN tells which changes are already in the page. This makes redo safe to repeat.
? Which setting can lose the newest commits after a power cut, but keeps the database consistent?
- fsync = off
- full_page_writes = off
+ synchronous_commit = off
- checkpoint_timeout = 1h
! It only delays the flush of the log. The first two can leave damaged data files.
? One fsync takes 1 ms, but the database commits 20,000 transactions per second. How?
- It does not really call fsync
+ Many commits share one fsync
- Each connection has its own log file on the disk
- The commits are answered by a replica
! This is group commit: all records that are waiting are flushed together.
? A forgotten replication slot exists on a PostgreSQL primary. What is the usual result?
- Replicas become faster
- The buffer pool is flushed
- New transactions become read-only at once
+ Log files are kept until the disk is full
! The slot promises that its consumer can continue. Set max_slot_wal_keep_size as a limit.
? How does a B+ tree get one more level?
- A leaf is filled up to 100%
- The database adds one at each REINDEX
+ The root page splits
- A key longer than one page is inserted
! Splits travel upwards. Only a split of the root adds a level, so all leaves stay at the same depth.
? Why are inserts with random UUIDs suddenly slow, after months without a problem?
+ The index no longer fits into memory
- The UUIDs begin to collide
- The tree becomes unbalanced
- The free space map is full after so many inserts
! Random keys touch leaves all over the index. As soon as these are not cached, each insert needs a disk read.
? A partial index on orders WHERE status = 'open' exists. Which query can use it?
- WHERE customer_id = 7
- WHERE status = 'paid'
- WHERE status <> 'open'
+ WHERE status = 'open' AND created_at < '2026-01-01'
! The query condition must imply the condition of the index.
? In an LSM tree, what happens when you update an existing key?
- The SSTable that contains the key is found and changed in place
+ A new value goes to the memtable, the old one stays in its file
- The old file is deleted at once
- The key is first read and locked on disk
! Files are never changed. Compaction removes the old value later.
? A Bloom filter says "maybe" for a key. What do you know?
- The key is in the file, but perhaps deleted
- The key is not in the file
- The key was deleted
+ Nothing certain, the file must be read
! Only "no" is certain. With 10 bits per key, about 0.8% of the absent keys get a wrong "maybe".
? Which read gets the least help from Bloom filters?
+ All keys between 40 and 60
- A key that does not exist
- A key in the deepest level
- A key that was written long ago
! A filter answers only for one exact key, not for a range.
? Why may a compaction not always drop a tombstone?
- Tombstones contain the value for undo
- They are needed to rebuild the Bloom filter after a crash of the server
+ An older file may still have the key, and it would come back
- They are part of the WAL
! The marker must live until every older copy is gone, also on other replicas.
? The clients send a constant 40 MB/s to an LSM database. After two hours, writes suddenly take seconds. The likely reason?
- The WAL has become too fast
+ Compaction could not keep up, and writes are stalled
- The Bloom filters are full of deleted keys and must be rebuilt
- The root page has been split
! Files collect in level 0 until the engine slows and stops the writers. Short load tests do not show it.
? Compared with levelled compaction, tiered compaction has
- Less space use, but more writing and a much longer recovery time
- Less writing and fewer files per lookup
- The same cost, only in another order
+ Less writing, but more space use and more files per lookup
! Each byte is rewritten fewer times, but several files of similar size can hold the same key.
? A BRIN index on created_at worked well. After a mass update of old rows it does not help. Why?
+ The rows are no longer in time order on disk
- BRIN indexes do not support updates
- The index has become larger than the table
- BRIN needs a primary key
! New versions landed in free pages everywhere, so the ranges of all page groups are wide now.
? Which index serves "documents that contain both words"?
- B+ tree on the text column
- Hash index
+ Inverted index
- BRIN
! It keeps a list of documents for each word, and the two lists are intersected.
? Transaction 200 took its snapshot while 195 was still running. 195 commits. In repeatable read, does 200 see the rows of 195?
- Yes, 195 is smaller than 200
- Yes, as soon as 195 has committed and its log is on disk
- Only after VACUUM
+ No, 195 was in the running list of the snapshot
! The list is fixed when the snapshot is taken. In read committed, the next statement takes a new snapshot and sees them.
? What makes a PostgreSQL update "HOT"?
- The row is in the buffer pool
+ No indexed column changed, and the new version fits into the same page
- It changes only one column, and the new value is not longer than the old
- It runs in its own transaction
! Then no index needs a new entry. BRIN indexes do not count in this rule.
? Autovacuum runs all the time, but the dead rows do not disappear. What do you look for first?
- A missing index
- A full disk
- Too many replicas
+ An old open transaction
! Vacuum must keep every version that the oldest snapshot could still see.
? Why is a rollback of a million updates quick in PostgreSQL and slow in InnoDB?
+ PostgreSQL only marks the transaction as aborted, InnoDB must undo each change
- PostgreSQL has no undo because it cannot roll back
- InnoDB must rebuild all indexes
- PostgreSQL keeps all changes in memory until the commit, so it only has to forget them
! In PostgreSQL the old versions are still in the table. The price is paid later, by vacuum.
? In InnoDB, T1 and T2 both lock the same empty gap with FOR UPDATE, then both insert into it. What happens?
- Both inserts succeed
- T2 waits until T1 commits, then succeeds
+ A deadlock, one of them is rolled back
- The database raises a duplicate key error
! Gap locks do not conflict with each other, but each one blocks the insert of the other.
? What is the difference between a latch and a lock?
- A latch is for reading, a lock is for writing
+ A latch protects a page in memory for microseconds, a lock protects data until the transaction ends
- A latch is a lock on a whole table
- They are two names for the same thing
! Latches belong to the engine. Locks belong to transactions and can be seen in pg_locks.
? work_mem is 100 MB. A query has 3 sorts, and 50 connections run it. What is the worst case?
- 100 MB
- 300 MB
- 5 GB
+ 15 GB
! The limit is per step and per connection: 100 MB x 3 x 50.
? 2% of the rows have brand 'X', 2% have model 'X1', and every X1 is of brand X. What does a planner without extra statistics estimate for both conditions?
+ 0.04%
- 1%
- 2%
- 4%
! It multiplies 2% by 2% as if the columns were independent. The truth is 2%, 50 times more.
? You move an app behind PgBouncer in transaction mode. Which feature breaks?
- Transactions with several statements
- Read-only queries
+ Session advisory locks
- Foreign keys
! The connection can change after each transaction, so nothing that belongs to a session is reliable.
? With erasure coding 6 + 3, how much disk does 600 TB of data need, and how many lost pieces are allowed?
- 1,800 TB and 2
+ 900 TB and 3
- 900 TB and 6
- 700 TB and 1
! 9 pieces are stored for each 6 of data: a factor of 1.5. Any 6 of the 9 are enough.
? Two workers read the same S3 object, change it, and write it back. How do you prevent a lost change?
- S3 locks the key during a PUT
- Read it twice before writing
- Use multipart upload
+ Write with If-Match and the ETag, and repeat after a 412
! This is optimistic locking. Without it, the later write wins silently.
? You have a synchronous replica. Somebody runs DELETE without WHERE. What saves you?
+ A base backup plus the archived log
- The replica
- The page checksums
- The doublewrite buffer
! The replica repeats the DELETE. Point-in-time recovery goes back to the second before.
? In the tiny engine, what goes wrong if the torn tail is not cut off after a crash?
- The old records are read twice
- The index becomes larger than the file
+ New records are written after the garbage and are lost at the next start
- The checksum of all earlier records changes, so the whole file is rejected
! Loading stops at the first bad record, so everything behind it is invisible.
@@qa
? {0-1} What is a page in a database, and why does the database not work with single rows?
! A page is a block of fixed size, 8 KB in PostgreSQL and 16 KB in InnoDB. It is the unit that is read from disk, kept in the buffer pool, and written back.

Devices also work in blocks, and one random read costs nearly the same for 100 bytes as for 8 KB. So the database reads the whole block and hopes that the neighbours are useful too. This is why the order of rows matters: ten rows on one page cost one read, and ten rows on ten pages cost ten.
? {0-1*} What is the write-ahead log, and why is it needed?
! The write-ahead log is a file to which the database appends every change before it changes the data files. A commit is done when its log record is on disk.

It solves two problems:

- **Speed**: one append at the end of a file is much cheaper than writing several pages in different places. Many commits can share one fsync.
- **Crash safety**: after a crash, the database reads the log from the last checkpoint and repeats what is missing in the data files.

The same log is used for replicas, point-in-time recovery and change data capture. The downside is that all data is written at least twice.
? {0-1} What is the difference between flush and fsync?
! Flush moves bytes from the buffer of my process to the page cache of the operating system. After that, a crash of my program loses nothing, but a power cut can. fsync moves them from the page cache to the device and waits.

In Python, I need both: `f.flush()` and then `os.fsync(f.fileno())`. In Java, `FileChannel.force(true)` is the fsync, while `OutputStream.flush()` is not. In C, `fflush` is only the first step, and `fsync(fd)` is the second.
? {0-1} What is a buffer pool?
! It is the database's own cache of pages in memory. A query looks there first. On a hit, no disk is used. On a miss, the database chooses a victim page, writes it back if it is dirty, and loads the wanted page.

If the pages in regular use fit into the pool, the database is fast. When the data grows beyond it, the disk reads rise sharply. I watch the physical reads per second, because a hit rate of 97% sounds good and can still mean many reads.
? {0-1} Why is sequential I/O faster than random I/O, also on an SSD?
! On a hard disk, each random read needs a movement of the arm and half a rotation, about 12 ms. Reading in order needs no movement.

An SSD has no arm, so the difference is smaller. It is still there: the operating system can read ahead, one request can carry many blocks, and the chips work in parallel. For writes, large sequential blocks also leave fewer half-valid erase blocks, so the drive copies less.
? {0-1} What is the difference between row and column storage?
! A row store keeps all columns of a row together. It is best for "load, insert or change one order". A column store keeps all values of a column together. It is best for "sum one column over 500 million rows", because it reads only that column, and equal values compress well.

PostgreSQL and MySQL are row stores. ClickHouse, BigQuery and Parquet files are columnar. Many systems use both, and copy changes from the first to the second.
? {0-1} What is an LSM tree in simple words?
! It is a way to store sorted data without changing files. Writes go to a log and to a sorted table in memory. When the table is full, it is written to disk as a sorted file. A background job merges the files and drops old values.

Writes are fast, because they are sequential. A read may have to look into several files, so each file has a Bloom filter that says "certainly not here" for most of them. RocksDB, Cassandra and ScyllaDB use it.
? {0-1} What is a Bloom filter, and where do databases use it?
! It is a small bit array that can say "certainly not present" or "maybe present". Adding a key sets k bits, chosen by hash functions. When checking, one zero bit proves that the key was never added.

LSM databases keep one per file, so that a lookup does not read files without the key. With 10 bits per key and 7 hashes, about 0.8% of absent keys get a wrong "maybe". It cannot answer range queries, and in the simple form you cannot remove a key.
? {0-1} What is the difference between object storage and block storage?
! Block storage looks like a disk: numbered blocks that one machine can change in place, with about 1 ms or less per request. Databases need it. Object storage keeps whole objects under a key, over HTTP, from anywhere. It is cheap and practically without limit, but the first byte takes tens of milliseconds, and an object can only be replaced as a whole.

So a database runs on block storage, and images, videos and backups go to object storage.
? {1-2*} How does MVCC work in PostgreSQL?
! Every row version has two hidden fields: `xmin`, the transaction that created it, and `xmax`, the one that deleted or replaced it. An UPDATE marks the old version with xmax and writes a new version.

Each query uses a snapshot: which transactions were finished when it was taken. A version is visible if its creator had committed before the snapshot and its deleter had not. So a reader sees a consistent state and never waits for a writer.

- In read committed, each statement takes a new snapshot.
- In repeatable read, the first statement takes one for the whole transaction.

The price is dead versions, which vacuum must remove. A long transaction keeps them alive in all tables.
? {1-2*} What do VACUUM and autovacuum do, and how is VACUUM FULL different?
! VACUUM removes row versions that nobody can see any more, and their index entries. It makes the space free for new rows, updates the visibility map for index-only scans, and freezes old transaction numbers to prevent wraparound. It does not block reads or writes. The file usually keeps its size.

Autovacuum is a background process that starts this when enough rows have changed, by default 50 plus 20% of the table. For big tables I lower the 20%.

VACUUM FULL writes the whole table again into a new file and gives the space back. It blocks all reads and writes meanwhile, so on a live system I use `pg_repack`, or `REPACK (CONCURRENTLY)` in PostgreSQL 19.
? {1-2*} B-tree or LSM tree: how do you choose?
! I compare the access pattern.

- **B+ tree**: data is changed in place. Predictable reads, one or two disk reads per lookup, fast range scans, mature transactions. Weak when random writes hit a data set much larger than memory.
- **LSM tree**: writes are collected and written in order. Very good for many writes and dense on disk. Weak for long range scans and many deletes, and compaction needs a reserve of I/O.

For a typical business application, I take a relational database with B+ trees. For a message history or an event store with heavy writes and lookup by key, I take an LSM engine. I also say that write amplification of levelled LSM trees is not low. Their gain is sequential writing.
? {1-2*} Which index types does PostgreSQL have, and when do you use each?
! The question of the query decides:

| Type | Use |
|---|---|
| B-tree | Equality, ranges, sorting. The default. |
| Hash | Only equality, useful for long values |
| GIN | Many values in one row: full text, `jsonb`, arrays |
| GiST | Boxes and distances: places, time ranges, nearest neighbour |
| SP-GiST | Trees that split the space, such as prefixes of phone numbers |
| BRIN | Very large tables whose order on disk follows the column, such as time |

A GIN index makes writes slower, since one row adds many entries. BRIN is tiny, but it becomes useless if the order on disk is lost.
? {1-2*} What is an index-only scan, and what is a covering index?
! A covering index contains all columns that a query needs. With `INCLUDE`, I can add columns to the leaf without sorting by them. An index-only scan is the plan that uses this and does not read the table.

In PostgreSQL there is a condition. The index does not know which row versions are visible, so the database checks the visibility map. If the page is not marked as all visible, it reads the table anyway. In the plan I look at `Heap Fetches`. If the number is high, the table needs vacuum.
? {1-2*} What are partial and expression indexes?
! A partial index contains only rows that match a condition: `CREATE INDEX ON jobs (created_at) WHERE status = 'open'`. If 1% of the jobs are open, it is about 100 times smaller, and closed jobs cost nothing. The query must contain the same condition. It can also be a unique rule for some rows, such as "one active booking per seat".

An expression index stores the result of a function: `CREATE INDEX ON users (lower(email))`. It works only if the query uses the same expression. MySQL has expression indexes since 8.0, but no partial ones.
? {1-2*} UUID or BIGINT as the primary key?
! `BIGINT` needs 8 bytes and grows, so inserts go to the end of the index. It shows how many rows exist, and the database must create it. A UUID needs 16 bytes and can be created anywhere.

The version matters. **v4** is random: every insert touches another leaf page, so a large index causes many reads and much log. **v7** starts with the time, so it behaves almost like a growing number. It shows the creation time to everybody who sees it.

I use BIGINT inside one database, and UUID v7 when ids are created by clients or several services. In InnoDB the choice is even more important, because every secondary index contains the primary key.
? {1-2*} How do you create an index on a busy table without blocking writes?
! In PostgreSQL with `CREATE INDEX CONCURRENTLY`. The normal form blocks all writes until it is done. The concurrent form reads the table twice, waits for older transactions, and lets reads and writes continue.

Three things to know: it cannot run inside a transaction, so many migration tools need a special setting. If it fails, an invalid index stays, which must be dropped. And a forgotten open transaction makes it wait for ever.

In MySQL, InnoDB builds a secondary index in place while writes continue. I write `ALGORITHM=INPLACE, LOCK=NONE`, so that it fails at once if that is not possible.
? {1-2*} Why do you need a connection pool, and what breaks in transaction mode?
! In PostgreSQL each connection is a process, and opening one costs several round trips. A pool keeps some open. With many app servers, a pooler such as PgBouncer sits in front, so that hundreds of clients share some tens of server connections.

In transaction mode, a server connection belongs to a client only during one transaction. So everything that lives in the session breaks: `SET`, `LISTEN`, session advisory locks, temporary tables that should stay, and SQL `PREPARE`. Prepared statements of the driver work if `max_prepared_statements` is set.

More connections do not make the database faster. With 16 cores, some tens of active connections are usually best.
? {1-2} What exactly happens on COMMIT?
! In PostgreSQL:

1. The changes are already in the pages in the buffer pool, and their log records are in the WAL buffer.
2. COMMIT adds a commit record.
3. The log is written and synced to disk up to this record. If another connection is syncing now, this one may join the next sync.
4. With a synchronous replica, wait for its answer.
5. The transaction is marked as committed, the locks are released, and the client gets OK.

The data pages go to disk later, by the background writer or a checkpoint.
? {1-2} What is a checkpoint, and what happens if it is too frequent or too rare?
! A checkpoint writes all pages that were dirty at its start, and notes the position in the log from which recovery must begin. Older log files can then be reused.

**Too frequent**: the same hot pages are written again and again, and in PostgreSQL each checkpoint starts a new round of full-page images in the log. **Too rare**: more log on disk and a longer recovery after a crash.

On a busy server I raise `max_wal_size` so that checkpoints come from the timer, and I test how long recovery takes.
? {1-2} How does a database recover after a crash?
! It reads the log from the last checkpoint. The classic method, ARIES, has three phases.

1. **Analysis**: which transactions had committed, and which pages may be behind?
2. **Redo**: repeat all changes that are missing. Each page has the LSN of its last change, so records that are already in it are skipped.
3. **Undo**: take back the changes of transactions that did not commit.

InnoDB does redo and undo. PostgreSQL needs only redo, because the versions of an uncommitted transaction are invisible and vacuum removes them later.
? {1-2} What is a torn page, and how do databases handle it?
! A database page is 8 or 16 KB, but a device guarantees at most a smaller block, often 4 KB. If the power goes during the write, half of the page is new and half is old. A log record that says "change byte 100" cannot repair such a page.

PostgreSQL writes the full page into the log at its first change after each checkpoint. InnoDB writes pages first to a doublewrite area and then to their place, so one good copy always exists. A checksum detects the damage. Some file systems and cloud disks give atomic writes of larger blocks, and only then can the protection be switched off.
? {1-2} How do you replace a file so that a crash never leaves it half written?
! I write the new content to a temporary file in the same directory, fsync it, rename it over the old name, and fsync the directory. The rename is atomic, so readers see the old or the new file.

Without the first fsync, the new name can be on disk before the content, and the file is empty after a power cut. Without the directory fsync, the old file may come back. If the state is more than one small file, I use SQLite, which does this correctly.
? {1-2} What are write, read and space amplification?
! They measure what the engine does beyond the request.

- **Write**: bytes written to disk per byte from the user. In a B+ tree, a change of 100 bytes writes a page of 8 KB. In a levelled LSM tree, each byte is rewritten on every level.
- **Read**: blocks read per lookup.
- **Space**: bytes on disk per byte of live data.

An engine can improve two of them at the cost of the third. Tiered compaction, for example, writes less and needs more space and more reads.
? {1-2} How does a delete work in an LSM database, and which problem does it cause?
! It writes a tombstone, a marker that hides older values. The value disappears when compaction merges the marker with all files that contain the key. In Cassandra, the marker also stays at least 10 days by default, so that a replica that was down cannot bring the value back.

Until then, a range read must pass over all tombstones. A queue on such a database becomes slow, because reading the oldest entry walks over all the finished ones. The fix is another data model: partitions by time that are dropped as a whole, or a real queue.
? {1-2} What is a clustered table, and how does it change your choice of primary key?
! The rows are stored in the leaves of the primary key tree, sorted by it. InnoDB always works like this. So the primary key decides which rows are neighbours.

If the main query is "messages of one chat", I use `(chat_id, message_id)` as the key. A page of 50 messages is then one or two disk reads. The key should be short, because each secondary index contains it, and it should not change. Random keys are bad, since inserts go everywhere.

In PostgreSQL the table is a heap, so I get the same effect with a covering index or with partitions.
? {1-2} Why can SELECT * be slow, even with a perfect index?
! It reads columns that I do not need.

- It prevents an index-only scan.
- Large values are stored outside of the row (TOAST in PostgreSQL, overflow pages in InnoDB). `SELECT *` loads and decompresses each of them.
- More bytes go through the network and into the memory of the app.

There is also a risk for the code: a new column changes the result without a warning. I name the columns, at least in lists and hot paths.
? {1-2} How does erasure coding work, and when are copies better?
! The data is cut into k pieces, and m extra pieces are calculated. Any k of them are enough. With 10 + 4, 1 PB needs 1.4 PB of disk and survives four lost pieces. Three copies need 3 PB and survive two.

Copies are better for hot and small data. A read needs one disk, not ten, and a repair reads one copy, not ten pieces over the network. So many systems write new data as copies and convert it later, when it is colder.
? {1-2} What does S3 guarantee when two clients work on the same key?
! After a successful PUT or DELETE, all reads and listings see the new state. An update of one key is atomic, so nobody reads half of an object.

There is no lock. If two clients write at the same time, the last one wins and the other change is lost. For "read, change, write", I send `If-Match` with the ETag and repeat on a 412. For "create only once", I send `If-None-Match: *`. There are no transactions over several keys, so I write the data first and one small pointer object last.
? {1-2} How does a hash join work when the table does not fit into memory?
! Both inputs are split into batches by a hash of the join key. Equal keys land in the same batch. The first batch stays in memory, the others are written to temporary files. Then each batch is joined alone.

So almost all rows go to disk and back once, and the query becomes slower in a sudden step. In PostgreSQL, the plan shows `Batches` greater than 1. I can raise `work_mem` for this query, filter earlier, or select fewer columns. If one key has a large part of the rows, splitting does not help.
? {1-2} Why does the planner choose a bad plan, although the statistics are fresh?
! Fresh statistics are still a sample of single columns.

- **Dependent columns**: for city and state, it multiplies the two shares and gets a number that is far too small. `CREATE STATISTICS` on both columns helps.
- **Skew**: one tenant has 80% of the rows, and a generic plan is shared by all.
- **Functions** in the condition: it has no statistics for the result and uses a fixed guess.
- **Joins**: small errors multiply with each join.

I compare the estimated and actual rows in `EXPLAIN ANALYZE` from the bottom up. The first step with a large difference is where I start.
? {1-2} What is the difference between a physical and a logical backup?
! A logical backup (`pg_dump`, `mysqldump`) contains statements or rows. It works across versions and can restore one table, but restoring a large database takes long, because all indexes are built again.

A physical backup copies the files. It is much faster for large data, needs the same major version, and restores everything. Together with the archived log, it allows recovery to any second. I use physical backups plus the log for disasters, and a logical one for moving data or for a long archive.
? {1-2} How does a time-series database save space and stay fast?
! It uses what is special about the data. New points arrive in time order, are almost never changed, and are deleted by age.

- One partition per period, so old data is dropped as a file.
- Timestamps as the difference of differences: with a regular interval that is 0 and takes about one bit.
- Values compared with the previous one, since they change little.
- Older data is stored as averages per hour (downsampling).

The danger is the number of different series. If someone puts a user id into a label, the index of series becomes larger than the data.
? {2-3*} What is a HOT update, and how does the fill factor help?
! HOT means heap-only tuple. Normally, an UPDATE in PostgreSQL writes a new row version and a new entry in every index. If no indexed column changes and the new version fits into the same page, the old version just points to the new one, and no index is touched. The dead versions in the page can be removed by the next reader, without vacuum.

The fill factor leaves free space in each page. With 85 in place of 100, there is room for the new version. I use it for tables with many updates, and I check the share in `pg_stat_user_tables`. I also avoid indexes on columns that change all the time, because they switch HOT off.
? {2-3*} What is transaction ID wraparound, and how do you prevent it?
! PostgreSQL transaction numbers have 32 bits and are compared in a circle, so only about 2 billion of them can be "in the past". An older row would suddenly look as if it came from the future. Vacuum prevents it by freezing old rows: they are marked as visible to everybody.

If vacuum falls behind, the database first warns and then refuses new writing transactions, to protect the data. At 5,000 writes per second, 2 billion are used in about five days.

I monitor the age of the oldest transaction id per database, alert at some hundred millions, keep autovacuum fast enough on the largest tables, and look for what blocks it: long transactions, old replication slots, prepared transactions.
? {2-3*} How does a database detect a deadlock, and what should the application do?
! It builds a graph of who waits for whom. A circle is a deadlock, and one transaction is rolled back. InnoDB checks at each wait. PostgreSQL checks after one second of waiting, because the check is expensive and most waits end by themselves.

The application must run the **whole** transaction again, including its reads, a few times with a short random pause. To make deadlocks rare, I lock rows in a fixed order, keep transactions short, and make sure that updates find their rows with an index. In InnoDB, a missing index locks far more entries, and gap locks can deadlock even on rows that do not exist.
? {2-3} What stops VACUUM from removing dead rows?
! Every snapshot that could still see them:

- A long query, or an open transaction that has written something or keeps a snapshot (repeatable read, an open cursor).
- A replication slot of a consumer that is gone.
- A replica with `hot_standby_feedback = on` and a long query.
- A prepared transaction that nobody finished.

I look at `pg_stat_activity` (the age of `backend_xmin` and of `backend_xid`), `pg_replication_slots` and `pg_prepared_xacts`. Then I end the cause, and set `idle_in_transaction_session_timeout`, so that it does not happen again.
? {2-3} An LSM database has write stalls. What do you check, and what do you change?
! A stall means that background work cannot keep up. I look at the number of level 0 files, the bytes waiting for compaction, and the disk use.

Then I calculate: user bytes per second x write amplification must stay below what the disk can do, with a reserve. Options are more compaction threads if CPU and disk have room, larger memtables, a stronger codec only at the lowest level, tiered compaction, or a faster disk. If the load comes from a job, I limit its rate or load sorted files directly.

Afterwards I run a load test for hours. In ten minutes, the debt does not show.
? {2-3} Explain gap locks and next-key locks. Which problem do they solve, and which do they create?
! In InnoDB at repeatable read, a locking range read must stop phantoms: rows that another transaction inserts into the range. A record lock covers an existing index entry. A gap lock covers the space before it. A next-key lock is both.

The problem: gap locks do not conflict with each other, but they block inserts. Two transactions both look for a missing row with `FOR UPDATE`, both get the gap, and both wait when they insert. That is a deadlock.

I insert first and handle the duplicate key, or use read committed where the code allows it.
? {2-3} How does PostgreSQL make serializable transactions without blocking readers?
! With serializable snapshot isolation. Each transaction reads from a snapshot. The database remembers what was read, with marks that block nobody. If another transaction writes something that was read, it notes a dependency: the reader must come before the writer.

A transaction with such an arrow in and out may be part of a circle, for which no order exists. Then one transaction is cancelled with error 40001. This finds write skew. It can also cancel harmless ones, so the code needs retries, and transactions should be short and use indexes.
? {2-3} What is the danger of raising work_mem, and how would you do it?
! It is a limit for each sort or hash step, in each connection. 64 MB with four steps and 200 connections can reach 50 GB, and the operating system then kills the database.

I leave the global value small. I find queries that write temporary files, with `log_temp_files` and `EXPLAIN (ANALYZE, BUFFERS)`. First I try an index that delivers the order, or fewer rows. If a report really needs memory, I set it there: `SET LOCAL work_mem = '256MB'` in its transaction, or for its own database role.
? {2-3} The CPU of the database is at 100% with 500 active connections. Would 1,000 help?
! No. With 16 cores, at most 16 queries compute at the same moment. The others wait and take memory, and they hold locks longer. By Little's law, the time per query grows with the number of active connections, while the throughput stays equal or falls.

I would lower the number: a pooler with some tens of server connections, a short waiting time, and a clear error when the queue is too long. Then I look for the queries that use the most total time in `pg_stat_statements`, because less work per query is the only real gain.
? {2-3} How do you change an int primary key to bigint on a table with a billion rows?
! A direct change rewrites the table and blocks it for hours. So in steps:

1. Add a column `id_new bigint`. This is quick.
2. A trigger fills it for new and changed rows.
3. Copy old rows in batches of some thousand, with pauses for vacuum and replicas.
4. Build a unique index on it with `CONCURRENTLY`.
5. Do steps 1 to 4 for every column in other tables that points to it.
6. In one short transaction with a `lock_timeout`: switch the names, the default, the primary key and the foreign keys (as `NOT VALID`). Validate them afterwards.

In MySQL, I use gh-ost or pt-online-schema-change, which do this with a second table. An alert at half of the number range gives the time to do it calmly.
? {2-3} How do you find silent corruption, and what do you do then?
! Page checksums detect it when a page is read. PostgreSQL has them on by default for new clusters since version 18, and so does InnoDB. Pages that nobody reads need a scrub: a regular `pg_basebackup` (it checks the checksums), `pg_checksums` on a stopped copy, or a file system that checks itself.

If I find a bad page, I first stop and make a copy of everything as it is. Then I check the replica, which has its own files, and fail over if it is good. Otherwise I restore from a backup and replay the log. And I look for the cause, because a disk or a memory module that fails once will fail again.
? {2-3} Design the storage for a chat history with 1 billion messages per day.
! I start with the numbers. 1 billion / 86,400 is about 11,600 writes per second on average, perhaps 40,000 at the peak. With 300 bytes each, it is 300 GB per day, or 110 TB per year, times three copies.

The main read is "the newest 50 messages of one chat". So the partition key is `(chat_id, time bucket)`, sorted by message id, newest first. A wide-column store with an LSM engine fits: sequential writes, and one partition per read.

The bucket prevents endless partitions. Deletes are rare and only mark the message, because of tombstones. Pictures are in object storage. Users and memberships stay in a relational database. Search gets its own index through a change stream. The hot spot is a very large public channel: I join equal reads in a service in front of the database.
? {2-3} When would you NOT add another database?
! When the reason is a feature and not a number. Every extra store needs backups, upgrades, monitoring and access rules, and above all a pipeline that copies the data. Most bugs then are "the two do not agree".

PostgreSQL can do full text, JSON, simple queues with `SKIP LOCKED`, geo queries and vectors well enough for a long time. I write down the limit at which a part moves out, for example "search over 200 ms at the 95th percentile". When it is reached, I move this one part, keep the primary as the source of truth, and feed the new store from the log.
? {2-3} How would you build a simple persistent key-value store in an interview?
! I start small and say what each step adds.

1. **Append-only file** with records of checksum, lengths, key and value. Crash-safe, but reads scan everything.
2. **Hash map in memory** from key to position. A read is one seek. All keys must fit into memory.
3. **Recovery**: read the file at the start, stop at the first bad record, cut off the rest.
4. **Compaction**: write live records to a new file, fsync, rename.
5. **Group commit**: one fsync for many writes.

When the interviewer asks for ranges or more keys than memory, I sort: a memtable and sorted files with Bloom filters, which is an LSM tree. For more than one machine, I add partitions and replication of the log.
? {2-3} What is the double-write problem between a database and a search index, and how does the log solve it?
! If the app writes to the database and then to the search index, it can crash between the two. Or two requests arrive in a different order at each. Then they disagree for ever, and nobody notices.

The log of the database already contains each change, in one order. A CDC tool such as Debezium reads it and sends events. If it stops, it continues from its last position. It can deliver an event twice, so the consumer must be idempotent: it uses the row id and ignores older versions.

I monitor the delay, and the size of the log that is kept for the consumer, because a dead consumer can fill the disk of the primary.

@@sources
- PostgreSQL 19 documentation: Write Ahead Log settings | https://www.postgresql.org/docs/current/runtime-config-wal.html
- PostgreSQL 19 documentation: Database page layout | https://www.postgresql.org/docs/current/storage-page-layout.html
- PostgreSQL 19 documentation: TOAST | https://www.postgresql.org/docs/current/storage-toast.html
- PostgreSQL 19 documentation: Heap-only tuples | https://www.postgresql.org/docs/current/storage-hot.html
- PostgreSQL 19 documentation: Routine vacuuming | https://www.postgresql.org/docs/current/routine-vacuuming.html
- PostgreSQL 19 documentation: Vacuum settings | https://www.postgresql.org/docs/current/runtime-config-vacuum.html
- PostgreSQL 19 documentation: Resource settings | https://www.postgresql.org/docs/current/runtime-config-resource.html
- PostgreSQL 19 documentation: Explicit locking | https://www.postgresql.org/docs/current/explicit-locking.html
- PostgreSQL 19 documentation: Transaction isolation | https://www.postgresql.org/docs/current/transaction-iso.html
- PostgreSQL 19 documentation: Multicolumn indexes and skip scan | https://www.postgresql.org/docs/current/indexes-multicolumn.html
- PostgreSQL 19 documentation: CREATE INDEX | https://www.postgresql.org/docs/current/sql-createindex.html
- PostgreSQL 19 documentation: GIN indexes | https://www.postgresql.org/docs/current/gin.html
- PostgreSQL 19 documentation: BRIN indexes | https://www.postgresql.org/docs/current/brin.html
- PostgreSQL 19 documentation: PREPARE and plan choice | https://www.postgresql.org/docs/current/sql-prepare.html
- PostgreSQL 18 release notes | https://www.postgresql.org/docs/release/18.0/
- PostgreSQL 19 release notes | https://www.postgresql.org/docs/release/19.0/
- PostgreSQL wiki: Fsync errors | https://wiki.postgresql.org/wiki/Fsync_Errors
- MySQL 8.4 manual: What is new, changed defaults | https://dev.mysql.com/doc/refman/8.4/en/mysql-nutshell.html
- MySQL 8.4 manual: InnoDB buffer pool | https://dev.mysql.com/doc/refman/8.4/en/innodb-buffer-pool.html
- MySQL 8.4 manual: InnoDB locking | https://dev.mysql.com/doc/refman/8.4/en/innodb-locking.html
- MySQL 8.4 manual: InnoDB multi-versioning | https://dev.mysql.com/doc/refman/8.4/en/innodb-multi-versioning.html
- MySQL 8.4 manual: Doublewrite buffer | https://dev.mysql.com/doc/refman/8.4/en/innodb-doublewrite-buffer.html
- MySQL 8.4 manual: Online DDL operations | https://dev.mysql.com/doc/refman/8.4/en/innodb-online-ddl-operations.html
- SQLite: PRAGMA synchronous | https://www.sqlite.org/pragma.html
- Linux manual: fsync(2) | https://man7.org/linux/man-pages/man2/fsync.2.html
- Java 21 API: FileChannel | https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/nio/channels/FileChannel.html
- Python documentation: os | https://docs.python.org/3/library/os.html
- RocksDB wiki: Leveled compaction | https://github.com/facebook/rocksdb/wiki/Leveled-Compaction
- RocksDB wiki: Write stalls | https://github.com/facebook/rocksdb/wiki/Write-Stalls
- Cassandra documentation: Tombstones | https://cassandra.apache.org/doc/latest/cassandra/managing/operating/compaction/tombstones.html
- Apache Parquet: Encodings | https://parquet.apache.org/docs/file-format/data-pages/encodings/
- Apache Parquet: Configurations | https://parquet.apache.org/docs/file-format/configurations/
- PgBouncer: Features and pool modes | https://www.pgbouncer.org/features.html
- Amazon EBS: General Purpose SSD volumes | https://docs.aws.amazon.com/ebs/latest/userguide/general-purpose.html
- Amazon S3: Consistency model | https://docs.aws.amazon.com/AmazonS3/latest/userguide/Welcome.html
- Amazon S3: Multipart upload limits | https://docs.aws.amazon.com/AmazonS3/latest/userguide/qfacts.html
- Amazon S3: Conditional writes | https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html
- Amazon S3: Strong consistency announcement, December 2020 | https://aws.amazon.com/about-aws/whats-new/2020/12/amazon-s3-now-delivers-strong-read-after-write-consistency-automatically-for-all-applications
- PgBouncer 1.21.0 release, prepared statements | https://www.pgbouncer.org/2023/10/pgbouncer-1-21-0
- MySQL 8.4 manual: InnoDB parameters | https://dev.mysql.com/doc/refman/8.4/en/innodb-parameters.html
- Cassandra documentation: Unified compaction | https://cassandra.apache.org/doc/latest/cassandra/managing/operating/compaction/ucs.html
- Buildkite: Time-ordered UUIDs | https://buildkite.engineering/goodbye-integers-hello-uuids/
- Backblaze: Vault architecture and erasure coding | https://www.backblaze.com/blog/vault-cloud-storage-architecture/
- Facebook f4 paper (OSDI 2014) | https://files.usenix.org/s3fs-public/cdn/osdi14-paper-muralidhar.pdf
- Bitcask paper | https://riak.com/assets/bitcask-intro.pdf
- Interview question list used for frequency: Hyring | https://hyring.com/jobseeker-toolkit/interview-questions/technical/postgresql
- Interview question list used for frequency: Second Talent | https://www.secondtalent.com/interview-guide/postgresql/
