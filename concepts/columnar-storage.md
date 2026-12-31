short: A row store keeps all fields of one row together. A column store keeps all values of one column together, so a query over millions of rows reads only the columns that it needs, and they compress well.
lessons: storage-engines/3, sql/4, storage-engines/16
---
## In plain words
A school keeps one paper form per student: name, address, birthday, grade. To print everything about Ana, you take one form. To calculate the average grade, you must pick up all 800 forms and look at one line on each. Now imagine a second folder with one long list per question. The list "grade" is a single page, and the average is easy. But a new student means a new line on every list.

The forms are a **row store**. The lists are a **column store**: a layout that places the values of one column next to each other on disk.

## Why it exists
A disk does not deliver single values. It delivers blocks of several kilobytes, and [[disk-io|sequential reads]] are the cheapest. So the layout decides how much useful data is in each block.

An application asks "show order 4711 with all its fields". This is **OLTP**, online transaction processing: many small reads and writes of whole rows. One block of a row store answers it.

An analyst asks "revenue per country last year". This is **OLAP**, online analytical processing: few queries, each over millions of rows, but only over three of 40 columns. A row store must load all 40 columns to reach these three. Most of the I/O is wasted, and an index does not help much when a large part of the rows is needed.

## How it works
```cells
Row store: *id 1, *DE, *30, id 2, IN, 45, id 3, DE, 20
Column store: id 1, id 2, id 3, *DE, *IN, *DE, 30, 45, 20
```

The marked cells are one whole row above, and one whole column below. The position connects the lists: the third value of each column belongs to row 3.

### Row groups
Real formats first cut the table into **row groups** of many thousand rows, and store column by column inside each group. So one row is never spread over the whole file, and several threads can each take a group.

```tree
File
  Row group 1
    Column country | encoded values
    Column amount | encoded values
  Row group 2
    Column country | encoded values
    Column amount | encoded values
  Footer | place, min and max of every column chunk
```

### Three savings that multiply
1. **Fewer columns.** The engine reads only the columns in the query.
2. **Smaller columns.** Values in one column have the same type and are often similar. A **dictionary** replaces each text by a small number. **Run-length encoding** stores "DE, 5,000 times" once. **Delta encoding** stores only the difference to the value before. Then a general compressor such as ZSTD runs on top.
3. **Fewer row groups.** The part of a column inside one group is a **column chunk**. For each chunk, the file stores the smallest and largest value, called a **zone map**. If the query wants March and the group ends in February, the engine skips the group.

### Fast calculation
The CPU then runs over a dense array of one type. One instruction can process several values at once ([[simd]]). It is the same idea as [[struct-of-arrays]] in memory.

### Writes
One inserted row would touch every column. So column stores collect new rows, and write a complete row group at once. Files are not changed in place. Updates and deletes go to a separate list, and a background job merges them later, as in [[compaction]].

## Worked example
A table holds 200 million page views from 100 days, sorted by day. It has 25 columns and 300 bytes per row. The query is: average load time in Germany on one day. The disk reads 1 GB/s.

| Step | Calculation | To read |
|---|---|---|
| Row store, full scan | 200 M x 300 bytes | 60 GB |
| Only day, country, load time | 200 M x (4 + 2 + 4) bytes | 2 GB |
| With encoding | 200 M x (0 + 1 + 2) bytes | 600 MB |
| With zone maps, 3 of 200 groups | 3 M x 3 bytes | 9 MB |

The encoding step: the day is sorted, so run-length encoding needs almost nothing. Fewer than 256 countries fit into 1 byte. A load time below 65,536 ms fits into 2 bytes.

The skipping step: a group has 1 million rows and a day has 2 million, so one day touches 2 or 3 groups.

From 60 seconds to 9 milliseconds. But be fair: a row store with one partition per day would read 600 MB. The honest gain of the columns alone is then 600 MB to 9 MB, still about 67 times.

Now the other direction. "Load view 123 with all fields" is one block in the row store. The column store needs 25 places, and must decode a part of each.

