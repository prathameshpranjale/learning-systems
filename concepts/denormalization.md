short: Denormalization stores a copy of a fact on purpose, so that a read becomes cheap. Every copy must then be kept correct. NoSQL modelling builds on the same trade.
lessons: sql/15, sql/4, sql/14
---
## In plain words
A hotel keeps all bookings in one big book at the front desk. The kitchen needs the number of guests for breakfast. It could send somebody to count in the book each morning. In place of this, the desk writes the number on a board in the kitchen. Reading is now instant. But when a guest leaves early, somebody must also change the board.

**Denormalization** means that you store a fact a second time, in the form in which it will be read. You pay with extra work on each write, and with the risk that the copy becomes wrong.

## Why it exists
[[normalization]] stores each fact once. This makes writes safe, but a read must collect the parts again. Usually this is cheap: a few index lookups per row. It becomes a problem in three cases:

- **Many more reads than writes.** The same join runs 5,000 times per second for data that changes once per day.
- **A big calculation per read.** A dashboard adds up ten million rows for one number.
- **The parts live on different servers.** After [[sharding]], a join must cross the network, or is not possible at all.

The last case explains most NoSQL databases. They spread data over many servers by a key. A request with one key goes to one server and stays fast at any size. A general join would touch many servers, so these databases limit it or do not offer it. The data must be put together **before** the read.

## How it works
There is one **source of truth** and one or more copies made from it. The first design question is always: who updates the copy, and when?

```graph
node App 0 0.5 user
node Tables 1.5 0 store
node Read copy 1.5 1 store
App -> Tables: write the fact
App -> Read copy: read, one lookup
Tables --> Read copy: update the copy
```

| Way to update | Copy is correct | Cost |
|---|---|---|
| In the same [[transaction]] | Always, if every write path does it | Each write is slower and holds more locks |
| By a database trigger | Always | Same, and the work is hidden from the code |
| By events after the commit, see [[outbox]] | A moment later | More parts, and readers see old data |
| By a scheduled rebuild | As old as the last run | Simple, but wasteful for big tables |

Common forms of copies are a column from another table, a counter or total, a complete table for one screen, and a [[cache-aside|cache]]. They all follow the same rules.

### Modelling for a NoSQL database
1. **List the questions first.** "Show the open tickets of a team, newest first" is a question. "Tickets" is not.
2. **Give each question a key.** The partition key selects the server, the sort key gives the order inside the partition.
3. **Store the answer in the shape of the question.** If two questions need different keys, store the data twice.

```cells
Partition team#1: *ticket 905 Ines, *ticket 903 Omar, ticket 871 Ines
Partition team#2: ticket 904 Lena, ticket 880 Lena
Partition ticket#905: details, comment 1, comment 2
```

The first question reads the start of one partition. The names stand inside the entries, because there is no join to fetch them.

## Worked example
A help desk has 10 million tickets, 300 agents and 20 teams. A list shows 50 tickets with the names of agent and team. It is opened 200 times per second.

| | Join on read | Names copied into the ticket |
|---|---|---|
| Rows for one list | 50 tickets + 50 agents + 50 teams = 150 | 50 |
| Rows per second | 200 x 150 = 30,000 | 200 x 50 = 10,000 |
| Rename a team with 500,000 tickets | 1 row | 1 + 500,000 rows |
| Extra space at 40 bytes per ticket | 0 | 10 million x 40 = 400 MB |

The copy saves 20,000 row reads per second. If a team is renamed twice per year, that is a good trade. But notice: 30,000 lookups per second for rows that are all in memory is no problem for one server. Measure before you copy.

Now copy a field that changes often: "agent last seen", updated each minute. With 300 agents and on average 10 million / 300, about 33,000 tickets each, every minute brings 10 million row updates. That is about 167,000 per second. Never copy a value that changes often into many rows.

Compare **reads x saved work** with **writes x number of copies**.

## In code
A simulation with six tickets. It counts the rows that are touched. Then a script "forgets" the copies, and a check compares every copy with the source and repairs it.

