short: Data is stored as rows in tables. Keys say which row is meant, and constraints are rules that the database checks on every write.
lessons: sql/5, sql/12, sql/14
---
## In plain words
Think of a library with paper cards. There is one drawer for books and one for loans. Each book card has a unique number in the corner. A loan card does not repeat the title of the book. It only says "book 12". A strict librarian stands beside the drawers. She refuses a loan card for a book that does not exist, and she refuses a second book card with the number 12.

In the **relational model**, data lives in **tables** of rows and columns. A **key** identifies a row, rows point to each other by key values, and **constraints** are rules that the database itself enforces on every write.

## Why it exists
Early databases in the 1960s stored records that were linked by physical pointers. A program had to know the path: go to the customer, follow the pointer to the first order, then to the next one. If somebody changed the storage, the programs broke. A new question often needed a new path.

In 1970 Edgar F. Codd proposed something else. Store only **values**, and let rows refer to each other by equal values, not by addresses. Then the program says *what* it wants, and the database finds out *how* to get it. Today you can add an index, and not one query has to change.

The second reason is trust. Data usually lives longer than the programs that write it. A web app, a nightly script and a person with a SQL console all write to the same tables. A rule that exists only in the app does not hold for the other two. A rule in the database holds for everybody.

## How it works
### Tables, rows and keys
A table has named columns, and each column has a type. The order of the rows means nothing. If you need an order, ask for it with `ORDER BY`.

- A **candidate key** is a minimal set of columns that identifies one row. "Minimal" means that you cannot leave out a column.
- The **primary key** is the candidate key that you choose as the main one. It is unique and never NULL.
- The other candidates should get a `UNIQUE` constraint.
- A **foreign key** is a column, or a group of columns, whose value must exist as a key in another table. The other table may also be the same one, for example `boss_id` in `staff`. A NULL is accepted, and means "no reference". Add `NOT NULL` if every row needs one.

```graph
node members 0 0 store
node loans 1 0 store
node books 2 0 store
loans -> members: member_id
loans -> books: book_id
```

### The rules
To keep it short, the SQL and the example below leave out `members` and `member_id`. They work like `books` and `book_id`.

```sql
CREATE TABLE books (
  id     INTEGER PRIMARY KEY,
  isbn   TEXT    NOT NULL UNIQUE,
  copies INTEGER NOT NULL CHECK (copies >= 0)
);
CREATE TABLE loans (
  id      INTEGER PRIMARY KEY,
  book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE RESTRICT
);
```

### What happens on one INSERT into loans
1. The database checks `NOT NULL` and `CHECK`. They need only the new row, so they are very cheap.
2. It inserts the key into the unique index of the primary key. The [[b-tree]] shows at once whether the value already exists.
3. It looks up `book_id` in the primary key index of `books`. In PostgreSQL this also takes a light lock on the book row, so nobody can delete the book before your transaction ends.
4. If one check fails, the whole statement fails and leaves nothing behind.

Deleting a book works in the other direction. The database looks for loans that point to it, and the `ON DELETE` rule decides: refuse, delete the loans too, or set the column to NULL.

## Worked example
`books` holds one row: id 1, isbn `111`, copies 2. `loans` is empty. Follow each statement.

| # | Statement | Result | Rule |
|---|---|---|---|
| 1 | book (2, `222`, 0) | accepted | |
| 2 | book (2, `333`, 1) | rejected | primary key: id 2 exists |
| 3 | book (3, `111`, 1) | rejected | unique: isbn `111` exists |
| 4 | book (3, NULL, 1) | rejected | not null |
| 5 | book (3, `333`, -1) | rejected | check |
| 6 | loan (10, book 7) | rejected | foreign key: no book 7 |
| 7 | loan (10, book 1) | accepted | |
| 8 | delete book 1 | rejected | loan 10 points to it |
| 9 | delete loan 10, then book 1 | accepted | |

At the end, `books` has one row (id 2) and `loans` has none. Six statements were refused, and the tables were correct after each step.

## In code
A small simulation of a database that checks the five kinds of rules before it stores a row. It runs the statements of the table above.

