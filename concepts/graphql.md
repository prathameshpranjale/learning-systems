short: GraphQL lets the client name exactly the fields it needs, in one request. The server fills each field with its own function, so a list can cause one database query per row: the N+1 problem.
lessons: api-design/10, api-design/20, api-design/4
---
## In plain words
In a canteen with fixed menus you order number 3 and get everything on it, wanted or not. At a counter you hand over a list: rice, no salad, two spoons of curry. You get one plate with exactly that.

**GraphQL** is the counter. It is a query language for APIs: the client sends a list of fields, and the answer has the same shape as the list.

Now watch the kitchen. If the cook walks to the store room once for every item on every plate, ten plates mean many walks. That is the **N+1 problem**: one query for a list, and then one more for each of its N rows.

## Why it exists
With [[rest]] the server decides what an answer contains. Two problems follow:

- **Over-fetching.** The phone shows a title, but gets 40 fields for each book.
- **Under-fetching.** The screen needs a book, its author and its reviews. That is three requests. When the third needs an ID from the second, the phone waits for one after the other.

A team can build one endpoint for each screen. With six apps and weekly changes, the back end then spends its time on such endpoints. Facebook built GraphQL for its mobile apps in 2012 and published it in 2015.

The freedom has a price. The server no longer knows in advance what a request will ask for, or what it will cost.

## How it works
The server publishes a **schema**: all types, their fields, and what they point to. `!` means "never null".

```
type Query  { books: [Book!]! }
type Book   { title: String!  author: Author }
type Author { name: String! }
```

A client asks:

```
{ books { title author { name } } }
```

### From query to answer
1. The server parses the text and checks it against the schema. An unknown field is refused before any data is loaded.
2. It calls the **resolver** of `books`. A resolver is the function that delivers the value of one field.
3. For each book in the list, it calls the resolvers of `title` and `author`.
4. For each author it calls the resolver of `name`, and so on, down to simple values.

Step 3 is the trap. The resolver of `author` sees **one** book. It does not know that 49 others are waiting for the same thing, so it runs its own query.

### The DataLoader
A **DataLoader** stands between the resolvers and the database. A resolver no longer says "query now". It says "I need author 7" and gets a promise, a placeholder for a later value.

```graph
node Author of book 1 0 0
node Author of book 2 0 1
node Author of book 3 0 2
node DataLoader 1 1
node Database 2 1 store
Author of book 1 -> DataLoader: load 7
Author of book 2 -> DataLoader: load 3
Author of book 3 -> DataLoader: load 7
DataLoader -> Database: IN (7, 3)
```

It collects the keys, removes repeated ones, runs one query, and gives each resolver its own row. It also remembers the loaded rows until the request ends.

## Worked example
A page shows 50 books. They have 20 different authors. The query also asks for the publisher of each author, and there are 8 publishers.

| Level | Without batching | With a DataLoader |
|---|---|---|
| Books | 1 | 1 |
| Authors | 50 | 1, with 20 keys |
| Publishers | 50 | 1, with 8 keys |
| **Queries** | **101** | **3** |

Assume that each query takes 2 ms, and that they run one after another. Then the page needs 202 ms or 6 ms in the database.

```bars
Without batching: 101 queries
With a DataLoader: 3 queries
```

The rule: without batching, the number grows with the **rows**. With batching, it grows with the **levels** of the query.

## In code
A simulation with a small table in memory and a counter for queries. The loader is asked for five keys and sends three. Real loaders start a new batch for keys that come later; this one runs a single batch. Author 9 was deleted, and the database returns its rows sorted by ID, not in the order of the keys.

