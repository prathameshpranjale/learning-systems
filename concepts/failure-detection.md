short: A failure detector decides from silence whether another machine is dead. It can never be sure, because a slow machine looks the same. Gossip spreads its findings through a large cluster without a central monitor.
lessons: distributed-systems/3, distributed-systems/0, microservices/5
---
## In plain words
A friend always sends you a message in the evening. Tonight nothing comes. After one hour you do nothing. After two days you call the neighbours. The silence did not tell you what happened. You only decided how much silence is too much.

A **failure detector** makes the same decision for machines. Each node sends a small sign of life, a **heartbeat**, at a fixed interval. If the sign is missing for too long, the detector calls the node dead. **Gossip** is how the news then travels: each node tells a few random others, like a rumour.

## Why it exists
A program that crashes on your own computer leaves an exit code. A machine that crashes behind a network leaves nothing. You see only that no answer comes. The reason can be a crash, a full queue, a long garbage collection pause, or a broken cable between you and a healthy machine. **From outside, these cases look the same.**

Still, the system must act. Somebody must take over the work, and requests must go elsewhere. A single [[timeout]] protects one call, but then every caller finds out alone, again and again. A failure detector collects this knowledge and shares it.

It can make two mistakes, and a better value for one makes the other worse:

| Mistake | Cause | Cost |
|---|---|---|
| A living node is declared dead | Limit too short | Needless moving of work, perhaps two owners |
| A dead node is noticed late | Limit too long | Requests fail during the whole time |

## How it works
### Heartbeat with a fixed limit
The node sends every second. The observer stores the time of the last arrival. If `now - last` reaches the limit, the node counts as dead. The observer must measure with a clock that never jumps, see [[clocks]].

### Suspect first
Two levels are better than one. After a short silence the node is only **suspected**: it gets no new work, but nothing is moved. After a longer silence it is **dead**, and others take over.

```graph
node Alive 0 0
node Suspected 2 0
node Dead 4 0
Alive -> Suspected: short silence
Suspected -> Alive: sign of life
Suspected -> Dead: long silence
```

### Ask others
Perhaps only your own line is broken. The **SWIM** protocol therefore asks a few other nodes to try before it suspects anybody:

```seq
A -> B: ping
note: No answer within the probe timeout
A -> C: please ping B for me
C -> B: ping
B --> C: ack
C --> A: B is alive
```

### Spread the news by gossip
At each interval a node sends its news to a few random nodes. The number of nodes that know it multiplies in each round. If each node tells 3 others, at best 1, 4, 16, 64, 256, 1,024 nodes know it: five rounds for a thousand nodes. Real clusters need a few more, because some messages reach nodes that already know. So the number of rounds grows only with the logarithm of the cluster size, and every node sends about the same small amount.

Gossip has one problem: old news arrives late. The message "B is suspected" can still travel when B has long answered. So each node has an **incarnation number**, and only the node itself may raise it. "Alive, incarnation 1" beats "suspected, incarnation 0", in whatever order they arrive.

## Worked example
Heartbeats are due every second. The limits are 3 s for "suspected" and 8 s for "dead". B freezes after its heartbeat at second 2 and wakes at second 7. C crashes after its heartbeat at second 3.

| Second | Silence of B | Silence of C | State |
|---|---|---|---|
| 3 | 1 | 0 | All alive |
| 5 | 3 | 2 | B suspected |
| 6 | 4 | 3 | B and C suspected |
| 7 | 0 | 4 | B is back with incarnation 1 |
| 9 | 0 | 6 | An old rumour about B arrives, ignored |
| 11 | 0 | 8 | C dead |

With one fixed limit of 3 s, B would have been removed at second 5, although it was healthy again two seconds later. The price: C really crashed, and the decision took 8 s.

## In code
A simulation of this table with a counter in place of a real clock. The observer keeps one record per node. To stay short, it also plays the part of B: a real node hears by gossip that it is suspected, raises its own incarnation number and sends the answer.

