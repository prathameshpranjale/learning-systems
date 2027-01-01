# SQL and Databases
> Joins, window functions, indexes, transactions, isolation levels, and scaling a database.
@@lesson Query order, joins and NULL
## Logical order of execution
You write SELECT first, but it is evaluated late:

```flow
FROM + JOIN > WHERE > GROUP BY > HAVING > SELECT > ORDER BY > LIMIT
```

This explains two rules:

- `WHERE` cannot use an **alias**, a new name that `SELECT` gives with `AS`. In `SELECT price * 2 AS double_price FROM products WHERE double_price > 100`, the name does not exist yet.
- `WHERE` cannot use aggregates such as `COUNT(*)`, because the groups are built later. Use `HAVING` for those.

(SQLite is an exception and accepts the alias in `WHERE`, so a query from the SQL lab may fail in PostgreSQL.)

Window functions are calculated after `HAVING`, as part of `SELECT`. `DISTINCT` comes after that, and before `ORDER BY`. This order is **logical**. The database may work in another order if the result is the same.

## Joins
A **join** puts matching rows of two tables side by side, for example each order and its customer. The kinds of join differ in what they do with rows that have **no** match:

| Join | Returns |
|---|---|
| INNER | Rows that match on both sides |
| LEFT | All left rows, NULLs where there is no match |
| RIGHT | The mirror of LEFT |
| FULL | All rows from both |
| CROSS | Every combination |
| SELF | A table joined to itself, for example employee to manager |

**The classic trap**: a condition on the right table in `WHERE` turns a LEFT JOIN into an INNER JOIN. For a customer without orders, `o.status` is NULL. `NULL = 'paid'` is not true, so `WHERE` removes this customer again. In `ON`, the condition only decides which orders match.

```sql
-- Wrong: customers without paid orders disappear
SELECT c.name, o.id FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id
WHERE o.status = 'paid';

-- Right: filter while joining
SELECT c.name, o.id FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id AND o.status = 'paid';
```

**Fan-out**: joining orders to items repeats each order row, so `SUM(order_total)` counts it several times. Aggregate (add up) first, and join afterwards.

Example: order 1 has a total of 4300 and two items.

```cells
orders: *order 1 = 4300
After the join: order 1 = 4300 (keyboard), order 1 = 4300 (mouse)
SUM(order_total): *8600 (wrong)
```

```viz joins
```


## NULL
NULL means unknown. `NULL = NULL` is not true, because two unknown values need not be the same. Use `IS NULL`.

- A condition can be true, false or **unknown**. `WHERE` keeps a row only when it is true. So `WHERE city <> 'Pune'` also drops the rows where city is NULL.
- `GROUP BY` and `DISTINCT` behave differently: they put all NULLs into one group.
- `COUNT(*)` counts rows. `COUNT(col)` ignores NULLs.
- `NOT IN (subquery)` returns **no rows** if the subquery contains a NULL. Prefer `NOT EXISTS`.

```real
Where: A coaching institute's admin page that lists all students with their fee payments. The office wants to see everybody, above all the students who have not paid yet, so that somebody can call them.
Problem: The page shows only students who paid. Those without a payment are missing, and nobody notices for a month, because a list that is too short does not look like an error.
Fix: Use a LEFT JOIN and put the payment condition into `ON`, not into `WHERE`. Test with a student who has no payment, and compare the number of rows with `SELECT COUNT(*) FROM students`.
Story: On 18 November 2025 Cloudflare had a large outage. A query on column names did not filter by database. After a permission change it also returned the same columns from a second database, the file built from it doubled in size, and the program that read it had a limit of 200 entries. | https://blog.cloudflare.com/18-november-2025-outage/
```

@@lesson Grouping, CTEs and window functions
## Aggregation
`GROUP BY` puts rows with the same value into one group and returns one row for each group. Customers with more than three paid orders:

```sql
SELECT customer_id, COUNT(*) AS orders
FROM orders
WHERE status = 'paid'        -- filters rows, before grouping
GROUP BY customer_id
HAVING COUNT(*) > 3;         -- filters groups, after grouping
```

## Conditional counts
How many orders are there, and how many are cancelled? `CASE` gives 1 for a cancelled order and 0 for any other, and `SUM` adds these numbers:

```sql
SELECT COUNT(*) AS total,
       SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled
FROM orders;
```

## Window functions
`GROUP BY` collapses rows. A window function calculates over related rows and **keeps every row**.

```cells
Rows: Eng 240, Eng 180, Sales 160, Sales 150
SUM with GROUP BY: *Eng 420, *Sales 310
SUM with OVER: Eng 240 (420), Eng 180 (420), Sales 160 (310), Sales 150 (310)
```

With `GROUP BY`, four rows become two. With `OVER (PARTITION BY department)`, all four stay, and each one also gets the total of its department.

```sql
SELECT name, department, salary,
  ROW_NUMBER() OVER (PARTITION BY department ORDER BY salary DESC) AS rn,
  RANK()       OVER (PARTITION BY department ORDER BY salary DESC) AS rnk,
  DENSE_RANK() OVER (PARTITION BY department ORDER BY salary DESC) AS drnk
FROM employees;
```

`PARTITION BY` makes a separate list for each department, `ORDER BY` sorts it, and the three functions number its rows. They differ only when two salaries are equal:

| Salary | ROW_NUMBER | RANK | DENSE_RANK |
|---|---|---|---|
| 90 | 1 | 1 | 1 |
| 90 | 2 | 1 | 1 |
| 80 | 3 | 3 | 2 |

For "Nth highest salary" use **DENSE_RANK**, because ties share a rank and no number is skipped.

## Patterns to memorise
The first pattern uses a **CTE** (common table expression). `WITH ranked AS (...)` runs a query and gives its result a name. The main query below then reads `ranked` like a table, and the name exists only for this one statement.

```sql
-- Top 1 per group
WITH ranked AS (
  SELECT *, ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY order_date DESC) AS rn
  FROM orders
)
SELECT * FROM ranked WHERE rn = 1;

-- Running total
SELECT order_date, SUM(amount) OVER (ORDER BY order_date, id) FROM payments;

-- Compare with the previous row
SELECT month, revenue - LAG(revenue) OVER (ORDER BY month) AS growth FROM monthly;

-- Find duplicates
SELECT email, COUNT(*) FROM users GROUP BY email HAVING COUNT(*) > 1;
```

`LAG(revenue)` is the revenue of the row before, here of the month before.

You cannot filter on a window function in `WHERE`, because it is evaluated later. Wrap it in a CTE or subquery.

How the database calculates a window, what a frame is, and why `LAST_VALUE` surprises people is in the lesson about window functions in depth, near the end of this topic.

```real
Where: The seller dashboard of an online marketplace: sales per month, best product in each category, and growth compared with the month before. Each box on the page is one grouped query or one window function.
Problem: The total on the dashboard is higher than the money on the bank account. The query joins orders to items and also to delivery attempts, so an order with two attempts is counted twice.
Fix: Reduce each table to one row per order in its own CTE, and join afterwards. Keep a daily check that compares the dashboard total with `SUM(amount)` from the payments table alone.
Problem: "Latest status of each parcel" picks a different row on each page load, when two scans have the same second. Customers see "delivered", reload, and see "on the way" again.
Fix: Give `ROW_NUMBER()` a full order: `ORDER BY scanned_at DESC, id DESC`. With a unique last column, the result is the same every time, also after an upgrade or on a replica.
```

@@lesson Indexes and query tuning
An index is usually a **B+ tree**: sorted keys, with a lookup cost that grows with the logarithm of the table size. A few page reads can find one row among millions. (A page is a block of some kilobytes.)

## Composite indexes and the leftmost prefix
A **composite index** has several columns. It is sorted like a phone book: by last name, and by first name only among people with the same last name. So you can **seek** a last name, which means jump directly to it. A first name alone does not help you.

The same is true for an index on `(customer_id, status, created_at)`:

| Query condition | Can it seek? |
|---|---|
| `customer_id = 5` | Yes |
| `customer_id = 5 AND status = 'paid'` | Yes |
| `customer_id = 5 AND created_at > ...` | Partly: seeks on customer_id only |
| `status = 'paid'` | Generally no |

Rule of thumb: put **equality columns first, then the range or sort column**.

A picture shows why. This index is on `(customer_id, status)`. The entries are the same in both rows. Only the search is different.

```cells
customer_id = 2: 1 paid, 1 pending, *2 cancelled, *2 paid, 3 paid, 4 pending
status = 'paid': *1 paid, 1 pending, 2 cancelled, *2 paid, *3 paid, 4 pending
```

In the first search, the matches are neighbours, so the database jumps to them and stops. In the second, they are spread over the whole index.

**An exception: skip scan.** If the first column has only a few different values, the database can do one small search per value: "customer 1 and paid", "customer 2 and paid", and so on. Oracle has this, MySQL since 8.0.13 (only if the index contains all columns of the query), and PostgreSQL since version 18. It helps with 5 different values and not with 5 million. So it can save a query that you forgot, but it is no reason to choose a bad column order.

## Clustered, secondary and covering
- In MySQL InnoDB the table is stored in primary key order (**clustered**). All other indexes are **secondary** indexes. They hold the primary key, so they need a second lookup to reach the row. PostgreSQL stores rows in a **heap**, a file without a special order, and every index points to the place of the row there.
- A **covering index** contains every column the query needs, so the table is not read.

How a lookup by email finds the row:

```graph
node InnoDB: email 0 0
node Primary key tree 1 0
node Row in the leaf 2 0 store
node Postgres: email 0 1
node Heap page 1 1 store
InnoDB: email -> Primary key tree: gives id = 7
Primary key tree -> Row in the leaf: search again
Postgres: email -> Heap page: gives page and slot
```

## When an index is not used
- A function on the column: `WHERE YEAR(created_at) = 2026`. The index is sorted by the column, not by the result of the function. Write a range instead.
- A leading wildcard: `LIKE '%son'`. The index is sorted from the first letter, and here the first letter is unknown.
- An implicit type conversion, such as comparing a text column to a number in MySQL.
- Low **selectivity**, which means that the condition removes few rows. If most rows match, reading the whole table is cheaper than jumping to each row.
- Old statistics: the estimates about your data no longer fit.

**The cost**: each index slows writes and uses memory and disk. Remove unused ones.

## Reading EXPLAIN
`EXPLAIN` shows the **plan**: the steps in which the database will run your query. `EXPLAIN ANALYZE` also runs the query and measures each step. Look for:

1. Sequential scans (the whole table is read) on large tables that return few rows.
2. Estimated rows far from actual rows (refresh statistics).
3. Nested loops with a very large outer side, because the inner step is repeated for each outer row.
4. Sorts that spill to disk, because the rows do not fit in memory.

## Deep pagination
`LIMIT 20 OFFSET 100000` reads and discards 100,000 rows. **Keyset pagination** continues from the last row seen:

```sql
SELECT * FROM orders WHERE id > 100000 ORDER BY id LIMIT 20;
```

Rows read to return one page of 20:

```bars
log
OFFSET 100000: 100,020 rows
Keyset: 20 rows
```

If you sort by a column that is not unique, add the id: `ORDER BY created_at DESC, id DESC`. Then continue with `WHERE (created_at, id) < (?, ?)`. The cost of keyset pagination: users cannot jump directly to page 57.

The short form `(a, b) < (?, ?)` works only if both columns have the **same** direction. For "highest price first, then the smallest id", write the logic out:

```sql
SELECT id, price FROM products
WHERE price < 1500 OR (price = 1500 AND id > 6)      -- last row seen: price 1500, id 6
ORDER BY price DESC, id ASC
LIMIT 20;
```

The index must have the same directions, `(price DESC, id ASC)`, or both reversed, because it can be read backwards. Two more traps: a sort column that can be NULL breaks the comparison, so sort by a column that is `NOT NULL`. And if a price changes while somebody turns pages, a row can appear twice or not at all. For a stable order, sort by something that does not change.

## N+1 queries
One query for the list, then one more per item. Common with ORMs, libraries that turn table rows into objects in your code. Fix with a join, or one `WHERE id IN (...)` batch.

```seq
App -> DB: SELECT the 100 newest posts
DB --> App: 100 rows
App -> DB: SELECT author of post 1
App -> DB: SELECT author of post 2
note: and 98 more. Total: 101 queries
App -> DB: Better: SELECT authors WHERE id IN (...)
note: Total with the batch: 2 queries
```

Each query is fast, so a slow query log does not show the problem. Count the queries per request instead.

```real
Where: The order history of a grocery app. In the first year, each page opened at once. Now the table has 80 million orders, and the same screen is the slowest one in the app.
Problem: Support staff scroll far back in the history, and page 3,000 takes several seconds. Database CPU rises each time, and unrelated requests get slower too.
Fix: Create one index that fits the query, `(customer_id, created_at DESC, id DESC)`, and use keyset pagination. Replace the "jump to page" box with filters for date and order number, which is what people really need.
Story: Shopify measured this on a test shop with 14 million products. At an offset of 100,000, a page took about 2,222 ms with OFFSET and about 5 ms when it continued from the last id. | https://shopify.engineering/pagination-relative-cursors
```

@@lesson Transactions, isolation and locking
## ACID
A **transaction** is a group of statements that belong together. Example: take 100 from one account and add 100 to another. It makes four promises:

- **Atomicity**: all or nothing.
- **Consistency**: constraints hold before and after.
- **Isolation**: concurrent transactions do not interfere, to a chosen degree.
- **Durability**: a commit survives a crash, thanks to the write-ahead log, where each change is written first.

## Isolation levels (SQL standard)
The standard names three problems of transactions that run at the same time:

- **Dirty read**: you see uncommitted data.
- **Non-repeatable read**: the same row has a new value when read again.
- **Phantom**: the same condition returns new rows.

A higher isolation level prevents more of them:

| Level | Dirty read | Non-repeatable read | Phantom |
|---|---|---|---|
| Read uncommitted | Possible | Possible | Possible |
| Read committed | No | Possible | Possible |
| Repeatable read | No | No | Possible |
| Serializable | No | No | No |

Defaults: PostgreSQL uses **read committed**, MySQL InnoDB uses **repeatable read**. Real databases are often stricter than the standard; PostgreSQL's repeatable read also prevents phantoms.

**MVCC** (multi-version concurrency control) keeps several versions of a row. While one transaction writes a new version, others still read the old one. So in normal use readers do not block writers and writers do not block readers.

## The lost update problem
Two requests read stock = 1, and both sell it:

```graph
node App 1 0 0 server
node Stock row 1 0.5 store
node App 2 0 1 server
App 1 -> Stock row
App 2 -> Stock row
start Stock row: stock 1
step App 1 reads the row. One piece is left. | Stock row -> App 1: 1 | App 1: read 1
step App 2 reads the same row before App 1 has written. It also sees one piece. | Stock row -> App 2: 1 | App 2: read 1
step App 1 calculates 1 - 1, writes 0 and sells the piece. | App 1 -> Stock row: write 0 | Stock row: *stock 0 | App 1: sold
step App 2 calculates with its old 1. It also writes 0 and sells a piece that does not exist. | App 2 -> Stock row: write 0 | App 2: !sold
step Now the fix. The row is 1 again, and both apps send "subtract 1 if stock > 0" in one statement. | Stock row: stock 1 | App 1: - | App 2: -
step The database runs the first statement. One row changed, so App 1 may sell. | App 1 -> Stock row: subtract 1 | Stock row: *stock 0 | App 1: 1 row, sold
step The second statement finds stock 0. No row changed, so App 2 says "sold out". | App 2 -> Stock row: subtract 1 | App 2: 0 rows, sold out
```

Three ways to prevent it:

```sql
-- 1. Atomic update: simplest. Check that one row was affected.
UPDATE products SET stock = stock - 1 WHERE id = 7 AND stock > 0;

-- 2. Pessimistic: lock the row
SELECT stock FROM products WHERE id = 7 FOR UPDATE;

-- 3. Optimistic: a version column, retry when 0 rows are affected
UPDATE products SET stock = 0, version = 6 WHERE id = 7 AND version = 5;
```

**Pessimistic** means: expect a conflict, and lock the row before you read, so that others must wait. **Optimistic** means: lock nothing, and check at the end that the version is still the one you read. Choose optimistic when conflicts are rare, and pessimistic when they are frequent.

## Deadlocks
A **deadlock** is a circle of waiting. A holds row 1 and wants row 2, while B holds row 2 and wants row 1. The database aborts one. **Always lock in the same order**, keep transactions short, and retry on a deadlock error. Never call a remote API inside a transaction.

```real
Where: A UPI-style wallet app. Someone taps "Pay" twice on a slow connection, so two requests for the same 500 rupees reach two servers within a few milliseconds, and both read the same balance.
Problem: Both requests see 500, both think that the money is enough, and both pay. The balance is 0 or -500, and the shop has received 1000. In tests with one user, it never happens.
Fix: Check and change in one statement: `UPDATE wallets SET balance = balance - 500 WHERE id = ? AND balance >= 500`, and look at the row count. Add a `CHECK (balance >= 0)` and a unique request id, so a repeat changes nothing.
Story: Researchers examined 12 popular open shop systems, used by over 2 million websites, and found 22 weaknesses of this kind. With requests at the same time, they could overspend gift vouchers or take goods without paying. | https://blog.acolyer.org/2017/08/07/acidrain-concurrency-related-attacks-on-database-backed-web-applications/
```

@@lesson Schema design, scaling and SQL vs NoSQL
## Normalisation
**Normalisation** means: store each fact in one place only. Otherwise a change must be repeated in many rows, and one is easily forgotten. It has three steps, the normal forms:

1. **1NF**: one value per cell, no repeating groups.
2. **2NF**: no column depends on only part of a composite key. With the key (order, product), the product name depends only on the product, so it belongs in `products`.
3. **3NF**: non-key columns depend only on the key, not on each other. The city depends on the customer and not on the order, so it belongs in `customers`.

The next lesson takes a real table through these steps.

Start normalised. **Denormalise**, which means store a copy on purpose, for a measured read problem, and decide how the copies stay in sync.

An order line should store the **price at purchase time**. That is not duplication: it is a different fact from today's price. Store money as `DECIMAL` or integer minor units, never as a float.

## Scaling, in order
1. Fix queries and indexes.
2. Add connection pooling and caching.
3. Use a bigger machine.
4. Add **read replicas**, copies of the main server (the primary) that answer reads. Watch for replication lag, the time by which a copy is behind: a user may not see their own write. Read from the primary just after a write.
5. **Partition** large tables, for example by month. Same server; old data is quick to drop.
6. **Shard**: spread the rows over several servers. This is the last resort: cross-shard joins, transactions and rebalancing become hard.

Step 4 as a picture. All writes go to the primary, and its change log reaches the replica a bit later:

```graph
node App 0 0.5 server
node Primary 1.5 0 store
node Replica 1.5 1 store
App -> Primary
App -> Replica
Primary --> Replica
start Primary: city Pune
start Replica: city Pune
step Normal: the replica answers reads and takes load from the primary. Both have the same data. | Replica -> App: city Pune | App: shows Pune
step A user changes the city to Delhi. Writes always go to the primary, and it answers OK. | App -> Primary: write Delhi | Primary: *city Delhi
step The user reloads the page. This read goes to the replica, which has not heard of the change yet. | Replica -> App: city Pune | App: !shows Pune
step A moment later, the change log arrives. Now the replica has the new city too. | Primary -> Replica: change log | Primary: city Delhi | Replica: *city Delhi
step Now the fix. The user changes the city again, and the app remembers: this user has just written. | App -> Primary: write Mumbai | Primary: *city Mumbai | Replica: city Delhi | App: user has written
step For some seconds, it reads for this user from the primary. The new city is there at once. | Primary -> App: city Mumbai | App: shows Mumbai
step The replica catches up. From now on it can answer this user again. | Primary -> Replica: change log | Primary: city Mumbai | Replica: *city Mumbai
```

Replicas help with reads only. Every replica must still apply every write.

Partitioning and sharding side by side:

```tree
Partitioned | one server
  orders | one table name for all queries
    orders_2026_01
    orders_2026_02
Sharded | several servers
  Server A | users 1 to 1,000,000
    orders
  Server B | users 1,000,001 to 2,000,000
    orders
```

**Choosing a shard key**: many different values (high cardinality), even load, and present in most queries. `user_id` is often good. `created_at` is bad, because all new writes go to one shard.

## SQL or NoSQL?
| Type | Example | Good for |
|---|---|---|
| Relational | PostgreSQL, MySQL | Relations, transactions, varied queries |
| Key-value | Redis, DynamoDB | Fast lookup by key |
| Document | MongoDB | Flexible, nested data read together |
| Wide-column | Cassandra | Very high write volume with known queries |
| Search | Elasticsearch | Full text search. Not a primary store. |

> A strong answer: "I would start with PostgreSQL, because the data is relational and we need transactions. I would move a part elsewhere when a specific access pattern needs it."

## Safe schema changes
Use **expand and contract**: add the new nullable column, write to both, backfill (fill the new column in the old rows) in batches, switch reads, then remove the old column. Each step before the last can be rolled back.

```flow
Add new column > Write to both > Backfill > Switch reads > Drop old column
```

The last step is the exception: a dropped column comes back only from a backup. So wait until no running version of the code uses it.

```real
Where: A project management tool that companies use to store pages and tasks. Everything belongs to one workspace, and nearly every query asks for one workspace only. That fact decides how the data can be split later.
Problem: Someone picks `created_at` as the shard key because it is easy. All new writes hit the newest shard, and a page that shows one workspace must ask every shard.
Fix: Choose the id that is in nearly every query, here `workspace_id`, and keep all its tables on the same shard, so joins and transactions stay local. Plan for a very large customer who needs a shard alone.
Story: Notion split its PostgreSQL database by workspace ID into 480 logical shards on 32 physical databases. One reason was that VACUUM stalled again and again, which could have ended in a stop of all writes. | https://www.notion.com/blog/sharding-postgres-at-notion
```

@@lesson Statements, keys, constraints and a table taken to 3NF
## Families of statements
| Family | Statements | Purpose |
|---|---|---|
| DDL | CREATE, ALTER, DROP, TRUNCATE | Structure |
| DML | INSERT, UPDATE, DELETE, MERGE | Rows |
| DQL | SELECT | Reading. Some books put it in DML. |
| DCL | GRANT, REVOKE | Permissions |
| TCL | COMMIT, ROLLBACK, SAVEPOINT | Transactions |

**Follow-up**: "Can you roll back DDL?" In PostgreSQL and SQLite, most DDL is part of the transaction and can be rolled back. In MySQL and Oracle, a DDL statement commits the open transaction first.

## Keys
- **Super key**: any set of columns that identifies a row.
- **Candidate key**: a super key with no unnecessary column. For a user this may be `id`, `email` or `phone`.
- **Primary key**: the candidate key you choose. Unique and never NULL. One per table.
- **Alternate key**: the other candidates. Protect them with `UNIQUE`.
- **Composite key**: a key made of two or more columns.
- **Foreign key**: a column that must match a key in another table, or be NULL.
- **Surrogate key**: a generated number or UUID with no business meaning. A **natural key**, such as an email, has a meaning and can change.

`UNIQUE` allows NULL. PostgreSQL, MySQL and SQLite accept many NULLs in a unique column, because one NULL is not equal to another. SQL Server accepts only one.

## Constraints reject bad data
A **constraint** is a rule that the database checks at every write. Here, each name must exist and be unique, and no price can be negative:

```sql
CREATE TABLE goods (
  id    INTEGER PRIMARY KEY,
  name  TEXT    NOT NULL UNIQUE,
  price INTEGER NOT NULL CHECK (price >= 0)
);
```

Checks in the application are not enough. Two requests can pass the same check at the same time, and scripts skip the application completely.

What happens to child rows when the parent is deleted?

| Rule | Effect |
|---|---|
| `RESTRICT` / `NO ACTION` | The delete fails while children exist. NO ACTION is the default. |
| `CASCADE` | Children are deleted too |
| `SET NULL` | The foreign key becomes NULL |

Use CASCADE for parts that mean nothing alone, such as order lines. Do not use it for business history. SQLite checks foreign keys only after `PRAGMA foreign_keys = ON`. PostgreSQL does **not** create an index on the foreign key column, so add one yourself; InnoDB creates it.

## From a bad table to 3NF
An order export has one row per product. Its key is `(order_id, product_id)`.

| order_id | order_date | cust_id | cust_name | city | state | product_id | product | qty |
|---|---|---|---|---|---|---|---|---|
| 1 | 2026-03-01 | 7 | Asha | Pune | Maharashtra | 50 | Pen | 2 |
| 1 | 2026-03-01 | 7 | Asha | Pune | Maharashtra | 51 | Book | 1 |
| 2 | 2026-03-02 | 7 | Asha | Pune | Maharashtra | 50 | Pen | 5 |

Three **anomalies** show that the design is wrong:

- **Update**: renaming the pen changes many rows. If you miss one, the data disagrees with itself.
- **Insert**: you cannot store a new product before somebody orders it.
- **Delete**: deleting order 1 also deletes the only record of the book.

**Step 1, 1NF.** Each cell has one value and each row has a key. A cell such as `Pen, Book` would break it. This table is already in 1NF.

**Step 2, 2NF.** No column may depend on only a part of the key. Write down the dependencies:

- `order_id` decides order_date, cust_id, cust_name, city and state.
- `product_id` decides product.
- Only `qty` needs both.

So split into `orders`, `products` and `order_items(order_id, product_id, qty)`.

**Step 3, 3NF.** No non-key column may depend on another non-key column. In `orders`, `cust_id` decides cust_name and city, and in this example `city` decides state. These are **transitive** dependencies. Split again:

