short: The same records can lie in memory object by object (AoS) or field by field (SoA). The layout decides how many useful bytes each cache line brings, and so how fast a loop runs.
lessons: cpu-memory/13, storage-engines/3, c-cpp/1
---
## In plain words
A school has 500 paper forms, one for each student. Each form shows name, address, birthday and shoe size. To call one student, you take one form and have everything. To calculate the average shoe size, you must take all 500 forms into your hand and read one number on each. If somebody had written all shoe sizes on one sheet, you would need only this sheet.

**Data layout** is the decision which values lie next to each other in memory. An **array of structs** (AoS) stores complete records one after the other. A **struct of arrays** (SoA) stores one array for each field.

## Why it exists
A program thinks in fields, but the hardware moves blocks. When you read 4 bytes, the CPU loads the whole [[cache-line]] of 64 bytes around them. If the other 60 bytes are fields that the loop never looks at, most of the transport is waste. It also pushes useful data out of the cache.

Big-O notation does not show this. Both layouts need n steps for a sum. But one may load ten times more bytes than the other, and for large data the loading is most of the time.

Objects in a class are natural for people: "a sensor reading has a time and a temperature". This gives AoS by default, in every language. SoA is a deliberate change for loops that read few fields of many records.

## How it works
Our record is a sensor reading with 32 bytes:

```fields
id:8, time:8
temp:4, hum:4, batt:4, flags:4
```

A 64-byte line holds two such records. Now look at the first line of each layout:

```cells
AoS: id 0, time 0, *temp 0, hum 0, batt 0, flags 0, id 1, time 1, *temp 1, hum 1, batt 1, flags 1
SoA, array temp: *temp 0, *temp 1, *temp 2, *temp 3, ... , *temp 14, *temp 15
```

The address calculation is simple in both cases:

- **AoS**: start + i × 32 + offset of the field. A step to the next temperature jumps 32 bytes.
- **SoA**: start of the array `temp` + i × 4. A step moves 4 bytes.

For a loop over all temperatures, SoA has three advantages:

1. **Every loaded byte is useful.** 16 temperatures per line, not 2.
2. **The values lie side by side.** One vector instruction can load 8 of them at once. See [[simd]].
3. **More records fit in the cache.** 32 KB of L1 hold 8,192 temperatures, but only 1,024 complete records.

For one complete record, everything turns around. In AoS, all 32 bytes are in one line. In SoA, the six fields lie in six arrays, so the CPU must load six lines.

### The middle way: hot and cold
Often two or three fields are read all the time, and the others seldom. Put the **hot** fields in one small struct, and the **cold** ones in a second array at the same index. The scan becomes nearly as cheap as with SoA, and a complete record needs only two lines, or three if its cold part crosses a line border.

## Worked example
We have 1,000,000 readings. One core gets 20 GB per second from main memory, and a single line from a random place costs 100 ns.

**Job 1: the average temperature.**

| Layout | Bytes to load | Time |
|---|---|---|
| AoS | 1,000,000 × 32 = 32 MB | 32 MB / 20 GB/s = 1.6 ms |
| Hot part of 8 bytes (temp, flags) | 8 MB | 0.4 ms |
| SoA | 4 MB | 0.2 ms |

**Job 2: read 10,000 complete records at random places.** We count the lines, and assume that they are loaded one after the other.

| Layout | Lines | Time |
|---|---|---|
| AoS | 10,000 × 1 | 1 ms |
| Hot and cold | 10,000 × 2.25 on average | 2.25 ms |
| SoA | 10,000 × 6 | 6 ms |

Why 2.25? The hot part is always in one line. The cold part has 24 bytes, so 8 of them fill three lines, and 2 of these 8 cross a border and need a second line.

A real CPU loads several lines at the same time, so the difference in job 2 is smaller in practice. The direction stays the same. SoA wins the first job by a factor of 8, and loses the second one clearly. No layout is "the fast one".

## In code
The program does not measure time. It calculates the address of every byte that a job reads, and counts the different cache lines. A layout is a list of groups, and the fields of one group lie together. There are 1,000 records, and each group starts at a line border. The single record is number 500, whose cold part does not cross a border.

