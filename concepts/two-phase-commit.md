short: A protocol that lets several databases commit one transaction together or not at all. First everybody promises, then everybody acts. Its weak point: if the coordinator dies, the others may have to wait with locked rows.
lessons: distributed-systems/10, microservices/2, microservices/11
---
## In plain words
Five friends want to rent a boat for a weekend. The organizer calls each one: "Can you come, for sure? Keep the date free until I call again." If all say yes, she writes "we go" in her diary and calls everybody: "It is on." If one says no, she calls the others: "Cancelled." Between the two calls, nobody may plan anything else for this date.

**Two-phase commit**, or **2PC**, does this for databases. A **coordinator** asks all **participants** to prepare. Only if all vote yes does it decide to commit, and then it tells everybody the decision. The result is **atomic**: all parts commit, or none does.

## Why it exists
Inside one database, a [[transaction]] is all or nothing, because one log on one disk holds the decision. Now a ticket shop keeps its seats in one database and its parking places in another. One order needs both.

If you send COMMIT to the first and then to the second, a crash between them leaves a sold seat without a parking place. Asking twice does not help, because the first commit cannot be taken back.

The trick is a state between "open" and "committed": **prepared**. A prepared participant has checked everything and saved its changes. It can still go both ways, whatever happens to it.

## How it works
```seq
Coordinator -> Seats: prepare order 7
Coordinator -> Parking: prepare order 7
note: Each checks, locks rows, saves "prepared"
Seats --> Coordinator: yes
Parking --> Coordinator: yes
note: Coordinator saves COMMIT 7: the decision
Coordinator -> Seats: commit
Coordinator -> Parking: commit
Seats --> Coordinator: done
Parking --> Coordinator: done
```

1. **Prepare.** Each participant does its work and checks its rules. It writes the changes and the word "prepared" to its log and forces the log to disk. Then it votes yes. Its row locks stay.
2. **Decide.** If all votes are yes, the coordinator writes "commit" to its own log. With one no, or with a missing answer, it decides to abort.
3. **Commit.** It sends the decision until every participant has confirmed it.

### Who may decide what?
- **Before** its yes, a participant may abort alone, for example after a [[timeout]].
- **After** its yes, it may not. It has promised to follow the decision. If no decision arrives, it is **in doubt**, and its locks stay.
- The coordinator may abort until the decision is on its disk. After that, a commit is final.

## Worked example
One message needs 5 ms in each direction, and forcing a log to disk takes 2 ms. Seat 14A is locked when "prepare" arrives.

| Time | Event |
|---|---|
| 0 ms | The coordinator sends "prepare" |
| 5 ms | It arrives. The row of the seat is locked |
| 7 ms | "Prepared" is on disk, the yes leaves |
| 12 ms | The coordinator has all votes |
| 14 ms | The decision is on its disk, "commit" leaves |
| 19 ms | It arrives at the participants |
| 21 ms | The commit is on disk. The lock is free |

The lock was held from 5 to 21, so for **16 ms**. A local transaction holds it for about 2 ms, the time of one disk write. For a row that everybody wants, such as "free places in the car park", this means at most 1000 / 16 = **62** orders per second in place of 500. In a real SQL database it is worse: the row is locked from the `UPDATE` on, which runs before "prepare".

Now the coordinator crashes at 13 ms and restarts after 40 seconds. Both participants have said yes and wait. With 60 orders per second for this row, 40 × 60 = **2,400** orders pile up behind one lock. The [[connection-pool]] of the shop is full long before that. After the restart, the coordinator finds no decision in its log, because the crash came before 14 ms. So it tells both to abort.

## In code
A simulation with two participants in memory. The coordinator dies at three different moments, comes back, reads its log and finishes the job.

