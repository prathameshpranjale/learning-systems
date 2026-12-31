short: SQL says what you want, not how to get it. The query planner lists possible ways, estimates rows and cost for each, and takes the cheapest. EXPLAIN shows the chosen plan, and often why a query is slow.
lessons: sql/18, sql/9, sql/16, storage-engines/12
---
## In plain words
You ask a navigation app for the way to the airport. It knows several routes. It does not drive them all. It looks at its map and at typical traffic, calculates a time for each route, and picks the shortest. With old traffic data, it can send you into a jam.

The **query planner** (also called the optimizer) does this for SQL. It is the part of the database that turns a query into a **plan**, a tree of concrete steps, by estimating the cost of the alternatives. The map is your tables and indexes. The traffic data is called **statistics**. `EXPLAIN` prints the chosen route.

## Why it exists
In SQL you write **what** you want: "parcels of depot 7 with the customer name". You do not write how: which table first, which index, which join method. There can be thousands of ways with the same result, and one can take 5 ms while another takes 5 minutes.

In older databases, the program itself followed pointers from record to record. When an index was added, somebody had to rewrite the program. With a planner, you only create the index.

The price: the choice is made with estimates. When a query is suddenly slow, you must be able to read what the planner believed.

## How it works
```flow
SQL text > parser > planner > executor > rows
Statistics > planner
```

1. **List the ways.** For each table: read everything (a full scan), or use one of the [[db-index|indexes]], with an index scan or a bitmap scan. For each pair of tables: nested loop, hash join or merge join, see [[join-algorithms]]. And for several tables: which order?
2. **Estimate the rows** of each step. This number is called **cardinality**.
3. **Calculate the cost** from the rows and pages.
4. **Take the cheapest** complete plan. The executor then follows it to the end, also if the estimate was wrong.

### Where the row estimate comes from
The command `ANALYZE` reads a random sample of the table and stores a summary for each column: the share of NULL, the most common values with their share, and a histogram for the rest. Autovacuum runs it in the background after many changes.

For `depot = 7`, the planner looks up the share, for example 0.02, and multiplies it by the number of rows. For two conditions joined by `AND`, it **multiplies both shares**. That is right only if the columns are independent.

### What a cost is
The unit is one page of 8 KB, read in order. PostgreSQL uses these defaults:

| Setting | Cost |
|---|---|
| `seq_page_cost`, a page in order | 1.0 |
| `random_page_cost`, a page somewhere | 4.0 |
| `cpu_tuple_cost`, a row | 0.01 |
| `cpu_index_tuple_cost`, an index entry | 0.005 |
| `cpu_operator_cost`, a comparison | 0.0025 |

A cost is not a time. It only compares plans. On an SSD, a page somewhere is not four times slower, so many teams set `random_page_cost` to about 1.1.

## Worked example
The table `parcels` has 200,000 rows on 4,000 pages.

- **Full scan** with one condition: 4,000 x 1.0 + 200,000 x (0.01 + 0.0025) = **6,500**.
- **Index scan**, simplified, if each row lies on another page: 4.0 + 0.01 + 0.005 + 0.0025 = **4.0175 per row**.
- Both are equal at 6,500 / 4.0175 = about **1,618 rows**, or 0.8% of the table.

| Condition | Expected rows | Index scan cost | Cheaper of the two |
|---|---|---|---|
| `status = 'lost'` | 100 | 401.75 | Index |
| `depot = 7` | 4,000 | 16,070 | Full scan |

So ignoring an index can be right. PostgreSQL also knows a third way for the middle ground, the **bitmap scan**: collect the row addresses from the index, sort them by page, and read each page once. For `depot = 7`, PostgreSQL's formula expects the 4,000 rows on about 2,700 different pages, and the whole estimate is about 4,200. With an index on `depot`, PostgreSQL would therefore take the bitmap scan. For `status = 'delivered'`, with 90% of the rows, the full scan wins.