```python
teams = {1: "Core", 2: "Mobile"}
agents = {1: ("Ines", 1), 2: ("Omar", 1), 3: ("Lena", 2)}       # id -> name, team
tickets = {1: 1, 2: 2, 3: 1, 4: 3, 5: 2, 6: 3}                   # ticket -> agent
touched = 0

def build(ticket):                       # the join: three rows for one line
    global touched
    touched += 3
    name, team = agents[tickets[ticket]]
    return f"{name}/{teams[team]}"

cards = {t: build(t) for t in tickets}   # the copy, made for one screen

def rename_team(team, name):             # source and copies change together
    global touched
    teams[team] = name
    touched += 1
    for t, agent in tickets.items():
        if agents[agent][1] == team:
            cards[t] = f"{agents[agent][0]}/{name}"
            touched += 1

def reconcile():
    wrong = [t for t in tickets if cards[t] != build(t)]
    for t in wrong:
        cards[t] = build(t)
    return wrong

touched = 0
joined = [build(t) for t in tickets]
print("list with join: rows", touched)
print("list from copy: rows", len(cards), "same", "yes" if joined == list(cards.values()) else "no")
touched = 0
rename_team(1, "Platform")
print("rename team: rows", touched)
agents[3] = ("Lena K", 2)                # a script changes the source and forgets the copy
print("ticket 4 shows", cards[4], "but should show", build(4))
print("repaired:", *reconcile())
print("second run repairs", len(reconcile()))
```

```java
import java.util.*;

public class Main {
    record Agent(String name, int team) {}
    static final Map<Integer, String> teams = new TreeMap<>(Map.of(1, "Core", 2, "Mobile"));
    static final Map<Integer, Agent> agents = new TreeMap<>(Map.of(
        1, new Agent("Ines", 1), 2, new Agent("Omar", 1), 3, new Agent("Lena", 2)));
    static final Map<Integer, Integer> tickets =                  // ticket -> agent
        new TreeMap<>(Map.of(1, 1, 2, 2, 3, 1, 4, 3, 5, 2, 6, 3));
    static final Map<Integer, String> cards = new TreeMap<>();    // the copy, for one screen
    static int touched = 0;

    static String build(int ticket) {                             // the join: three rows
        touched += 3;
        Agent a = agents.get(tickets.get(ticket));
        return a.name() + "/" + teams.get(a.team());
    }

    static void renameTeam(int team, String name) {               // source and copies together
        teams.put(team, name);
        touched++;
        tickets.forEach((t, agent) -> {
            Agent a = agents.get(agent);
            if (a.team() != team) return;
            cards.put(t, a.name() + "/" + name);
            touched++;
        });
    }

    static List<Integer> reconcile() {
        var wrong = tickets.keySet().stream().filter(t -> !cards.get(t).equals(build(t))).toList();
        for (int t : wrong) cards.put(t, build(t));
        return wrong;
    }

    public static void main(String[] args) {
        for (int t : tickets.keySet()) cards.put(t, build(t));
        touched = 0;
        var joined = tickets.keySet().stream().map(Main::build).toList();
        System.out.println("list with join: rows " + touched);
        boolean same = joined.equals(new ArrayList<>(cards.values()));
        System.out.printf("list from copy: rows %d same %s%n", cards.size(), same ? "yes" : "no");
        touched = 0;
        renameTeam(1, "Platform");
        System.out.println("rename team: rows " + touched);
        agents.put(3, new Agent("Lena K", 2));      // changes the source, forgets the copy
        System.out.println("ticket 4 shows " + cards.get(4) + " but should show " + build(4));
        System.out.print("repaired:");
        for (int t : reconcile()) System.out.print(" " + t);
        System.out.println("\nsecond run repairs " + reconcile().size());
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <string>
#include <vector>

struct Agent { std::string name; int team; };
std::map<int, std::string> teams{{1, "Core"}, {2, "Mobile"}};
std::map<int, Agent> agents{{1, {"Ines", 1}}, {2, {"Omar", 1}}, {3, {"Lena", 2}}};
std::map<int, int> tickets{{1, 1}, {2, 2}, {3, 1}, {4, 3}, {5, 2}, {6, 3}};  // ticket -> agent
std::map<int, std::string> cards;                      // the copy, made for one screen
int touched = 0;

std::string build(int ticket) {                        // the join: three rows for one line
    touched += 3;
    const Agent& a = agents.at(tickets.at(ticket));
    return a.name + "/" + teams.at(a.team);
}

void renameTeam(int team, const std::string& name) {   // source and copies change together
    teams[team] = name;
    touched++;
    for (auto& [t, agent] : tickets)
        if (const Agent& a = agents.at(agent); a.team == team) {
            cards[t] = a.name + "/" + name;
            touched++;
        }
}

std::vector<int> reconcile() {
    std::vector<int> wrong;
    for (auto& [t, card] : cards)
        if (auto right = build(t); card != right) {
            card = right;
            wrong.push_back(t);
        }
    return wrong;
}

int main() {
    for (auto& [t, agent] : tickets) cards[t] = build(t);
    touched = 0;
    std::map<int, std::string> joined;
    for (auto& [t, agent] : tickets) joined[t] = build(t);
    std::cout << "list with join: rows " << touched << "\n";
    std::cout << "list from copy: rows " << cards.size()
              << " same " << (joined == cards ? "yes" : "no") << "\n";
    touched = 0;
    renameTeam(1, "Platform");
    std::cout << "rename team: rows " << touched << "\n";
    agents[3].name = "Lena K";                         // changes the source, forgets the copy
    std::cout << "ticket 4 shows " << cards[4] << " but should show " << build(4) << "\n";
    std::cout << "repaired:";
    for (int t : reconcile()) std::cout << " " << t;
    std::cout << "\nsecond run repairs " << reconcile().size() << "\n";
}
```

