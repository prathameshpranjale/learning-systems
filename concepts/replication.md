short: Replication keeps the same data on several machines. If one dies, another has a copy, and more machines can answer reads. The central question is when a write counts as safe: before or after a copy has it.
lessons: distributed-systems/4, system-design/3, caching/12, storage-engines/5
---
## In plain words
A teacher writes on the board, and two students copy every line in the same order. If the board falls down, a student still has the text. But a student who writes slowly is some lines behind. If the board falls at that moment, those lines are gone.

**Replication** does this with data. One machine, the **leader** or primary, accepts all writes. Others, the **followers** or replicas, repeat them in the same order. If the leader waits for a follower before it says "saved", that is **synchronous** replication. If it does not wait, it is **asynchronous**. The distance of a follower is the **replication lag**.

## Why it exists
A single database server is one machine with one power supply. When it dies, the service stops, and the data may be gone with it. A backup from last night helps against total loss, but it misses all of today, and restoring it takes hours. A second machine that receives every change within milliseconds solves both.

The second reason is load. Many applications read far more than they write. Copies can share the reads. They can **not** share the writes, because every copy must repeat every write. For more write capacity you need [[sharding]].

The third reason is distance. A copy near the users answers in 5 ms in place of 150 ms.

## How it works
A database already writes each change to its log before it touches the tables, the [[wal|write-ahead log]]. This log is an exact list of all changes in one order. Replication sends this list to another machine, which repeats it.

```graph
node Client 0 0 user
node Leader 1 0
node Leader log 2 0 store
node Follower log 3 0 store
node Follower data 3 1 store
Client -> Leader: write
Leader -> Leader log: 1 append
Leader log -> Follower log: 2 send
Follower log -> Follower data: 3 apply
```

Each record has a **position**, a number that only grows. PostgreSQL calls it LSN. The follower remembers the last position it has. After a broken connection it says "send me everything after 7", and it skips records that it already has.

### When does the client get its OK?
- **Asynchronous**: after step 1. Fast, and a dead follower disturbs nobody. If the leader dies before step 2, a confirmed write is lost.
- **Synchronous**: after step 2, when the follower has stored the record. Nothing confirmed is lost if that follower takes over. But each commit waits for the network, and with no follower left, commits stop.
- **One of several**: the leader waits for the fastest of two or three followers. One of them may die or be slow without stopping the writes.

### What users see on a follower
A follower that lags shows an old state. It is a correct state, but one from the past. This gives the typical complaint: "I saved my address, and the page shows the old one." The way out is to use the position. After the write, the client keeps the position of its commit. A follower may answer only when it has reached this position. Otherwise the leader answers.

## Worked example
A follower can apply 8,000 records per second. Normally the leader writes 2,000 per second, and the lag is close to zero. Now a job runs for 60 seconds and raises the rate to 20,000 per second.

| Moment | Written by the leader | Applied by the follower | Behind |
|---|---|---|---|
| 0 s | 0 | 0 | 0 |
| 30 s | 600,000 | 240,000 | 360,000 |
| 60 s, the job ends | 1,200,000 | 480,000 | 720,000 |
| 120 s | 1,320,000 | 960,000 | 360,000 |
| 180 s | 1,440,000 | 1,440,000 | 0 |

After the job, the follower gains 8,000 - 2,000 = 6,000 records per second. It needs 720,000 / 6,000 = 120 s to catch up. So a job of one minute gives old reads for three minutes. The record written at second 60 becomes visible only 720,000 / 8,000 = 90 s later.

If the job were limited to 7,000 records per second in total, the follower would never fall behind.

## In code
A simulation. The leader writes ten new prices, but the connection breaks after record 7. In sync mode, writes 8 to 10 wait without an OK. In async mode they are confirmed, and the follower then answers reads, with and without a required position.