```sql
cities      (id, name, state)
customers   (id, name, city_id)
products    (id, name, price)
orders      (id, customer_id, order_date)
order_items (order_id, product_id, qty, unit_price)
```

Now each fact is stored once. `unit_price` looks repeated, but it is the price on that day, which is a different fact from today's price.

Each arrow goes from the foreign key to the table that it points to:

```graph
node customers 1 0 store
node cities 0 0 store
node orders 2 0 store
node products 1 1 store
node order_items 2 1 store
customers -> cities: city_id
orders -> customers: customer_id
order_items -> orders: order_id
order_items -> products: product_id
```

`order_items` is a **junction table**. One order has many products, and one product is in many orders. A many-to-many relation always needs a table in the middle.

> Short version for 3NF: every non-key column depends on the key, the whole key, and nothing but the key.

**BCNF** is a stricter 3NF: whatever decides other columns must be a key (it must contain a candidate key). It matters when candidate keys overlap. For most interviews at this level, one sentence about it is enough.

```real
Where: A school's administration system. Class, teacher, room and phone number were once columns in one wide "students" table, copied from a spreadsheet. Today forty screens read from it.
Problem: A teacher changes her phone number, and 31 of 32 student rows are updated. Now two numbers exist, and nobody knows which one is right.
Fix: Move teachers and classes into their own tables with foreign keys. Keep the old name alive as a view for the forty screens, and change them one by one.
Problem: The primary key is a 32-bit integer. It works for years, and then one day no row can be inserted into the busiest table, because the numbers have run out.
Fix: Use `BIGINT` for ids from the start, and for every foreign key that points to them. Add an alert when a key passes half of its range.
Story: In November 2018 Basecamp 3 was read-only for almost five hours. The id column of its busy events table had reached 2,147,483,647, the maximum of a 32-bit integer. | https://signalvnoise.com/svn3/postmortem-on-the-read-only-outage-of-basecamp-on-november-9th-2018/
```

@@lesson Joins, set operators and subqueries on small tables
## Trace a join by hand
Interviewers often give two small tables and ask for the result. Use these:

| customers.id | name |
|---|---|
| 1 | Asha |
| 2 | Ravi |
| 3 | Meera |

| orders.id | customer_id | status |
|---|---|---|
| 10 | 1 | paid |
| 11 | 1 | pending |
| 12 | 2 | pending |
| 13 | 9 | paid |

Order 13 points to a customer that does not exist. Take each left row, find all matches on the right, and write one output row **per match**.

```graph
node Asha 0 0 user
node Ravi 0 2 user
node Meera 0 3 bad
node Order 10 1.5 0
node Order 11 1.5 1
node Order 12 1.5 2
node Order 13 1.5 3 bad
Asha -> Order 10: match
Asha -> Order 11: match
Ravi -> Order 12: match
```

Every arrow is one row of the INNER JOIN. The red boxes have no partner. LEFT keeps Meera, RIGHT keeps order 13, and FULL keeps both.

| Join | Output (name, order id) | Rows |
|---|---|---|
| INNER | Asha 10, Asha 11, Ravi 12 | 3 |
| LEFT | the same, plus Meera NULL | 4 |
| FULL | the same as LEFT, plus NULL 13 | 5 |
| CROSS | every pair, 3 x 4 | 12 |

A join does not "look up one value". Asha appears twice, because she has two orders.

## ON or WHERE, traced
```sql
SELECT c.name, o.id FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id AND o.status = 'paid';
-- Asha 10, Ravi NULL, Meera NULL

SELECT c.name, o.id FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id
WHERE o.status = 'paid';
-- Asha 10
```

In the first query, the condition decides which orders **match**. Every customer stays. In the second, the join is finished first and gives four rows. Then `WHERE` removes rows whose status is not 'paid', including Meera's NULL.

## Rows without a match: the anti-join
"Which customers have no order?" There are two good ways to ask:

```sql
SELECT c.name FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id
WHERE o.id IS NULL;                          -- Meera

SELECT c.name FROM customers c
WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id);   -- Meera
```

Test a column that can never be NULL in a real row, such as the primary key.

## Set operators
A join puts tables side by side. A set operator puts results **on top of each other**. Both queries need the same number of columns with compatible types.

| Operator | Keeps |
|---|---|
| `UNION` | Rows from both, without duplicates |
| `UNION ALL` | Rows from both, with duplicates |
| `INTERSECT` | Rows that are in both |
| `EXCEPT` | Rows in the first but not in the second (`MINUS` in older Oracle versions) |

```cells
First query: 1, 1, 2
Second query: 2, 3
UNION: *1, *2, *3
UNION ALL: *1, *1, *2, *2, *3
INTERSECT: *2
EXCEPT: *1
```

The next examples use the practice tables in this app's SQL lab.

```sql
-- customers with a paid order AND a cancelled order
SELECT customer_id FROM orders WHERE status = 'paid'
INTERSECT
SELECT customer_id FROM orders WHERE status = 'cancelled';    -- 2
```

`UNION` must remove duplicates, which costs a sort or a hash. If duplicates are impossible or welcome, use `UNION ALL`. A common mistake is to use UNION to add up amounts from two tables: two equal rows become one, and the total is wrong.

## Types of subquery
| Type | Returns | Example use |
|---|---|---|
| Scalar | One value | `salary > (SELECT AVG(salary) ...)` |
| Column list | One column, many rows | `id IN (SELECT ...)` |
| Derived table | A table | `FROM (SELECT ...) t` |
| Correlated | Depends on the outer row | Compare with the row's own group |

"Who earns more than the average of their department?" With a **correlated** subquery:

```sql
SELECT name, department, salary
FROM employees e
WHERE salary > (SELECT AVG(salary) FROM employees x
                WHERE x.department = e.department);
```

Trace it. The averages are Engineering 180000, Sales 133333 and Support 70000.

- Nina, Engineering, 240000 > 180000: keep.
- Omar and Priya, Engineering, 180000 > 180000: false, drop. Dev, 120000: drop.
- Lata, Sales, 150000 > 133333: keep. Uma, 160000: keep. Tom, 90000: drop.
- Vik is alone in Support, and 70000 > 70000 is false: drop.

Logically, the inner query runs once for each outer row. That can be slow. The same result with one pass over the averages:

```sql
SELECT e.name, e.department, e.salary
FROM employees e
JOIN (SELECT department, AVG(salary) AS avg_salary
      FROM employees GROUP BY department) d ON d.department = e.department
WHERE e.salary > d.avg_salary;
```

A window function is a third way: `AVG(salary) OVER (PARTITION BY department)`, filtered in an outer query.

## The NOT IN trap, traced
"Who manages nobody?"

```sql
SELECT name FROM employees
WHERE id NOT IN (SELECT manager_id FROM employees);
-- 0 rows
```

Nina has no manager, so the list is (NULL, 1, 1, 2, 1, 5, 5, 1). For Vik, `8 NOT IN (NULL, 1, 2, 5)` means `8 <> NULL AND 8 <> 1 AND ...`. The first part is **unknown**, so the whole condition can never be true. `NOT EXISTS` gives the right five names: Priya, Dev, Tom, Uma and Vik.

```real
Where: A company joins two customer lists after buying a competitor. The questions are pure set questions: who is in both lists, who is only in ours, and who is only in theirs.
Problem: The join on phone number returns more rows than either list has. Hundreds of entries share a placeholder such as `0000000000`, and each one matches all the others.
Fix: Look for repeated keys first: `GROUP BY phone HAVING COUNT(*) > 1`. Turn placeholders into NULL, bring the format of the numbers in line, and only then use `INTERSECT` and `EXCEPT` on the clean columns.
Problem: A mailing to "all customers who did not opt out" goes to nobody, because one row in the opt-out table has a NULL email and the query uses `NOT IN`.
Fix: Write `NOT EXISTS`, and make the column `NOT NULL`. Before any mailing, print the number of receivers and compare it with what you expect. Zero receivers should stop the job with an error.
```

@@lesson The classic query list, with results
All queries here run on the practice tables in this app's SQL lab. Type them yourself, and say the plan aloud before you write.

## 1. Nth highest salary
The salaries are 240000, 180000, 180000, 160000 and lower.

```sql
SELECT DISTINCT salary FROM employees
ORDER BY salary DESC LIMIT 1 OFFSET 1;        -- 180000
```

For the Nth value, the offset is N - 1. `DISTINCT` is essential. Without it, 180000 stands in the list twice, and the "third highest salary" (offset 2) would be 180000 again and not 160000. To return the people, including ties:

```sql
SELECT name, salary FROM (
  SELECT name, salary, DENSE_RANK() OVER (ORDER BY salary DESC) AS r
  FROM employees
) t
WHERE r = 2;                                   -- Omar and Priya
```

**Follow-up**: "And if there is no second salary?" The first query returns no row. If the task asks for NULL, wrap it: `SELECT (SELECT DISTINCT ...) AS second_salary`.

## 2. Top N per group
"Show the two best paid people of each department." Number the rows inside each department, then keep the numbers 1 and 2:

```sql
WITH ranked AS (
  SELECT name, department, salary,
         ROW_NUMBER() OVER (PARTITION BY department
                            ORDER BY salary DESC, id) AS rn
  FROM employees
)
SELECT department, name, salary FROM ranked WHERE rn <= 2;
```

This gives Nina and Omar, Uma and Lata, and Vik. Priya earns the same as Omar but is cut. Ask the interviewer how to treat ties. `DENSE_RANK` would keep both.

## 3. Delete duplicates, keep one
With `users(id, email)`, keep the smallest id for each email. First **select** what you will delete:

```sql
SELECT id, email FROM users
WHERE id NOT IN (SELECT MIN(id) FROM users GROUP BY email);

DELETE FROM users
WHERE id NOT IN (SELECT MIN(id) FROM users GROUP BY email);

CREATE UNIQUE INDEX ux_users_email ON users(email);
```

**A trap with real data**: `GROUP BY` puts all NULL emails into one group. So this query keeps one user without an email and deletes all the others. If email can be NULL, add `email IS NOT NULL AND` to the condition.

The last line stops the problem from coming back. MySQL refuses to delete from a table that is also read in a subquery (error 1093). Wrap the subquery once more: `NOT IN (SELECT keep_id FROM (SELECT MIN(id) AS keep_id FROM users GROUP BY email) k)`.

## 4. Pivot: rows to columns
A **pivot** turns values into columns. We want one row per customer and one column per status. Each `SUM(CASE ...)` counts the orders with one status:

```sql
SELECT customer_id,
       SUM(CASE WHEN status = 'paid'      THEN 1 ELSE 0 END) AS paid,
       SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled,
       SUM(CASE WHEN status = 'pending'   THEN 1 ELSE 0 END) AS pending
FROM orders
GROUP BY customer_id;
```

| customer_id | paid | cancelled | pending |
|---|---|---|---|
| 1 | 3 | 0 | 0 |
| 2 | 1 | 1 | 0 |
| 3 | 2 | 0 | 0 |
| 4 | 0 | 0 | 1 |
| 5 | 0 | 1 | 0 |

Customer 6 has no orders, so the row is missing. Start from `customers` with a LEFT JOIN if you need it. PostgreSQL and SQLite also accept `COUNT(*) FILTER (WHERE status = 'paid')`.

## 5. Running total and month over month
First build one row per month. Then let windows run over these rows: `SUM` adds all months so far, and `LAG` gives the month before.

```sql
WITH monthly AS (
  SELECT strftime('%Y-%m', o.order_date) AS month,
         SUM(i.quantity * i.unit_price)  AS revenue
  FROM orders o
  JOIN order_items i ON i.order_id = o.id
  WHERE o.status = 'paid'
  GROUP BY 1
)
SELECT month, revenue,
       SUM(revenue) OVER (ORDER BY month) AS running,
       ROUND(100.0 * (revenue - LAG(revenue) OVER (ORDER BY month))
             / LAG(revenue) OVER (ORDER BY month), 1) AS pct
FROM monthly ORDER BY month;
```

| month | revenue | running | pct |
|---|---|---|---|
| 2026-02 | 15800 | 15800 | NULL |
| 2026-03 | 17700 | 33500 | 12.0 |
| 2026-04 | 20600 | 54100 | 16.4 |

Three details score points. `100.0` avoids integer division. The first month is NULL, because there is nothing to compare with. And if a month has no sales, `LAG` silently compares with an older month, so join to a list of months first.

## 6. The tie trap in running totals
Amounts 10, 20, 30 and 5 have the dates 01, 02, 02 and 03.

| date | amount | `SUM(...) OVER (ORDER BY date)` | with `ROWS UNBOUNDED PRECEDING` |
|---|---|---|---|
| 01 | 10 | 10 | 10 |
| 02 | 20 | **60** | 30 |
| 02 | 30 | **60** | 60 |
| 03 | 5 | 65 | 65 |

The default frame is `RANGE`, which adds all rows with the **same** sort value at once. Add a unique column to `ORDER BY`, or use a `ROWS` frame. A 7 row moving average uses `ROWS BETWEEN 6 PRECEDING AND CURRENT ROW`.

These are the amounts that are added for the first row of date 02:

```cells
RANGE frame: *10, *20 (current), *30, 5
ROWS frame: *10, *20 (current), 30, 5
```

## 7. Median
The **median** is the value in the middle of the sorted list. If the number of rows is even, it is the average of the two in the middle. So number the rows, and take the middle one or two:

```sql
WITH s AS (
  SELECT salary, ROW_NUMBER() OVER (ORDER BY salary) AS rn,
         COUNT(*) OVER () AS n
  FROM employees
)
SELECT AVG(salary) AS median FROM s WHERE rn IN ((n + 1) / 2, (n + 2) / 2);
```

There are 8 rows, so integer division gives rows 4 and 5: 150000 and 160000. The median is 155000. With 7 rows, both expressions give 4. MySQL's `/` returns a decimal, so use `DIV` there. PostgreSQL has a function: `percentile_cont(0.5) WITHIN GROUP (ORDER BY salary)`.

```real
Where: Interviews, of course, but the same queries run in daily work: the second highest bid in an auction, the newest login per user, and duplicates that a broken import left in a contact list.
Problem: A cleanup query deletes too much. The list of ids came from another team in a chat message, it was the wrong kind of id, and the statement ran without any complaint.
Fix: First run the same condition as a `SELECT` and look at ten rows and the count. Then delete inside a transaction, in batches, and compare the number of changed rows before you commit. Prefer a `deleted_at` mark for some days.
Story: On 5 April 2022 an Atlassian script deleted 883 customer sites in 23 minutes. The team that ordered the job had passed the ids of whole sites and not of an old app, and the interface accepted both. For some customers, the restore took up to 14 days. | https://www.atlassian.com/blog/atlassian-engineering/post-incident-review-april-2022-outage
```

@@lesson Dates, streaks and gaps, and database differences
## Date arithmetic
Filter a period with a **half-open range**. It works for dates and timestamps, and it can use an index:

```sql
WHERE created_at >= '2026-03-01' AND created_at < '2026-04-01'
```

`BETWEEN '2026-03-01' AND '2026-03-31'` on a timestamp column loses nearly all of the last day, because `'2026-03-31'` means midnight at its start.

| Task | PostgreSQL | MySQL | SQLite |
|---|---|---|---|
| Today | `CURRENT_DATE` | `CURRENT_DATE` | `date('now')`, in UTC |
| Add 7 days | `d + INTERVAL '7 days'` | `DATE_ADD(d, INTERVAL 7 DAY)` | `date(d, '+7 days')` |
| Days between | `d2 - d1` (dates) | `DATEDIFF(d2, d1)` | `julianday(d2) - julianday(d1)` |
| Month text | `to_char(d, 'YYYY-MM')` | `DATE_FORMAT(d, '%Y-%m')` | `strftime('%Y-%m', d)` |
| First of month | `date_trunc('month', d)` | `DATE_FORMAT(d, '%Y-%m-01')` | `date(d, 'start of month')` |

Month ends are a trap. One month after 31 January is 28 February in PostgreSQL and MySQL, but SQLite rolls over to 3 March in a normal year.

Store moments in time in UTC. In PostgreSQL use `timestamptz`.

## Consecutive days: the island method
"Find users who logged in on three or more days in a row." The table is `logins(user_id, day)`, and a user can log in twice on one day.

**Idea**: number the days in order. In a streak, the date grows by 1 and the row number grows by 1, so **date minus row number stays the same**. A gap changes it.

| user_id | day | rn | day minus rn |
|---|---|---|---|
| 1 | 2026-03-01 | 1 | 2026-02-28 |
| 1 | 2026-03-02 | 2 | 2026-02-28 |
| 1 | 2026-03-03 | 3 | 2026-02-28 |
| 1 | 2026-03-06 | 4 | 2026-03-02 |

The first three rows share a value. That is one island.

```sql
WITH days AS (
  SELECT DISTINCT user_id, day FROM logins          -- one row per day
),
tagged AS (
  SELECT user_id, day,
         date(day, '-' || ROW_NUMBER() OVER (
           PARTITION BY user_id ORDER BY day) || ' days') AS grp
  FROM days
)
SELECT user_id, MIN(day) AS start_day, MAX(day) AS end_day, COUNT(*) AS days
FROM tagged
GROUP BY user_id, grp
HAVING COUNT(*) >= 3;
-- 1 | 2026-03-01 | 2026-03-03 | 3
```

In PostgreSQL the tag is `day - (ROW_NUMBER() OVER (...))::int`. In MySQL it is `DATE_SUB(day, INTERVAL ROW_NUMBER() OVER (...) DAY)`.

**Common mistake**: forgetting `DISTINCT`. Two logins on one day raise the row number but not the date, and the streak breaks.

## Gaps: what is missing?
Invoice numbers are 1, 2, 5, 6, 9. Look at the next number with `LEAD`:

```sql
SELECT no + 1 AS gap_start, next_no - 1 AS gap_end
FROM (SELECT no, LEAD(no) OVER (ORDER BY no) AS next_no FROM invoices) t
WHERE next_no - no > 1;
-- 3 to 4, and 7 to 8
```

## Sessions: a flag plus a running total
"Start a new session after 30 minutes without activity." When the gap is not exactly one step, use this pattern:

1. `LAG(ts)` gives the previous event of the same user.
2. A `CASE` gives 1 if there is no previous event or the gap is over 30 minutes, else 0.
3. `SUM(flag) OVER (PARTITION BY user_id ORDER BY ts)` turns the flags into session numbers.

For events at 10:00, 10:10, 11:00 and 11:05, the flags are 1, 0, 1, 0 and the sessions are 1, 1, 2, 2.

## Fill in missing days
A report by day must show days with zero orders. Build a calendar with a **recursive CTE** and join to it:

```sql
WITH RECURSIVE cal(day) AS (
  SELECT '2026-03-01'
  UNION ALL
  SELECT date(day, '+1 day') FROM cal WHERE day < '2026-03-05'
)
SELECT cal.day, COUNT(o.id) AS orders
FROM cal LEFT JOIN orders o ON o.order_date = cal.day
GROUP BY cal.day
ORDER BY cal.day;
-- four days with 0, then 2026-03-05 with 1
```

Use `COUNT(o.id)`, not `COUNT(*)`. The empty days still have one joined row, so `COUNT(*)` would give 1.

## Differences worth knowing
| Topic | PostgreSQL | MySQL (InnoDB) | SQLite |
|---|---|---|---|
| Join text | `a \|\| b` | `CONCAT(a, b)` | `a \|\| b` |
| `7 / 2` | 3 | 3.5000 | 3 |
| FULL JOIN | Yes | No: LEFT JOIN plus UNION | Since 3.39 |
| Upsert | `ON CONFLICT` | `ON DUPLICATE KEY UPDATE` | `ON CONFLICT` |
| Text comparison | Case-sensitive | Usually ignores case | Case-sensitive with `=` |
| Several writers at once | Yes, row locks | Yes, row locks | One writer at a time |

SQLite is a library inside your program, not a server. It also allows text in an INTEGER column, unless the table is `STRICT`. In an interview, say which database you are writing for. It shows care and prevents arguments about syntax.

```real
Where: A language learning app with a daily streak. A user in Pune practises at 00:30 and expects it to count for the new day, while the server stores the time in UTC, where it is still 19:00 of the day before.
Problem: Users lose a streak of 200 days although they practised every day. Support cannot reproduce it, because for users in Europe the days fit nearly all the time.
Fix: Store the moment in UTC **and** the time zone of the user. Calculate the local date once when you save the event, put it into a `local_day` column, and build the streak query on that column.
Problem: A yearly subscription that starts on 29 February has no valid renewal date the next year, and the nightly job crashes. All customers after that row are not renewed either.
Fix: Let the database or a date library add the year, decide on 28 February or 1 March as a rule, and write tests for 29 February and for month ends.
Story: On 29 February 2012 Windows Azure had a worldwide disruption. A program set the end date of a certificate by adding one to the year, which gave 29 February 2013, a day that does not exist. | https://azure.microsoft.com/en-us/blog/summary-of-windows-azure-service-disruption-on-feb-29th-2012/
```

@@lesson Inside a B+ tree, and reading EXPLAIN line by line
## Pages, not rows
A database reads and writes fixed-size **pages**: 8 KB in PostgreSQL and 16 KB in InnoDB by default. Speed depends mostly on how many pages a query touches.

A **B+ tree** has three kinds of pages:

- **Root**: one page at the top.
- **Internal pages**: only keys and pointers to child pages.
- **Leaf pages**: all keys in sorted order, with a row pointer or the row itself. Each leaf links to its neighbour.

```graph
node Root 1.5 0
node 1 to 4999 0.5 1
node 5000 and up 2.5 1
node Leaf 1 0 2 store
node Leaf 2 1 2 store
node Leaf 3 2 2 store
node Leaf 4 3 2 store
Root -> 1 to 4999: key < 5000
Root -> 5000 and up: key >= 5000
1 to 4999 -> Leaf 1
1 to 4999 -> Leaf 2
5000 and up -> Leaf 3
5000 and up -> Leaf 4
Leaf 1 --> Leaf 2: next
Leaf 2 --> Leaf 3: next
Leaf 3 --> Leaf 4: next
```

A real internal page has hundreds of children, not two.

To find `id = 4711`, the database reads the root and chooses the right child, reads an internal page, chooses again, and reads one leaf. For a range such as `id BETWEEN 4711 AND 4800`, it finds the first key and then follows the links between leaves. That is why the same index helps with `=`, `<`, `BETWEEN` and `ORDER BY`.

## Why the tree is so flat
Estimate it for InnoDB. Assume an 8 byte key, a 6 byte pointer, and rows of 1 KB:

1. An internal page holds about 16384 / 14 = 1170 entries.
2. A leaf holds 16 rows.
3. Three levels reach 1170 x 1170 x 16 = 21,902,400 rows.

So three page reads find one row among about 21 million, and the top levels are usually already in memory. Real numbers are lower, because pages are not completely full.

**Follow-up**: "Why not a hash index?" A hash finds equal values quickly but cannot do ranges, sorting or prefixes. "Why not a binary tree?" It has two children per node, so 21 million rows need about 25 levels, and each level can be one more page read.

**Page splits.** If a leaf is full, it splits into two, and the parent gets a new entry. Keys that grow, such as auto-increment ids, fill the last page neatly. Random keys, such as UUID version 4, land everywhere and cause more splits and cache misses. UUID version 7 starts with a timestamp, which reduces this.

Insert 25 into a full leaf that can hold four keys:

```cells
Before: 10, 20, 30, 40
Left leaf after: 10, 20, *25
Right leaf after: 30, 40
```

```viz btree
```


## SQLite: the smallest EXPLAIN
Try this in the SQL lab. The lab resets on every run, so put `CREATE INDEX` and the query in the same run. The words **SCAN** and **SEARCH** tell the story.

```sql
EXPLAIN QUERY PLAN SELECT * FROM orders WHERE customer_id = 1;
-- SCAN orders                          reads every row

CREATE INDEX ix ON orders(customer_id, status);

EXPLAIN QUERY PLAN SELECT * FROM orders WHERE customer_id = 1;
-- SEARCH orders USING INDEX ix (customer_id=?)

EXPLAIN QUERY PLAN SELECT status FROM orders WHERE customer_id = 1;
-- SEARCH orders USING COVERING INDEX ix (customer_id=?)

EXPLAIN QUERY PLAN SELECT * FROM orders WHERE customer_id + 0 = 1;
-- SCAN orders                          the expression hides the column
```

## PostgreSQL, line by line
The query: the ten newest pending orders, with the customer name. This is a made-up, shortened example for a table with one million orders.

```sql
Limit  (cost=25910.80..25910.83 rows=10) (actual time=148.90..148.91 rows=10 loops=1)
  -> Sort  (cost=25910.80..25912.05 rows=500) (actual time=148.89..148.90 rows=10 loops=1)
       Sort Key: o.created_at DESC
       Sort Method: top-N heapsort  Memory: 26kB
       -> Nested Loop  (cost=0.42..25905.00 rows=500) (actual time=0.05..135.20 rows=60000 loops=1)
            -> Seq Scan on orders o  (cost=0.00..24500.00 rows=500) (actual time=0.02..61.00 rows=60000 loops=1)
                 Filter: (status = 'pending')
                 Rows Removed by Filter: 940000
            -> Index Scan using customers_pkey on customers c  (cost=0.42..2.80 rows=1) (actual time=0.001..0.001 rows=1 loops=60000)
                 Index Cond: (id = o.customer_id)
```

The plan is a tree. Rows flow from the bottom to the top:

```tree
Limit | returns 10 rows
  Sort | gets 60,000 rows, keeps the best 10
    Nested Loop | 60,000 rows
      Seq Scan on orders | reads 1,000,000 rows, keeps 60,000
      Index Scan on customers | runs 60,000 times
```

