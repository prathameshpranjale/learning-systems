short: Sharding cuts one large data set into parts and puts each part on a different server. It gives more room and more writes than one machine can offer. The price is harder queries, transactions and operations.
lessons: distributed-systems/9, system-design/3, system-design/6, sql/4
---
## In plain words
A town library grows too big for its building. The town opens a second and a third one. Books by authors A to H go to the first, I to P to the second, the rest to the third. If you know the author, you walk to one building. If you look for "all books with a red cover", you must visit all three.

**Sharding** means: split the rows of a data set by a rule, and store each part, a **shard**, on its own server. The column that the rule looks at is the **shard key**. *Partitioning* often means the same, but partitions can also lie on one server.

## Why it exists
[[replication|Replication]] puts the **same** data on several servers. That helps with reads and with crashes. But with one leader, every write still goes through one machine, and every copy needs space for everything.

At some point one machine is not enough: the disk is full, the [[db-index|indexes]] no longer fit in memory, or the write load is too high. A bigger machine helps for a while. After that, only one way is left: **different** data on different servers, so that each one handles only a part of the writes.

Sharding is the last step, not the first. Better indexes, a cache and read replicas are cheaper and easier to undo.

## How it works
### Which shard has the row?
- **By range.** Keys 1 to 1 million go to shard A, the next million to B. Neighbours stay together, so range queries are fast. But if the key grows with time, all new rows go to the last shard.
- **By hash.** A [[hash-function]] turns the key into a number, and the number decides. The keys are spread evenly. Range queries over the key must ask all shards.
- **By directory.** A table says which key lives where. Every key can be moved, but the table must always be available.

The simple rule `hash(key) % servers` has a trap: when the number of servers changes, nearly every key gets a new place. Most systems therefore take two steps. The key goes to one of many fixed **slots**, also called logical shards. A small directory maps slots to servers. The number of slots never changes, and growing means moving whole slots. Another answer to the same problem is [[consistent-hashing]].

```graph
node Key 0 1
node Slot 5 1 1
node Directory 2 1 store
node Server A 3 0 store
node Server B 3 1 store
node Server C 3 2 store
Key -> Slot 5: hash % slots
Slot 5 -> Directory: who has 5?
Directory --> Server A
Directory -> Server B: B has it
Directory --> Server C
```

### Moving a slot
1. Copy the slot to the new server while the old one still serves it.
2. Send over the changes that happened during the copy.
3. Stop writes to this slot for a moment and send the last changes.
4. Change the directory in one step, and raise its version number.
5. The old server refuses requests for this slot. A router with an old directory gets "moved" and loads the new one.

## Worked example
A homework platform for schools has 2.4 TB of data and 12,000 writes per second at the peak. Load tests show that one database server is comfortable up to 500 GB and 3,000 writes per second.

- For the space: 2,400 / 500 = 4.8, so at least 5 servers.
- For the writes: 12,000 / 3,000 = 4 servers.
- With room to grow, the team takes 8 servers and 1,024 slots. Each server has 128 slots, 300 GB and 1,500 writes per second.

A year later it grows to 10 servers. How much data must move?

| Rule | What stays | What moves |
|---|---|---|
| `hash % servers` | Only hashes with the same rest for 8 and 10: 8 of every 40, so 20% | **80%** |
| 1,024 fixed slots | Each new server gets about 102 slots, and 820 slots stay | 204 of 1,024, so **20%** |

Now the shard key. The team chose `school_id`, because nearly every page shows one school. But one online school makes 5% of all writes, which is 600 per second. The other 11,400 are spread over 10 servers, 1,140 each. The server with the large school has 1,140 + 600 = **1,740**. That still fits under 3,000. A school with 30% would not fit.

A search for a student's name over **all** schools must ask 10 servers. If each one is slow in 1% of the cases, the search is slow in 1 - 0.99^10 = **9.6%** of the cases.

## In code
A simulation with 8 slots in memory. Server C joins and takes over slots. One router still has the old directory and must learn about it.