### Reading a plan
This plan is invented and shortened, but its numbers fit. Here `depot` and `region` have no index:

```sql
Nested Loop  (cost=0.42..8004.00 rows=400) (actual time=0.05..47.10 rows=4000 loops=1)
  -> Seq Scan on parcels p  (cost=0.00..7000.00 rows=400) (actual time=0.02..25.00 rows=4000 loops=1)
       Filter: ((depot = 7) AND (region = 1))
       Rows Removed by Filter: 196000
  -> Index Scan using customers_pkey on customers c  (cost=0.42..2.50 rows=1) (actual time=0.005..0.005 rows=1 loops=4000)
       Index Cond: (id = p.customer_id)
```

1. Begin with the most indented steps. The first bracket is the estimate, the second is what really happened.
2. Compare `rows`. The scan expected 400 and got 4,000. That is ten times too low.
3. Multiply by `loops`. The index scan needs 0.005 ms, but 4,000 times: 20 ms.
4. Check the cost: 7,000 + 400 x 2.50 + 400 x 0.01 = 8,004. With 4,000 rows it would be 17,040, and a hash join might have won.

## In code
A simulation: a tiny planner for the same table. It knows only the full scan and the plain index scan, not the bitmap scan. It collects the share of each value, estimates, and compares two plans with the formulas above. Costs are whole numbers in units of 0.0025, printed rounded down. It counts every row, where a real database takes a sample. In the last query, every parcel of depot 7 is in region 1, so the second condition removes nothing, but the planner does not know this.

```python
ROWS, PAGES = 200_000, 4_000
SEQ_PAGE, RANDOM_PAGE, ROW, ENTRY, COMPARE = 400, 1600, 4, 2, 1     # units of 0.0025

def parcel(i):
    status = "lost" if i % 2000 == 0 else "open" if i % 10 == 1 else "delivered"
    depot = i % 50
    return {"status": status, "depot": depot, "region": depot // 5}  # depot decides region

table = [parcel(i) for i in range(ROWS)]
stats = {}                                       # ANALYZE: how often does each value occur?
for row in table:
    for pair in row.items():
        stats[pair] = stats.get(pair, 0) + 1

def index_cost(rows):
    return rows * (RANDOM_PAGE + ROW + ENTRY + COMPARE)

def plan(name, *conditions):
    expected = ROWS
    for pair in conditions:
        expected = expected * stats[pair] // ROWS       # as if columns were independent
    full = PAGES * SEQ_PAGE + ROWS * (ROW + COMPARE * len(conditions))
    use_index = index_cost(expected) < full             # one index on exactly these columns
    actual = sum(all(row[c] == v for c, v in conditions) for row in table)
    real = index_cost(actual) if use_index else full
    print(f"{name}: expect {expected} rows, full {full // 400}, "
          f"index {index_cost(expected) // 400} -> {'index' if use_index else 'full'} scan")
    print(f"  really {actual} rows, cost {real // 400}{' (bad plan)' if real > full else ''}")

plan("status = lost", ("status", "lost"))
plan("depot = 7", ("depot", 7))
plan("depot = 7 and region = 1", ("depot", 7), ("region", 1))
```

