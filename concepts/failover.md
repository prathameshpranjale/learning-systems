short: Failover moves the work of a dead leader to a standby machine. The hard part is not starting the new leader but making sure that the old one has stopped. Two leaders at the same time are called split brain.
lessons: distributed-systems/4, distributed-systems/17, caching/12, system-design/4
---
## In plain words
The captain of a ship does not answer. The first officer takes command, and the ship goes on. That is **failover**: a standby takes over the role of a machine that seems to be dead.

Now imagine that the captain was only asleep. He wakes up and gives orders, and so does the officer. Half of the crew follows one, half follows the other. This is **split brain**: two machines both believe that they are the leader, and both accept writes. A good failover therefore has two parts. A new leader starts, and the old one surely can no longer give orders.

## Why it exists
With [[replication]] you have a second copy of the data. But a copy does nothing by itself. It does not accept writes, and no client talks to it.

Without automatic failover, a person gets an alarm at night, opens a laptop, checks what happened, promotes the standby and changes the address. Thirty minutes are a good result. A promise of 99.95% per month allows only about 22.

A program can do the same in well under a minute. But a program also makes mistakes faster. It cannot see whether the leader is dead or only unreachable, because [[failure-detection]] gives a suspicion and no proof. So the procedure must be safe **even if the suspicion is wrong**.

## How it works
```flow
detect > agree > shut out the old leader > choose > promote > redirect the clients > repair the old leader
```

1. **Detect.** Health checks or heartbeats stay without an answer.
2. **Agree.** A majority of observers must see the same, for example 2 of 3. One observer alone may only have a broken line. In a network split, at most one side has a majority.
3. **Shut out the old leader** (fencing). Switch the machine off, take away its access, or give each leadership a number, the **epoch**, and refuse everything with an older number.
4. **Choose** the standby with the most complete log. Its log position decides.
5. **Promote.** It applies the rest of its log and opens for writes in the new epoch.
6. **Redirect the clients** through a proxy, a moving IP address or DNS. Cut old connections.
7. **Repair the old leader.** It may hold writes that nobody else has. Remove them, then let it follow.

Without step 3, a short network fault is enough for this picture:

```graph
node Client 1 0 0 user
node Client 2 0 2 user
node Old leader 2 0
node New leader 2 2
node Payments 4 1 store
Client 1 -> Old leader: order 12
Client 2 -> New leader: order 12
Old leader -> Payments: epoch 1, refuse!
New leader -> Payments: epoch 2, accept
```

The payment service has already seen epoch 2. So it refuses everything with epoch 1, no matter when it arrives. This check must be at the place that **receives** the write. The old leader cannot be trusted to stop, because it does not know that it has been replaced.

## Worked example
A database uses a leader key with a time limit. The key lives 30 s, and the leader renews it every 10 s. The power fails at second 14.

```timeline
unit s
Old leader: 0-14 works; 14-60! no power
Leader key: 0-10 valid; 10-40 last renewal at 10, runs out at 40
Election and promotion: 40-43 3 s
Clients: 0-14 writes work; 14-48! errors; 48-60 work again
```

| Part | Seconds |
|---|---|
| Crash until the key runs out | 40 - 14 = 26 |
| Election and promotion | 3 |
| Clients notice and connect again | 5 |
| **Writes fail for** | **34** |

The shop takes 10 orders per second, so about 340 attempts fail during this time. The replication was asynchronous and 0.2 s behind, so 10 x 0.2 = 2 **confirmed** orders are lost. The two numbers have names. **RTO**, the recovery time objective, is the longest downtime that you accept. **RPO**, the recovery point objective, is the largest loss of data that you accept.

With a key time of 5 s and a renewal every second, the downtime would be shorter. But then a pause of 5 s in the leader starts a failover that nobody needed.

## In code
A simulation with three nodes. N1 is the leader and has confirmed 12 records. The copy is asynchronous, so N2 has 10 and N3 has 11. The last part shows the late order of the old leader, once without and once with the epoch check.

