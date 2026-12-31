short: A greedy algorithm takes the choice that looks best now and never takes it back. That is fast, but only right if you can prove it. Choosing meetings that do not overlap is the classic case where it works.
lessons: dsa/16, dsa/9, dsa/14
---
## In plain words
You have one day at a film festival and want to see as many films as possible. A simple plan: always go to the film that **ends first** among those you can still reach. After it, you have the most time left for the others. You never go back and change an earlier decision.

A **greedy algorithm** builds a solution step by step. At each step it takes the choice that is best by one fixed rule, and it never undoes a choice. Its natural partner is the **interval**: a start and an end on one line, such as a meeting, a booking or a range of addresses.

## Why it exists
The honest way to find the best set of meetings is to try all sets. With 30 meetings that is 2³⁰, about a billion sets. [[dynamic-programming|Dynamic programming]] is much better, but it still looks at both options for each meeting and stores a table.

Greedy looks at one option only. Usually you sort once, walk through the list once, and keep one number. The cost is O(n log n), nearly all of it for the sort (see [[big-o]]).

The price is trust. Greedy gives an answer for *every* rule, also for a wrong one. So the real work is not the code. It is the proof.

## How it works
### The rule for most meetings
1. Sort the meetings by their **end**.
2. Remember the end of the last meeting that you took.
3. For each meeting: if it starts at or after this end, take it. If not, drop it for good.

```timeline
unit h
F: 0-7! dropped
B: 1-4 taken
C: 3-5! dropped
D: 4-8 taken
E: 8-11 taken
```

### Why this rule is safe
Take any best plan, and call its first meeting M. The meeting that ends first of all is X. Now replace M by X. X ends no later than M, so it cannot touch anything that came after M. The plan has the same size, so it is still a best plan, and it now begins with our choice. Repeat this for the rest of the day.

This is called the **exchange argument**. It needs two facts:

- **Greedy choice property.** Some best solution contains the first greedy choice.
- **Optimal substructure.** After this choice, a smaller problem of the same kind is left.

### The same intervals, other questions
| Question | Sort by | What you remember |
|---|---|---|
| Most meetings without overlap | End | The last end |
| Join overlapping ranges | Start | The current range, with the **largest** end so far |
| Rooms needed at the same time | Start | The ends of the rooms in use |
| Most profit, each meeting has a value | End | Not greedy: a table |

For the rooms, a [[heap-structure|min-heap]] of the ends tells you at once which room gets free first.

Treat each interval as **half-open**: the start belongs to it, the end does not. Two such intervals overlap exactly if `a.start < b.end` and `b.start < a.end`. Learn this line. It covers all cases, also when one contains the other.

## Worked example
Five meetings: F (0 to 7), B (1 to 4), C (3 to 5), D (4 to 8), E (8 to 11). Sorted by end:

| Meeting | Last end | Start at or after it? | Decision |
|---|---|---|---|
| B (1, 4) | none | yes | take, last end = 4 |
| C (3, 5) | 4 | 3, no | drop |
| F (0, 7) | 4 | 0, no | drop |
| D (4, 8) | 4 | 4, yes | take, last end = 8 |
| E (8, 11) | 8 | 8, yes | take, last end = 11 |

Three meetings: B, D, E. Two other rules sound just as good:

- **Earliest start first** takes F, which blocks the whole morning. Then only E fits. Result: 2.
- **Shortest first** takes C, with 2 hours. C touches both B and D and blocks them. Then E. Result: 2.

One small example is enough to kill a wrong rule. To trust a right rule, you need the argument above.

**Rooms.** If all five must take place, how many rooms? Between 3 and 4, the meetings F, B and C run together. So three rooms are needed, and three are enough.

## In code
The program runs three rules on the same meetings and compares them with a brute force search over all subsets. The last line finds the number of rooms by walking over all starts and ends in order.

