short: A window function calculates a value from related rows, such as a rank, a running total or the previous value, and keeps every row. GROUP BY gives one row per group in its place.
lessons: sql/19, sql/1, sql/7
---
## In plain words
Think of the result list of a race that hangs on a wall. Every runner has one line. Next to each line, somebody writes extra notes: "place 2 in your club", "3 seconds behind the runner before you", "best time of your club: 41 minutes". To write such a note, that person looks at other lines. But no line is removed, and no two lines become one.

A **window function** does this for a table. For each row, it calculates one value from a set of related rows, called the **window**, and adds the value as a new column. The number of rows stays the same.

## Why it exists
SQL without windows has two levels only. A normal expression sees **one row**. `SUM` with `GROUP BY` sees a **group**, but melts it into one row. Many questions need both: "each payment, and the balance after it", or "the three newest orders of each customer".

Before window functions, people [[sql-join|joined]] the table with itself. For a running total, each row was joined with all rows before it:

```sql
SELECT a.id, a.km, SUM(b.km) AS so_far
FROM trips a JOIN trips b ON b.driver = a.driver AND b.id <= a.id
GROUP BY a.id, a.km;
```

For a driver with 10,000 trips, this builds 10,000 x 10,001 / 2 = 50,005,000 pairs. A window function sorts the 10,000 rows once and then walks over them once.

## How it works
The part in brackets after `OVER` describes the window. It has three pieces, and each one is optional:

```layers
PARTITION BY driver | which rows belong together; a new partition starts from zero
ORDER BY day | the order inside the partition
ROWS or RANGE or GROUPS BETWEEN | the frame: which rows around the current one count
```

The database does this:

```flow
FROM, WHERE, GROUP BY, HAVING > sort by partition and order > walk row by row > add the column > final ORDER BY, LIMIT
```

1. All filters and groups are finished first. The window sees only the rows that are left.
2. The rows are sorted by the partition columns, then by the order columns.
3. The database walks through the sorted rows. If the partition columns change, it resets its counters.
4. For each row, it calculates the value and hands the row on with one more column.

Step 1 explains a famous error. `WHERE ROW_NUMBER() OVER (...) = 1` is not allowed, because `WHERE` runs before the number exists. Put the window in a subquery or a CTE (a named subquery with `WITH`), and filter outside.

### Three families
- **Ranking**: `ROW_NUMBER`, `RANK`, `DENSE_RANK`, `NTILE`. They make sense only with an `ORDER BY`, and they ignore the frame.
- **Neighbours**: `LAG` reads an earlier row of the partition, `LEAD` a later one. They ignore the frame too.
- **Frame functions**: `SUM`, `AVG`, `COUNT`, `MIN`, `MAX`, and also `FIRST_VALUE` and `LAST_VALUE`. They use only the rows in the frame.

### Peers and the default frame
Rows with equal `ORDER BY` values are called **peers**. If you write `ORDER BY` but no frame, the default is `RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW`. In the `RANGE` world, "current row" means the current row **and all its peers**. `ROWS` counts single rows and does not care about peers.

Without `ORDER BY`, there is no "before" and "after", so the frame is the **whole partition**. `MIN(km) OVER (PARTITION BY driver)` writes the same smallest value next to each row of a driver.

## Worked example
A small table `trips`. Driver Ana has two trips on day 2.

```sql
SELECT id, driver, day, km,
  ROW_NUMBER() OVER (PARTITION BY driver ORDER BY day, id) AS rn,
  RANK()       OVER (PARTITION BY driver ORDER BY day)     AS rnk,
  DENSE_RANK() OVER (PARTITION BY driver ORDER BY day)     AS dense,
  SUM(km) OVER (PARTITION BY driver ORDER BY day, id
                ROWS UNBOUNDED PRECEDING)                  AS by_rows,
  SUM(km) OVER (PARTITION BY driver ORDER BY day)          AS by_range
FROM trips ORDER BY driver, day, id;
```