```python
SUSPECT, DEAD = 3, 8

class Peer:
    def __init__(self, name, silent_from, silent_to):
        self.name, self.silent_from, self.silent_to = name, silent_from, silent_to
        self.last, self.incarnation, self.state = 0, 0, "alive"

    def sends(self, now):
        return not self.silent_from <= now < self.silent_to

def rumour(p, now, incarnation):        # "p is suspected", heard from another node
    if incarnation < p.incarnation:
        print(f"{now} s: old rumour about {p.name} ignored")
    elif p.state == "alive":
        p.state = "suspected"

peers = [Peer("B", 3, 7), Peer("C", 4, 99), Peer("D", 99, 99)]
too_early = []
for now in range(1, 13):
    for p in peers:
        if p.sends(now):
            p.last = now
            if p.state == "suspected":  # it defends itself with a higher number
                p.incarnation += 1
                p.state = "alive"
                too_early.append(p.name)
                print(f"{now} s: {p.name} alive again, incarnation {p.incarnation}")
        elif p.state == "alive" and now - p.last >= SUSPECT:
            p.state = "suspected"
            print(f"{now} s: {p.name} suspected")
        elif p.state == "suspected" and now - p.last >= DEAD:
            p.state = "dead"
            print(f"{now} s: {p.name} dead")
    if now == 9:
        rumour(peers[0], now, 0)
print("final:", *[f"{p.name}={p.state}" for p in peers])
print("one limit of 3 s would have removed by mistake:", *too_early)
```

```java
import java.util.*;
import java.util.stream.*;

public class Main {
    static final int SUSPECT = 3, DEAD = 8;
    enum State { alive, suspected, dead }

    static class Peer {
        final String name;
        final int silentFrom, silentTo;
        int last = 0, incarnation = 0;
        State state = State.alive;
        Peer(String name, int from, int to) { this.name = name; silentFrom = from; silentTo = to; }
        boolean sends(int now) { return now < silentFrom || now >= silentTo; }
    }

    static void say(int now, String text) { System.out.println(now + " s: " + text); }

    static void rumour(Peer p, int now, int incarnation) {  // "p is suspected", from another node
        if (incarnation < p.incarnation) say(now, "old rumour about " + p.name + " ignored");
        else if (p.state == State.alive) p.state = State.suspected;
    }

    public static void main(String[] args) {
        var peers = List.of(new Peer("B", 3, 7), new Peer("C", 4, 99), new Peer("D", 99, 99));
        var tooEarly = new ArrayList<String>();
        for (int now = 1; now <= 12; now++) {
            for (Peer p : peers) {
                if (p.sends(now)) {
                    p.last = now;
                    if (p.state == State.suspected) {   // it defends itself with a higher number
                        p.incarnation++;
                        p.state = State.alive;
                        tooEarly.add(p.name);
                        say(now, p.name + " alive again, incarnation " + p.incarnation);
                    }
                } else if (p.state == State.alive && now - p.last >= SUSPECT) {
                    p.state = State.suspected;
                    say(now, p.name + " suspected");
                } else if (p.state == State.suspected && now - p.last >= DEAD) {
                    p.state = State.dead;
                    say(now, p.name + " dead");
                }
            }
            if (now == 9) rumour(peers.get(0), now, 0);
        }
        System.out.println("final: "
            + peers.stream().map(p -> p.name + "=" + p.state).collect(Collectors.joining(" ")));
        System.out.println("one limit of 3 s would have removed by mistake: "
            + String.join(" ", tooEarly));
    }
}
```

```cpp
#include <iostream>
#include <string>
#include <vector>

constexpr int SUSPECT = 3, DEAD = 8;

struct Peer {
    std::string name;
    int silent_from, silent_to;
    int last = 0, incarnation = 0;
    std::string state = "alive";
    bool sends(int now) const { return now < silent_from || now >= silent_to; }
};

void say(int now, const std::string& text) { std::cout << now << " s: " << text << "\n"; }

void rumour(Peer& p, int now, int incarnation) {    // "p is suspected", heard from another node
    if (incarnation < p.incarnation) say(now, "old rumour about " + p.name + " ignored");
    else if (p.state == "alive") p.state = "suspected";
}

int main() {
    std::vector<Peer> peers;
    peers.push_back(Peer{.name = "B", .silent_from = 3, .silent_to = 7});
    peers.push_back(Peer{.name = "C", .silent_from = 4, .silent_to = 99});
    peers.push_back(Peer{.name = "D", .silent_from = 99, .silent_to = 99});
    std::string too_early;
    for (int now = 1; now <= 12; now++) {
        for (auto& p : peers) {
            if (p.sends(now)) {
                p.last = now;
                if (p.state == "suspected") {       // it defends itself with a higher number
                    p.incarnation++;
                    p.state = "alive";
                    too_early += " " + p.name;
                    say(now, p.name + " alive again, incarnation " + std::to_string(p.incarnation));
                }
            } else if (p.state == "alive" && now - p.last >= SUSPECT) {
                p.state = "suspected";
                say(now, p.name + " suspected");
            } else if (p.state == "suspected" && now - p.last >= DEAD) {
                p.state = "dead";
                say(now, p.name + " dead");
            }
        }
        if (now == 9) rumour(peers[0], now, 0);
    }
    std::cout << "final:";
    for (auto& p : peers) std::cout << " " << p.name << "=" << p.state;
    std::cout << "\none limit of 3 s would have removed by mistake:" << too_early << "\n";
}
```