```python
def decide(silent, watchers):
    action = "fail over" if silent * 2 > watchers else "wait"
    print(f"{silent} of {watchers} watchers see silence: {action}")

class Payments:
    def __init__(self, check):
        self.check, self.epoch, self.accepted = check, 0, []

    def order(self, number, node, epoch):
        if self.check and epoch < self.epoch:
            print(f"refused: order {number} from {node}, epoch {epoch} is older than {self.epoch}")
            return
        self.epoch = max(self.epoch, epoch)
        self.accepted.append(f"[{number} from {node}]")

decide(1, 3)
decide(2, 3)

old_position, old_epoch = 12, 1                 # N1, the silent leader
standbys = {"N2": 10, "N3": 11}
leader = max(standbys, key=standbys.get)        # the most complete log
position, epoch = standbys[leader], old_epoch + 1
print(f"new leader {leader} at position {position}, epoch {epoch}")
print("confirmed records lost:", old_position - position)

for check in (False, True):
    print("with epoch check" if check else "without epoch check")
    payments = Payments(check)
    payments.order(position + 1, leader, epoch)
    payments.order(old_position, "N1", old_epoch)   # N1 wakes up and sends its last order
    print("accepted:", " ".join(payments.accepted))
```

```java
import java.util.*;

public class Main {
    static void decide(int silent, int watchers) {
        String action = silent * 2 > watchers ? "fail over" : "wait";
        System.out.println(silent + " of " + watchers + " watchers see silence: " + action);
    }

    static class Payments {
        final boolean check;
        int epoch = 0;
        final List<String> accepted = new ArrayList<>();
        Payments(boolean check) { this.check = check; }

        void order(int number, String node, int epoch) {
            if (check && epoch < this.epoch) {
                System.out.println("refused: order " + number + " from " + node + ", epoch "
                    + epoch + " is older than " + this.epoch);
                return;
            }
            this.epoch = Math.max(this.epoch, epoch);
            accepted.add("[" + number + " from " + node + "]");
        }
    }

    public static void main(String[] args) {
        decide(1, 3);
        decide(2, 3);

        int oldPosition = 12, oldEpoch = 1;             // N1, the silent leader
        var standbys = Map.of("N2", 10, "N3", 11);
        var best = Collections.max(standbys.entrySet(), Map.Entry.comparingByValue());
        String leader = best.getKey();                  // the most complete log
        int position = best.getValue(), epoch = oldEpoch + 1;
        System.out.println("new leader " + leader + " at position " + position
            + ", epoch " + epoch);
        System.out.println("confirmed records lost: " + (oldPosition - position));

        for (boolean check : new boolean[] {false, true}) {
            System.out.println(check ? "with epoch check" : "without epoch check");
            var payments = new Payments(check);
            payments.order(position + 1, leader, epoch);
            payments.order(oldPosition, "N1", oldEpoch);    // N1 wakes up, sends its last order
            System.out.println("accepted: " + String.join(" ", payments.accepted));
        }
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <string>
#include <vector>

struct Node { std::string name; int position; };

void decide(int silent, int watchers) {
    std::cout << silent << " of " << watchers << " watchers see silence: "
              << (silent * 2 > watchers ? "fail over" : "wait") << "\n";
}

class Payments {
    bool check;
    int highest = 0;            // the newest epoch seen so far
public:
    std::string accepted;
    explicit Payments(bool c) : check(c) {}

    void order(int number, const std::string& node, int epoch) {
        if (check && epoch < highest) {
            std::cout << "refused: order " << number << " from " << node << ", epoch " << epoch
                      << " is older than " << highest << "\n";
            return;
        }
        highest = std::max(highest, epoch);
        accepted += " [" + std::to_string(number) + " from " + node + "]";
    }
};

int main() {
    decide(1, 3);
    decide(2, 3);

    const Node old_leader{"N1", 12};
    const int old_epoch = 1, epoch = old_epoch + 1;
    std::vector<Node> standbys{{"N2", 10}, {"N3", 11}};
    Node leader = std::ranges::max(standbys, {}, &Node::position);  // the most complete log
    std::cout << "new leader " << leader.name << " at position " << leader.position
              << ", epoch " << epoch << "\n";
    std::cout << "confirmed records lost: " << old_leader.position - leader.position << "\n";

    for (bool check : {false, true}) {
        std::cout << (check ? "with epoch check\n" : "without epoch check\n");
        Payments payments(check);
        payments.order(leader.position + 1, leader.name, epoch);
        payments.order(old_leader.position, old_leader.name, old_epoch);    // N1 wakes up
        std::cout << "accepted:" << payments.accepted << "\n";
    }
}
```