```python
AUTHORS = {3: "Ito", 7: "Mora"}                 # author 9 was deleted
BOOKS = [("Tides", 7), ("Maps", 3), ("Salt", 7), ("Echo", 9), ("Rain", 3)]
queries = 0

def select_authors(ids):
    """WHERE id IN (...): sorted by id, and no row for an unknown id."""
    global queries
    queries += 1
    return [(i, AUTHORS[i]) for i in sorted(ids) if i in AUTHORS]

class Loader:
    def __init__(self):
        self.keys, self.rows = [], {}

    def load(self, key):
        if key not in self.keys:
            self.keys.append(key)               # only collect, no query yet
        return lambda: self.rows.get(key)       # the promise: read it after dispatch

    def dispatch(self):
        print("batch: IN (" + ", ".join(map(str, self.keys)) + ")")
        found = select_authors(self.keys)
        print("wrong, by position: author", self.keys[0], "=", found[0][1])
        self.rows = dict(found)                 # right: match the rows by id

queries = 1                                     # the query for the books
for title, author in BOOKS:
    select_authors([author])
print("one by one:", queries, "queries")

queries = 1
loader = Loader()
waiting = [(title, loader.load(author)) for title, author in BOOKS]
loader.dispatch()
for title, author in waiting:
    print(f"{title}: {author() or 'null'}")
print("batched:", queries, "queries")
```

```java
import java.util.*;
import java.util.function.Supplier;
import java.util.stream.Collectors;

public class Main {
    record Book(String title, int author) {}
    record Author(int id, String name) {}
    static final Map<Integer, String> AUTHORS = Map.of(3, "Ito", 7, "Mora");   // 9 was deleted
    static final List<Book> BOOKS = List.of(new Book("Tides", 7), new Book("Maps", 3),
        new Book("Salt", 7), new Book("Echo", 9), new Book("Rain", 3));
    static int queries;

    /** WHERE id IN (...): sorted by id, and no row for an unknown id. */
    static List<Author> selectAuthors(Collection<Integer> ids) {
        queries++;
        return ids.stream().sorted().filter(AUTHORS::containsKey)
            .map(id -> new Author(id, AUTHORS.get(id))).toList();
    }

    static class Loader {
        final Set<Integer> keys = new LinkedHashSet<>();    // no repeats, order kept
        Map<Integer, String> rows = Map.of();

        Supplier<String> load(int key) {
            keys.add(key);                                  // only collect, no query yet
            return () -> rows.get(key);                     // the promise: read it after dispatch
        }
        void dispatch() {
            System.out.println("batch: IN (" + keys.stream().map(String::valueOf)
                .collect(Collectors.joining(", ")) + ")");
            var found = selectAuthors(keys);
            System.out.println("wrong, by position: author " + keys.iterator().next()
                + " = " + found.get(0).name());
            rows = found.stream().collect(Collectors.toMap(Author::id, Author::name)); // by id
        }
    }

    public static void main(String[] args) {
        queries = 1;                                        // the query for the books
        for (Book b : BOOKS) selectAuthors(List.of(b.author()));
        System.out.println("one by one: " + queries + " queries");

        queries = 1;
        var loader = new Loader();
        var waiting = new LinkedHashMap<String, Supplier<String>>();
        for (Book b : BOOKS) waiting.put(b.title(), loader.load(b.author()));
        loader.dispatch();
        waiting.forEach((title, author) -> System.out.println(title + ": " + author.get()));
        System.out.println("batched: " + queries + " queries");
    }
}
```

```cpp
#include <algorithm>
#include <functional>
#include <iostream>
#include <map>
#include <string>
#include <utility>
#include <vector>

using Rows = std::vector<std::pair<int, std::string>>;
const std::map<int, std::string> AUTHORS{{3, "Ito"}, {7, "Mora"}};   // author 9 was deleted
const std::vector<std::pair<std::string, int>> BOOKS{
    {"Tides", 7}, {"Maps", 3}, {"Salt", 7}, {"Echo", 9}, {"Rain", 3}};
int queries = 0;

// WHERE id IN (...): sorted by id, and no row for an unknown id.
Rows select_authors(std::vector<int> ids) {
    ++queries;
    std::ranges::sort(ids);
    Rows found;
    for (int id : ids) if (AUTHORS.contains(id)) found.emplace_back(id, AUTHORS.at(id));
    return found;
}

struct Loader {
    std::vector<int> keys;
    std::map<int, std::string> rows;

    std::function<std::string()> load(int key) {
        if (std::ranges::find(keys, key) == keys.end()) keys.push_back(key);  // only collect
        return [this, key] { return rows.contains(key) ? rows.at(key) : "null"; };
    }
    void dispatch() {
        std::cout << "batch: IN (";
        for (size_t i = 0; i < keys.size(); ++i) std::cout << (i ? ", " : "") << keys[i];
        std::cout << ")\n";
        Rows found = select_authors(keys);
        std::cout << "wrong, by position: author " << keys[0] << " = " << found[0].second << "\n";
        rows = {found.begin(), found.end()};     // right: match the rows by id
    }
};

int main() {
    queries = 1;                                 // the query for the books
    for (auto& [title, author] : BOOKS) select_authors({author});
    std::cout << "one by one: " << queries << " queries\n";

    queries = 1;
    Loader loader;
    std::vector<std::function<std::string()>> waiting;
    for (auto& [title, author] : BOOKS) waiting.push_back(loader.load(author));
    loader.dispatch();
    for (size_t i = 0; i < BOOKS.size(); ++i)
        std::cout << BOOKS[i].first << ": " << waiting[i]() << "\n";
    std::cout << "batched: " << queries << " queries\n";
}
```

