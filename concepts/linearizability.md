short: A consistency model says which values a read may return. Linearizability is the strongest one for single items: many copies behave like one copy, and once a write has finished, every later read sees it.
lessons: distributed-systems/6, distributed-systems/7, system-design/3
---
## In plain words
A shop has one paper list on the wall. Whoever looks at it after you wrote on it sees your line. Now the shop has three branches with a copy each. A customer calls one branch, hears "sold", calls another one, and hears "still here". With one list this could never happen.

A store is **linearizable** if nobody can tell from outside that there is more than one copy. Precisely: every operation seems to happen at one instant between its start and its end, and each read returns the last value written before that instant.

## Why it exists
Under [[eventual-consistency]] a read may return an old value, and nobody says how old. Some programs break then, not just look bad:

- Two workers ask "who holds the lock?" and get different answers. Both start the job.
- A user is blocked. A copy that does not know this yet still lets them in.
- Service A writes a record and tells service B "it is ready". B asks another copy and finds nothing.

In the last case, the store cannot know that the write and the read belong together. Only a rule about **real time** helps: what finished before you started is visible to you.

Words such as "strong" are also too vague. A **consistency model** is an exact promise. You can test a history of operations against it, and the answer is yes or no.

## How it works
A read or a write takes time, and we do not see when it took effect. To check a history, choose one instant inside each bar. If some choice explains all values, the history is linearizable.

```timeline
unit ms
Ann: 10-40 writes 1
Ben: 5-20 reads 0; 25-35 reads 1
Cara: 45-60 reads 1
```

Put Ben's first read at 6, the write at 22, Ben's second read at 30 and Cara's at 50. This works.

Two rules follow:

1. **Overlapping operations may come in any order.** While a write runs, a read may return the old or the new value.
2. **There is no way back.** As soon as one read has returned the new value, every read that starts later must return it too, even while the write is still running.

### The ladder of models
Weaker models drop parts of the promise and become cheaper:

```layers
Linearizable | One order for all, and it agrees with real time
Sequential | One order for all, and each client's own steps stay in order
Causal | Causes come before their effects, the rest in any order
Eventual | Copies are equal at some time after the last write
```

**Sequential** drops the clock on the wall: a read may be old, if one common order still explains all of it. **Causal** also drops the common order: if you saw a question before you answered it, nobody sees your answer without the question. A [[vector-clock]] can track such causes.

### How a store reaches it
- **One leader that is certainly still the leader.** Before a read, it asks a majority "am I still the leader?" See [[raft]].
- **A [[quorum]] with write-back.** The reader takes the newest value of a majority and stores it on a majority *before* it answers.

## Worked example
The register starts at 5. Four clients work on it:

| Client | Operation | Start | End |
|---|---|---|---|
| Ann | write 7 | 10 | 60 |
| Ben | write 9 | 30 | 50 |
| Cara | read: 7 | 20 | 40 |
| Dan | read: 9 | 52 | 58 |

Is this linearizable? Collect what must be true:

1. Cara read 7, so Ann's write comes before Cara's read.
2. Dan read 9, so Ben's write comes before Dan's read, with no other write between them.
3. Cara ended at 40 and Dan started at 52, so Cara comes before Dan.

One order fits: write 7 at 15, Cara at 25, write 9 at 35, Dan at 55. Each instant lies inside its bar. The answer is **yes**, although Ann's write took effect first and finished last.

Now Eva reads from 65 to 75 and gets **7**. All writes are finished, so 7 must be the last write. So write 9 comes before write 7, and Cara's 7 comes after both. But Cara comes before Dan, so Dan would have to read 7, and he read 9. The answer is **no**.

## In code
A small checker. It tries all orders, one operation after another. The next operation may be any one that no other remaining operation has to precede. It runs twice: once with real time (linearizable), and once with only each client's own order (sequential). `w1` means "write 1", `r0` means "read, got 0".

