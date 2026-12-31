short: When the network between copies is cut, a store must either refuse some requests or give answers that may be wrong. That is CAP. PACELC adds the normal day: without a cut, you still pay for consistency with delay.
lessons: distributed-systems/6, system-design/3, system-design/6
---
## In plain words
Two clerks in two cities sell tickets for one theatre. Before each sale they call each other. One day the phone line is dead, and a customer wants the last seat. The clerk has two choices. She can say "sorry, not now", and lose a sale. Or she can sell, and hope that her colleague did not sell the same seat. No clever trick gives her a third choice, because she cannot know what happened in the other city.

The **CAP theorem** says exactly this about stores with several copies: during a network partition, a store cannot be both consistent and available. A **network partition** is a cut: some nodes cannot reach some others, although all of them are running.

## Why it exists
In the 1990s web companies began to run databases on many machines. Teams wanted all of it: always the newest data, always an answer, and no trouble when a cable breaks. Eric Brewer stated in 2000 that this is impossible. Seth Gilbert and Nancy Lynch proved it in 2002.

The theorem saves you from a search for a product that cannot exist. It also gives you a good design question: **"What should this operation do when the other copies cannot be reached?"** If you do not answer it, your database answers for you, and you learn the answer in an outage.

## How it works
The three letters have narrow meanings, narrower than the everyday words:

| Letter | Meaning in the theorem | It does not mean |
|---|---|---|
| C, consistency | [[linearizability]]: every read sees the last finished write | The C of ACID |
| A, availability | **Every** node that runs answers **every** request without an error | "The site is up" |
| P, partition tolerance | The store keeps its promise although messages are lost | Something you can switch off |

### The proof
```seq
note: x is 1 on both. The network between A and B is cut
Client 1 -> Node A: write x = 2
Node A --> Client 1: OK (it must answer: available)
Client 2 -> Node B: read x
Node B --> Client 2: 1 (it must answer, and knows only 1)
```

The write was finished before the read began. So a consistent store must return 2. But B never heard of it. For B, the world looks the same whether the write happened or not. B can only choose:

1. **Refuse or wait.** The store stays consistent and is not available.
2. **Answer with 1.** The store stays available and is not consistent.

A is in the same position: if it says OK, it cannot know that B will hear of it.

### Why "choose two of three" is wrong
You do not choose P. Cables and switches fail whether you like it or not. You choose the behaviour during the cut: **C or A**. Without a cut, a store can offer both.

### PACELC
CAP says nothing about normal days. Daniel Abadi added the second half: if there is a **P**artition, choose **A** or **C**; **E**lse, choose **L**atency or **C**onsistency. To be sure that an answer is the newest, a node must talk to others *before* it answers. This costs a round trip each time.

## Worked example
A store has three copies: Mumbai, Frankfurt and Virginia. The leader is in Mumbai. We assume round trips of 110 ms from Mumbai to Frankfurt and 190 ms to Virginia. The local work takes 2 ms.

**A normal day.** A write must reach a majority, so two of three. The leader itself counts as one:

| Setting | Waits for | One write | Five writes, one after another |
|---|---|---|---|
| Consistent | the faster of the two others, Frankfurt | 2 + 110 = 112 ms | 560 ms |
| Fast | nobody, copies follow later | 2 ms | 10 ms |

**A cut.** Mumbai cannot reach the other two for 26 minutes. Half of the users are near Mumbai.

| Setting | Frankfurt and Virginia | Mumbai |
|---|---|---|
| Consistent | A majority. They choose a new leader and continue | Refuses, so half of the users get errors |
| Available | Continue | Continues. Conflicts must be repaired later |

Now compare the two halves. A year has 525,600 minutes. The cut lasts for 26 of them, 0.005% of the time. The 110 ms are paid in the other 99.995%. This is why the "else" half of PACELC often matters more in a design.

## In code
Three nodes A, B and C hold `x`. Then C is cut off. The same requests run in both modes. In consistent mode a node answers only if it reaches a majority. In available mode it always answers, and after the cut the higher version wins, with the node name as the rule for a tie. This is a simulation: a "network" is just a list of who reaches whom.

