short: A join puts rows of two tables side by side when a condition is true. It answers questions whose facts live in more than one table.
lessons: sql/6, sql/0, sql/11
---
## In plain words
Picture two lists on a table. The left list has authors. The right list has books, and each book carries the number of its author. You put a finger on the first author, go down the whole book list, and write a new line for every book with the same number. Then you move to the next author.

An author with two books gives two lines. An author without a book gives none, unless you decide to write the name with an empty space beside it.

A **join** is exactly this: it combines each row of one table with each row of another table for which a condition is true. The type of join decides what happens to rows that find no partner.

## Why it exists
A good schema stores each fact once. The name of an author stands in `authors`, and a book holds only the author's id. This follows from the [[relational-model]] and from [[normalization]]. But a screen wants "title and author name" together, so something must bring the parts back.

Without a join, the program does it. It reads 100 books, and then sends one more query per book to get the author. That is 101 trips to the database. This is the N+1 problem, see [[graphql|GraphQL and the N+1 problem]].

A join moves the work to the place where the data is. The database sees the complete question, knows the sizes and the indexes, and can choose a fast method. It also needs one trip in place of 101.

## How it works
You can explain every join with three logical steps:

1. **Build all pairs.** Every left row meets every right row. This is a CROSS JOIN.
2. **Keep the pairs for which `ON` is true.** This is an INNER JOIN.
3. **Add the rows without a partner.** LEFT adds the lonely left rows, RIGHT the lonely right rows, FULL both. The missing columns are filled with NULL.

```graph
node Ines 0 0 user
node Omar 0 1.5 user
node Lena 0 3 user
node Book 10 en 2 0
node Book 11 fr 2 1
node Book 12 fr 2 2
node Book 13 no author 2 3
Ines -> Book 10 en: 1 = 1
Ines -> Book 11 fr: 1 = 1
Omar -> Book 12 fr: 2 = 2
```

Every arrow is one row of the INNER JOIN. Lena and book 13 have no arrow. Only an outer join shows them.

Only after these steps does `WHERE` run. So `ON` decides **which rows match**, and `WHERE` decides **which finished rows stay**. For an INNER JOIN the result is the same. For a LEFT JOIN it is not.

Book 13 has a NULL in its author column. `NULL = 1` is not true, and even `NULL = NULL` is not true, so a NULL key never matches anything. See [[null-logic|NULL logic]].

### How many rows come out?
Look at one key value. If it appears `a` times on the left and `b` times on the right, it gives `a x b` rows. The result of an INNER JOIN is the sum of these products. If the key is unique on one side, that side cannot multiply the other. This one rule explains most wrong totals.

## Worked example
Each author has books, with copies sold, and awards.

| Author | Books (copies) | Awards |
|---|---|---|
| Ines | 10 (400), 11 (100) | 3 |
| Omar | 12 (250) | 0 |

Somebody wants copies and awards in one report:

```sql
SELECT a.name, SUM(b.copies) AS copies, COUNT(w.id) AS awards
FROM authors a
JOIN books b       ON b.author_id = a.id
LEFT JOIN awards w ON w.author_id = a.id
GROUP BY a.id, a.name;
```

Count the rows before the `GROUP BY`:

| Author | Books x awards | Rows | SUM(copies) | Correct |
|---|---|---|---|---|
| Ines | 2 x 3 | 6 | (400 + 100) x 3 = **1,500** | 500 |
| Omar | 1 x 1 (NULL row) | 1 | 250 | 250 |

The award count is wrong too: 6 in place of 3. Omar's line is correct, which makes the bug hard to see in a small test. Books and awards have nothing to do with each other, but both hang on the author, so they multiply. This is called **fan-out**.

The cure is to bring each side down to one row per author first:

```sql
SELECT a.name, b.copies, COALESCE(w.awards, 0) AS awards
FROM authors a
JOIN (SELECT author_id, SUM(copies) AS copies
      FROM books GROUP BY author_id) b ON b.author_id = a.id
LEFT JOIN (SELECT author_id, COUNT(*) AS awards
      FROM awards GROUP BY author_id) w ON w.author_id = a.id;
-- Ines 500 3, Omar 250 0
```

Now every join is 1 x 1. `SUM(DISTINCT b.copies)` is not a cure: two books that both sold 400 copies would count once.

## In code
The program follows the three logical steps for the authors and books in the picture. It is a simulation of the meaning of a join, not of the fast methods inside a database. Three output lines need attention. With `en in ON`, Omar and Lena stay, with an empty partner. With `en in WHERE`, both are gone. The last line is LEFT JOIN plus `WHERE b.id IS NULL`: it finds the authors without a book.