```python
SIZE = {"id": 8, "time": 8, "temp": 4, "hum": 4, "batt": 4, "flags": 4}
RECORDS, LINE = 1000, 64

LAYOUTS = {
    "AoS": ["id time temp hum batt flags"],              # one group: the whole record
    "SoA": ["id", "time", "temp", "hum", "batt", "flags"],
    "hot/cold": ["temp flags", "id time hum batt"],
}

def places(groups):
    """field -> (address in record 0, distance to the same field of the next record)"""
    result, start = {}, 0
    for group in groups:
        fields = group.split()
        stride, offset = sum(SIZE[f] for f in fields), 0
        for f in fields:
            result[f] = (start + offset, stride)
            offset += SIZE[f]
        start += (stride * RECORDS + LINE - 1) // LINE * LINE   # next free line
    return result

def lines(place, fields, records):
    touched = set()
    for i in records:
        for f in fields:
            first, stride = place[f]
            touched.add((first + i * stride) // LINE)   # no field crosses a border here
    return len(touched)

everything = range(RECORDS)
for name, groups in LAYOUTS.items():
    place = places(groups)
    a = lines(place, ["temp"], everything)
    b = lines(place, ["temp", "flags"], everything)
    c = lines(place, list(SIZE), [500])
    print(f"{name}: all temps {a} lines, temps and flags {b}, one record {c}")
```

```java
import java.util.*;

public class Main {
    static final int RECORDS = 1000, LINE = 64;
    static final Map<String, Integer> SIZE =
        Map.of("id", 8, "time", 8, "temp", 4, "hum", 4, "batt", 4, "flags", 4);

    record Place(int first, int stride) { }     // address in record 0, distance to the next one

    static Map<String, Place> places(String... groups) {
        var result = new HashMap<String, Place>();
        int start = 0;
        for (String group : groups) {
            String[] fields = group.split(" ");
            int stride = Arrays.stream(fields).mapToInt(SIZE::get).sum(), offset = 0;
            for (String f : fields) {
                result.put(f, new Place(start + offset, stride));
                offset += SIZE.get(f);
            }
            start += (stride * RECORDS + LINE - 1) / LINE * LINE;   // next free line
        }
        return result;
    }

    static int lines(Map<String, Place> place, Collection<String> fields, int from, int to) {
        var touched = new HashSet<Integer>();
        for (int i = from; i < to; i++)
            for (String f : fields) {
                Place p = place.get(f);
                touched.add((p.first() + i * p.stride()) / LINE);   // no field crosses a border
            }
        return touched.size();
    }

    static void report(String name, String... groups) {
        var place = places(groups);
        int a = lines(place, List.of("temp"), 0, RECORDS);
        int b = lines(place, List.of("temp", "flags"), 0, RECORDS);
        int c = lines(place, SIZE.keySet(), 500, 501);
        System.out.println(name + ": all temps " + a + " lines, temps and flags " + b
            + ", one record " + c);
    }

    public static void main(String[] args) {
        report("AoS", "id time temp hum batt flags");           // one group: the whole record
        report("SoA", "id", "time", "temp", "hum", "batt", "flags");
        report("hot/cold", "temp flags", "id time hum batt");
    }
}
```