| id | driver | day | km | rn | rnk | dense | by_rows | by_range |
|---|---|---|---|---|---|---|---|---|
| 4 | Ana | 1 | 20 | 1 | 1 | 1 | 20 | 20 |
| 2 | Ana | 2 | 10 | 2 | 2 | 2 | 30 | 60 |
| 5 | Ana | 2 | 30 | 3 | 2 | 2 | 60 | 60 |
| 1 | Ana | 4 | 5 | 4 | 4 | 3 | 65 | 65 |
| 3 | Ben | 1 | 40 | 1 | 1 | 1 | 40 | 40 |
| 6 | Ben | 3 | 15 | 2 | 2 | 2 | 55 | 55 |

Follow the rows with a pencil:

- Trips 2 and 5 are peers. `RANK` gives both 2 and then jumps to 4. `DENSE_RANK` goes on with 3.
- For trip 2, `by_rows` is 20 + 10 = 30. `by_range` also includes the peer: 20 + 10 + 30 = 60.
- At trip 3 a new partition starts, and all counters begin again.

## In code
This is a small simulation of what a database does: sort once, then one pass. The variable `end` marks the end of the peer group, because the `RANGE` sum must look ahead before it can answer the first peer.

```python
trips = [(1, "Ana", 4, 5), (2, "Ana", 2, 10), (3, "Ben", 1, 40),
         (4, "Ana", 1, 20), (5, "Ana", 2, 30), (6, "Ben", 3, 15)]
trips.sort(key=lambda t: (t[1], t[2], t[0]))      # partition, order, then id for ties

n = len(trips)
i = 0
prev = None
while i < n:
    driver, day = trips[i][1], trips[i][2]
    if driver != prev:                            # a new partition: reset everything
        rn = dense = by_rows = by_range = 0
        prev = driver
    end = i
    while end < n and trips[end][1:3] == (driver, day):
        by_range += trips[end][3]                 # all peers at once
        end += 1
    rank, dense = rn + 1, dense + 1
    for id_, _, _, km in trips[i:end]:
        rn += 1
        by_rows += km                             # one row at a time
        print(f"{id_} {driver} day {day}: rn={rn} rank={rank} dense={dense} "
              f"rows={by_rows} range={by_range}")
    i = end
```

```java
import java.util.*;

public class Main {
    record Trip(int id, String driver, int day, int km) {}

    public static void main(String[] args) {
        var trips = new ArrayList<>(List.of(
            new Trip(1, "Ana", 4, 5), new Trip(2, "Ana", 2, 10), new Trip(3, "Ben", 1, 40),
            new Trip(4, "Ana", 1, 20), new Trip(5, "Ana", 2, 30), new Trip(6, "Ben", 3, 15)));
        trips.sort(Comparator.comparing(Trip::driver)             // partition
            .thenComparingInt(Trip::day).thenComparingInt(Trip::id)); // order, then ties

        String prev = null;
        int rn = 0, dense = 0, byRows = 0, byRange = 0;
        for (int i = 0; i < trips.size(); ) {
            Trip first = trips.get(i);
            if (!first.driver().equals(prev)) {                   // a new partition: reset
                rn = dense = byRows = byRange = 0;
                prev = first.driver();
            }
            int end = i;
            while (end < trips.size() && trips.get(end).driver().equals(prev)
                    && trips.get(end).day() == first.day())
                byRange += trips.get(end++).km();                 // all peers at once
            int rank = rn + 1;
            dense++;
            for (; i < end; i++) {
                Trip t = trips.get(i);
                rn++;
                byRows += t.km();                                 // one row at a time
                System.out.printf("%d %s day %d: rn=%d rank=%d dense=%d rows=%d range=%d%n",
                    t.id(), t.driver(), t.day(), rn, rank, dense, byRows, byRange);
            }
        }
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <string>
#include <tuple>
#include <vector>

struct Trip { int id; std::string driver; int day; int km; };

int main() {
    std::vector<Trip> trips = {{1, "Ana", 4, 5}, {2, "Ana", 2, 10}, {3, "Ben", 1, 40},
                               {4, "Ana", 1, 20}, {5, "Ana", 2, 30}, {6, "Ben", 3, 15}};
    std::sort(trips.begin(), trips.end(), [](const Trip& a, const Trip& b) {
        return std::tie(a.driver, a.day, a.id) < std::tie(b.driver, b.day, b.id);
    });                                              // partition, order, then id for ties

    std::string prev;
    int rn = 0, dense = 0, by_rows = 0, by_range = 0;
    for (std::size_t i = 0; i < trips.size(); ) {
        const Trip& first = trips[i];
        if (first.driver != prev) {                  // a new partition: reset everything
            rn = dense = by_rows = by_range = 0;
            prev = first.driver;
        }
        std::size_t end = i;
        while (end < trips.size() && trips[end].driver == prev && trips[end].day == first.day)
            by_range += trips[end++].km;             // all peers at once
        const int rank = rn + 1;
        ++dense;
        for (; i < end; ++i) {
            const Trip& t = trips[i];
            ++rn;
            by_rows += t.km;                         // one row at a time
            std::cout << t.id << ' ' << t.driver << " day " << t.day << ": rn=" << rn
                      << " rank=" << rank << " dense=" << dense << " rows=" << by_rows
                      << " range=" << by_range << '\n';
        }
    }
}
```