```python
class Follower:
    def __init__(self):
        self.pos, self.price = 0, 0

    def receive(self, records):             # returns (applied, skipped)
        applied = 0
        for pos, price in records:
            if pos == self.pos + 1:         # only the next record, never twice
                self.pos, self.price = pos, price
                applied += 1
        return applied, len(records) - applied

    def read(self, needs):
        if self.pos < needs:
            return f"follower is at {self.pos}, ask the leader"
        return f"price {self.price}"

def run(name, sync):
    log, follower, confirmed = [], Follower(), 0
    for pos in range(1, 11):
        log.append((pos, 100 + pos))
        if pos <= 7:                        # the line is broken after 7
            follower.receive(log[-1:])
        if not sync or follower.pos == pos:
            confirmed = pos                 # the client gets its OK
    lost = [str(p) for p, _ in log if follower.pos < p <= confirmed]
    print(f"{name}: confirmed {confirmed}, follower has {follower.pos}, "
          f"lost if the leader dies: {' '.join(lost) or 'none'}")
    return log, follower

run("sync", True)
log, follower = run("async", False)
print("read, any position:", follower.read(0))
print("read, position 10:", follower.read(10))
applied, skipped = follower.receive(log[4:])
print(f"records 5 to 10 arrive: {applied} applied, {skipped} skipped")
print("read, position 10:", follower.read(10))
```

```java
import java.util.*;
import java.util.stream.*;

public class Main {
    record Rec(int pos, int price) {}

    static class Follower {
        int pos = 0, price = 0;

        int receive(List<Rec> records) {        // returns how many were applied
            int applied = 0;
            for (Rec r : records) {
                if (r.pos() != pos + 1) continue;   // only the next record, never twice
                pos = r.pos();
                price = r.price();
                applied++;
            }
            return applied;
        }
        String read(int needs) {
            return pos < needs ? "follower is at " + pos + ", ask the leader" : "price " + price;
        }
    }

    static void run(String name, boolean sync, List<Rec> log, Follower follower) {
        int confirmed = 0;
        for (int pos = 1; pos <= 10; pos++) {
            log.add(new Rec(pos, 100 + pos));
            if (pos <= 7) follower.receive(List.of(log.getLast()));     // line broken after 7
            if (!sync || follower.pos == pos) confirmed = pos;          // the client gets its OK
        }
        String lost = IntStream.rangeClosed(follower.pos + 1, confirmed)
            .mapToObj(String::valueOf).collect(Collectors.joining(" "));
        System.out.println(name + ": confirmed " + confirmed + ", follower has " + follower.pos
            + ", lost if the leader dies: " + (lost.isEmpty() ? "none" : lost));
    }

    public static void main(String[] args) {
        run("sync", true, new ArrayList<>(), new Follower());
        var log = new ArrayList<Rec>();
        var follower = new Follower();
        run("async", false, log, follower);
        System.out.println("read, any position: " + follower.read(0));
        System.out.println("read, position 10: " + follower.read(10));
        var late = log.subList(4, 10);
        int applied = follower.receive(late);
        System.out.println("records 5 to 10 arrive: " + applied + " applied, "
            + (late.size() - applied) + " skipped");
        System.out.println("read, position 10: " + follower.read(10));
    }
}
```

```cpp
#include <iostream>
#include <span>
#include <string>
#include <vector>

struct Rec { int pos, price; };

struct Follower {
    int pos = 0, price = 0;

    int receive(std::span<const Rec> records) {     // returns how many were applied
        int applied = 0;
        for (auto& r : records) {
            if (r.pos != pos + 1) continue;         // only the next record, never twice
            pos = r.pos;
            price = r.price;
            applied++;
        }
        return applied;
    }
    std::string read(int needs) const {
        if (pos < needs) return "follower is at " + std::to_string(pos) + ", ask the leader";
        return "price " + std::to_string(price);
    }
};

void run(const std::string& name, bool sync, std::vector<Rec>& log, Follower& follower) {
    int confirmed = 0;
    for (int pos = 1; pos <= 10; pos++) {
        log.push_back({pos, 100 + pos});
        if (pos <= 7) follower.receive(std::span(log).last(1));     // the line is broken after 7
        if (!sync || follower.pos == pos) confirmed = pos;          // the client gets its OK
    }
    std::string lost;
    for (int p = follower.pos + 1; p <= confirmed; p++) lost += " " + std::to_string(p);
    std::cout << name << ": confirmed " << confirmed << ", follower has " << follower.pos
              << ", lost if the leader dies:" << (lost.empty() ? " none" : lost) << "\n";
}

int main() {
    std::vector<Rec> sync_log, log;
    Follower sync_follower, follower;
    run("sync", true, sync_log, sync_follower);
    run("async", false, log, follower);
    std::cout << "read, any position: " << follower.read(0) << "\n";
    std::cout << "read, position 10: " << follower.read(10) << "\n";
    int applied = follower.receive(std::span(log).subspan(4));
    std::cout << "records 5 to 10 arrive: " << applied << " applied, " << 6 - applied
              << " skipped\n";
    std::cout << "read, position 10: " << follower.read(10) << "\n";
}
```