```python
books, loans = {}, {}          # primary key -> row

def insert_book(id, isbn, copies):
    if isbn is None: return "rejected: isbn is NOT NULL"
    if copies < 0: return "rejected: CHECK copies >= 0"
    if id in books: return f"rejected: PRIMARY KEY {id} exists"
    if any(b["isbn"] == isbn for b in books.values()):   # a real database uses an index
        return f"rejected: UNIQUE isbn {isbn} exists"
    books[id] = {"isbn": isbn, "copies": copies}
    return "accepted"

def insert_loan(id, book_id):
    if id in loans: return f"rejected: PRIMARY KEY {id} exists"
    if book_id not in books: return f"rejected: FOREIGN KEY no book {book_id}"
    loans[id] = book_id
    return "accepted"

def delete_book(id):
    for loan, book_id in loans.items():                  # the rule works in both directions
        if book_id == id: return f"rejected: FOREIGN KEY used by loan {loan}"
    books.pop(id, None)
    return "accepted"

insert_book(1, "111", 2)
print("1", insert_book(2, "222", 0))
print("2", insert_book(2, "333", 1))
print("3", insert_book(3, "111", 1))
print("4", insert_book(3, None, 1))
print("5", insert_book(3, "333", -1))
print("6", insert_loan(10, 7))
print("7", insert_loan(10, 1))
print("8", delete_book(1))
loans.pop(10)
print("9", delete_book(1))
print("books:", len(books), "loans:", len(loans))
```

```java
import java.util.*;

public class Main {
    record Book(String isbn, int copies) {}
    static final Map<Integer, Book> books = new TreeMap<>();      // primary key -> row
    static final Map<Integer, Integer> loans = new TreeMap<>();   // loan id -> book id

    static String insertBook(int id, String isbn, int copies) {
        if (isbn == null) return "rejected: isbn is NOT NULL";
        if (copies < 0) return "rejected: CHECK copies >= 0";
        if (books.containsKey(id)) return "rejected: PRIMARY KEY " + id + " exists";
        for (Book b : books.values())                             // a real database uses an index
            if (b.isbn().equals(isbn)) return "rejected: UNIQUE isbn " + isbn + " exists";
        books.put(id, new Book(isbn, copies));
        return "accepted";
    }

    static String insertLoan(int id, int bookId) {
        if (loans.containsKey(id)) return "rejected: PRIMARY KEY " + id + " exists";
        if (!books.containsKey(bookId)) return "rejected: FOREIGN KEY no book " + bookId;
        loans.put(id, bookId);
        return "accepted";
    }

    static String deleteBook(int id) {
        for (var e : loans.entrySet())                            // the rule works both ways
            if (e.getValue() == id) return "rejected: FOREIGN KEY used by loan " + e.getKey();
        books.remove(id);
        return "accepted";
    }

    public static void main(String[] args) {
        insertBook(1, "111", 2);
        System.out.println("1 " + insertBook(2, "222", 0));
        System.out.println("2 " + insertBook(2, "333", 1));
        System.out.println("3 " + insertBook(3, "111", 1));
        System.out.println("4 " + insertBook(3, null, 1));
        System.out.println("5 " + insertBook(3, "333", -1));
        System.out.println("6 " + insertLoan(10, 7));
        System.out.println("7 " + insertLoan(10, 1));
        System.out.println("8 " + deleteBook(1));
        loans.remove(10);
        System.out.println("9 " + deleteBook(1));
        System.out.println("books: " + books.size() + " loans: " + loans.size());
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <optional>
#include <string>

struct Book { std::string isbn; int copies; };
std::map<int, Book> books;    // primary key -> row
std::map<int, int> loans;     // loan id -> book id

std::string insertBook(int id, std::optional<std::string> isbn, int copies) {
    if (!isbn) return "rejected: isbn is NOT NULL";
    if (copies < 0) return "rejected: CHECK copies >= 0";
    if (books.contains(id)) return "rejected: PRIMARY KEY " + std::to_string(id) + " exists";
    for (auto& [key, b] : books)                      // a real database uses an index
        if (b.isbn == *isbn) return "rejected: UNIQUE isbn " + *isbn + " exists";
    books[id] = {*isbn, copies};
    return "accepted";
}

std::string insertLoan(int id, int bookId) {
    if (loans.contains(id)) return "rejected: PRIMARY KEY " + std::to_string(id) + " exists";
    if (!books.contains(bookId)) return "rejected: FOREIGN KEY no book " + std::to_string(bookId);
    loans[id] = bookId;
    return "accepted";
}

std::string deleteBook(int id) {
    for (auto& [loan, bookId] : loans)                // the rule works in both directions
        if (bookId == id) return "rejected: FOREIGN KEY used by loan " + std::to_string(loan);
    books.erase(id);
    return "accepted";
}

int main() {
    insertBook(1, "111", 2);
    std::cout << "1 " << insertBook(2, "222", 0) << "\n";
    std::cout << "2 " << insertBook(2, "333", 1) << "\n";
    std::cout << "3 " << insertBook(3, "111", 1) << "\n";
    std::cout << "4 " << insertBook(3, std::nullopt, 1) << "\n";
    std::cout << "5 " << insertBook(3, "333", -1) << "\n";
    std::cout << "6 " << insertLoan(10, 7) << "\n";
    std::cout << "7 " << insertLoan(10, 1) << "\n";
    std::cout << "8 " << deleteBook(1) << "\n";
    loans.erase(10);
    std::cout << "9 " << deleteBook(1) << "\n";
    std::cout << "books: " << books.size() << " loans: " << loans.size() << "\n";
}
```

