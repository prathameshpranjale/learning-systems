short: NULL means "value unknown or missing". Comparing with it gives neither true nor false but unknown, and SQL has fixed rules for this third value.
lessons: sql/0, sql/6
---
## In plain words
You ask a colleague: "Is Lena older than 30?" The colleague does not know Lena's age. The honest answer is not "yes" and not "no". It is "I do not know". If you now ask for a list of everybody who is *surely* over 30, Lena is not on it. If you ask for everybody who is *surely not* over 30, she is not on that list either.

SQL works in the same way. **NULL** marks a missing value. A comparison with NULL gives a third result, **unknown**, next to true and false. This is **three-valued logic**, and `WHERE` keeps only the rows that are surely true.

## Why it exists
Real data has holes. A customer gave no phone number. A parcel has no delivery date yet. In the [[relational-model|relational model]], each row has the same columns, so something must stand in the empty cell.

Before NULL, people used special values: `0`, `-1`, an empty text, or the date `9999-12-31`. These look like real data. The average of the ages 30, 40 and `-1` is 23, and no error appears. Each program must also know the special value of each column.

NULL is outside the range of every type, so nobody can confuse it with a real age. The price is the third truth value. SQL cannot say that `NULL > 30` is false, because then `NOT (NULL > 30)` would be true, and that would be a claim about a value that nobody knows.

## How it works
Every condition in a `WHERE` goes through these steps:

```flow
Compare values > true, false or unknown > AND, OR, NOT > Keep the row only if true
```

**Step 1: compare.** `=`, `<>`, `<`, `>` and `LIKE` give unknown when one side is NULL. This includes `NULL = NULL`, because two unknown values may or may not be equal. Only `IS NULL` and `IS NOT NULL` ask about the hole itself, and they always answer true or false.

**Step 2: combine.** Do not learn the tables by heart. Ask: "Could the missing value change the result?"

- `false AND unknown` is **false**. One false is enough, whatever the other one is.
- `true AND unknown` is **unknown**. The missing part decides.
- `true OR unknown` is **true**. One true is enough.
- `false OR unknown` is **unknown**.
- `NOT unknown` is **unknown**.

A short form: put them in the order false < unknown < true. Then `AND` is the minimum, and `OR` is the maximum.

**Step 3: decide.** `WHERE`, `HAVING` and `ON` keep a row only for **true**. Here unknown acts like false. A `CHECK` constraint works the other way round: it rejects a row only for **false**. So `CHECK (price > 0)` accepts a NULL price.

### Outside of conditions
Arithmetic passes the hole on: `100 + NULL` is NULL. Aggregates such as `SUM` and `AVG` skip NULLs. `GROUP BY` and `DISTINCT` put all NULLs into one group, although `NULL = NULL` is not true.

## Worked example
A table `staff` has three rows. The column `boss` holds the id of the boss.

| id | name | age | boss |
|---|---|---|---|
| 1 | Ines | 45 | NULL |
| 2 | Omar | NULL | 1 |
| 3 | Lena | 28 | 1 |

First, `age > 30` and its opposite:

| Name | `age > 30` | `NOT (age > 30)` |
|---|---|---|
| Ines | true | false |
| Omar | unknown | unknown |
| Lena | false | true |

The first query returns one row, the second returns one row, and the table has three. Omar is in neither.

Now "who is nobody's boss?" with `id NOT IN (SELECT boss FROM staff)`. The list is (NULL, 1, 1). For Lena, id 3:

1. `3 NOT IN (NULL, 1)` means `3 <> NULL AND 3 <> 1`.
2. That is `unknown AND true`.
3. The minimum is unknown, so Lena is dropped.

Ines, id 1, gives `unknown AND false`, which is false. No row can reach true, so the query returns nothing. The correct answer is Omar and Lena. `NOT EXISTS` finds both, because it asks "is there a matching row?", and that question always has a clear answer.

The aggregates on the same table: `COUNT(*)` is 3, `COUNT(age)` is 2, and `AVG(age)` is (45 + 28) / 2 = **36.5**, not 73 / 3.

## In code
The program builds the three values from the numbers 0, 1 and 2, prints the tables, and evaluates the `WHERE` and `NOT IN` examples. The values of the host language are only used to store the hole. The logic is our own.

