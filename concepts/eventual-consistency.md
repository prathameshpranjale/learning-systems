short: Eventual consistency lets copies of the same data differ for a while. If writes stop and the copies can talk to each other, they all become equal. In return, reads and writes are fast and continue during failures.
lessons: distributed-systems/6, distributed-systems/5, distributed-systems/4, system-design/3
---
## In plain words
You change your phone number and tell your family. Your sister knows it at once. Your uncle hears it at dinner. For some hours, two people give different answers to the question "what is the number?". Nobody lies, the news is only on its way. If you do not change it again, everybody has the right number in the end.

**Eventual consistency** is this promise for replicas: if no new writes arrive and messages get through in the end, all copies reach the same value. "Eventual" does not mean "perhaps". It means "at some time, and we do not say when".

## Why it exists
Data is copied so that it survives a failure and is near to its readers. See [[replication]]. Now a write arrives. There are two choices:

- **Make the user wait** until enough copies have it. A write from India to a copy in Virginia costs a round trip of about 200 ms, and if the line is cut, the write fails.
- **Answer now, copy later.** The write takes a few milliseconds, and it works even when other copies cannot be reached. The price: a reader at another copy sees the old value for a time.

Eventual consistency is the second choice. Nobody is hurt when a like appears one second late. For the last seat on a plane it is usually the wrong deal.

## How it works
The diagram shows the gap. To close it for good, a store needs the three parts below.

```seq
User -> Copy A: write name = Mia
Copy A --> User: OK, after 2 ms
note: The gap starts: A has Mia, B has Max
Friend -> Copy B: read name
Copy B --> Friend: Max (old, and allowed)
Copy A -> Copy B: later: name = Mia, version 2
note: The gap ends: both have Mia
```

### 1. Every write reaches every copy
The first copy sends the write on. If the other one is down, it tries again. As a safety net, replicas compare their data from time to time and send what is missing. This is called **anti-entropy**. They compare hashes of key ranges first, so that equal ranges cost almost nothing.

### 2. All copies choose the same winner
Two users can change the same item at two copies at the same moment. The copies receive these writes in different orders. "The last one that arrived wins" would give two different results. The rule must depend on the writes themselves, never on their order of arrival:

- **Last write wins**: the highest timestamp stays. Equal timestamps need a second rule, such as the higher node id. The other write is lost without a message.
- **Keep both**: a [[vector-clock]] shows that neither write knew of the other. The application gets both values and decides.
- **Merge**: the data type has a merge function whose result does not depend on order, grouping or repetition. Such types are called CRDTs, see [[operational-transform]]. Plan 2 below is one.

### 3. A repeated write does no harm
Retries deliver the same write twice. The second time must change nothing. This is [[idempotency]].

## Worked example
A post has 10 likes. Two regions, India and Europe, both hold a copy. The line between them is cut for a minute. In that minute India gets 3 likes, and Europe gets 2. The right answer is 15.

**Plan 1: store the total, last write wins.** India has 13, Europe has 12. After the cut, the later write wins. Suppose that this was Europe's.

| Moment | India | Europe |
|---|---|---|
| Before | 10 | 10 |
| During the cut | 13 | 12 |
| After the exchange | 12 | 12 |

The copies are equal, so the store kept its promise. But 3 likes are gone. **Equal does not mean correct.**

**Plan 2: one number per region.** Each region only changes its own number. The merge takes the larger value of each. The total is the sum.

| Moment | India has (IN, EU) | Europe has (IN, EU) |
|---|---|---|
| Before | (6, 4), total 10 | (6, 4), total 10 |
| During the cut | (9, 4), total 13 | (6, 6), total 12 |
| After the exchange | (9, 6), total **15** | (9, 6), total **15** |

Taking the maximum is safe because each number only grows. If the exchange runs twice, the result stays 15. This is a grow-only counter, a relative of the [[sharded-counter]].

## In code
Three replicas get the same three writes in different orders. Two of the writes have the same version, because two nodes accepted them at the same time. The program tries three rules for the winner. Then it shows a session that wrote "coffee". Its read refuses a copy that is behind this write. It compares version *and* node, because version 2 alone could also be the other write. It is a simulation without a network.