```python
meetings = [("B", 1, 4), ("C", 3, 5), ("D", 4, 8), ("E", 8, 11), ("F", 0, 7)]

def pick(rule):
    taken = []
    for m in sorted(meetings, key=lambda m: (rule(m), m[1])):
        if all(m[1] >= t[2] or t[1] >= m[2] for t in taken):   # overlaps nothing so far
            taken.append(m)
    return sorted(taken, key=lambda m: m[1])

def brute_force():
    best = 0
    for mask in range(1 << len(meetings)):
        group = sorted((m for i, m in enumerate(meetings) if mask >> i & 1), key=lambda m: m[1])
        if all(a[2] <= b[1] for a, b in zip(group, group[1:])):
            best = max(best, len(group))
    return best

def rooms():
    events = [(s, 1) for _, s, _ in meetings] + [(e, -1) for _, _, e in meetings]
    used = peak = 0
    for _, change in sorted(events):        # at equal times -1 comes first: the room is free
        used += change
        peak = max(peak, used)
    return peak

rules = [("earliest end", lambda m: m[2]), ("earliest start", lambda m: m[1]),
         ("shortest", lambda m: m[2] - m[1])]
for name, rule in rules:
    taken = pick(rule)
    print(f"{name}: {len(taken)} ({' '.join(m[0] for m in taken)})")
print("brute force:", brute_force())
print("rooms:", rooms())
```

```java
import java.util.*;
import java.util.function.ToIntFunction;
import java.util.stream.Collectors;

public class Main {
    record Meeting(String name, int start, int end) {
        boolean overlaps(Meeting o) { return start < o.end && o.start < end; }
    }

    static final List<Meeting> ALL = List.of(new Meeting("B", 1, 4), new Meeting("C", 3, 5),
        new Meeting("D", 4, 8), new Meeting("E", 8, 11), new Meeting("F", 0, 7));

    static void show(String name, ToIntFunction<Meeting> rule) {
        var taken = new ArrayList<Meeting>();
        ALL.stream().sorted(Comparator.comparingInt(rule).thenComparingInt(Meeting::start))
            .forEach(m -> { if (taken.stream().noneMatch(m::overlaps)) taken.add(m); });
        taken.sort(Comparator.comparingInt(Meeting::start));
        String names = taken.stream().map(Meeting::name).collect(Collectors.joining(" "));
        System.out.println(name + ": " + taken.size() + " (" + names + ")");
    }

    static int bruteForce() {
        int best = 0;
        for (int mask = 0; mask < 1 << ALL.size(); mask++) {
            boolean ok = true;
            for (int i = 0; i < ALL.size(); i++)
                for (int j = 0; j < i; j++)
                    if ((mask >> i & mask >> j & 1) == 1)       // both are in this subset
                        ok &= !ALL.get(i).overlaps(ALL.get(j));
            if (ok) best = Math.max(best, Integer.bitCount(mask));
        }
        return best;
    }

    static int rooms() {
        var change = new TreeMap<Integer, Integer>();      // time -> starts minus ends
        for (Meeting m : ALL) {
            change.merge(m.start, 1, Integer::sum);
            change.merge(m.end, -1, Integer::sum);
        }
        int used = 0, peak = 0;
        for (int c : change.values()) peak = Math.max(peak, used += c);
        return peak;
    }

    public static void main(String[] args) {
        show("earliest end", Meeting::end);
        show("earliest start", Meeting::start);
        show("shortest", m -> m.end - m.start);
        System.out.println("brute force: " + bruteForce());
        System.out.println("rooms: " + rooms());
    }
}
```

```cpp
#include <algorithm>
#include <bit>
#include <iostream>
#include <map>
#include <string>
#include <vector>

struct Meeting { char name; int start, end; };
const std::vector<Meeting> all{{'B', 1, 4}, {'C', 3, 5}, {'D', 4, 8}, {'E', 8, 11}, {'F', 0, 7}};

bool overlap(const Meeting& a, const Meeting& b) { return a.start < b.end && b.start < a.end; }

template <class Rule>
void show(const std::string& name, Rule rule) {
    auto order = all, taken = std::vector<Meeting>{};
    std::ranges::sort(order, {}, [&](const Meeting& m) { return std::pair(rule(m), m.start); });
    for (const auto& m : order)
        if (std::ranges::none_of(taken, [&](const Meeting& t) { return overlap(m, t); }))
            taken.push_back(m);
    std::ranges::sort(taken, {}, &Meeting::start);
    std::cout << name << ": " << taken.size() << " (";
    for (size_t i = 0; i < taken.size(); ++i) std::cout << (i ? " " : "") << taken[i].name;
    std::cout << ")\n";
}

int brute_force() {
    int best = 0;
    for (unsigned mask = 0; mask < 1u << all.size(); ++mask) {
        bool ok = true;
        for (size_t i = 0; i < all.size(); ++i)
            for (size_t j = 0; j < i; ++j)
                if ((mask >> i & mask >> j & 1u) && overlap(all[i], all[j])) ok = false;
        if (ok) best = std::max(best, std::popcount(mask));
    }
    return best;
}

int rooms() {
    std::map<int, int> change;                             // time -> starts minus ends
    for (const auto& m : all) { ++change[m.start]; --change[m.end]; }
    int used = 0, peak = 0;
    for (const auto& [time, c] : change) peak = std::max(peak, used += c);
    return peak;
}

int main() {
    show("earliest end", [](const Meeting& m) { return m.end; });
    show("earliest start", [](const Meeting& m) { return m.start; });
    show("shortest", [](const Meeting& m) { return m.end - m.start; });
    std::cout << "brute force: " << brute_force() << "\nrooms: " << rooms() << "\n";
}
```