```go
package main

import "fmt"

type Book struct {
	isbn   string
	copies int
}

var books = map[int]Book{} // primary key -> row
var loans = map[int]int{}  // loan id -> book id

func insertBook(id int, isbn *string, copies int) string {
	_, taken := books[id]
	switch {
	case isbn == nil:
		return "rejected: isbn is NOT NULL"
	case copies < 0:
		return "rejected: CHECK copies >= 0"
	case taken:
		return fmt.Sprintf("rejected: PRIMARY KEY %d exists", id)
	}
	for _, b := range books { // a real database uses an index
		if b.isbn == *isbn {
			return "rejected: UNIQUE isbn " + *isbn + " exists"
		}
	}
	books[id] = Book{*isbn, copies}
	return "accepted"
}

func insertLoan(id, bookID int) string {
	if _, ok := loans[id]; ok {
		return fmt.Sprintf("rejected: PRIMARY KEY %d exists", id)
	}
	if _, ok := books[bookID]; !ok {
		return fmt.Sprintf("rejected: FOREIGN KEY no book %d", bookID)
	}
	loans[id] = bookID
	return "accepted"
}

func deleteBook(id int) string {
	for loan, bookID := range loans { // the rule works in both directions
		if bookID == id {
			return fmt.Sprintf("rejected: FOREIGN KEY used by loan %d", loan)
		}
	}
	delete(books, id)
	return "accepted"
}

func main() {
	a, b, c := "111", "222", "333"
	insertBook(1, &a, 2)
	fmt.Println("1", insertBook(2, &b, 0))
	fmt.Println("2", insertBook(2, &c, 1))
	fmt.Println("3", insertBook(3, &a, 1))
	fmt.Println("4", insertBook(3, nil, 1))
	fmt.Println("5", insertBook(3, &c, -1))
	fmt.Println("6", insertLoan(10, 7))
	fmt.Println("7", insertLoan(10, 1))
	fmt.Println("8", deleteBook(1))
	delete(loans, 10)
	fmt.Println("9", deleteBook(1))
	fmt.Println("books:", len(books), "loans:", len(loans))
}
```

```js
const books = new Map(), loans = new Map();   // primary key -> row

function insertBook(id, isbn, copies) {
  if (isbn === null) return 'rejected: isbn is NOT NULL';
  if (copies < 0) return 'rejected: CHECK copies >= 0';
  if (books.has(id)) return `rejected: PRIMARY KEY ${id} exists`;
  for (const b of books.values()) {           // a real database uses an index
    if (b.isbn === isbn) return `rejected: UNIQUE isbn ${isbn} exists`;
  }
  books.set(id, { isbn, copies });
  return 'accepted';
}

function insertLoan(id, bookId) {
  if (loans.has(id)) return `rejected: PRIMARY KEY ${id} exists`;
  if (!books.has(bookId)) return `rejected: FOREIGN KEY no book ${bookId}`;
  loans.set(id, bookId);
  return 'accepted';
}

function deleteBook(id) {
  for (const [loan, bookId] of loans) {       // the rule works in both directions
    if (bookId === id) return `rejected: FOREIGN KEY used by loan ${loan}`;
  }
  books.delete(id);
  return 'accepted';
}

insertBook(1, '111', 2);
console.log('1', insertBook(2, '222', 0));
console.log('2', insertBook(2, '333', 1));
console.log('3', insertBook(3, '111', 1));
console.log('4', insertBook(3, null, 1));
console.log('5', insertBook(3, '333', -1));
console.log('6', insertLoan(10, 7));
console.log('7', insertLoan(10, 1));
console.log('8', deleteBook(1));
loans.delete(10);
console.log('9', deleteBook(1));
console.log('books:', books.size, 'loans:', loans.size);
```