```python
WRITES = [(1, "A", "tea"), (2, "A", "coffee"), (2, "B", "juice")]    # version, node, value
ORDERS = [[0, 1, 2], [2, 0, 1], [1, 2, 0]]                           # one line per replica

def wins(new, old, rule):
    if rule == "arrival":
        return True
    if rule == "version":
        return new[0] > old[0]
    return new[:2] > old[:2]              # version first, then the node id breaks the tie

def deliver(order, rule):
    state = (0, "", "empty")
    for i in order:
        if wins(WRITES[i], state, rule):
            state = WRITES[i]
    return state

def show(name, orders, rule):
    ends = [deliver(o, rule)[2] for o in orders]
    print(f"{name}: {' '.join(ends)}, equal: {'yes' if len(set(ends)) == 1 else 'no'}")

show("last arrival", ORDERS, "arrival")
show("higher version", ORDERS, "version")
show("version, then node", ORDERS, "node")
show("each write twice", [o + o for o in ORDERS], "node")

def read(state, mine):                    # the session remembers the write that it made
    return "not here yet, ask another replica" if wins(mine, state, "node") else state[2]

slow = deliver([0], "node")
print("plain read:", read(slow, (0, "", "empty")))
print("read my write:", read(slow, WRITES[1]))
print("after catching up:", read(deliver([0, 1], "node"), WRITES[1]))
```

```java
import java.util.*;

public class Main {
    record Write(int version, String node, String value) {}
    enum Rule { ARRIVAL, VERSION, NODE }

    static final Write[] WRITES = {
        new Write(1, "A", "tea"), new Write(2, "A", "coffee"), new Write(2, "B", "juice")};

    static boolean wins(Write a, Write old, Rule rule) {
        return switch (rule) {
            case ARRIVAL -> true;
            case VERSION -> a.version > old.version;
            case NODE -> a.version > old.version    // the node id breaks a tie
                    || a.version == old.version && a.node.compareTo(old.node) > 0;
        };
    }

    static Write deliver(List<Integer> order, Rule rule) {
        var state = new Write(0, "", "empty");
        for (int i : order) if (wins(WRITES[i], state, rule)) state = WRITES[i];
        return state;
    }

    static void show(String name, int times, Rule rule) {
        var ends = new ArrayList<String>();
        for (var order : List.of(List.of(0, 1, 2), List.of(2, 0, 1), List.of(1, 2, 0))) {
            var all = new ArrayList<Integer>();
            for (int t = 0; t < times; t++) all.addAll(order);
            ends.add(deliver(all, rule).value);
        }
        String equal = new HashSet<>(ends).size() == 1 ? "yes" : "no";
        System.out.println(name + ": " + String.join(" ", ends) + ", equal: " + equal);
    }

    static String read(Write state, Write mine) { // the session remembers what it wrote
        return wins(mine, state, Rule.NODE) ? "not here yet, ask another replica" : state.value;
    }

    public static void main(String[] args) {
        show("last arrival", 1, Rule.ARRIVAL);
        show("higher version", 1, Rule.VERSION);
        show("version, then node", 1, Rule.NODE);
        show("each write twice", 2, Rule.NODE);
        Write slow = deliver(List.of(0), Rule.NODE);
        System.out.println("plain read: " + read(slow, new Write(0, "", "empty")));
        System.out.println("read my write: " + read(slow, WRITES[1]));
        Write later = deliver(List.of(0, 1), Rule.NODE);
        System.out.println("after catching up: " + read(later, WRITES[1]));
    }
}
```

