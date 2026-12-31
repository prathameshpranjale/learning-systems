short: Consensus lets several machines agree on one ordered list of commands, although some crash and messages get lost. Raft does it with one elected leader and majorities. It is the core of etcd, Consul and many databases.
lessons: distributed-systems/7, system-design/8, distributed-systems/8, distributed-systems/4
---
## In plain words
A club keeps a book of decisions. Each of five members has a copy. They elect a chair. Only the chair proposes a new line, and a line is valid when three of the five have written it down. If the chair falls ill, the others elect a new one. They vote only for a person whose book is at least as complete as their own. So no valid line is ever lost.

**Consensus** means that a group agrees on one value, or one ordered list of values, and never changes its mind, even when some members fail. **Raft** is a consensus algorithm with a strong leader, designed to be easy to understand.

## Why it exists
[[replication|Replication]] with one leader is simple while the leader lives. When it dies, somebody must choose the next one. A script may promote a second leader while the first one is only cut off. Then two leaders accept different writes, a [[failover|split brain]].

The members must therefore decide *together* who leads, and which writes count. Paxos, published by Leslie Lamport in 1998, solved this, but many engineers found it hard to understand and to build. Diego Ongaro and John Ousterhout published Raft in 2014 to change that.

With an agreed list, the rest is easy. All nodes execute the same commands in the same order, so they end in the same state. This is a **replicated state machine**.

## How it works
Time is divided into **terms**, numbered 1, 2, 3 and so on. Each term has at most one leader. Every message carries the term. Whoever sees a higher term adopts it and becomes a follower. A message with a lower term is refused. This makes an old leader harmless: nobody follows it any more.

```graph
node Follower 0 0
node Candidate 1 1
node Leader 2 0 store
Follower -> Candidate: no heartbeat
Candidate -> Leader: majority of votes
Leader -> Follower: sees a higher term
```

### Electing a leader
1. The leader sends regular heartbeats. A follower that hears none for its **election timeout** becomes a candidate. The timeout is random, so two nodes seldom start together.
2. The candidate raises the term, votes for itself, and asks the others.
3. A node gives one vote per term. It refuses a candidate whose log is behind its own. The log with the higher last term is ahead. If the last terms are equal, the longer log is ahead.
4. Whoever has a majority is the leader and sends heartbeats at once.

### Writing
```seq
Client -> Leader: x = 7
note: The leader appends the entry to its log and flushes
Leader -> Followers: entry 12, after entry 11 of term 3
Followers --> Leader: stored on disk
note: A majority has it: committed. The leader executes it
Leader --> Client: OK
Leader -> Followers: next message: committed up to 12
```

Each message names the entry *before* the new one, by index and term. A follower that does not have this entry refuses. The leader then steps back until both logs match, and replaces everything after that point.

### Why nothing is lost
A committed entry is on a majority. A new leader needs votes from a majority. Two majorities always share a node, see [[quorum]]. That node has the entry, and it refuses every candidate that lacks it.

A node must flush its term, its vote and its log to disk **before** it answers. If it forgot its vote in a restart, it could vote twice in one term, and two leaders could exist.

## Worked example
Five nodes. Node P led term 4 and has just died. Each cell shows the term of an entry:

```cells
P (dead): t1, t1, t2, t4, *t4
Q: t1, t1, t2, t4, *t4
R: t1, t1, t2, t4
S: t1, t1, t2
T: t1, t1, t2, t3, t3, t3
```

Entry 4 of term 4 is on P, Q and R: three of five, so it is committed. Entry 5 is only on P and Q, so it is not. T was the leader of term 3 and never reached anybody with its last three entries.

Who can win term 5? A candidate needs 3 votes, its own included:

| Candidate | Last entry | Votes from | Result |
|---|---|---|---|
| Q | index 5, t4 | Q, R, S, T | 4, wins |
| R | index 4, t4 | R, S, T | 3, wins |
| S | index 3, t2 | S | 1, loses |
| T | index 6, t3 | T, S | 2, loses |

T has the **longest** log and still loses, because its last term is older. Both possible winners have entry 4. If R wins, entry 5 disappears. This is allowed: it was never committed, and no client got an OK for it.

## In code
Three nodes in one process. The two core rules are real: who gets a vote, and how a leader repairs a log. Timers, disk and the network are left out. So is the refusal of lower terms in `write`, because no old leader writes here. A log entry is only its term here. Each log starts with a dummy entry of term 0, so "the entry before" always exists. C sleeps during the first writes. Later A dies with an entry that nobody else has.