```python
class Participant:
    def __init__(self, name, free):
        self.name, self.free, self.state = name, free, "idle"

    def prepare(self):                          # the vote
        if self.free == 0:
            self.state = "aborted"              # before a yes, it may say no alone
            return False
        self.free -= 1
        self.state = "prepared"                 # a real one writes this to disk first
        return True

    def finish(self, decision):
        if self.state != "prepared":
            return                              # a repeated message changes nothing
        if decision == "aborted":
            self.free += 1
        self.state = decision

def show(when, parts):
    print(f"  {when}:", *(f"{p.name} {p.state} (free {p.free})" for p in parts))

def run(title, parking_free, crash):
    print(title)
    parts = [Participant("seat", 5), Participant("parking", parking_free)]
    log = []                                    # the coordinator's disk
    votes = [p.prepare() for p in parts]
    if crash != "before decision":
        log.append("committed" if all(votes) else "aborted")       # the decision
        for sent, p in enumerate(parts):
            if crash == "after decision" or (crash == "after one" and sent == 1):
                break                           # the coordinator dies here
            p.finish(log[0])
    if crash != "never":
        show("crash", parts)
        decision = log[0] if log else "aborted"     # nothing in the log means abort
        for p in parts:
            p.finish(decision)                  # send to all again
    show("end", parts)

run("no crash", 3, "never")
run("parking is full", 0, "never")
run("crash before the decision", 3, "before decision")
run("crash after the decision", 3, "after decision")
run("crash after one message", 3, "after one")
```

```java
import java.util.*;
import java.util.stream.*;

public class Main {
    static class Participant {
        final String name;
        int free;
        String state = "idle";
        Participant(String name, int free) { this.name = name; this.free = free; }

        boolean prepare() {                         // the vote
            if (free == 0) {
                state = "aborted";                  // before a yes, it may say no alone
                return false;
            }
            free--;
            state = "prepared";                     // a real one writes this to disk first
            return true;
        }
        void finish(String decision) {
            if (!state.equals("prepared")) return;  // a repeated message changes nothing
            if (decision.equals("aborted")) free++;
            state = decision;
        }
    }

    static void show(String when, List<Participant> parts) {
        System.out.println("  " + when + ": " + parts.stream()
            .map(p -> p.name + " " + p.state + " (free " + p.free + ")")
            .collect(Collectors.joining(" ")));
    }

    static void run(String title, int parkingFree, String crash) {
        System.out.println(title);
        var parts = List.of(new Participant("seat", 5), new Participant("parking", parkingFree));
        String log = null;                          // the coordinator's disk
        boolean allYes = true;
        for (var p : parts) allYes &= p.prepare();
        if (!crash.equals("before decision")) {
            log = allYes ? "committed" : "aborted"; // the decision
            int reached = crash.equals("after decision") ? 0 : crash.equals("after one") ? 1 : 2;
            for (var p : parts.subList(0, reached)) p.finish(log);  // then it dies
        }
        if (!crash.equals("never")) {
            show("crash", parts);
            String decision = log != null ? log : "aborted";   // nothing in the log means abort
            for (var p : parts) p.finish(decision);            // send to all again
        }
        show("end", parts);
    }

    public static void main(String[] args) {
        run("no crash", 3, "never");
        run("parking is full", 0, "never");
        run("crash before the decision", 3, "before decision");
        run("crash after the decision", 3, "after decision");
        run("crash after one message", 3, "after one");
    }
}
```

```cpp
#include <iostream>
#include <string>
#include <vector>

struct Participant {
    std::string name;
    int free;
    std::string state = "idle";

    bool prepare() {                                // the vote
        if (free == 0) {
            state = "aborted";                      // before a yes, it may say no alone
            return false;
        }
        free--;
        state = "prepared";                         // a real one writes this to disk first
        return true;
    }
    void finish(const std::string& decision) {
        if (state != "prepared") return;            // a repeated message changes nothing
        if (decision == "aborted") free++;
        state = decision;
    }
};

void show(const std::string& when, const std::vector<Participant>& parts) {
    std::cout << "  " << when << ":";
    for (auto& p : parts)
        std::cout << " " << p.name << " " << p.state << " (free " << p.free << ")";
    std::cout << "\n";
}

void run(const std::string& title, int parking_free, const std::string& crash) {
    std::cout << title << "\n";
    std::vector<Participant> parts{{"seat", 5}, {"parking", parking_free}};
    std::string log;                                // the coordinator's disk
    bool all_yes = true;
    for (auto& p : parts) all_yes = p.prepare() && all_yes;
    if (crash != "before decision") {
        log = all_yes ? "committed" : "aborted";    // the decision
        size_t reached = crash == "after decision" ? 0 : crash == "after one" ? 1 : 2;
        for (size_t i = 0; i < reached; i++) parts[i].finish(log);      // then it dies
    }
    if (crash != "never") {
        show("crash", parts);
        if (log.empty()) log = "aborted";           // nothing in the log means abort
        for (auto& p : parts) p.finish(log);        // send to all again
    }
    show("end", parts);
}

int main() {
    run("no crash", 3, "never");
    run("parking is full", 0, "never");
    run("crash before the decision", 3, "before decision");
    run("crash after the decision", 3, "after decision");
    run("crash after one message", 3, "after one");
}
```