```python
authors = [(1, "Ines"), (2, "Omar"), (3, "Lena")]
books = [(10, 1, "en"), (11, 1, "fr"), (12, 2, "fr"), (13, None, "en")]

def same_author(a, b):
    return b[1] is not None and a[0] == b[1]    # a NULL key matches nothing

def join(on, keep_left=False, keep_right=False):
    rows, matched = [], set()
    for a in authors:
        found = False
        for b in books:
            if on(a, b):
                rows.append((a, b))             # one row per match, not per author
                matched.add(b[0])
                found = True
        if keep_left and not found:
            rows.append((a, None))
    if keep_right:
        rows += [(None, b) for b in books if b[0] not in matched]
    return rows

def show(title, rows):
    cells = [f"{a[1] if a else 'none'}-{b[0] if b else 'none'}" for a, b in rows]
    print(title + ":", *cells)

left = join(same_author, keep_left=True)
show("INNER", join(same_author))
show("LEFT", left)
show("FULL", join(same_author, True, True))
show("LEFT, en in ON", join(lambda a, b: same_author(a, b) and b[2] == "en", True))
show("LEFT, en in WHERE", [r for r in left if r[1] and r[1][2] == "en"])
show("without a book", [r for r in left if r[1] is None])
```

```java
import java.util.*;
import java.util.function.BiPredicate;
import java.util.stream.Collectors;

public class Main {
    record Author(int id, String name) {}
    record Book(int id, Integer authorId, String lang) {}
    record Row(Author a, Book b) {}

    static final List<Author> AUTHORS =
        List.of(new Author(1, "Ines"), new Author(2, "Omar"), new Author(3, "Lena"));
    static final List<Book> BOOKS = List.of(new Book(10, 1, "en"), new Book(11, 1, "fr"),
        new Book(12, 2, "fr"), new Book(13, null, "en"));

    static List<Row> join(BiPredicate<Author, Book> on, boolean keepLeft, boolean keepRight) {
        var rows = new ArrayList<Row>();
        var matched = new HashSet<Book>();
        for (Author a : AUTHORS) {
            boolean found = false;
            for (Book b : BOOKS) {
                if (!on.test(a, b)) continue;
                rows.add(new Row(a, b));            // one row per match, not per author
                matched.add(b);
                found = true;
            }
            if (keepLeft && !found) rows.add(new Row(a, null));
        }
        if (keepRight)
            for (Book b : BOOKS) if (!matched.contains(b)) rows.add(new Row(null, b));
        return rows;
    }

    static void show(String title, List<Row> rows) {
        System.out.println(title + ": " + rows.stream()
            .map(r -> (r.a() == null ? "none" : r.a().name()) + "-"
                    + (r.b() == null ? "none" : r.b().id()))
            .collect(Collectors.joining(" ")));
    }

    public static void main(String[] args) {
        // a NULL key matches nothing
        BiPredicate<Author, Book> same = (a, b) -> b.authorId() != null && a.id() == b.authorId();
        BiPredicate<Author, Book> english = (a, b) -> b.lang().equals("en");
        var left = join(same, true, false);
        show("INNER", join(same, false, false));
        show("LEFT", left);
        show("FULL", join(same, true, true));
        show("LEFT, en in ON", join(same.and(english), true, false));
        show("LEFT, en in WHERE",
            left.stream().filter(r -> r.b() != null && r.b().lang().equals("en")).toList());
        show("without a book", left.stream().filter(r -> r.b() == null).toList());
    }
}
```