```java
import java.util.*;
import java.util.stream.*;

public class Main {
    static final int ROWS = 200_000, PAGES = 4_000;
    static final long SEQ_PAGE = 400, RANDOM_PAGE = 1600, ROW = 4, ENTRY = 2, COMPARE = 1;

    static Set<String> parcel(int i) {
        String status = i % 2000 == 0 ? "lost" : i % 10 == 1 ? "open" : "delivered";
        int depot = i % 50;                              // the depot decides the region
        return Set.of("status=" + status, "depot=" + depot, "region=" + depot / 5);
    }

    static final List<Set<String>> TABLE = IntStream.range(0, ROWS).mapToObj(Main::parcel).toList();
    static final Map<String, Long> STATS = new HashMap<>();  // ANALYZE: count each value

    static long indexCost(long rows) {
        return rows * (RANDOM_PAGE + ROW + ENTRY + COMPARE);
    }

    static void plan(String name, String... conditions) {
        long expected = ROWS;
        for (String c : conditions)
            expected = expected * STATS.get(c) / ROWS;   // as if columns were independent
        long full = PAGES * SEQ_PAGE + ROWS * (ROW + COMPARE * conditions.length);
        boolean useIndex = indexCost(expected) < full;   // one index on exactly these columns
        var all = List.of(conditions);
        long actual = TABLE.stream().filter(row -> row.containsAll(all)).count();
        long real = useIndex ? indexCost(actual) : full;
        System.out.printf("%s: expect %d rows, full %d, index %d -> %s scan%n", name, expected,
            full / 400, indexCost(expected) / 400, useIndex ? "index" : "full");
        System.out.printf("  really %d rows, cost %d%s%n", actual, real / 400,
            real > full ? " (bad plan)" : "");
    }

    public static void main(String[] args) {
        for (var row : TABLE) for (String value : row) STATS.merge(value, 1L, Long::sum);
        plan("status = lost", "status=lost");
        plan("depot = 7", "depot=7");
        plan("depot = 7 and region = 1", "depot=7", "region=1");
    }
}
```

```cpp
#include <algorithm>
#include <array>
#include <iostream>
#include <map>
#include <string>
#include <utility>
#include <vector>

constexpr long long ROWS = 200'000, PAGES = 4'000;
constexpr long long SEQ_PAGE = 400, RANDOM_PAGE = 1600, ROW = 4, ENTRY = 2, COMPARE = 1;
enum Column { STATUS, DEPOT, REGION };
enum Status { LOST, OPEN, DELIVERED };
using Condition = std::pair<int, int>;               // (column, value)

std::vector<std::array<int, 3>> table;
std::map<Condition, long long> stats;                // ANALYZE: count each value

long long index_cost(long long rows) {
    return rows * (RANDOM_PAGE + ROW + ENTRY + COMPARE);
}

void plan(const std::string& name, const std::vector<Condition>& conditions) {
    long long expected = ROWS;
    for (const auto& c : conditions)
        expected = expected * stats[c] / ROWS;       // as if columns were independent
    const auto compares = static_cast<long long>(conditions.size()) * COMPARE;
    const long long full = PAGES * SEQ_PAGE + ROWS * (ROW + compares);
    const bool use_index = index_cost(expected) < full;  // one index on exactly these columns
    const long long actual = std::count_if(table.begin(), table.end(), [&](const auto& row) {
        return std::all_of(conditions.begin(), conditions.end(),
                           [&](const Condition& c) { return row[c.first] == c.second; });
    });
    const long long real = use_index ? index_cost(actual) : full;
    std::cout << name << ": expect " << expected << " rows, full " << full / 400 << ", index "
              << index_cost(expected) / 400 << " -> " << (use_index ? "index" : "full")
              << " scan\n  really " << actual << " rows, cost " << real / 400
              << (real > full ? " (bad plan)" : "") << '\n';
}

int main() {
    for (int i = 0; i < ROWS; ++i) {
        const int status = i % 2000 == 0 ? LOST : i % 10 == 1 ? OPEN : DELIVERED;
        const int depot = i % 50;                    // the depot decides the region
        table.push_back({status, depot, depot / 5});
        for (int c = STATUS; c <= REGION; ++c) ++stats[{c, table.back()[c]}];
    }
    plan("status = lost", {{STATUS, LOST}});
    plan("depot = 7", {{DEPOT, 7}});
    plan("depot = 7 and region = 1", {{DEPOT, 7}, {REGION, 1}});
}
```