```cpp
#include <cstdint>
#include <iostream>
#include <set>
#include <string>
#include <vector>

// Real types: the compiler calculates the distances for us
struct Reading { int64_t id, time; float temp, hum, batt; uint32_t flags; };
struct Hot { float temp; uint32_t flags; };
struct Cold { int64_t id, time; float hum, batt; };
static_assert(sizeof(Reading) == 32 && sizeof(Hot) == 8 && sizeof(Cold) == 24);

constexpr size_t records = 1000, line = 64;

template <class T> struct alignas(line) Column { T at[records]; };    // starts at a line border

struct SoA {
    Column<int64_t> id, time;
    Column<float> temp, hum, batt;
    Column<uint32_t> flags;
};

struct Lines {                                  // collects the lines that a job touches
    std::set<uintptr_t> touched;
    void read(const auto&... fields) {
        (touched.insert(reinterpret_cast<uintptr_t>(&fields) / line), ...);
    }
};

void report(const std::string& name, auto temp, auto temp_flags, auto all) {
    Lines a, b, c;
    for (size_t i = 0; i < records; i++) { temp(a, i); temp_flags(b, i); }
    all(c, 500);
    std::cout << name << ": all temps " << a.touched.size() << " lines, temps and flags "
              << b.touched.size() << ", one record " << c.touched.size() << "\n";
}

int main() {
    static Column<Reading> r;
    report("AoS", [](Lines& l, size_t i) { l.read(r.at[i].temp); },
        [](Lines& l, size_t i) { l.read(r.at[i].temp, r.at[i].flags); },
        [](Lines& l, size_t i) { auto& x = r.at[i];
            l.read(x.id, x.time, x.temp, x.hum, x.batt, x.flags); });
    static SoA s;
    report("SoA", [](Lines& l, size_t i) { l.read(s.temp.at[i]); },
        [](Lines& l, size_t i) { l.read(s.temp.at[i], s.flags.at[i]); },
        [](Lines& l, size_t i) { l.read(s.id.at[i], s.time.at[i], s.temp.at[i],
            s.hum.at[i], s.batt.at[i], s.flags.at[i]); });
    static Column<Hot> h;
    static Column<Cold> c;
    report("hot/cold", [](Lines& l, size_t i) { l.read(h.at[i].temp); },
        [](Lines& l, size_t i) { l.read(h.at[i].temp, h.at[i].flags); },
        [](Lines& l, size_t i) { auto& x = c.at[i];
            l.read(h.at[i].temp, h.at[i].flags, x.id, x.time, x.hum, x.batt); });
}
```

```go
package main

import (
	"fmt"
	"strings"
)

const records, line = 1000, 64

var size = map[string]int{"id": 8, "time": 8, "temp": 4, "hum": 4, "batt": 4, "flags": 4}

type place struct{ first, stride int } // address in record 0, distance to the next one

func places(groups []string) map[string]place {
	result, start := map[string]place{}, 0
	for _, group := range groups {
		fields, stride := strings.Fields(group), 0
		for _, f := range fields {
			stride += size[f]
		}
		offset := 0
		for _, f := range fields {
			result[f] = place{start + offset, stride}
			offset += size[f]
		}
		start += (stride*records + line - 1) / line * line // next free line
	}
	return result
}

func lines(at map[string]place, fields string, from, to int) int {
	touched := map[int]bool{}
	for i := from; i < to; i++ {
		for _, f := range strings.Fields(fields) {
			touched[(at[f].first+i*at[f].stride)/line] = true // no field crosses a border here
		}
	}
	return len(touched)
}

func report(name string, groups ...string) {
	at := places(groups)
	fmt.Printf("%s: all temps %d lines, temps and flags %d, one record %d\n", name,
		lines(at, "temp", 0, records), lines(at, "temp flags", 0, records),
		lines(at, "id time temp hum batt flags", 500, 501))
}

func main() {
	report("AoS", "id time temp hum batt flags") // one group: the whole record
	report("SoA", "id", "time", "temp", "hum", "batt", "flags")
	report("hot/cold", "temp flags", "id time hum batt")
}
```

```js
const SIZE = { id: 8, time: 8, temp: 4, hum: 4, batt: 4, flags: 4 };
const RECORDS = 1000, LINE = 64;

const LAYOUTS = {
  'AoS': ['id time temp hum batt flags'],               // one group: the whole record
  'SoA': ['id', 'time', 'temp', 'hum', 'batt', 'flags'],
  'hot/cold': ['temp flags', 'id time hum batt'],
};

// field -> address in record 0, and distance to the same field of the next record
function places(groups) {
  const result = {};
  let start = 0;
  for (const group of groups) {
    const fields = group.split(' ');
    const stride = fields.reduce((sum, f) => sum + SIZE[f], 0);
    let offset = 0;
    for (const f of fields) {
      result[f] = { first: start + offset, stride };
      offset += SIZE[f];
    }
    start += Math.ceil(stride * RECORDS / LINE) * LINE; // next free line
  }
  return result;
}

function lines(place, fields, from, to) {
  const touched = new Set();
  for (let i = from; i < to; i++) {
    for (const f of fields) {                           // no field crosses a border here
      touched.add(Math.floor((place[f].first + i * place[f].stride) / LINE));
    }
  }
  return touched.size;
}

for (const [name, groups] of Object.entries(LAYOUTS)) {
  const place = places(groups);
  const a = lines(place, ['temp'], 0, RECORDS);
  const b = lines(place, ['temp', 'flags'], 0, RECORDS);
  const c = lines(place, Object.keys(SIZE), 500, 501);
  console.log(`${name}: all temps ${a} lines, temps and flags ${b}, one record ${c}`);
}
```

