short: A quick calculation with rounded numbers, done before you build. It tells you how many requests, bytes and machines a design needs, and so which designs are possible at all.
lessons: system-design/1, system-design/19, system-design/20, system-design/22
---
## In plain words
You plan a dinner for 40 people. You do not weigh each guest. You say: half a loaf of bread each, so 20 loaves. The small shop has 6. In ten seconds you know that you must order, and it does not matter if the true answer is 17 or 23.

A **back-of-envelope estimation** does this for software. You multiply a few rounded assumptions to get requests per second (**QPS**, queries per second), bytes, and machines. Then you compare the result with what one component can do. The aim is a decision, not an exact number.

## Why it exists
Without numbers, a design discussion is a matter of taste. One person wants [[sharding]] "because it scales". Another wants one database "because it is simple". Both can be right. Only the load decides.

You can build first and measure later, but then the wrong choice of storage costs months. You can run a load test, but it needs something to test.

An estimate costs five minutes. It cannot tell you if you need 9 or 12 servers. It can tell you if you need 10 or 1,000, and these are two different designs.

## How it works
```flow
Who does what, how often > Per second, at the peak > Bytes in, out and stored > Limit of one unit > Decision
```

1. **Write the assumptions down.** Users, actions per user, size of one item. Mark the ones you guessed.
2. **Turn them into a rate.** A day has 86,400 seconds. Round it to 100,000.
3. **Go from the average to the peak.** People sleep, so the peak is often 2 to 5 times the average.
4. **Multiply by the size.** Rate × size gives the network. Rate × size × time gives the disk.
5. **Divide by the limit of one unit.** This gives the number of machines, and shows which part is full first.

### Numbers worth knowing
| Fact | Value |
|---|---|
| 1 million per day | About 12 per second |
| 1 billion per day | About 12,000 per second |
| 1 KB × 1 million | 1 GB |
| 1 Gbit/s | 125 MB/s |
| Read from memory | About 100 ns |
| Random read from an SSD | About 100 µs, so 1,000 times slower |
| Round trip inside a data centre | About 0.5 ms |

The last lines belong to [[latency-bandwidth]]. They tell you which steps you may repeat 100 times inside one request.

## Worked example
A parcel company has 200,000 vans. Each van sends its position every 5 seconds, for 10 hours a day. One position has 100 bytes. Customers can watch their van on a map.

| Question | Calculation | Result |
|---|---|---|
| Writes per second | 200,000 / 5 | 40,000 |
| Positions per day | 40,000 × 36,000 s | 1.44 billion |
| Network in, only data | 40,000 × 100 B × 8 | 32 Mbit/s |
| History per day | 1.44 billion × 100 B | 144 GB |
| History per year | 144 GB × 365 | about 53 TB |
| Newest position of all vans | 200,000 × 100 B | 20 MB |

Notice the first line. Nobody divided by 86,400. The vans send only while they drive, so the interval gives the rate directly. Spreading 1.44 billion over 24 hours would give 17,000 per second, and that is too low by more than half.

Now read the result:

```bars
log
Writes needed: 40000 per s
One database, row by row: 20000 per s
One database, 1,000 rows at once: 200000 per s
```

The limits are rough assumptions. They still decide three things:

- **40,000 single inserts per second** are too many for one database. Collected into groups of 1,000, they are 40 inserts per second. So a queue and batches come before any talk about shards.
- **20 MB** for the newest positions fits into the memory of any machine. The map reads from there and never touches the history.
- **53 TB per year** is the real cost. Ask: who needs a point for every 5 seconds from last March? Keep 30 days in full (4.3 TB), then one point per minute. That is a twelfth, or 4.4 TB per year.

## In code
The least certain inputs are the number of vans, the interval and the hours. The program calculates a low case, a guess and a high case, and checks if the **decision** changes. The last line shows what happens to the bytes per day in a 32-bit integer.