```go
package main

import (
	"cmp"
	"fmt"
	"slices"
)

type trip struct {
	id     int
	driver string
	day    int
	km     int
}

func main() {
	trips := []trip{{1, "Ana", 4, 5}, {2, "Ana", 2, 10}, {3, "Ben", 1, 40},
		{4, "Ana", 1, 20}, {5, "Ana", 2, 30}, {6, "Ben", 3, 15}}
	slices.SortFunc(trips, func(a, b trip) int { // partition, order, then id for ties
		return cmp.Or(cmp.Compare(a.driver, b.driver), a.day-b.day, a.id-b.id)
	})

	prev := ""
	rn, dense, byRows, byRange := 0, 0, 0, 0
	for i := 0; i < len(trips); {
		first := trips[i]
		if first.driver != prev { // a new partition: reset everything
			rn, dense, byRows, byRange = 0, 0, 0, 0
			prev = first.driver
		}
		end := i
		for end < len(trips) && trips[end].driver == prev && trips[end].day == first.day {
			byRange += trips[end].km // all peers at once
			end++
		}
		rank := rn + 1
		dense++
		for ; i < end; i++ {
			t := trips[i]
			rn++
			byRows += t.km // one row at a time
			fmt.Printf("%d %s day %d: rn=%d rank=%d dense=%d rows=%d range=%d\n",
				t.id, t.driver, t.day, rn, rank, dense, byRows, byRange)
		}
	}
}
```

```js
const trips = [
  { id: 1, driver: 'Ana', day: 4, km: 5 }, { id: 2, driver: 'Ana', day: 2, km: 10 },
  { id: 3, driver: 'Ben', day: 1, km: 40 }, { id: 4, driver: 'Ana', day: 1, km: 20 },
  { id: 5, driver: 'Ana', day: 2, km: 30 }, { id: 6, driver: 'Ben', day: 3, km: 15 },
];
const text = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
trips.sort((a, b) => text(a.driver, b.driver) || a.day - b.day || a.id - b.id);

let prev = null;
let rn, dense, byRows, byRange;
for (let i = 0; i < trips.length; ) {
  const { driver, day } = trips[i];
  if (driver !== prev) {                 // a new partition: reset everything
    rn = dense = byRows = byRange = 0;
    prev = driver;
  }
  let end = i;
  while (trips[end]?.driver === driver && trips[end].day === day) {
    byRange += trips[end++].km;          // all peers at once
  }
  const rank = rn + 1;
  dense++;
  for (; i < end; i++) {
    const t = trips[i];
    rn++;
    byRows += t.km;                      // one row at a time
    console.log(`${t.id} ${driver} day ${day}: rn=${rn} rank=${rank} dense=${dense} ` +
      `rows=${byRows} range=${byRange}`);
  }
}
```

```output
4 Ana day 1: rn=1 rank=1 dense=1 rows=20 range=20
2 Ana day 2: rn=2 rank=2 dense=2 rows=30 range=60
5 Ana day 2: rn=3 rank=2 dense=2 rows=60 range=60
1 Ana day 4: rn=4 rank=4 dense=3 rows=65 range=65
3 Ben day 1: rn=1 rank=1 dense=1 rows=40 range=40
6 Ben day 3: rn=2 rank=2 dense=2 rows=55 range=55
```

