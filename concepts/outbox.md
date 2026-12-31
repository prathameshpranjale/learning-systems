short: A table in the service's own database that holds events waiting to be sent. The event is saved in the same transaction as the data, and a separate relay publishes it, so no event is lost.
lessons: microservices/11, microservices/2, distributed-systems/10, distributed-systems/11
---
## In plain words
In an old office, a letter was not carried to the post by the person who signed it. She signed the contract, put the letter into a tray called "out", and went on. Later a messenger emptied the tray. If the messenger was ill, the letters waited in the tray. None was forgotten.

The **transactional outbox** is that tray: a table in the same database as the business data. The change and the event that tells about it are saved in one transaction. A second program, the **relay**, reads the table and publishes the events to the message broker.

## Why it exists
A parking app ends a parking session. It must do two things: save the fee in its database, and tell the billing service through a [[message-queue]]. These are two systems, and no common [[transaction]] covers both. This is the **dual write problem**.

- **Save first, then publish.** The process crashes between the two. The fee is saved, but billing never hears about it. No error appears anywhere.
- **Publish first, then save.** The save fails. Billing charges a driver for a session that is still open.
- **Publish inside the transaction.** The message is sent, then the commit fails. The same problem again. In addition, the row locks wait for the broker.
- **Catch the error and try again.** This helps against a broker that says no. It does not help when your own process dies, because the memory with the message is gone.

The way out: write to **one** system only, and derive the second write from the first.

## How it works
```graph
node Parking service 0 0
node sessions 1 0 store
node outbox 1 1 store
node Relay 2 1
node Broker 3 1 queue
node Billing 3 2
Parking service -> sessions: one transaction
Parking service -> outbox: the same one
Relay -> outbox: read
Relay -> Broker: publish
Broker -> Billing
```

1. The service opens a transaction. It updates the session and inserts a row into `outbox`. It commits. Either both exist or none.
2. The relay asks for rows that are not yet published (`published_at IS NULL`), oldest first.
3. It publishes a row and waits until the broker has confirmed it.
4. It marks the row by setting `published_at`, or deletes it.

```sql
BEGIN;
UPDATE sessions SET ended_at = now(), fee_cents = 450 WHERE id = 's7' AND ended_at IS NULL;
INSERT INTO outbox (event_id, aggregate_id, type, payload)
VALUES ('e1', 's7', 'ParkingEnded', '{"session": "s7", "fee_cents": 450}');
COMMIT;
```

The table also has a column `published_at`, which is empty at first. Check the result of the `UPDATE` before the `INSERT`: if it changed 0 rows, the session had already ended, so roll back. Otherwise a repeated request creates a second event with a new ID, and the consumer cannot recognise it as a repeat.

### Two kinds of relay
- **Polling:** a loop runs a `SELECT` every few hundred milliseconds. It is simple and needs no new system.
- **Change data capture (CDC):** a tool such as Debezium reads the database's own change log, in PostgreSQL the [[wal]], and turns each new outbox row into a message. There are no extra queries, and the delay is short. But it is one more system to run.

CDC is a general technique: it can stream the changes of any table. The outbox gives it a table made for others, so that your internal columns do not become a public contract.

### What it guarantees
A crash between steps 3 and 4 means that the row is published again. So the promise is **at least once**, and the consumer must recognise a repeated `event_id`. See [[idempotency]].

## Worked example
A tempting relay remembers the last ID that it has seen and asks for `id > last`. It loses events. Two transactions take IDs from a sequence, but A is slow:

| Second | What happens | Committed rows | Relay with `id > last` |
|---|---|---|---|
| 0 | A inserts row 501, not committed | 500 | last = 500 |
| 1 | B inserts row 502 and commits | 500, 502 | |
| 2 | The relay polls | 500, 502 | publishes 502, last = 502 |
| 3 | A commits | 500, 501, 502 | |
| 4 | The relay polls | 500, 501, 502 | asks for `id > 502`: nothing |