```go
package main

import (
	"cmp"
	"fmt"
	"slices"
	"strings"
)

type Row struct {
	id   int
	name string
}

var authors = map[int]string{3: "Ito", 7: "Mora"} // author 9 was deleted
var titles = []string{"Tides", "Maps", "Salt", "Echo", "Rain"}
var writtenBy = []int{7, 3, 7, 9, 3} // the author id of each title
var queries int

// WHERE id IN (...): sorted by id, and no row for an unknown id.
func selectAuthors(ids []int) (found []Row) {
	queries++
	slices.Sort(ids)
	for _, id := range ids {
		if name, ok := authors[id]; ok {
			found = append(found, Row{id, name})
		}
	}
	return found
}

type Loader struct {
	keys []int
	rows map[int]string
}

func (l *Loader) Load(key int) func() string {
	if !slices.Contains(l.keys, key) {
		l.keys = append(l.keys, key) // only collect, no query yet
	}
	return func() string { return cmp.Or(l.rows[key], "null") } // the promise, for after Dispatch
}

func (l *Loader) Dispatch() {
	list := strings.Fields(strings.Trim(fmt.Sprint(l.keys), "[]"))
	fmt.Printf("batch: IN (%s)\n", strings.Join(list, ", "))
	found := selectAuthors(slices.Clone(l.keys))
	fmt.Println("wrong, by position: author", l.keys[0], "=", found[0].name)
	l.rows = map[int]string{}
	for _, a := range found {
		l.rows[a.id] = a.name // right: match the rows by id
	}
}

func main() {
	queries = 1 // the query for the books
	for _, id := range writtenBy {
		selectAuthors([]int{id})
	}
	fmt.Println("one by one:", queries, "queries")

	queries = 1
	loader := &Loader{}
	var waiting []func() string
	for _, id := range writtenBy {
		waiting = append(waiting, loader.Load(id))
	}
	loader.Dispatch()
	for i, title := range titles {
		fmt.Printf("%s: %s\n", title, waiting[i]())
	}
	fmt.Println("batched:", queries, "queries")
}
```

```js
const AUTHORS = new Map([[3, 'Ito'], [7, 'Mora']]); // author 9 was deleted
const BOOKS = [['Tides', 7], ['Maps', 3], ['Salt', 7], ['Echo', 9], ['Rain', 3]];
let queries = 0;

// WHERE id IN (...): sorted by id, and no row for an unknown id.
async function selectAuthors(ids) {
  queries++;
  return ids.toSorted((a, b) => a - b).filter(id => AUTHORS.has(id))
    .map(id => ({ id, name: AUTHORS.get(id) }));
}

class Loader {
  keys = new Set();                       // no repeats, order kept
  batch = null;

  async load(key) {
    this.keys.add(key);                   // only collect, no query yet
    // The batch starts by itself, after all resolvers of this level have asked
    this.batch ??= Promise.resolve().then(() => this.dispatch());
    return (await this.batch).get(key) ?? null;
  }
  async dispatch() {
    const keys = [...this.keys];
    console.log(`batch: IN (${keys.join(', ')})`);
    const found = await selectAuthors(keys);
    console.log('wrong, by position: author', keys[0], '=', found[0].name);
    return new Map(found.map(a => [a.id, a.name])); // right: match the rows by id
  }
}

async function main() {
  queries = 1;                            // the query for the books
  for (const [, author] of BOOKS) await selectAuthors([author]);
  console.log('one by one:', queries, 'queries');

  queries = 1;
  const loader = new Loader();
  const names = await Promise.all(BOOKS.map(([, author]) => loader.load(author)));
  BOOKS.forEach(([title], i) => console.log(`${title}: ${names[i]}`));
  console.log('batched:', queries, 'queries');
}
main();
```