```python
FALSE, UNKNOWN, TRUE = 0, 1, 2          # the order makes AND a minimum and OR a maximum
NAMES = ["false", "unknown", "true"]

def truth(b): return TRUE if b else FALSE
def negate(x): return 2 - x             # unknown stays in the middle
def greater(a, b): return UNKNOWN if a is None or b is None else truth(a > b)
def equal(a, b): return UNKNOWN if a is None or b is None else truth(a == b)

def not_in(x, values):
    result = TRUE
    for v in values:                    # x <> v1 AND x <> v2 AND ...
        result = min(result, negate(equal(x, v)))
    return result

for a in (FALSE, UNKNOWN, TRUE):
    for b in range(a, 3):
        print(f"{NAMES[a]}, {NAMES[b]}: AND {NAMES[min(a, b)]}, OR {NAMES[max(a, b)]}")

staff = [(1, "Ines", 45, None), (2, "Omar", None, 1), (3, "Lena", 28, 1)]
bosses = [s[3] for s in staff]
for id, name, age, _ in staff:
    over = greater(age, 30)
    print(f"{name}: age > 30 {NAMES[over]}, NOT {NAMES[negate(over)]},"
          f" NOT IN {NAMES[not_in(id, bosses)]}, WHERE keeps {'yes' if over == TRUE else 'no'},"
          f" CHECK accepts {'no' if over == FALSE else 'yes'}")
```

```java
import java.util.*;

public class Main {
    enum Truth {                                    // the order makes AND a minimum
        FALSE, UNKNOWN, TRUE;
        static Truth of(boolean b) { return b ? TRUE : FALSE; }
        Truth and(Truth o) { return compareTo(o) <= 0 ? this : o; }
        Truth or(Truth o) { return compareTo(o) >= 0 ? this : o; }
        Truth not() { return values()[2 - ordinal()]; }   // unknown stays in the middle
        @Override public String toString() { return name().toLowerCase(Locale.ROOT); }
    }
    record Staff(int id, String name, Integer age, Integer boss) {}

    static Truth greater(Integer a, Integer b) {
        return a == null || b == null ? Truth.UNKNOWN : Truth.of(a > b);
    }
    static Truth equal(Integer a, Integer b) {
        return a == null || b == null ? Truth.UNKNOWN : Truth.of(a.equals(b));
    }
    static Truth notIn(Integer x, List<Integer> values) {
        Truth result = Truth.TRUE;
        for (Integer v : values) result = result.and(equal(x, v).not());  // x <> v1 AND ...
        return result;
    }

    public static void main(String[] args) {
        for (Truth a : Truth.values())
            for (Truth b : Truth.values())
                if (a.compareTo(b) <= 0)
                    System.out.printf("%s, %s: AND %s, OR %s%n", a, b, a.and(b), a.or(b));

        var staff = List.of(new Staff(1, "Ines", 45, null), new Staff(2, "Omar", null, 1),
            new Staff(3, "Lena", 28, 1));
        var bosses = new ArrayList<Integer>();      // List.of would refuse a null
        for (Staff s : staff) bosses.add(s.boss());
        for (Staff s : staff) {
            Truth over = greater(s.age(), 30);
            System.out.printf("%s: age > 30 %s, NOT %s, NOT IN %s, WHERE keeps %s,"
                    + " CHECK accepts %s%n", s.name(), over, over.not(), notIn(s.id(), bosses),
                over == Truth.TRUE ? "yes" : "no", over == Truth.FALSE ? "no" : "yes");
        }
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <optional>
#include <string>
#include <vector>

enum Truth { False, Unknown, True };       // the order makes AND a minimum and OR a maximum
const std::string names[] = {"false", "unknown", "true"};
using Int = std::optional<int>;            // nullopt plays the part of NULL

Truth truth(bool b) { return b ? True : False; }
Truth negate(Truth x) { return Truth(2 - x); }           // unknown stays in the middle
Truth greater(Int a, Int b) { return a && b ? truth(*a > *b) : Unknown; }
Truth equal(Int a, Int b) { return a && b ? truth(*a == *b) : Unknown; }

Truth notIn(Int x, const std::vector<Int>& values) {
    Truth result = True;
    for (Int v : values) result = std::min(result, negate(equal(x, v)));  // x <> v1 AND ...
    return result;
}

struct Staff { int id; std::string name; Int age; Int boss; };

int main() {
    for (Truth a : {False, Unknown, True})
        for (Truth b : {False, Unknown, True})
            if (a <= b)
                std::cout << names[a] << ", " << names[b] << ": AND " << names[std::min(a, b)]
                          << ", OR " << names[std::max(a, b)] << "\n";

    const std::vector<Staff> staff{
        {1, "Ines", 45, std::nullopt}, {2, "Omar", std::nullopt, 1}, {3, "Lena", 28, 1}};
    std::vector<Int> bosses;
    for (auto& s : staff) bosses.push_back(s.boss);
    for (auto& s : staff) {
        Truth over = greater(s.age, 30);
        std::cout << s.name << ": age > 30 " << names[over] << ", NOT " << names[negate(over)]
                  << ", NOT IN " << names[notIn(s.id, bosses)]
                  << ", WHERE keeps " << (over == True ? "yes" : "no")
                  << ", CHECK accepts " << (over == False ? "no" : "yes") << "\n";
    }
}
```