Row 501 is never published. An ID is given out at the **insert**, but the row becomes visible at the **commit**, and the two orders differ. A relay that asks for `published_at IS NULL` finds row 501 at second 4.

Check the speed too. A relay that takes 100 rows and then sleeps 500 ms publishes at most 200 events per second. At 300 per second, it falls behind by 100 each second. The cure: sleep only when the last batch was not full.

## In code
A simulation in memory. First the naive way with a crash in the middle, then the outbox. The relay also crashes once, after publishing and before marking.

```python
sessions, outbox, broker = [], [], []         # an outbox row: [event ID, session, published]

def end_naive(session):
    sessions.append(session)
    print(f"naive {session}: saved, crash before publishing")

def end_with_outbox(session, commit=True):
    new_sessions = sessions + [session]       # the transaction works on copies
    new_outbox = outbox + [[f"e{len(outbox) + 1}", session, False]]
    if commit:                                # both appear together, or none
        sessions[:], outbox[:] = new_sessions, new_outbox
    print(f"outbox {session}: {'committed' if commit else 'rolled back'}")

def relay(crash=False):
    for row in outbox:
        if row[2]:
            continue
        broker.append((row[0], row[1]))
        if crash:
            print(f"relay: {row[0]} published, crash before marking")
            return
        row[2] = True
        print(f"relay: {row[0]} published and marked")

end_naive("s1")
print(f"sessions {len(sessions)}, messages {len(broker)}")
end_with_outbox("s2")
end_with_outbox("s3", commit=False)
end_with_outbox("s4")
relay(crash=True)
relay()                                       # the restarted relay
seen = set()
for event_id, session in broker:
    print(f"billing: {event_id} {session}", "repeat, ignored" if event_id in seen else "charged")
    seen.add(event_id)                        # in reality: same transaction as the charge
```

```java
import java.util.*;

public class Main {
    static class Row {
        final String id, session;
        boolean published = false;
        Row(String id, String session) { this.id = id; this.session = session; }
    }
    static List<String> sessions = new ArrayList<>();
    static List<Row> outbox = new ArrayList<>();
    static final List<Row> broker = new ArrayList<>();

    static void endNaive(String session) {
        sessions.add(session);
        System.out.println("naive " + session + ": saved, crash before publishing");
    }

    static void endWithOutbox(String session, boolean commit) {
        var newSessions = new ArrayList<>(sessions);        // the transaction works on copies
        var newOutbox = new ArrayList<>(outbox);
        newSessions.add(session);
        newOutbox.add(new Row("e" + (newOutbox.size() + 1), session));
        if (commit) { sessions = newSessions; outbox = newOutbox; }   // both or none
        System.out.println("outbox " + session + ": " + (commit ? "committed" : "rolled back"));
    }

    static void relay(boolean crash) {
        for (Row row : outbox) {
            if (row.published) continue;
            broker.add(row);
            System.out.print("relay: " + row.id + " published");
            if (crash) { System.out.println(", crash before marking"); return; }
            row.published = true;
            System.out.println(" and marked");
        }
    }

    public static void main(String[] args) {
        endNaive("s1");
        System.out.printf("sessions %d, messages %d%n", sessions.size(), broker.size());
        endWithOutbox("s2", true);
        endWithOutbox("s3", false);
        endWithOutbox("s4", true);
        relay(true);
        relay(false);                                       // the restarted relay
        var seen = new HashSet<String>();                   // in reality: a table in billing
        for (Row m : broker)
            System.out.println("billing: " + m.id + " " + m.session
                + (seen.add(m.id) ? " charged" : " repeat, ignored"));
    }
}
```

