short: Redis keeps its data in memory, so a restart would lose everything. RDB saves a full snapshot from time to time. AOF writes every change to a log. Both differ in what a crash can lose and in what they cost.
lessons: caching/12, storage-engines/1
---
## In plain words
You play a long board game and may have to stop at any moment. You can take a **photo** of the board every ten minutes. One picture is enough to set up the game again, but all moves after the last photo are lost. Or you can **write down every move**. Then you lose almost nothing, but you must repeat all moves to restore the game.

Redis offers both. An **RDB** file is the photo: a compact copy of all data at one moment. The **AOF** (append-only file) is the notebook: a log of all commands that changed the data.

## Why it exists
All the [[redis-structures]] live in memory, and memory is empty after a restart. For a pure cache this sounds harmless, because the database still has the data. But an empty cache sends every request to the database at once, and the database may not survive that. If Redis holds sessions, counters or a job queue, there is often no second copy at all.

Writing each change to its place on disk before answering would destroy the speed, because a safe write to disk takes much longer than the command itself. So Redis lets you choose how much you may lose, and what you pay for it.

## How it works
### RDB: the snapshot
Writing 12 GB takes a while, and the clients cannot wait. So Redis lets the operating system do the difficult part:

1. Redis calls `fork()`. This creates a child process that sees the same memory. Nothing is copied yet, except the page tables, the lists that say where each page of memory is.
2. The child writes all data to a temporary file. The parent continues to serve clients.
3. When the parent changes a page, the kernel copies this one page first. The child still sees the old content. This is [[copy-on-write]].
4. The child renames the finished file over the old one, in one step. A crash in the middle leaves the old file intact.

By default Redis saves after 1 hour if at least 1 key changed, after 5 minutes with 100 changes, and after 1 minute with 10,000 changes.

### AOF: the log
The AOF is off by default (`appendonly no`). When it is on, each write command goes to the end of a file:

```seq
Client -> Redis: INCR visits
note: Redis changes the memory
Redis -> Kernel: write the command to the file
Redis --> Client: 42
note: At most once per second, a background thread asks
Redis -> Kernel: fsync
Kernel -> Disk: now it is really stored
```

`write` only gives the bytes to the kernel. They wait in the [[page-cache]] in memory. Only **fsync** forces them to the disk. The setting `appendfsync` decides when:

- `always`: before the client gets its answer. Safest and slowest.
- `everysec`: about once per second. The default.
- `no`: whenever the kernel wants, often up to 30 seconds later.

### The rewrite
A counter that was raised a million times has a million lines in the log, but only one value. So a child process sometimes writes a new, short file with the current data. By default this happens when the file has doubled since the last rewrite and has at least 64 MB.

## Worked example
A Redis has 12 GB of data and gets 2,000 writes per second. Writing a snapshot takes 40 seconds. With the default rules, the next one starts about 60 seconds after the last one has *ended*. The power fails just before the second file is complete:

```timeline
unit s
Snapshot 1: 0-40 good file, data of second 0
Pause: 40-100 60 s rule
Snapshot 2: 100-140! not complete, useless
```

A file contains the data of the moment of its fork, not of its end. So the last good file is 40 + 60 + 40 = 140 seconds behind.

| Setting | What survives | Lost writes |
|---|---|---|
| No persistence | Nothing | All data |
| RDB only | The data of 140 seconds ago | 2,000 × 140 = 280,000 |
| AOF `everysec` | All but about the last second | About 2,000 |
| AOF `always` | Every confirmed write | 0 |

What does each cost?

- **The fork.** 12 GB are about 3.1 million pages of 4 KB. Each needs an entry of 8 bytes, so Redis copies about 25 MB of page tables. All clients wait during this copy.
- **Memory during the snapshot.** If each of the 2,000 × 40 = 80,000 writes changes one page, and always a different one: 80,000 × 4 KB = 320 MB extra.
- **The log.** With 60 bytes per command: 2,000 × 60 = 120 KB per second, about 10 GB per day. Without a rewrite, the log is soon larger than the data.