## In code
A simulation with 24 orders in groups of four. The query sums the amount for day 3. We count the values that each layout must read, once with mixed days and once sorted by day. The table has six columns, but the query needs two.

```python
GROUP, COLUMNS = 4, 6
rows = [(i % 4 + 1, i + 1) for i in range(24)]          # (day, amount)

def runs(values):                                       # size after run-length encoding
    return 1 + sum(a != b for a, b in zip(values, values[1:]))

def write(table):                                       # row groups, column by column
    groups = []
    for at in range(0, len(table), GROUP):
        part = table[at:at + GROUP]
        days, amounts = [r[0] for r in part], [r[1] for r in part]
        groups.append((min(days), max(days), days, amounts))
    return groups

def query(name, groups, day):
    read = values = total = 0
    for low, high, days, amounts in groups:
        if day < low or day > high:
            continue                                    # the zone map saves the I/O
        read += 1
        values += len(days) + len(amounts)
        total += sum(a for d, a in zip(days, amounts) if d == day)
    size = sum(runs(g[2]) for g in groups)
    print(f"{name}: {read} of {len(groups)} groups, {values} values, "
          f"day column {size} runs, sum {total}")

total = sum(a for d, a in rows if d == 3)
print(f"row store: {len(rows) * COLUMNS} values, sum {total}")
query("columns, mixed", write(rows), 3)
query("columns, sorted", write(sorted(rows)), 3)
```

```java
import java.util.*;

public class Main {
    static final int GROUP = 4, COLUMNS = 6;
    record Row(int day, int amount) {}
    record Group(int low, int high, int[] days, int[] amounts) {}

    static int runs(int[] v) {                               // size after run-length encoding
        int n = 1;
        for (int i = 1; i < v.length; i++) if (v[i] != v[i - 1]) n++;
        return n;
    }

    static List<Group> write(List<Row> table) {              // row groups, column by column
        var groups = new ArrayList<Group>();
        for (int at = 0; at < table.size(); at += GROUP) {
            var part = table.subList(at, Math.min(at + GROUP, table.size()));
            int[] days = part.stream().mapToInt(Row::day).toArray();
            int[] amounts = part.stream().mapToInt(Row::amount).toArray();
            groups.add(new Group(Arrays.stream(days).min().getAsInt(),
                    Arrays.stream(days).max().getAsInt(), days, amounts));
        }
        return groups;
    }

    static void query(String name, List<Group> groups, int day) {
        int read = 0, values = 0, total = 0, size = 0;
        for (var g : groups) {
            size += runs(g.days());
            if (day < g.low() || day > g.high()) continue;   // the zone map saves the I/O
            read++;
            values += g.days().length + g.amounts().length;
            for (int i = 0; i < g.days().length; i++)
                if (g.days()[i] == day) total += g.amounts()[i];
        }
        System.out.println(name + ": " + read + " of " + groups.size() + " groups, " + values
                + " values, day column " + size + " runs, sum " + total);
    }

    public static void main(String[] args) {
        var rows = new ArrayList<Row>();
        for (int i = 0; i < 24; i++) rows.add(new Row(i % 4 + 1, i + 1));
        int total = rows.stream().filter(r -> r.day() == 3).mapToInt(Row::amount).sum();
        System.out.println("row store: " + rows.size() * COLUMNS + " values, sum " + total);
        query("columns, mixed", write(rows), 3);
        rows.sort(Comparator.comparingInt(Row::day));
        query("columns, sorted", write(rows), 3);
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <string>
#include <vector>

constexpr size_t GROUP = 4, COLUMNS = 6;
struct Row { int day, amount; };
struct Group { int low, high; std::vector<int> days, amounts; };

int runs(const std::vector<int>& v) {                       // size after run-length encoding
    int n = 1;
    for (size_t i = 1; i < v.size(); i++) if (v[i] != v[i - 1]) n++;
    return n;
}

std::vector<Group> write(const std::vector<Row>& table) {   // row groups, column by column
    std::vector<Group> groups;
    for (size_t at = 0; at < table.size(); at += GROUP) {
        Group g{};
        for (size_t i = at; i < std::min(at + GROUP, table.size()); i++) {
            g.days.push_back(table[i].day);
            g.amounts.push_back(table[i].amount);
        }
        auto [low, high] = std::ranges::minmax(g.days);
        g.low = low; g.high = high;
        groups.push_back(g);
    }
    return groups;
}

void query(const std::string& name, const std::vector<Group>& groups, int day) {
    size_t read = 0, values = 0;
    int total = 0, size = 0;
    for (auto& g : groups) {
        size += runs(g.days);
        if (day < g.low || day > g.high) continue;          // the zone map saves the I/O
        read++;
        values += g.days.size() + g.amounts.size();
        for (size_t i = 0; i < g.days.size(); i++) if (g.days[i] == day) total += g.amounts[i];
    }
    std::cout << name << ": " << read << " of " << groups.size() << " groups, " << values
              << " values, day column " << size << " runs, sum " << total << "\n";
}

int main() {
    std::vector<Row> rows;
    for (int i = 0; i < 24; i++) rows.push_back({i % 4 + 1, i + 1});
    int total = 0;
    for (auto& r : rows) if (r.day == 3) total += r.amount;
    std::cout << "row store: " << rows.size() * COLUMNS << " values, sum " << total << "\n";
    query("columns, mixed", write(rows), 3);
    std::ranges::stable_sort(rows, {}, &Row::day);
    query("columns, sorted", write(rows), 3);
}
```