```go
package main

import "fmt"

type Truth int

const (
	False   Truth = iota // the order makes AND a minimum and OR a maximum
	Unknown
	True
)

func (t Truth) String() string { return [...]string{"false", "unknown", "true"}[t] }
func (t Truth) Not() Truth     { return 2 - t } // unknown stays in the middle

func compare(a, b *int, test func(a, b int) bool) Truth { // nil = NULL
	if a == nil || b == nil {
		return Unknown
	}
	if test(*a, *b) {
		return True
	}
	return False
}

func notIn(x *int, values []*int) Truth {
	result := True
	for _, v := range values { // x <> v1 AND x <> v2 AND ...
		result = min(result, compare(x, v, func(a, b int) bool { return a != b }))
	}
	return result
}

func main() {
	for a := False; a <= True; a++ {
		for b := a; b <= True; b++ {
			fmt.Printf("%v, %v: AND %v, OR %v\n", a, b, min(a, b), max(a, b))
		}
	}
	type Staff struct {
		id        int
		name      string
		age, boss *int
	}
	one, a45, a28, limit := 1, 45, 28, 30
	staff := []Staff{{1, "Ines", &a45, nil}, {2, "Omar", nil, &one}, {3, "Lena", &a28, &one}}
	bosses := []*int{nil, &one, &one}
	yes := map[bool]string{true: "yes", false: "no"}
	for _, s := range staff {
		over := compare(s.age, &limit, func(a, b int) bool { return a > b })
		fmt.Printf("%s: age > 30 %v, NOT %v, NOT IN %v, WHERE keeps %s, CHECK accepts %s\n",
			s.name, over, over.Not(), notIn(&s.id, bosses), yes[over == True], yes[over != False])
	}
}
```

```js
const FALSE = 0, UNKNOWN = 1, TRUE = 2;   // the order makes AND a minimum and OR a maximum
const NAMES = ['false', 'unknown', 'true'];

const truth = b => (b ? TRUE : FALSE);
const not = x => 2 - x;                   // unknown stays in the middle
const greater = (a, b) => (a === null || b === null ? UNKNOWN : truth(a > b));
const equal = (a, b) => (a === null || b === null ? UNKNOWN : truth(a === b));
// x <> v1 AND x <> v2 AND ...
const notIn = (x, values) => values.reduce((r, v) => Math.min(r, not(equal(x, v))), TRUE);

for (let a = FALSE; a <= TRUE; a++) {
  for (let b = a; b <= TRUE; b++) {
    const and = NAMES[Math.min(a, b)], or = NAMES[Math.max(a, b)];
    console.log(`${NAMES[a]}, ${NAMES[b]}: AND ${and}, OR ${or}`);
  }
}

const staff = [
  { id: 1, name: 'Ines', age: 45, boss: null },
  { id: 2, name: 'Omar', age: null, boss: 1 },
  { id: 3, name: 'Lena', age: 28, boss: 1 },
];
const bosses = staff.map(s => s.boss);
for (const s of staff) {
  const over = greater(s.age, 30);
  console.log(`${s.name}: age > 30 ${NAMES[over]}, NOT ${NAMES[not(over)]}, ` +
    `NOT IN ${NAMES[notIn(s.id, bosses)]}, WHERE keeps ${over === TRUE ? 'yes' : 'no'}, ` +
    `CHECK accepts ${over === FALSE ? 'no' : 'yes'}`);
}
```

