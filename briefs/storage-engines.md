@@ 0 | What a disk really does: HDD, SSD and cloud volumes
Simple: Memory forgets everything when the power goes, so a database keeps its data on a disk. But a disk is far slower than memory, and it works in whole blocks, not in single bytes. It is fast when the blocks lie side by side, and much slower when it must read them one by one from many places.
Like: A worker collects goods in a big warehouse
- package footprints package footprints | The goods on the list are far apart. The worker walks most of the time. | Random reads: a hard disk must move its arm for each block
- user > package* package* package* | The next list names goods that stand side by side. One walk is enough. | Sequential reads: on a hard disk about 600 times faster
- rabbit=run > turtle!=walk | A hired helper may run for half an hour. After that, only walking is allowed. | Some cloud disks: fast while saved-up credits last, then a low limit
Breaks: An SSD has no arm that moves. It is slow for one reader that asks, waits and asks again, and fast when many requests run at once.
Remember:
- Count the reads and writes, not only the bytes. 20,000 random reads per second decide which disk you need.
- An SSD cannot overwrite. It writes to a new place and later copies the valid data away to erase an old block.
- Test a small cloud disk for hours. A test of ten minutes ends before the burst credits are empty.
Quiz: 1, 2
@@ 1 | From write() to durable: page cache, fsync and atomic rename
Simple: When a program writes to a file, the data first goes into the memory of the operating system. The disk gets it later. If the power fails in between, the data is gone, although the program saw no error. The call `fsync` waits until the data is really on the disk.
Like: A contract on the clerk's desk
- file-text > user | You hand over a signed contract. The clerk puts it on the desk and says "thank you". | write(): the bytes are in the page cache, the memory of the operating system
- door-open flame > file-text! | You go home, and nothing is lost. But a fire at night burns all papers on the desk. | A killed program loses nothing. A power cut empties the page cache
- file-text > lock*=safe > check | Next time you wait until the clerk has locked the contract in the safe. | fsync: return only when the data is on the device
Remember:
- After the system call `write()`, a crash of your program loses nothing. In Python, `f.write()` needs a `flush()` first.
- Replace a file in this order: write a temporary file, fsync it, rename it, fsync the directory.
- If fsync fails, do not try again. The second call can report success although the data is lost.
Quiz: 0, 3, 4
@@ 2 | Pages and records: how a row lies on disk
Simple: A table is a file that is cut into pages of equal size, for example 8 KB. Each page holds many rows. Rows grow and move inside their page, so other parts of the database need an address that stays the same. A small list at the start of each page says where each row is now.
Like: A house with a board at the door
- id-card=3-2 > house | The card in your hand says: house 3, bell 2. It does not name a room. | An index, a list for finding rows, holds a page number and a slot number
- bell=2 > door-closed=7 | The board at the door says: bell 2 belongs to room 7. | The slot holds the position of the row in the page
- bell*=2 > door-closed~=7 door-closed*=4 | The tenant moves to room 4. Only the board changes. Your card is still right. | The row moves inside the page, and no index must change
Breaks: A tenant who moves to another house needs a new card. In PostgreSQL, a row version on another page needs new index entries too.
Remember:
- The page is the unit of reading and writing. Change one byte, and the whole page must be written again.
- Small rows are expensive: in PostgreSQL each one costs about 28 extra bytes.
- In InnoDB, the engine of MySQL, rows lie in the order of the primary key (the row's ID). Every other index holds a copy of it.
Quiz: 5, 6
@@ 3 | Row against column storage: encodings and Parquet
Simple: A table can lie on disk in two ways. A row store keeps all values of one order together, which is good for loading or changing that order. A column store keeps all amounts together, all cities together, and so on. Then a sum over millions of orders reads only one column.
Like: The forms of a sports club
- file-text file-text file-text > calculator~ | There is one form per member. For the average age, you must open every form. | Row store: a sum reads all columns of all rows
- list-ordered*=ages > calculator | Now there is one list with all ages. You read a single list. | Column store: the query reads only the columns it needs
- user-check > list-ordered list-ordered list-ordered | A new member joins. Now you must write on every list. | Inserting one row touches every column, so column stores write in batches
Remember:
- Use a row store for orders and users, and a column store for sums over many rows. Most companies have both.
- Neighbours in a column look alike, so a column compresses very well, above all when it is sorted.
- Sort by the columns that you filter on. In random order, no part of the file can be skipped.
Quiz: 7, 8
@@ 4 | The buffer pool: hit, miss, pin, dirty, evict
Simple: Reading from disk is about a hundred times slower than reading from memory. So a database keeps the pages it uses often in its own memory, the buffer pool. The pool has limited space. When a new page comes in, an old one has to leave.
Like: An architect's table and the archive in the cellar
- user > map* map map | The plan you need lies on the table. You start at once. | Hit: the page is already in memory
- user > archive > map | Another plan is in the cellar. You walk down, but the table is full. | Miss: the page comes from disk and needs a free place
- map~ trash-2 map*=new > archive | An unchanged copy can go. A plan with new lines must go back to the cellar first. | A clean page is dropped. A dirty page must be written first
Remember:
- Going from 99% to 95% hits sounds harmless, but each page then takes three times as long on average.
- A database gets slow "suddenly" on the day when the pages in regular use no longer fit into memory.
- After a restart the pool is empty. Warm it up, or let the traffic come back slowly.
Quiz: 9, 10
@@ 5 | The write-ahead log: commit, checkpoint, crash recovery
Simple: One change can touch several pages in different places on the disk. Writing all of them at once would be slow, and a crash in the middle would leave a mess. So the database first writes the change to the end of one file, the log. The pages can follow later, because the log can repeat the change.
Like: The diary of a pharmacy
- user > notebook-pen* > check | A box is sold. The clerk writes it in the diary first, and only then says "done". | The log record is on disk before the commit is confirmed
- file-text~ file-text~ bed! | The stock lists should be updated later. But the clerk falls ill. | Crash: the changed pages were only in memory
- notebook-pen > user > file-text* | A colleague reads the diary line by line and completes the lists. | Recovery: redo each change that is missing in a page
Breaks: Recovery does more than the colleague. Changes of a transaction (a group of changes) that never committed must not count, so they are undone or stay invisible.
Remember:
- The rule: first the log record reaches the disk, then the changed page. A commit waits only for the log.
- Many commits can share one fsync. Batches are the cheapest way to faster writes.
- A checkpoint writes the changed pages to disk, so that recovery starts there and not at the beginning.
Quiz: 11, 12, 14
@@ 6 | The B+ tree at page level: searches, splits and bloat
Simple: An index finds one row among millions without reading them all. A B+ tree is an index made of pages in levels. Each level tells you which page to open next, and the lowest level holds the sorted keys. Even with 100 million rows, four steps are enough.
Like: Patient cards in a hospital
- signpost > door-open > folder* | A sign in the hall names the room. A sign in the room names the folder. | Root page, inner page, leaf page
- folder!=full > folder folder signpost*=new | A new card belongs in a full folder. The clerk makes two folders and changes the sign. | Page split: half of the entries move, and the parent gets a new key
- shuffle > folder folder folder | New cards with random numbers go into folders all over the house. | Random keys change many leaves, growing keys only the last ones
Remember:
- A lookup by a random key in a large table costs about two disk reads: the index leaf and the row.
- Random UUIDs (long random IDs) write to pages everywhere. Use ids that start with the time, such as UUID v7.
- Inserts with random keys get suddenly slow when the index outgrows memory. Then a leaf must often be read from disk first.
Quiz: 16, 17, 18
@@ 7 | The LSM tree: memtable, SSTable, Bloom filter, tombstone
Simple: Changing a file in many random places is slow. An LSM tree avoids it. It collects new data in memory, sorts it, and writes it to disk as one new file. Old files are never changed. So writing is cheap, but a read may have to look into several files.
Like: Letters in closed boxes
- mail mail mail > box* | You sort new letters on a table. When the table is full, they go into a box, and you close it. | The memtable, the table in memory, is written to disk as a sorted file, an SSTable
- box~=old box*=new | A customer sends a new address. It goes into a newer box. The old letter stays where it is. | An update adds a new value and changes no old file
- search > box*=new box!=skip box=old | You look in the newest box first. A list on each lid tells you which boxes to skip. | Reads go from new to old, and Bloom filters skip files
Breaks: The list on the lid is not exact. A Bloom filter says "certainly not here" or "maybe here", so now and then you open a box for nothing.
Remember:
- A delete is also a write. It adds a marker, the tombstone, which hides the older value.
- Bloom filters help when you ask for one exact key. They cannot help with a range of keys.
- Do not use such a database as a job queue. Each read must walk over the markers of all finished jobs.
Quiz: 19, 20, 21
@@ 8 | Compaction, amplification, and B+ tree against LSM tree
Simple: An LSM tree writes more and more files, and many of them hold outdated values. Reads get slower and the disk fills up. So a background job merges files and throws old values away. This job is called compaction. It needs a lot of disk work itself.
Like: A drawer full of price notes
- sticky-note sticky-note sticky-note > circle-help | Each price change is on a new note. To find one price, you look through all notes. | Many files: a read must ask several of them
- sticky-note sticky-note > list-checks* | In the evening you merge the notes into one list. For each product, the newest price wins. | Compaction: merge sorted files, keep the newest value
- sticky-note sticky-note sticky-note > hand! | If notes come faster than you can merge, you must say stop. | Write stall: the engine slows down or stops the writers
Remember:
- Writing less, reading less and using less space: you can improve two, and the third gets worse.
- Test an LSM database for hours. In ten minutes you do not see that compaction falls behind.
- A delete marker may go only when no older file can hold the key. Otherwise the old value comes back.
Quiz: 22, 23, 24
@@ 9 | Beyond the B+ tree: hash, inverted, spatial, BRIN and vector indexes
Simple: The usual index needs values that can stand in one sorted line. Words inside a text, places on a map or pictures with a similar meaning do not fit into such a line. For each of these questions there is another kind of index, with its own price for writing.
Like: Three ways to find a holiday photo
- tag=dog > camera camera | Which photos show a dog? A list names the photos for each word. | Inverted index: from a word to all documents that contain it
- map-pin > map*=near map~=far | Which photos were taken near the beach? You skip all areas that are far away. | Spatial index: a box around each group of points
- calendar=March > book~=Jan book*=March | Which photos are from March? Each album shows its first and last date. | BRIN: smallest and largest value for each group of pages
Breaks: The dates help only while the albums are filled in order of time. Mixed albums must all be opened, and no error tells you.
Remember:
- Name the question first, then the index: contains a word, near me, similar meaning, or a range.
- Full text indexes are expensive to write, because one document changes the list of every word in it.
- Vector indexes give approximate answers. An exact search would compare with every row.
Quiz: 25, 26
@@ 10 | MVCC in depth: which version of a row do you see?
Simple: While one user reads a row, another one may change it. To avoid waiting, the database keeps the old version and adds a new one. Each reader sees the versions that were valid at one moment. Old versions are removed when nobody can need them any more.
Like: A restaurant prints a new menu
- user > book-open=old | You sit down and get a menu. You choose from it all evening. | A snapshot: what was committed at one moment
- pencil > book-open~=old book-open*=new | The cook changes the prices. New guests get the new menu. You keep yours. | An update adds a version, and old snapshots still read the old one
- armchair!=guest > book-open=old book-open=old | Old menus go away when their last reader leaves. One guest who never leaves keeps them all. | Vacuum, the cleaning job, cannot remove versions that an old snapshot may need
Breaks: Guests only read. Two transactions that change the same row still have to wait for each other.
Remember:
- Readers and writers do not block each other. The price is garbage that must be cleaned up.
- If dead rows (old versions) do not disappear, look for an old open transaction first.
- PostgreSQL keeps old versions in the table. InnoDB changes the row in place and keeps the old values in an undo log.
Quiz: 27, 29, 30
@@ 11 | Locks, deadlock detection and serializable, from the inside
Simple: A transaction is a group of changes that belong together, and it locks each row that it changes. If another transaction wants the same row, it must wait. Sometimes two wait for each other, and nobody can go on. The database finds this circle and cancels one of them.
Like: Two builders, one hammer and one drill
- user=A hammer drill user=B | A holds the hammer and waits for the drill. B holds the drill and waits for the hammer. | Two transactions, each holds a lock that the other one wants
- user=A repeat*=circle user=B | The boss draws an arrow from each builder to the one they wait for. The arrows form a circle. | The wait-for graph: a circle is a deadlock
- user=B undo-2 > user-check*=A | Builder B must give the drill back and start again later. A can finish. | One transaction is rolled back, and its locks are free
Remember:
- After a deadlock or a serialization error (the order may be unsafe), the application must run the whole transaction again.
- InnoDB locks the index entries that it reads. An update without a useful index can lock the whole table.
- InnoDB can also lock the empty space between two keys. To avoid deadlocks there, insert first and handle a duplicate.
Quiz: 31, 32
@@ 12 | Running a query: iterators, spills, bad plans and connections
Simple: The database turns a query into a chain of small steps, such as read, filter, join and sort. Each step asks the one below it for the next row. A step that needs more memory than it may use puts data on disk, and the query gets much slower.
Like: Sorting exam papers at a school
- user > user > file-text* | You want ten papers. Each helper asks the one before for the next paper, and stops after ten. | Iterators: each step asks for one row, so LIMIT saves work
- files > table! > layers | To sort all papers, the table is too small. Piles are put on the floor and merged later. | A sort above its memory limit spills to files on disk
- users users users > table! | Fifty more helpers come to the same table. Now everybody is slower. | More active connections than the CPU cores and disks can serve
Remember:
- In PostgreSQL, `work_mem` limits the memory of each sort or hash step, not of the server. Multiply before you raise it.
- The planner chooses how to run a query. It treats two conditions as independent, so its row count can be far too low.
- A small connection pool with a short queue in front is usually faster than hundreds of active connections.
Quiz: 33, 34, 35
@@ 13 | Object storage from the inside: parts, erasure coding, consistency
Simple: Photos, videos and backups are large and rarely change. Object storage keeps each of them as one whole object under a name, and you reach it over the web. You can replace an object, but not change a part of it. The system spreads pieces over many disks, so a dead disk loses nothing.
Like: Three friends keep two numbers for you
- sticky-note=4 sticky-note=7 sticky-note*=11 | You must not forget 4 and 7. Friends keep one note each: 4, 7, and the sum 11. | Two data pieces and one calculated piece, on different disks
- sticky-note=4 sticky-note!=7 sticky-note=11 | One friend loses the note with the 7. | A disk dies, and one piece is gone
- calculator=11-4 > sticky-note*=7 | You calculate 11 minus 4, and the 7 is back. | Erasure coding: the pieces that are left rebuild the lost one
Breaks: This helps when a disk dies. If you delete the object by mistake, all pieces are gone. Versioning protects against that.
Remember:
- Erasure coding needs far less disk than three copies, but a repair must read many pieces over the network.
- Two writers can overwrite each other in silence. With `If-Match`, a write fails if the object changed since you read it.
- Parts of an upload that never finished stay and cost money. Add a rule that deletes them.
Quiz: 36, 37
@@ 14 | Backups, silent corruption and schema changes on a live table
Simple: A replica is a second copy that follows every change. It helps when a machine dies. It does not help when somebody deletes the wrong rows, because the replica deletes them too. For that you need a backup from before the mistake, and a list of all changes since then.
Like: A shopping list on two phones
- smartphone! smartphone*=list | You share a list with a friend. Your phone breaks, and the list is still on the other one. | A replica saves you when a machine dies
- trash-2 > smartphone!=empty smartphone!=empty | Your friend deletes the list by mistake. A second later it is gone on both phones. | A wrong DELETE is copied to every replica
- printer=8:00 notebook-pen > list-checks* | You take the printed list from the morning and add all changes up to the mistake. | Base backup plus archived log: go back to the second before
Remember:
- A backup that was never restored is only a hope. Restore it every week and measure the time.
- A checksum finds a damaged page. Only a second good copy can repair it.
- Before you change a live table, ask which lock it takes and if it must rewrite every row.
Quiz: 38
@@ 15 | Build a tiny storage engine: append-only log and hash index
Simple: You can build a small database that survives a crash in about 80 lines. It writes every change to the end of one file. A table in memory remembers where the newest value of each key stands. So a write touches one place, and a read needs at most one look at the disk.
Like: Four moments in the life of the file
- file-text > files* | Put: add a record to the end of the file, and note its position in memory.
- table=key > file-text* | Get: the table in memory names the position. Read only there.
- scissors > file-text! | After a crash, the last record may be half written. Cut it off.
- files > file-text*=small | Compact: copy only the newest values into a new file, then swap the files.
Remember:
- Cut off the broken end before you write again. Otherwise new records stand behind it and get lost.
- All keys must fit into memory. The values need not.
- Nearly all the time of a safe write is the fsync, so let several writes share one.
Quiz: 39
@@ 16 | Choosing storage in a system design interview
Simple: There is no best database. Each one is good at some questions and bad at others. So first describe your data: how it is read, how it is written, how large it is, and how it is deleted. Then choose, and name one number and one downside.
Like: Choosing a vehicle for a job
- clipboard-list > circle-help | You do not ask for the best vehicle. You ask what you must move, how far and how often. | The access pattern: reads, writes, size, rules, deletes
- car* > users shopping-bag luggage | For most days, one normal car does everything. | One relational database, until a number says no
- car piano > truck* | For a piano you add a truck. Now you have two vehicles to pay for and repair. | A second store needs its own backups, alerts and a data pipeline
Remember:
- Say the access pattern first and the product name last.
- Large files belong in object storage. The database keeps only the key, the size and the owner.
- Ask how data ends. If it is deleted by age, split it by time and drop whole parts.
Quiz: none