```go
package main

import (
	"fmt"
	"slices"
)

type Agent struct {
	name string
	team int
}

var teams = []string{"", "Core", "Mobile"} // the index is the id, 0 is not used
var agents = []Agent{{}, {"Ines", 1}, {"Omar", 1}, {"Lena", 2}}
var tickets = []int{1, 2, 1, 3, 2, 3} // ticket 1 to 6 -> agent
var touched = 0

func build(i int) string { // the join: three rows for one line
	touched += 3
	a := agents[tickets[i]]
	return a.name + "/" + teams[a.team]
}

func buildAll() (all []string) {
	for i := range tickets {
		all = append(all, build(i))
	}
	return all
}

func renameTeam(cards []string, team int, name string) { // source and copies change together
	teams[team] = name
	touched++
	for i, agent := range tickets {
		if a := agents[agent]; a.team == team {
			cards[i] = a.name + "/" + name
			touched++
		}
	}
}

func reconcile(cards []string) (wrong []any) {
	for i, right := range buildAll() {
		if cards[i] != right {
			cards[i] = right
			wrong = append(wrong, i+1)
		}
	}
	return wrong
}

func main() {
	cards := buildAll() // the copy, made for one screen
	touched = 0
	same := map[bool]string{true: "yes", false: "no"}[slices.Equal(cards, buildAll())]
	fmt.Println("list with join: rows", touched)
	fmt.Println("list from copy: rows", len(cards), "same", same)
	touched = 0
	renameTeam(cards, 1, "Platform")
	fmt.Println("rename team: rows", touched)
	agents[3].name = "Lena K" // a script changes the source and forgets the copy
	fmt.Println("ticket 4 shows", cards[3], "but should show", build(3))
	fmt.Println(append([]any{"repaired:"}, reconcile(cards)...)...)
	fmt.Println("second run repairs", len(reconcile(cards)))
}
```

```js
const teams = new Map([[1, 'Core'], [2, 'Mobile']]);
const agents = new Map([
  [1, { name: 'Ines', team: 1 }], [2, { name: 'Omar', team: 1 }], [3, { name: 'Lena', team: 2 }],
]);
const tickets = new Map([[1, 1], [2, 2], [3, 1], [4, 3], [5, 2], [6, 3]]); // ticket -> agent
let touched = 0;

function build(ticket) {                       // the join: three rows for one line
  touched += 3;
  const a = agents.get(tickets.get(ticket));
  return `${a.name}/${teams.get(a.team)}`;
}

const ids = [...tickets.keys()];
const cards = new Map(ids.map(t => [t, build(t)]));   // the copy, made for one screen

function renameTeam(team, name) {              // source and copies change together
  teams.set(team, name);
  touched++;
  for (const [t, agent] of tickets) {
    const a = agents.get(agent);
    if (a.team !== team) continue;
    cards.set(t, `${a.name}/${name}`);
    touched++;
  }
}

function reconcile() {
  const wrong = ids.filter(t => cards.get(t) !== build(t));
  for (const t of wrong) cards.set(t, build(t));
  return wrong;
}

touched = 0;
const joined = ids.map(build);
console.log('list with join: rows', touched);
const same = joined.every((line, i) => line === cards.get(ids[i]));
console.log('list from copy: rows', cards.size, 'same', same ? 'yes' : 'no');
touched = 0;
renameTeam(1, 'Platform');
console.log('rename team: rows', touched);
agents.get(3).name = 'Lena K';                 // a script changes the source, forgets the copy
console.log('ticket 4 shows', cards.get(4), 'but should show', build(4));
console.log('repaired:', ...reconcile());
console.log('second run repairs', reconcile().length);
```

