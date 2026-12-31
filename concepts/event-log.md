short: A log is a list of records that only grows at the end. Readers do not remove anything: each remembers how far it has read. Kafka spreads such logs over many servers and uses them to carry events.
lessons: microservices/9, distributed-systems/12, system-design/7, microservices/12
---
## In plain words
Think of a ship's logbook. The crew writes each new line below the last one, and nobody erases old lines. The captain and the engineer both read the book, each with a bookmark. If the captain reads slowly, the engineer is not disturbed. If the captain wants to check yesterday, she moves her bookmark back.

An **event log** is an append-only list of records in which every record has a fixed number, and every reader keeps its own position. **Kafka** is the best-known server for such logs. It cuts each log into parts and stores copies on several machines.

## Why it exists
A classic [[message-queue]] gives a message to one worker and deletes it after the work is done. That is right for jobs such as "resize this image". It is wrong for facts such as "Amy played song A", because many teams want the same fact:

- The billing team pays the artists.
- The charts team counts plays.
- A new team wants to train a model next month, with data from last month.

With a queue, each team needs its own copy, and the new team finds nothing, because the old messages are gone.

A log solves both problems. The record is stored once and stays for a set time. A reader costs almost nothing: one number, its position. After a bug fix, a reader can read the data again.

## How it works
- A **topic** is a named log, such as `plays`. It is split into **partitions**. Each partition is a separate log with one leading server, so this is [[sharding]].
- The **offset** is the number of a record inside its partition: 0, 1, 2 and so on. It never changes.
- A **consumer group** is a set of programs that share the work under one name. Each partition is read by one member of the group.
- Each group stores its own **committed offset** per partition: the next record it wants to read.

```graph
node Player 0 1 user
node Partition 0 1 0 queue
node Partition 1 1 1 queue
node Partition 2 1 2 queue
node billing A 2 0
node billing B 2 1.5
Player -> Partition 0: key amy
Player -> Partition 1: key bob
Player -> Partition 2: key eve
Partition 0 -> billing A
Partition 1 -> billing B
Partition 2 -> billing B
```

### Writing
1. The producer computes `hash(key) % partitions`. The same key always gives the same partition, so all events of one user stay in order. See [[hash-function]].
2. The server that leads this partition adds the record at the end. Other servers copy it ([[replication]]).
3. When enough copies exist, the producer gets its answer.

### Reading
1. The consumer asks: "give me records of partition 0 from offset 41".
2. It does its work with them.
3. It commits the new offset. After a crash, the next reader starts there.

Order is guaranteed **inside one partition only**. Between two partitions there is no "before".

## Worked example
The topic `plays` has 6 partitions and receives 3,000 records per second, spread evenly: 500 per partition. One consumer can handle 800 per second. A team starts 4 consumers, because 4 x 800 = 3,200 is more than 3,000. The charts still fall behind. Why?

A partition cannot be divided between two members. So the 6 partitions are given out as 2, 2, 1, 1:

| Consumer | Partitions | Arrives per second | Can handle | Result |
|---|---|---|---|---|
| 1 | 2 | 1,000 | 800 | 200 behind each second |
| 2 | 2 | 1,000 | 800 | 200 behind each second |
| 3 | 1 | 500 | 800 | keeps up |
| 4 | 1 | 500 | 800 | keeps up |

The number of records that are written but not yet processed is the **lag**. After 10 minutes, consumers 1 and 2 each have a lag of 200 x 600 = 120,000 records, which is 60,000 per partition.

Now the team starts 6 consumers. Each has one partition: 500 arrive, 800 are handled, so 300 per second are left to catch up. 60,000 / 300 = **200 seconds**, and the lag is gone.

## In code
This is a simulation in memory: three partitions, two groups, and a consumer that crashes after its work but before its commit. The hash is a simple sum of the bytes, so that all languages choose the same partition.

```python
log = [[], [], []]                       # three partitions
committed = {"billing": [0, 0, 0], "charts": [0, 0, 0]}

def append(user, song):
    p = sum(user.encode()) % len(log)    # same key, same partition
    log[p].append(song)
    print(f"{user} {song} -> partition {p} offset {len(log[p]) - 1}")

def read(group, p, limit, crash=False):
    start = committed[group][p]
    batch = log[p][start:start + limit]  # reading removes nothing
    end = "crash, no commit"
    if not crash:
        committed[group][p] = start + len(batch)
        end = f"commit {committed[group][p]}"
    print(f"{group} partition {p} from {start}: {' '.join(batch)} ({end})")

def lag(group):
    behind = sum(len(part) - c for part, c in zip(log, committed[group]))
    print(f"{group} lag {behind}")

for event in ["amy A", "bob B", "amy C", "eve D", "amy E", "bob F", "eve G"]:
    append(*event.split())
read("billing", 0, 2, crash=True)
read("billing", 0, 10)                   # A and C are processed twice
read("billing", 1, 10)
lag("billing")
lag("charts")
read("charts", 0, 10)                    # the other group still finds everything
```