```output
AoS: all temps 500 lines, temps and flags 500, one record 1
SoA: all temps 63 lines, temps and flags 126, one record 6
hot/cold: all temps 125 lines, temps and flags 125, one record 2
```

**What differs between the languages.** The C++ version uses real structs and real addresses. C++ and Go store structs directly inside an array, so AoS is really one block there. In Java, Python and JavaScript, an array of objects is an array of references, and each object lies somewhere else with its own header. That is worse than AoS. For flat memory, use `float[]` in Java, `array` or numpy in Python, and `Float32Array` in JavaScript.

## What goes wrong
- **SoA everywhere.** A service that loads one user and shows all fields gets slower and harder to read. Use SoA only for scans that a profile shows as hot.
- **The arrays run apart.** Somebody sorts `temp` and forgets `time`. Now every record is wrong, and no error appears. Hide the arrays behind one class that adds, removes and sorts all of them together.
- **One more field in the hot struct.** A debug text is added, the struct grows from 8 to 40 bytes, and the scan becomes several times slower. Check the size in a test, as `static_assert` does above.
- **Padding is forgotten.** A badly ordered struct contains unused bytes that are loaded too. See [[struct-padding]].

| Choose | When |
|---|---|
| AoS | You read or write complete records, or the data is small |
| SoA | Loops read a few fields of very many records |
| Hot and cold parts | A few fields are always needed, and complete records too |

## One level deeper
**Databases have the same choice.** PostgreSQL and MySQL store rows together, like AoS. That fits "show order 4711". ClickHouse and Parquet files store columns, like SoA. That fits "revenue per month". Columns have one more advantage: similar values lie together and compress well. See [[columnar-storage]].

**The best of both is a mix, called AoSoA.** Split the records into blocks, and use SoA inside each block. Parquet works like this: a file has row groups, and each row group stores its columns one after the other. In a CPU program, a block may have 8 or 16 records, which fills vector registers. A complete record then stays within a small area, and scans are still fast.

**Many arrays have a hidden price.** Each array lies in other memory pages, so a loop over 30 fields needs 30 entries in the TLB, the small cache for address translation. The hardware prefetcher also follows only a limited number of streams. If a loop reads nearly all fields, AoS is a good choice again, even for a scan.

**Writes from several threads are different.** If each thread updates its own record, AoS keeps threads more easily apart. In SoA, 16 counters of 16 records share one line, and the threads disturb each other. This is [[false-sharing]].

The very good answer starts with a question, not with a layout: which fields are read together, how often, and for how many records?

## Check yourself
? What do AoS and SoA mean?
! AoS is one array whose elements are complete records. SoA is one array for each field, and index i in all arrays belongs to the same record.

? A record has 64 bytes, and a loop reads one field of 8 bytes in every record. How many times fewer lines does SoA load?
! In AoS each record fills one line, so the loop loads one line per record. In SoA one line holds 64 / 8 = 8 values. So it loads 8 times fewer lines.

? Why does SoA help vector instructions?
! A vector instruction loads neighbouring bytes. In SoA the neighbours are the next values of the same field. In AoS they are other fields, and the program must first collect the right values.

? After a change to SoA, the nightly report is 6 times faster, but the endpoint that shows one record is slower. Why, and what can you do?
! One record is now spread over one line per field. Keep the hot fields of the report in their own array, and the remaining fields together in a second struct. Or keep two copies, if the data seldom changes.

? A Java team replaced `ArrayList<Reading>` with `Reading[]` and saw no gain. Why?
! Both hold references to separate objects. The fields are still spread over the heap. A real change needs one primitive array per field, such as `float[] temp`.