```output
list with join: rows 18
list from copy: rows 6 same yes
rename team: rows 5
ticket 4 shows Lena/Mobile but should show Lena K/Mobile
repaired: 4 6
second run repairs 0
```

**What differs between the languages.** In all five, `build` makes a new string, so the card does not follow later changes. It would be different if the card held the agent itself. In Python, Java and JavaScript a variable holds a *reference*: change the name inside a shared object, and every card shows it at once. In C++ and Go, assigning a struct copies it, and the card would stay old unless you store a pointer. A foreign key is like the reference, a denormalized column is like the copy.

## What goes wrong
- **One write path is forgotten.** The app updates the copy, but an import script does not. Keep the update in one place, and run a check that compares copies with the source.
- **A counter drifts.** The code reads 7, adds 1 and writes 8, while another request does the same. Let the database count: `SET open_count = open_count + 1`, in the same transaction as the new row.
- **One hot row.** All writes update the same total and wait for one lock. Split the total into several rows and add them on read, see [[sharded-counter|sharded counters]].
- **A list grows without end inside a document.** MongoDB limits a document to 16 MB, DynamoDB an item to 400 KB including attribute names. Store unbounded lists as separate items.
- **Copies before measurement.** The slow query only needed an index. Check the [[query-planner|plan]] first.

| Choose | When |
|---|---|
| A better index | The join is slow because it reads too many rows |
| A copied column | Many reads, the value almost never changes |
| A rebuilt summary table | Reports that may be an hour old |
| A document or wide-column model | Known questions, and more data than one server can hold |

## One level deeper
**Not every repeated value is a copy.** The price in an invoice line repeats the price in `products` only on the day of the sale. It is a historical fact and must *not* follow later changes. Ask: "If the source changes, should this change too?" If yes, it is a copy and needs an update path. If no, it is its own fact.

**Materialized views.** PostgreSQL can store the result of a query. It does not follow changes by itself: you run `REFRESH MATERIALIZED VIEW`, which computes everything again and blocks readers. With `CONCURRENTLY` readers continue, but the view needs a unique index, and the refresh is usually slower when many rows have changed.

**Copies across systems.** If the copy lives in another database, one transaction cannot cover both. Writing to both from the app fails when the process dies between the two writes. The usual answer is to save an event together with the source, and to apply it later, perhaps twice. The update must therefore be [[idempotency|idempotent]], which means that a second run changes nothing. Events can also arrive in the wrong order. Store a version number with the copy, and ignore an event that is older than it. See [[cqrs|CQRS]].

**The hidden price of NoSQL modelling.** The keys fit today's questions. A new question, such as "all tickets by customer", needs a new copy and a backfill of all old data. In SQL it needs an index. DynamoDB can maintain such a copy for you, called a global secondary index, but it is updated a little later. It is always [[eventual-consistency|eventually consistent]].

**An index is a copy as well.** It repeats columns in another order to make reads cheap, and slows down writes. But the database keeps it correct. Prefer such copies.

## Check yourself
? What do you gain and what do you pay with denormalization?
! Reads touch fewer rows and need fewer joins. In return, each write must update the copies, the data needs more space, and a copy can become wrong.

? Is the delivery address in an order a denormalized copy of the customer's address?
! No. It says where this parcel went. If the customer moves, the old order must not change. It is a separate fact.

? A dashboard shows 41 open tickets for a team, but the list has 38. What do you suspect, and what do you do?
! The stored counter has drifted, because some write path did not update it, or two requests overwrote each other. Recompute it from the tickets, find the path, and update the counter with one atomic statement in the same transaction. Add a regular check.

? Why do you start a NoSQL design with the questions and not with the entities?
! The key decides which reads are fast, and there is usually no general join to repair a wrong choice. Each important question needs a key that leads to one partition.