```go
package main

import "fmt"

const rows, pages = 200_000, 4_000
const seqPage, randomPage, oneRow, entry, compare = 400, 1600, 4, 2, 1 // units of 0.0025
const status, depot, region = 0, 1, 2                                  // the columns
type condition struct{ column, value int }
var table [rows][3]int
var stats = map[condition]int{} // ANALYZE: how often does each value occur?

func indexCost(n int) int { return n * (randomPage + oneRow + entry + compare) }

func plan(name string, conditions ...condition) {
	expected, actual := rows, rows
	for _, c := range conditions {
		expected = expected * stats[c] / rows // as if columns were independent
	}
	for _, row := range table {
		for _, c := range conditions {
			if row[c.column] != c.value {
				actual-- // this row does not match
				break
			}
		}
	}
	full := pages*seqPage + rows*(oneRow+compare*len(conditions))
	choice, real, note := "full", full, ""
	if indexCost(expected) < full { // one index on exactly these columns
		choice, real = "index", indexCost(actual)
	}
	if real > full {
		note = " (bad plan)"
	}
	fmt.Printf("%s: expect %d rows, full %d, index %d -> %s scan\n  really %d rows, cost %d%s\n",
		name, expected, full/400, indexCost(expected)/400, choice, actual, real/400, note)
}

func main() {
	for i := range table {
		state := 2 // delivered
		if i%2000 == 0 {
			state = 0 // lost
		} else if i%10 == 1 {
			state = 1 // open
		}
		table[i] = [3]int{state, i % 50, i % 50 / 5} // the depot decides the region
		for column, value := range table[i] {
			stats[condition{column, value}]++
		}
	}
	plan("status = lost", condition{status, 0})
	plan("depot = 7", condition{depot, 7})
	plan("depot = 7 and region = 1", condition{depot, 7}, condition{region, 1})
}
```

```js
const ROWS = 200_000, PAGES = 4_000;
const SEQ_PAGE = 400, RANDOM_PAGE = 1600, ROW = 4, ENTRY = 2, COMPARE = 1; // units of 0.0025

function parcel(i) {
  const status = i % 2000 === 0 ? 'lost' : i % 10 === 1 ? 'open' : 'delivered';
  const depot = i % 50;
  return { status, depot, region: Math.floor(depot / 5) };   // the depot decides the region
}
const table = Array.from({ length: ROWS }, (_, i) => parcel(i));

const stats = new Map();                 // ANALYZE: how often does each value occur?
for (const row of table) {
  for (const [column, value] of Object.entries(row)) {
    const key = `${column}=${value}`;
    stats.set(key, (stats.get(key) ?? 0) + 1);
  }
}

const indexCost = rows => rows * (RANDOM_PAGE + ROW + ENTRY + COMPARE);
const units = cost => Math.floor(cost / 400);

function plan(name, conditions) {
  const wanted = Object.entries(conditions);
  let expected = ROWS;
  for (const [column, value] of wanted) {                    // as if columns were independent
    expected = Math.floor(expected * stats.get(`${column}=${value}`) / ROWS);
  }
  const full = PAGES * SEQ_PAGE + ROWS * (ROW + COMPARE * wanted.length);
  const useIndex = indexCost(expected) < full;               // one index on exactly these columns
  const actual = table.filter(row => wanted.every(([c, v]) => row[c] === v)).length;
  const real = useIndex ? indexCost(actual) : full;
  console.log(`${name}: expect ${expected} rows, full ${units(full)}, ` +
    `index ${units(indexCost(expected))} -> ${useIndex ? 'index' : 'full'} scan`);
  console.log(`  really ${actual} rows, cost ${units(real)}${real > full ? ' (bad plan)' : ''}`);
}

plan('status = lost', { status: 'lost' });
plan('depot = 7', { depot: 7 });
plan('depot = 7 and region = 1', { depot: 7, region: 1 });
```

```output
status = lost: expect 100 rows, full 6500, index 401 -> index scan
  really 100 rows, cost 401
depot = 7: expect 4000 rows, full 6500, index 16070 -> full scan
  really 4000 rows, cost 6500
depot = 7 and region = 1: expect 400 rows, full 7000, index 1607 -> index scan
  really 4000 rows, cost 16070 (bad plan)
```