```cpp
#include <iostream>
#include <set>
#include <string>
#include <tuple>
#include <vector>

struct Write { int version; std::string node, value; };
enum class Rule { arrival, version, node };
using Order = std::vector<size_t>;

const std::vector<Write> writes = {{1, "A", "tea"}, {2, "A", "coffee"}, {2, "B", "juice"}};

bool wins(const Write& a, const Write& old, Rule rule) {
    if (rule == Rule::arrival) return true;
    if (rule == Rule::version) return a.version > old.version;
    return std::tie(a.version, a.node) > std::tie(old.version, old.node);  // the node breaks a tie
}

Write deliver(const Order& order, Rule rule) {
    Write state{0, "", "empty"};
    for (size_t i : order)
        if (wins(writes[i], state, rule)) state = writes[i];
    return state;
}

void show(const std::string& name, int times, Rule rule) {
    std::set<std::string> different;
    std::cout << name << ":";
    for (const Order& order : {Order{0, 1, 2}, Order{2, 0, 1}, Order{1, 2, 0}}) {
        Order all;
        for (int t = 0; t < times; t++) all.insert(all.end(), order.begin(), order.end());
        std::string end = deliver(all, rule).value;
        different.insert(end);
        std::cout << " " << end;
    }
    std::cout << ", equal: " << (different.size() == 1 ? "yes" : "no") << "\n";
}

std::string read(const Write& state, const Write& mine) {  // the session remembers what it wrote
    return wins(mine, state, Rule::node) ? "not here yet, ask another replica" : state.value;
}

int main() {
    show("last arrival", 1, Rule::arrival);
    show("higher version", 1, Rule::version);
    show("version, then node", 1, Rule::node);
    show("each write twice", 2, Rule::node);
    Write slow = deliver({0}, Rule::node);
    std::cout << "plain read: " << read(slow, {0, "", "empty"})
              << "\nread my write: " << read(slow, writes[1])
              << "\nafter catching up: " << read(deliver({0, 1}, Rule::node), writes[1]) << "\n";
}
```

```go
package main

import "fmt"

type Write struct {
	version     int
	node, value string
}

var writes = []Write{{1, "A", "tea"}, {2, "A", "coffee"}, {2, "B", "juice"}}
var orders = [][]int{{0, 1, 2}, {2, 0, 1}, {1, 2, 0}} // one line per replica

func arrival(_, _ Write) bool   { return true }
func version(a, old Write) bool { return a.version > old.version }
func node(a, old Write) bool { // the node id breaks a tie
	return a.version > old.version || a.version == old.version && a.node > old.node
}

func deliver(order []int, times int, wins func(a, old Write) bool) Write {
	state := Write{0, "", "empty"}
	for i := 0; i < times*len(order); i++ {
		if w := writes[order[i%len(order)]]; wins(w, state) {
			state = w
		}
	}
	return state
}

func show(name string, times int, wins func(a, old Write) bool) {
	different := map[string]bool{}
	fmt.Print(name, ":")
	for _, o := range orders {
		end := deliver(o, times, wins).value
		different[end] = true
		fmt.Print(" ", end)
	}
	fmt.Println(", equal:", map[bool]string{true: "yes", false: "no"}[len(different) == 1])
}

func read(state, mine Write) string { // the session remembers what it wrote
	if node(mine, state) {
		return "not here yet, ask another replica"
	}
	return state.value
}

func main() {
	show("last arrival", 1, arrival)
	show("higher version", 1, version)
	show("version, then node", 1, node)
	show("each write twice", 2, node)
	slow := deliver([]int{0}, 1, node)
	fmt.Println("plain read:", read(slow, Write{}))
	fmt.Println("read my write:", read(slow, writes[1]))
	fmt.Println("after catching up:", read(deliver([]int{0, 1}, 1, node), writes[1]))
}
```

```js
const WRITES = [
  { version: 1, node: 'A', value: 'tea' },
  { version: 2, node: 'A', value: 'coffee' },
  { version: 2, node: 'B', value: 'juice' },
];
const ORDERS = [[0, 1, 2], [2, 0, 1], [1, 2, 0]]; // one line per replica

const arrival = () => true;
const version = (a, old) => a.version > old.version;
const node = (a, old) =>                          // the node id breaks a tie
  a.version > old.version || (a.version === old.version && a.node > old.node);

function deliver(order, wins) {
  let state = { version: 0, node: '', value: 'empty' };
  for (const i of order) if (wins(WRITES[i], state)) state = WRITES[i];
  return state;
}

function show(name, orders, wins) {
  const ends = orders.map(o => deliver(o, wins).value);
  const equal = new Set(ends).size === 1 ? 'yes' : 'no';
  console.log(`${name}: ${ends.join(' ')}, equal: ${equal}`);
}

show('last arrival', ORDERS, arrival);
show('higher version', ORDERS, version);
show('version, then node', ORDERS, node);
show('each write twice', ORDERS.map(o => [...o, ...o]), node);

const read = (state, mine) =>                     // the session remembers what it wrote
  node(mine, state) ? 'not here yet, ask another replica' : state.value;

const slow = deliver([0], node);
console.log('plain read:', read(slow, { version: 0, node: '', value: 'empty' }));
console.log('read my write:', read(slow, WRITES[1]));
console.log('after catching up:', read(deliver([0, 1], node), WRITES[1]));
```