```go
package main

import "fmt"

type Participant struct {
	name  string
	free  int
	state string
}

func (p *Participant) prepare() bool { // the vote
	if p.free == 0 {
		p.state = "aborted" // before a yes, it may say no alone
		return false
	}
	p.free--
	p.state = "prepared" // a real one writes this to disk first
	return true
}

func (p *Participant) finish(decision string) {
	if p.state != "prepared" {
		return // a repeated message changes nothing
	}
	if decision == "aborted" {
		p.free++
	}
	p.state = decision
}

func show(when string, a, b *Participant) {
	fmt.Printf("  %s: %s %s (free %d) %s %s (free %d)\n",
		when, a.name, a.state, a.free, b.name, b.state, b.free)
}

func run(title string, parkingFree int, crash string) {
	fmt.Println(title)
	seat, parking := &Participant{"seat", 5, "idle"}, &Participant{"parking", parkingFree, "idle"}
	log := "" // the coordinator's disk
	seatYes, parkingYes := seat.prepare(), parking.prepare()
	if crash != "before decision" {
		log = "aborted"
		if seatYes && parkingYes {
			log = "committed" // the decision
		}
		if crash != "after decision" {
			seat.finish(log)
			if crash != "after one" {
				parking.finish(log)
			}
		}
	}
	if crash != "never" {
		show("crash", seat, parking)
		if log == "" {
			log = "aborted" // nothing in the log means abort
		}
		seat.finish(log) // send to all again
		parking.finish(log)
	}
	show("end", seat, parking)
}

func main() {
	run("no crash", 3, "never")
	run("parking is full", 0, "never")
	run("crash before the decision", 3, "before decision")
	run("crash after the decision", 3, "after decision")
	run("crash after one message", 3, "after one")
}
```

```js
class Participant {
  state = 'idle';
  constructor(name, free) { this.name = name; this.free = free; }

  prepare() {                                   // the vote
    if (this.free === 0) {
      this.state = 'aborted';                   // before a yes, it may say no alone
      return false;
    }
    this.free--;
    this.state = 'prepared';                    // a real one writes this to disk first
    return true;
  }
  finish(decision) {
    if (this.state !== 'prepared') return;      // a repeated message changes nothing
    if (decision === 'aborted') this.free++;
    this.state = decision;
  }
}

function show(when, parts) {
  console.log(`  ${when}:`, ...parts.map((p) => `${p.name} ${p.state} (free ${p.free})`));
}

function run(title, parkingFree, crash) {
  console.log(title);
  const parts = [new Participant('seat', 5), new Participant('parking', parkingFree)];
  let log = null;                               // the coordinator's disk
  const votes = parts.map((p) => p.prepare());
  if (crash !== 'before decision') {
    log = votes.every(Boolean) ? 'committed' : 'aborted';       // the decision
    const reached = { 'after decision': 0, 'after one': 1 }[crash] ?? 2;
    for (const p of parts.slice(0, reached)) p.finish(log);     // then it dies
  }
  if (crash !== 'never') {
    show('crash', parts);
    for (const p of parts) p.finish(log ?? 'aborted');  // nothing in the log means abort
  }
  show('end', parts);
}

run('no crash', 3, 'never');
run('parking is full', 0, 'never');
run('crash before the decision', 3, 'before decision');
run('crash after the decision', 3, 'after decision');
run('crash after one message', 3, 'after one');
```