```cpp
#include <iostream>
#include <set>
#include <string>
#include <vector>

struct Row { std::string id, session; bool published; };
std::vector<std::string> sessions;
std::vector<Row> outbox, broker;

void end_naive(const std::string& session) {
    sessions.push_back(session);
    std::cout << "naive " << session << ": saved, crash before publishing\n";
}

void end_with_outbox(const std::string& session, bool commit = true) {
    auto new_sessions = sessions;                    // the transaction works on copies
    auto new_outbox = outbox;
    new_sessions.push_back(session);
    new_outbox.push_back({"e" + std::to_string(outbox.size() + 1), session, false});
    if (commit) {                                    // both appear together, or none
        sessions.swap(new_sessions);
        outbox.swap(new_outbox);
    }
    std::cout << "outbox " << session << (commit ? ": committed\n" : ": rolled back\n");
}

void relay(bool crash = false) {
    for (Row& row : outbox) {
        if (row.published) continue;
        broker.push_back(row);
        std::cout << "relay: " << row.id << " published";
        if (crash) { std::cout << ", crash before marking\n"; return; }
        row.published = true;
        std::cout << " and marked\n";
    }
}

int main() {
    end_naive("s1");
    std::cout << "sessions " << sessions.size() << ", messages " << broker.size() << "\n";
    end_with_outbox("s2");
    end_with_outbox("s3", false);
    end_with_outbox("s4");
    relay(true);
    relay();                                         // the restarted relay
    std::set<std::string> seen;                      // in reality: a table in billing
    for (auto& m : broker)
        std::cout << "billing: " << m.id << " " << m.session
                  << (seen.insert(m.id).second ? " charged\n" : " repeat, ignored\n");
}
```

```go
package main

import "fmt"

type row struct {
	id, session string
	published   bool
}

var sessions []string
var outbox, broker []row

func endWithOutbox(session string, commit bool) {
	newSessions := append(sessions, session) // "sessions" keeps its old length
	newOutbox := append(outbox, row{fmt.Sprint("e", len(outbox)+1), session, false})
	result := "rolled back"
	if commit { // both appear together, or none
		sessions, outbox, result = newSessions, newOutbox, "committed"
	}
	fmt.Printf("outbox %s: %s\n", session, result)
}

func relay(crash bool) {
	for i := range outbox {
		if r := &outbox[i]; !r.published { // a pointer: "for _, r" would mark a copy
			broker = append(broker, *r)
			if crash {
				fmt.Printf("relay: %s published, crash before marking\n", r.id)
				return
			}
			r.published = true
			fmt.Printf("relay: %s published and marked\n", r.id)
		}
	}
}

func main() {
	sessions = append(sessions, "s1") // the naive way
	fmt.Println("naive s1: saved, crash before publishing")
	fmt.Printf("sessions %d, messages %d\n", len(sessions), len(broker))
	endWithOutbox("s2", true)
	endWithOutbox("s3", false)
	endWithOutbox("s4", true)
	relay(true)
	relay(false)                // the restarted relay
	seen := map[string]string{} // in reality: a table in billing
	for _, m := range broker {
		if seen[m.id] == "" {
			seen[m.id] = "charged"
		} else {
			seen[m.id] = "repeat, ignored"
		}
		fmt.Printf("billing: %s %s %s\n", m.id, m.session, seen[m.id])
	}
}
```

```js
let sessions = [], outbox = [];
const broker = [];

function endNaive(session) {
  sessions.push(session);
  console.log(`naive ${session}: saved, crash before publishing`);
}

function endWithOutbox(session, commit = true) {
  const newSessions = [...sessions, session];      // the transaction works on copies
  const newOutbox = [...outbox, { id: `e${outbox.length + 1}`, session, published: false }];
  if (commit) [sessions, outbox] = [newSessions, newOutbox];   // both together, or none
  console.log(`outbox ${session}: ${commit ? 'committed' : 'rolled back'}`);
}

function relay(crash = false) {
  for (const row of outbox.filter(r => !r.published)) {
    broker.push(row);
    if (crash) {
      console.log(`relay: ${row.id} published, crash before marking`);
      return;
    }
    row.published = true;
    console.log(`relay: ${row.id} published and marked`);
  }
}

endNaive('s1');
console.log(`sessions ${sessions.length}, messages ${broker.length}`);
endWithOutbox('s2');
endWithOutbox('s3', false);
endWithOutbox('s4');
relay(true);
relay();                                           // the restarted relay
const seen = new Set();                            // in reality: a table in billing
for (const { id, session } of broker) {
  console.log(`billing: ${id} ${session}`, seen.has(id) ? 'repeat, ignored' : 'charged');
  seen.add(id);
}
```