```python
class Node:
    def __init__(self, name):
        self.name, self.term, self.voted, self.log = name, 0, "", [0]

    def last(self):
        return self.log[-1], len(self.log)      # the last term counts first, then the length

    def vote(self, c):
        if c.term > self.term:                  # a higher term: adopt it, the vote is free again
            self.term, self.voted = c.term, ""
        if c.term < self.term or self.voted not in ("", c.name) or c.last() < self.last():
            return False
        self.voted = c.name
        return True

def elect(c, others):
    c.term, c.voted = c.term + 1, c.name
    votes = 1 + sum(o.vote(c) for o in others)
    print(f"{c.name} in term {c.term}: {votes} of 3 votes")

def write(leader, others):
    leader.log.append(leader.term)
    for f in others:
        f.term, i = leader.term, len(leader.log)
        while len(f.log) < i or f.log[i - 1] != leader.log[i - 1]:
            i -= 1                              # step back until both logs match
        f.log = f.log[:i] + leader.log[i:]
    copies = len(others) + 1
    print(f"{leader.name} writes: {copies} of 3 copies, committed: {'yes' if copies > 1 else 'no'}")

a, b, c = Node("A"), Node("B"), Node("C")
elect(a, [b, c])
write(a, [b])          # C sleeps
write(a, [])           # A reaches nobody, then it dies
elect(c, [b])          # C is awake again, but its log is behind
elect(b, [c])
write(b, [c])
print("A before:", *a.log[1:])
write(b, [a, c])       # A is back and follows B
print("A after:", *a.log[1:])
```

```java
import java.util.*;

public class Main {
    static class Node {
        final String name;
        String voted = "";
        int term;
        List<Integer> log = new ArrayList<>(List.of(0));
        Node(String name) { this.name = name; }

        boolean vote(Node c) {
            if (c.term > term) { term = c.term; voted = ""; } // adopt it, the vote is free again
            int cLast = c.log.getLast(), last = log.getLast();
            boolean behind = cLast < last || cLast == last && c.log.size() < log.size();
            if (c.term < term || behind || !voted.isEmpty() && !voted.equals(c.name)) return false;
            voted = c.name;
            return true;
        }
    }

    static void elect(Node c, Node... others) {
        c.term++;
        c.voted = c.name;
        int votes = 1;
        for (Node o : others) if (o.vote(c)) votes++;
        System.out.println(c.name + " in term " + c.term + ": " + votes + " of 3 votes");
    }

    static void write(Node leader, Node... others) {
        leader.log.add(leader.term);
        for (Node f : others) {
            f.term = leader.term;
            int i = leader.log.size();                 // step back until both logs match
            while (f.log.size() < i || !f.log.get(i - 1).equals(leader.log.get(i - 1))) i--;
            f.log = new ArrayList<>(f.log.subList(0, i));
            f.log.addAll(leader.log.subList(i, leader.log.size()));
        }
        int copies = others.length + 1;
        System.out.println(leader.name + " writes: " + copies + " of 3 copies, committed: "
                + (copies > 1 ? "yes" : "no"));
    }

    public static void main(String[] args) {
        Node a = new Node("A"), b = new Node("B"), c = new Node("C");
        elect(a, b, c);
        write(a, b);           // C sleeps
        write(a);              // A reaches nobody, then it dies
        elect(c, b);           // C is awake again, but its log is behind
        elect(b, c);
        write(b, c);
        System.out.println("A before: " + a.log.get(1) + " " + a.log.get(2));
        write(b, a, c);        // A is back and follows B
        System.out.printf("A after: %d %d %d%n", a.log.get(1), a.log.get(2), a.log.get(3));
    }
}
```