```output
no crash
  end: seat committed (free 4) parking committed (free 2)
parking is full
  end: seat aborted (free 5) parking aborted (free 0)
crash before the decision
  crash: seat prepared (free 4) parking prepared (free 2)
  end: seat aborted (free 5) parking aborted (free 3)
crash after the decision
  crash: seat prepared (free 4) parking prepared (free 2)
  end: seat committed (free 4) parking committed (free 2)
crash after one message
  crash: seat committed (free 4) parking prepared (free 2)
  end: seat committed (free 4) parking committed (free 2)
```

Look at the last case. Before the recovery, the seat is sold, but the parking place is only prepared. Real databases hide prepared changes from others, so a reader who asks both sees half an order.

**What differs between the languages.** The protocol is the same everywhere. In practice, Java has a standard interface for it, JTA with `XAResource`, and transaction managers that implement the coordinator with its log. In the other languages you mostly send the commands of the database yourself. Then you must write the coordinator's log and the recovery too, and that is the difficult part.

## What goes wrong
- **The coordinator dies after the votes.** The participants hold their locks until it returns. Its log must be on safe storage, and a standby must be able to read it.
- **Somebody commits by hand.** An operator sees blocked rows and ends the prepared transaction with a guess. If the guess differs from the log, the databases no longer fit together. Always look at the coordinator's log first.
- **A forgotten prepared transaction.** It keeps locks for days, and in PostgreSQL it also stops `VACUUM` from removing old rows. Alert on every one that is older than a few minutes.
- **2PC over many services.** All of them must be up at the same time. Four services with 99.9% each give only 99.6% together.

| Choose | When |
|---|---|
| One local transaction | The data can live in one database. Check this first |
| Two-phase commit | A few databases under your control, short transactions |
| A [[saga]] | Different services or companies, or steps that take minutes |

## One level deeper
**PostgreSQL** has the participant built in, not the coordinator:

```sql
BEGIN;
UPDATE seats SET sold = true WHERE id = '14A';
PREPARE TRANSACTION 'order-7';      -- survives a crash, keeps its locks
COMMIT PREPARED 'order-7';          -- later, also from another connection
```

The setting `max_prepared_transactions` is 0 by default, so the feature is off until you want it. Open ones are listed in `pg_prepared_xacts`.

**Less writing: presumed abort.** If the coordinator finds nothing about a transaction in its log, the answer is "aborted". So an abort needs no forced write. A participant that only read data can vote "read-only", release its locks, and skip phase two. Both ideas come from IBM's research database R* in the 1980s.

**2PC inside one server.** MySQL uses it between the InnoDB log and the binary log for replication. After a crash, a prepared transaction is committed only if the binary log contains it. Otherwise it is rolled back.

**Curing the block.** A timeout cannot help a participant in doubt. As [[failure-detection]] shows, silence does not tell you whether the coordinator is dead or only slow, and its decision may already be on disk. The participants can ask each other: if one has already committed or aborted, the others may do the same. If all that answer are in doubt, they must wait. Spanner and CockroachDB keep the decision in a replicated group with Paxos or [[raft|Raft]]. If one machine dies, another reads the decision and continues.

**The subtle point.** 2PC gives **atomic commit**, not a common view. The participants commit at slightly different moments, so a reader can see one part new and one part old. A global snapshot needs extra work, for example common timestamps. And do not mix it up with **two-phase locking** (2PL), which is about when one transaction takes and releases its locks. See [[isolation-levels]].

## Check yourself
? What are the two phases?
! Prepare: every participant saves its changes, keeps its locks, and votes. Commit: the coordinator saves its decision and sends it to all.

? Which single moment makes the transaction final?
! The moment when "commit" is on the coordinator's disk. Before that it can still abort. After that, every participant will commit, however long it takes.

? Why may a participant not abort after a timeout, once it has said yes?
! The coordinator may have decided to commit, and another participant may already have done it. An abort would break the promise and leave half a transaction.

? Every few weeks, updates of some rows in PostgreSQL hang without an end. A restart of the database does not help. What do you look for?
! A prepared transaction in `pg_prepared_xacts`. It survives a restart and keeps its locks. Probably the coordinator crashed between the phases and has no recovery. Read its log, then use `COMMIT PREPARED` or `ROLLBACK PREPARED`, and repair the recovery.