```python
class Store:
    def __init__(self, consistent):
        self.consistent = consistent
        self.data = {n: (1, "A", 1) for n in "ABC"}     # version, writer, value
        self.group = {n: "ABC" for n in "ABC"}          # whom each node can reach
        self.confirmed = []

    def cut(self):
        self.group = {"A": "AB", "B": "AB", "C": "C"}

    def refuses(self, node):
        return self.consistent and len(self.group[node]) < 2    # 2 of 3 are a majority

    def newest(self, node):
        return max(self.data[n] for n in self.group[node])

    def write(self, node, value):
        if self.refuses(node):
            return "error, no majority"
        entry = (self.newest(node)[0] + 1, node, value)
        for n in self.group[node]:
            self.data[n] = entry
        self.confirmed.append(value)
        return "ok"

    def read(self, node):
        return "error, no majority" if self.refuses(node) else self.newest(node)[2]

    def heal(self):
        winner = max(self.data.values())                # the highest version, then the name
        self.data = {n: winner for n in "ABC"}
        return winner[2], len([v for v in self.confirmed if v != winner[2]])

for name, consistent in [("consistent", True), ("available", False)]:
    s = Store(consistent)
    s.cut()
    print(name)
    print("  write 2 at A:", s.write("A", 2))
    print("  read at C:", s.read("C"))
    print("  write 3 at C:", s.write("C", 3))
    print("  read at A:", s.read("A"))
    value, lost = s.heal()
    print(f"  after the cut: {value} everywhere, confirmed writes lost: {lost}")
```

```java
import java.util.*;

public class Main {
    record Entry(int version, int writer, int value) {}
    static final Comparator<Entry> ORDER = // the highest version wins, then the node
            Comparator.comparingInt(Entry::version).thenComparingInt(Entry::writer);
    static final int A = 0, C = 2;

    static class Store {
        final boolean consistent;
        final Entry[] data = new Entry[3];
        int[][] group = {{0, 1, 2}, {0, 1, 2}, {0, 1, 2}}; // whom each node can reach
        final List<Integer> confirmed = new ArrayList<>();

        Store(boolean consistent) {
            this.consistent = consistent;
            Arrays.fill(data, new Entry(1, A, 1));
        }
        void cut() { group = new int[][] {{0, 1}, {0, 1}, {2}}; }

        boolean refuses(int node) { return consistent && group[node].length < 2; } // 2 of 3

        Entry newest(int node) {
            return Arrays.stream(group[node]).mapToObj(n -> data[n]).max(ORDER).orElseThrow();
        }
        String write(int node, int value) {
            if (refuses(node)) return "error, no majority";
            var entry = new Entry(newest(node).version + 1, node, value);
            for (int n : group[node]) data[n] = entry;
            confirmed.add(value);
            return "ok";
        }
        String read(int node) {
            return refuses(node) ? "error, no majority" : String.valueOf(newest(node).value);
        }
        String heal() {
            var winner = Arrays.stream(data).max(ORDER).orElseThrow();
            Arrays.fill(data, winner);
            long lost = confirmed.stream().filter(v -> v != winner.value).count();
            return winner.value + " everywhere, confirmed writes lost: " + lost;
        }
    }

    public static void main(String[] args) {
        for (boolean consistent : new boolean[] {true, false}) {
            var s = new Store(consistent);
            s.cut();
            System.out.println(consistent ? "consistent" : "available");
            System.out.println("  write 2 at A: " + s.write(A, 2));
            System.out.println("  read at C: " + s.read(C));
            System.out.println("  write 3 at C: " + s.write(C, 3));
            System.out.println("  read at A: " + s.read(A));
            System.out.println("  after the cut: " + s.heal());
        }
    }
}
```