**What differs between the languages.** The sort of Python, Java (for objects) and JavaScript is **stable**: equal elements keep their old order. `std::sort` in C++ and `slices.SortFunc` in Go do not promise this. Without the `id` in the comparison, trips 2 and 5 could change places there. A database sort gives no promise either, so the same rule holds in SQL: end the order with a unique column.

## What goes wrong
- **The total jumps for rows with the same date.** Cause: the default `RANGE` frame includes peers. Fix: write `ROWS UNBOUNDED PRECEDING` and add a unique column to the order.
- **`LAST_VALUE` returns the row itself.** Cause: the default frame ends at the current row and its peers. Fix: use `FIRST_VALUE` with the opposite order, or let the frame end at `UNBOUNDED FOLLOWING`.
- **Pages show different results on each load.** `ROW_NUMBER` with `ORDER BY day` numbers peers in any order. Fix: `ORDER BY day, id`.
- **A filter changes the numbers.** `WHERE day >= 2` removes day 1 **before** the window runs, so the running total starts too late and `LAG` returns NULL. Fix: calculate in a subquery, filter outside.

| Choose | When |
|---|---|
| `ROW_NUMBER` | You need exactly one row or exactly N rows per group, also for removing duplicates |
| `RANK` | Sport rules: two gold medals, then no silver |
| `DENSE_RANK` | "The third highest **price**": count different values |
| `GROUP BY` | You need only the totals, not the rows |

## One level deeper
In PostgreSQL the plan shows a `WindowAgg` step, usually above a `Sort`. The sort is the expensive part. If it does not fit in `work_mem` (4 MB by default), it goes to temporary files on disk. A [[db-index|database index]] on `(driver, day, id)` can deliver the rows in order, and then no sort is needed.

**A moving frame.** For `ROWS BETWEEN 6 PRECEDING AND CURRENT ROW`, the database can add the new row and subtract the one that leaves. PostgreSQL does this for integer and `numeric` sums. It does not do it for `double precision`, because subtracting [[floating-point|floating-point]] numbers leaves rounding errors. There it adds the whole frame again for each row, which hurts when the frame is long.

**Stopping early.** For `ROW_NUMBER() ... WHERE rn <= 3` around a subquery, PostgreSQL 15 and later put a `Run Condition` into the `WindowAgg` step. After row 3 it stops the calculation for that partition. But the input is still read and sorted. With few groups and many rows in each, one index search per group (`LATERAL` with `LIMIT 3`) wins clearly.

**Pushing a filter down.** An outer `WHERE driver = 'Ana'` can move below the window if `driver` is in `PARTITION BY`, because whole partitions disappear and the others do not change. An outer `WHERE day = 4` cannot move, because the result would be different.

Databases differ. PostgreSQL and SQLite know `GROUPS` frames, MySQL 8 does not. Snowflake, BigQuery and DuckDB have `QUALIFY`, a filter that runs after the window. PostgreSQL (up to 19) and the normal MySQL 8 server lack it. The rows themselves have no order in the [[relational-model]], so only the `ORDER BY` at the end of the query fixes the order of the output.

## Check yourself
? What is the difference between `GROUP BY` and a window function?
! `GROUP BY` returns one row per group, and the single rows are gone. A window function returns every row and adds a value that was calculated from related rows.

? Why can you not write `WHERE ROW_NUMBER() OVER (...) = 1`?
! `WHERE` runs before window functions, so the number does not exist yet. Calculate it in a subquery or CTE and filter in the outer query.

? A running balance is correct for most rows, but three payments of the same day all show the same balance. What happened?
! The query has `ORDER BY paid_on` without a frame. The default frame is `RANGE`, and it includes all peers, so each of the three rows gets the balance at the end of the day. Use `ORDER BY paid_on, id` with a `ROWS` frame.

? "The newest event per device" takes many seconds for 50 devices with millions of events. The plan shows a WindowAgg over all rows. What would you change?
! The window reads all events to keep 50. Create an index on `(device_id, created_at DESC)`, start from the table of devices, and fetch one event per device with `LATERAL ... LIMIT 1`. That makes 50 short index searches.
