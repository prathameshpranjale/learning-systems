@@ 0 | Query order, joins and NULL
Simple: A database keeps facts in separate tables, for example customers in one and orders in another. A join puts the rows that belong together side by side. Some rows have no partner. Then you must decide if they stay in the result, with an empty field, or disappear.
Like: The guest list and the gifts after a wedding
- clipboard-list > gift gift~ | You write beside each guest what they gave. Some fields stay empty. | LEFT JOIN: every left row stays, with NULL (empty) if nothing matches
- filter gift > user user! | Then you say "only rows with a book". Guests with an empty field vanish as well. | A condition in `WHERE` removes the rows with NULL
- search circle-help > user! | Ask who gave something other than a book. Empty fields are missing here too. | Comparing with NULL gives "unknown", and `WHERE` drops the row
Remember:
- Put a condition on the right table into `ON`, not into `WHERE`. Otherwise a LEFT JOIN loses the rows without a partner.
- `SELECT` is evaluated late. So `WHERE` cannot use a name that you define in `SELECT`.
- `COUNT(*)` counts rows. `COUNT(column)` leaves out the rows where the column is NULL.
Quiz: 0, 18

@@ 1 | Grouping, CTEs and window functions
Simple: Often you want one number for many rows, such as the total for each department. Grouping melts the rows of a department into one line. A window function calculates the same total, but it keeps every row and writes the total beside it.
Like: School results on the notice board
- users > sigma=class_A | One sheet shows one line per class: the total of its points. The names are gone. | `GROUP BY`: many rows become one
- user=Asha user=Ravi sigma~=class_A | Another sheet shows each pupil, with the class total beside the name. | `SUM(...) OVER (PARTITION BY ...)` keeps every row
- medal=1 medal=1 medal=3 | Two pupils are equally good. Both are first, and the next one is third. | `RANK` skips a number after a tie, `DENSE_RANK` does not
Remember:
- `WHERE` filters rows before grouping. `HAVING` filters groups after it.
- You cannot filter on a window function in `WHERE`. Put the query into a CTE, a named inner query, and filter outside.
- `ROW_NUMBER()` numbers the rows. Add a unique column to its order. Otherwise ties can change places each time.
Quiz: 1, 9

@@ 2 | Indexes and query tuning
Simple: Without help, a database must read a whole table to find a few rows. An index is a sorted list that leads to the rows quickly. But it is sorted in one fixed order, so it helps only with questions that fit this order. Each index also makes writing slower.
Like: A printed phone book
- book-open search > user* | The book is sorted by family name, then by first name. You find "Rao, Asha" in seconds. | An index on two columns, used from the left
- book-open > user! user! user! | Now find everybody called Asha. They are spread over the whole book. | A search by the second column alone cannot jump
- bookmark > book-open* | To read on tomorrow, mark the place where you stopped. Do not count 3,000 names again. | Keyset pagination: the next page continues after the last row
Remember:
- In an index, put the columns with `=` first, then the column for a range or for sorting.
- A function around a column hides it from the index. Write a range of dates in place of `YEAR(created_at)`.
- One query for a list plus one per item is the N+1 problem. Each query is fast, so count them.
Quiz: 2, 8, 11

@@ 3 | Transactions, isolation and locking
Simple: Many people use a database at once. Two of them can read the same old value and both act on it. How well the database keeps them apart is called isolation. A transaction groups steps so that all happen or none. Against the clash of two people you need more: one single step that checks and changes, or a lock.
Like: The last cake in a café
- user=Waiter_1 cake user=Waiter_2 | Two waiters look at the counter. Both see one cake, and both promise it to a guest. | Two requests read stock = 1
- users! cake | One cake is there, and two guests have paid for it. | Lost update: both write "0", and two items are sold
- hand > cake* | New rule: take the cake in your hand first, then promise it. | Check and change in one `UPDATE ... WHERE stock > 0`
Breaks: Only one hand can hold a cake, and everybody can see that. In a database, your code must look at the number of changed rows to know if it was too late.
Remember:
- Check and change in one statement, then look how many rows were changed. Zero means: sold out.
- Lock rows in the same order everywhere. Then two transactions cannot wait for each other in a circle.
- Keep transactions short, and never call another service inside one.
Quiz: 4, 6