```go
package main

import "fmt"

type Node struct {
	name     string
	position int
}

type Payments struct {
	check    bool
	epoch    int // the newest epoch seen so far
	accepted string
}

func (p *Payments) Order(number int, node string, epoch int) {
	if p.check && epoch < p.epoch {
		fmt.Printf("refused: order %d from %s, epoch %d is older than %d\n",
			number, node, epoch, p.epoch)
		return
	}
	p.epoch = max(p.epoch, epoch)
	p.accepted += fmt.Sprintf(" [%d from %s]", number, node)
}

func decide(silent, watchers int) {
	action := "wait"
	if silent*2 > watchers {
		action = "fail over"
	}
	fmt.Printf("%d of %d watchers see silence: %s\n", silent, watchers, action)
}

func main() {
	decide(1, 3)
	decide(2, 3)

	old, oldEpoch := Node{"N1", 12}, 1
	leader, epoch := Node{}, oldEpoch+1
	for _, n := range []Node{{"N2", 10}, {"N3", 11}} {
		if n.position > leader.position { // the most complete log
			leader = n
		}
	}
	fmt.Printf("new leader %s at position %d, epoch %d\n", leader.name, leader.position, epoch)
	fmt.Println("confirmed records lost:", old.position-leader.position)

	for _, title := range []string{"without epoch check", "with epoch check"} {
		fmt.Println(title)
		payments := &Payments{check: title == "with epoch check"}
		payments.Order(leader.position+1, leader.name, epoch)
		payments.Order(old.position, old.name, oldEpoch) // N1 wakes up and sends its last order
		fmt.Println("accepted:" + payments.accepted)
	}
}
```

```js
function decide(silent, watchers) {
  const action = silent * 2 > watchers ? 'fail over' : 'wait';
  console.log(`${silent} of ${watchers} watchers see silence: ${action}`);
}

class Payments {
  constructor(check) { this.check = check; this.epoch = 0; this.accepted = []; }

  order(number, node, epoch) {
    if (this.check && epoch < this.epoch) {
      console.log(`refused: order ${number} from ${node}, `
        + `epoch ${epoch} is older than ${this.epoch}`);
      return;
    }
    this.epoch = Math.max(this.epoch, epoch);
    this.accepted.push(`[${number} from ${node}]`);
  }
}

decide(1, 3);
decide(2, 3);

const old = { name: 'N1', position: 12, epoch: 1 };
const standbys = [{ name: 'N2', position: 10 }, { name: 'N3', position: 11 }];
const leader = standbys.reduce((a, b) => (b.position > a.position ? b : a)); // most complete log
leader.epoch = old.epoch + 1;
console.log(`new leader ${leader.name} at position ${leader.position}, epoch ${leader.epoch}`);
console.log('confirmed records lost:', old.position - leader.position);

for (const check of [false, true]) {
  console.log(check ? 'with epoch check' : 'without epoch check');
  const payments = new Payments(check);
  payments.order(leader.position + 1, leader.name, leader.epoch);
  payments.order(old.position, old.name, old.epoch); // N1 wakes up and sends its last order
  console.log('accepted:', payments.accepted.join(' '));
}
```