```python
SLOTS = 8

def slot_of(key):
    h = 2166136261                              # FNV-1a, the same in every process
    for byte in key.encode():
        h = ((h ^ byte) * 16777619) & 0xFFFFFFFF
    return (h ^ (h >> 15)) % SLOTS

directory = ["A", "B"] * (SLOTS // 2)           # slot -> server
servers = {name: {} for name in "ABC"}          # server -> its slots -> number of rows
for slot, name in enumerate(directory):
    servers[name][slot] = 0
table = list(directory)                         # the router's copy, which can get old

def find(key):
    global table
    slot = slot_of(key)
    while slot not in servers[table[slot]]:     # the server itself refuses
        print(f"  {table[slot]} says: slot {slot} moved")
        table = list(directory)
    return table[slot], slot

def move(slot, target):
    old = directory[slot]
    servers[target][slot] = servers[old].pop(slot)
    directory[slot] = target                    # the one moment that decides
    print(f"  slot {slot}: {old} -> {target}")

def show():                                     # a count over all rows asks every server
    for name, slots in servers.items():
        print(f"  {name}: {len(slots)} slots, {sum(slots.values())} rows")

for n in range(1, 1001):
    name, slot = find(f"school-{n}")
    servers[name][slot] += 1
print("before")
show()
print("C takes two slots")
move(0, "C")
move(3, "C")
show()
print("reads with an old directory")
for n in (1, 4, 5):                             # one refusal repairs the whole table
    name, slot = find(f"school-{n}")
    print(f"  school-{n}: slot {slot} on {name}")
```

```java
import java.util.*;

public class Main {
    static final int SLOTS = 8;
    static final Map<String, Map<Integer, Integer>> servers = new TreeMap<>(); // slot -> rows
    static final String[] directory = new String[SLOTS];           // slot -> server
    static String[] table;                                         // the router's old copy

    static int slotOf(String key) {
        int h = 0x811C9DC5;                                        // FNV-1a
        for (char c : key.toCharArray()) h = (h ^ c) * 16777619;   // ASCII keys only
        return Integer.remainderUnsigned(h ^ (h >>> 15), SLOTS);   // never negative
    }
    static String find(String key) {
        int slot = slotOf(key);
        while (!servers.get(table[slot]).containsKey(slot)) {      // the server itself refuses
            System.out.println("  " + table[slot] + " says: slot " + slot + " moved");
            table = directory.clone();
        }
        return table[slot];
    }
    static void move(int slot, String target) {
        String old = directory[slot];
        servers.get(target).put(slot, servers.get(old).remove(slot));
        directory[slot] = target;                                  // the one moment that decides
        System.out.println("  slot " + slot + ": " + old + " -> " + target);
    }
    static void show() {                              // a count over all rows asks every server
        servers.forEach((name, slots) -> System.out.println("  " + name + ": " + slots.size()
            + " slots, " + slots.values().stream().mapToInt(i -> i).sum() + " rows"));
    }

    public static void main(String[] args) {
        for (String name : List.of("A", "B", "C")) servers.put(name, new HashMap<>());
        for (int s = 0; s < SLOTS; s++) {
            directory[s] = s % 2 == 0 ? "A" : "B";
            servers.get(directory[s]).put(s, 0);
        }
        table = directory.clone();
        for (int n = 1; n <= 1000; n++)
            servers.get(find("school-" + n)).merge(slotOf("school-" + n), 1, Integer::sum);
        System.out.println("before");
        show();
        System.out.println("C takes two slots");
        move(0, "C");
        move(3, "C");
        show();
        System.out.println("reads with an old directory");
        for (int n : new int[] {1, 4, 5}) {           // one refusal repairs the whole table
            String key = "school-" + n, name = find(key);
            System.out.println("  " + key + ": slot " + slotOf(key) + " on " + name);
        }
    }
}
```