```python
from collections import namedtuple
Op = namedtuple("Op", "client kind value start end")

def before(a, b, real_time):                 # must a stand before b?
    return a.end < b.start and (real_time or a.client == b.client)

def search(left, value, real_time):
    """Returns an order that explains all reads, or None."""
    if not left:
        return []
    for op in left:
        if any(before(o, op, real_time) for o in left):
            continue                         # something else has to come first
        if op.kind == "r" and op.value != value:
            continue                         # this read would not fit here
        rest = search([o for o in left if o is not op], op.value, real_time)
        if rest is not None:
            return [f"{op.client} {op.kind}{op.value}"] + rest
    return None

HISTORIES = {
    "overlap": [Op("Ann", "w", 1, 0, 30), Op("Ben", "r", 0, 5, 10), Op("Ben", "r", 1, 15, 20)],
    "old after write": [Op("Ann", "w", 1, 0, 10), Op("Ben", "r", 0, 20, 30)],
    "new, then old":
        [Op("Ann", "w", 1, 0, 50), Op("Ben", "r", 1, 10, 20), Op("Cara", "r", 0, 30, 40)],
    "one client goes back":
        [Op("Ann", "w", 1, 0, 10), Op("Ben", "r", 1, 20, 30), Op("Ben", "r", 0, 40, 50)],
}
for name, ops in HISTORIES.items():
    print(name)
    for model, real_time in [("linearizable", True), ("sequential", False)]:
        order = search(ops, 0, real_time)
        print(f"  {model}: {'no' if order is None else 'yes, ' + ' < '.join(order)}")
```

```java
import java.util.*;

public class Main {
    record Op(String client, char kind, int value, int start, int end) {}

    static boolean before(Op a, Op b, boolean realTime) { // must a stand before b?
        return a.end < b.start && (realTime || a.client.equals(b.client));
    }

    /** Returns an order that explains all reads, or null. */
    static List<String> search(List<Op> left, int value, boolean realTime) {
        if (left.isEmpty()) return new ArrayList<>();
        for (Op op : left) {
            if (left.stream().anyMatch(o -> before(o, op, realTime))) continue; // not yet its turn
            if (op.kind == 'r' && op.value != value) continue; // this read would not fit here
            var others = left.stream().filter(o -> o != op).toList();
            var rest = search(others, op.value, realTime);
            if (rest != null) {
                rest.addFirst(op.client + " " + op.kind + op.value);
                return rest;
            }
        }
        return null;
    }

    static void check(String name, Op... ops) {
        System.out.println(name);
        for (boolean realTime : new boolean[] {true, false}) {
            var order = search(List.of(ops), 0, realTime);
            System.out.println((realTime ? "  linearizable: " : "  sequential: ")
                    + (order == null ? "no" : "yes, " + String.join(" < ", order)));
        }
    }

    public static void main(String[] args) {
        check("overlap", new Op("Ann", 'w', 1, 0, 30),
                new Op("Ben", 'r', 0, 5, 10), new Op("Ben", 'r', 1, 15, 20));
        check("old after write", new Op("Ann", 'w', 1, 0, 10), new Op("Ben", 'r', 0, 20, 30));
        check("new, then old", new Op("Ann", 'w', 1, 0, 50),
                new Op("Ben", 'r', 1, 10, 20), new Op("Cara", 'r', 0, 30, 40));
        check("one client goes back", new Op("Ann", 'w', 1, 0, 10),
                new Op("Ben", 'r', 1, 20, 30), new Op("Ben", 'r', 0, 40, 50));
    }
}
```