## In code
This is a simulation in memory. 37 increments go to three keys. The snapshot is taken after 20 commands, and `fsync` runs after every 10 commands. Then the power fails. The program restores the data in three ways. At the end it rewrites the log.

```python
def show(name, data, total):
    text = " ".join(f"{k}={data[k]}" for k in sorted(data))
    print(f"{name}: {text}, lost {total - sum(data.values())}")

def replay(log):
    data = {}
    for command, key, number in log:
        if command == "INCRBY":
            data[key] = data.get(key, 0) + number
        else:                                # SET
            data[key] = number
    return data

memory, log, snapshot, on_disk = {}, [], {}, 0
for i in range(37):
    key = "abc"[i % 3]
    memory[key] = memory.get(key, 0) + 1     # first change the memory
    log.append(("INCRBY", key, 1))           # then write the log
    if len(log) == 20:
        snapshot = dict(memory)              # a copy: later changes do not touch it
    if len(log) % 10 == 0:
        on_disk = len(log)                   # fsync: everything until here is safe

show("in memory", memory, 37)
show("snapshot only", snapshot, 37)
show("log, fsync every 10", replay(log[:on_disk]), 37)
show("log, fsync always", replay(log), 37)

short = [("SET", key, memory[key]) for key in sorted(memory)]
same = "yes" if replay(short) == memory else "no"
print(f"rewrite: {len(log)} commands become {len(short)}, same data: {same}")
```

```java
import java.util.*;
import java.util.stream.*;

public class Main {
    record Command(String name, String key, int number) {}

    static void show(String name, Map<String, Integer> data, int total) {
        String text = data.entrySet().stream()
            .map(e -> e.getKey() + "=" + e.getValue()).collect(Collectors.joining(" "));
        int sum = data.values().stream().mapToInt(Integer::intValue).sum();
        System.out.println(name + ": " + text + ", lost " + (total - sum));
    }
    static Map<String, Integer> replay(List<Command> log) {
        var data = new TreeMap<String, Integer>();
        for (Command c : log) {
            if (c.name().equals("INCRBY")) data.merge(c.key(), c.number(), Integer::sum);
            else data.put(c.key(), c.number());          // SET
        }
        return data;
    }

    public static void main(String[] args) {
        var memory = new TreeMap<String, Integer>();     // sorted by key
        Map<String, Integer> snapshot = Map.of();
        var log = new ArrayList<Command>();
        int onDisk = 0;
        for (int i = 0; i < 37; i++) {
            String key = List.of("a", "b", "c").get(i % 3);
            memory.merge(key, 1, Integer::sum);          // first change the memory
            log.add(new Command("INCRBY", key, 1));      // then write the log
            if (log.size() == 20)
                snapshot = new TreeMap<>(memory);        // a copy: later changes do not touch it
            if (log.size() % 10 == 0) onDisk = log.size(); // fsync: until here it is safe
        }
        show("in memory", memory, 37);
        show("snapshot only", snapshot, 37);
        show("log, fsync every 10", replay(log.subList(0, onDisk)), 37);
        show("log, fsync always", replay(log), 37);

        var rewritten = new ArrayList<Command>();
        memory.forEach((key, value) -> rewritten.add(new Command("SET", key, value)));
        String same = replay(rewritten).equals(memory) ? "yes" : "no";
        System.out.println("rewrite: " + log.size() + " commands become " + rewritten.size()
            + ", same data: " + same);
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <string>
#include <vector>

struct Command { std::string name, key; int number; };
using Data = std::map<std::string, int>;                 // sorted by key

void show(const std::string& name, const Data& data, int total) {
    std::cout << name << ":";
    for (auto& [key, value] : data) {
        std::cout << " " << key << "=" << value;
        total -= value;
    }
    std::cout << ", lost " << total << "\n";
}

Data replay(const std::vector<Command>& log, size_t count) {
    Data data;
    for (size_t i = 0; i < count; i++) {
        if (log[i].name == "INCRBY") data[log[i].key] += log[i].number;
        else data[log[i].key] = log[i].number;           // SET
    }
    return data;
}

int main() {
    Data memory, snapshot;
    std::vector<Command> log;
    size_t on_disk = 0;
    for (int i = 0; i < 37; i++) {
        std::string key(1, "abc"[i % 3]);
        memory[key]++;                                   // first change the memory
        log.push_back({"INCRBY", key, 1});               // then write the log
        if (log.size() == 20) snapshot = memory;         // a copy: later changes do not touch it
        if (log.size() % 10 == 0) on_disk = log.size();  // fsync: until here it is safe
    }
    show("in memory", memory, 37);
    show("snapshot only", snapshot, 37);
    show("log, fsync every 10", replay(log, on_disk), 37);
    show("log, fsync always", replay(log, log.size()), 37);

    std::vector<Command> rewritten;
    for (auto& [key, value] : memory) rewritten.push_back({"SET", key, value});
    bool same = replay(rewritten, rewritten.size()) == memory;
    std::cout << "rewrite: " << log.size() << " commands become " << rewritten.size()
              << ", same data: " << (same ? "yes" : "no") << "\n";
}
```