```go
package main

import (
	"cmp"
	"fmt"
	"slices"
)

const group, columns = 4, 6

type row struct{ day, amount int }
type rowGroup struct {
	low, high     int
	days, amounts []int
}

func write(table []row) (groups []rowGroup) { // row groups, column by column
	for part := range slices.Chunk(table, group) {
		var g rowGroup
		for _, r := range part {
			g.days, g.amounts = append(g.days, r.day), append(g.amounts, r.amount)
		}
		g.low, g.high = slices.Min(g.days), slices.Max(g.days)
		groups = append(groups, g)
	}
	return groups
}

func query(name string, groups []rowGroup, day int) {
	read, values, total, runs := 0, 0, 0, 0
	for _, g := range groups {
		runs += len(slices.Compact(slices.Clone(g.days))) // size after run-length encoding
		if day < g.low || day > g.high {
			continue // the zone map saves the I/O
		}
		read++
		values += len(g.days) + len(g.amounts)
		for i, d := range g.days {
			if d == day {
				total += g.amounts[i]
			}
		}
	}
	fmt.Printf("%s: %d of %d groups, %d values, day column %d runs, sum %d\n",
		name, read, len(groups), values, runs, total)
}

func main() {
	var rows []row
	total := 0
	for i := range 24 {
		rows = append(rows, row{i%4 + 1, i + 1})
		if rows[i].day == 3 {
			total += rows[i].amount
		}
	}
	fmt.Printf("row store: %d values, sum %d\n", len(rows)*columns, total)
	query("columns, mixed", write(rows), 3)
	slices.SortStableFunc(rows, func(a, b row) int { return cmp.Compare(a.day, b.day) })
	query("columns, sorted", write(rows), 3)
}
```

```js
const GROUP = 4, COLUMNS = 6;
const rows = Array.from({ length: 24 }, (_, i) => ({ day: i % 4 + 1, amount: i + 1 }));

// size after run-length encoding
const runs = v => v.filter((x, i) => i === 0 || x !== v[i - 1]).length;

function write(table) {                                // row groups, column by column
  const groups = [];
  for (let at = 0; at < table.length; at += GROUP) {
    const part = table.slice(at, at + GROUP);
    const days = Int32Array.from(part, r => r.day);    // a real dense array of numbers
    const amounts = Int32Array.from(part, r => r.amount);
    groups.push({ low: Math.min(...days), high: Math.max(...days), days, amounts });
  }
  return groups;
}

function query(name, groups, day) {
  let read = 0, values = 0, total = 0, size = 0;
  for (const g of groups) {
    size += runs(g.days);
    if (day < g.low || day > g.high) continue;         // the zone map saves the I/O
    read++;
    values += g.days.length + g.amounts.length;
    g.days.forEach((d, i) => { if (d === day) total += g.amounts[i]; });
  }
  console.log(`${name}: ${read} of ${groups.length} groups, ${values} values, ` +
    `day column ${size} runs, sum ${total}`);
}

const total = rows.filter(r => r.day === 3).reduce((s, r) => s + r.amount, 0);
console.log(`row store: ${rows.length * COLUMNS} values, sum ${total}`);
query('columns, mixed', write(rows), 3);
query('columns, sorted', write(rows.toSorted((a, b) => a.day - b.day)), 3);
```