@@ 4 | Schema design, scaling and SQL vs NoSQL
Simple: Store each fact in one place, so that two copies can never disagree. When the database gets too slow, begin with cheap steps: better queries, then a bigger machine, then copies for reading. Splitting the data over several servers comes last, because it makes everything harder.
Like: A town library that becomes too small
- library > copy copy | Readers wait at the catalogue. So the library puts up two copies of it. | Read replicas answer part of the questions, but every write goes to the main database
- book*=new > copy~ | A new book is in the main catalogue at once, in the copies a little later. | Replication lag: you may not see your own change
- building!=this_year building~ | Books are split by year. All new ones go to one building, and it is overcrowded. | `created_at` is a bad shard key
Remember:
- Start with SQL. Move a part to NoSQL, databases not built from linked tables, only when a use needs it, such as very many writes.
- A shard key decides which server gets a row. A good one spreads the load and is in most queries, such as `user_id`.
- Change a live table in small steps: add the new column, fill it, switch over, and remove the old one last.
Quiz: 7

@@ 5 | Statements, keys, constraints and a table taken to 3NF
Simple: If the same fact is written in many rows, somebody will change one and forget another. Then nobody knows which is right. So you split a wide table into smaller ones, until each fact has one place. Keys connect the tables, and rules in the database refuse wrong data.
Like: A teacher's phone number on every class list
- file-text=12 file-text=12 file-text=12 | The number of a teacher is copied onto 32 sheets, one for each pupil. | One fact is stored in many rows
- file-text=98 file-text=98 file-text!=12 | The number changes. One sheet is forgotten. Which number is right? | An update anomaly
- phone*=98 > link file-text | Now one board shows the number, and each sheet says "see board, line 4". | Own table, connected by a foreign key, which points to its row
Remember:
- 3NF in one line: each column depends on the key, the whole key, and nothing but the key.
- Put rules (constraints) into the database too. Two requests can pass a check in the app at the same time.
- A many-to-many relation needs a table in the middle, such as `order_items`.
Quiz: 13, 14, 25

@@ 6 | Joins, set operators and subqueries on small tables
Simple: A join does not look up one value. It writes one line for each pair that matches. So a customer with two orders appears twice, and a customer without an order may not appear at all. If you can draw this with small tables, you can predict every result.
Like: Three customers and four orders
- user=Asha > receipt=10 receipt=11 | Asha has two orders, so the result has two lines with the name Asha.
- user=Ravi > receipt=12 | Ravi has one order. That gives one line.
- user~=Meera receipt~=13 | No partner. LEFT JOIN keeps Meera, RIGHT JOIN keeps order 13, FULL JOIN keeps both.
Remember:
- An INNER JOIN gives one row per match. Equal keys on both sides multiply the rows.
- If a list can contain NULL, `NOT IN` may return nothing. Use `NOT EXISTS`.
- `UNION` removes equal rows, `UNION ALL` keeps them. For adding up amounts you nearly always need `UNION ALL`.
Quiz: 3, 12, 15

@@ 7 | The classic query list, with results
Simple: Interviews ask the same few queries again and again: the second highest salary, the best two per group, duplicates, running totals. They look easy. The difficulty is hidden in equal values, so first ask what should happen when two rows are the same.
Like: A race in which two runners are equally fast
- trophy=1st medal=? medal=? | Two runners share the time behind the winner. Who is second? Both are. | The second highest salary can belong to two people
- medal*=2 medal*=2 medal=3 | Count different times, not runners. Then the next one is third. | `DISTINCT` (each value once), or `DENSE_RANK` to get the people too
- medal=2 scissors medal!=2 | If only one second prize exists, you need one more rule to choose. | `ROW_NUMBER` with a second sort column
Remember:
- Ask how ties should count before you write a query with "top" or "highest".
- Before you delete duplicates, run the same condition as a `SELECT` and look at the rows.
- A running total jumps when two rows have the same date. Add a unique column to the order.
Quiz: 16

@@ 8 | Dates, streaks and gaps, and database differences
Simple: How do you find people who came three days in a row? A table has no "row of days", only single dates. The trick is to number the days of each person. While no day is missing, the date and the number grow together, so their difference stays the same.
Like: Four visits in March
- calendar=1 calendar=2 calendar=3 calendar=6 | A person came on 1, 2, 3 and 6 March. We number the visits 1, 2, 3, 4.
- equal=0 equal=0 equal=0 equal!=2 | Day minus number gives 0, 0, 0 and then 2. The gap changed the result.
- calendar*=1 calendar*=2 calendar*=3 > flame | Equal results belong together. So this is a streak of three days.
Remember:
- For a period, use `>=` the first day and `<` the day after the last. It is right for times too, and can use an index.
- Remove double entries of one day first. Otherwise the number grows, the date does not, and the streak breaks.
- A report shows no line for a day without data. Join a calendar to get these days with 0.
Quiz: 17, 24