```go
package main

import (
	"fmt"
	"maps"
)

type Command struct {
	name, key string
	number    int
}

func show(name string, d map[string]int, total int) {
	lost := total - d["a"] - d["b"] - d["c"]
	fmt.Printf("%s: a=%d b=%d c=%d, lost %d\n", name, d["a"], d["b"], d["c"], lost)
}

func replay(log []Command) map[string]int {
	data := map[string]int{}
	for _, c := range log {
		if c.name == "INCRBY" {
			data[c.key] += c.number
		} else { // SET
			data[c.key] = c.number
		}
	}
	return data
}

func main() {
	memory, snapshot := map[string]int{}, map[string]int{}
	var log, rewritten []Command
	onDisk := 0
	for i := 0; i < 37; i++ {
		key := string("abc"[i%3])
		memory[key]++                                // first change the memory
		log = append(log, Command{"INCRBY", key, 1}) // then write the log
		if len(log) == 20 {
			snapshot = maps.Clone(memory) // a copy: later changes do not touch it
		}
		if len(log)%10 == 0 {
			onDisk = len(log) // fsync: everything until here is safe
		}
	}
	show("in memory", memory, 37)
	show("snapshot only", snapshot, 37)
	show("log, fsync every 10", replay(log[:onDisk]), 37)
	show("log, fsync always", replay(log), 37)

	for key, value := range memory {
		rewritten = append(rewritten, Command{"SET", key, value})
	}
	same := map[bool]string{true: "yes", false: "no"}[maps.Equal(replay(rewritten), memory)]
	fmt.Printf("rewrite: %d commands become %d, same data: %s\n", len(log), len(rewritten), same)
}
```

```js
const text = data => [...data].sort().map(([k, v]) => `${k}=${v}`).join(' ');

function show(name, data, total) {
  const sum = [...data.values()].reduce((a, b) => a + b, 0);
  console.log(`${name}: ${text(data)}, lost ${total - sum}`);
}
function replay(log) {
  const data = new Map();
  for (const [command, key, number] of log) {
    if (command === 'INCRBY') data.set(key, (data.get(key) ?? 0) + number);
    else data.set(key, number);               // SET
  }
  return data;
}

const memory = new Map(), log = [];
let snapshot = new Map(), onDisk = 0;
for (let i = 0; i < 37; i++) {
  const key = 'abc'[i % 3];
  memory.set(key, (memory.get(key) ?? 0) + 1); // first change the memory
  log.push(['INCRBY', key, 1]);                // then write the log
  if (log.length === 20) snapshot = new Map(memory); // a copy: later changes do not touch it
  if (log.length % 10 === 0) onDisk = log.length;    // fsync: everything until here is safe
}
show('in memory', memory, 37);
show('snapshot only', snapshot, 37);
show('log, fsync every 10', replay(log.slice(0, onDisk)), 37);
show('log, fsync always', replay(log), 37);

const rewritten = [...memory].map(([key, value]) => ['SET', key, value]);
const same = text(replay(rewritten)) === text(memory) ? 'yes' : 'no';
console.log(`rewrite: ${log.length} commands become ${rewritten.length}, same data: ${same}`);
```