```cpp
#include <cstdint>
#include <iostream>
#include <map>
#include <string>

constexpr int SLOTS = 8;
std::string directory = "ABABABAB", table = directory;       // slot -> server; the router's copy
std::map<char, std::map<int, int>> servers{{'A', {}}, {'B', {}}, {'C', {}}};  // slot -> rows

int slot_of(const std::string& key) {
    std::uint32_t h = 2166136261u;                           // FNV-1a, the same everywhere
    for (unsigned char c : key) h = (h ^ c) * 16777619u;
    return static_cast<int>((h ^ (h >> 15)) % SLOTS);
}
char find(const std::string& key) {
    int slot = slot_of(key);
    while (!servers[table[slot]].contains(slot)) {           // the server itself refuses
        std::cout << "  " << table[slot] << " says: slot " << slot << " moved\n";
        table = directory;
    }
    return table[slot];
}
void move_slot(int slot, char target) {
    char old = directory[slot];
    servers[target].insert(servers[old].extract(slot));
    directory[slot] = target;                                // the one moment that decides
    std::cout << "  slot " << slot << ": " << old << " -> " << target << "\n";
}
void show() {                                    // a count over all rows asks every server
    for (auto& [name, slots] : servers) {
        int rows = 0;
        for (auto& [slot, n] : slots) rows += n;
        std::cout << "  " << name << ": " << slots.size() << " slots, " << rows << " rows\n";
    }
}

int main() {
    for (int s = 0; s < SLOTS; s++) servers[directory[s]][s] = 0;
    for (int n = 1; n <= 1000; n++) {
        std::string key = "school-" + std::to_string(n);
        servers[find(key)][slot_of(key)]++;
    }
    std::cout << "before\n";
    show();
    std::cout << "C takes two slots\n";
    move_slot(0, 'C');
    move_slot(3, 'C');
    show();
    std::cout << "reads with an old directory\n";
    for (int n : {1, 4, 5}) {                    // one refusal repairs the whole table
        std::string key = "school-" + std::to_string(n);
        char name = find(key);
        std::cout << "  " << key << ": slot " << slot_of(key) << " on " << name << "\n";
    }
}
```

```go
package main

import "fmt"

var directory = [8]string{"A", "B", "A", "B", "A", "B", "A", "B"} // slot -> server
var table = directory                                             // the router's copy
var servers = map[string]map[int]int{"A": {}, "B": {}, "C": {}}   // server -> slot -> rows

func find(key string) (string, int) {
	h := uint32(2166136261) // FNV-1a, the same in every program
	for _, c := range []byte(key) {
		h = (h ^ uint32(c)) * 16777619
	}
	slot := int((h ^ (h >> 15)) % 8)
	for {
		if _, ok := servers[table[slot]][slot]; ok {
			return table[slot], slot
		}
		fmt.Printf("  %s says: slot %d moved\n", table[slot], slot) // the server itself refuses
		table = directory
	}
}

func move(slot int, target string) {
	old := directory[slot]
	servers[target][slot] = servers[old][slot]
	delete(servers[old], slot)
	directory[slot] = target // the one moment that decides
	fmt.Printf("  slot %d: %s -> %s\n", slot, old, target)
}

func show() { // a count over all rows asks every server
	for _, name := range []string{"A", "B", "C"} { // the order of a Go map is random
		rows := 0
		for _, n := range servers[name] {
			rows += n
		}
		fmt.Printf("  %s: %d slots, %d rows\n", name, len(servers[name]), rows)
	}
}

func main() {
	for slot, name := range directory {
		servers[name][slot] = 0
	}
	for n := 1; n <= 1000; n++ {
		name, slot := find(fmt.Sprintf("school-%d", n))
		servers[name][slot]++
	}
	fmt.Println("before")
	show()
	fmt.Println("C takes two slots")
	move(0, "C")
	move(3, "C")
	show()
	fmt.Println("reads with an old directory")
	for _, n := range []int{1, 4, 5} { // one refusal repairs the whole table
		name, slot := find(fmt.Sprintf("school-%d", n))
		fmt.Printf("  school-%d: slot %d on %s\n", n, slot, name)
	}
}
```

```js
const SLOTS = 8;

function slotOf(key) {
  let h = 2166136261;                              // FNV-1a, the same in every program
  for (const c of Buffer.from(key)) h = Math.imul(h ^ c, 16777619);
  return ((h ^ (h >>> 15)) >>> 0) % SLOTS;         // >>> 0 makes the number unsigned
}

const directory = [...'ABABABAB'];                 // slot -> server
const servers = { A: new Map(), B: new Map(), C: new Map() };  // slot -> number of rows
directory.forEach((name, slot) => servers[name].set(slot, 0));
let table = [...directory];                        // the router's copy, which can get old

function find(key) {
  const slot = slotOf(key);
  while (!servers[table[slot]].has(slot)) {        // the server itself refuses
    console.log(`  ${table[slot]} says: slot ${slot} moved`);
    table = [...directory];
  }
  return [table[slot], slot];
}

function move(slot, target) {
  const old = directory[slot];
  servers[target].set(slot, servers[old].get(slot));
  servers[old].delete(slot);
  directory[slot] = target;                        // the one moment that decides
  console.log(`  slot ${slot}: ${old} -> ${target}`);
}

function show() {                                  // a count over all rows asks every server
  for (const [name, slots] of Object.entries(servers)) {
    const rows = [...slots.values()].reduce((a, b) => a + b, 0);
    console.log(`  ${name}: ${slots.size} slots, ${rows} rows`);
  }
}

for (let n = 1; n <= 1000; n++) {
  const [name, slot] = find(`school-${n}`);
  servers[name].set(slot, servers[name].get(slot) + 1);
}
console.log('before');
show();
console.log('C takes two slots');
move(0, 'C');
move(3, 'C');
show();
console.log('reads with an old directory');
for (const n of [1, 4, 5]) {                       // one refusal repairs the whole table
  const [name, slot] = find(`school-${n}`);
  console.log(`  school-${n}: slot ${slot} on ${name}`);
}
```