```output
one by one: 6 queries
batch: IN (7, 3, 9)
wrong, by position: author 7 = Ito
Tides: Mora
Maps: Ito
Salt: Mora
Echo: null
Rain: Ito
batched: 2 queries
```

**What differs between the languages.** JavaScript has an [[event-loop]], so the loader can start by itself after all resolvers of a level have asked. The other versions call `dispatch` by hand. Real libraries do it for you: Python ones use the event loop of `asyncio`, the Java library is told by the GraphQL engine when a level is complete, and Go libraries usually wait a very short time.

## What goes wrong
- **Rows in the wrong place.** A batch function must return one result per key, in the order of the keys. A database promises neither the order nor a row for each key. The program above shows the result: author 7 gets the wrong name.
- **A loader that lives too long.** It remembers rows. If all requests share one loader, a user can get objects that were loaded for another user, or old data. Create new loaders for each request.
- **A short query with a huge cost.** If authors also have a field `books`, then `books { author { books { author` multiplies again and again. Limit the depth, and calculate a cost before you run the query. For your own apps, accept only registered queries.
- **Monitoring looks only at status codes.** Many servers answer 200 even when a field failed, and put the problem into `errors`. Count these too.

| Choose | When |
|---|---|
| GraphQL | Many different screens, connected data, your own front ends |
| [[rest]] | Public API, simple resources, HTTP caches matter |
| [[grpc]] | Service to service, no browser |

## One level deeper
**N+1 is not a GraphQL problem.** An ORM is a library that turns table rows into objects. With lazy loading, it fetches a related object only when the code touches it. So a loop over orders that touches `order.customer` runs one query for each order. There you know the access path in advance and can write a join, or use `JOIN FETCH` in JPA or `selectinload` in SQLAlchemy. A GraphQL server does not know the path, so batching at run time is the general answer.

**A join is not always better.** Some servers translate the whole query into one SQL statement. That saves round trips. But a join over two lists, such as 10 reviews and 20 tags for one book, returns 200 rows for 30 values. Two batches return 30 rows. See [[sql-join]].

**Limits per parent do not batch easily.** "The three newest reviews of each book" cannot be `IN (...) LIMIT 3`, because the limit counts all rows together. Use a [[window-functions|window function]] with `ROW_NUMBER()`, or a lateral join, which runs a small subquery for each row on the left.

**Null moves upwards.** If a field with `!` fails, its parent becomes null, up to the first field that may be null. In the schema above, `author` has no `!`. So a deleted author costs one name, not the whole list. Choose `!` with this in mind.

**HTTP caches do not help by default.** Requests are usually POST to one URL. Registered queries can be sent as GET with a short ID, and then a CDN, a cache near the user, can keep the answer.

## Check yourself
? What does a resolver do?
! It delivers the value of one field for one object. The server calls resolvers level by level, and the results form the answer.

? A query lists 30 orders, each with its customer. How many database queries run without batching, and how many with it?
! Without: 1 + 30 = 31. With a DataLoader: 2, one for the orders and one with the different customer IDs.

? Why must a batch function put the results in the order of the keys?
! The loader hands out results by position. The database may sort them differently and leaves out missing rows. So build a map by ID, and write null for each key without a row.

? After a DataLoader was added, one user sometimes sees a field of another user. What happened?
! The loader is probably created once for the whole server. Its memory then serves all users, and the permission check of the second user never runs. Create it per request, and check permissions where the object is loaded.

? Why is a limit on the depth of a query not enough?
! Lists multiply. Three levels with 100 entries each are already a million objects. Calculate the cost with the list sizes, and refuse the query before it runs.