```output
in memory: a=13 b=12 c=12, lost 0
snapshot only: a=7 b=7 c=6, lost 17
log, fsync every 10: a=10 b=10 c=10, lost 7
log, fsync always: a=13 b=12 c=12, lost 0
rewrite: 37 commands become 3, same data: yes
```

**What differs between the languages.** The snapshot must be a real copy. In C++, `snapshot = memory` copies the map. In Python, Java, Go and JavaScript the same line would only copy a reference, and the "snapshot" would continue to change. So these four need `dict(...)`, `new TreeMap<>(...)`, `maps.Clone` and `new Map(...)`. All five copy the full data at once. Redis avoids that with `fork` and copy-on-write.

## What goes wrong
- **Memory runs out during a snapshot.** Many changed pages are copied, and the kernel stops Redis. See [[oom-killer]]. Leave free memory on the machine, about a third.
- **Short pauses every few minutes.** The fork of a large instance blocks all clients. Look at `latest_fork_usec` in `INFO`. Use smaller instances, or take snapshots on a replica.
- **AOF is switched on in the file, then Redis restarts.** Redis then looks for an AOF, finds none, and can start empty. On a running server, use `CONFIG SET appendonly yes` first, wait for the first rewrite, and then change the file.
- **The backup is on the same disk.** Copy RDB files to another machine.

| Choose | When |
|---|---|
| Nothing | A pure cache, and the database survives a cold start |
| RDB | Minutes of loss are fine. Good for backups and a warm start |
| AOF `everysec` plus RDB | Sessions, counters, queues |
| A database as the source of truth | Money, orders |

## One level deeper
**AOF is not a classic write-ahead log.** A database with a [[wal]] writes the log *before* it changes the data pages on disk. Redis executes the command first and appends it afterwards. So it logs only commands that worked and needs no check beforehand. The reply is normally sent after the write to the file. With `always`, Redis runs one `fsync` for all commands of one round of the event loop, so many clients share its cost.

**"One second" is not a hard limit.** With `everysec`, a slow disk may still be busy with the last `fsync`. Redis then holds back its next write for up to two seconds, but it still answers the clients. After that it writes anyway, and this write can block the main thread. So a slow disk first increases the possible loss, and then the latency for everybody.

**A process crash is not a power failure.** If only Redis dies, the kernel still has the written bytes and stores them. Only commands that Redis had not yet passed on with `write` are gone. If the machine loses power, everything since the last `fsync` is gone.

**The two formats are combined today.** Since Redis 7.0 the AOF consists of several files: a base file, usually in RDB format, and small files with the commands since then. So loading is fast. If both RDB and AOF exist, Redis loads the AOF, because it is more complete.

Persistence does not protect against a dead machine. For that you need [[replication]], which in Redis is asynchronous and can also lose the last writes.

## Check yourself
? What is the difference between RDB and AOF in one sentence each?
! RDB is a compact copy of all data at one moment, so a crash loses everything after it. AOF is a log of all changes, so a crash loses only what was not yet forced to disk.

? How can Redis write a snapshot while it continues to change the data?
! It forks a child process. Both share the same memory pages. When the parent changes a page, the kernel copies this page first, so the child still sees the state at the moment of the fork.

? A Redis with 20 GB of data runs on a machine with 24 GB. It dies sometimes, always during a snapshot. Why?
! While the child writes, every page that the parent changes exists twice. With many writes, more than the free 4 GB are needed, and the kernel kills the process. Use a larger machine or a smaller data set.

? `appendfsync everysec` is on, and Redis crashes through a bug. The machine keeps running. How much is lost?
! Almost nothing. The commands were already given to the kernel with `write`, and the kernel stores them later. The loss of about a second belongs to a power failure or a crash of the whole machine.
