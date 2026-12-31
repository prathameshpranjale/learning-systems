short: Redis is a server that keeps data structures such as hashes, lists and sorted sets in memory. One thread runs all commands one after another, so each command is atomic, but one slow command makes every client wait.
lessons: caching/10, caching/11, caching/14
---
## In plain words
Imagine a clerk with a very tidy office. There is a card box for names, a row of trays for waiting letters, and a ranking list on the wall. Customers do not enter the office. They call out a short order, such as "add 5 points to Asha", and the clerk does it in a second. There is only one clerk, so two orders never get mixed up. But if one customer asks for a copy of everything, the whole queue waits.

**Redis** is that clerk: a server that stores **data structures** in memory and changes them by short commands. One thread executes the commands, one after another.

## Why it exists
A simple cache stores only bytes under a key. Suppose you keep a list of players there as JSON. To add 5 points to one player, a program must read the whole text, change one number and write everything back. That sends a lot of data for a small change. It is also a [[race-condition]]: two programs read the same text, both write, and one change is lost.

Redis moves the change to the data. The command `ZINCRBY game 5 asha` travels over the network, not the list. The server knows the structure, so it can do the work in place. And because only one command runs at a time, no change gets lost.

## How it works
### The structures

| Type | What it is | Typical use |
|---|---|---|
| **String** | Bytes or a number | Cached page, counter with `INCR` |
| **Hash** | Fields with values | A user profile, a basket |
| **List** | Fast at both ends | A simple queue |
| **Set** | Unique members | "Who liked this?" |
| **Sorted set** | Unique members, each with a score, always in order | Ranking, delayed jobs, rate limits |
| **Stream** | A log with entry numbers | Events for several readers |

All keys of a database are in one large [[hash-table]]. A lookup of the key costs O(1). What comes after it depends on the type and the command.

### One command, step by step
Redis uses an [[event-loop]]. One thread asks the operating system which connections have data, and serves them in turn.

```seq
Client A -> Redis: ZINCRBY game 5 asha
Client B -> Redis: ZRANK game asha
note: The event loop sees two sockets with data
note: It runs the command of A, then the command of B
Redis --> Client A: 95
Redis --> Client B: 3
```

There are no locks, because nothing runs at the same time. That is why each command is **atomic**: other clients see all of it or nothing.

### A sorted set needs two structures
- A hash table finds the score of a member in O(1).
- A [[skip-list]] keeps the members in order of their score. It finds a position in O(log n).

Each `ZADD` changes both. Members with the same score are ordered by their name, byte by byte.

## Worked example
Four players are in a sorted set. The lowest score has rank 0.

| Command | Reply | Order afterwards |
|---|---|---|
| `ZADD game 50 asha 90 ben 70 chloe 90 dev` | 4 new members | asha 50, chloe 70, ben 90, dev 90 |
| `ZRANK game dev` | 3 | the same |
| `ZINCRBY game 45 asha` | 95 | chloe 70, ben 90, dev 90, asha 95 |
| `ZRANK game asha` | 3 | the same |
| `ZRANGE game 0 1 REV` | asha, dev | the same |

`ben` and `dev` both have 90, so the name decides.

Now the price of the single thread. A server gets 50,000 small commands per second and could do 100,000. One client reads a hash with 500,000 fields using `HGETALL`. Suppose this takes 100 ms.

- During these 100 ms, 50,000 × 0.1 = **5,000 commands** arrive and wait.
- Afterwards the server has 100,000 - 50,000 = 50,000 per second free to catch up. 5,000 / 50,000 = another 100 ms.

So one command disturbs all clients for about **200 ms**.

## In code
This is a small simulation of a sorted set: a map from member to score, plus an ordered structure of (score, member) pairs. It runs commands like those in the table and also asks for a range of scores. The ordered structure is what each standard library offers, not a skip list.

```python
from bisect import bisect_left, insort

class SortedSet:
    def __init__(self):
        self.scores = {}                    # member -> score
        self.order = []                     # sorted pairs (score, member)

    def add(self, member, score):
        if member in self.scores:           # first remove the old place
            del self.order[bisect_left(self.order, (self.scores[member], member))]
        self.scores[member] = score
        insort(self.order, (score, member))

    def incr(self, member, by):
        self.add(member, self.scores.get(member, 0) + by)
        return self.scores[member]

    def rank(self, member):
        return bisect_left(self.order, (self.scores[member], member))

    def by_score(self, low, high):
        first = bisect_left(self.order, (low, ""))
        return [m for s, m in self.order[first:] if s <= high]

game = SortedSet()
for member, score in [("asha", 50), ("ben", 90), ("chloe", 70), ("dev", 90)]:
    game.add(member, score)
print("order:", *[m for _, m in game.order])
print("rank of dev:", game.rank("dev"))
print("asha now has:", game.incr("asha", 45))
print("rank of asha:", game.rank("asha"))
print("order:", *[m for _, m in game.order])
print("score 60 to 90:", *game.by_score(60, 90))
```