Read from the most indented lines outwards.

1. **Seq Scan on orders**: reads the whole table. The filter keeps 60,000 rows and throws away 940,000.
2. **rows=500 against rows=60000**: the planner, the part of the database that chooses the plan, expected 500. This is the main warning. A wrong estimate leads to a wrong plan.
3. **Index Scan on customers, loops=60000**: this step ran 60,000 times. Time and rows are shown **per loop**, so multiply: 0.001 ms x 60,000 is about 60 ms.
4. **Nested Loop**: a good choice for 500 rows. For 60,000 rows, a hash join may be better.
5. **Sort, then Limit**: 60,000 rows were joined and sorted to return 10.

**cost** has two numbers: the start-up cost and the total cost. They are planner units, not milliseconds.

**The fix**: `CREATE INDEX ON orders (status, created_at DESC)`. The database jumps to `pending`, reads the newest entries, which are already sorted, and can stop after ten. The Sort disappears. Also run `ANALYZE orders` to correct the estimates.

Rows read from orders:

```bars
log
Before: 1,000,000 rows
With the index: 10 rows
```

| Word in the plan | Meaning |
|---|---|
| Index Cond | The index finds the rows. Good. |
| Filter | Rows are read first and then checked |
| Index Only Scan | The table is (mostly) not read |
| Bitmap Heap Scan | Collects matches, then reads table pages in order |
| Hash Join | Builds a hash table from one side, good for large sets |
| Merge Join | Joins two sorted inputs |

**What is new in PostgreSQL 18** (2025), if your output looks different from older books: `EXPLAIN ANALYZE` prints the `Buffers:` lines without being asked, the actual row counts have decimals (`rows=10.00`), because they are averages per loop, and an index scan shows `Index Searches:`, the number of times it started at the root of the tree.

What happens inside a page when a key is inserted or deleted, and how the buffer pool holds these pages, is in the topic Storage Engines.

> `EXPLAIN` only plans. `EXPLAIN ANALYZE` really **runs** the statement. For an UPDATE or DELETE, wrap it in `BEGIN` and `ROLLBACK`.

```real
Where: A delivery tracking table where each driver's phone updates one row every few seconds. Reads are easy. The work is in the writes, because every change may also touch the indexes.
Problem: Over the years, eleven indexes were added, "just in case". Each location update now writes far more index data than row data, and the disk is busy all day.
Fix: Find indexes that are never read, in PostgreSQL with `idx_scan = 0` in `pg_stat_user_indexes`, and drop them. Keep unique indexes and primary keys: they enforce a rule, also when no query reads them. Check replicas too, since each server counts its own reads. Move the fast-changing position into a narrow table of its own.
Story: In 2016 Uber explained why it moved many services from PostgreSQL to MySQL. One reason: PostgreSQL indexes point to the place of the row on disk, so an update that moves a row had to touch all indexes, while MySQL secondary indexes store the primary key. | https://www.uber.com/blog/postgres-to-mysql-migration/
```

@@lesson Two sessions side by side: isolation problems traced
Definitions are easy to forget. Timelines are not. Practise drawing them, because "show me an example" is the usual next question.

## Dirty read
Account 1 has 100.

| Time | Session A | Session B |
|---|---|---|
| 1 | `BEGIN` | |
| 2 | `UPDATE` balance to 50 | |
| 3 | | reads 50 |
| 4 | `ROLLBACK` | |

B used a value that never officially existed. Only **read uncommitted** allows this. PostgreSQL never does: if you ask for that level, you get read committed.

## Non-repeatable read
| Time | Session A | Session B |
|---|---|---|
| 1 | `BEGIN`, reads 100 | |
| 2 | | updates to 50, `COMMIT` |
| 3 | reads 50 | |

A read the same row twice and got two values. In **read committed**, each *statement* sees a new snapshot, a fixed view of the data at one moment. In **repeatable read**, the whole transaction uses one snapshot, so A reads 100 again.

What A sees over time, when B commits at moment 30:

```timeline
B: 20-30 sets 50
A, read committed: 0-30 reads 100; 30-60! reads 50
A, repeatable read: 0-60 reads 100 until its own transaction ends
step 5 A reads the row and gets 100, at both levels.
step 20 B changes the value to 50, but has not committed yet. A would still read 100 at both levels.
step 30 B commits. From now on, 50 is the official value.
step 45 A reads again. Read committed takes a new snapshot: 50. Repeatable read keeps its first one: 100.
step 60 A ends its transaction. Its next one starts with a new snapshot, and also reads 50.
```

## Phantom read
A counts today's orders and gets 5. B inserts one and commits. A counts again and gets 6. No old row changed; a new row appeared. PostgreSQL's repeatable read prevents this with its snapshot. InnoDB's normal reads also use a snapshot, and its locking reads, such as `SELECT ... FOR UPDATE`, take **next-key locks** that stop inserts into the range.

## Lost update
The stock is 1, and two buyers arrive.

```seq
A -> DB: SELECT stock (1)
B -> DB: SELECT stock (1)
A -> DB: UPDATE stock = 0, COMMIT
B -> DB: UPDATE stock = 0, COMMIT
note: two items sold, one in stock
```

The bug is "read, calculate in the app, write the result". What happens at each level?

| Level | PostgreSQL | MySQL InnoDB |
|---|---|---|
| Read committed | Lost update | Lost update |
| Repeatable read | B fails: `could not serialize access due to concurrent update` | Lost update with plain SELECT |