```cpp
#include <iostream>
#include <string>
#include <utility>
#include <vector>

struct Node {
    std::string name, voted{};
    int term = 0;
    std::vector<int> log{0};

    std::pair<int, size_t> last() const { return {log.back(), log.size()}; }  // term, then length
    bool vote(const Node& c) {
        if (c.term > term) { term = c.term; voted.clear(); }   // adopt it, the vote is free again
        if (c.term < term || (!voted.empty() && voted != c.name) || c.last() < last()) return false;
        voted = c.name;
        return true;
    }
};

void elect(Node& c, const std::vector<Node*>& others) {
    c.term++;
    c.voted = c.name;
    int votes = 1;
    for (Node* o : others) votes += o->vote(c);
    std::cout << c.name << " in term " << c.term << ": " << votes << " of 3 votes\n";
}

void write(Node& leader, const std::vector<Node*>& others) {
    leader.log.push_back(leader.term);
    for (Node* f : others) {
        f->term = leader.term;
        size_t i = leader.log.size();                 // step back until both logs match
        while (f->log.size() < i || f->log[i - 1] != leader.log[i - 1]) i--;
        f->log.resize(i);
        for (; i < leader.log.size(); i++) f->log.push_back(leader.log[i]);
    }
    size_t copies = others.size() + 1;
    std::cout << leader.name << " writes: " << copies << " of 3 copies, committed: "
              << (copies > 1 ? "yes" : "no") << "\n";
}

int main() {
    Node a{"A"}, b{"B"}, c{"C"};
    elect(a, {&b, &c});
    write(a, {&b});        // C sleeps
    write(a, {});          // A reaches nobody, then it dies
    elect(c, {&b});        // C is awake again, but its log is behind
    elect(b, {&c});
    write(b, {&c});
    std::cout << "A before: " << a.log[1] << " " << a.log[2] << "\n";
    write(b, {&a, &c});    // A is back and follows B
    std::cout << "A after: " << a.log[1] << " " << a.log[2] << " " << a.log[3] << "\n";
}
```

```go
package main

import "fmt"

type Node struct {
	name, voted string
	term        int
	log         []int
}

func (n *Node) last() int { return n.log[len(n.log)-1] }

func (n *Node) vote(c *Node) bool {
	if c.term > n.term { // a higher term: adopt it, the vote is free again
		n.term, n.voted = c.term, ""
	}
	behind := c.last() < n.last() || c.last() == n.last() && len(c.log) < len(n.log)
	if c.term < n.term || behind || n.voted != "" && n.voted != c.name {
		return false
	}
	n.voted = c.name
	return true
}

func elect(c *Node, others ...*Node) {
	c.term, c.voted = c.term+1, c.name
	votes := 1
	for _, o := range others {
		if o.vote(c) {
			votes++
		}
	}
	fmt.Printf("%s in term %d: %d of 3 votes\n", c.name, c.term, votes)
}

func write(leader *Node, others ...*Node) {
	leader.log = append(leader.log, leader.term)
	for _, f := range others {
		f.term = leader.term
		i := len(leader.log) // step back until both logs match
		for len(f.log) < i || f.log[i-1] != leader.log[i-1] {
			i--
		}
		f.log = append(f.log[:i], leader.log[i:]...)
	}
	yes := map[bool]string{true: "yes", false: "no"}[len(others)+1 > 1]
	fmt.Printf("%s writes: %d of 3 copies, committed: %s\n", leader.name, len(others)+1, yes)
}

func main() {
	a, b, c := &Node{"A", "", 0, []int{0}}, &Node{"B", "", 0, []int{0}}, &Node{"C", "", 0, []int{0}}
	elect(a, b, c)
	write(a, b) // C sleeps
	write(a)    // A reaches nobody, then it dies
	elect(c, b) // C is awake again, but its log is behind
	elect(b, c)
	write(b, c)
	fmt.Println("A before:", a.log[1], a.log[2])
	write(b, a, c) // A is back and follows B
	fmt.Println("A after:", a.log[1], a.log[2], a.log[3])
}
```

```js
class Node {
  constructor(name) { Object.assign(this, { name, term: 0, voted: '', log: [0] }); }

  vote(c) {
    if (c.term > this.term) { this.term = c.term; this.voted = ''; } // the vote is free again
    const last = this.log.at(-1), cLast = c.log.at(-1);
    const behind = cLast < last || (cLast === last && c.log.length < this.log.length);
    if (c.term < this.term || behind || (this.voted && this.voted !== c.name)) return false;
    this.voted = c.name;
    return true;
  }
}

function elect(c, ...others) {
  c.term++;
  c.voted = c.name;
  const votes = 1 + others.filter(o => o.vote(c)).length;
  console.log(`${c.name} in term ${c.term}: ${votes} of 3 votes`);
}

function write(leader, ...others) {
  leader.log.push(leader.term);
  for (const f of others) {
    f.term = leader.term;
    let i = leader.log.length;                 // step back until both logs match
    while (f.log[i - 1] !== leader.log[i - 1]) i--;
    f.log = [...f.log.slice(0, i), ...leader.log.slice(i)];
  }
  const copies = others.length + 1, yes = copies > 1 ? 'yes' : 'no';
  console.log(`${leader.name} writes: ${copies} of 3 copies, committed: ${yes}`);
}

const a = new Node('A'), b = new Node('B'), c = new Node('C');
elect(a, b, c);
write(a, b);           // C sleeps
write(a);              // A reaches nobody, then it dies
elect(c, b);           // C is awake again, but its log is behind
elect(b, c);
write(b, c);
console.log('A before:', ...a.log.slice(1));
write(b, a, c);        // A is back and follows B
console.log('A after:', ...a.log.slice(1));
```