```java
import java.util.*;

public class Main {
    static final List<List<String>> log = List.of(
        new ArrayList<>(), new ArrayList<>(), new ArrayList<>());        // three partitions
    static final Map<String, int[]> committed =
        Map.of("billing", new int[3], "charts", new int[3]);

    static void append(String user, String song) {
        int p = user.chars().sum() % log.size();                         // same key, same partition
        log.get(p).add(song);
        System.out.printf("%s %s -> partition %d offset %d%n",
            user, song, p, log.get(p).size() - 1);
    }

    static void read(String group, int p, int limit, boolean crash) {
        int start = committed.get(group)[p];
        int stop = Math.min(start + limit, log.get(p).size());
        List<String> batch = log.get(p).subList(start, stop);            // reading removes nothing
        String end = "crash, no commit";
        if (!crash) {
            committed.get(group)[p] = stop;
            end = "commit " + stop;
        }
        System.out.printf("%s partition %d from %d: %s (%s)%n",
            group, p, start, String.join(" ", batch), end);
    }

    static void lag(String group) {
        int behind = 0;
        int[] done = committed.get(group);
        for (int p = 0; p < 3; p++) behind += log.get(p).size() - done[p];
        System.out.println(group + " lag " + behind);
    }

    public static void main(String[] args) {
        for (String e : "amy A,bob B,amy C,eve D,amy E,bob F,eve G".split(","))
            append(e.split(" ")[0], e.split(" ")[1]);
        read("billing", 0, 2, true);
        read("billing", 0, 10, false);                          // A and C are processed twice
        read("billing", 1, 10, false);
        lag("billing");
        lag("charts");
        read("charts", 0, 10, false);                                    // still finds everything
    }
}
```

```cpp
#include <algorithm>
#include <array>
#include <iostream>
#include <map>
#include <string>
#include <vector>

std::array<std::vector<std::string>, 3> logs;             // three partitions
std::map<std::string, std::array<size_t, 3>> committed;   // group -> next offset per partition

void append(const std::string& user, const std::string& song) {
    size_t p = 0;
    for (unsigned char c : user) p += c;
    p %= logs.size();                                     // same key, same partition
    logs[p].push_back(song);
    std::cout << user << " " << song << " -> partition " << p
              << " offset " << logs[p].size() - 1 << "\n";
}

void read(const std::string& group, size_t p, size_t limit, bool crash = false) {
    size_t start = committed[group][p];
    size_t stop = std::min(start + limit, logs[p].size());
    std::cout << group << " partition " << p << " from " << start << ":";
    for (size_t i = start; i < stop; i++) std::cout << " " << logs[p][i];   // removes nothing
    if (crash) { std::cout << " (crash, no commit)\n"; return; }
    committed[group][p] = stop;
    std::cout << " (commit " << stop << ")\n";
}

void lag(const std::string& group) {
    size_t behind = 0;
    for (size_t p = 0; p < logs.size(); p++) behind += logs[p].size() - committed[group][p];
    std::cout << group << " lag " << behind << "\n";
}

int main() {
    append("amy", "A"); append("bob", "B"); append("amy", "C"); append("eve", "D");
    append("amy", "E"); append("bob", "F"); append("eve", "G");
    read("billing", 0, 2, true);
    read("billing", 0, 10);                               // A and C are processed twice
    read("billing", 1, 10);
    lag("billing");
    lag("charts");
    read("charts", 0, 10);                                // the other group still finds everything
}
```

```go
package main

import (
	"fmt"
	"strings"
)

var log [3][]string                 // three partitions
var committed = map[string]*[3]int{ // group -> next offset per partition
	"billing": {}, "charts": {},
}

func add(user, song string) {
	p := 0
	for _, b := range []byte(user) {
		p += int(b)
	}
	p %= len(log) // same key, same partition
	log[p] = append(log[p], song)
	fmt.Printf("%s %s -> partition %d offset %d\n", user, song, p, len(log[p])-1)
}

func read(group string, p, limit int, crash bool) {
	start := committed[group][p]
	stop := min(start+limit, len(log[p]))
	end := "crash, no commit"
	if !crash {
		committed[group][p] = stop
		end = fmt.Sprint("commit ", stop)
	}
	batch := strings.Join(log[p][start:stop], " ") // reading removes nothing
	fmt.Printf("%s partition %d from %d: %s (%s)\n", group, p, start, batch, end)
}

func lag(group string) {
	behind := 0
	for p := range log {
		behind += len(log[p]) - committed[group][p]
	}
	fmt.Println(group, "lag", behind)
}

func main() {
	for _, e := range []string{"amy A", "bob B", "amy C", "eve D", "amy E", "bob F", "eve G"} {
		user, song, _ := strings.Cut(e, " ")
		add(user, song)
	}
	read("billing", 0, 2, true)
	read("billing", 0, 10, false) // A and C are processed twice
	read("billing", 1, 10, false)
	lag("billing")
	lag("charts")
	read("charts", 0, 10, false) // the other group still finds everything
}
```