```cpp
#include <functional>
#include <iostream>
#include <optional>
#include <set>
#include <string>
#include <vector>

struct Author { int id; std::string name; };
struct Book { int id; std::optional<int> author; std::string lang; };
struct Row { const Author* a; const Book* b; };            // nullptr plays the part of NULL
using On = std::function<bool(const Author&, const Book&)>;

const std::vector<Author> authors{{1, "Ines"}, {2, "Omar"}, {3, "Lena"}};
const std::vector<Book> books{
    {10, 1, "en"}, {11, 1, "fr"}, {12, 2, "fr"}, {13, std::nullopt, "en"}};

std::vector<Row> join(const On& on, bool keepLeft, bool keepRight) {
    std::vector<Row> rows;
    std::set<int> matched;
    for (auto& a : authors) {
        bool found = false;
        for (auto& b : books) {
            if (!on(a, b)) continue;
            rows.push_back({&a, &b});                      // one row per match, not per author
            matched.insert(b.id);
            found = true;
        }
        if (keepLeft && !found) rows.push_back({&a, nullptr});
    }
    if (keepRight)
        for (auto& b : books) if (!matched.contains(b.id)) rows.push_back({nullptr, &b});
    return rows;
}

void show(const std::string& title, const std::vector<Row>& rows) {
    std::cout << title << ":";
    for (auto& r : rows)
        std::cout << " " << (r.a ? r.a->name : "none") << "-"
                  << (r.b ? std::to_string(r.b->id) : "none");
    std::cout << "\n";
}

int main() {
    On same = [](auto& a, auto& b) { return b.author && a.id == *b.author; };  // NULL: no match
    On sameEn = [&](auto& a, auto& b) { return same(a, b) && b.lang == "en"; };
    auto left = join(same, true, false), where = left, lonely = left;
    std::erase_if(where, [](auto& r) { return !r.b || r.b->lang != "en"; });
    std::erase_if(lonely, [](auto& r) { return r.b != nullptr; });
    show("INNER", join(same, false, false));
    show("LEFT", left);
    show("FULL", join(same, true, true));
    show("LEFT, en in ON", join(sameEn, true, false));
    show("LEFT, en in WHERE", where);
    show("without a book", lonely);
}
```

```go
package main

import "fmt"

type Book struct {
	id     int
	author *int // nil = NULL
	lang   string
}
type Row struct {
	name string
	b    *Book // nil = no partner
}
type On func(id int, b *Book) bool

var one, two = 1, 2
var authors = []string{"Ines", "Omar", "Lena"} // the ids are 1, 2, 3
var books = []*Book{{10, &one, "en"}, {11, &one, "fr"}, {12, &two, "fr"}, {13, nil, "en"}}

func join(on On, keepLeft, keepRight bool) (rows []Row) {
	matched := map[*Book]bool{}
	for i, name := range authors {
		found := false
		for _, b := range books {
			if on(i+1, b) {
				rows = append(rows, Row{name, b}) // one row per match, not per author
				matched[b], found = true, true
			}
		}
		if keepLeft && !found {
			rows = append(rows, Row{name, nil})
		}
	}
	for _, b := range books {
		if keepRight && !matched[b] {
			rows = append(rows, Row{"none", b})
		}
	}
	return rows
}

func show(title string, rows []Row, where func(b *Book) bool) {
	fmt.Print(title, ":")
	for _, r := range rows {
		if where(r.b) && r.b != nil {
			fmt.Print(" ", r.name, "-", r.b.id)
		} else if where(r.b) {
			fmt.Print(" ", r.name, "-none")
		}
	}
	fmt.Println()
}

func main() {
	same := func(id int, b *Book) bool { return b.author != nil && id == *b.author }
	sameEn := func(id int, b *Book) bool { return same(id, b) && b.lang == "en" }
	all := func(*Book) bool { return true }
	left := join(same, true, false)
	show("INNER", join(same, false, false), all)
	show("LEFT", left, all)
	show("FULL", join(same, true, true), all)
	show("LEFT, en in ON", join(sameEn, true, false), all)
	show("LEFT, en in WHERE", left, func(b *Book) bool { return b != nil && b.lang == "en" })
	show("without a book", left, func(b *Book) bool { return b == nil })
}
```

```js
const authors = [{ id: 1, name: 'Ines' }, { id: 2, name: 'Omar' }, { id: 3, name: 'Lena' }];
const books = [
  { id: 10, author: 1, lang: 'en' }, { id: 11, author: 1, lang: 'fr' },
  { id: 12, author: 2, lang: 'fr' }, { id: 13, author: null, lang: 'en' },
];

const sameAuthor = (a, b) => b.author !== null && a.id === b.author; // a NULL key matches nothing

function join(on, keepLeft = false, keepRight = false) {
  const rows = [], matched = new Set();
  for (const a of authors) {
    const partners = books.filter(b => on(a, b));
    for (const b of partners) {
      rows.push({ a, b });                  // one row per match, not per author
      matched.add(b);
    }
    if (keepLeft && partners.length === 0) rows.push({ a, b: null });
  }
  if (keepRight) for (const b of books) if (!matched.has(b)) rows.push({ a: null, b });
  return rows;
}

const show = (title, rows) =>
  console.log(title + ':', ...rows.map(r => `${r.a?.name ?? 'none'}-${r.b?.id ?? 'none'}`));

const left = join(sameAuthor, true);
show('INNER', join(sameAuthor));
show('LEFT', left);
show('FULL', join(sameAuthor, true, true));
show('LEFT, en in ON', join((a, b) => sameAuthor(a, b) && b.lang === 'en', true));
show('LEFT, en in WHERE', left.filter(r => r.b?.lang === 'en'));
show('without a book', left.filter(r => r.b === null));
```