The word "repeatable read" therefore promises different things in different products. These fixes work in both at their default level (in PostgreSQL's repeatable read, B may still get the error and must retry): one atomic `UPDATE ... SET stock = stock - 1 WHERE id = 7 AND stock > 0`, a `SELECT ... FOR UPDATE`, or a version column.

Why is the atomic update safe in read committed? B's UPDATE **waits** for A's row lock. After A commits, B checks the condition again on the new row. Now `stock > 0` is false, so 0 rows change, and the app answers "sold out".

```seq
A -> DB: UPDATE stock - 1 WHERE stock > 0
DB --> A: 1 row changed
B -> DB: UPDATE stock - 1 WHERE stock > 0
note: B waits for the row lock that A holds
A -> DB: COMMIT
DB --> B: 0 rows changed, so sold out
```

## Write skew
The rule is: at least one doctor must be on call. Asha and Ravi are both on call, and both want to leave at the same moment.

```graph
node Session Asha 0 0 user
node Doctors 1 0.5 store
node Session Ravi 0 1 user
Session Asha -> Doctors
Session Ravi -> Doctors
start Doctors: Asha on call, Ravi on call
step Asha wants to leave. Her session counts the doctors on call: 2. So one of them may go. | Doctors -> Session Asha: 2 on call | Session Asha: counted 2
step Ravi's session counts too, before Asha has changed anything. It also gets 2. | Doctors -> Session Ravi: 2 on call | Session Ravi: counted 2
step Asha's session sets Asha off call, in her own row. | Session Asha -> Doctors: Asha off | Doctors: *Asha off, Ravi on call
step Ravi's session still believes in its 2. It changes another row, so it does not have to wait. | Session Ravi -> Doctors: Ravi off | Doctors: Asha off, *Ravi off
step Both commit without an error. Nobody is on call, and the rule is broken. | Doctors: !Asha off, !Ravi off
step The same again with serializable. Asha commits. Ravi's session gets an error, because its count is out of date. | Doctors: *Asha off, Ravi on call | Session Ravi: !error 40001
step The app runs Ravi's transaction again, with a new count. Only one doctor is left, so Ravi must stay. | Doctors -> Session Ravi: 1 on call | Session Ravi: counted 1, stays | Doctors: Asha off, Ravi on call
```

In the first run, they changed **different** rows, so there was no conflict to detect. A snapshot does not help. Use **serializable**, where PostgreSQL stops one of the two with an error, or lock the rows that you counted with `FOR UPDATE`. PostgreSQL does not allow `FOR UPDATE` together with `COUNT(*)`, so select the ids with the lock and count them in the application.

## A deadlock, step by step
| Time | Session A | Session B |
|---|---|---|
| 1 | updates row 1, holds its lock | |
| 2 | | updates row 2, holds its lock |
| 3 | wants row 2, waits | |
| 4 | | wants row 1, waits |

Each waits for the other. The database finds the circle and cancels one transaction, and the other continues. If both sessions lock the lower id first, the circle cannot form. In a money transfer, lock both accounts in id order, whatever the direction of the transfer.

```graph
node Session A 0 0 user
node Row 1 1 0 store
node Session B 1 1 user
node Row 2 0 1 store
Session A -> Row 1
Session B -> Row 1
Session B -> Row 2
Session A -> Row 2
start Row 1: free
start Row 2: free
step Session A updates row 1. It keeps the lock until its transaction ends. | Session A -> Row 1: update | Row 1: *locked by A
step Session B updates row 2 and keeps that lock. So far, nobody disturbs anybody. | Session B -> Row 2: update | Row 2: *locked by B
step A now wants row 2 as well. B has the lock, so A must wait. | Session A -> Row 2: update | Session A: waits for B
step B wants row 1. Now each waits for the other, and neither can ever finish. | Session B -> Row 1: update | Session B: !waits for A | Session A: !waits for B
step The database finds the circle and cancels B. B's change is undone, and its lock is released. | Session B: !cancelled | Row 2: free | Session A: can go on
step A gets the lock on row 2, commits and releases both locks. The app of B must try again. | Session A -> Row 2: update | Session A: committed | Row 1: free
step The fix: both lock the lower id first. A has row 1. | Session A -> Row 1: update | Row 1: *locked by A | Session A: - | Session B: -
step B also begins with row 1 and waits. It holds nothing that A needs, so A can finish. | Session B -> Row 1: update | Session B: waits for A
```

## Who blocks whom? Look while it happens
A blocked session is not in the slow query log until it has finished. In PostgreSQL, ask directly:

```sql
SELECT pid,
       pg_blocking_pids(pid)     AS blocked_by,
       now() - xact_start        AS transaction_age,
       state, wait_event_type, left(query, 60) AS query
FROM pg_stat_activity
WHERE cardinality(pg_blocking_pids(pid)) > 0
   OR pid IN (SELECT unnest(pg_blocking_pids(pid)) FROM pg_stat_activity);
```

An example of the result, shortened:

| pid | blocked_by | transaction_age | state | query |
|---|---|---|---|---|
| 911 | {} | 00:14:02 | idle in transaction | `UPDATE products SET ... WHERE id = 7` |
| 940 | {911} | 00:00:41 | active | `UPDATE products SET ... WHERE id = 7` |
| 955 | {940} | 00:00:12 | active | `UPDATE products SET ... WHERE id = 7` |

Read it from the row whose `blocked_by` is empty. Session 911 is `idle in transaction`: its application has done the update 14 minutes ago and forgotten the commit. The column `query` shows its **last** statement, not a running one. Ending 911 with `SELECT pg_terminate_backend(911)` frees the whole chain. The real fix is in the code of that application.

In MySQL 8, `SELECT * FROM sys.innodb_lock_waits` gives the same answer. How the engine stores a row lock and finds a deadlock is in the topic Storage Engines, lesson "Locks, deadlock detection and serializable, from the inside".

## What your code must do
Higher isolation does not remove conflicts. It turns silent errors into visible ones, so the application must **retry the whole transaction**, including the reads:

```python
for attempt in range(3):
    try:
        with db.transaction():
            transfer(a, b, amount)
        break
    except SerializationOrDeadlockError:   # SQLSTATE 40001 or 40P01 in PostgreSQL
        if attempt == 2:
            raise
        sleep(random() * 0.1 * 2 ** attempt)
```

This is a pattern, not a specific library. Do not send emails or call payment services inside the block, because a retry would do it twice.

> A good summary: "I stay on the default level, use atomic updates and constraints for most cases, lock rows when I must read before I write, and use serializable with retries for rules that cover several rows."

```real
Where: A doctor's appointment page where two receptionists work at the same time, one at the desk and one on the phone. Both look at the same free slot at 10:30 and both click "Book".
Problem: Both screens said "free", both bookings are saved, and two patients come at 10:30. The code checked first and then inserted, and the check of the second one ran before the first one was saved.
Fix: Let the database decide with a unique constraint on `(doctor_id, slot_start)` for active bookings. The second insert fails, and the page says "just taken, please choose another time". No higher isolation level is needed.
Problem: A rule covers several rows, for example "no more than 20 patients per morning". A unique constraint cannot express that, so two bookings at the same moment make it 21.
Fix: Lock one row that stands for the group, such as the doctor's day, with `SELECT ... FOR UPDATE`, then count and insert. Or use serializable and repeat on error 40001.
```

@@lesson Under the hood: join algorithms, row versions and the log
Interviewers like to go one level below the SQL. Three ideas explain most of the behaviour that you see in production.

## 1. How a database joins two tables
INNER and LEFT say **what** you want. The **optimiser** (also called the planner) chooses **how**.

| Algorithm | How it works | Good when |
|---|---|---|
| Nested loop | For each outer row, look up matches in the other table | Few outer rows, and an index on the other side |
| Hash join | Build a hash table from the smaller side, then read the other side once | Large sets, condition with `=`, no useful index |
| Merge join | Walk through two sorted inputs together | Both sides are already sorted, or are very large |

A simple estimate: 10 outer rows with an index lookup of about 4 pages is 40 page reads. With 1,000,000 outer rows it is 4,000,000 page reads. Reading both tables once for a hash join is then much cheaper. So a nested loop is not bad. It is bad with a **wrong row estimate**.

A hash join needs memory. If the hash table does not fit (`work_mem` in PostgreSQL), it is written to disk in parts, and the query becomes slower suddenly.

## 2. How readers avoid waiting: row versions
In PostgreSQL, an UPDATE does not change the row in place. It writes a **new version** and marks the old one. Here transaction (tx) 105 sells the last piece of product 7:

```cells
Old version: id 7, stock 1, created by tx 100, *ended by tx 105
New version: id 7, stock 0, created by tx 105, *current
```

Each query reads from a **snapshot**, a fixed view of the data at one moment. A transaction whose snapshot is older than the commit of 105 reads the old version. A newer one reads the new version. Nobody waits. Two writers of the same row still wait for each other.

Old versions must be removed later. In PostgreSQL this is the job of **VACUUM**, normally run by autovacuum. One query or transaction that holds an old snapshot for hours keeps old versions alive in every table that changes, so tables grow and scans slow down. This growth is called **bloat**. InnoDB keeps old versions in its undo log, and has a similar problem with long transactions.

**Follow-up**: "Why is `SELECT COUNT(*)` slow in PostgreSQL?" Different transactions may see different rows, so there is no single stored number. It must read the table or an index. For a rough number, use the planner's estimate.

## 3. How a commit survives a crash: the write-ahead log
Data pages are spread over the disk, so writing them all at each commit would be slow. The database writes a short record of the change to a log first.

```flow
COMMIT > Log record to disk > Answer OK > Data pages written later
```

After a crash, the database reads the log and repeats the changes that did not reach the data pages. Changes of transactions that did not commit stay invisible or are undone. Writing to the end of one file is quick, and many commits can share one disk write.

The same log feeds **replicas**:

```seq
App -> Primary: COMMIT
note: Primary writes its own log to disk
Primary -> Replica: log records
Primary --> App: OK (asynchronous: does not wait)
Replica --> Primary: received (synchronous: OK waits for this)
```

Asynchronous is faster, but a crash of the primary can lose the newest commits. Synchronous does not lose them, but each commit takes longer, and a broken replica can block writes. Most systems start with asynchronous.

**Two surprises for the developer who reads from a replica:**

1. **"I do not see my own write."** Reading from the primary for some seconds after a write is a guess. The exact way is to remember a position in the log. After the commit, ask the primary for `pg_current_wal_insert_lsn()` and keep the value in the session. Before reading from a replica, check `pg_last_wal_replay_lsn() >= 'that value'`. If it is not there yet, read from the primary.
2. **"canceling statement due to conflict with recovery."** A long report on the replica needs old row versions that the primary has already cleaned up. The replica must repeat this cleanup, so it waits for up to 30 seconds (`max_standby_streaming_delay`) and then cancels your query. Repeat the query, use a replica only for reports with a larger value, or turn on `hot_standby_feedback`, which makes the primary keep old versions longer, at the price of bloat there.

The inside of these mechanisms has its own topics: versions, vacuum and the log are in Storage Engines, and replication, failover and quorums are in Distributed Systems.

## Indexes beyond the basic one
| Type | Example | Use |
|---|---|---|
| Partial | `CREATE INDEX ix ON orders(order_date) WHERE status = 'pending'` | A small part of a table is read often |
| Expression | `CREATE INDEX ix ON customers(lower(name))` | The query uses a function |
| Covering | `CREATE INDEX ix ON orders(customer_id) INCLUDE (status)` | Avoid reading the table (PostgreSQL, SQL Server) |
| GIN | `CREATE INDEX ix ON docs USING gin(body)` | JSON, arrays and full text in PostgreSQL |

The first two also work in SQLite, so you can test them in the SQL lab with `EXPLAIN QUERY PLAN`. MySQL has expression indexes since 8.0, but no partial indexes.

> One sentence to connect all three: "The optimiser picks the join from its estimates, versions let readers continue while others write, and the log makes a commit durable and feeds the replicas."

```real
Where: A news site with one primary database and two replicas in another city. Editors save on the primary, readers are served by the replicas, and the write-ahead log flows between them all day.
Problem: An editor corrects a headline, reloads the page and sees the old one. She saves three more times. The replica is only two seconds behind, but that is enough to look broken.
Fix: After a write, read from the primary for that user for some seconds. Put replication lag on a graph, and take a replica out of use when it is too far behind.
Problem: The primary dies. The replica takes over, but the last seconds of changes had not arrived. Some saved articles are missing, and the old primary still has them when it returns.
Fix: Decide before it happens: synchronous replication to one nearby replica for data you cannot lose, asynchronous for the rest. Let only one side accept writes, and practise the switch.
Story: On 21 October 2018 a network break of 43 seconds made GitHub's tools promote databases on the other US coast. Both sides then had writes that the other one lacked, so GitHub could not simply switch back, and service was degraded for 24 hours and 11 minutes. | https://blog.github.com/news-insights/company-news/oct21-post-incident-analysis/
```

@@lesson From requirements to tables: a seat booking schema
"Design the tables for X" is a common task. The interviewer watches your **method**. Here is one, with a cinema as the example.

## Step 1: Ask, then write the rules
- A show takes place in one room at one time.
- A booking belongs to one user and has one or more seats.
- **The same seat cannot be sold twice for the same show.**
- A cancelled seat can be sold again.
- The price may change, but a sold ticket keeps its price.

The third rule is the heart of the task. Say so early.

## Step 2: Nouns become tables, relations become keys
```graph
node rooms 0 0.5 store
node shows 1 0 store
node seats 1 1 store
node tickets 2 0.5 store
node bookings 3 0.5 store
node users 4 0.5 store
shows -> rooms
seats -> rooms
tickets -> shows
tickets -> seats
tickets -> bookings
bookings -> users
```

Each arrow points from the foreign key to its parent. `tickets` is where a show, a seat and a booking meet.

## Step 3: Put the rules into the database
```sql
CREATE TABLE users    (id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE);
CREATE TABLE rooms    (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE seats    (id INTEGER PRIMARY KEY,
                       room_id INTEGER NOT NULL REFERENCES rooms(id),
                       label TEXT NOT NULL,
                       UNIQUE (room_id, label));
CREATE TABLE shows    (id INTEGER PRIMARY KEY,
                       room_id INTEGER NOT NULL REFERENCES rooms(id),
                       title TEXT NOT NULL, starts_at TEXT NOT NULL);
CREATE TABLE bookings (id INTEGER PRIMARY KEY,
                       user_id INTEGER NOT NULL REFERENCES users(id),
                       created_at TEXT NOT NULL);
CREATE TABLE tickets  (id INTEGER PRIMARY KEY,
                       booking_id INTEGER NOT NULL REFERENCES bookings(id),
                       show_id INTEGER NOT NULL REFERENCES shows(id),
                       seat_id INTEGER NOT NULL REFERENCES seats(id),
                       price INTEGER NOT NULL CHECK (price >= 0),
                       status TEXT NOT NULL CHECK (status IN ('active', 'cancelled')));

CREATE UNIQUE INDEX ux_seat_sold ON tickets(show_id, seat_id)
WHERE status = 'active';
```

The last statement is the rule "not sold twice". It is a **partial unique index**: cancelled tickets do not count, so the seat can be sold again. If two people press the button at the same moment, one INSERT succeeds and the other gets a unique error. No lock in the application is needed.

```graph
node Buyer A 0 0 user
node Tickets 1 0.5 store
node Buyer B 0 1 user
Buyer A -> Tickets
Buyer B -> Tickets
start Tickets: seat 4 active
step Seat 5 is free: there is no active ticket for it. Both buyers see it on the seat map. | *Tickets | Buyer A: sees seat 5 free | Buyer B: sees seat 5 free
step Both press the button. The row of buyer A arrives first and goes into the unique index. | Buyer A -> Tickets: INSERT seat 5 | Tickets: seat 4 active, *seat 5 active | Buyer A: has seat 5
step The row of buyer B has the same show and seat. The index refuses it, and the app says "already taken". | Buyer B -> Tickets: INSERT seat 5 | Buyer B: !unique error
step Later, buyer A cancels. The ticket stays in the table, but the partial index no longer contains it. | Buyer A -> Tickets: cancel seat 5 | Tickets: seat 4 active, ~seat 5 cancelled | Buyer A: -
step So buyer B can buy seat 5 now. Two rows for one seat, but only one of them is active. | Buyer B -> Tickets: INSERT seat 5 | Tickets: seat 4 active, ~seat 5 cancelled, *seat 5 active | Buyer B: has seat 5
```

This is SQLite syntax. In PostgreSQL, use `timestamptz` for the times.

## Step 4: Write the main query
Free seats for show 1:

```sql
SELECT s.label
FROM shows h
JOIN seats s ON s.room_id = h.room_id
WHERE h.id = 1
  AND NOT EXISTS (SELECT 1 FROM tickets t
                  WHERE t.show_id = h.id AND t.seat_id = s.id
                    AND t.status = 'active')
ORDER BY s.label;
```

The unique index also makes this fast, because it starts with `show_id, seat_id`. Then ask which other questions are frequent. "My bookings" needs an index on `bookings(user_id, created_at)`, and showing one booking needs `tickets(booking_id)`.

## Step 5: Expect these follow-ups
**"MySQL has no partial unique index. What now?"** Add a column that is 1 for an active ticket and NULL for a cancelled one, and make `(show_id, seat_id, active)` unique. NULLs are not equal, so many cancelled rows are allowed.

**"The user needs 10 minutes to pay."** Add the status `held` and a column `held_until`. Include `held` in the unique index. An index condition cannot check the current time, so a job, or the next buyer's transaction, must first cancel holds that have expired. Do not keep a database transaction open for 10 minutes.

**"A user books three seats and one is taken."** Insert all three in one transaction. If one fails, roll back, so the user gets three or none.

**"Can a ticket have a seat from the wrong room?"** With this schema, yes. No constraint compares the room of the show with the room of the seat. You can store `room_id` in tickets as well, with composite foreign keys to `shows(id, room_id)` and `seats(id, room_id)`. Or check it in the code and accept the risk. It is good to name this gap yourself.

> The method in one line: rules, tables, keys, constraints, main queries, indexes, then what can happen at the same time.

```real
Where: Ticket sales for a cricket final. At 11:00 the sale opens, and a very large number of people look at the same seat map and choose the same good rows in the first seconds.
Problem: The unique index is correct, no seat is sold twice, but most buyers click three seats in a row and get "already taken" each time. The rule holds, and the experience is still bad.
Fix: Hold a seat for some minutes at the first click, with `held_until`, and refresh the map often. For seats without numbers, let the database pick any free one with `FOR UPDATE SKIP LOCKED`, so buyers do not wait for the same row.
Story: Shopify moved its stock reservations from Redis into the MySQL database that holds the inventory. It stores one row for each unit that can be sold and uses SKIP LOCKED, so parallel checkouts take different rows, and reserving and selling share one transaction. | https://shopify.engineering/scaling-inventory-reservations
```

@@lesson Mock interview: SQL and databases
Answer aloud before you read. Queries here run in the SQL lab.

## Chain 1: Best customers
**"Show each customer with the money they spent on paid orders."**

I join three tables, keep only paid orders, and group by customer:

```sql
SELECT c.name, SUM(i.quantity * i.unit_price) AS spent
FROM customers c
JOIN orders o ON o.customer_id = c.id
JOIN order_items i ON i.order_id = o.id
WHERE o.status = 'paid'
GROUP BY c.id, c.name
ORDER BY spent DESC;
-- Meera 22100, Asha 16400, Ravi 15600
```

**"Why do you group by the id and not only by the name?"** Two customers can have the same name. They would become one row.

**"Now include customers with 0."** Both joins become LEFT JOIN, and the status condition moves into ON. `COALESCE(SUM(...), 0)` replaces the NULL.

**"I add a table with several phone numbers per customer to the join. What happens?"** Each item row is repeated for each phone number, so the sums are too high. I would aggregate the orders first and then join.

*Weak answer:* adding `DISTINCT` until the number looks right.

## Chain 2: An index that did not help
**"You added an index on status. The query `WHERE status = 'done'` is still slow. Why?"**

Perhaps 95% of the rows are 'done'. Then the index saves nothing, and the database reads the whole table.

**"And `status = 'failed'`, which is 0.1%?"** That is selective, so the index helps. I would use a partial index only for failed rows, because it is much smaller.

**"The query also sorts by date and takes 20 rows."** I put the date into the index: `(status, created_at)`. The rows come out sorted, and the database stops after 20.

**"Then why not index every column?"** Each index must be updated on writes, and it takes memory. Also, several single indexes do not replace one good composite index.

*Weak answer:* "Indexes make queries fast," without asking how many rows match.

## Chain 3: Move money
**"Write a transfer of 100 from account 1 to account 2."**

Two updates in one transaction. The first one is `UPDATE accounts SET balance = balance - 100 WHERE id = 1 AND balance >= 100`. If it changes 0 rows, I roll back and report that there is not enough money.

**"The server crashes between the two updates."** Nothing was committed, so the first update disappears in recovery.

**"Someone transfers from 2 to 1 at the same moment."** Each transaction holds one row and wants the other, so a deadlock is possible. I lock both rows in id order before I change them, and retry if the database still reports a deadlock.

**"The client got a timeout and sends the transfer again."** A transaction does not protect against that. I store a unique request id in the same transaction. The second try hits the unique constraint, and I return the first result.

*Weak answer:* "I use a transaction, so it is safe." It covers the crash, but not the repeat.

## Chain 4: The table that became slow
**"A page with recent events was fast. Now the table has 200 million rows, and it takes 8 seconds."**

I look at the plan with `EXPLAIN (ANALYZE, BUFFERS)`. I expect a scan or a big sort.

**"It uses an index, but page 5,000 is slow and page 1 is fast."** That is OFFSET. I change to keyset pagination.

**"The same query is slow only sometimes."** It can be a cold cache, a lock, or a plan that depends on the parameter. I compare one fast and one slow run.

**"Nobody reads events older than 90 days."** Then I partition by month and drop old partitions, after I archive them if the business needs that. Queries must contain the date, or every partition is read.

*Weak answer:* "Move to NoSQL." The problem is the access pattern, and it would move too.

## Chain 5: Two readers, two answers
**"A report runs three queries in one transaction. The totals do not match. Why?"**

In read committed, each statement has its own snapshot. Other transactions committed between them.

**"How do you fix it?"** I run the report in repeatable read. All statements then see the same moment.

**"Does this block the writers?"** No, not with row versions. Readers do not lock rows for writers.

**"So we can let it run for five hours?"** Better not. The old snapshot prevents cleanup of old row versions, and the tables grow. I would use a replica or copy the data to a warehouse.

*Weak answer:* "Use serializable everywhere." It would also be correct here, but it costs more than needed.

## Chain 6: Is the schema right?
**"An orders table has the columns product1, product2 and product3. What is wrong?"**

It is a repeating group. A fourth product does not fit, and "who bought product 7" needs three conditions. I create `order_items`.

**"Why not one JSON column with the products?"** It is easy to write. But the database cannot check the product ids with a foreign key, and reports become harder. JSON is good for data that varies and that I only read as a whole.

**"The order total: store it or calculate it?"** At first I calculate it. If I store it for speed, I update it in the same transaction as the items.

**"And after the order is paid?"** Then the total is a fact, like a line on an invoice. I store it and do not change it, even if tax rules change later.

*Weak answer:* "Always normalise" or "always denormalise", with no reason.

@@lesson Schema design: an online shop from start to end
The cinema lesson showed the method: rules, tables, keys, constraints, queries, indexes. Here is the most common version of the task, "design the database of an online shop", with the points that interviewers look for.

## Rules first
- A product has variants, such as size and colour. The **variant** has the price and the stock.
- An order belongs to one customer and has one or more variants.
- Prices and addresses change, but an old order must not change.
- We never sell more than we have.
- A double click must not create two orders.
- One order can have several payment tries.

## Tables and relations
```graph
node customers 0 0 store
node orders 1 0 store
node payments 2 0 store
node products 0 1 store
node variants 1 1 store
node order_items 2 1 store
orders -> customers: customer_id
payments -> orders: order_id
order_items -> orders: order_id
order_items -> variants: variant_id
variants -> products: product_id
```

```sql
CREATE TABLE customers (id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE);
CREATE TABLE products  (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE variants  (id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id),
  sku   TEXT    NOT NULL UNIQUE,
  price INTEGER NOT NULL CHECK (price >= 0),
  stock INTEGER NOT NULL CHECK (stock >= 0));
CREATE TABLE orders (id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  request_id  TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('pending','paid','shipped','cancelled')),
  ship_to    TEXT NOT NULL,
  created_at TEXT NOT NULL);
CREATE TABLE order_items (
  order_id   INTEGER NOT NULL REFERENCES orders(id),
  variant_id INTEGER NOT NULL REFERENCES variants(id),
  quantity   INTEGER NOT NULL CHECK (quantity > 0),
  unit_price INTEGER NOT NULL,
  PRIMARY KEY (order_id, variant_id));
CREATE TABLE payments (id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  provider_ref TEXT NOT NULL UNIQUE,
  amount INTEGER NOT NULL,
  status TEXT NOT NULL);

CREATE INDEX ix_orders_customer ON orders(customer_id, created_at);
CREATE INDEX ix_items_variant   ON order_items(variant_id);
CREATE INDEX ix_payments_order  ON payments(order_id);
```

This runs in SQLite. The SQL lab already has practice tables with some of these names, so start with `DROP TABLE order_items; DROP TABLE orders; DROP TABLE products; DROP TABLE customers;`.

## Decisions to say aloud
| Column or key | Reason |
|---|---|
| `variants.sku` unique | The business has its own code. It is not the primary key, because codes change. |
| `order_items.unit_price` | A copy on purpose: the price on that day |
| `orders.ship_to` | Also a copy. If the customer moves, old orders keep the old address. |
| Primary key `(order_id, variant_id)` | One line per variant, and a fast way to all lines of an order |
| `orders.request_id` unique | The browser sends the same id again on a retry, so the second insert fails |
| `payments.provider_ref` unique | A payment message that arrives twice is stored once |
| No `total` column yet | It can be calculated. Store it when the order is paid. |

## The checkout, as one transaction
Asha buys two of variant 1, at 499 each. There are three in stock. All steps are in one transaction, so a failure in the middle leaves no order without stock and no missing stock without an order.

```sql
BEGIN;
INSERT INTO orders VALUES
  (1, 1, 'req-7f3a', 'pending', 'Asha, 12 Lake Road, Pune', '2026-12-25 10:00:00');
UPDATE variants SET stock = stock - 2 WHERE id = 1 AND stock >= 2;   -- 1 row
INSERT INTO order_items SELECT 1, id, 2, price FROM variants WHERE id = 1;
COMMIT;
```

The price comes from the **table**, never from the browser. If the UPDATE changes 0 rows, the app rolls back and says "sold out". With several variants, update them in id order to avoid deadlocks.

The payment happens **after** the commit, because it is a slow call to another company. If it fails or nobody pays within 15 minutes, a job sets the order to `cancelled` and adds the stock back, in one transaction.

```graph
node pending 0 0.5
node paid 1 0
node shipped 2 0
node cancelled 1 1 bad
pending -> paid: payment ok
paid -> shipped: parcel sent
pending -> cancelled: no payment, stock back
```

Change the status only from the expected one: `UPDATE orders SET status = 'paid' WHERE id = 1 AND status = 'pending'`. Then a late payment cannot revive a cancelled order without anybody noticing.

## The main queries
```sql
-- my orders, newest first: uses ix_orders_customer
SELECT o.id, o.status, SUM(i.quantity * i.unit_price) AS total
FROM orders o JOIN order_items i ON i.order_id = o.id
WHERE o.customer_id = 1
GROUP BY o.id, o.status, o.created_at
ORDER BY o.created_at DESC LIMIT 20;      -- 1 | pending | 998
```

If the price later rises to 599, this order still shows 998.

## Mistakes that cost points
1. Stock on `products`, so size M and size L share one number.
2. The current price is joined into old orders.
3. `products` as a comma list or JSON inside `orders`.
4. A status column that accepts any text.
5. A cart stored as an order. A cart changes all the time and has no legal meaning, so give it its own table.

**Follow-up**: "Products have different attributes: a phone has memory, a shirt has a fabric." Keep common columns as columns and put the rest into one JSON column. A generic table `(product_id, name, value)` is flexible too, but queries on it are hard to write, and every value is text.

```real
Where: A clothing shop that sells on its website, in an app and in two physical stores. All of them reduce the same stock, and the accounts team downloads the orders each month.
Problem: The accounts team finds that last year's revenue changes from one export to the next. The report multiplies quantities with **today's** price, and prices went up in January.
Fix: Copy price, product name and tax rate into the order line when it is created, and never update them. Fill old lines once from the invoices. Reports then use only the order tables.
Problem: One very popular shirt slows the whole checkout. All buyers update the same stock row, so they wait in a queue behind one lock, and the checkout times out for some of them.
Fix: Keep the transaction short: update the stock as late as possible, and no remote calls inside. If that is not enough, split the stock into several rows, or reserve single units.
```

@@lesson Schema design: a social app, and the same data in NoSQL
The second classic: "design the tables for posts, followers and likes". It teaches self relations, counters, and the moment when a relational design is no longer enough.

## The relational model
```graph
node follows 0 0 store
node users 1 0 store
node posts 2 0 store
node likes 1.5 1 store
follows -> users: follower, followee
posts -> users: author_id
likes -> users: user_id
likes -> posts: post_id
```

```sql
CREATE TABLE users (id INTEGER PRIMARY KEY, handle TEXT NOT NULL UNIQUE);
CREATE TABLE posts (id INTEGER PRIMARY KEY,
  author_id INTEGER NOT NULL REFERENCES users(id),
  body TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE follows (
  follower_id INTEGER NOT NULL REFERENCES users(id),
  followee_id INTEGER NOT NULL REFERENCES users(id),
  PRIMARY KEY (follower_id, followee_id),
  CHECK (follower_id <> followee_id));
CREATE TABLE likes (
  user_id INTEGER NOT NULL REFERENCES users(id),
  post_id INTEGER NOT NULL REFERENCES posts(id),
  PRIMARY KEY (post_id, user_id));

CREATE INDEX ix_follows_reverse ON follows(followee_id, follower_id);
CREATE INDEX ix_posts_author    ON posts(author_id, id);
```

`follows` joins `users` to itself. Its primary key answers "whom do I follow?". The second index answers the question in the other direction, "who follows me?". The keys also stop double follows and double likes, without any check in the code.

## The feed query
The **feed** is the list of the newest posts by people that you follow. For user 1:

```sql
SELECT p.id, u.handle, p.body,
       (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS likes
FROM follows f
JOIN posts p ON p.author_id = f.followee_id
JOIN users u ON u.id = p.author_id
WHERE f.follower_id = 1
ORDER BY p.id DESC LIMIT 20;
```

Trace it with small data: Asha (1) follows Ravi (2) and Meera (3).

| Post | Author | Likes | In Asha's feed? |
|---|---|---|---|
| 10 | Ravi | 0 | Yes, third |
| 11 | Meera | 1 | Yes, second |
| 12 | John | 0 | No |
| 13 | Ravi | 2 | Yes, first |

Friends, meaning people who follow **each other**, are a self join of `follows`:

```sql
SELECT a.followee_id
FROM follows a
JOIN follows b ON b.follower_id = a.followee_id
              AND b.followee_id = a.follower_id
WHERE a.follower_id = 1;
```

## Where it starts to hurt
**Counting likes.** A post with 2 million likes needs 2 million index entries for one number. Store `like_count` in `posts` and change it in the same transaction as the like. If one post is extremely popular, all likes wait for one row, so count in steps and add them up later.

**The feed.** Someone who follows 2,000 people needs the newest posts of 2,000 authors, merged and sorted, each time.

| | Build on read | Build on write |
|---|---|---|
| Idea | Run the query above | Copy the post id into a feed table for each follower |
| Writing a post | 1 row | 1 row per follower |
| Reading the feed | Expensive | One lookup |
| Problem | Users who follow many | Authors with millions of followers |

A common mix: build on write for normal authors, and add the posts of very popular authors on read.

## The same data in NoSQL
In SQL you model the **facts** and then ask any question. In most NoSQL databases you list the **questions** first and store one answer per question. Copies are normal.

A document database keeps what is read together in one document:

```json
{ "_id": 13, "author": { "id": 2, "handle": "ravi" },
  "body": "New bike", "likeCount": 2,
  "lastComments": [ { "handle": "meera", "text": "Nice!" } ] }
```

One read gives the whole post. The price: if Ravi changes his handle, all copies must be updated. And do not put **all** comments into the array, because a document has a size limit (16 MB in MongoDB) and grows with each comment.

A wide-column database such as Cassandra needs the query in the key:

```sql
CREATE TABLE messages_by_channel (
  channel_id bigint, bucket int, message_id bigint,
  author_id bigint, body text,
  PRIMARY KEY ((channel_id, bucket), message_id)
) WITH CLUSTERING ORDER BY (message_id DESC);
```

```cells
Partition (channel 7, bucket 41): *msg 930, *msg 928, msg 925
Partition (channel 7, bucket 40): msg 871, msg 870
Partition (channel 9, bucket 41): msg 929
```

The part in double brackets decides which server has the data. Inside a partition, rows are sorted. "Newest messages in channel 7" reads the start of one partition. The **bucket** is a period of time, so that a busy channel does not become one endless partition. "All messages by author 2" is **not** possible in a sensible way: it needs a second table.

| Question | SQL | NoSQL |
|---|---|---|
| New, unplanned questions | Easy | Often a new table and a backfill |
| Same fact in many places | Avoided | Normal, your code updates the copies |
| Rules across records | Constraints, transactions | Limited, mostly in your code |
| Spreading over many servers | Extra work | Built in, if the key is good |

> A good answer: "I start with these four tables. I would move only the messages or the feed to a wide-column store, when their volume is too high for one server, and keep users in SQL."

```real
Where: A chat app with small family groups and a few public channels with a hundred thousand members. The table is the same, but the load per channel differs by a factor of a thousand.
Problem: One public channel posts an announcement, and everybody opens the app. All reads go to the same partition on the same few servers, and even small, quiet channels on those servers get slow.
Fix: Put a cache or a small service in front that joins equal requests, so that a thousand readers cause one database query. Limit the size of a partition with a time bucket, and watch the load per partition, not only per server.
Story: Discord partitions messages by channel and a time bucket. In early 2022 it had 177 Cassandra nodes and trillions of messages, and hot partitions caused slow reads. It added a service that combines equal requests, and moved the messages to ScyllaDB in May 2022. | https://discord.com/blog/how-discord-stores-trillions-of-messages
```

@@lesson Query tuning lab: before and after, with real plans
Reading about indexes is not the same as seeing them work. Everything here ran in SQLite 3.45 on a table with 200,000 rows. The times come from one laptop with the browser version of SQLite. Yours will differ, but the **ratios** will be similar.

## Setup
```sql
CREATE TABLE sales (id INTEGER PRIMARY KEY, customer_id INTEGER,
                    status TEXT, created_at TEXT, total INTEGER);

WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 200000)
INSERT INTO sales
SELECT i, i * 7919 % 5000 + 1,
       CASE WHEN i % 50 = 0 THEN 'pending' ELSE 'paid' END,
       datetime('2026-01-01', '+' || (i * 2) || ' minutes'),
       i * 31 % 900 + 100
FROM n;
```

In the SQL lab, use 20000 in place of 200000, because the table is built again in every run. 2% of the rows are `pending`, and each customer has 40 rows.

## Case 1: filter, sort and limit
```sql
SELECT id, total FROM sales
WHERE status = 'pending' ORDER BY created_at DESC LIMIT 10;
```

| Index | Plan | Time |
|---|---|---|
| none | `SCAN sales` + `USE TEMP B-TREE FOR ORDER BY` | about 510 ms |
| `(status)` | `SEARCH ... (status=?)` + `USE TEMP B-TREE FOR ORDER BY` | about 60 ms |
| `(status, created_at)` | `SEARCH ... (status=?)` | below 1 ms |

```bars
log
No index: 200000 rows
Index on status: 4000 rows
Index on both: 10 rows
```

The second index finds the 4,000 pending rows, but must read and sort all of them to return ten. In the third, they are already sorted, so the database takes ten and stops. **The line that disappeared, the temporary B-tree, is the real win.**

## Case 2: a function hides the column
There is an index on `created_at`. Both queries count 720 rows.

```sql
SELECT COUNT(*) FROM sales WHERE date(created_at) = '2026-03-01';
-- SCAN sales USING COVERING INDEX ix_time                                      about 600 ms

SELECT COUNT(*) FROM sales
WHERE created_at >= '2026-03-01' AND created_at < '2026-03-02';
-- SEARCH sales USING COVERING INDEX ix_time (created_at>? AND created_at<?)    1 to 2 ms
```

Read the first plan carefully. It names an index, so people think it is fine. But the word is **SCAN**: it walks through all 200,000 entries and calls the function on each.

## Case 3: OR
```sql
SELECT id FROM sales WHERE customer_id = 42 OR id = 7;
-- without an index on customer_id:  SCAN sales
-- with one:  MULTI-INDEX OR, two SEARCH steps
```

If one side of an OR has no index, the other index is useless, because every row must be checked anyway. Some databases handle OR badly even with both indexes. Then write two queries with `UNION`.

## Case 4: a covering index
```sql
SELECT SUM(total) FROM sales WHERE customer_id = 42;       -- 20560
```

With an index on `(customer_id)`, the database finds 40 entries and then jumps to the table 40 times. With `(customer_id, total)`, the plan says `COVERING INDEX`, and the table is not touched. For 40 rows you hardly notice it. For a report over 400,000 rows, it can decide between seconds and minutes.

## What did it cost?
Each index took between one and two seconds to build here. It also takes disk space, and each INSERT must now write to the table and to every index. So the last step of tuning is to **remove** indexes that another one replaces: `(status, created_at)` makes `(status)` unnecessary.

## The routine
```flow
Measure > Read the plan > Change one thing > Measure again > Check the writes
```

1. Take the **exact** query with real parameters, from the slow query log.
2. Look for: scan with few results, a sort, a wrong estimate.
3. Change one thing, and compare plan and time. Run it twice, because the first run fills the cache.
4. Test with a big customer and a small one.
5. Test with as many rows as production has. On 100 rows, every plan is fast.

**Follow-up**: "The plan is good, but the query is still slow in production." Then it waits or runs too often. Check locks, the number of calls per request (N+1), the size of the result, and the network.

```real
Where: The search page of a bus booking site. In development there are 500 trips, and everything is instant. In production there are 30 million, and the query is the first one in the slow query log.
Problem: The developer adds an index, the plan looks good on the laptop, and production still scans the table. There, most trips have the status "active", so the index on status saves nothing.
Fix: Test on a copy with production size and distribution. Put route and date first, `(route_id, travel_date)`, since they leave only a few rows. Then check the plan in production with `EXPLAIN` after the release.
Story: On 19 February 2026 Clerk had an outage of about 90 minutes. An automatic ANALYZE saw only NULLs in its sample of a column that was 99.9996% NULL. The planner then expected no rows where there were over 17,000, and chose a slow plan. Running ANALYZE again repaired it. | https://clerk.com/blog/2026-02-19-system-outage-postmortem
```

@@lesson The database behind your code: pools, transactions and migrations
Most database problems at work are not in the SQL. They are in the code around it. This lesson covers what an interviewer asks after "so you used an ORM?"

## The connection pool
Opening a connection costs several network round trips and, in PostgreSQL, a new process. So an app keeps some connections open in a **pool** and lends them out.

```graph
node Request 1 0 0 user
node Request 2 0 1 user
node Request 3 0 2 user
node Pool 1 0.5 queue
node Database 1 1.5 store
Request 1 -> Pool
Request 2 -> Pool
Request 3 -> Pool
Pool -> Database
start Pool: connection 1, connection 2
start Database: 0 busy
step The app opened two connections when it started. They are ready in the pool. | Pool -> Database: 2 connections | *Pool
step Requests 1 and 2 borrow one each and send their queries. The pool is empty now. | Pool -> Request 1: connection 1 | Pool -> Request 2: connection 2 | Request 1: connection 1 | Request 2: connection 2 | Pool: - | Database: 2 busy
step Request 3 also needs the database. It must wait until somebody gives a connection back. | Request 3 -> Pool: one, please | Request 3: !waits
step Request 1 is finished and returns its connection. The connection stays open. | Request 1 -> Pool: connection 1 | Request 1: done | Pool: *connection 1 | Database: 1 busy
step Request 3 gets it at once, without the cost of opening a new one. | Pool -> Request 3: connection 1 | Request 3: connection 1 | Pool: - | Database: 2 busy
step Now 2 and 3 call a slow partner and keep their connections. The database is idle, but every new request must wait. | Request 2: connection 2, !calls a partner | Request 3: connection 1, !calls a partner | Database: !0 busy
```

How many do you need? Multiply the requests per second by the seconds each one **holds** a connection.

- 100 requests/s x 0.02 s = 2 busy connections
- 100 requests/s x 0.5 s = 50 busy connections

So the holding time matters more than the traffic. With a pool of 10 and 0.5 seconds, the app can serve only 20 requests per second, although the database is nearly idle. The error then says "timeout while waiting for a connection", and it looks like a database problem.

## Two transaction bugs in application code
**Bug 1: the statements go to different connections.** This example uses node-postgres:

```js
// Wrong: each call may take another connection from the pool
await pool.query('BEGIN');
await pool.query('UPDATE accounts SET balance = balance - 100 WHERE id = 1');
await pool.query('COMMIT');

// Right: one connection for the whole transaction
const c = await pool.connect();
try {
  await c.query('BEGIN');
  await c.query('UPDATE accounts SET balance = balance - 100 WHERE id = 1');
  await c.query('UPDATE accounts SET balance = balance + 100 WHERE id = 2');
  await c.query('COMMIT');
} catch (e) {
  await c.query('ROLLBACK');
  throw e;
} finally {
  c.release();        // without this line the pool slowly runs empty
}
```

**Bug 2: a slow call inside the transaction.** The payment company needs half a second, and the row locks and the connection wait with you.

```timeline
unit ms
Wrong, connection held: 0-700! one transaction with the payment inside
Right, connection held: 0-100 save; 600-700 paid
Payment call: 100-600 waiting for the other company
```

Save the order as `pending` and commit. Call the payment service with a unique id. Then start a second transaction and set `paid`. If the app dies in between, a job finds old `pending` orders and asks the payment service what happened.

## What an ORM hides
| Habit | What happens | Better |
|---|---|---|
| Read `post.author.name` in a loop | One query per post (N+1) | Load the authors together |
| Load objects to count them | All rows travel to the app | `COUNT(*)` in the database |
| Load, change a field, save | Lost update; some ORMs write all columns | Atomic update, or a version column |
| Trust the generated SQL | Nobody has seen the plan | Log the SQL in development |

How much does N+1 cost? I measured it with 100 posts and an artificial network time of 1 ms for each query:

```bars
Loop, 101 queries: 166 ms
Batch with IN, 2 queries: 4 ms
One join, 1 query: 1 ms
```

The database work is nearly the same in all three. The difference is the waiting time for the network, and it is multiplied by the number of queries. On your laptop, the database is on the same machine, so nobody notices. In the cloud with 1 ms between app and database, the same page is slow.

In most ORMs you choose between two repairs. A **join** (`JOIN FETCH` in JPA, `select_related` in Django) is right for one parent per row, such as the author of a post. A **second query with IN** (`@BatchSize`, `prefetch_related`) is right for lists, such as the comments of a post, because a join would repeat each post once per comment. Two lists in one join are worse: 10 comments x 10 tags give 100 rows per post.

An ORM is good for normal reads and writes. Use plain SQL for reports. Knowing both is the answer that interviewers want.

## Migrations while people use the app
The schema lesson showed expand and contract. Two more facts prevent outages.

**Fact 1: the lock queue.** In PostgreSQL, `ALTER TABLE` needs a strong lock for a moment. If a long query is reading the table, the ALTER waits, and all **new** queries wait behind the ALTER.

```timeline
unit s
Long report: 0-30 reads the table
ALTER TABLE: 5-30! waits for the report
New requests: 0-5 run; 5-30! wait behind the ALTER; 30-40 run again
step 2 Normal: a report reads the table, and other requests work next to it.
step 5 ALTER TABLE needs the table for itself, even if only for milliseconds. It waits for the report.
step 6 Each new request now waits behind the ALTER, even a plain SELECT. For users, the site is down.
step 7 With a lock_timeout of 2 seconds, the ALTER would give up here, and the requests could go on.
step 30 Without it, all wait until the report ends. Then the ALTER needs only milliseconds, and the requests run again.
```

The change itself takes milliseconds, but the site stands still for as long as the report runs. The answer is to give up quickly and try again later:

```sql
SET lock_timeout = '2s';
ALTER TABLE orders ADD COLUMN note text;
```

**Fact 2: some changes rewrite or scan the whole table.**

| Change in PostgreSQL | Safe on a big table? |
|---|---|
| Add a column that can be NULL | Yes, quick |
| Add a column with a constant default | Yes, since version 11 |
| Change `integer` to `bigint` | No, rewrites the table: new column, copy, switch |
| Add a foreign key | In two steps: `NOT VALID`, later `VALIDATE CONSTRAINT` |
| Rename a column | Quick, but the old code breaks at once |

**`NOT NULL` on a big table, without a long stop.** `ALTER TABLE orders ALTER COLUMN note SET NOT NULL` reads the whole table to check it, with the strongest lock (`ACCESS EXCLUSIVE`), so even reads wait. Split it into a short step and a long step that does not block:

```sql
-- 1. short: new rows are checked from now on, old rows are not read
ALTER TABLE orders ADD CONSTRAINT note_set CHECK (note IS NOT NULL) NOT VALID;
-- 2. long, but reads and writes continue
ALTER TABLE orders VALIDATE CONSTRAINT note_set;
-- 3. short: PostgreSQL sees the valid check and does not read the table again
ALTER TABLE orders ALTER COLUMN note SET NOT NULL;
ALTER TABLE orders DROP CONSTRAINT note_set;
```

Step 3 uses the check since version 12. Since version 18, it is simpler: `ADD CONSTRAINT note_nn NOT NULL note NOT VALID`, and then `VALIDATE CONSTRAINT`.

Which lock does a statement take? These four cover most migrations:

| Statement in PostgreSQL | Lock on the table | Blocks |
|---|---|---|
| Most forms of `ALTER TABLE`, `DROP`, `TRUNCATE` | `ACCESS EXCLUSIVE` | Everything, also `SELECT` |
| `CREATE INDEX` | `SHARE` | Writes |
| `ADD FOREIGN KEY` | `SHARE ROW EXCLUSIVE`, on **both** tables | Writes |
| `VALIDATE CONSTRAINT`, `CREATE INDEX CONCURRENTLY` | `SHARE UPDATE EXCLUSIVE` | Only other schema changes and vacuum |

The steps inside `CREATE INDEX CONCURRENTLY`, and the same table for MySQL, are in the topic Storage Engines.

Fill a new column in **small batches**, each in its own transaction, so that locks are short and replicas can follow:

```sql
UPDATE sales SET total_cents = total * 100
WHERE id > 15000 AND id <= 20000 AND total_cents IS NULL;     -- 5000 rows
```

The condition `IS NULL` makes it safe to run again after a crash. Move the id range forward, and pause between batches if the replication lag grows.

**Follow-up**: "Old and new code run at the same time during a deploy. What does that mean for the schema?" Each version of the schema must work with the version of the code before **and** after it. So adding comes before the code that uses it, and dropping comes one release after the last use.

```real
Where: A payment company's API, where even some seconds of failed requests mean failed purchases in other people's shops. Its developers change the schema several times a week, during normal working hours.
Problem: A migration that took 20 ms in the test system blocks production. In the test nobody was reading the table. In production, an analyst's query had been running for minutes, and everything queued behind the change.
Fix: Set a `lock_timeout` for every migration and repeat it on failure. Run long reports on a replica. Do one small change per migration, and let a tool in the build reject risky statements.
Story: GoCardless described about 15 seconds of API downtime during a planned migration. It added foreign keys to new, empty tables, but this also needed a lock on the busy tables they pointed to. A slow read held that table, and all other requests waited behind the migration. | https://gocardless.com/blog/zero-downtime-postgres-migrations-the-hard-parts/
```

@@lesson Reading a plan in depth: where the numbers come from
Earlier lessons showed which lines of a plan to look at. This one explains how the planner arrives at its numbers. When you can repeat its calculation, you can also see where it went wrong, and that is nearly always the reason for a bad plan.

## From text to rows
```flow
SQL text > Parser: a tree > Rewriter: views are filled in > Planner: the cheapest plan > Executor: rows
```

The parser finds spelling errors and unknown columns. The planner lists possible plans, gives each one a **cost**, and takes the lowest. The executor does exactly what the plan says, even if the first thousand rows show that the guess was wrong. How the executor pulls rows from step to step, and how plans are cached, is in the topic Storage Engines.

So everything depends on two questions: **how many rows** will each step return, and **what does a row cost**?

## Question 1: how many rows?
`ANALYZE` reads a random sample of each table and keeps a summary for each column. Autovacuum, a background job of PostgreSQL, runs it when enough rows have changed. The view `pg_stats` shows it:

| Statistic | Contains | Used for |
|---|---|---|
| `n_distinct` | Number of different values | `=` with a value that is not in the list below, `GROUP BY` |
| `most_common_vals`, `most_common_freqs` | The most frequent values and their share | `status = 'paid'` |
| `histogram_bounds` | Limits of groups with the same number of rows | `<`, `>`, `BETWEEN` |
| `correlation` | Is the order on disk like the order of the values? | The cost of an index scan |
| `null_frac` | Share of NULL | `IS NULL` |

A worked example: `orders` has 1,000,000 rows. The list of common values says `paid` 0.90, `pending` 0.02.

- `status = 'pending'` gives 1,000,000 x 0.02 = **20,000 rows**.
- `city = 'Pune'` has a share of 0.05, so 50,000 rows.
- Both together: 0.02 x 0.05 = 0.001, so 1,000 rows. The planner **multiplies**, because it assumes that the columns have nothing to do with each other.

This assumption is the most common source of wrong plans. `city = 'Pune' AND state = 'Maharashtra'` is as frequent as `city = 'Pune'` alone. If 10% of all customers live in that state, the planner still calculates 0.05 x 0.10 = 0.005, which is 10 times too low. Tell it about the connection:

```sql
CREATE STATISTICS orders_place (dependencies, ndistinct, mcv) ON city, state FROM orders;
ANALYZE orders;
```

## Question 2: what does it cost?
The unit is "reading one page in order". The defaults in PostgreSQL:

| Setting | Value | For |
|---|---|---|
| `seq_page_cost` | 1.0 | One page, read in order |
| `random_page_cost` | 4.0 | One page, somewhere on the disk |
| `cpu_tuple_cost` | 0.01 | One row |
| `cpu_index_tuple_cost` | 0.005 | One index entry |
| `cpu_operator_cost` | 0.0025 | One comparison |

Check it with an example from the PostgreSQL manual. The table `tenk1` has 10,000 rows on 345 pages: 345 x 1.0 + 10,000 x 0.01 = **445**. The manual shows `Seq Scan on tenk2 (cost=0.00..445.00 rows=10000)`. With a `WHERE`, each row needs one comparison more: 445 + 10,000 x 0.0025 = 470.

## Why does it not use my index?
Now compare for a table with 1,000,000 rows on 10,000 pages:

- **Full scan**: 10,000 pages x 1.0, plus 1,000,000 rows x 0.0125 (0.01 for the row and 0.0025 for the comparison) = 22,500, no matter how many rows match.
- **Index scan**: in the worst case, each row lies on another page. Each row then costs 4.0 for its page, plus 0.0175 for the row, the index entry and the comparison.
- Equal at 22,500 / 4.0175 = **5,600 rows, or 0.56% of the table**.

```bars
Full scan, any number of rows: 22500 cost
Index, 1000 rows: 4018 cost
Index, 5600 rows: 22498 cost
Index, 20000 rows: 80350 cost
```

This is simplified. The real formula knows that pages can already be in memory, and that rows which lie next to each other (`correlation` near 1) share pages. Then the limit is much higher. Between the two there is the **bitmap scan**: it first collects all row addresses from the index, sorts them by page, and reads each page only once.

What follows from this:

1. "It ignores my index" is often **right**. For 20% of a table, the full scan is faster.
2. The default `random_page_cost = 4` assumes a hard disk with most random reads found in memory. On SSDs, or when nearly all data is in memory, many teams use a lower value such as 1.1, and then the planner uses indexes earlier. Measure before and after.
3. On a small test database, you see other plans than in production. A table of 10 pages is always read completely.

## Read the plan from the inside to the outside
This is a shortened example from the PostgreSQL 18 manual:

```bash
Nested Loop  (cost=4.65..118.50 rows=10) (actual time=0.017..0.051 rows=10.00 loops=1)
  Buffers: shared hit=36 read=6
  ->  Bitmap Heap Scan on tenk1 t1  (cost=4.36..39.38 rows=10) (actual ... rows=10.00 loops=1)
        ->  Bitmap Index Scan on tenk1_unique1  (cost=0.00..4.36 rows=10) (actual ... rows=10.00 loops=1)
              Index Cond: (unique1 < 10)
  ->  Index Scan using tenk2_unique2 on tenk2 t2  (cost=0.29..7.90 rows=1) (actual time=0.003..0.003 rows=1.00 loops=10)
        Index Cond: (unique2 = t1.unique2)
        Index Searches: 10
```

1. Start at the deepest line: the index finds 10 addresses.
2. Its parent reads these 10 rows from the table.
3. For **each** of them, the loop starts the second index scan. So `loops=10`, and times and rows are averages **per loop**: 10 x 0.003 = 0.03 ms in total.
4. `cost=0.29..7.90`: the first number is the cost until the first row, the second until the last. A `LIMIT` profits from a low first number.
5. `Buffers: hit` came from the memory of PostgreSQL, `read` came from outside. One buffer is 8 KB.

## Five patterns and their repair
| You see | It means | Try |
|---|---|---|
| `rows=10` planned, `rows=90000.00` actual | Wrong estimate, everything above it is wrong too | `ANALYZE`, extended statistics |
| `Rows Removed by Filter: 990000` | Read much, thrown away much | An index with this column |
| `Heap Fetches: 50000` in an index only scan | The visibility map is old | `VACUUM` the table |
| `Sort Method: external merge  Disk: 80MB` | The sort did not fit in memory | An index in this order, or more `work_mem` for this query |
| `Index Cond` has one column, `Filter` has the other | The index helps only half. In PostgreSQL, the other column is usually not in the index | Add the column to the index |

> Always look for the **lowest** step at which plan and reality differ by more than a factor of 10. Repair that one. The strange steps above it are only a result.

```real
Where: The search page of a parcel company, on PostgreSQL. A dispatcher looks for parcels by region and depot.
Problem: The page needs 40 seconds for one large region and 50 ms for all others. The plan shows a nested loop with 60 expected and 210,000 actual rows.
Fix: Region and depot belong together, but the planner multiplied their shares. Extended statistics on both columns give a correct estimate, and the planner changes to a hash join by itself: 700 ms.
Problem: After a data import on Sunday night, all reports are slow until about 10:00, and then fast again without any change.
Fix: The new rows are not in the statistics until autovacuum has run `ANALYZE`. Run `ANALYZE` as the last step of each large import.
Problem: A developer switches off full scans with `enable_seqscan = off` for the whole server, because one query became faster. Three others now take minutes.
Fix: Use such a switch only in your own session, to see what the other plan would cost. Then repair the estimate or the index.
```

@@lesson Window functions in depth: partition, order and frame
You know `ROW_NUMBER()` and the running total. This lesson explains what the database does for them, so that you can predict each result, also with ties and gaps. All results come from SQLite 3.50, and PostgreSQL and MySQL 8 follow the same rules, except where noted.

## The table
| id | shop | day | amount |
|---|---|---|---|
| 1 | Pune | 1 | 100 |
| 2 | Pune | 2 | 50 |
| 3 | Pune | 2 | 70 |
| 4 | Pune | 5 | 30 |
| 5 | Delhi | 1 | 200 |
| 6 | Delhi | 3 | 10 |

Rows 2 and 3 have the same day, and days 3 and 4 are missing for Pune. Both matter soon.

## Three parts of OVER
```layers
PARTITION BY shop | which rows belong together. Nothing crosses this border
ORDER BY day | the order inside the partition
ROWS BETWEEN ... AND ... | the frame: which neighbours count for this row
```

How it is calculated:

```flow
Rows after WHERE and GROUP BY > Sort by shop, day > Go through each partition > Add one column > Final ORDER BY
```

A window function never removes rows. It adds a column. And because it runs after `WHERE`, `GROUP BY` and `HAVING`, it can use their results, but they cannot use it.

## Seven columns in one query
```sql
SELECT id, amount,
  SUM(amount) OVER w                                          AS so_far,
  SUM(amount) OVER (PARTITION BY shop)                        AS total,
  ROUND(100.0 * amount / SUM(amount) OVER (PARTITION BY shop), 1) AS pct,
  LAG(amount) OVER w                                          AS prev,
  LAST_VALUE(amount) OVER w                                   AS last_wrong,
  LAST_VALUE(amount) OVER (PARTITION BY shop ORDER BY day, id
      ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING) AS last_right
FROM sales
WINDOW w AS (PARTITION BY shop ORDER BY day, id)
ORDER BY id;
```

| id | amount | so_far | total | pct | prev | last_wrong | last_right |
|---|---|---|---|---|---|---|---|
| 1 | 100 | 100 | 250 | 40.0 | NULL | 100 | 30 |
| 2 | 50 | 150 | 250 | 20.0 | 100 | 50 | 30 |
| 3 | 70 | 220 | 250 | 28.0 | 50 | 70 | 30 |
| 4 | 30 | 250 | 250 | 12.0 | 70 | 30 | 30 |
| 5 | 200 | 200 | 210 | 95.2 | NULL | 200 | 10 |
| 6 | 10 | 210 | 210 | 4.8 | 200 | 10 | 10 |

- `WINDOW w AS (...)` gives the window a name, so that you write it once.
- `LAG` in row 5 is NULL, because a new partition starts there.
- **`LAST_VALUE` surprises everybody.** With `ORDER BY`, the frame ends at the **current row** by default. So the "last value" is the row itself. Write the frame, or use `FIRST_VALUE` with the opposite order.

## The frame: ROWS, RANGE and GROUPS
For each row, the frame says which neighbours are used. "One before until the current row" has three meanings:

| Word | One "before" means |
|---|---|
| `ROWS` | One row |
| `RANGE` | A **value** that is smaller by one, here one day |
| `GROUPS` | One group of equal values |

The sums for the shop in Pune, with `BETWEEN 1 PRECEDING AND CURRENT ROW` and `ORDER BY day`:

| id | day | amount | ROWS | RANGE | GROUPS |
|---|---|---|---|---|---|
| 1 | 1 | 100 | 100 | 100 | 100 |
| 2 | 2 | 50 | 150 | 220 | 220 |
| 3 | 2 | 70 | 120 | 220 | 220 |
| 4 | 5 | 30 | 100 | 30 | 150 |

Look at row 4, on day 5:

```cells
ROWS, one row back: 100, 50, *70, *30
RANGE, days 4 to 5: 100, 50, 70, *30
GROUPS, the group before: 100, *50, *70, *30
```

- `ROWS` takes the row before, although it is three days old. For "the last 7 days", `ROWS 6 PRECEDING` is wrong as soon as a day is missing.
- `RANGE` looks at the value. No sale on day 4, so only the row itself. This is the right one for time: in PostgreSQL `RANGE BETWEEN INTERVAL '6 days' PRECEDING AND CURRENT ROW`.
- With `RANGE` and `GROUPS`, the current row includes all rows with the **same** value. So rows 2 and 3 have the same result.

The default with `ORDER BY` is `RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW`. This is why two rows with the same date show the same running total. Add a unique column to the `ORDER BY`, or write `ROWS`.

`ROWS` in row 2 and 3 has another problem: their order is not defined, because both have day 2. The database may exchange them. MySQL 8 does not have `GROUPS`.

## Windows over groups
The window runs after `GROUP BY`, so it can work with sums. "Share of each shop in the total, with rank" in one step:

```sql
SELECT shop,
       SUM(amount)                                            AS revenue,
       ROUND(100.0 * SUM(amount) / SUM(SUM(amount)) OVER (), 1) AS pct,
       RANK() OVER (ORDER BY SUM(amount) DESC)                AS place
FROM sales
GROUP BY shop;
-- Pune  250  54.3  1
-- Delhi 210  45.7  2
```

`SUM(SUM(amount)) OVER ()` looks odd. The inner `SUM` belongs to the group, and the outer one adds the groups.

## What does it cost?
The expensive part is the **sort**, not the sum. An index on `(shop, day)` delivers the rows in the right order, and the sort disappears: in SQLite, the line `USE TEMP B-TREE FOR ORDER BY` is gone from the plan. Several functions with the same window share one sort. Three different windows need up to three sorts.

And a window reads **all** rows, even if you need only one per group. I measured "the newest event of each customer" with 400,000 events, 200 customers and an index on `(cust, ts DESC)`:

```bars
log
ROW_NUMBER, then rn = 1: 381 ms
One index search per customer: 0.3 ms
```

```sql
-- PostgreSQL: one short index search for each customer
SELECT c.id, e.ts, e.v
FROM customers c
CROSS JOIN LATERAL (SELECT ts, v FROM events
                    WHERE cust = c.id ORDER BY ts DESC LIMIT 1) e;
```

(This measurement is from SQLite, with a correlated subquery, because SQLite has no `LATERAL`. In PostgreSQL 18, with the same amount of data, one run took 156 ms with `ROW_NUMBER` and 3 ms with `LATERAL`.) The rule: few groups with many rows each, use one search per group. Many groups with few rows each, use the window function.

```real
Where: The reporting page of a bakery chain: revenue per shop, a 7-day average, and the change to the day before.
Problem: The 7-day average is too high for shops that are closed on Sundays. `ROWS 6 PRECEDING` takes the last seven **open** days, which are more than a week.
Fix: Join a calendar table first, so that each day has a row, with 0 for closed days. Or use `RANGE` with an interval, and divide by 7 and not with `AVG`.
Problem: The numbers change slightly each time the page is loaded, although no new sale came in. The running total is sorted by a date, and many sales have the same date.
Fix: Sort by `(sold_at, id)`. A sort without a unique last column has no fixed order for equal values.
Problem: The page "last price per product" needs 9 seconds, because the price history has 60 million rows for 5,000 products.
Fix: Do one index search per product with `LATERAL ... LIMIT 1` and an index on `(product_id, valid_from DESC)`: 5,000 short searches in place of one sort of 60 million rows.
```

@@lesson Upserts step by step: insert or update without a race
"Save this row. If it exists already, update it." It sounds like one step, but it is two, and between the two another request can do the same. This lesson shows the race, the statement that removes it, and the small print.

## The race
```seq
Request A -> Database: SELECT sku 'B'
Database --> Request A: no row
Request B -> Database: SELECT sku 'B'
Database --> Request B: no row
Request A -> Database: INSERT 'B'
Request B -> Database: INSERT 'B'
note: error if there is a unique constraint, a duplicate if there is none
```

A transaction does not help at the normal level: both see "no row", because the other insert is not committed yet. And you cannot lock a row that does not exist. What helps is a **unique constraint**. The index is the one place where both inserts must meet.

## The statement
```sql
INSERT INTO stock (sku, qty, updated_at)
VALUES ('A', 7, 101)
ON CONFLICT (sku) DO UPDATE
   SET qty = excluded.qty, updated_at = excluded.updated_at
 WHERE excluded.updated_at > stock.updated_at
RETURNING sku, qty, updated_at;
```

What each part does:

- `ON CONFLICT (sku)` names the unique index. Without such an index, the statement is an error.
- `excluded` is the row that you wanted to insert. `stock` is the row that is there.
- The `WHERE` ignores **old messages**. This matters when events can arrive in the wrong order.

I ran it in SQLite with a stock row `('A', 5, 100)`. PostgreSQL 18 has the same syntax and gave the same results:

| Sent | Returned | Why |
|---|---|---|
| `('A', 7, 101)` | `A, 7, 101` | Exists, newer: updated |
| `('A', 9, 99)` | nothing | Exists, but the message is older |
| `('B', 1, 50)` | `B, 1, 50` | New: inserted |

## What happens inside PostgreSQL?
```flow
Look in the unique index > No entry: insert the row > Put the key in the index > Somebody was faster? Remove my row and start again > Entry found: lock that row, update it
```

If the other row is not committed yet, the statement **waits** for the other transaction. After its commit, it updates. After its rollback, it inserts. So under the normal isolation level, you always get one of the two, and never a unique error for this index. (With a `WHERE` in `DO UPDATE`, as above, the third result is "nothing to change".) The manual calls this an atomic result, also with many concurrent requests.

## Six details that cause bugs
1. **Add, do not replace.** For counters, write `SET qty = stock.qty + excluded.qty`. With `qty = excluded.qty`, the last request wins and the other one is lost.
2. **`DO NOTHING` returns no row.** With `RETURNING id`, you get the id only for a new row. If it already existed, the result is empty. Read it with a second `SELECT`, or use a real `DO UPDATE`. PostgreSQL 19 adds `ON CONFLICT DO SELECT` for this.
3. **Numbers get lost.** PostgreSQL takes the next number from the sequence, the counter that creates new ids, **before** it sees the conflict. An upsert that runs 1,000 times a second uses up 1,000 numbers a second, also if nothing is inserted. An `integer` key with 2.1 billion values is empty after about 25 days. Use `bigint`.
4. **The same key twice in one statement** gives the error "ON CONFLICT DO UPDATE command cannot affect row a second time". Remove duplicates in your list first.
5. **Partial index.** If the unique index has a condition, such as `WHERE deleted_at IS NULL`, repeat it: `ON CONFLICT (email) WHERE deleted_at IS NULL DO UPDATE ...`.
6. **Two lists in a different order** can cause a deadlock: one request updates A then B, the other B then A. Sort each list by the key before you send it.

The calculation for point 3: 2,147,483,647 / 1,000 / 86,400 = 24.9 days.

## The same in other databases
| | PostgreSQL, SQLite | MySQL 8.4 |
|---|---|---|
| Statement | `ON CONFLICT (key) DO UPDATE` | `ON DUPLICATE KEY UPDATE` |
| Which key? | You name it | **Any** unique key of the table |
| New values | `excluded.qty` | A row alias, for example `new.qty` |
| Affected rows | 1, or 0 if the `WHERE` is false | 1 for insert, 2 for update, 0 if nothing changed |

In MySQL, it looks like this. The older form `VALUES(qty)` still works, but it is deprecated since 8.0.20:

```sql
INSERT INTO stock (sku, qty) VALUES ('A', 7) AS new
ON DUPLICATE KEY UPDATE qty = new.qty;
```

Avoid MySQL's `REPLACE INTO` for this. It **deletes** the old row and inserts a new one. Columns that you did not name get their default value, and rows in other tables with `ON DELETE CASCADE` disappear.

**And `MERGE`?** It is standard SQL, in PostgreSQL since version 15, and it can insert, update and delete in one statement. It is good for loading a table from another table. But with two concurrent requests, a `MERGE` can still fail with a unique error. For single rows with concurrency, take `ON CONFLICT`.

## An idempotent consumer with one insert
Queues can deliver a message twice. **Idempotent** means that the second time changes nothing. The upsert idea gives you that:

```sql
BEGIN;
INSERT INTO processed_messages (message_id) VALUES ('m-123')
ON CONFLICT DO NOTHING;
-- affected rows = 0: done before, so COMMIT and stop here
UPDATE accounts SET balance = balance + 500 WHERE id = 7;
COMMIT;
```

Both changes are in one transaction, so either both stay or none. If a second worker has the same message at the same time, its `INSERT` waits until the first one is finished.

```real
Where: A warehouse system for a shoe seller. Scanners send the stock of a shelf to an API, and the API writes to PostgreSQL. After a break in the wireless network, the scanners send everything again.
Problem: The stock jumps back to old values in the evening. The repeated messages arrive after the newer ones, and the upsert overwrites without a check.
Fix: Send the time of the scan with each message, and add `WHERE excluded.scanned_at > stock.scanned_at`. An old message then changes nothing.
Problem: Inserts fail one morning with "nextval: reached maximum value of sequence". The table has only 3 million rows.
Fix: Each upsert used a number, also when it only updated. Change the key to `bigint` before it is urgent, and put an alert on the highest number of each sequence.
Problem: Under load, a few requests per hour fail with "deadlock detected". All of them save lists of 50 shelves.
Fix: Sort the list by the key in the application, and repeat the request once if this error comes.
```

@@lesson JSON columns: when they help, how to index them, when to stop
All large SQL databases can store JSON. This is useful, and it is also a way to lose types, constraints and speed. Here is what is stored, how a query reads it, and a rule for deciding.

## Three products, three shapes
```sql
CREATE TABLE products (
  id    INTEGER PRIMARY KEY,
  name  TEXT NOT NULL,
  attrs TEXT CHECK (json_valid(attrs))      -- SQLite. PostgreSQL: attrs JSONB
);
INSERT INTO products VALUES
 (1, 'Phone',  '{"color":"black","memory":128,"tags":["new","5g"]}'),
 (2, 'Shirt',  '{"color":"blue","size":"M"}'),
 (3, 'Laptop', '{"color":"black","memory":512,"tags":["new"]}');
```

A shirt has a size and a phone has memory. With normal columns, the table would have 200 columns that are mostly NULL. This is the good case for JSON: **attributes that differ from row to row, and that you mostly show and rarely calculate with.**

## json or jsonb in PostgreSQL?
| | `json` | `jsonb` |
|---|---|---|
| Stored as | The exact text | A prepared binary form |
| Read one key | Parse the text each time | Jump to the key |
| Order of keys, double keys | Kept | Lost, the last double key wins |
| Index on the content | No | Yes (GIN) |

Take `jsonb`. Take `json` only if you must give back exactly the same text.

## Reading values
| Expression | Result for the phone | Type |
|---|---|---|
| `attrs -> 'tags'` | `["new","5g"]` | JSON |
| `attrs ->> 'color'` | `black` | Text |
| `attrs ->> 'size'` | NULL, the key is missing | |
| `attrs -> 'tags' ->> 0` | `new` | Text |

**The trap with types:** in PostgreSQL, `->>` always returns **text**. `attrs ->> 'memory' > '64'` compares letters, and `'128' > '64'` is false, because 1 comes before 6. Write `(attrs ->> 'memory')::int > 64`. Without the cast, `> 64` is an error in PostgreSQL. SQLite returns a number here, so `> 64` works there, and a test with SQLite does not find this error.

A list becomes rows with a function. In SQLite `json_each`, in PostgreSQL `jsonb_array_elements_text`:

```sql
SELECT p.name, j.value
FROM products p, json_each(p.attrs, '$.tags') j;
-- Phone new, Phone 5g, Laptop new. The shirt has no tags, so it disappears
```

## Three kinds of index
**1. On one key**, if you often search for this key. The plans are from SQLite:

```sql
EXPLAIN QUERY PLAN SELECT name FROM products WHERE attrs ->> 'color' = 'black';
-- SCAN products
CREATE INDEX ix_color ON products (attrs ->> 'color');
-- SEARCH products USING INDEX ix_color (<expr>=?)
```

In PostgreSQL, an expression in an index needs its own brackets: `((attrs ->> 'color'))`. The query must use **exactly** the same expression.

**2. A generated column.** The database calculates it from the JSON, and it looks like a normal column with a type:

```sql
ALTER TABLE products ADD COLUMN memory INT
  GENERATED ALWAYS AS (attrs ->> 'memory') VIRTUAL;
CREATE INDEX ix_memory ON products (memory);
-- WHERE memory >= 256:  SEARCH products USING INDEX ix_memory (memory>?)
```

(In PostgreSQL, write `((attrs ->> 'memory')::int) STORED`. Adding it rewrites the table. Version 18 also has virtual columns, but they cannot have an index.) In MySQL this is the usual way.

**3. GIN, for all keys at once.** A GIN index is like the index of a book: for each key and value, it has a list of rows. The picture shows the default **operator class**, the rule by which a document is cut into entries:

```tree
GIN index on attrs
  key color | rows 1, 2, 3
  value black | rows 1, 3
  value blue | row 2
  key memory | rows 1, 3
```

```sql
CREATE INDEX ix_attrs ON products USING gin (attrs);
SELECT name FROM products WHERE attrs @> '{"color": "black", "memory": 512}';
```

`@>` means "contains". The index finds the rows for each part and takes those that are in all lists. Three limits:

- It works for `@>`, but **not** for `attrs ->> 'color' = 'black'`. This is the most frequent reason for "my GIN index is not used".
- It cannot do "greater than" or sorting. For this, take way 1 or 2.
- Each write must change many entries, one for each key and value. So writes become slower.

There is a second operator class: `USING gin (attrs jsonb_path_ops)`. It stores a hash of the path together with the value, so it is usually smaller and faster for `@>`. But it cannot answer "does this key exist?". The default class can.

## What a change costs
```sql
UPDATE products SET attrs = json_set(attrs, '$.color', 'red') WHERE id = 2;
-- {"color":"red","size":"M"}      PostgreSQL: jsonb_set(attrs, '{color}', '"red"')
```

It looks like a small change, but PostgreSQL and SQLite write the **whole document** again. (MySQL can change some values in place with `JSON_SET`, if the new value is not longer.) A document of 200 KB with a counter inside costs 200 KB for each click, plus the same in the log. And the lock is on the row, so two requests that change different keys wait for each other. Keep counters and status in normal columns.

A second trap is in the application: read the document, change one key in memory, and write everything back. Two requests at the same time, and one change is lost. Change it in the database with one `UPDATE`, or check a version number.

## Column or JSON?
| Question | If yes |
|---|---|
| Is it in `WHERE`, `JOIN` or `ORDER BY` of important queries? | Column |
| Must it exist, or point to another table? | Column with `NOT NULL` or a foreign key |
| Does it change often on its own? | Column |
| Do all rows have it? | Column |
| Does it come from outside, and you only store it? | JSON |
| Is it different for each kind of row? | JSON |

A good mix is normal: ten columns for the things you know, and one `attrs` for the rest. If a key becomes important, move it to a column.

```real
Where: A marketplace for used machines. Tractors, drills and lathes have different data, so the team puts everything in one `jsonb` column, also the price and the seller.
Problem: The filter "price under 5,000" reads the whole table, and a few adverts have the price "on request" as text. The cast to a number stops the whole query with an error.
Fix: Make `price` a numeric column that can be NULL, and `seller_id` a foreign key. Fill them in batches, and keep only the technical data in JSON.
Problem: Each view of an advert increases a counter inside the document. The largest documents have 300 KB, the log grows by many gigabytes per day, and the replica falls behind.
Fix: Put the counter in its own small table, and collect the views in memory for some seconds before writing.
Problem: The team created a GIN index, but the search by brand still does a full scan. The query uses `attrs ->> 'brand' = 'Bosch'`.
Fix: Write `attrs @> '{"brand": "Bosch"}'`, which the GIN index supports, or create a normal index on this one expression.
```

@@lesson Partitioned tables in practice
Partitioning cuts one big table into smaller ones on the same server. You have seen the idea. This lesson is about using it: how the database skips parts, how old data disappears in milliseconds, and the rules that surprise people. The syntax is for PostgreSQL 18. How data is spread over several **machines** is in the topic Distributed Systems.

## Why? Three honest reasons
1. **Deleting old data.** `DELETE` of 100 million rows takes hours, fills the log and leaves dead rows, which the clean-up job vacuum must remove later. Dropping a partition removes some files.
2. **Maintenance in portions.** Vacuum and index builds work on one part at a time.
3. **Reading less**, if the queries contain the partition key.

"The table is big" is not a reason. A B+ tree finds a row in 1 billion rows with about four page reads. Partitioning does not make this faster.

## Build it
```sql
CREATE TABLE events (
  id         BIGINT GENERATED ALWAYS AS IDENTITY,
  created_at TIMESTAMPTZ NOT NULL,
  user_id    BIGINT NOT NULL,
  payload    JSONB,
  PRIMARY KEY (id, created_at)              -- must contain the partition key
) PARTITION BY RANGE (created_at);

CREATE TABLE events_2026_03 PARTITION OF events
  FOR VALUES FROM ('2026-03-01') TO ('2026-04-01');   -- the end is not included
CREATE TABLE events_2026_04 PARTITION OF events
  FOR VALUES FROM ('2026-04-01') TO ('2026-05-01');

CREATE INDEX ON events (user_id, created_at);          -- created on every partition
```

```tree
events | only a description, holds no rows
  events_2026_03 | a real table with its own indexes
  events_2026_04 | a real table with its own indexes
  events_default | optional: rows that fit nowhere
```

| Kind | For | Example |
|---|---|---|
| `RANGE` | Time | One part per month |
| `LIST` | A few fixed values | One part per country |
| `HASH` | Spreading evenly | 16 parts by `user_id` |

## How a query skips parts
```sql
EXPLAIN SELECT count(*) FROM events
WHERE created_at >= '2026-04-10' AND created_at < '2026-04-11';
```

The planner compares the condition with the limits of each part, and only `events_2026_04` is in the plan. This is called **pruning**. If the value is only known at run time, for example a parameter or `now()`, it happens later, and the plan shows `Subplans Removed: 11`.

It does not happen in these cases:

| Query | What happens |
|---|---|
| `WHERE user_id = 7` | Every part is searched, each with its own index: 60 parts, 60 searches |
| `WHERE date_trunc('month', created_at) = '2026-04-01'` | The function hides the column, all parts are read |
| `WHERE id = 991` | All parts, although `id` is in the primary key |

So choose the key by your **queries**, not only by the deletion. If the app always knows the date of an event, send it along: `WHERE id = 991 AND created_at = ...`.

## The life of a partition
```timeline
unit month
Partition March: 2-3 created empty; 3-4 receives rows; 4-15 only read; 15-16! detached and dropped
Partition April: 3-4 created empty; 4-5 receives rows; 5-16 only read
step 2 A job creates the partition for March one month ahead. It is still empty.
step 3 March begins, and new rows go into this partition. The job already creates the one for April.
step 4 April begins. New rows go to April, and from now on March is normally only read.
step 9 A query for one day in March opens only this partition. The others are skipped.
step 15 The data is old enough. March is taken out and dropped in a moment, without deleting row by row.
```

```sql
-- each month, some weeks ahead: create the next one
CREATE TABLE events_2026_05 PARTITION OF events
  FOR VALUES FROM ('2026-05-01') TO ('2026-06-01');

-- old data: take it out without blocking queries, archive it, drop it
ALTER TABLE events DETACH PARTITION events_2025_03 CONCURRENTLY;
DROP TABLE events_2025_03;
```

`CREATE TABLE ... PARTITION OF` needs an `ACCESS EXCLUSIVE` lock on the parent for a moment, so set a `lock_timeout`. On a very busy table, create a normal table first and connect it with `ATTACH PARTITION`, which needs a weaker lock.

**What if nobody creates the next part?** Then each insert fails at midnight on the first of the month: "no partition of relation "events" found for row". A `DEFAULT` partition catches such rows. But it has two traps. When you add the missing part later, PostgreSQL must read the whole default partition with a strong lock, to check that no row belongs to the new one. And `DETACH ... CONCURRENTLY` is not allowed while a default partition exists. Better: create parts three months ahead with a job (the extension `pg_partman` does this), and send an alert when fewer than two are left.

## Rules that surprise people
1. **A unique constraint must contain the partition key.** Each part has its own index, and nobody looks into the others. So "email is unique" is not possible in a table that is partitioned by date. Keep such a rule in a second, normal table.
2. **`CREATE INDEX CONCURRENTLY` does not work on the parent.** Create the index with `ON ONLY events`, build it `CONCURRENTLY` on each part, and connect them with `ALTER INDEX ... ATTACH PARTITION`.
3. **Statistics of the parent.** Autovacuum analyses the parts, but not the parent. Run `ANALYZE events` by a schedule, or joins over many parts get bad estimates.
4. **Changing the key moves the row.** An `UPDATE` of `created_at` to another month deletes the row in one part and inserts it in another.
5. **Not too many.** Each part costs planning time and memory in each connection. The manual says that a few thousand are fine if pruning leaves only a few. One part per customer is a mistake.

In **MySQL 8.4**, the rule about unique keys is the same, and partitioned InnoDB tables cannot have foreign keys at all, in neither direction.

## From a big table to a partitioned one
You cannot switch it on for an existing table. A way without a long stop:

1. In April, add a check to the old table: `CHECK (created_at < '2026-05-01') NOT VALID`, and validate it. Because of this check, attaching the table in step 3 does not need to read all rows.
2. Before May begins, rename the old table and create a partitioned parent with the old name, in one short transaction.
3. In the same transaction, attach the old table as **one** large part for "everything before May". New rows from May on go into new small parts.
4. The old part gets older and is dropped as a whole one day, or it is split later in peace.

The old primary key must also contain the partition key, so build the new unique index before, with `CONCURRENTLY`. Identity columns and foreign keys need extra steps, so practise everything on a copy first.

```real
Where: A service that stores the position of delivery vans: 30 million rows per day in PostgreSQL. Positions older than 90 days are not needed.
Problem: A job deletes old rows every night. It needs five hours, the replica is behind until the morning, and the table does not become smaller.
Fix: One partition per day and `DETACH ... CONCURRENTLY` plus `DROP` for the 91st day. The job needs less than a second, and no dead rows are left.
Problem: After the change, "show the last position of van 17" takes 80 ms and not 2 ms. The query has no date, so it searches 90 parts.
Fix: Add `AND created_at > now() - interval '1 day'`, and ask without a limit only if this finds nothing. Even better is a small table with only the newest position of each van.
Problem: On the first of a month, all inserts fail for 40 minutes. The job that creates partitions had been switched off three months before.
Fix: Create parts far ahead, and alert on "days until the last partition ends", not on the job.
```

@@lesson SQL from Python, Java and C: parameters, transactions, injection
Your SQL is a string in another language. This lesson follows it across the border: what is sent over the network, why a parameter cannot be an attack, and what each language needs so that connections and transactions are always closed.

## Text with values inside, or text and values apart?
```seq
App -> Database: Parse "SELECT id FROM users WHERE email = $1"
note: the structure of the query is now fixed
App -> Database: Bind $1 = "' OR '1'='1"
App -> Database: Execute
Database --> App: 0 rows
```

This is the extended protocol of PostgreSQL. The text is parsed **first**. The value comes later, in another message, and is only data. It is never read as SQL. Some drivers, such as psycopg2, put the value into the text themselves and escape it for you. For your code, the rule is the same: pass values separately. With the extended protocol, no character needs to be "escaped", and there is no trick that an attacker can use.

## Injection, step by step
The wrong way glues the input into the text. I ran this in SQLite, with two users in the table:

| Input in the email field | The finished SQL | Result |
|---|---|---|
| `asha@x.in` | `... WHERE email='asha@x.in'` | One user |
| `' OR '1'='1` | `... WHERE email='' OR '1'='1'` | **All** users |
| `x' UNION SELECT id, pw FROM users --` | `... WHERE email='x' UNION SELECT id, pw FROM users --'` | All **password hashes** |

Line 3 shows why it is so serious: the attacker is not limited to your table or your columns. The `--` turns the rest of your query into a comment. With a parameter, the same inputs return 0 rows.

**What a parameter cannot do:** it replaces a value, but not a table name, a column name or `ASC`/`DESC`. For a sort order that the user chooses, use a fixed list:

```python
SORTS = {"price": "price ASC, id", "newest": "created_at DESC, id"}
order = SORTS.get(user_choice, "id")            # never the text of the user
sql = f"SELECT id, name FROM products ORDER BY {order} LIMIT ?"
```

More places where it hides: `LIKE` (a parameter is safe, but `%` from the user still works as a wildcard), ORMs with "raw" functions, and values that you read from your own database and glue into the next query. Limit the damage too: the database user of the app should not be able to drop tables or read other schemas.

## One order, two inserts, one transaction
The same task in three languages: create an order and its items, and leave nothing behind if something fails.

```python
import sqlite3

def save_order(con, customer, products):
    with con:                                   # commit at the end, rollback on an exception
        order_id = con.execute(
            "INSERT INTO orders(customer_id) VALUES (?) RETURNING id", (customer,)
        ).fetchone()[0]
        con.executemany(
            "INSERT INTO order_items(order_id, product_id) VALUES (?, ?)",
            [(order_id, p) for p in products],
        )
    return order_id

con = sqlite3.connect(":memory:")
con.executescript("""
    CREATE TABLE orders(id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL);
    CREATE TABLE order_items(order_id INTEGER, product_id INTEGER NOT NULL);
""")
print(save_order(con, 7, [1, 3]))               # 1
try:
    save_order(con, 8, [2, None])               # NOT NULL fails for the second item
except sqlite3.IntegrityError as e:
    print(e)
print(con.execute("SELECT count(*) FROM orders").fetchone())       # (1,)  no half order
```

```java
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;
import javax.sql.DataSource;

public class ProductDao {
    private final DataSource pool;                      // for example HikariCP

    public ProductDao(DataSource pool) { this.pool = pool; }

    public void saveOrder(long customer, List<Long> products) throws SQLException {
        try (Connection con = pool.getConnection()) {   // close() gives it back to the pool
            con.setAutoCommit(false);                   // begins with the next statement
            try {
                long orderId;
                try (PreparedStatement ps = con.prepareStatement(
                        "INSERT INTO orders(customer_id) VALUES (?) RETURNING id")) {
                    ps.setLong(1, customer);
                    ps.setQueryTimeout(5);              // seconds
                    try (ResultSet rs = ps.executeQuery()) {
                        rs.next();
                        orderId = rs.getLong(1);
                    }
                }
                try (PreparedStatement ps = con.prepareStatement(
                        "INSERT INTO order_items(order_id, product_id) VALUES (?, ?)")) {
                    for (long p : products) {
                        ps.setLong(1, orderId);
                        ps.setLong(2, p);
                        ps.addBatch();
                    }
                    ps.executeBatch();                  // sends them together
                }
                con.commit();
            } catch (SQLException | RuntimeException e) {
                con.rollback();
                throw e;
            }
        }
    }
}
```

The C program is shorter and shows only the search with a parameter, and the memory rules:

```c
#include <sqlite3.h>
#include <stdio.h>

int main(void) {
    sqlite3 *db;
    sqlite3_stmt *st = NULL;
    const char *email = "' OR '1'='1";              /* what the attacker types */

    if (sqlite3_open(":memory:", &db) != SQLITE_OK) return 1;
    sqlite3_exec(db, "CREATE TABLE users(id INTEGER, email TEXT);"
                     "INSERT INTO users VALUES (1,'asha@x.in'), (2,'ravi@x.in');", 0, 0, 0);

    sqlite3_prepare_v2(db, "SELECT id FROM users WHERE email = ?1", -1, &st, NULL);
    sqlite3_bind_text(st, 1, email, -1, SQLITE_TRANSIENT);
    int rows = 0;
    while (sqlite3_step(st) == SQLITE_ROW) rows++;
    printf("rows: %d\n", rows);                     /* rows: 0 */

    sqlite3_finalize(st);
    sqlite3_close(db);
    return 0;
}
```

## What to know for each language
| | Python | Java | C and C++ |
|---|---|---|---|
| Placeholder | `?` in sqlite3, `%s` in psycopg | `?` | `?1` in SQLite, `$1` in libpq |
| Typical mistake | An f-string with `%s` next to it | A `+` inside `prepareStatement` | `sprintf` into a buffer: injection **and** overflow |
| Begin | By itself before the first write (sqlite3) or first statement (psycopg) | `setAutoCommit(false)` | You send `BEGIN` |
| Close | `with` | try-with-resources | `PQclear` for each result, in C++ with a `unique_ptr` |
| Several threads? | Do not share a connection, they would share **one transaction**. Use a pool | The same | The same. In libpq, two threads must not use it at the same time |

Three details that cost people a day:

- **`with sqlite3.connect(...)` does not close the connection.** It only ends the transaction. In psycopg 3, `with psycopg.connect(...)` commits **and** closes.
- **psycopg starts a transaction with the first `SELECT`.** A script that only reads and then waits for an hour is `idle in transaction`. It keeps a lock on the table, so an `ALTER TABLE` waits, and all later queries wait behind it. If it has written something, or uses repeatable read, vacuum cannot clean up either. Use `autocommit=True` for such scripts.
- **The Java driver of PostgreSQL prepares on the server from the 5th execution** (`prepareThreshold`). The server then counts by itself: it plans the first five executions of this prepared statement with the real values, and after that it may take one generic plan for all values. So a query can be fast about nine times and then become slow. More about this is in the topic Storage Engines, lesson "Running a query".

## A list of values
`WHERE id IN (?)` accepts one value, not a list. For PostgreSQL, send an array: `WHERE id = ANY(%s)` with a Python list. The text of the query is then the same for 3 and for 300 values, and the plan can be used again. In Java, use `con.createArrayOf("bigint", ids)`. In MySQL and SQLite, create as many `?` as there are values.

## Always set time limits
Without a limit, a stuck query holds its connection for ever, and soon the pool is empty.

```layers
HTTP request: 3 s | the user has gone after that
Wait for a connection from the pool: 1 s | fail fast
statement_timeout: 2 s | the database stops the query itself
lock_timeout: 500 ms | do not wait long behind another transaction
idle_in_transaction_session_timeout: 10 s | protects against a forgotten commit
```

A limit only in the app is not enough. The app stops waiting, but the database continues to work on the query. `statement_timeout` ends it in the database.

```real
Where: The customer portal of a gym chain, with a Python API and a Java job for invoices, on one PostgreSQL server.
Problem: The search field for courses sorts by a column name from the URL. A security test sends `sort=(SELECT ...)` and can read the table of employees character by character, only from the order of the results.
Fix: A fixed list of allowed sort orders. And a separate database user for the portal, who can read only the tables that it needs.
Problem: The API hangs each Monday at 9:00. The pool has 10 connections, and all of them wait for a lock which a report script has held since the weekend.
Fix: Set `idle_in_transaction_session_timeout` for scripts and `lock_timeout` for the API. Then the script loses its connection, and not the customers.
Story: In May 2023, the group CL0P used an unknown SQL injection in the file transfer product MOVEit Transfer (CVE-2023-34362) to install a web shell and steal data. | https://www.cisa.gov/news-events/cybersecurity-advisories/aa23-158a
```

@@quiz
? A LEFT JOIN query has WHERE o.status = 'paid' on the right table. What happens?
- Unmatched left rows are kept with NULLs
+ It behaves like an INNER JOIN
- It raises an error
- It returns a cross join
! Unmatched rows have NULL status, which fails the condition. Move it into ON.
? Salaries are 100, 100, 90. What does RANK() give the row with 90?
- 1
- 2
+ 3
- NULL
! RANK leaves a gap after ties. DENSE_RANK would give 2.
? With an index on (a, b, c), which condition can seek on two index columns?
- b = 1 AND c = 2
+ a = 1 AND b = 2
- a = 1 AND c = 2
- c = 2
! Leftmost prefix: a then b. With a and c only, the seek uses a, and c can only be filtered.
? Why can NOT IN (subquery) return no rows unexpectedly?
- It is limited to 1,000 values
- The subquery is sorted
+ The subquery returned a NULL
- It needs an index
! Comparing with NULL gives unknown, so the condition is never true. NOT EXISTS avoids this.
? What is the default isolation level in PostgreSQL?
- Read uncommitted
+ Read committed
- Repeatable read
- Serializable
! MySQL InnoDB defaults to repeatable read.
? Which condition can use a normal index on created_at?
- YEAR(created_at) = 2026
- CAST(created_at AS CHAR) LIKE '2026%'
+ created_at >= '2026-01-01' AND created_at < '2027-01-01'
- created_at + 0 > 2026
! Wrapping the column in a function hides it from the index. A plain range works.
? What is the safest simple way to avoid overselling the last item?
- Read the stock, check it in code, then update
+ UPDATE ... SET stock = stock - 1 WHERE id = ? AND stock > 0, then check affected rows
- Add an index on stock
- Read from a replica
! The check and change happen in one atomic statement.
? Which shard key is worst for an order system with heavy writes?
- user_id
- A hash of order_id
+ created_at
- tenant_id with many similar tenants
! All new rows share the latest time range, so one shard takes every write.
? What is a covering index?
- One that covers every table
- An index on the primary key
+ One that holds all columns the query needs
- An index stored in memory
! The query is answered from the index alone, with no table lookup.
? How do you filter on ROW_NUMBER()?
- In WHERE directly
- In HAVING
+ In an outer query around a CTE or subquery
- In the ON clause
! Window functions are evaluated after WHERE, GROUP BY and HAVING.
? A user updates a profile and then sees the old value. The app reads from replicas. Why?
- A dirty read
- A deadlock
+ Replication lag
- A phantom read
! The replica has not applied the write yet. Read from the primary for that user for a short time.
? Why is OFFSET 100000 slow?
- It locks the table
- It disables all indexes
+ The database reads and discards the skipped rows
- It needs a full table copy
! Keyset pagination starts directly at the last seen key.
? Table A has the values 1, 1, 2 and table B has 1, 1, 3. How many rows does an INNER JOIN on the value return?
- 1
- 2
+ 4
- 9
! Each 1 in A matches both 1s in B, so 2 x 2 = 4. The 2 and the 3 have no match.
? Which statement is true about UNIQUE and PRIMARY KEY?
- A table can have many primary keys
+ A table can have many unique constraints
- A primary key allows one NULL
- A unique constraint cannot cover two columns
! There is at most one primary key, and it is never NULL. Unique constraints can be many and can be composite.
? In orders(order_id, product_id, product_name, qty) with the key (order_id, product_id), which normal form is broken first?
- 1NF
+ 2NF
- 3NF
- None of them
! product_name depends on product_id only, which is a part of the key. That is a partial dependency.
? The orders table has two paid orders for customer 1 and one for customer 2. How many rows does SELECT customer_id ... WHERE status = 'paid' UNION the same query return?
- 6
- 3
+ 2
- 1
! UNION removes all duplicates, including those inside one input. UNION ALL would return 6.
? What do you need so that a tie in the sort column does not make two rows share one running total?
+ A ROWS frame or a unique tie-breaker in ORDER BY
- A GROUP BY on the same column
- DENSE_RANK instead of SUM
- A HAVING clause after the window
! The default frame is RANGE, which adds all rows with the same sort value together.
? In the island method for daily logins, which value stays the same during a streak?
- The date plus the row number
- The difference from LAG
- The count of logins per day
+ The date minus the row number
! Both grow by one each day, so the difference is constant until a day is missing.
? Which COUNT gives 0 for a customer with no orders, after customers LEFT JOIN orders o?
- COUNT(*)
+ COUNT(o.id)
- COUNT(1)
- COUNT(customers.id)
! The customer still has one joined row, and o.id is NULL in it. The other three count that row.
? In a PostgreSQL plan, a step shows actual time=0.002..0.002 rows=1 loops=50000. About how long did it take in total?
- 0.002 ms
- 2 ms
+ 100 ms
- 50 seconds
! Times are averages per loop, so 0.002 ms x 50,000 = 100 ms.
? What does it mean when EXPLAIN ANALYZE shows rows=20 estimated and rows=90000 actual?
+ The planner had wrong statistics or assumptions
- The query returned duplicate rows
- The index is damaged and must be rebuilt
- The result was cut by a LIMIT
! A large difference often leads to a bad plan. Run ANALYZE first, and then look at the conditions.
? Two doctors each check that two are on call, then each removes only themselves. What is this problem called?
- Dirty read
- Phantom read
- Lost update
+ Write skew
! They change different rows based on the same old snapshot. Serializable isolation or explicit locks prevent it.
? In PostgreSQL repeatable read, you update a row that another transaction changed and committed after your snapshot. What happens?
- Your update overwrites it silently
+ Your transaction fails and must be retried
- Your update changes zero rows
- The other transaction is rolled back
! The error is "could not serialize access due to concurrent update". In read committed, the update would continue on the new row version.
? Why can a B+ tree index serve a range query well?
- Every range is stored in the root page
- It hashes the start and the end value
+ Its leaf pages are sorted and linked
- It keeps one leaf page for each row
! The database finds the first key and then follows the links from leaf to leaf.
? Which filter is right for all rows of March 2026 in a timestamp column?
- BETWEEN '2026-03-01' AND '2026-03-31'
- >= '2026-03-01' AND <= '2026-03-31'
- > '2026-03-01' AND < '2026-04-01'
+ >= '2026-03-01' AND < '2026-04-01'
! The first two lose nearly all of 31 March. The third loses the exact first moment of the month.
? You delete a parent row whose foreign key uses the default rule and has child rows. What happens?
- The children are deleted as well
- The children get NULL in the key
+ The delete is rejected with an error
- The children keep pointing to nothing
! NO ACTION is the default. You must ask for CASCADE or SET NULL. SQLite enforces this only when foreign keys are switched on.
? In a shop schema, why does order_items have its own unit_price column?
- To avoid a foreign key to the variants
+ Because the price at the time of purchase must not change
- Because SQL cannot join prices in reports
- To make the primary key unique
! It is a different fact from today's price. Without the copy, old orders would change with every price update.
? A client sends the same order twice after a timeout. Which design stops a second order?
- A higher isolation level
- An index on created_at
- A transaction around the insert
+ A unique request id stored with the order
! The second insert violates the unique constraint, and the app returns the first result. A transaction does not recognise a repeat.
? follows has the primary key (follower_id, followee_id). Which question needs a second index?
+ Who follows user 5?
- Whom does user 5 follow?
- Does user 5 follow user 9?
- How many people does user 5 follow?
! The question filters only on followee_id, which is the second column of the key. An index on (followee_id, follower_id) answers it.
? How do you normally start the data model in Cassandra?
- With the normalised tables
- With the foreign keys between them
+ With the queries that the app will run
- With the number of columns per row
! The partition key must be in the query, so each important query gets a fitting table. Copies of data are normal.
? A SQLite plan says SCAN sales USING COVERING INDEX ix_time. What does it mean?
- The index finds the matching rows directly
+ All entries of the index are read, one by one
- The index is ignored and the table is read
- The index is damaged and gets repaired
! SCAN means everything is read, here from the index. SEARCH would mean a jump to the matching range.
? An index on (status) finds 4,000 rows, which are then sorted to return the newest 10. What removes the sort?
- A second index on (created_at)
- A larger LIMIT
- A unique constraint on status
+ One index on (status, created_at)
! Inside one status, the entries are already sorted by time, so the database reads ten and stops.
? An app gets 200 requests per second, and each holds a connection for 0.1 seconds. How many connections are busy on average?
- 2
+ 20
- 200
- 2,000
! 200 x 0.1 = 20. A shorter holding time reduces the need for connections directly.
? A quick ALTER TABLE in PostgreSQL waits for a long SELECT on the same table. What happens to new SELECT queries on it?
- They run normally beside the waiting ALTER
- They fail with a deadlock error
+ They wait behind the ALTER in the lock queue
- They read the new version of the table
! The waiting ALTER asks for the strongest lock, and later requests queue behind it. A lock_timeout limits the damage.
? A table has 10,000 rows on 345 pages. What does PostgreSQL calculate for a full scan without WHERE, with default settings?
- 345
+ 445
- 10,345
- 1,480
! 345 pages x 1.0 + 10,000 rows x 0.01 = 445. A WHERE with one comparison adds 10,000 x 0.0025 = 25.
? The planner expects far too few rows for city = 'Pune' AND state = 'Maharashtra'. Why?
- It ignores the second condition
- Text columns have no statistics
+ It multiplies both shares, as if the columns were independent
- It has read the table in the wrong order
! CREATE STATISTICS on both columns, followed by ANALYZE, tells the planner about the connection.
? What does LAST_VALUE(x) OVER (PARTITION BY g ORDER BY d) return when all d are different?
+ The value of the current row
- The last value of the partition
- The value of the next row
- An error, because the frame is missing
! The default frame ends at the current row. Write ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING.
? You need the sum of the last 7 days, and some days have no row. Which frame is right?
- ROWS 6 PRECEDING
- GROUPS 6 PRECEDING
- ROWS UNBOUNDED PRECEDING
+ RANGE with an interval of 6 days
! ROWS and GROUPS count rows or groups, so a missing day makes them reach too far back. RANGE looks at the date.
? INSERT ... ON CONFLICT DO NOTHING RETURNING id returns no row. What happened?
- The insert failed, and the transaction is broken
+ The row already existed, so nothing was inserted
- The table has no sequence
- Another transaction holds a lock
! RETURNING shows only rows that were inserted or updated. Read the existing id with a SELECT.
? An upsert runs 1,000 times per second and nearly always updates. What can run out?
- The number of rows in the unique index
- The connections of the pool
+ The numbers of an integer sequence
- The names for prepared statements
! The next number is taken before the conflict is seen. 2.1 billion numbers last about 25 days. Use bigint.
? A jsonb column has a GIN index. Which condition can use it?
+ attrs @> '{"color": "black"}'
- attrs ->> 'color' = 'black'
- (attrs ->> 'memory')::int > 64
- attrs ->> 'color' LIKE 'bl%'
! GIN supports containment. The other conditions need an index on this expression or a generated column.
? A table is partitioned by month on created_at. What does WHERE user_id = 7 do?
- It fails, because the key is missing
- It reads only the newest partition
- It reads the parent table, which has all rows
+ It searches every partition
! Pruning needs a condition on the partition key. With 60 parts, there are 60 index searches.
? Why does a bound parameter stop SQL injection?
- The driver removes quotes from the value
+ The query is parsed before the value arrives, so the value is only data
- The database checks the value for SQL words
- The value is encrypted on the way
! In the extended protocol, Parse sends the text and Bind sends the values. No escaping is needed.
? A user can choose the sort column. How do you build ORDER BY safely?
- Bind the column name as a parameter
- Put the name in quotes
+ Look the choice up in a fixed list of allowed columns
- Limit the length of the input
! A parameter is always a value. ORDER BY ? would sort by a constant and not by a column.
? You set a big table's column to NOT NULL in PostgreSQL. How do you avoid a long strong lock?
+ Add a CHECK as NOT VALID, validate it, then set NOT NULL
- Set it at night, there is no other way
- Create an index on the column first
- Lock the table by hand before
! VALIDATE CONSTRAINT reads the table with a weak lock. SET NOT NULL then sees the valid check and does not read the table again.
? In pg_stat_activity, the first session of a lock chain is "idle in transaction". What does this mean?
- It runs a slow query
- It waits for another session
- The connection was closed
+ Its application has started a transaction and is doing nothing in the database
! It keeps its locks until COMMIT or ROLLBACK. Repair the code, and set idle_in_transaction_session_timeout.
@@qa
? {2-3*} How would you optimise a slow query?
! Get the exact query and run EXPLAIN ANALYZE. Compare estimated and actual rows, and look for large scans, sorts and bad join order. Then fix the cause: add or change an index, rewrite the condition so the index works, fetch fewer columns or rows, or remove an N+1. Measure again with production-like data, and consider the write cost of the new index.
? {0-1*} Find the second highest salary.
! `SELECT MAX(salary) FROM employees WHERE salary < (SELECT MAX(salary) FROM employees)`. For the general Nth case, use DENSE_RANK in a CTE and filter on the rank. Mention ties and what to return when there is no such row.
? {0-1*} What is the difference between WHERE and HAVING?
! WHERE filters rows before grouping. HAVING filters groups afterwards and can use aggregates. Filter in WHERE when possible, so fewer rows are grouped.
? {0-1*} DELETE, TRUNCATE and DROP: what is the difference?
! DELETE removes chosen rows, is logged per row and fires row triggers. TRUNCATE empties the whole table quickly. DROP removes the table itself. Rollback differs: PostgreSQL can roll back TRUNCATE, while MySQL commits it implicitly.
? {2-3} Optimistic or pessimistic locking?
! Optimistic uses a version check at write time and retries on conflict, which is good when conflicts are rare or the user spends time editing. Pessimistic locks the row first, which suits short transactions with frequent conflicts, but reduces concurrency and can deadlock.
? {2-3} How do you add a column to a table with 500 million rows without downtime?
! Check how your database version handles it, because many add a nullable column instantly. Use expand and contract: add it nullable, deploy code that writes it, backfill in small batches, validate, then add the constraint in a way that avoids a long lock. Set a lock timeout and watch replication lag.
? {1-2*} When would you denormalise?
! When a measured read path is too slow or needs too many joins, and the data changes rarely compared to reads. Define one source of truth and an update method: same transaction, events, or a scheduled rebuild.
? {0-1*} What are DDL, DML, DCL and TCL?
! They are groups of SQL statements.

- **DDL** defines structure: CREATE, ALTER, DROP, TRUNCATE.
- **DML** changes rows: INSERT, UPDATE, DELETE. SELECT is sometimes counted here and sometimes called DQL.
- **DCL** controls access: GRANT and REVOKE.
- **TCL** controls transactions: COMMIT, ROLLBACK and SAVEPOINT.

One practical difference is transactions. In MySQL and Oracle, a DDL statement commits the current transaction automatically, so it cannot be rolled back. In PostgreSQL, most DDL can be rolled back, which makes schema migrations safer: if one step fails, all of them are undone.
? {0-1*} What is the difference between a primary key, a unique key and a candidate key?
! A candidate key is any minimal set of columns that identifies a row. In a user table, `id` and `email` can both be candidates. The primary key is the one I choose. It is unique, never NULL, and there is only one per table. The others should get a UNIQUE constraint.

A table can have many unique constraints, and they allow NULL. PostgreSQL and MySQL allow many NULLs, and SQL Server allows one. In MySQL InnoDB, the primary key also decides the physical order of the table, so a short, growing key is a good choice there.
? {0-1*} What is a foreign key, and what do ON DELETE CASCADE, SET NULL and RESTRICT do?
! A foreign key is a column whose value must exist as a key in another table, or be NULL. The database rejects an order for a customer who does not exist. This is called **referential integrity**.

When somebody deletes the parent row:

- RESTRICT or NO ACTION: the delete fails while child rows exist. NO ACTION is the default.
- CASCADE: child rows are deleted too. Good for order lines.
- SET NULL: the child stays and its key becomes NULL. Good for an optional link, such as the assigned employee.

I am careful with CASCADE, because one delete can remove many rows in several tables. I also index the foreign key column. PostgreSQL does not do that automatically.
? {0-1*} What is the difference between CHAR and VARCHAR?
! `CHAR(n)` has a fixed length. Shorter values are filled with spaces. `VARCHAR(n)` stores only the characters used, plus a small length value, up to the limit n.

I use VARCHAR for names, emails and most text. CHAR fits codes that always have the same length, such as a two letter country code. The speed difference is small in modern databases. In PostgreSQL there is no speed advantage for CHAR, and TEXT performs like VARCHAR. Spaces at the end can also surprise you, because CHAR comparisons usually ignore them.
? {0-1*} What is the difference between UNION and UNION ALL?
! Both put the rows of two queries into one result. The queries need the same number of columns with compatible types. `UNION` removes duplicate rows, so the database must sort or hash the result. `UNION ALL` keeps everything and is faster.

I use UNION ALL by default when I know the parts cannot overlap, for example orders from 2025 and orders from 2026. UNION can even be a bug: if I combine payments from two tables and two rows are equal, one disappears and the total is too low. `ORDER BY` comes once, at the end, and sorts the whole result.
? {0-1*} What is a self join? Find employees who earn more than their manager.
! A self join joins a table to itself, with two aliases. It is used when rows refer to other rows of the same table, as an employee refers to a manager.

```sql
SELECT e.name, e.salary, m.name AS manager, m.salary AS manager_salary
FROM employees e
JOIN employees m ON m.id = e.manager_id
WHERE e.salary > m.salary;
```

I read it as: `e` is the employee and `m` is the manager. The inner join removes people without a manager, which is right here. If I want a list of everybody with their manager's name, I use a LEFT JOIN so that the top person is not lost.
? {0-1*} Find customers who have never placed an order.
! ```sql
SELECT c.id, c.name
FROM customers c
WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id);
```

The other common form is `LEFT JOIN orders o ON o.customer_id = c.id WHERE o.id IS NULL`. Both give the same result, and modern databases often use the same plan for both.

I avoid `NOT IN (SELECT customer_id FROM orders)`. If one order has a NULL customer, the query returns no rows at all. An index on `orders.customer_id` makes all versions fast. If the question means "no order in the last 30 days", the date condition must go inside the subquery, or into the ON part of the join.
? {0-1*} What is the difference between COUNT(*), COUNT(1), COUNT(column) and COUNT(DISTINCT column)?
! `COUNT(*)` counts rows. `COUNT(1)` does the same, and in the common databases it is not faster. `COUNT(column)` counts rows where the column is not NULL. `COUNT(DISTINCT column)` counts different values, without NULL.

Example: 8 employees, one without a manager, and three different managers. The results are 8, 8, 7 and 3.

Two related traps: on an empty set, COUNT returns 0, but `SUM` and `AVG` return NULL, so I write `COALESCE(SUM(x), 0)`. And `AVG(column)` ignores NULLs, which gives a different result from counting them as zero.
? {0-1*} What does COALESCE do? How do you work with NULL?
! `COALESCE(a, b, c)` returns the first value that is not NULL. I use it for default values: `COALESCE(phone, 'not given')`. `NULLIF(a, b)` does the opposite: it returns NULL if both are equal. It is useful against division by zero: `total / NULLIF(count, 0)`.

NULL means unknown, so `= NULL` is never true. I use `IS NULL`. In most databases, text joined with NULL using `||` gives NULL, though Oracle treats NULL as empty text there.

I do not put COALESCE around an indexed column in WHERE, because then a normal index cannot be used.
? {0-1*} What do the ACID properties mean? Use a bank transfer as the example.
! I move 100 from account A to account B, which are two updates in one transaction.

- **Atomicity**: both updates happen or neither does. If the server fails after the first, it is undone.
- **Consistency**: the rules still hold afterwards, for example `balance >= 0`. The database checks constraints, and my code must be correct as well.
- **Isolation**: another transaction does not see the money missing from A and not yet in B.
- **Durability**: after COMMIT returns, the result survives a crash, because the change is first written to a log on disk.

A follow-up is often "who guarantees consistency?" It is shared: the database enforces only the rules that I declare.
? {0-1*} What is a view? How is a materialised view different?
! A view is a saved query with a name. It stores no rows, so every read runs the query on current data. I use it to hide a complicated join, or to show a user only some columns.

```sql
CREATE VIEW order_totals AS
SELECT o.id, o.status, SUM(i.quantity * i.unit_price) AS total
FROM orders o JOIN order_items i ON i.order_id = o.id
GROUP BY o.id, o.status;
```

A **materialised view** stores the result on disk. Reading is quick, but the data is as old as the last refresh. In PostgreSQL, I run `REFRESH MATERIALIZED VIEW`, and `CONCURRENTLY` keeps it readable during the refresh if there is a unique index. MySQL has no built-in materialised view. A normal view does not make a slow query faster.
? {0-1} Table A has 1, 1, 2, NULL and table B has 1, 1, 3, NULL. How many rows does each join give?
! I count the matches first. Each of the two 1s in A matches both 1s in B, so there are 4 pairs. 2 and 3 have no partner. NULL does not equal NULL, so the NULL rows do not match either.

| Join | Rows | Why |
|---|---|---|
| INNER | 4 | the pairs |
| LEFT | 6 | 4 + the 2 and the NULL of A |
| RIGHT | 6 | 4 + the 3 and the NULL of B |
| FULL | 8 | 4 + 2 + 2 |
| CROSS | 16 | 4 x 4 |

The lesson is that duplicate join keys multiply rows. If a result has more rows than I expect, I check first whether the key is unique on one side.
? {1-2*} Delete duplicate rows but keep one of each.
! First I define "duplicate", for example the same email, and which row to keep, for example the lowest id. Then I look at the rows before I delete them.

```sql
DELETE FROM users
WHERE id NOT IN (SELECT MIN(id) FROM users GROUP BY email);
```

If the rule is "keep the newest", I use ROW_NUMBER:

```sql
WITH r AS (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY email
                                ORDER BY created_at DESC, id DESC) AS rn
  FROM users
)
DELETE FROM users WHERE id IN (SELECT id FROM r WHERE rn > 1);
```

I run it in a transaction, check the row count, and handle foreign keys that point to the deleted rows. On a big table I delete in batches. Finally I add a unique constraint, otherwise the duplicates return.
? {1-2*} When do you use ROW_NUMBER, RANK and DENSE_RANK?
! They differ only for ties. For salaries 90, 90, 80, ROW_NUMBER gives 1, 2, 3. RANK gives 1, 1, 3 and leaves a gap. DENSE_RANK gives 1, 1, 2.

- ROW_NUMBER: I want exactly one row per group, such as the latest order for each customer, or to remove duplicates.
- RANK: a competition table, where two winners mean that nobody is second.
- DENSE_RANK: the Nth highest value.

With ROW_NUMBER, I add a unique column to ORDER BY. Otherwise the database may choose either of the tied rows, and the result can change between runs. All of them must be filtered in an outer query, not in the same WHERE.
? {1-2*} Get the top three earners in each department.
! ```sql
WITH ranked AS (
  SELECT name, department, salary,
         DENSE_RANK() OVER (PARTITION BY department ORDER BY salary DESC) AS r
  FROM employees
)
SELECT department, name, salary
FROM ranked
WHERE r <= 3
ORDER BY department, salary DESC;
```

`PARTITION BY` starts the ranking again for each department. I ask what "top three" means. DENSE_RANK returns everybody with one of the three highest **salaries**, so it can return more than three people. ROW_NUMBER returns at most three **people**, but cuts ties.

Without window functions, I would use a correlated subquery that counts the higher distinct salaries in the same department. That is slower on large tables.
? {1-2*} What is a correlated subquery, and what is its problem?
! It is a subquery that uses a column of the outer query, so logically it runs again for each outer row.

```sql
SELECT name, salary FROM employees e
WHERE salary > (SELECT AVG(salary) FROM employees x
                WHERE x.department = e.department);
```

The problem is speed: 100,000 outer rows can mean 100,000 runs of the inner query. An index on the correlated column helps. I can also rewrite it with a join to a grouped subquery, or with `AVG(salary) OVER (PARTITION BY department)`.

It is not always bad. `EXISTS` with a correlated condition stops at the first match, and the optimiser often turns it into an efficient semi-join. I check the plan instead of guessing.
? {1-2*} What is the difference between IN and EXISTS? Which is faster?
! `IN` compares a value with a list or with the result of a subquery. `EXISTS` only asks whether at least one row matches, so the selected columns do not matter and `SELECT 1` is fine.

The old rule "EXISTS is faster for large subqueries" is not reliable now. PostgreSQL and current MySQL versions often give both the same semi-join plan. I choose by meaning, and then measure.

The real difference is the negative form. `NOT IN` returns no rows if the subquery contains a NULL. `NOT EXISTS` has no such problem. A normal JOIN is also different: it returns the outer row several times if there are several matches.
? {1-2*} What is the difference between a clustered and a non-clustered index?
! A clustered index decides how the table rows themselves are stored: the leaf pages contain the full rows, sorted by the key. So there can be only one. A non-clustered, or secondary, index is a separate structure that holds its own keys and a pointer to the row.

In MySQL InnoDB, the primary key is the clustered index, and each secondary index stores the primary key value. A lookup by email first finds the id and then searches the primary key tree. So a long primary key makes every secondary index larger. PostgreSQL has no permanent clustered index: rows are in a heap. In SQL Server, the primary key is clustered by default, but I can change that.
? {1-2*} How does a composite index work, and how do you choose the column order?
! It sorts by the first column, then by the second inside equal values of the first, like a phone book sorted by last name and then first name. So an index on `(customer_id, created_at)` helps with `customer_id = 5`, and with `customer_id = 5 ORDER BY created_at`. It does not help much with `created_at` alone.

I put columns with `=` first, and then one range or sort column. Columns after the first range cannot narrow the search. An index on `(a, b)` makes a separate index on `(a)` mostly unnecessary.

Some databases can skip over the first column when it has few different values, for example Oracle, PostgreSQL 18 and, in some cases, MySQL. I do not design for that. I look at the most important queries.
? {1-2*} There is an index on the column. Why does the database not use it?
! Usual reasons:

1. The query hides the column: `LOWER(email) = ...` or `price * 2 > 100`. I rewrite it or create an index on the expression.
2. `LIKE '%text'` has no fixed start.
3. The types differ, for example a text column compared with a number in MySQL.
4. The column is not the first in a composite index.
5. Too many rows match. If 60% of rows are 'active', a full scan is cheaper than many jumps.
6. The table is small, so one or two page reads are enough.
7. Statistics are old, so the estimate is wrong.

The database is often right. I compare the two plans with `EXPLAIN ANALYZE` before I try to force anything.
? {1-2*} Write a running total. Why do two rows sometimes show the same total?
! ```sql
SELECT id, paid_on, amount,
       SUM(amount) OVER (ORDER BY paid_on, id
                         ROWS UNBOUNDED PRECEDING) AS running_total
FROM payments;
```

If I write only `SUM(amount) OVER (ORDER BY paid_on)`, the default frame is RANGE. It includes all rows with the same date, so two payments on one day both show the total at the end of that day. With `ROWS` and a unique order, each row adds only itself.

For a running total per customer, I add `PARTITION BY customer_id`. For a moving average of seven rows, the frame is `ROWS BETWEEN 6 PRECEDING AND CURRENT ROW`. Seven rows are seven days only if there is one row per day.
? {1-2*} What is the difference between a CTE, a subquery, a temporary table and a view?
! | Tool | Lives for | Good for |
|---|---|---|
| Subquery | Part of one query | A small step |
| CTE (`WITH`) | One statement | Readable steps, recursion |
| Temporary table | Session or transaction | Large results used many times; it can be indexed |
| View | Until dropped | A query shared by many users |

A CTE is mainly for readability. It is not a cache in every database. PostgreSQL since version 12 usually merges a CTE that is used once into the main query. If it is used several times, it is calculated once. `MATERIALIZED` or `NOT MATERIALIZED` lets me choose. When a report uses the same heavy result in five queries, I use a temporary table with an index.
? {1-2*} What is SQL injection, and how do you prevent it?
! The application builds SQL by joining text with user input, so the input becomes part of the command. With `"SELECT * FROM users WHERE email = '" + email + "'"`, the input `' OR '1'='1` returns every user.

The fix is **parameterised queries**. The SQL text and the values travel separately, so a value is never read as SQL:

```python
cur.execute("SELECT id FROM users WHERE email = %s", (email,))
```

Parameters cannot replace table or column names. For a dynamic `ORDER BY`, I check the name against a fixed list. ORMs are safe until somebody uses raw SQL with string formatting. I also give the application user only the rights it needs, so a mistake does less damage. Escaping by hand is not a reliable fix.
? {1-2*} What is a trigger? When would you use one?
! A trigger is code that the database runs automatically before or after an INSERT, UPDATE or DELETE. A good example is an audit log. This one is SQLite syntax:

```sql
CREATE TRIGGER log_salary AFTER UPDATE OF salary ON employees
FOR EACH ROW WHEN OLD.salary IS NOT NEW.salary
BEGIN
  INSERT INTO salary_log VALUES (OLD.id, OLD.salary, NEW.salary);
END;
```

`OLD` and `NEW` are the row before and after. I use `IS NOT` instead of `<>`, because `<>` with a NULL is unknown and a change from or to NULL would not be logged. PostgreSQL writes it as `IS DISTINCT FROM`. The advantage is that nobody can forget it, not even a manual script. The disadvantages: the logic is hidden, it slows down writes, it is hard to test, and one trigger can start another. So I use triggers for auditing, and keep business rules in the application or in constraints.
? {1-2*} What is a stored procedure, and how is it different from a function?
! A stored procedure is code saved in the database and started with `CALL`. A function returns a value and is used inside a query, such as `SELECT tax(price)`. In PostgreSQL, a procedure can also commit inside its body, and a function cannot.

Advantages: one call instead of many network trips, and an application can get the right to run the procedure without direct access to the tables. Disadvantages: the code is tied to one database product, it is harder to version, test and debug, and the logic runs on the server that is hardest to scale.

I use them for heavy work close to the data, such as a nightly batch job. "Always faster" is not correct: a slow query stays slow inside a procedure.
? {1-2*} What is an upsert, and why not check with SELECT first?
! An upsert inserts a row, or updates it if the key already exists.

```sql
-- PostgreSQL and SQLite
INSERT INTO stock (product_id, qty) VALUES (1, 3)
ON CONFLICT (product_id) DO UPDATE SET qty = stock.qty + excluded.qty;
```

MySQL uses `ON DUPLICATE KEY UPDATE`, with a row alias for the new values, because the older `VALUES(col)` form is deprecated since 8.0.20. Oracle, SQL Server and PostgreSQL since version 15 have `MERGE`.

A SELECT followed by an INSERT has a race. Two requests both see "no row" and both insert. One then fails, or, without a unique constraint, I get a duplicate. The upsert is one statement and relies on a **unique index**, which it needs. In the update part, `excluded` means the row that I tried to insert.
? {1-2*} What is the difference between OLTP and OLAP?
! OLTP is the daily work of an application: many short transactions that read or change a few rows, such as placing an order. The schema is normalised, response time is in milliseconds, and row storage fits well. PostgreSQL and MySQL are examples.

OLAP is analysis: a few heavy queries that read millions of rows but only some columns, such as revenue per region for three years. The schema is often a **star schema**, with one fact table and several dimension tables. Column storage fits well. BigQuery, Snowflake and ClickHouse are examples.

I do not run heavy reports on the main production database. I copy the data to a replica or a warehouse, on a schedule or through a change stream.
? {1-2*} Explain the isolation levels and the problems each one allows.
! From weak to strong, in the SQL standard:

- **Read uncommitted** allows dirty reads: I see data that may be rolled back.
- **Read committed** sees only committed data, but the same row can change between two reads.
- **Repeatable read** keeps rows stable, but the standard still allows phantoms, which are new rows in a range.
- **Serializable** gives a result as if transactions ran one after another.

Products differ. PostgreSQL's default is read committed, and its repeatable read also prevents phantoms. MySQL InnoDB's default is repeatable read. Stronger levels cause more waiting or more errors, so the application needs a retry. I normally stay with the default and protect critical changes with an atomic update or a row lock.
? {2-3*} What is a deadlock? How do you find and prevent it?
! Two transactions each hold a lock that the other one needs. A locked row 1 and wants row 2. B locked row 2 and wants row 1. Neither can continue. The database detects the circle, cancels one with an error, and the other finishes. Blocking is different: it is a one-way wait and ends when the first transaction commits.

To find the cause, I read the PostgreSQL server log, or `SHOW ENGINE INNODB STATUS` in MySQL. They show the statements involved.

To prevent it:

1. Lock rows in the same order everywhere, for example by id.
2. Keep transactions short, without remote calls inside.
3. Add indexes, so that an UPDATE does not lock more rows than needed (important in InnoDB).
4. Retry the whole transaction on a deadlock error, because rare ones can still happen.
? {2-3*} How is a B-tree index built, and why does it make a query faster?
! Databases normally use a B+ tree. The root and internal pages contain keys and pointers. The leaf pages contain all keys in sorted order, with a pointer to the row, and they are linked to each other.

A lookup starts at the root and follows one pointer per level. One page can hold hundreds of keys, so three or four levels are enough for millions of rows. That is three or four page reads instead of a full scan. For a range, the database finds the first key and walks along the leaves, so sorting can also be free.

The price is paid on writes. Each insert must update every index, and a full page has to split. Random keys, such as UUID version 4, cause more splits than growing keys.
? {2-3*} Find the longest streak of consecutive login days for each user.
! I use "gaps and islands". I keep one row per user and day, and number the days. In a streak, date minus row number is constant, so I group by it. This is the PostgreSQL version:

```sql
WITH days AS (
  SELECT DISTINCT user_id, login_at::date AS day FROM logins
),
tagged AS (
  SELECT user_id, day,
         day - (ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY day))::int AS grp
  FROM days
),
streaks AS (
  SELECT user_id, COUNT(*) AS len FROM tagged GROUP BY user_id, grp
)
SELECT user_id, MAX(len) AS longest FROM streaks GROUP BY user_id;
```

`DISTINCT` matters: two logins on one day would break the numbering. I would also ask which time zone defines a "day".
? {2-3*} What is a recursive CTE? Give an example.
! It is a CTE that refers to itself. It has a start query, then `UNION ALL`, then a part that uses the rows of the previous round. It stops when a round returns nothing. I use it for trees, such as an organisation, categories or comments.

```sql
WITH RECURSIVE team AS (
  SELECT id, name, 0 AS depth FROM employees WHERE manager_id IS NULL
  UNION ALL
  SELECT e.id, e.name, t.depth + 1
  FROM employees e JOIN team t ON e.manager_id = t.id
)
SELECT name, depth FROM team ORDER BY depth;
```

Round 0 finds the top person, round 1 her direct reports, and so on. If the data has a cycle, it never ends, so I add a depth limit or use `UNION`, which drops rows already seen. `UNION` helps only if no column, such as depth, changes each round. An index on `manager_id` keeps it fast.
? {2-3*} What is the difference between partitioning and sharding?
! **Partitioning** splits one large table into smaller parts inside one database server, for example orders by month. Queries still use one table name. A query with the month in WHERE reads only the matching partition, which is called pruning. Dropping an old month is almost instant, unlike deleting millions of rows. The types are range, list and hash.

**Sharding** puts the parts on different servers, so it also spreads writes and storage. The cost is high: joins and transactions across shards, choosing a shard key, moving data later, and unique ids.

I partition when one table is hard to maintain, and shard only when one server cannot take the write load or the data size. A partition key that is missing from most queries makes them slower, because all partitions are checked.
? {2-3} A query was fast yesterday and is slow today. The code did not change. What do you check?
! 1. **Is it only this query?** If everything is slow, I look at CPU, disk, connections and running jobs first.
2. **Is it waiting?** It may be blocked by a lock. In PostgreSQL I check `pg_stat_activity` for wait events and long transactions.
3. **Did the plan change?** I run `EXPLAIN (ANALYZE, BUFFERS)` and compare estimated with actual rows. After a large import, statistics can be old, and `ANALYZE table` may fix it.
4. **Did the data change?** The table may have passed a size where the plan or the memory is no longer enough, or one customer has far more rows than others.
5. **Different parameters?** A cached plan that is good for a small customer can be bad for a large one.
6. **Did somebody drop an index, or did a migration run?**

Then I fix the cause and add monitoring for slow queries, so that I see the next one earlier.
? {2-3} Somebody ran an UPDATE without WHERE on production. What do you do?
! If the transaction is still open, `ROLLBACK` solves it. If not, I stay calm and act in order.

1. Stop more damage: pause the application or the jobs that write to this table, and tell the team.
2. Write down the exact time, and save the current table as a copy.
3. Recover the old values. With point-in-time recovery, I restore the backup to a **separate** server, to the moment just before the mistake. Then I copy back only the affected column, by primary key. An audit table can also hold the old values.
4. Check for valid changes made after the mistake, so that I do not overwrite them.
5. Afterwards, improve the process: no direct write access, reviewed scripts, `BEGIN` before each manual change with a check of the row count, and regular restore tests.

A replica normally does not help, because it has already copied the error.
? {0-1} Is this query correct: SELECT department, name, MAX(salary) FROM employees GROUP BY department?
! No, not in standard SQL. Each department becomes one row, but it has several names. The database cannot know which name I want.

- PostgreSQL and SQL Server reject it: `name` must be in GROUP BY or inside an aggregate.
- MySQL also rejects it with its default setting `ONLY_FULL_GROUP_BY`. Old versions returned any name.
- SQLite accepts it. With a single MAX or MIN it takes the name from that row. In other cases the name is arbitrary.

If I want the person with the highest salary, I use a window function: `ROW_NUMBER() OVER (PARTITION BY department ORDER BY salary DESC, id)`, and keep row 1. Adding `name` to GROUP BY removes the error, but it answers a different question.
? {0-1} Why should you not store money as FLOAT?
! FLOAT and DOUBLE store binary fractions. Most decimal amounts, such as 0.10, have no exact binary form, so small errors appear.

```sql
SELECT 0.1 + 0.2 = 0.3;   -- 0 (false) in SQLite
SELECT 0.1 + 0.2;         -- 0.30000000000000004
```

In a sum of many rows these errors grow, and a comparison with `=` can fail. I use `DECIMAL(12, 2)`, or an integer number of the smallest unit, such as paise or cents. I also store the currency, because not every currency has two decimal places.

In PostgreSQL and MySQL, the literal 0.1 is an exact decimal, so this small test gives true there. The problem appears when the **column** is a float.
? {1-2} Auto-increment number or UUID as the primary key?
! | | Auto-increment | UUID version 4 | UUID version 7 |
|---|---|---|---|
| Size | 4 or 8 bytes | 16 bytes | 16 bytes |
| Order of inserts | Growing | Random | Roughly growing |
| Can be created outside the database | No | Yes | Yes |
| Can be guessed | Yes | No | Hard, but shows the creation time |
| Made by | `IDENTITY`, `AUTO_INCREMENT` | `gen_random_uuid()` | `uuidv7()` since PostgreSQL 18, or a library |

I start with a 64-bit number, because it is small and keeps the index compact. In InnoDB the size matters more, since every secondary index contains the primary key. I choose a UUID when several systems create rows, or when ids must exist before the insert. A public URL with a number is not a security problem if every request checks the permission, but it does show how many rows there are.
? {1-2} How do you do keyset pagination when the sort column is not unique?
! I add a unique column as a tie-breaker, usually the id, and compare both together:

```sql
SELECT id, order_date FROM orders
WHERE (order_date, id) < ('2026-04-02', 7)
ORDER BY order_date DESC, id DESC
LIMIT 3;
```

The values come from the last row of the previous page. If I compared only the date with `<`, I would skip other rows with the same date. With `<=`, I would show some rows twice.

The index should be on `(order_date, id)`. The client receives the two values as one opaque cursor. The disadvantages are that there is no direct jump to page 57, and that the sort columns are fixed by the index.
? {1-2} What are the pros and cons of soft delete?
! Soft delete means that a row gets a `deleted_at` time and is not removed. It allows undo, keeps history, and does not break foreign keys.

The cost is easy to forget:

- **Every** query needs `deleted_at IS NULL`. One forgotten condition shows deleted data. A view helps.
- A normal unique constraint still sees deleted rows, so a user cannot register again with the same email. A partial unique index `WHERE deleted_at IS NULL` solves it.
- Tables and indexes keep growing.
- Privacy rules may demand real deletion.

I use it when users need undo. For history alone, an audit or archive table is often cleaner.
? {1-2} When does the optimiser choose a nested loop, a hash join or a merge join?
! - **Nested loop**: one side has few rows and the other has an index on the join column. It returns the first rows quickly, so it is also good with LIMIT.
- **Hash join**: many rows on both sides and an `=` condition. It builds a hash table from the smaller side and reads the other side once. It cannot be used for conditions such as `<`.
- **Merge join**: both inputs are sorted by the join key, for example from an index.

The choice depends on **estimated** rows. If the estimate is 100 and the reality is 1,000,000, a nested loop is a disaster. So in the plan I look at estimated against actual rows first, and refresh the statistics. I do not start by forcing a join type.
? {2-3} Several workers take jobs from one table. How do you stop two workers from taking the same job?
! I lock the row when I select it, and let other workers skip locked rows. PostgreSQL and MySQL 8 support this:

```sql
BEGIN;
SELECT id, payload FROM jobs
WHERE status = 'pending'
ORDER BY id
LIMIT 1
FOR UPDATE SKIP LOCKED;
-- do the work, then:
UPDATE jobs SET status = 'done' WHERE id = 42;   -- the id from above
COMMIT;
```

```timeline
unit ms
Worker 1: 0-60 holds job 1
Worker 2: 10-50 skips 1, holds job 2
Without SKIP: 10-60! worker 2 waits for job 1; 60-100 job 2
```

If a worker dies, its transaction ends and the job is free again. For long jobs I do not keep the transaction open. I set `status = 'running'` with a time, commit, and let another process return jobs that run too long. The work can then run twice, so it must be idempotent. For very high volume I would use a real queue.
? {2-3} Why is a transaction that stays open for hours dangerous?
! Four reasons:

1. It keeps its **locks**, so other writers wait.
2. It can stop the **cleanup** of old row versions: in repeatable read (an old snapshot), after a write, or during a long query. Then tables grow. In PostgreSQL this affects other tables too.
3. It holds a **connection** from the pool.
4. It can block a schema change. The `ALTER TABLE` waits for it, and all new queries then wait behind the `ALTER TABLE`.

A typical cause is code that opens a transaction and then calls a slow API, or a person who types `BEGIN` and goes to lunch. In PostgreSQL I look for `idle in transaction` in `pg_stat_activity`, and set `idle_in_transaction_session_timeout`. For schema changes I set a short `lock_timeout`, so the change fails and the site keeps working.
? {2-3} The database says "too many connections". Do you raise the limit?
! Not first. I calculate: 20 application instances with a pool of 20 each can open 400 connections. PostgreSQL allows 100 by default, and each connection is a separate process with its own memory.

More connections do not give more CPU or disk. If the server has 16 cores, hundreds of active queries only compete with each other. So I check:

1. Is there a leak, or are connections `idle in transaction`?
2. Are queries slow, so that connections stay busy for longer?
3. Can the pool in each instance be smaller?

If there are many instances or serverless functions, I put a pooler such as **PgBouncer** in front. In transaction mode, many clients share few database connections. The trade-off is that features tied to one session, such as session settings, do not work as usual.
? {2-3} How do you create an index on a large table that is in use?
! In PostgreSQL, a normal `CREATE INDEX` lets reads continue but blocks writes until it is finished. On a large table that can mean minutes of errors.

```sql
CREATE INDEX CONCURRENTLY ix_orders_customer ON orders (customer_id);
```

This version does not block writes. It has a price: it scans the table twice, takes longer, and waits for older transactions. It cannot run inside a transaction block, so some migration tools need a special setting. If it fails, an **invalid** index stays behind. It slows writes but is not used, so I drop it and try again.

In MySQL, InnoDB can build most secondary indexes online with `ALGORITHM=INPLACE, LOCK=NONE`. In both cases I choose a quiet time and watch replication lag.
? {2-3} Find customers who bought every product in the category Electronics.
! This type is called relational division. I count how many **different** electronics products each customer bought, and compare with the number that exist:

```sql
SELECT c.name
FROM customers c
JOIN orders o      ON o.customer_id = c.id AND o.status = 'paid'
JOIN order_items i ON i.order_id = o.id
JOIN products p    ON p.id = i.product_id AND p.category = 'Electronics'
GROUP BY c.id, c.name
HAVING COUNT(DISTINCT p.id) =
       (SELECT COUNT(*) FROM products WHERE category = 'Electronics');
-- Asha
```

`DISTINCT` is needed, because buying the mouse twice must not count as two products. The other way is a double `NOT EXISTS`: there is no electronics product that this customer has not bought. One difference: if the category is empty, the second form returns every customer, and the first returns nobody.
? {1-2} Design the main tables for an online shop. What do you watch out for?
! I start with the rules, then name the tables: `customers`, `products`, `variants`, `orders`, `order_items` and `payments`. The variant has the price and the stock, because size M and size L are sold separately.

Points I mention without being asked:

- `order_items` stores the price at purchase, and the order stores the delivery address, because both can change later.
- `CHECK (stock >= 0)` and an atomic update prevent overselling.
- A unique request id stops double orders, and a unique reference from the payment provider stops double payments.
- Indexes follow the queries: orders by customer and date, items by variant.

The checkout is one short transaction. The payment call happens after it, not inside.
? {1-2} How do you model followers, and how do you find mutual followers?
! One table, `follows(follower_id, followee_id)`, with both columns as the primary key. Both point to `users`. A check stops people from following themselves. A second index on `(followee_id, follower_id)` serves the question "who follows me?".

Mutual means that the row exists in both directions:

```sql
SELECT a.followee_id
FROM follows a
JOIN follows b ON b.follower_id = a.followee_id
              AND b.followee_id = a.follower_id
WHERE a.follower_id = 1;
```

For a real friendship, which always has two sides, I would store one row with the smaller id first, so that the pair cannot exist twice.
? {1-2} Where do you store the number of likes of a post?
! The truth is in the `likes` table, with the primary key `(post_id, user_id)`, so nobody can like twice. For small numbers I count with `COUNT(*)`.

When posts have many likes, I add `like_count` to `posts` and change it in the same transaction as the insert or delete. I raise it only if a row was really inserted, for example after `ON CONFLICT DO NOTHING` with one changed row. A job compares the counter with the real number from time to time.

For an extremely popular post, one row becomes a queue. Then I collect likes in memory or in several counter rows and add them up every few seconds. A number that is some seconds old is fine here.
? {1-2} How does data modelling in a document database differ from SQL?
! In SQL I model facts and relations, without copies, and can ask new questions later. In a document database I look at the reads first and store together what is read together.

I **embed** data that belongs to the parent, is small and does not grow without end, such as the addresses of a customer. I **reference** data that is shared, large or grows, such as all orders of a customer. A copy of a name inside a document is fine if I accept to update it in many places or to show an old one.

Transactions over several documents exist, for example in MongoDB, but if I need them everywhere, my data is probably relational.
? {1-2} What is a connection pool, and how large should it be?
! It is a set of open connections that the app reuses, because opening one for each request is slow. A request borrows one and gives it back.

For the size, I multiply requests per second by the time that a request holds a connection. 100 requests per second at 20 ms need about 2 on average, so 10 is plenty. I also multiply by the number of app instances, because the database has a total limit.

If requests wait for a connection, I do not simply raise the number. I look for slow queries, remote calls inside a transaction, or a connection that is never released after an error.
? {2-3} Why should a remote call not happen inside a database transaction?
! The transaction keeps its row locks and its connection until the remote side answers. If the payment service needs five seconds, other requests for the same rows wait five seconds, and the pool runs empty. There is also a logic problem: if the commit fails after the payment, the money is gone and my database knows nothing about it.

I split it. First transaction: save the order as `pending`. Then the call, with a unique id so that it can be repeated safely. Second transaction: set `paid`. A job checks old `pending` orders. If a message must be sent for sure, I write it into an **outbox** table in the first transaction, and a worker sends it afterwards.
? {2-3} A migration that took milliseconds in test blocked production. Why, and how do you prevent it?
! Probably the lock queue. In PostgreSQL, `ALTER TABLE` waits for running queries on that table, and new queries wait behind it. In the test system there was no long query, so nobody saw the problem.

I set `lock_timeout` to one or two seconds, so that the migration fails and the site keeps running, and then I try again. I look for long transactions before I start. I split big changes: add the column, fill it in batches, add the constraint as `NOT VALID`, validate it later. Indexes are built with `CONCURRENTLY`. And I check if the change rewrites the table, as `integer` to `bigint` does.
? {2-3} A replica is running. Do you still need backups?
! Yes. A replica protects against a dead server, so the site can continue quickly. But it repeats every change, also a wrong `DELETE` or a broken migration, usually within a second.

A backup lets me go back in time. For PostgreSQL I take a base backup regularly and archive the write-ahead log. Then I can restore to any moment, for example one minute before the mistake. I store a copy in another account, test the restore on a schedule, and measure how long it takes. A replica with a delay of some hours is a useful extra, but it is not a replacement either.
? {2-3} How does the planner decide between an index and a full scan?
! It calculates a cost for both and takes the lower one. For the full scan, it adds the pages and the rows. For the index, it estimates how many rows match and adds a random page read for each of them in the worst case.

An example: 1 million rows on 10,000 pages cost about 22,500 as a full scan. An index row costs about 4. So the index is only cheaper below about 5,600 rows, which is less than 1% of the table. If the rows lie together on the disk, or are already in memory, the limit is higher.

So if my index is ignored, I first check how many rows match, then the estimate in the plan, and then `random_page_cost`, whose default of 4 is often too high for SSDs.
? {2-3} The plan expects 10 rows, and 90,000 come. What are the reasons, and what do you do?
! The statistics are old, for example after an import: I run `ANALYZE`. Or two columns depend on each other, such as city and state, and the planner multiplied their shares: I create extended statistics. Or the condition contains a function or a JSON expression, for which there are no statistics: an index on the expression gives some.

It matters because of the steps above it. With 10 expected rows, the planner takes a nested loop, and this loop then runs 90,000 times. I look for the lowest step with a big difference and repair that one.
? {1-2} What is the difference between ROWS and RANGE in a window?
! `ROWS` counts rows, and `RANGE` looks at the value of the sort column. If two rows have the same date, `RANGE` includes both of them, so both show the same running total. `RANGE` is also the default when I write `ORDER BY` without a frame.

For a running total I write `ROWS` and add a unique column to the order. For "the last 7 days" I use `RANGE` with an interval, because with `ROWS 6 PRECEDING` a missing day would bring in an older row.
? {1-2} Why does LAST_VALUE often return the wrong value?
! Because of the default frame. With `ORDER BY`, it goes from the start of the partition to the current row. So the last value of the frame is the current row.

I write `ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING`, or I take `FIRST_VALUE` with the opposite order, which is shorter.
? {2-3} "Newest row per group" is slow with ROW_NUMBER. What can you do?
! `ROW_NUMBER` must number every row, also if I keep only one per group. With 200 customers and 400,000 events, I measured about 380 ms in SQLite.

With few groups and many rows in each, I do one index search per group: `CROSS JOIN LATERAL (... ORDER BY ts DESC LIMIT 1)` and an index on `(customer, ts DESC)`. That took 0.3 ms. PostgreSQL also has `DISTINCT ON`, but it reads all rows too. If the page needs it all the time, I keep a small table with the newest row.
? {2-3} How do you make an upsert safe against messages that arrive late?
! I store the time or the version of the source in the row, and I add a condition: `DO UPDATE SET ... WHERE excluded.version > t.version`. An older message then changes nothing, and sending the same one twice has no effect.

If the messages are changes, such as "minus 3", this is not enough. Then I save the message ID in a table with a unique key, in the same transaction as the change.
? {2-3} What is the difference between ON CONFLICT and MERGE?
! `INSERT ... ON CONFLICT DO UPDATE` promises an insert or an update for each row, also with many concurrent requests. It needs a unique index and handles only this one conflict.

`MERGE` compares two sets with any condition, and can insert, update and delete. It is good for loading data from a staging table. But two concurrent `MERGE` statements can both decide to insert the same key, and one fails with a unique error. For single rows in an API, I use `ON CONFLICT`.
? {1-2} When do you store data as JSON in a relational database?
! When the attributes differ from row to row, or when I only keep a document from outside. Things that I filter, join or change often are normal columns, because there I have types, `NOT NULL`, foreign keys and good statistics.

In PostgreSQL I use `jsonb`. For one important key, I create an index on the expression. For a search in all keys, I create a GIN index and query with `@>`. I keep in mind that each change writes the whole document again.
? {2-3} When would you partition a table, and what is the price?
! Mostly to delete old data. With one part per month, I drop a part in milliseconds and do not delete millions of rows. It also makes vacuum and index builds smaller.

The price: every unique constraint must contain the partition key, queries without the key search all parts, and somebody must create new parts in time. If the goal is only a faster search by ID, I do not partition, because a B+ tree does this well with a billion rows.
? {1-2} Explain SQL injection to a new colleague, and how your team prevents it.
! If I glue user input into the SQL text, the input can change the query. With `' OR '1'='1` as the email, the condition is true for every row. With `UNION SELECT`, the attacker reads other tables.

We always use parameters. The database parses the query first and receives the value separately, so the value cannot become SQL. A column name cannot be a parameter, so for sorting we use a fixed list. Two more layers: the database user of the app has few rights, and a check in the build finds glued SQL strings.
? {2-3} How do you add NOT NULL or a foreign key to a big table in use?
! In two steps. First I add the constraint as `NOT VALID`. This needs a strong lock, but only for a moment, and new rows are checked from then on. Then `VALIDATE CONSTRAINT` reads the old rows with a weak lock, while reads and writes continue.

For `NOT NULL` before version 18, I do this with a `CHECK (col IS NOT NULL)`, and `SET NOT NULL` afterwards does not need to read the table. For every step I set `lock_timeout`, so that a waiting `ALTER TABLE` does not stop all other queries behind it, and I try again if it fails.
? {2-3} Production hangs, and many queries wait for locks. What do you do in the first five minutes?
! I query `pg_stat_activity` with `pg_blocking_pids(pid)` and look for the session that blocks others but is not blocked. I note its query, its application name and the age of its transaction.

If it is `idle in transaction`, the app has forgotten a commit, and I end it with `pg_terminate_backend`. If it is an `ALTER TABLE` that waits, I cancel it, because everybody queues behind it. If it is a normal long update, I calculate if waiting is cheaper than the rollback.

Afterwards I repair the reason: time limits for idle transactions, `lock_timeout` for migrations, and shorter transactions in the code.
@@sources
- SQL interview questions, GeeksforGeeks | https://www.geeksforgeeks.org/sql/sql-interview-questions/
- SQL interview questions, Masai School | https://www.masaischool.com/resources/sql-interview-questions
- SQL interview questions, Toptal | https://www.toptal.com/developers/sql/interview-questions
- SQL interview questions for beginners and experienced, upGrad | https://upgrad.com/blog/sql-interview-questions-answers-beginners-experienced
- SQL coding interview questions, WeCreateProblems | https://www.wecreateproblems.com/interview-questions/sql-coding-interview-questions
- SQL interview question patterns, techinterview.org | https://www.techinterview.org/post/3233476262/sql-interview-question-patterns/?format=md
- Transaction isolation, PostgreSQL documentation | https://www.postgresql.org/docs/current/transaction-iso.html
- Using EXPLAIN, PostgreSQL documentation | https://www.postgresql.org/docs/current/using-explain.html
- Date and time functions, SQLite documentation | https://www.sqlite.org/lang_datefunc.html
- PostgreSQL 18 release notes | https://www.postgresql.org/docs/18/release-18.html
- Row estimation examples, PostgreSQL documentation | https://www.postgresql.org/docs/18/row-estimation-examples.html
- Planner cost constants, PostgreSQL documentation | https://www.postgresql.org/docs/18/runtime-config-query.html
- INSERT and ON CONFLICT, PostgreSQL documentation | https://www.postgresql.org/docs/18/sql-insert.html
- ALTER TABLE, PostgreSQL documentation | https://www.postgresql.org/docs/18/sql-altertable.html
- Explicit locking, PostgreSQL documentation | https://www.postgresql.org/docs/18/explicit-locking.html
- Table partitioning, PostgreSQL documentation | https://www.postgresql.org/docs/18/ddl-partitioning.html
- JSON types, PostgreSQL documentation | https://www.postgresql.org/docs/18/datatype-json.html
- Window functions, PostgreSQL documentation | https://www.postgresql.org/docs/18/functions-window.html
- Hot standby and query conflicts, PostgreSQL documentation | https://www.postgresql.org/docs/18/hot-standby.html
- Extended query protocol, PostgreSQL documentation | https://www.postgresql.org/docs/18/protocol-flow.html
- INSERT ... ON DUPLICATE KEY UPDATE, MySQL 8.4 manual | https://dev.mysql.com/doc/refman/8.4/en/insert-on-duplicate.html
- Window functions, SQLite documentation | https://www.sqlite.org/windowfunctions.html
- Passing parameters to SQL queries, psycopg 3 documentation | https://www.psycopg.org/psycopg3/docs/basic/params.html