```output
before
  A: 4 slots, 502 rows
  B: 4 slots, 498 rows
  C: 0 slots, 0 rows
C takes two slots
  slot 0: A -> C
  slot 3: B -> C
  A: 3 slots, 371 rows
  B: 3 slots, 371 rows
  C: 2 slots, 258 rows
reads with an old directory
  school-1: slot 4 on A
  B says: slot 3 moved
  school-4: slot 3 on C
  school-5: slot 0 on C
```

**What differs between the languages.** The built-in hash is not fit for sharding in most of them. Python changes the hash of a string with every start. C++ does not say which algorithm `std::hash` uses. Java's `String.hashCode()` is fixed, but can be negative, so `% 8` can give a negative slot. Choose one named algorithm, because every program that touches the data must use the same one.

## What goes wrong
- **The key is a date or a growing number, split by range.** All new rows go to one server, and the others sleep. Hash the key, or put another column in front of it.
- **One key is too big.** A hash spreads keys, not traffic. A celebrity or a very large customer stays on one server. See [[hot-key]], or give this customer a server of its own through the directory.
- **The frequent query does not contain the shard key.** Every such query asks all servers and waits for the slowest. Choose the key from the real list of queries, or keep a second copy of the data sorted by the other column.
- **A transaction touches two shards.** Now you need [[two-phase-commit]] or a [[saga]]. Give related tables the same shard key, so that all rows of one customer lie together.

| Choose | When |
|---|---|
| Hash into fixed slots | Reads by a single key, no key much hotter than the others. The usual default |
| Range | Scans over neighbours are frequent, and the key does not grow with time |
| Directory per customer | A few very large customers, or data that must stay in one country |

## One level deeper
**Redis Cluster** has 16,384 slots. A node that does not own a slot answers `MOVED` with the address of the right node, and the client updates its map. While a slot is on its way, the old node still serves the keys that it has. For a key that is not there, it answers `ASK`: "ask the new node, only this one time". The client does so and does not change its map.

**CockroachDB** splits by ranges of the key, and each range is a small [[raft|Raft]] group with its own replicas. So sharding and replication are combined: ten shards with three copies each are thirty copies to operate.

**Unique values and indexes.** A unique constraint works only inside one shard, unless it contains the shard key. A secondary index has the same choice. If it lies next to the rows, writes are cheap and searches ask everyone. If it is sharded by the indexed value, searches ask one server, but one write touches two, usually with a small delay.

**The subtle point** is the moment of the switch. Changing the directory is not enough, because some routers still have the old one. If the old server went on accepting writes, those rows would be lost. The safety comes from the old **server**, which must refuse, not from the routers. It is the same idea as [[lease-fencing|fencing]]: the place that holds the data has the last word.

## Check yourself
? What is the difference between replication and sharding?
! Replication stores the same data on several servers, for safety and more reads. Sharding stores different data on each, for more space and more writes. Large systems use both.

? You shard orders by customer. The support team searches by order number. What are your options?
! Ask all shards, which is fine for a rare query. Or keep a small table, sharded by order number, that gives the customer. Or put the slot into the order number itself, so that the router can read it.

? After a move from 4 to 5 servers with `hash % N`, the site is slow for hours, although each server has less data. Why?
! 80% of the keys changed their place. The servers copy data at full speed, and their caches are cold. With fixed slots, only about 20% would have moved.

? One of ten shards has 60% CPU load, the others have 20%. Adding two servers did not help. What do you check?
! The load per key on this shard. Probably one key or one customer is hot, and a key cannot be divided by adding servers. Cache its reads, split it into several keys, or move it to a server of its own.