```output
last arrival: juice coffee tea, equal: no
higher version: coffee juice coffee, equal: no
version, then node: juice juice juice, equal: yes
each write twice: juice juice juice, equal: yes
plain read: tea
read my write: not here yet, ask another replica
after catching up: coffee
```

**What differs between the languages.** Python and C++ compare several fields in order with tuples or `std::tie`. Java, Go and JavaScript need the tie rule written out, and forgetting it gives the second line of the output. JavaScript compares strings by UTF-16 units, Go and C++ by bytes. Use plain ASCII ids, where both orders agree.

## What goes wrong
- **"I saved it, and it is gone."** The write went to one copy, the next page reads from another. The user needs **read your writes**: remember the version or log position of the write, and accept only a copy that has reached it. A simpler way is to read from the leader for some seconds.
- **Time runs backwards.** A reload shows 5 comments, then 4, then 5, because each request asks another copy. The user needs **monotonic reads**: keep a session on one copy.
- **Deleted data returns.** A copy was offline during a delete. When it comes back, its old row looks like news. So stores keep a delete marker, a tombstone, in Cassandra for 10 days by default. Repair every copy within that time.
- **A rule over several copies.** "The user name is unique" cannot be checked by one copy alone. Use one leader or [[raft|consensus]] for this step.

| Choose | When |
|---|---|
| Eventual | Likes, feeds, search results, DNS answers |
| Eventual with session guarantees | A user edits something and looks at it again |
| Strong | Money, stock, unique names, permissions |

## One level deeper
The promise speaks only about the time **after** the writes stop, and in a busy system they never stop. So the useful question is not "is it eventual?" but "how far behind can a copy be, and who notices?" Measure the lag and set an alarm.

Real systems offer steps between the extremes:

- **DynamoDB** reads are eventually consistent by default. A strongly consistent read costs twice as much. Global tables in their default mode copy to other regions typically within a second, and the last writer wins.
- **MongoDB** has causally consistent sessions. They give read-your-writes and monotonic reads, but only if both reads and writes use the level `majority`.
- **Azure Cosmos DB** offers five levels. One of them, *bounded staleness*, sets a maximum lag in versions or in time.

The subtle point: convergence and freshness are separate. **Strong eventual consistency** means that two copies which received the same writes are equal *at once*, with no further agreement. The copies of a CRDT have this property. They can still be old. Models that also limit *what a read may show* are on the page [[linearizability]].

## Check yourself
? What exactly does eventual consistency promise, and what does it not?
! If writes stop and messages arrive in the end, all copies become equal. It does not say when. It also does not say which values you see before that, or that no write is lost.

? Why is "the last write that arrives wins" not a usable rule?
! The network delivers writes in a different order to each copy. Each copy would end with its own last arrival, and they would stay different. The winner must follow from the data in the writes, such as version and node id.

? Users report that a new comment disappears after a reload and comes back after another one. The database reports no errors. What is going on?
! The reloads are answered by different replicas, and one of them is behind. Each user session should stay with one replica, or carry the last version it has seen.

? Two regions store the stock of an item as one number, and the last write wins. After a network failure the stock is too high. Why, and what would you change?
! Both regions sold items and wrote their own total. One total replaced the other, so some sales were forgotten. Store the sales as separate entries or one number per region and add them up. To never sell below zero, one place must decide, or each region gets a fixed share of the stock.