```python
ROW_BYTES = 100
DB_LIMIT = 20_000        # single-row writes per second, an assumption

def estimate(name, vans, every_s, hours):
    writes = vans // every_s
    rows = writes * hours * 3600
    day_bytes = rows * ROW_BYTES
    plan = "one database" if writes <= DB_LIMIT else "batch the writes"
    print(f"{name}: {writes} writes/s, {day_bytes // 10**9} GB/day, "
          f"{day_bytes * 30 // 10**9} GB in 30 days -> {plan}")
    return day_bytes

estimate("low  ", 100_000, 10, 8)
guess = estimate("guess", 200_000, 5, 10)
estimate("high ", 400_000, 4, 12)

print("bytes per day:", guess)
wrapped = (guess + 2**31) % 2**32 - 2**31      # Python never overflows, so imitate it
print("the same in 32 bits:", wrapped)
```

```java
public class Main {
    static final long ROW_BYTES = 100;
    static final long DB_LIMIT = 20_000;      // single-row writes per second, an assumption

    static long estimate(String name, long vans, long everySeconds, long hours) {
        long writes = vans / everySeconds;
        long rows = writes * hours * 3600;
        long dayBytes = rows * ROW_BYTES;
        String plan = writes <= DB_LIMIT ? "one database" : "batch the writes";
        System.out.println(name + ": " + writes + " writes/s, " + dayBytes / 1_000_000_000L
                + " GB/day, " + dayBytes * 30 / 1_000_000_000L + " GB in 30 days -> " + plan);
        return dayBytes;
    }

    public static void main(String[] args) {
        estimate("low  ", 100_000, 10, 8);
        long guess = estimate("guess", 200_000, 5, 10);
        estimate("high ", 400_000, 4, 12);

        System.out.println("bytes per day: " + guess);
        System.out.println("the same in 32 bits: " + (int) guess);   // the cast drops the high bits
    }
}
```

```cpp
#include <cstdint>
#include <iostream>
#include <string>

constexpr std::int64_t kRowBytes = 100;
constexpr std::int64_t kDbLimit = 20'000;    // single-row writes per second, an assumption
constexpr std::int64_t kGB = 1'000'000'000;

std::int64_t estimate(const std::string& name, std::int64_t vans, std::int64_t every_s,
                      std::int64_t hours) {
    const std::int64_t writes = vans / every_s;
    const std::int64_t rows = writes * hours * 3600;
    const std::int64_t day_bytes = rows * kRowBytes;
    std::cout << name << ": " << writes << " writes/s, " << day_bytes / kGB << " GB/day, "
              << day_bytes * 30 / kGB << " GB in 30 days -> "
              << (writes <= kDbLimit ? "one database" : "batch the writes") << '\n';
    return day_bytes;
}

int main() {
    estimate("low  ", 100'000, 10, 8);
    const std::int64_t guess = estimate("guess", 200'000, 5, 10);
    estimate("high ", 400'000, 4, 12);

    std::cout << "bytes per day: " << guess << '\n';
    // Since C++20 this conversion is defined: it keeps the low 32 bits
    std::cout << "the same in 32 bits: " << static_cast<std::int32_t>(guess) << '\n';
}
```

```go
package main

import "fmt"

const (
	rowBytes = 100
	dbLimit  = 20_000 // single-row writes per second, an assumption
	gb       = 1_000_000_000
)

func estimate(name string, vans, everyS, hours int64) int64 {
	writes := vans / everyS
	rows := writes * hours * 3600
	dayBytes := rows * rowBytes
	plan := "batch the writes"
	if writes <= dbLimit {
		plan = "one database"
	}
	fmt.Printf("%s: %d writes/s, %d GB/day, %d GB in 30 days -> %s\n",
		name, writes, dayBytes/gb, dayBytes*30/gb, plan)
	return dayBytes
}

func main() {
	estimate("low  ", 100_000, 10, 8)
	guess := estimate("guess", 200_000, 5, 10)
	estimate("high ", 400_000, 4, 12)

	fmt.Println("bytes per day:", guess)
	fmt.Println("the same in 32 bits:", int32(guess)) // keeps the low 32 bits
}
```