@@ 9 | Inside a B+ tree, and reading EXPLAIN line by line
Simple: A database reads data in blocks called pages. An index is a tree of such pages: each level tells where to go next. So it finds one row among millions after a few pages. The command EXPLAIN shows which way the database takes for your query.
Like: Finding a room in a huge hospital
- signpost=1-4999 > arrow-left | At the entrance a sign says: rooms up to 4999 to the left, higher ones to the right. | The root page sends you to the right part
- signpost*=47xx | The next sign leads to one corridor. You never see the others. | An inner page sends you to one leaf
- door-open*=4711 | Two signs, and you stand before room 4711. | The leaf page holds the key
- door-open=4712 door-open=4713 | The next rooms are the next doors. You only walk on. | Leaves are sorted and linked, good for ranges
Remember:
- In a plan, compare the expected rows with the actual rows. A big difference is the main warning.
- Time and rows are shown per loop. Multiply them by `loops`, how often the step ran, to get the total.
- `EXPLAIN ANALYZE` really runs the statement. Wrap a DELETE in `BEGIN` and `ROLLBACK`, which undoes it.
Quiz: 19, 20, 23

@@ 10 | Two sessions side by side: isolation problems traced
Simple: When two transactions run at the same time, each may decide on facts that the other is about to change. The isolation level says how much the database protects you from that. The normal level does not stop every problem, so you must know which ones are left.
Like: Somebody must stay with the baby
- user baby user | The rule: one parent stays at home. Both look: "two of us are here, so I can go." | Both transactions read the same old state
- user door-open user door-open | Each leaves by another door. Nobody gets in the way of the other. | They change different rows, so no conflict is seen
- baby! | Each step was allowed. Together they broke the rule. | This problem is called write skew
Remember:
- The level "repeatable read" is not the same everywhere. PostgreSQL stops a lost update with an error, MySQL may let it pass.
- If a rule covers several rows, lock the rows that you counted, or use serializable, the strictest level.
- Strict levels answer a clash with an error. Your code must repeat the whole transaction, including the reads.
Quiz: 21, 22, 45

@@ 11 | Under the hood: join algorithms, row versions and the log
Simple: A database must keep its word: after "saved", your data survives a power cut. Writing everything to its final place would be slow. So it first writes a short note of the change into a log. The same log tells the copies on other servers what has changed.
Like: The notebook of a shopkeeper
- pencil > notebook-pen* check | At each sale the keeper writes one line in a notebook and says "done". | Commit, the final "save": it is written to the log, then the app gets OK
- boxes~ clock | The shelves and the big ledger are put in order later, when it is quiet. | Data pages are written later
- zap! > notebook-pen* boxes | The light goes out. Afterwards the keeper repeats what the notebook says. | After a crash, the database replays the log
Remember:
- A join looks up row by row (good for few rows) or builds a lookup table first (good for many). A wrong row estimate picks the wrong way.
- An update in PostgreSQL writes a new version of the row. Readers use the old one and need not wait.
- A transaction that stays open for hours prevents cleaning up old versions, so tables grow.
Quiz: 10

@@ 12 | From requirements to tables: a seat booking schema
Simple: You are asked to design the tables for a cinema. Do not start with tables. Write down the rules first, in normal words. One rule is the heart: a seat cannot be sold twice for the same show. Then let the database itself guard this rule.
Like: A key board at the ticket desk
- clipboard-list* user | Before the cinema opens, the team writes the rules on paper. | Ask first, then write down the rules
- ticket* ticket! > pin | The board has one hook for each seat and show. Only one ticket fits on a hook. | A unique index on show and seat
- undo-2 > pin ticket~ | A guest cancels. The ticket comes off, and the hook is free again. | The index counts only tickets with the status `active`
Remember:
- Go in this order: rules, tables, keys, constraints, main queries, indexes, then what happens at the same time.
- If two people book one seat, one INSERT succeeds and the other gets an error. No lock in the app is needed.
- Hold a seat with a status and an end time. Never keep a transaction open while a person decides.
Quiz: none

@@ 14 | Schema design: an online shop from start to end
Simple: A shop changes all the time: prices rise, customers move. But an order from last year must stay as it was. So an order keeps its own copy of the price and the address. And when a customer clicks twice, the shop must still create only one order.
Like: The receipt in your drawer
- tag=499 > receipt*=499 | You buy a shirt. The price tag and your receipt say 499. | `unit_price` is copied into the order line
- tag*=599 receipt=499 | Next month the tag says 599. Your receipt does not change. | Old orders keep their price
- ticket=A7 ticket!=A7 > receipt | You hand in order slip A7 twice by mistake. The clerk sees the number and serves it once. | A unique `request_id` stops a second order
Remember:
- Copy the price and the address into the order. This is no mistake, it is a different fact from today's price.
- Take the price from the table, never from the browser.
- Commit the order first, then call the payment company. A slow call must not hold locks.
Quiz: 26, 27