```go
package main

import "fmt"

type Rec struct{ pos, price int }

type Follower struct{ pos, price int }

// Receive returns how many records were applied
func (f *Follower) Receive(records []Rec) (applied int) {
	for _, r := range records {
		if r.pos == f.pos+1 { // only the next record, never twice
			f.pos, f.price = r.pos, r.price
			applied++
		}
	}
	return applied
}

func (f *Follower) Read(needs int) string {
	if f.pos < needs {
		return fmt.Sprintf("follower is at %d, ask the leader", f.pos)
	}
	return fmt.Sprintf("price %d", f.price)
}

func run(name string, sync bool) (log []Rec, f *Follower) {
	f = &Follower{}
	confirmed, lost := 0, ""
	for pos := 1; pos <= 10; pos++ {
		log = append(log, Rec{pos, 100 + pos})
		if pos <= 7 { // the line is broken after 7
			f.Receive(log[pos-1:])
		}
		if !sync || f.pos == pos {
			confirmed = pos // the client gets its OK
		}
	}
	for p := f.pos + 1; p <= confirmed; p++ {
		lost += fmt.Sprintf(" %d", p)
	}
	if lost == "" {
		lost = " none"
	}
	fmt.Printf("%s: confirmed %d, follower has %d, lost if the leader dies:%s\n",
		name, confirmed, f.pos, lost)
	return log, f
}

func main() {
	run("sync", true)
	log, f := run("async", false)
	fmt.Println("read, any position:", f.Read(0))
	fmt.Println("read, position 10:", f.Read(10))
	applied := f.Receive(log[4:])
	fmt.Printf("records 5 to 10 arrive: %d applied, %d skipped\n", applied, 6-applied)
	fmt.Println("read, position 10:", f.Read(10))
}
```

```js
class Follower {
  pos = 0;
  price = 0;

  receive(records) { // returns how many were applied
    let applied = 0;
    for (const r of records) {
      if (r.pos !== this.pos + 1) continue; // only the next record, never twice
      this.pos = r.pos;
      this.price = r.price;
      applied++;
    }
    return applied;
  }
  read(needs) {
    if (this.pos < needs) return `follower is at ${this.pos}, ask the leader`;
    return `price ${this.price}`;
  }
}

function run(name, sync) {
  const log = [], follower = new Follower();
  let confirmed = 0;
  for (let pos = 1; pos <= 10; pos++) {
    log.push({ pos, price: 100 + pos });
    if (pos <= 7) follower.receive(log.slice(-1));       // the line is broken after 7
    if (!sync || follower.pos === pos) confirmed = pos;  // the client gets its OK
  }
  const lost = log.slice(follower.pos, confirmed).map(r => r.pos).join(' ') || 'none';
  console.log(`${name}: confirmed ${confirmed}, follower has ${follower.pos}, `
    + `lost if the leader dies: ${lost}`);
  return { log, follower };
}

run('sync', true);
const { log, follower } = run('async', false);
console.log('read, any position:', follower.read(0));
console.log('read, position 10:', follower.read(10));
const applied = follower.receive(log.slice(4));
console.log(`records 5 to 10 arrive: ${applied} applied, ${6 - applied} skipped`);
console.log('read, position 10:', follower.read(10));
```