```output
1 accepted
2 rejected: PRIMARY KEY 2 exists
3 rejected: UNIQUE isbn 111 exists
4 rejected: isbn is NOT NULL
5 rejected: CHECK copies >= 0
6 rejected: FOREIGN KEY no book 7
7 accepted
8 rejected: FOREIGN KEY used by loan 10
9 accepted
books: 1 loans: 0
```

**What differs between the languages.** The types already do a part of the work. A Java or Go `int` cannot be NULL, so only `isbn` needs a test. C++ makes "may be missing" visible with `std::optional`. Python and JavaScript would accept `"two"` as a number of copies, and nothing in this code stops it. A database column has a type for the same reason.

## What goes wrong
- **The rule lives only in the app.** The code runs `SELECT` to see whether an email is free, and then `INSERT`. Two requests do this at the same moment, both see "free", and both insert. This is a [[race-condition]]. Only a `UNIQUE` constraint stops it. Catch the error and show "already taken".
- **A meaningful value as primary key.** The email is the key, and ten tables point to it. Then a user changes the address. Use a generated id as the key, and make the email `UNIQUE`.
- **No index on the foreign key column.** Deleting one book reads the whole `loans` table to look for references. PostgreSQL does not create this index for you, MySQL with InnoDB does.
- **CASCADE on history.** Somebody deletes a test customer, and all invoices of that customer disappear. Use `RESTRICT` for records that must survive, and mark the parent as inactive.

| Choose | When |
|---|---|
| Generated number as key | The default for most tables |
| UUID as key | Several systems create ids without asking each other, see [[id-generation]] |
| Composite key | The row is a pair, such as (student, course) |

## One level deeper
**Why the database wins the race.** The unique index is one shared place. Two transactions insert the same value. The second one finds the entry of the first and **waits**. If the first commits, the second gets an error. If the first rolls back, the second continues. No check outside the database can offer this without a lock.

**Checking later.** PostgreSQL normally checks a foreign key at the end of the statement. With `DEFERRABLE INITIALLY DEFERRED` it waits until `COMMIT`. InnoDB in MySQL checks row by row during the statement and cannot wait. This helps when two rows point to each other. For a short time inside the [[transaction]] the rule may be broken, but nobody else can see it.

**The key decides the layout.** InnoDB stores the whole row inside the tree of the primary key, and every other index stores a copy of that key. A long primary key makes all indexes larger. PostgreSQL keeps the rows in a separate heap, and all indexes point there.

**SQL is not pure.** In Codd's model a table is a set, so two equal rows cannot exist. SQL allows a table without a key, and then duplicates are possible. You cannot even say which of the two rows you want to delete. That is the practical reason for the rule "every table gets a primary key".

**The limits.** A foreign key works inside one database. After [[sharding]] or a split into services, the other table is somewhere else, and your code must do the check and the cleanup.

## Check yourself
? What is the difference between a primary key and a unique constraint?
! Both forbid duplicates. A table has only one primary key, and its columns are never NULL. It can have many unique constraints, and most databases allow several NULLs in such a column.

? Does a foreign key have to point to a primary key?
! No. It must point to columns that are unique, so a `UNIQUE` constraint is enough. In practice it is nearly always the primary key.

? The app checks that a user name is free before it inserts it. Still, two users have the same name. How is that possible, and what is the fix?
! Two requests ran the check at the same time, before either of them had inserted. Both saw a free name. Add a `UNIQUE` constraint, clean up the duplicates first, and handle the error in the app.

? Deleting one customer takes 20 seconds, although the customer is found by its primary key. What do you suspect?
! Other tables point to `customers`, and their foreign key columns have no index. The database reads each of these tables completely to look for references. Create an index on each foreign key column.