```js
const log = [[], [], []];                          // three partitions
const committed = { billing: [0, 0, 0], charts: [0, 0, 0] };

function append(user, song) {
  const p = [...Buffer.from(user)].reduce((a, b) => a + b) % log.length; // same key, same partition
  log[p].push(song);
  console.log(`${user} ${song} -> partition ${p} offset ${log[p].length - 1}`);
}

function read(group, p, limit, crash = false) {
  const start = committed[group][p];
  const batch = log[p].slice(start, start + limit); // reading removes nothing
  let end = 'crash, no commit';
  if (!crash) {
    committed[group][p] = start + batch.length;
    end = `commit ${committed[group][p]}`;
  }
  console.log(`${group} partition ${p} from ${start}: ${batch.join(' ')} (${end})`);
}

function lag(group) {
  const behind = log.reduce((sum, part, p) => sum + part.length - committed[group][p], 0);
  console.log(`${group} lag ${behind}`);
}

const events = ['amy A', 'bob B', 'amy C', 'eve D', 'amy E', 'bob F', 'eve G'];
for (const e of events) append(...e.split(' '));
read('billing', 0, 2, true);
read('billing', 0, 10);                            // A and C are processed twice
read('billing', 1, 10);
lag('billing');
lag('charts');
read('charts', 0, 10);                             // the other group still finds everything
```

```output
amy A -> partition 0 offset 0
bob B -> partition 1 offset 0
amy C -> partition 0 offset 1
eve D -> partition 2 offset 0
amy E -> partition 0 offset 2
bob F -> partition 1 offset 1
eve G -> partition 2 offset 1
billing partition 0 from 0: A C (crash, no commit)
billing partition 0 from 0: A C E (commit 3)
billing partition 1 from 0: B F (commit 2)
billing lag 2
charts lag 7
charts partition 0 from 0: A C E (commit 3)
```

**What differs between the languages.** Never use the built-in hash of a language to choose a partition: Python changes the hash of strings at every start, and Go hides its map hash. Even real Kafka clients differ: the Java client uses murmur2, while librdkafka, the C library under many other clients, uses CRC32 by default. Two services that write the same key can then choose different partitions, until you set the same partitioner in both.

## What goes wrong
- **More consumers than partitions.** The extra ones get nothing. Choose the number of partitions for the peak, with some room.
- **Adding partitions later.** `hash % 6` and `hash % 8` differ, so new events of a user can be read before older ones. Plan early, or move to a new topic.
- **One famous key.** All events of one very large customer land in one partition. More consumers do not help. See [[hot-key]].
- **A new group sees nothing.** Without a committed offset, `auto.offset.reset` decides, and its default is `latest`: only new records. Set `earliest` if the group needs the history.
- **A reader is away too long.** Kafka deletes records after 7 days by default. It also forgets the committed offsets of a group that has had no members for 7 days. So a group that was stopped for 8 days starts like a new one: with `latest`, it silently skips everything that was written while it was away. Alert on lag in time, not only in records, and store data for longer than your longest break.

| Choose | When |
|---|---|
| Event log | Several readers, replay, order per key |
| Queue | Independent jobs, one ack and one retry per message |

## One level deeper
**On disk**, a partition is a folder of segment files of 1 GiB each by default. Writes go to the end of the newest file, through the [[page-cache]]. Deleting old data means deleting whole files, so it costs almost nothing.

**The subtle point: an offset is a position, not a list of finished records.** "Commit 5" says that everything before 5 is done. A consumer group cannot say "3 failed, but 4 is done". This one fact explains most of Kafka's behaviour:

- One bad record blocks its partition, until you move it to a [[dead-letter-queue]].
- If you process records of one partition in parallel, you may commit only up to the oldest unfinished one.
- After a crash, whole groups of records come again. So consumers need [[idempotency]]. What is possible beyond that is described in [[exactly-once]].

In return, the server stores one number per partition and group, not a state per message. Kafka keeps these numbers in a log too, the topic `__consumer_offsets`.

**Share groups**, ready for production since Kafka 4.2, make the other choice. Several consumers read the same partition and confirm each record alone, and the server counts the tries (5 at most by default). The price: the order is no longer kept.

**Compaction** is a second way to clean up: Kafka keeps at least the newest record of each key and drops older ones. A new service can then load the current state by reading from the start.

## Check yourself
? What is the difference between a queue and an event log?
! A queue removes a message when a worker has finished it. A log keeps the record for a set time, and each reader group stores its own position. So many groups can read the same data, and they can read it again.

? Two events have offsets 7 and 9, in different partitions. Which came first?
! You cannot know from the offsets. They count inside one partition only. If the order matters, both events need the same key, so that they go to the same partition.

? The lag of one partition grows, while the other five are at zero. What do you suspect?
! Either one record fails and is tried again and again, or one key sends far more data than others. If the committed offset stands still, it is the bad record. If it moves slowly, look for a hot key.

? Why does Kafka usually deliver at least once, and not exactly once?
! The consumer does its work, then commits. A crash between the two means that the next reader does the work again. The other order would lose records. So you accept repeats and make the work safe to repeat.