```output
1 of 3 watchers see silence: wait
2 of 3 watchers see silence: fail over
new leader N3 at position 11, epoch 2
confirmed records lost: 1
without epoch check
accepted: [12 from N3] [12 from N1]
with epoch check
refused: order 12 from N1, epoch 1 is older than 2
accepted: [12 from N3]
```

**What differs between the languages.** If two standbys have the same position, four of the programs take the first one in the list. Java takes either, because `Map.of` has no fixed order. In every language, the epoch must survive a restart, so a real service stores it in the same transaction as the order. Connection pools are the other common trap: they keep connections to the old address, so limit their lifetime.

## What goes wrong
| Symptom | Cause | Fix |
|---|---|---|
| Two rows with the same number after a network fault | Split brain, the old leader was not shut out | Epoch check, or switch the old machine off first |
| Errors for 10 minutes, although the new leader is ready | Clients cached the old address or kept dead connections | Short [[dns-ttl]], a proxy, connection timeouts |
| The leader changes every few minutes | The limit is too short, or the new leader is overloaded too | Longer limit, and a minimum pause between two failovers |
| Confirmed orders are missing | Asynchronous copy, or the wrong standby was chosen | One synchronous standby, choose by log position |
| The standby does not start | Nobody had ever tried it | Practise with a planned switch, for example each quarter |

Two nodes alone cannot do safe automatic failover. If the line between them breaks, both see the same silence. You need a third vote, even if it is a small machine without data.

## One level deeper
**Patroni**, a common tool for PostgreSQL, works like the example. The leader key lives in a store with consensus, such as etcd. By default the key lives 30 s (`ttl`), the loop runs every 10 s (`loop_wait`), and a failed call is retried for 10 s (`retry_timeout`). The rule `loop_wait + 2 x retry_timeout <= ttl` gives the leader time to notice that it cannot renew the key. It then steps down **before** the key runs out for the others.

**Where this still fails.** The old leader may freeze for 40 s between "I still hold the key" and the write. When it wakes up, the key is gone, but the write goes out. Either a hardware **watchdog** restarts the machine, or the receiver checks the number, see [[lease-fencing]]. The receiver has a gap too: it refuses epoch 1 only after it has **seen** epoch 2. A late write that arrives first is still accepted. So a new leader should announce its epoch to the receiver before it starts to work. This is the difference between a good and a very good answer.

**The way back is harder.** The old leader has records that the new history does not contain. PostgreSQL's `pg_rewind` copies back the changed blocks and throws the extra records away. Save them first if clients got an OK.

**A real case.** In October 2018, the main data centre of GitHub on the US East Coast was cut off from the network hub for 43 seconds. The failover tool had a majority and moved the MySQL leaders to the West Coast. But the East had confirmed writes that were never copied, and the West had already accepted new ones. So nobody could simply switch back. The service was degraded for 24 hours and 11 minutes. The failover itself worked as configured.

Systems built on [[raft]] put these steps into the protocol. A write counts only when a majority has it, and only a node with all such writes can win the election. Then a failover loses nothing that was confirmed.

## Check yourself
? What is split brain?
! Two nodes both act as leader and accept writes. Their data goes in two directions, and no program can decide afterwards which side is right.

? Why is a majority needed, and not simply "two observers agree"?
! Two different majorities of the same group always share a member, so at most one side of a split can decide. With five observers, two can agree on each side of the split.

? The leader renews a 30 s key every 10 s and then crashes. How long until the key runs out?
! Between 20 and 30 s. If it crashes just after a renewal, 30 s are left. If it crashes just before the next one, 20 s are left.

? The old leader stops itself when it cannot renew its key. Why do you still want an epoch check?
! The process may freeze after its last check and send a write when it wakes up. Only the receiver can refuse this write safely.

? After a failover, one of six application servers still gets "cannot execute INSERT in a read-only transaction". Why?
! It still talks to the old leader, which now runs as a standby. Its pool kept the old connections, or it cached the old address. Close the connections at the failover and limit their lifetime.