```js
const ROW_BYTES = 100;
const DB_LIMIT = 20_000;            // single-row writes per second, an assumption
const GB = 1e9;

function estimate(name, vans, everyS, hours) {
  const writes = Math.floor(vans / everyS);
  const rows = writes * hours * 3600;
  const dayBytes = rows * ROW_BYTES;
  const plan = writes <= DB_LIMIT ? 'one database' : 'batch the writes';
  console.log(`${name}: ${writes} writes/s, ${Math.floor(dayBytes / GB)} GB/day, ` +
    `${Math.floor(dayBytes * 30 / GB)} GB in 30 days -> ${plan}`);
  return dayBytes;
}

estimate('low  ', 100_000, 10, 8);
const guess = estimate('guess', 200_000, 5, 10);
estimate('high ', 400_000, 4, 12);

console.log('bytes per day:', guess);
console.log('the same in 32 bits:', guess | 0);   // bit operators work on 32 bits
```

```output
low  : 10000 writes/s, 28 GB/day, 864 GB in 30 days -> one database
guess: 40000 writes/s, 144 GB/day, 4320 GB in 30 days -> batch the writes
high : 100000 writes/s, 432 GB/day, 12960 GB in 30 days -> batch the writes
bytes per day: 144000000000
the same in 32 bits: -2028888064
```

**What differs between the languages.** Python integers grow without a limit. In Java, `int * int` overflows silently, even when the result goes into a `long`, so one factor must already be a `long`. In C++, signed overflow in a multiplication is undefined behaviour. On Windows, `long` has only 32 bits, so write `std::int64_t`. Go's `int` has 64 bits on 64-bit systems. JavaScript numbers are exact only up to 2^53, about 9 × 10^15.

Read the first three lines again: the low case leads to another design. So the number of vans and the interval are the questions to ask first.

## What goes wrong
- **Bits and bytes are mixed.** Networks are sold in bits, files are counted in bytes. A forgotten factor of 8 turns a full link into one that looks almost empty. Write the unit behind every number.
- **The average is used for the peak.** 1 million orders per day are 12 per second. If a sale brings a fifth of them in ten minutes, it is 333 per second.
- **Only the data is counted.** Copies, indexes and free space often make the disk several times larger than the data.
- **The numbers decide nothing.** Some candidates fill the board with results and never use one. After each line, say what follows from it.

| Error in the result | What to do |
|---|---|
| Factor 2 | Ignore it. Your reserve covers it |
| Factor 10 | Find out which input it comes from. The design may change |
| Factor 1,000 | A unit is wrong. Check KB and MB, ms and s |

## One level deeper
**Why rough guesses work.** Suppose you multiply four guesses, and each may be wrong by a factor of 2. The worst case is 2 × 2 × 2 × 2 = 16. But some guesses are too high and others too low, so errors partly cancel. If they are independent, the typical error grows with the square root of their number: 2^√4 = 4. This holds only without a common bias.

**A row is larger than its data.** In PostgreSQL each row version has a 23-byte header, padded to 24, and a 4-byte pointer in its 8 KB page. Our 100-byte position needs about 132 bytes. An index on an 8-byte key adds about 22 more. So 144 GB per day are really about 220 GB, before any replica. A [[columnar-storage]] with compression goes the other way: neighbouring positions of one van are similar, and the data can shrink by several times.

**Rate is not concurrency.** 40,000 requests per second say nothing about threads. For that you need the duration: at 5 ms each, 40,000 × 0.005 = 200 are in progress at once. This is [[littles-law]].

A very good answer ends with the sensitive input: "If the vans send every 10 seconds, everything halves. Can the product accept that?" The cheapest optimisation is often a changed requirement.

## Check yourself
? How many requests per second are 50 million requests per day, on average and at the peak?
! 50 × 12 = about 600 per second on average. With a peak factor of 4, about 2,400 per second.

? Why did the example not divide the positions per day by 86,400?
! The vans send only during 10 hours. The rate in these hours is vans divided by interval: 40,000 per second. An average over 24 hours hides it and gives 17,000.

? A service receives 500 photos per second of 2 MB each. Is a link of 1 Gbit/s enough?
! No. 500 × 2 MB = 1,000 MB/s = 8 Gbit/s. The link carries 125 MB/s, which is about 60 photos per second.

? Your estimate says 3 TB per year. After one month the disk already holds 1 TB. What do you check?
! 3 TB per year are 0.25 TB per month, so reality is 4 times higher. First look for what the estimate left out: indexes, replicas, old row versions, logs. Then compare each input with real measurements: rows per day and bytes per row. One of them is usually far off.