```go
package main

import (
	"cmp"
	"fmt"
	"math/bits"
	"slices"
)

type meeting struct {
	name       string
	start, end int
}

var all = []meeting{{"B", 1, 4}, {"C", 3, 5}, {"D", 4, 8}, {"E", 8, 11}, {"F", 0, 7}}

func overlap(a, b meeting) bool { return a.start < b.end && b.start < a.end }

func show(title string, rule func(meeting) int) {
	order := slices.Clone(all) // sorting changes the slice, so sort a copy
	slices.SortFunc(order, func(a, b meeting) int {
		return cmp.Or(cmp.Compare(rule(a), rule(b)), cmp.Compare(a.start, b.start))
	})
	var taken []meeting
	for _, m := range order {
		if !slices.ContainsFunc(taken, func(t meeting) bool { return overlap(m, t) }) {
			taken = append(taken, m)
		}
	}
	slices.SortFunc(taken, func(a, b meeting) int { return cmp.Compare(a.start, b.start) })
	names := ""
	for _, m := range taken {
		names += " " + m.name
	}
	fmt.Printf("%s: %d (%s)\n", title, len(taken), names[1:])
}

func bruteForce() int {
	best := 0
	for mask := uint(0); mask < 1<<len(all); mask++ {
		ok := true
		for i := range all {
			for j := range i {
				if mask>>i&1 == 1 && mask>>j&1 == 1 && overlap(all[i], all[j]) {
					ok = false
				}
			}
		}
		if ok {
			best = max(best, bits.OnesCount(mask))
		}
	}
	return best
}

func rooms() int {
	var events [][2]int
	for _, m := range all {
		events = append(events, [2]int{m.start, 1}, [2]int{m.end, -1})
	}
	slices.SortFunc(events, func(a, b [2]int) int { // at equal times the end (-1) comes first
		return cmp.Or(cmp.Compare(a[0], b[0]), cmp.Compare(a[1], b[1]))
	})
	used, peak := 0, 0
	for _, e := range events {
		used += e[1]
		peak = max(peak, used)
	}
	return peak
}

func main() {
	show("earliest end", func(m meeting) int { return m.end })
	show("earliest start", func(m meeting) int { return m.start })
	show("shortest", func(m meeting) int { return m.end - m.start })
	fmt.Println("brute force:", bruteForce())
	fmt.Println("rooms:", rooms())
}
```

```js
const all = [['B', 1, 4], ['C', 3, 5], ['D', 4, 8], ['E', 8, 11], ['F', 0, 7]]
  .map(([name, start, end]) => ({ name, start, end }));
const overlap = (a, b) => a.start < b.end && b.start < a.end;

function show(title, rule) {
  const taken = [];
  const order = all.toSorted((a, b) => rule(a) - rule(b) || a.start - b.start);
  for (const m of order) {
    if (!taken.some(t => overlap(m, t))) taken.push(m);
  }
  taken.sort((a, b) => a.start - b.start);
  console.log(`${title}: ${taken.length} (${taken.map(m => m.name).join(' ')})`);
}

function bruteForce() {
  let best = 0;
  for (let mask = 0; mask < 1 << all.length; mask++) {
    const group = all.filter((_, i) => mask >> i & 1);
    const ok = group.every((a, i) => group.slice(i + 1).every(b => !overlap(a, b)));
    if (ok) best = Math.max(best, group.length);
  }
  return best;
}

function rooms() {
  const events = all.flatMap(m => [[m.start, 1], [m.end, -1]]);
  events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);   // at equal times the end (-1) comes first
  let used = 0, peak = 0;
  for (const [, change] of events) peak = Math.max(peak, used += change);
  return peak;
}

show('earliest end', m => m.end);
show('earliest start', m => m.start);
show('shortest', m => m.end - m.start);
console.log('brute force:', bruteForce());
console.log('rooms:', rooms());
```

