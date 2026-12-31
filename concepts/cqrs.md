short: CQRS uses one model for changes and other models for reading. Event sourcing goes further: it stores every change as an event, and all current values are computed from these events.
lessons: microservices/2, microservices/19, distributed-systems/12
---
## In plain words
A shop keeps a cash book. Every sale and every refund is one line, in order, and no line is ever changed. The owner also has a small board on the wall: "sales per day". The board is quick to read, and if somebody wipes it, she writes it again from the book.

**CQRS** (command query responsibility segregation) means that changes go through one model and reads go to other models, built for the questions that people ask. **Event sourcing** means that the stored truth is the list of changes, like the cash book, and not the current value. The board is a **read model**. The two ideas fit together, but you can use each alone.

## Why it exists
One set of tables must often serve two very different needs.

- **Changes** need rules: "a member cannot spend more points than she has". Small, normalized tables make this easy and safe.
- **Reads** need speed and shape: "show my balance, my last ten bookings and my level on one page". This wants joined and sorted data. See [[denormalization]].

With one model, each new page adds joins and indexes, and each index makes the changes slower. When the data also lies in several services, there is no join at all.

Event sourcing answers another problem. A row with `points = 70` says what is true now. It cannot say why. When a customer complains, or when a bug has written wrong values, the history is lost.

## How it works
```graph
node App 0 0.5 user
node Write model 1 0
node Event store 2 0 store
node Projector 3 0.5
node Read model 2 1 store
App -> Write model: command
Write model -> Event store: append
Event store -> Projector
Projector -> Read model: update
App -> Read model: query
```

1. A **command** asks for a change: "spend 30 points".
2. The write model checks the rules against its own, current data. It may refuse.
3. If it accepts, it stores the change. With event sourcing, this is a new event at the end of the member's stream: `PointsSpent 30`. An event is a fact in the past and is never changed.
4. A **projector** reads the events in order and updates one or more read models. It remembers its position, as a reader of an [[event-log]] does.
5. Queries read only the read model.

Step 4 happens a little later than step 3. So a read model is usually slightly old. This is [[eventual-consistency]], and the user may notice it.

### Read model and materialized view
A database can also store the result of a query as a table: a **materialized view**. It is a read model inside one database. In PostgreSQL it stays old until you run `REFRESH MATERIALIZED VIEW`, which computes the whole query again. An event-fed read model changes only the rows that an event touches, and it can live in another system, such as a search index.

## Worked example
A member's stream of loyalty points:

| Version | Event | Balance after it |
|---|---|---|
| 1 | Earned 100 | 100 |
| 2 | Spent 30 | 70 |
| 3 | Earned 50 | 120 |
| 4 | Spent 80 | 40 |

The balance is not stored anywhere. It is 100 - 30 + 50 - 80 = **40**.

**Two commands at once.** Both devices of a family read version 4 with balance 40. Each wants to spend 30.

1. Device A appends with "expected version 4". The stream is at 4, so the event becomes version 5. The balance is 10.
2. Device B also says "expected version 4". The stream is now at 5: refused.
3. Device B reads again, sees 10 points, and the rule says no.

Without the version check, the balance would be -20. This is [[optimistic-locking]] on a stream.

**A new question.** The marketing team asks how many points were ever spent. With a balance column nobody could answer. Here you replay the events: 30 + 80 = **110**, with the data from the first day on.

## In code
A simulation with one event list for two members. The projector runs only when it is called, so you can see the read model fall behind and catch up. At the end, a new read model is built from event 0.

```python
events = []                                   # the only truth: (member, change)
balance, position = {}, 0                     # a read model and how far it has read

def spend_or_earn(member, change, expected):
    mine = [c for m, c in events if m == member]
    if len(mine) != expected:                 # somebody else was faster
        result = f"conflict, version is {len(mine)}"
    elif sum(mine) + change < 0:              # the rule uses the events, not the read model
        result = f"refused, only {sum(mine)} points"
    else:
        events.append((member, change))
        result = f"version {expected + 1}"
    print(f"{member} {change:+d}: {result}")

def project():
    global position
    for member, change in events[position:]:
        balance[member] = balance.get(member, 0) + change
        position += 1

def show():
    line = " ".join(f"{m}={balance[m]}" for m in sorted(balance))
    print(f"read model: {line}, {len(events) - position} behind")

spend_or_earn("ana", 100, 0)
spend_or_earn("ben", 70, 0)
project()
spend_or_earn("ana", -30, 1)
spend_or_earn("ana", -50, 1)                  # a second device with an old version
spend_or_earn("ana", -90, 2)
show()                                        # still the old balance
project()
show()
spent = {"ana": 0, "ben": 0}                  # a new question, answered from event 0
for member, change in events:
    spent[member] += max(0, -change)
print(f"spent so far: ana={spent['ana']} ben={spent['ben']}")
```