```output
sync: confirmed 7, follower has 7, lost if the leader dies: none
async: confirmed 10, follower has 7, lost if the leader dies: 8 9 10
read, any position: price 107
read, position 10: follower is at 7, ask the leader
records 5 to 10 arrive: 3 applied, 3 skipped
read, position 10: price 110
```

**What differs between the languages.** The late batch is a view in Java (`subList`), C++ (`span`) and Go (a slice), but a copy in Python and JavaScript. A view is cheap, but it still points into the leader's log. If a follower in the same process keeps it, a later change of the log can change or break it. A real network always copies.

## What goes wrong
- **A user does not see their own write.** The read went to a follower that lags. Read from the leader for some seconds after a write, or pass the position.
- **A value appears and disappears.** Two page loads reach two followers with different lag. Bind each user to one follower.
- **The leader's disk fills up.** A PostgreSQL replication slot keeps the log for a follower that is away, by default without a limit. Set `max_slot_wal_keep_size` and raise an alarm for it.
- **Replication is taken for a backup.** A wrong `DELETE` reaches every copy within milliseconds. You also need backups that go back in time.
- **The last follower was carrying load.** All reads run on one follower, it dies, and the leader now gets everything. Plan the capacity for one missing machine.

| Choose | When |
|---|---|
| Asynchronous | Losing the last second is acceptable, or the copy is on another continent |
| Synchronous, one of several | Orders and payments, with copies in nearby zones |
| Reads from followers | The page may show a state that is some seconds old |

## One level deeper
**"Has it" and "shows it" are different.** PostgreSQL replicates asynchronously until you name a standby in `synchronous_standby_names`. The default `synchronous_commit = on` then waits until that standby has **flushed** the record to disk. No confirmed write is lost, but a read there can still be old, because the record is not applied yet. Only `remote_apply` waits for that.

**What is in the log?** PostgreSQL's streaming replication sends changes of disk blocks, so the standby is an exact copy and needs the same major version. MySQL sends a separate log, the binlog, by default with the changed rows. That works between different versions too.

**Why followers fall behind.** The leader runs many transactions in parallel. A PostgreSQL standby applies the log with one process. MySQL can apply with several workers, but transactions that depend on each other must still keep their order. A long query on the standby is another reason: it needs row versions that the log wants to remove. PostgreSQL waits up to 30 s by default (`max_standby_streaming_delay`) and then cancels the query.

**Silent change of the promise.** MySQL's semi-synchronous mode waits for a replica only for a limited time, 10 s by default. Then it continues asynchronously. PostgreSQL never does this: commits wait. It is a choice between lost data and a standstill.

**How to measure lag.** Compare positions, not only seconds. In `pg_stat_replication`, look for the step where the positions fall behind. If `sent_lsn` is far behind the leader's own position, the leader cannot send fast enough. A gap from `sent_lsn` to `write_lsn` points to the network, from there to `flush_lsn` to the disk of the standby, and from there to `replay_lsn` to the apply step.

A copy alone does not keep the service running. Somebody must notice the crash and choose the new leader. That is [[failover]].

## Check yourself
? What does replication improve, and what does it not improve?
! It improves availability and read capacity. It does not improve write capacity, because each copy repeats every write. It also does not replace backups.

? A leader with asynchronous replication writes 500 records per second and is 0.3 s ahead of its follower. The leader burns down. What is lost?
! About 500 x 0.3 = 150 confirmed writes. The clients got an OK for them.

? You switch to synchronous replication, and a user still sees an old value on a replica. Why?
! The replica has stored the record but has not applied it yet. Wait for the apply step (`remote_apply`), pass a position with the read, or read from the leader.

? With one synchronous follower, all writes stop on Sunday at 04:00. The leader is healthy. What happened?
! The follower was not reachable, for example during its own update. The leader keeps its promise and waits. Use two followers and wait for any one of them.

? Lag grows each night from 02:00 to 02:30 and is gone at 03:00. What do you suspect?
! A batch job that writes faster than the follower can apply. Split it into small parts and pause when the lag passes a limit.