```java
import java.util.*;
import java.util.stream.*;

public class Main {
    record Entry(int score, String member) {}

    static class SortedSet {
        final Map<String, Integer> scores = new HashMap<>();
        final TreeSet<Entry> order = new TreeSet<>(             // a red-black tree
            Comparator.comparingInt(Entry::score).thenComparing(Entry::member));

        void add(String member, int score) {
            Integer old = scores.put(member, score);
            if (old != null) order.remove(new Entry(old, member));  // the old place
            order.add(new Entry(score, member));
        }
        int incr(String member, int by) {
            add(member, scores.getOrDefault(member, 0) + by);
            return scores.get(member);
        }
        int rank(String member) {                               // counts, so it is O(n)
            return order.headSet(new Entry(scores.get(member), member)).size();
        }
        Collection<Entry> byScore(int low, int high) {
            return order.subSet(new Entry(low, ""), new Entry(high + 1, ""));
        }
    }
    static String names(Collection<Entry> entries) {
        return entries.stream().map(Entry::member).collect(Collectors.joining(" "));
    }

    public static void main(String[] args) {
        var game = new SortedSet();
        game.add("asha", 50);
        game.add("ben", 90);
        game.add("chloe", 70);
        game.add("dev", 90);
        System.out.println("order: " + names(game.order));
        System.out.println("rank of dev: " + game.rank("dev"));
        System.out.println("asha now has: " + game.incr("asha", 45));
        System.out.println("rank of asha: " + game.rank("asha"));
        System.out.println("order: " + names(game.order));
        System.out.println("score 60 to 90: " + names(game.byScore(60, 90)));
    }
}
```

```cpp
#include <iostream>
#include <iterator>
#include <set>
#include <string>
#include <unordered_map>

class SortedSet {
    std::unordered_map<std::string, int> scores;         // member -> score
    std::set<std::pair<int, std::string>> order;         // a balanced tree of pairs
public:
    void add(const std::string& member, int score) {
        if (auto it = scores.find(member); it != scores.end())
            order.erase({it->second, member});           // first remove the old place
        scores[member] = score;
        order.insert({score, member});
    }
    int incr(const std::string& member, int by) {
        auto it = scores.find(member);
        int score = (it == scores.end() ? 0 : it->second) + by;
        add(member, score);
        return score;
    }
    long long rank(const std::string& member) const {    // counts, so it is O(n)
        return std::distance(order.begin(), order.find({scores.at(member), member}));
    }
    void show(int low, int high) const {
        for (auto it = order.lower_bound({low, ""}); it != order.end() && it->first <= high; ++it)
            std::cout << " " << it->second;
        std::cout << "\n";
    }
};

int main() {
    SortedSet game;
    game.add("asha", 50); game.add("ben", 90); game.add("chloe", 70); game.add("dev", 90);
    std::cout << "order:";
    game.show(0, 100);
    std::cout << "rank of dev: " << game.rank("dev") << "\n";
    std::cout << "asha now has: " << game.incr("asha", 45) << "\n";
    std::cout << "rank of asha: " << game.rank("asha") << "\norder:";
    game.show(0, 100);
    std::cout << "score 60 to 90:";
    game.show(60, 90);
}
```

```go
package main

import (
	"cmp"
	"fmt"
	"slices"
)

type entry struct {
	score  int
	member string
}

type SortedSet struct {
	scores map[string]int // member -> score
	order  []entry        // sorted by score, then by member
}

func (z *SortedSet) place(score int, member string) int {
	i, _ := slices.BinarySearchFunc(z.order, entry{score, member}, func(a, b entry) int {
		return cmp.Or(a.score-b.score, cmp.Compare(a.member, b.member))
	})
	return i
}

func (z *SortedSet) Incr(member string, by int) int {
	score, known := z.scores[member] // 0 for a new member
	if i := z.Rank(member); known {
		z.order = slices.Delete(z.order, i, i+1) // remove the old place
	}
	score += by
	z.scores[member] = score
	z.order = slices.Insert(z.order, z.place(score, member), entry{score, member})
	return score
}

func (z *SortedSet) Rank(member string) int { return z.place(z.scores[member], member) }

func (z *SortedSet) Show(name string, low, high int) {
	fmt.Print(name)
	for _, e := range z.order[z.place(low, ""):z.place(high+1, "")] {
		fmt.Print(" ", e.member)
	}
	fmt.Println()
}

func main() {
	game := &SortedSet{scores: map[string]int{}}
	for _, e := range []entry{{50, "asha"}, {90, "ben"}, {70, "chloe"}, {90, "dev"}} {
		game.Incr(e.member, e.score)
	}
	game.Show("order:", 0, 100)
	fmt.Println("rank of dev:", game.Rank("dev"))
	fmt.Println("asha now has:", game.Incr("asha", 45))
	fmt.Println("rank of asha:", game.Rank("asha"))
	game.Show("order:", 0, 100)
	game.Show("score 60 to 90:", 60, 90)
}
```