```java
import java.util.*;

public class Main {
    record Event(String member, int change) {}
    static final List<Event> events = new ArrayList<>();             // the only truth
    static final Map<String, Integer> balance = new TreeMap<>();     // a read model
    static int position = 0;                                         // how far it has read

    static void spendOrEarn(String member, int change, int expected) {
        int version = 0, points = 0;
        for (Event e : events)
            if (e.member().equals(member)) { version++; points += e.change(); }
        String result;
        if (version != expected) {                                   // somebody else was faster
            result = "conflict, version is " + version;
        } else if (points + change < 0) {                            // uses the events
            result = "refused, only " + points + " points";
        } else {
            events.add(new Event(member, change));
            result = "version " + (expected + 1);
        }
        System.out.printf("%s %+d: %s%n", member, change, result);
    }

    static void project() {
        for (; position < events.size(); position++) {
            Event e = events.get(position);
            balance.merge(e.member(), e.change(), Integer::sum);
        }
    }

    static void show() {
        var line = new StringJoiner(" ");
        balance.forEach((m, p) -> line.add(m + "=" + p));
        System.out.println("read model: " + line + ", " + (events.size() - position) + " behind");
    }

    public static void main(String[] args) {
        spendOrEarn("ana", 100, 0);
        spendOrEarn("ben", 70, 0);
        project();
        spendOrEarn("ana", -30, 1);
        spendOrEarn("ana", -50, 1);                    // a second device with an old version
        spendOrEarn("ana", -90, 2);
        show();                                        // still the old balance
        project();
        show();
        var spent = new HashMap<>(Map.of("ana", 0, "ben", 0));       // a new question, from event 0
        for (Event e : events) spent.merge(e.member(), Math.max(0, -e.change()), Integer::sum);
        System.out.println("spent so far: ana=" + spent.get("ana") + " ben=" + spent.get("ben"));
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <map>
#include <string>
#include <vector>

struct Event { const std::string member; const int change; };
std::vector<Event> events;                    // the only truth
std::map<std::string, int> balance;           // a read model
size_t position = 0;                          // how far it has read

void spend_or_earn(const std::string& member, int change, int expected) {
    int version = 0, points = 0;
    for (auto& e : events)
        if (e.member == member) { version++; points += e.change; }
    std::cout << member << " " << std::showpos << change << std::noshowpos << ": ";
    if (version != expected) {                // somebody else was faster
        std::cout << "conflict, version is " << version << "\n";
    } else if (points + change < 0) {         // the rule uses the events, not the read model
        std::cout << "refused, only " << points << " points\n";
    } else {
        events.push_back({member, change});
        std::cout << "version " << expected + 1 << "\n";
    }
}

void project() {
    for (; position < events.size(); position++)
        balance[events[position].member] += events[position].change;
}

void show() {
    std::cout << "read model:";
    for (auto& [member, points] : balance) std::cout << " " << member << "=" << points;
    std::cout << ", " << events.size() - position << " behind\n";
}

int main() {
    spend_or_earn("ana", 100, 0);
    spend_or_earn("ben", 70, 0);
    project();
    spend_or_earn("ana", -30, 1);
    spend_or_earn("ana", -50, 1);             // a second device with an old version
    spend_or_earn("ana", -90, 2);
    show();                                   // still the old balance
    project();
    show();
    std::map<std::string, int> spent;         // a new question, answered from event 0
    for (auto& e : events) spent[e.member] += std::max(0, -e.change);
    std::cout << "spent so far: ana=" << spent["ana"] << " ben=" << spent["ben"] << "\n";
}
```

```go
package main

import "fmt"

type event struct {
	member string
	change int
}

var events, view, pos = []event{}, map[string]int{}, 0 // truth, read model, its position

func spendOrEarn(member string, change, expected int) {
	version, points := 0, 0
	for _, e := range events {
		if e.member == member {
			version, points = version+1, points+e.change
		}
	}
	result := fmt.Sprint("version ", expected+1)
	if version != expected { // somebody else was faster
		result = fmt.Sprint("conflict, version is ", version)
	} else if points+change < 0 { // the rule uses the events, not the read model
		result = fmt.Sprintf("refused, only %d points", points)
	} else {
		events = append(events, event{member, change})
	}
	fmt.Printf("%s %+d: %s\n", member, change, result)
}

func project() {
	for ; pos < len(events); pos++ {
		view[events[pos].member] += events[pos].change
	}
}

func show() {
	fmt.Printf("read model: ana=%d ben=%d, %d behind\n", view["ana"], view["ben"], len(events)-pos)
}

func main() {
	spendOrEarn("ana", 100, 0)
	spendOrEarn("ben", 70, 0)
	project()
	spendOrEarn("ana", -30, 1)
	spendOrEarn("ana", -50, 1) // a second device with an old version
	spendOrEarn("ana", -90, 2)
	show() // still the old balance
	project()
	show()
	spent := map[string]int{} // a new question, answered from event 0
	for _, e := range events {
		spent[e.member] += max(0, -e.change)
	}
	fmt.Printf("spent so far: ana=%d ben=%d\n", spent["ana"], spent["ben"])
}
```