```cpp
#include <iostream>
#include <string>
#include <vector>

struct Op { std::string client; char kind; int value, start, end; };

bool before(const Op& a, const Op& b, bool real_time) {   // must a stand before b?
    return a.end < b.start && (real_time || a.client == b.client);
}

// Fills `order` with an order that explains all reads. Returns false if there is none.
bool search(const std::vector<Op>& left, int value, bool real_time, std::string& order) {
    if (left.empty()) return true;
    for (size_t i = 0; i < left.size(); i++) {
        const Op& op = left[i];
        bool must_wait = false;
        for (const Op& o : left) must_wait |= before(o, op, real_time);
        if (must_wait || (op.kind == 'r' && op.value != value)) continue;   // does not fit here
        auto others = left;
        others.erase(others.begin() + static_cast<long>(i));
        std::string rest;
        if (search(others, op.value, real_time, rest)) {
            order = op.client + " " + op.kind + std::to_string(op.value)
                  + (rest.empty() ? "" : " < " + rest);
            return true;
        }
    }
    return false;
}

void check(const std::string& name, const std::vector<Op>& ops) {
    std::cout << name << "\n";
    for (bool real_time : {true, false}) {
        std::string order;
        bool found = search(ops, 0, real_time, order);
        std::cout << (real_time ? "  linearizable: " : "  sequential: ")
                  << (found ? "yes, " + order : "no") << "\n";
    }
}

int main() {
    check("overlap", {{"Ann", 'w', 1, 0, 30}, {"Ben", 'r', 0, 5, 10}, {"Ben", 'r', 1, 15, 20}});
    check("old after write", {{"Ann", 'w', 1, 0, 10}, {"Ben", 'r', 0, 20, 30}});
    check("new, then old",
          {{"Ann", 'w', 1, 0, 50}, {"Ben", 'r', 1, 10, 20}, {"Cara", 'r', 0, 30, 40}});
    check("one client goes back",
          {{"Ann", 'w', 1, 0, 10}, {"Ben", 'r', 1, 20, 30}, {"Ben", 'r', 0, 40, 50}});
}
```

```go
package main

import (
	"fmt"
	"slices"
	"strings"
)

type Op struct {
	client, kind      string
	value, start, end int
}

func before(a, b Op, realTime bool) bool { // must a stand before b?
	return a.end < b.start && (realTime || a.client == b.client)
}

// search returns an order that explains all reads, and whether there is one.
func search(left []Op, value int, realTime bool) ([]string, bool) {
	if len(left) == 0 {
		return nil, true
	}
	for i, op := range left {
		mustWait := slices.ContainsFunc(left, func(o Op) bool { return before(o, op, realTime) })
		if mustWait || op.kind == "r" && op.value != value {
			continue // does not fit here
		}
		others := slices.Delete(slices.Clone(left), i, i+1)
		if rest, ok := search(others, op.value, realTime); ok {
			return append([]string{fmt.Sprint(op.client, " ", op.kind, op.value)}, rest...), true
		}
	}
	return nil, false
}

func check(name string, ops ...Op) {
	fmt.Println(name)
	for i, model := range []string{"linearizable", "sequential"} {
		answer := "no"
		if order, ok := search(ops, 0, i == 0); ok { // only the first model uses real time
			answer = "yes, " + strings.Join(order, " < ")
		}
		fmt.Printf("  %s: %s\n", model, answer)
	}
}

func main() {
	check("overlap", Op{"Ann", "w", 1, 0, 30}, Op{"Ben", "r", 0, 5, 10}, Op{"Ben", "r", 1, 15, 20})
	check("old after write", Op{"Ann", "w", 1, 0, 10}, Op{"Ben", "r", 0, 20, 30})
	check("new, then old", Op{"Ann", "w", 1, 0, 50},
		Op{"Ben", "r", 1, 10, 20}, Op{"Cara", "r", 0, 30, 40})
	check("one client goes back", Op{"Ann", "w", 1, 0, 10},
		Op{"Ben", "r", 1, 20, 30}, Op{"Ben", "r", 0, 40, 50})
}
```

```js
const op = (client, kind, value, start, end) => ({ client, kind, value, start, end });

const before = (a, b, realTime) =>            // must a stand before b?
  a.end < b.start && (realTime || a.client === b.client);

// Returns an order that explains all reads, or null
function search(left, value, realTime) {
  if (left.length === 0) return [];
  for (const o of left) {
    if (left.some(other => before(other, o, realTime))) continue; // something else comes first
    if (o.kind === 'r' && o.value !== value) continue;            // this read would not fit here
    const rest = search(left.filter(other => other !== o), o.value, realTime);
    if (rest) return [`${o.client} ${o.kind}${o.value}`, ...rest];
  }
  return null;
}

const histories = {
  'overlap': [op('Ann', 'w', 1, 0, 30), op('Ben', 'r', 0, 5, 10), op('Ben', 'r', 1, 15, 20)],
  'old after write': [op('Ann', 'w', 1, 0, 10), op('Ben', 'r', 0, 20, 30)],
  'new, then old':
    [op('Ann', 'w', 1, 0, 50), op('Ben', 'r', 1, 10, 20), op('Cara', 'r', 0, 30, 40)],
  'one client goes back':
    [op('Ann', 'w', 1, 0, 10), op('Ben', 'r', 1, 20, 30), op('Ben', 'r', 0, 40, 50)],
};
for (const [name, ops] of Object.entries(histories)) {
  console.log(name);
  for (const [model, realTime] of [['linearizable', true], ['sequential', false]]) {
    const order = search(ops, 0, realTime);
    console.log(`  ${model}: ${order ? 'yes, ' + order.join(' < ') : 'no'}`);
  }
}
```