```js
class SortedSet {
  constructor() {
    this.scores = new Map();              // member -> score
    this.order = [];                      // sorted by score, then by member
  }
  place(score, member) {                  // binary search: first entry not before this one
    let low = 0, high = this.order.length;
    while (low < high) {
      const mid = (low + high) >> 1, e = this.order[mid];
      const before = e.score < score || (e.score === score && e.member < member);
      if (before) low = mid + 1; else high = mid;
    }
    return low;
  }
  add(member, score) {
    if (this.scores.has(member)) this.order.splice(this.rank(member), 1); // the old place
    this.scores.set(member, score);
    this.order.splice(this.place(score, member), 0, { score, member });
  }
  incr(member, by) {
    this.add(member, (this.scores.get(member) ?? 0) + by);
    return this.scores.get(member);
  }
  rank(member) { return this.place(this.scores.get(member), member); }
  names(low, high) {
    const part = this.order.slice(this.place(low, ''), this.place(high + 1, ''));
    return part.map(e => e.member).join(' ');
  }
}

const game = new SortedSet();
for (const [m, s] of [['asha', 50], ['ben', 90], ['chloe', 70], ['dev', 90]]) game.add(m, s);
console.log('order:', game.names(0, 100));
console.log('rank of dev:', game.rank('dev'));
console.log('asha now has:', game.incr('asha', 45));
console.log('rank of asha:', game.rank('asha'));
console.log('order:', game.names(0, 100));
console.log('score 60 to 90:', game.names(60, 90));
```

```output
order: asha chloe ben dev
rank of dev: 3
asha now has: 95
rank of asha: 3
order: chloe ben dev asha
score 60 to 90: chloe ben dev
```

**What differs between the languages.** Python, Go and JavaScript use a sorted array here. It finds a rank fast, but each insert moves all entries behind it. Java and C++ use a balanced tree. It inserts fast, but it does not know positions, so the rank is counted step by step in O(n). Neither is good at both. Redis needs both, and the last section shows how it does that.

## What goes wrong
- **`KEYS *` in production.** It visits every key, and everybody waits. Use `SCAN`, which works in small steps. The same holds for `HGETALL` on a huge hash: use `HSCAN` or `HMGET`.
- **Two commands are treated as one.** `GET`, a check in your program, then `SET` is not atomic. Another client can run in between. Use one command (`INCR`, `SET ... NX`) or a short Lua script.
- **A collection grows without end.** A ranking of all users for all time never shrinks. Cut it with `ZREMRANGEBYRANK`, or use one key per week with a TTL.
- **Everything is a JSON string.** Each small change rewrites the whole value. Use a hash if you change single fields.
- **One round trip per command.** 100 commands at 0.4 ms each take 40 ms, almost all of it waiting. Send them together in a **pipeline**.

## One level deeper
**How the rank stays fast.** A plain skip list has the same weakness as a tree: it does not know positions. Redis stores a number in each forward pointer, the **span**: how many entries this pointer jumps over. A search adds the spans on its way down, and the sum is the position. For example, a jump over 4 entries and then one over 2 land on the sixth entry, so its rank, counted from 0, is 5. Each insert must also correct the spans that it changes. So `ZRANK` is O(log n), even with millions of members.

**Small collections look different inside.** For a few entries, Redis uses a **listpack**, one compact block of bytes without pointers. In Redis 8.0, a sorted set changes to the large form above 128 members or with a member longer than 64 bytes. For a hash the limits are 512 fields and 64 bytes. `OBJECT ENCODING key` shows the form. A search in a listpack is O(n), but for 100 entries next to each other in memory that is fast. Deleting entries does not bring the small form back, so one long value can make a small hash several times larger.

**"Single-threaded" is only half true.** The commands run on one thread. Other threads free large values (`UNLINK`) and call `fsync`. Optional I/O threads read and write the sockets, because for small commands the network costs more than the command itself.

The point that separates a very good answer: Redis is not fast *in spite of* the single thread. A typical command takes about a microsecond of memory work. If many threads fought for the same lock, the waiting could easily cost more than that. The price is that one core limits the commands per second of one server. If you need more, you divide the keys between several servers ([[sharding]]). But long before this limit, one slow command hurts everybody, so you must know the O(...) of each command you use.

## Check yourself
? Why does a command such as `INCR` need no lock?
! One thread runs all commands, one after another. Between the read and the write inside `INCR`, no other command can run.

? Which type do you use for a ranking with live ranks, and why not a list?
! A sorted set. It finds a member's score in O(1) and its rank in O(log n), and it stays in order after each change. A list has no order by score, so you would search and move entries in O(n).

? All clients see a delay of 200 ms once per hour. The CPU of the Redis server is low on average. What do you suspect?
! One long command, such as `KEYS`, or `HGETALL` or `DEL` on a huge key, probably from an hourly job. Look at `SLOWLOG GET`. Replace it with `SCAN`, `HSCAN` or `UNLINK`.

? Why does Redis keep both a hash table and a skip list for one sorted set?
! Each answers a question that the other cannot answer fast. The hash table gives the score of a member in O(1). The skip list gives order, ranges and ranks in O(log n). The price is more memory, and two updates for each write.