```go
package main

import "fmt"

const suspectAfter, deadAfter = 3, 8

type Peer struct {
	name                 string
	silentFrom, silentTo int
	last, incarnation    int
	state                string
}

func (p *Peer) sends(now int) bool { return now < p.silentFrom || now >= p.silentTo }

// rumour: "p is suspected", heard from another node
func (p *Peer) rumour(now, incarnation int) {
	if incarnation < p.incarnation {
		fmt.Printf("%d s: old rumour about %s ignored\n", now, p.name)
	} else if p.state == "alive" {
		p.state = "suspected"
	}
}

func main() {
	peers := []*Peer{
		{"B", 3, 7, 0, 0, "alive"}, {"C", 4, 99, 0, 0, "alive"}, {"D", 99, 99, 0, 0, "alive"},
	}
	tooEarly, final := "", "final:"
	for now := 1; now <= 12; now++ {
		for _, p := range peers {
			silence := now - p.last
			switch {
			case p.sends(now):
				p.last = now
				if p.state == "suspected" { // it defends itself with a higher number
					p.incarnation++
					p.state = "alive"
					tooEarly += " " + p.name
					fmt.Printf("%d s: %s alive again, incarnation %d\n", now, p.name, p.incarnation)
				}
			case p.state == "alive" && silence >= suspectAfter:
				p.state = "suspected"
				fmt.Printf("%d s: %s suspected\n", now, p.name)
			case p.state == "suspected" && silence >= deadAfter:
				p.state = "dead"
				fmt.Printf("%d s: %s dead\n", now, p.name)
			}
		}
		if now == 9 {
			peers[0].rumour(now, 0)
		}
	}
	for _, p := range peers {
		final += " " + p.name + "=" + p.state
	}
	fmt.Println(final)
	fmt.Println("one limit of 3 s would have removed by mistake:" + tooEarly)
}
```

```js
const SUSPECT = 3, DEAD = 8;

class Peer {
  constructor(name, silentFrom, silentTo) {
    Object.assign(this, { name, silentFrom, silentTo, last: 0, incarnation: 0, state: 'alive' });
  }
  sends(now) { return now < this.silentFrom || now >= this.silentTo; }
}

const say = (now, text) => console.log(`${now} s: ${text}`);

function rumour(p, now, incarnation) { // "p is suspected", heard from another node
  if (incarnation < p.incarnation) say(now, `old rumour about ${p.name} ignored`);
  else if (p.state === 'alive') p.state = 'suspected';
}

const peers = [new Peer('B', 3, 7), new Peer('C', 4, 99), new Peer('D', 99, 99)];
const tooEarly = [];
for (let now = 1; now <= 12; now++) {
  for (const p of peers) {
    if (p.sends(now)) {
      p.last = now;
      if (p.state === 'suspected') { // it defends itself with a higher number
        p.incarnation++;
        p.state = 'alive';
        tooEarly.push(p.name);
        say(now, `${p.name} alive again, incarnation ${p.incarnation}`);
      }
    } else if (p.state === 'alive' && now - p.last >= SUSPECT) {
      p.state = 'suspected';
      say(now, `${p.name} suspected`);
    } else if (p.state === 'suspected' && now - p.last >= DEAD) {
      p.state = 'dead';
      say(now, `${p.name} dead`);
    }
  }
  if (now === 9) rumour(peers[0], now, 0);
}
console.log('final:', ...peers.map(p => `${p.name}=${p.state}`));
console.log('one limit of 3 s would have removed by mistake:', ...tooEarly);
```