```output
overlap
  linearizable: yes, Ben r0 < Ann w1 < Ben r1
  sequential: yes, Ben r0 < Ann w1 < Ben r1
old after write
  linearizable: no
  sequential: yes, Ben r0 < Ann w1
new, then old
  linearizable: no
  sequential: yes, Cara r0 < Ann w1 < Ben r1
one client goes back
  linearizable: no
  sequential: no
```

**What differs between the languages.** "No order found" and "the empty order" are different answers. Python, Java and JavaScript use `None` or `null` for the first. In Python, `if rest:` would be a bug here, because an empty list counts as false. Go returns a second value, C++ a `bool`.

## What goes wrong
- **"We read from the leader, so it is linearizable."** A leader that was cut off may not know that it was replaced. It answers with old data. It must first confirm its role or hold a valid [[lease-fencing|lease]].
- **"Our replication is synchronous."** With PostgreSQL's default `synchronous_commit = on` and a synchronous standby, the commit waits until the standby has *stored* the log, not until it has *applied* it. A read there may still be old. The setting `remote_apply` waits for that too.
- **Read, then write.** Both steps are linearizable, but another client can come between them. Use one atomic step, such as [[compare-and-swap]].
- **A cache in front.** The database keeps the promise, and the [[cache-aside|cache]] breaks it.

| Choose | When |
|---|---|
| Linearizable | Locks, leader choice, unique names, the last item in stock |
| Causal, or only "each user sees their own writes" | Comments, chats, a user's own profile |
| Eventual | Counters on a page, recommendations |

## One level deeper
**Do not mix it up with serializable.** [[isolation-levels|Serializable]] is about [[transaction|transactions]] over many items: the result equals *some* order, one after the other. That order may ignore real time. Linearizable is about single operations on one item, and real time counts. Both together are **strict serializable**. Spanner offers this. It waits a few milliseconds before a commit becomes visible, until the uncertainty of its clocks has passed.

**Linearizability composes.** If every item is linearizable, the whole store is. Sequential consistency has no such property. Start with x = 0 and y = 0. Client 1 writes x = 1 and then reads y = 0. Client 2 writes y = 1 and then reads x = 0. For x alone and for y alone there is a valid order. For both together there is none. Processors show the same effect between threads, see [[memory-ordering]].

**An operation without an answer** has no end. After a timeout, a write may take effect at any later moment, or never. A checker must allow both. Tools such as Porcupine and Jepsen's Knossos do this on recorded histories. In general the check is NP-complete, so long histories are expensive.

Defaults matter: etcd gives linearizable reads unless you ask for `serializable` ones. ZooKeeper answers a read from the connected server, which may be behind. `sync` helps there.

## Check yourself
? A write runs from 10 to 50. One read from 20 to 30 returns the new value. Another read from 35 to 45 returns the old one. Is this linearizable?
! No. The first read proves that the write took effect before 30. The second read starts after that, so it must return the new value, although the write has not yet returned.

? What is the difference between linearizable and sequential consistency?
! Both ask for one order that all clients agree on. In a linearizable history, this order must also respect real time: what finished earlier comes earlier. Sequential consistency only keeps the order inside each client, so a client may read old values.

? A service writes a record and puts a message in a queue. The consumer reads the record and sometimes finds nothing. All parts are healthy. What happens, and what can you do?
! The consumer reads from a copy that is behind, and the message was faster than the replication. Read from the leader, send the version in the message and wait until the copy has it, or put the data itself into the message.

? Why is a linearizable read slower even on a normal day?
! The server that answers must be sure that no newer value exists. It has to ask a majority, or hold a lease that was confirmed by a majority. A copy nearby cannot decide this alone.