```output
false, false: AND false, OR false
false, unknown: AND false, OR unknown
false, true: AND false, OR true
unknown, unknown: AND unknown, OR unknown
unknown, true: AND unknown, OR true
true, true: AND true, OR true
Ines: age > 30 true, NOT false, NOT IN false, WHERE keeps yes, CHECK accepts yes
Omar: age > 30 unknown, NOT unknown, NOT IN unknown, WHERE keeps no, CHECK accepts yes
Lena: age > 30 false, NOT true, NOT IN unknown, WHERE keeps no, CHECK accepts no
```

**What differs between the languages.** An empty value in these languages is *not* a SQL NULL: `None == None`, `null == null`, `nil == nil` and `nullopt == nullopt` are all true. The order operators differ even more. `None > 30` raises an error in Python, a null `Integer` throws in Java, and `null > -1` is true in JavaScript, because null becomes 0. In C++, an empty `optional` is smaller than every value, without any warning. In Go, `==` on two `*int` compares the addresses and not the numbers, and reading through a nil pointer stops the program.

## What goes wrong
- **`WHERE city <> 'Pune'` loses rows.** Rows without a city vanish. Write `city IS DISTINCT FROM 'Pune'`, or add `OR city IS NULL`. MySQL has the operator `<=>` for "equal, and NULL counts as a value".
- **`NOT IN` with a subquery returns nothing.** One NULL in the list is enough. Use `NOT EXISTS`.
- **`= NULL` in a query.** It is valid SQL, but it never matches a row. A parameter that happens to be NULL has the same effect. Use `IS NULL`.
- **`SUM` over no rows is NULL, not 0.** Then `balance + SUM(...)` is NULL as well. Write `COALESCE(SUM(x), 0)`. `COALESCE` returns its first argument that is not NULL.
- **Text joined with a NULL disappears.** `first || ' ' || middle` is NULL in PostgreSQL if there is no middle name. `concat_ws(' ', first, middle)` skips NULLs.

| Choose | When |
|---|---|
| `NOT NULL` | The default for each column. Leave it out only for a reason. |
| NULL | The value is really unknown, or does not exist yet |
| A separate table | A group of columns is empty for most rows |

## One level deeper
**Unique columns.** By default PostgreSQL, MySQL and SQLite allow many NULLs under a `UNIQUE` constraint. PostgreSQL 15 added `UNIQUE NULLS NOT DISTINCT`, which allows only one.

**Sorting.** The standard leaves the place of NULLs to the database. PostgreSQL and Oracle treat NULL as larger than all values, so it comes last in ascending order. MySQL, SQL Server and SQLite put it first. This surprises you with `ORDER BY score DESC LIMIT 10` in PostgreSQL: the top ten may be ten rows without a score. Write `NULLS LAST`.

**Speed.** `NOT EXISTS` can run as an anti join, a [[sql-join|join]] that keeps the rows without a partner. `NOT IN` has other rules for NULL, so PostgreSQL could not do this for many years. Version 19 can convert it when it can prove that no NULL is possible, for example from `NOT NULL` columns. A constraint is therefore also information for the [[query-planner]].

**On disk.** A PostgreSQL row does not store the missing value. If a row has at least one NULL, its header gets a small bitmap with one bit per column. The bit says whether the value is there. So a NULL costs almost nothing.

**Oracle is special.** It treats an empty text as NULL. So `name = ''` is never true there.

**Two meanings.** NULL can say "we do not know the phone number" or "this person has no phone". SQL cannot tell them apart. If the difference matters, add a status column.

## Check yourself
? Why is `NULL = NULL` not true?
! NULL means that the value is not known. Two unknown values may be equal or different, so the answer is unknown. To ask whether a value is missing, use `IS NULL`.

? What is `false AND NULL`, and what is `true AND NULL`?
! The first is false, because one false decides an AND. The second is unknown, because the missing part decides.

? A table has 1,000 rows. `WHERE status = 'open'` returns 300, and `WHERE status <> 'open'` returns 650. Where are the others?
! 50 rows have a NULL status. Both conditions are unknown for them. Count them with `WHERE status IS NULL`.

? A column has `CHECK (discount <= 50)`, and still some rows have no discount value. Is the constraint broken?
! No. A CHECK rejects a row only when the condition is false. For NULL it is unknown, so the row is accepted. Add `NOT NULL` if a value is required.

? A clean-up job deletes sessions `WHERE user_id NOT IN (SELECT user_id FROM active_users)`. It worked for a year, and since yesterday it deletes nothing. What happened?
! A NULL was probably added to `active_users`. Now the condition can never be true. Use `NOT EXISTS`, and declare the column `NOT NULL`.