```output
5 s: B suspected
6 s: C suspected
7 s: B alive again, incarnation 1
9 s: old rumour about B ignored
11 s: C dead
final: B=alive C=dead D=alive
one limit of 3 s would have removed by mistake: B
```

**What differs between the languages.** In a real program the pause often comes from your own runtime. A Java process can stop all its threads for garbage collection, and a long synchronous function in Node.js blocks the timer that sends the heartbeat. Any process stops if it gets no CPU time. So the observer should also check itself: if its own loop was late, it must not blame the others.

## What goes wrong
- **The heartbeat comes from a separate thread.** The workers hang, but the small thread continues to report "I am here". Send the heartbeat from the work loop, or include the age of the last finished job.
- **The limit is shorter than normal pauses.** Each night during the backup, healthy nodes "die" and come back. Measure the longest normal gap first, and set the limit well above it.
- **Everybody seems dead.** If 80% of the nodes vanish in one second, your own network is the likely problem. Do not remove more than a fixed share automatically.
- **The verdict is taken as a fact.** The node was only slow, wakes up and continues to write. Any takeover needs a protection against the old owner, see [[failover]].

| Choose | When |
|---|---|
| One observer, fixed limit | A few stateless servers behind a load balancer. A wrong alarm is cheap |
| Suspected, then dead | Removing a node moves data or sessions |
| Gossip with SWIM | Hundreds of nodes, and no central monitor wanted |
| Lease in a consensus store | Exactly one leader must exist, see [[raft]] |

## One level deeper
**Learn the limit from the traffic.** The **phi accrual** detector gives no yes or no, but a number for the suspicion that grows with the silence. Cassandra assumes that the gaps follow an exponential distribution, so the formula is short: `phi = 0.434 x silence / mean gap`. The default limit is 8 (`phi_convict_threshold`). With a mean gap of 1 s, that is 8 / 0.434 = about 18 s of silence. If the network slows down and the mean gap becomes 1.5 s, the detector waits about 28 s, without any new setting. The learning has a border: Cassandra ignores gaps above 2 s by default, so that one long outage does not make it too patient.

**Real numbers for SWIM.** The Go library `memberlist`, used by Consul, probes one node each second in its LAN profile, waits 500 ms, and then asks 3 others. The shortest suspicion time is 4 x log10(nodes) x 1 s, so 8 s for 100 nodes and 12 s for 1,000. A larger cluster waits longer, because news needs more rounds to reach everybody. The timer starts at six times this value and drops to the shortest one when two other nodes report the same suspicion. A node that is alone with its suspicion waits longer, because it may be the slow one itself.

**The limit that no algorithm removes.** In a network without a maximum delay, no detector can be both complete (it finds every crash) and accurate (it never blames a living node). If the network splits, each side honestly declares the other side dead. So a detector is only a **hint**. Safety must come from somewhere else: a majority vote ([[quorum]]) and a number that shuts out the old owner ([[lease-fencing|fencing]]).

## Check yourself
? Why can a failure detector never be sure?
! It sees only silence. A crashed node, a paused node, a slow network and a broken line all produce the same silence.

? Heartbeats come every 2 s, and the limit is 10 s after the last arrival. How long after a crash is the node declared dead?
! Between about 8 and 10 s. If it crashes just after a heartbeat, the full 10 s pass. If it crashes just before the next one, 2 s of the limit are already over.

? What is the incarnation number for?
! It orders the messages about one node. Only that node may raise it, so its answer "I am alive" beats any older rumour, even if the rumour arrives later.

? Your cluster of 200 nodes uses gossip. Somebody wants to read from it which node is the leader. Is that a good idea?
! No. Gossip spreads fast but not at the same moment, so for some seconds nodes disagree, and two could act as leader. Use a store with consensus for the leader, and gossip for membership and load.

? Every day at 03:00 five healthy nodes are declared dead for a few seconds. What do you look at?
! What runs at 03:00: a backup, a compaction, a batch job. Compare the gap between heartbeats with pauses of the disk, the garbage collector and the CPU limit. Remove the pause, or make the suspicion phase longer.