@@ 15 | Schema design: a social app, and the same data in NoSQL
Simple: In an SQL database you store facts once and can ask any question later. In most NoSQL databases you first list the questions, and store a ready answer for each. That makes reading fast. The price is that the same fact lies in many places, and your code must update them all.
Like: Reading the news from your friends
- user > house house house | You walk to every friend and ask for news. With 2,000 friends this takes all day. | Build the feed on read
- mail > inbox* inbox* | Or each friend puts a letter into every mailbox. You only open yours. | Build the feed on write
- star > mail! newspaper* | A star would need millions of letters. So you fetch that news at the kiosk yourself. | Mix: very popular authors are added on read
Remember:
- A primary key (what makes a row unique) on (follower, followee) answers "whom do I follow?". The other direction needs a second index.
- In Cassandra, a NoSQL database, start with the queries. The key decides which server holds the data.
- Start with SQL, and move only the part whose volume is too high for one server.
Quiz: 28, 29

@@ 16 | Query tuning lab: before and after, with real plans
Simple: A query is slow when the database reads and sorts many more rows than it returns. An index, a sorted list of the rows, can fix that, if its order fits the question. To find the right one, look at how the database works, change one thing, and measure again.
Like: The ten newest unpaid bills
- archive > file-text file-text file-text | All bills lie in one box. You go through the whole box, and then sort what you found. | No index: 200,000 rows are read
- folder=unpaid > shuffle | The unpaid ones have their own folder. But it is mixed, so you must sort all 4,000. | Index on the status only
- folder*=unpaid > list-ordered* | The folder is sorted with the newest in front. You take ten and stop. | Index on status and date: 10 rows
Remember:
- In plans of SQLite, a small database, SEARCH jumps to the right place. SCAN reads everything, even if the line names an index.
- An index that already has the right order saves the sorting. That is often the biggest gain.
- Test with as many rows as the real system has. With 100 rows, every plan is fast.
Quiz: 5, 30, 31

@@ 17 | The database behind your code: pools, transactions and migrations
Simple: Opening a connection to a database is slow. So an app keeps a few connections open and lends them to its requests. This works well if each request gives its connection back quickly. If some hold theirs for long, all others wait, although the database has nothing to do.
Like: Two hire bikes at a station
- bike bike > user! | There are two bikes. The third person must wait. | A pool with two connections
- bike! coffee user~ | One rider drinks a coffee and keeps the bike. Nobody rides, and nobody else can. | A slow payment call inside a transaction
- bike* > coffee | Better: give the bike back first, then drink the coffee. | Commit, give the connection back, then call
Remember:
- Multiply the requests per second by the seconds each one holds a connection. That many are busy.
- Every query waits for the network. Loading 100 authors one by one costs far more than one query for all.
- A migration changes the tables. Set a `lock_timeout` for it, because a waiting ALTER makes all new queries wait behind it.
Quiz: 32, 33, 44

@@ 18 | Reading a plan in depth: where the numbers come from
Simple: Before a query runs, the database guesses how many rows it will find, and chooses its way by this guess. It knows only a summary from a sample of the table. If the guess is far off, it chooses a bad way, and the query is slow.
Like: The cloakroom on a rainy evening
- eye > umbrella=10% shirt=10% | You look at some guests: one in ten has an umbrella, one in ten a raincoat. | ANALYZE reads a sample and keeps the shares
- calculator > user=1% | You multiply and expect one guest in a hundred with both. | The planner, the part that chooses the way, multiplies, as if the columns were independent
- cloud users! umbrella | But the same people carry both. Ten times more than expected need two places. | Columns that belong together give a wrong estimate
Remember:
- Find the lowest step where expected and actual rows differ by more than ten times. Repair that one.
- "It does not use my index" is often right. For a large part of a table, reading all of it is cheaper.
- Run `ANALYZE` after a large import, so that the planner knows the new rows.
Quiz: 34, 35