```output
INNER: Ines-10 Ines-11 Omar-12
LEFT: Ines-10 Ines-11 Omar-12 Lena-none
FULL: Ines-10 Ines-11 Omar-12 Lena-none none-13
LEFT, en in ON: Ines-10 Omar-none Lena-none
LEFT, en in WHERE: Ines-10
without a book: Lena-none
```

**What differs between the languages.** The missing side needs a value for "nothing": `None`, `null`, `nullptr` or `nil`. In all five languages nothing equals nothing, but in SQL it does not. That is why the key test checks for it first. Real programs should not use two loops for large lists: put one side into a [[hash-table]] by its key, and each lookup is O(1).

## What goes wrong
- **LEFT JOIN that behaves like INNER.** `WHERE b.lang = 'en'` throws away the NULL rows. Move the condition into `ON`.
- **Totals that are too high.** Two "many" sides hang on the same parent and multiply. Aggregate each side first. `DISTINCT` on the result often hides the error and does not repair it.
- **`COUNT(*)` after a LEFT JOIN says 1 for an author without books.** The row with NULLs is still a row. Count a column of the right table: `COUNT(b.id)` gives 0.
- **An incomplete condition.** The key of the right table has two columns, such as `(tenant_id, id)`, and the query compares only one. Rows of other customers match. Compare all key columns.
- **Different types on both sides.** A text column is joined to a number column. PostgreSQL reports an error. MySQL converts silently, and often cannot use the index on the text column.

| Choose | When |
|---|---|
| INNER JOIN | Only complete pairs are useful |
| LEFT JOIN | Every left row must appear, with or without a partner |
| `EXISTS` | You only ask whether a partner exists, and need none of its columns |
| `NOT EXISTS` | You want the rows without a partner |

## One level deeper
**Semi join and anti join.** `EXISTS` keeps a left row at most once, however many partners it has. Databases call this a semi join. It cannot fan out, so it is better than `JOIN` plus `DISTINCT`. `NOT EXISTS` becomes an anti join. You see both names in a PostgreSQL plan, for example `Hash Anti Join`.

**The planner knows the trap too.** If `WHERE` contains a condition that can never be true for a NULL row, PostgreSQL changes the LEFT JOIN into an INNER JOIN. So `EXPLAIN` shows a plain `Hash Join` where you wrote `LEFT JOIN`. That is a quick way to find this bug.

**The order is free, up to a point.** Inner joins may run in any order, and the [[query-planner]] picks a cheap one. The number of orders grows very fast. By default, PostgreSQL merges explicit JOIN clauses into one search only up to 8 tables (`join_collapse_limit`). A search over 12 or more tables uses a genetic algorithm, which tries only some of the orders (`geqo_threshold`). Outer joins limit the order further, because not every order gives the same rows.

**The real work** is done by three methods: nested loop, hash join and merge join. The logical result is the same, the cost is not. See [[join-algorithms|join algorithms]]. A nested loop needs a [[db-index]] on the inner key, or it reads the whole inner table again and again.

## Check yourself
? What is the difference between INNER JOIN and LEFT JOIN?
! INNER returns only pairs for which the condition is true. LEFT returns the same pairs, plus each left row without a partner, with NULL in the columns of the right table.

? Table A has a key value 3 times, table B has it 4 times. How many rows does an INNER JOIN give for this value?
! 3 x 4 = 12. Each of the three rows pairs with each of the four.

? A report should list all authors with their number of books in English. Authors with zero are missing. What do you check?
! First, whether the language condition stands in `WHERE`. It belongs in `ON`. Then, whether the join is a LEFT JOIN. Last, whether the query uses `COUNT(b.id)`, because `COUNT(*)` would show 1 for authors with zero.

? After a colleague adds a join to `awards`, the sum of copies is three times too high for some authors and correct for others. Why?
! Those authors have three awards. Each book row now appears three times. Authors with one award, or none in a LEFT JOIN, are not changed. Aggregate the awards per author before the join, or use `EXISTS` if the query only filters by awards.