```output
A in term 1: 3 of 3 votes
A writes: 2 of 3 copies, committed: yes
A writes: 1 of 3 copies, committed: no
C in term 2: 1 of 3 votes
B in term 3: 2 of 3 votes
B writes: 2 of 3 copies, committed: yes
A before: 1 1
B writes: 3 of 3 copies, committed: yes
A after: 1 3 3
```

**What differs between the languages.** Python tuples and `std::pair` compare "last term, then length" in one step. The others write both cases out, and comparing only the length is the typical mistake. In the output, the second entry of A changes from term 1 to term 3. Its client never got an OK, so this is correct.

## What goes wrong
- **A slow disk causes elections.** Each entry is flushed before the answer. If another program keeps the disk busy, heartbeats come late, and the group elects again and again. Give it its own fast disk.
- **A timeout is not a "no".** The leader may die after the commit and before the answer. The client repeats the command, and it runs twice. Send a unique id with each command. See [[idempotency]].
- **Reading from an old leader.** A leader that was cut off may not know it yet, and returns old data. It must first confirm its role with a majority.
- **A node returns with an empty disk under its old name.** It has forgotten its votes and entries, so the overlap of majorities no longer protects you. Remove it and add it as a new member.

| Choose | When |
|---|---|
| 3 nodes | One may fail. The usual start |
| 5 nodes | Two may fail: one in maintenance, one broken |
| 4 or 6 nodes | Seldom: they survive no more failures than 3 or 5 |

## One level deeper
**The commit rule has a trap.** A leader may count copies only for entries of its *own* term. An older entry can be on a majority and still be lost. Follow five nodes:

1. S1 leads term 2. Its entry reaches only S2. S1 crashes.
2. S5 wins term 3 with the votes of S3 and S4, writes an entry only on itself, and crashes.
3. S1 wins term 4 and copies its *old* entry to S3. It is now on three of five.
4. S1 crashes. S5 has last term 3, the others have 2 or less. S5 wins and replaces the entry.

If S1 first commits an entry of term 4 on S1, S2 and S3, step 4 is impossible: S2 and S3 refuse S5. All earlier entries are then safe too. So many implementations write an empty entry directly after an election.

**Safety and progress are separate.** Raft never commits two different entries at one position. But it makes progress only while a majority can talk faster than the election timeout. Fischer, Lynch and Paterson proved in 1985 that no deterministic algorithm can guarantee progress if messages may take any time and one node may crash. Random timeouts make endless failed elections very unlikely.

**Raft does not add speed.** Every write goes through one leader, and more nodes mean more copies. CockroachDB and TiKV therefore split the data into many ranges, each with its own Raft group. See [[sharding]].

**Practice in etcd:** heartbeats every 100 ms and an election timeout of 1,000 ms by default. To limit the log, a node saves its state as a snapshot and drops old entries. Reads ask a majority first, which gives [[linearizability]] without a disk write.

Raft trusts its members. Against nodes that lie, you need Byzantine consensus, with at least 3f + 1 nodes for f liars.

## Check yourself
? What is a term, and what does a leader do when it sees a higher one?
! A term is a number that grows with each election and has at most one leader. A leader that sees a higher term knows that it is out of date. It adopts the term and becomes a follower.

? Why can a candidate with a missing committed entry never win?
! The entry is on a majority, and winning needs a majority. Both groups share at least one node. This node has the entry, sees that the candidate's log is behind, and refuses the vote.

? A group of five loses three nodes. What still works?
! No write can be committed, and no new leader can be elected, because both need three nodes. Confirmed reads fail too. Nothing that was committed is lost, as long as the disks survive. The group continues when a third node is back.

? The logs show a new leader every few minutes, but no node crashes. What do you check?
! Heartbeats arrive too late. Check how long disk flushes take, then CPU starvation and long pauses on the leader, then the delay of the network compared with the election timeout. A longer timeout hides the cause and makes each real failover slower.