```cpp
#include <algorithm>
#include <array>
#include <compare>
#include <iostream>
#include <string>
#include <vector>

struct Entry {
    int version, writer, value;
    auto operator<=>(const Entry&) const = default;   // the highest version, then the node
};
constexpr size_t A = 0, C = 2;
struct Store {
    bool consistent;
    std::array<Entry, 3> data{Entry{1, 0, 1}, Entry{1, 0, 1}, Entry{1, 0, 1}};
    std::array<std::vector<size_t>, 3> group{};       // whom each node can reach
    std::vector<int> confirmed{};

    void cut() { group = {{{0, 1}, {0, 1}, {2}}}; }
    bool refuses(size_t node) const { return consistent && group[node].size() < 2; }  // 2 of 3
    Entry newest(size_t node) const {
        Entry best{0, 0, 0};
        for (size_t n : group[node]) best = std::max(best, data[n]);
        return best;
    }
    std::string write(size_t node, int value) {
        if (refuses(node)) return "error, no majority";
        Entry entry{newest(node).version + 1, static_cast<int>(node), value};
        for (size_t n : group[node]) data[n] = entry;
        confirmed.push_back(value);
        return "ok";
    }
    std::string read(size_t node) const {
        return refuses(node) ? "error, no majority" : std::to_string(newest(node).value);
    }
    std::string heal() {
        Entry winner = *std::max_element(data.begin(), data.end());
        data.fill(winner);
        auto kept = std::count(confirmed.begin(), confirmed.end(), winner.value);
        auto lost = static_cast<long>(confirmed.size()) - static_cast<long>(kept);
        return std::to_string(winner.value) + " everywhere, confirmed writes lost: "
             + std::to_string(lost);
    }
};

int main() {
    for (bool consistent : {true, false}) {
        Store s{consistent};
        s.cut();
        std::cout << (consistent ? "consistent" : "available") << "\n";
        std::cout << "  write 2 at A: " << s.write(A, 2) << "\n  read at C: " << s.read(C) << "\n";
        std::cout << "  write 3 at C: " << s.write(C, 3) << "\n  read at A: " << s.read(A) << "\n";
        std::cout << "  after the cut: " << s.heal() << "\n";
    }
}
```

```go
package main

import "fmt"

type Entry struct{ version, writer, value int }

const A, C = 0, 2

type Store struct {
	consistent bool
	data       [3]Entry
	group      [3][]int // whom each node can reach
	confirmed  map[int]bool
}

func (s *Store) refuses(node int) bool { return s.consistent && len(s.group[node]) < 2 } // 2 of 3

func (s *Store) newest(nodes []int) (best Entry) {
	for _, n := range nodes { // the highest version wins, then the node
		e := s.data[n]
		if e.version > best.version || e.version == best.version && e.writer > best.writer {
			best = e
		}
	}
	return best
}

func (s *Store) write(node, value int) string {
	if s.refuses(node) {
		return "error, no majority"
	}
	entry := Entry{s.newest(s.group[node]).version + 1, node, value}
	for _, n := range s.group[node] {
		s.data[n] = entry
	}
	s.confirmed[value] = true
	return "ok"
}

func (s *Store) read(node int) string {
	if s.refuses(node) {
		return "error, no majority"
	}
	return fmt.Sprint(s.newest(s.group[node]).value)
}

func main() {
	for _, consistent := range []bool{true, false} {
		cut := [3][]int{{0, 1}, {0, 1}, {2}}
		s := &Store{consistent, [3]Entry{{1, A, 1}, {1, A, 1}, {1, A, 1}}, cut, map[int]bool{}}
		fmt.Println(map[bool]string{true: "consistent", false: "available"}[consistent])
		fmt.Printf("  write 2 at A: %s\n  read at C: %s\n", s.write(A, 2), s.read(C))
		fmt.Printf("  write 3 at C: %s\n  read at A: %s\n", s.write(C, 3), s.read(A))
		w := s.newest([]int{0, 1, 2})
		s.data = [3]Entry{w, w, w}
		delete(s.confirmed, w.value) // what is left was confirmed and is gone
		fmt.Printf("  after the cut: %d everywhere, confirmed writes lost: %d\n",
			w.value, len(s.confirmed))
	}
}
```