```output
row store: 144 values, sum 78
columns, mixed: 6 of 6 groups, 48 values, day column 24 runs, sum 78
columns, sorted: 2 of 6 groups, 16 values, day column 8 runs, sum 78
```

**What differs between the languages.** C++, Go, Java `int[]` and JavaScript `Int32Array` store the numbers side by side in memory. A Python list stores pointers to objects, and so does a Java `List<Integer>`. That is why pandas and Arrow keep columns in native arrays outside the Python objects.

## What goes wrong
- **`SELECT *` on a column store.** The query reads and decodes every column, and the main advantage is gone. Name the columns.
- **Data without order.** If each group contains all days, no zone map can skip anything. Sort or cluster by the columns that most queries filter on.
- **Inserts one by one.** Each insert creates a tiny file or part. ClickHouse then rejects inserts with "too many parts". Send batches of at least 1,000 rows, or let the server collect them.
- **Used as the main database of an app.** Reads by key, single updates and row locks are slow or missing. Keep the row store, and copy the changes to the column store.

| Choose | When |
|---|---|
| Row store | Requests read or change whole rows by key: orders, users, payments |
| Column store | Queries read few columns of very many rows: reports, logs, metrics |
| Both | The app writes rows, and a pipeline feeds the reports |

## One level deeper
**The group size is a trade-off.** Large groups compress better and need fewer requests. Small groups can be skipped more precisely. DuckDB uses 122,880 rows per group by default. The Parquet project recommends 512 MB to 1 GB per group for large scans. ClickHouse can skip in much smaller steps, called granules, of 8,192 rows by default.

**Late materialization.** A good engine does not build rows early. It evaluates the filter on one column, keeps a list of matching positions, and reads the other columns only at these positions. Only the final result becomes rows.

**Work on encoded data.** For `country = 'DE'` the engine looks up the code of DE once and compares small integers. With run-length encoding, it can handle 5,000 equal values in one step.

**Deletes.** A Parquet file is immutable. Table formats such as Apache Iceberg write a small extra file that lists deleted positions, and each reader must apply it. Many such files make reads slow until a job rewrites the data.

**The subtle point.** "Wide-column store" is not the same thing. Cassandra and HBase group columns into families, but inside a family they store the data by row key. They are good for lookups by key, not for sums over one column.

## Check yourself
? Why is `SUM(amount)` faster on a column store?
! It reads only the amount column. The values are compressed because they are similar, and the CPU adds a dense array of numbers.

? Why does compression work better on columns than on rows?
! Neighbours have the same type and often the same or close values. Dictionary, run-length and delta encoding need exactly that. In a row, a name stands beside a date and a price.

? How does the engine know which values belong to the same row?
! By position. The value number n of each column in a row group belongs to row n of that group. No row id is stored with each value.

? Two tables hold the same data in the same format. A query for one day reads 1% of the first and 100% of the second. Why?
! The first is sorted by day, so min and max of most groups exclude the day. In the second, each group contains every day, and the zone maps cannot skip any group.

? A dashboard on PostgreSQL needs 40 seconds for a sum over a year. What are your options?
! Start with the smallest change: a table with sums per day, updated by a job. If the questions change often, copy the data to a column store and query it there. An index helps only if it covers the needed columns and the query reads a small part of the table.