**What differs between the languages.** Try `status = delivered`: the product `expected * count` is 200,000 x 179,900, about 36 billion. A 32-bit `int` in Java or C++ would overflow, so both use 64 bits. Go's `int` has 64 bits on normal servers. JavaScript numbers are exact up to about 9 quadrillion, but a division needs `Math.floor`.

## What goes wrong
- **Old statistics.** After a large import, the planner still believes that the table is small. Fix: run `ANALYZE parcels` as the last step of the import.
- **Columns that belong together.** City and country, or depot and region, give an estimate that is far too low. Fix: `CREATE STATISTICS s (dependencies, mcv) ON depot, region FROM parcels`, then `ANALYZE`.
- **A condition that hides the column.** For `WHERE date(created_at) = '2026-05-01'` there are no statistics on the expression, so the planner guesses. Fix: a range on the plain column.
- **Tests on a tiny table.** A table that fits on one page is practically always scanned in full, with or without an index. Test with realistic data.
- **`EXPLAIN ANALYZE` on a DELETE.** It really runs the statement. Put it between `BEGIN` and `ROLLBACK`.

| You see | Do this |
|---|---|
| `rows` differ by 10 times or more | Repair the lowest such step first |
| Large `Rows Removed by Filter` | An index with this column |
| `Sort Method: external merge  Disk` | An index in this order, or more `work_mem` |

## One level deeper
**The sample is small.** With the default `default_statistics_target = 100`, PostgreSQL reads 300 x 100 = 30,000 rows and keeps up to 100 common values per column. For a billion rows this is thin. You can raise the target per column.

**Errors multiply.** If each of four joins is estimated three times too low, the result is 3 x 3 x 3 x 3 = 81 times too low. The planner then likes a nested loop, which is perfect for 100 rows and may be slow for 8,100.

**Join order.** Ten tables can be joined in 10! = 3,628,800 simple orders. PostgreSQL does not try each one. It keeps the best plan for each **set** of tables and builds larger sets from them. From 12 tables on (`geqo_threshold`) it uses a genetic algorithm, which tries only a part of the orders. Explicit `JOIN`s are reordered only up to `join_collapse_limit = 8`.

**Prepared statements.** The first five runs get a plan for their real values. After that, PostgreSQL may switch to one **generic plan** for all values if its estimated cost is not much higher. Hence "fast five times, then slow". Test with `plan_cache_mode = force_custom_plan`.

**The trap of LIMIT.** For `WHERE depot = 7 ORDER BY id LIMIT 10`, the planner may walk through the index on `id` and hope to meet ten matches soon. It assumes that matches are spread evenly. If they are all at the end, it reads almost everything. An index on `(depot, id)` removes the gamble, see [[covering-index]].

`SET enable_seqscan = off` in one session shows the cost of the alternative. It is no repair for production.

## Check yourself
? What is the difference between `EXPLAIN` and `EXPLAIN ANALYZE`?
! `EXPLAIN` shows only the plan with estimates. `EXPLAIN ANALYZE` runs the query and adds the real times, rows and loops.

? A step shows `actual time=0.02..0.03 rows=2 loops=50000`. How long did it take, and how many rows did it return?
! The numbers are averages per loop. About 0.03 ms x 50,000 = 1,500 ms, and 2 x 50,000 = 100,000 rows.

? Why can a full scan be better than an index?
! An index scan jumps to a table page for each match, and a random page costs more than the next page in order. If many rows match, reading everything once is cheaper.

? A report runs in 2 seconds on Friday and in 10 minutes on Monday after a weekend import. The SQL did not change. What do you check?
! The plan, with `EXPLAIN (ANALYZE, BUFFERS)`. Probably the statistics are old, a step expects a few rows and gets very many, and a nested loop was chosen. Run `ANALYZE` on the imported tables and compare the plan again.