```js
const newer = (a, b) =>                       // the highest version wins, then the node name
  a.version > b.version || (a.version === b.version && a.writer > b.writer) ? a : b;

class Store {
  constructor(consistent) {
    this.consistent = consistent;
    const start = { version: 1, writer: 'A', value: 1 };
    this.data = { A: start, B: start, C: start };
    this.group = { A: 'ABC', B: 'ABC', C: 'ABC' };  // whom each node can reach
    this.confirmed = [];
  }
  cut() { this.group = { A: 'AB', B: 'AB', C: 'C' }; }
  refuses(node) { return this.consistent && this.group[node].length < 2; } // 2 of 3
  newest(nodes) { return [...nodes].map(n => this.data[n]).reduce(newer); }

  write(node, value) {
    if (this.refuses(node)) return 'error, no majority';
    const entry = { version: this.newest(this.group[node]).version + 1, writer: node, value };
    for (const n of this.group[node]) this.data[n] = entry;
    this.confirmed.push(value);
    return 'ok';
  }
  read(node) {
    return this.refuses(node) ? 'error, no majority' : this.newest(this.group[node]).value;
  }
  heal() {
    const winner = this.newest('ABC');
    this.data = { A: winner, B: winner, C: winner };
    return [winner.value, this.confirmed.filter(v => v !== winner.value).length];
  }
}

for (const consistent of [true, false]) {
  const s = new Store(consistent);
  s.cut();
  console.log(consistent ? 'consistent' : 'available');
  console.log('  write 2 at A:', s.write('A', 2));
  console.log('  read at C:', s.read('C'));
  console.log('  write 3 at C:', s.write('C', 3));
  console.log('  read at A:', s.read('A'));
  const [value, lost] = s.heal();
  console.log(`  after the cut: ${value} everywhere, confirmed writes lost: ${lost}`);
}
```

```output
consistent
  write 2 at A: ok
  read at C: error, no majority
  write 3 at C: error, no majority
  read at A: 2
  after the cut: 2 everywhere, confirmed writes lost: 0
available
  write 2 at A: ok
  read at C: 1
  write 3 at C: ok
  read at A: 2
  after the cut: 3 everywhere, confirmed writes lost: 1
```

**What differs between the languages.** The rule "highest version, then node" is a comparison of several fields. Python tuples and the C++ operator `<=>` do it from left to right for free. Java builds a comparator, and Go and JavaScript spell it out. In all five versions, note that C refuses the **read** as well. A store that refuses only writes on the small side still returns old data.

## What goes wrong
- **One label for a whole product.** "We use a CP database" says little. In [[replication|replicated]] stores the behaviour often depends on the setting of each request. Cassandra lets each query choose its level, from `ONE` to `ALL`. Decide per operation.
- **"Available" without a plan for later.** Both sides accept writes, the cut ends, and the last write wins. Confirmed orders disappear. If you choose A, also decide how to merge. See [[eventual-consistency]].
- **Only two nodes.** A tool promotes the second one after a cut, and both are leaders. This is a [[failover|split brain]]. Use three voters, so that only one side can have a majority.
- **CAP as an excuse for a slow or wrong page.** A stale profile page on a normal day has nothing to do with CAP. It is the L of PACELC, and it can be changed.

| Choose during a cut | When |
|---|---|
| Refuse (C) | Payments, the last seat, locks, permissions |
| Answer (A) | Shopping cart, likes, product pages, sensor data |

## One level deeper
**A partition is a decision, not only a cable.** A node does not see "the network is cut". It sees only that no answer came. When its [[timeout]] ends, it must either go on alone or give up. A garbage collection pause or a full network queue looks the same. So the choice of CAP hides in every timeout.

**A can be too strong a word.** A [[quorum|majority]] store with a good load balancer can send all users to the large side. Then nearly nobody sees an error, although the store is not "available" in the sense of the theorem. Google describes Spanner in this way: it chooses consistency, but its private network makes cuts so rare that users hardly notice.

**There is ground between the extremes.** The theorem forbids only linearizability together with full availability. Causal consistency can survive a cut, if each client stays with its server.

Two real cases: a MongoDB primary that loses contact with the majority steps down and takes no more writes. PostgreSQL with one synchronous standby makes commits **wait** when that standby is gone. A commit that hangs is also "not available".

## Check yourself
? State the CAP theorem in one exact sentence.
! During a network partition, a replicated store cannot give linearizable reads and writes and also let every running node answer every request.

? Why is "a CA system" not a useful choice for a store on several machines?
! It would mean that partitions never happen. When one does happen, the store still has to refuse or to give possibly wrong answers. So it is really one of the other two, only without a plan.

? In consistent mode, why must the cut-off node refuse reads too?
! The other side may have accepted a newer write. The node cannot find out. If it answers with its own copy, the answer may be old, and the store is no longer linearizable.

? A team says: "We chose A, so our users never see errors." After a one-hour cut between two regions, support gets complaints about missing changes. What happened?
! Both regions accepted changes to the same items. After the cut, one version of each item won, and the other confirmed one was dropped. The errors did not vanish, they came later and without a message. The team needs a merge rule, one home region per item, or a refusal for the operations that cannot be merged.