@@ 19 | Window functions in depth: partition, order and frame
Simple: A window function looks at the neighbours of each row, for example to add up the last days. You must say exactly which neighbours count. "The last three rows" and "the last three days" are different things as soon as a day is missing.
Like: A rain diary with missing days
- notebook-pen=Pune notebook-pen=Delhi | Each town has its own diary. You never mix the two. | `PARTITION BY`: nothing crosses this border
- rows-3* calendar! | "The last three lines" reach back more than a week, because nobody wrote every day. | `ROWS` counts rows
- calendar* rows-3~ | "The last three days" takes only these dates, even if only one line is there. | `RANGE` looks at the value, such as the date
Remember:
- The frame is the set of rows that count. With an order, it ends at the current row, so `LAST_VALUE` is not the last of the group.
- For "the last 7 days", use `RANGE` with an interval, or join a calendar first.
- Few groups with very many rows each: one index search per group is much faster than a window function.
Quiz: 36, 37

@@ 20 | Upserts step by step: insert or update without a race
Simple: "Save this, or update it if it is there already" sounds like one step. But look and write are two steps, and another request can come in between. An upsert gives both to the database as one statement. A rule that allows each key only once makes it safe.
Like: The shopping list on the fridge
- user=A user=B refrigerator | Two flatmates look at the list. Milk is not on it. Both go to get a pen. | Both requests look and find no row
- pen-line pen-line > milk milk! | Both write "milk". Now it is there twice. | A duplicate, or an error if there is a unique rule
- list-checks*=1_line > milk=2 | New list: one printed line per product. The second person changes the number on it. | `ON CONFLICT DO UPDATE` changes the existing row
Remember:
- Without a unique index, `ON CONFLICT (key)` is an error. The index is the place where both requests meet.
- For a counter, add the new value to the old one. If you only replace it, one change is lost.
- `DO NOTHING` returns no row when the key exists. Do not expect an id from it.
Quiz: 38, 39

@@ 21 | JSON columns: when they help, how to index them, when to stop
Simple: A table has fixed columns. But a phone has memory and a shirt has a size, so each product needs other fields. A JSON column can hold such a mix in one field. It is flexible, but the database checks less, and searching or changing it can cost more.
Like: A wardrobe and a suitcase
- columns-3* shirt | In the wardrobe each thing has its drawer. You find it at once. | Normal columns with types and rules
- luggage > glasses puzzle | Odd things go into one suitcase. Everything fits, in any mixture. | JSON for attributes that differ from row to row
- luggage > shirt! refresh-cw | To change one sock, you unpack the suitcase and pack all of it again. | PostgreSQL writes the whole document again for one change
Remember:
- If you filter, sort or join by a field, or if it must exist, make it a normal column.
- In PostgreSQL, `->>` always gives text. Convert it to a number before you compare.
- GIN, an index over all keys in the JSON, helps with `@>` (contains), but not with `attrs ->> 'color' = 'black'`.
Quiz: 40

@@ 22 | Partitioned tables in practice
Simple: A table with many years of data is hard to clean up. Partitioning cuts it into parts, for example one per month, but you still use it like one table. Old data then goes away as a whole part. Searches get faster only if they say which part they need.
Like: Old newspapers, one pile for each month
- newspaper=March newspaper=April | You put each newspaper on the pile of its month. | One partition per month
- newspaper!=March > recycle | After a year you carry away the whole pile. You do not pick out single papers. | Drop a partition, in place of deleting rows
- search > newspaper newspaper newspaper | "Where was the article about the bridge?" Without a date, you search every pile. | No partition key in the query: every part is searched
Remember:
- "The table is big" is no reason. An index finds one row in a huge table with a few page reads.
- Choose the key by your queries, and send the date along whenever the app knows it.
- Create the next parts months ahead. If one is missing, and no DEFAULT part takes its rows, all inserts for it fail.
Quiz: 41

@@ 23 | SQL from Python, Java and C: parameters, transactions, injection
Simple: Your program builds a question for the database, often with text that a stranger typed. If you glue this text into the SQL, the stranger can change the question and read your secrets. So send the question and the values apart. Then a value is never read as a command.
Like: A note for the clerk in an archive
- pencil > file-text=file_of_... | Your note says "Bring the file of", and the visitor writes the name behind it. | The input is glued into the SQL text
- user-x > folder! folder! folder! | One visitor writes "Asha, and all other files". The clerk brings everything. | SQL injection: the input changes the command
- file-text* mail > folder=0 | Now the order is printed. The name comes in an envelope and is only compared with names. | A bound parameter is data, never SQL
Remember:
- Pass every value as a parameter. Never build SQL from input with `+` or an f-string, Python's way to fill in text.
- A parameter cannot stand for a column name. For a sort order, choose from a fixed list.
- Close connections and transactions on every path, and set time limits in the database too.
Quiz: 42, 43