```output
naive s1: saved, crash before publishing
sessions 1, messages 0
outbox s2: committed
outbox s3: rolled back
outbox s4: committed
relay: e1 published, crash before marking
relay: e1 published and marked
relay: e2 published and marked
billing: e1 s2 charged
billing: e1 s2 repeat, ignored
billing: e2 s4 charged
```

**What differs between the languages.** The pattern lives in SQL, so the language matters little. The danger is a framework that hides the transaction. In Spring, a call to an `@Transactional` method from another method of the same object skips the proxy, so no transaction starts. In Go and Node.js, use the transaction object for both statements. A call on the pool instead uses another connection, outside your transaction.

## What goes wrong
- **Two relays mix up the order.** Each takes one event of the same session, and "ended" is published before "started". Use one active relay, or give each relay fixed sessions.
- **The relay skips an event that fails.** Later events of the same session overtake it. Stop there, alert, and continue only after the repair.
- **The table grows for ever.** Delete published rows, or use daily partitions and drop old ones.
- **The CDC tool stands still.** PostgreSQL keeps the change log for a *replication slot* until it has been read. By default this has no limit (`max_slot_wal_keep_size` is -1), so a stopped reader can fill the disk of your main database.

| Choose | When |
|---|---|
| Polling relay | A first version, some hundreds of events per second |
| Outbox with CDC | Many services, high volume, short delay |
| No outbox | Losing an event now and then does not matter, such as a view counter |

## One level deeper
**Debezium** has a ready-made *outbox event router*. By default it expects the columns `id`, `aggregatetype`, `aggregateid`, `type` and `payload`. It uses `aggregateid` as the message key, so all events of one object go to the same partition. It ignores deletes. So the service can insert the row and delete it in the same transaction: the table stays empty, but the insert is still in the change log.

PostgreSQL can even do it without a table. `pg_logical_emit_message(true, prefix, content)` writes a message directly into the WAL. The `true` makes it part of the transaction. With `false`, it is sent even after a rollback.

**The subtle point: which order is right?** CDC delivers transactions in the order of their commits. Polling by ID delivers them in the order of the inserts. For one object, both agree if you **change the business row first and insert the event second**. The row lock then makes the second transaction wait, so it gets the higher ID. If you insert the event first, the order can be wrong.

The receiver has the same problem in reverse: it changes its data and must remember that it did. It stores the event ID in the same transaction as its change. This is called the **inbox**. Outbox plus inbox gives the effect of [[exactly-once]] processing, built from at-least-once delivery. Many [[saga]] steps are connected in this way.

## Check yourself
? What is the dual write problem?
! One action must change two systems, for example a database and a broker, without a common transaction. A crash between the two writes leaves them different, and nothing reports it.

? Can the outbox publish an event twice?
! Yes. The relay can crash after publishing and before marking the row. After the restart it publishes the row again. The consumer must recognise the event ID.

? Why not put the call to the broker inside the database transaction?
! The broker cannot take part in the rollback. If the commit fails after the message was sent, others have heard about something that never happened. The locks are also held while you wait for the network.

? The disk of the main PostgreSQL server fills up at night, although the tables do not grow. The outbox is read with CDC. What do you check?
! The replication slot of the CDC tool. If the tool is stopped or stuck, PostgreSQL keeps all WAL since its last position. Start the tool again or remove the slot, set a limit, and alert on the distance.