```output
earliest end: 3 (B D E)
earliest start: 2 (F E)
shortest: 2 (C E)
brute force: 3
rooms: 3
```

**What differs between the languages.** The program compares each meeting with all that were taken so far, because the wrong rules do not go from left to right. With "earliest end", one number is enough. Java `comparingInt` and Go `cmp.Compare` compare safely. The JavaScript form `a - b` is fine for normal numbers, but the same trick with `int` in Java or C++ can overflow and give a wrong order. Python `sorted` and JavaScript `toSorted` return a new list. `list.sort`, `Array.sort` and Go's `slices.SortFunc` change the caller's data.

## What goes wrong
- **A rule without a proof.** For the coins 1, 5, 12, 25 and the amount 15, "largest coin first" pays 12 + 1 + 1 + 1. The best is 5 + 5 + 5. The rule works for euro coins, so all tests with real money pass. Compare with brute force on small random inputs.
- **Meetings with a value.** One meeting worth 100 may block two that are worth 10 each. "Ends first" now takes the wrong ones. Sort by end, and use dynamic programming with "take or skip".
- **The last end in place of the largest end.** When you merge (9, 17) and (10, 11), the result must end at 17. Code that stores 11 shows 12:00 as free.
- **Unclear borders.** If a meeting ends at 10:00 and the next one starts at 10:00, is that a conflict? Store intervals as half-open, `[start, end)`: the start belongs to it, the end does not. Then the answer is always no.

| Choose | When |
|---|---|
| Greedy | You can give an exchange argument in two or three sentences |
| Dynamic programming | You find a counterexample, or items have different values |
| Brute force | At most about 20 items, or as a test for the other two |

## One level deeper
**Overlap in a database.** Two users book the same room at the same moment. Both check, both see it free, both insert. This is a [[race-condition]], and no sorting helps. PostgreSQL has range types and can refuse the second row itself:

```sql
CREATE EXTENSION btree_gist;            -- lets the index compare the plain room number too
CREATE TABLE booking (
  room   int,
  during tstzrange,
  EXCLUDE USING gist (room WITH =, during WITH &&)
);
```

`&&` means "overlaps". The constraint says: no two rows with an equal room and overlapping times. `tstzrange(a, b)` is half-open by default, so back-to-back bookings are allowed. PostgreSQL 18 added a shorter form of the same idea: `PRIMARY KEY (room, during WITHOUT OVERLAPS)`.

**Greedy inside systems you use.** Huffman coding, a part of gzip, joins the two rarest symbols again and again and gives the shortest possible prefix code. That is a code in which no code word is the beginning of another, so the reader knows where each one ends. [[dijkstra|Dijkstra's]] algorithm always fixes the nearest open node. It is correct only while no edge has a negative cost, because then a later path can never be better. For real-time tasks, the Linux policy `SCHED_DEADLINE` runs the task with the earliest deadline first. On one CPU, and if a running task can be interrupted, this rule is optimal: if any order meets all deadlines, this one does too.

**Greedy as a good guess.** Sometimes the exact answer is too expensive, and greedy is still useful with a guarantee. To cover a set with as few groups as possible, take the group that covers most new elements. For n elements, the result is at most about ln(n) times as large as the best. So "greedy is not optimal here" does not end the discussion. Say how far off it can be.

## Check yourself
? Why do you sort by the end and not by the start to fit in the most meetings?
! The meeting that ends first leaves the most time for all others, so it can replace the first meeting of any best plan. A meeting that starts first may be very long and block everything.

? How do you show quickly that a greedy rule is wrong?
! Look for a small counterexample by hand, with three or four items. Or write a brute force version, and compare both on many small random inputs.

? A calendar shows 12:00 as free, although a meeting runs from 9:00 to 17:00. There is also one from 10:00 to 11:00. What is the bug?
! The merge step stores the end of the last meeting, 11:00, in place of the largest end so far. It needs `end = max(end, next.end)`.

? Your booking service checks for overlaps before each insert, but double bookings still appear about once a week. Why, and what is the fix?
! Two requests check at the same time, before either has inserted its row. The check and the insert must be one step: an exclusion constraint in the database, or a lock on the room row around both.