```js
const events = [];                            // the only truth: { member, change }
const balance = {};                           // a read model
let position = 0;                             // how far it has read

function spendOrEarn(member, change, expected) {
  const mine = events.filter(e => e.member === member);
  const points = mine.reduce((sum, e) => sum + e.change, 0);
  let result = `version ${expected + 1}`;
  if (mine.length !== expected) {             // somebody else was faster
    result = `conflict, version is ${mine.length}`;
  } else if (points + change < 0) {           // the rule uses the events, not the read model
    result = `refused, only ${points} points`;
  } else {
    events.push(Object.freeze({ member, change }));   // an event never changes
  }
  console.log(`${member} ${change > 0 ? '+' : ''}${change}: ${result}`);
}

function project() {
  for (; position < events.length; position++) {
    const { member, change } = events[position];
    balance[member] = (balance[member] ?? 0) + change;
  }
}

function show() {
  const line = Object.keys(balance).sort().map(m => `${m}=${balance[m]}`).join(' ');
  console.log(`read model: ${line}, ${events.length - position} behind`);
}

spendOrEarn('ana', 100, 0);
spendOrEarn('ben', 70, 0);
project();
spendOrEarn('ana', -30, 1);
spendOrEarn('ana', -50, 1);                   // a second device with an old version
spendOrEarn('ana', -90, 2);
show();                                       // still the old balance
project();
show();
const spent = { ana: 0, ben: 0 };             // a new question, answered from event 0
for (const e of events) spent[e.member] += Math.max(0, -e.change);
console.log(`spent so far: ana=${spent.ana} ben=${spent.ben}`);
```

```output
ana +100: version 1
ben +70: version 1
ana -30: version 2
ana -50: conflict, version is 2
ana -90: refused, only 70 points
read model: ana=100 ben=70, 1 behind
read model: ana=70 ben=70, 0 behind
spent so far: ana=30 ben=0
```

**What differs between the languages.** Events must not change after they are stored. A Java `record` has final fields, a Python tuple cannot be changed, C++ has `const` members, and JavaScript needs `Object.freeze`, which protects only the first level. Go has no constant fields, so there it is a rule for the team. In all of them, the check and the append must be one atomic step. In a database, a unique key on `(stream_id, version)` does this.

## What goes wrong
- **"I saved it, but I do not see it."** The user changes her name, the page reloads from the read model, and the old name appears. Show the new value from the answer of the command, or wait until the read model has reached that event.
- **The write side asks the read model.** The rule "enough points" is checked against old data, and members spend points twice. Commands use only the write model.
- **An event arrives twice.** The projector adds 100 points again. Store the position in the same transaction as the read model, or skip versions that are already done.
- **A replay sends emails.** Rebuilding a read model must not repeat side effects. Keep the code that acts apart from the code that computes.
- **Old events have an old shape.** `PointsEarned` from three years ago has no `reason` field. Events live for ever, so the code must read all old versions.

| Choose | When |
|---|---|
| One model | Most applications: forms, lists, a normal load |
| CQRS alone | Reads differ strongly from writes, or join several services |
| CQRS and event sourcing | History is part of the business: accounts, bookings, audits |

## One level deeper
**Snapshots.** A stream with 50,000 events is slow to add up at each command. So systems store the state at, say, version 49,900 and read only the 100 events after it. A snapshot is a cache. You can delete it at any time.

**Rebuild without a break.** To change a read model, build the new one next to the old one. Let its projector read from event 0 until it has caught up. Then switch the queries and drop the old table. There is no migration of data, and going back is easy.

**You already use it.** PostgreSQL writes each change to its [[wal]] first, and the tables follow. A replica is built from this log. An [[lsm-tree]] also appends first and sorts later. A difference: databases throw their log away after a time, while an event store keeps it.

**The subtle point: deleting personal data.** "Events never change" and "the user has the right to be forgotten" contradict each other. Common answers are to keep personal data outside the events and store only an ID, or to encrypt it with one key per person and destroy the key. Decide this before the first event is stored.

CQRS without event sourcing is often enough: normal tables, an [[outbox]], and a read model that is fed from it.

## Check yourself
? What is the difference between CQRS and event sourcing?
! CQRS separates the model for changes from the models for reads. Event sourcing is about storage: you keep all changes as events and compute the state from them. Each can be used without the other.

? What is a read model?
! Data prepared for certain queries, such as one row per page of the app. It is computed from the write side, can be deleted and rebuilt, and is usually a little old.

? Two commands for the same account arrive at the same moment. How does an event store prevent a wrong balance?
! Each command appends with the version that it has read. The store accepts only one event for each next version. The second command gets a conflict, reads again, and checks the rule again.

? After a release, every balance on the web page is exactly twice too high. The events are correct. What happened, and how do you repair it?
! The projector has probably read all events a second time into a table that was not empty, for example after its position was reset. Build a new, empty read model from event 0 and switch to it. To prevent it, store the position together with the data in one transaction.
