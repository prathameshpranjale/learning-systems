short: Logical clocks count events in place of seconds. A Lamport clock gives an order that respects cause and effect. A vector clock also shows when two changes did not know of each other, which means a real conflict.
lessons: distributed-systems/2, distributed-systems/5, case-studies/16
---
## In plain words
Three friends plan a trip and send each other copies of a list. Each copy has a small note in the corner: "Asha's change 3, Ben's change 1, Chen's change 1". If one note contains everything from the other, that copy is newer, and you throw the old one away. If one has more from Asha and the other has more from Chen, nobody has seen both. You must join them.

That note is a **vector clock**: one counter for each participant, sent along with the data. The simpler **Lamport clock** is only one number. It gives an order, but it cannot show a conflict.

## Why it exists
When several servers accept writes, a store must often decide which of two versions is newer. A timestamp is the obvious idea. But [[clocks]] of two machines never agree exactly, so a newer change can lose and disappear without an error.

There is a deeper problem. Even with perfect clocks, "later" is not the same as "knew about". Two people edit the same cart one second apart, and neither has seen the other change. A timestamp hides this. What you want to know is: **was this version made by somebody who had seen that one?**

In 1978, Leslie Lamport gave this question a name: **happened before**. X happened before Y in three cases: both are on the same node and X came first, X is the sending of a message and Y its arrival, or there is a chain of such steps from X to Y. If neither happened before the other, the two are **concurrent**.

## How it works
### Lamport clock: one number
1. Add 1 before each own event.
2. Send the number with each message.
3. On arrival, take `max(own, received) + 1`.

If X happened before Y, X has the smaller number. The reverse is not true: a smaller number proves nothing. Two nodes can also reach the same number. If you need one total order, break the tie with the node name.

### Vector clock: one number per node
1. Node `i` adds 1 to **its own** place before each event.
2. It sends the whole vector.
3. On arrival, take the larger value in each place, then add 1 to your own place.

To compare two vectors, look at each place:

- All places of X are less than or equal to those of Y, and at least one is less: X happened before Y.
- X is larger in one place and Y in another: **concurrent**.

### In a store: version vectors
A store uses the same idea for the versions of one key and counts per **replica**. The client reads a value with its vector and sends this vector back with the next write. It is called the **context**, and it means "this is what I had seen". The picture shows the versions of one shopping cart:

```graph
node v1 [1,0,0] 0 1
node v2 [1,1,0] 1 1
node v4 [3,1,0] 2 0
node v5 [1,1,1] 2 2
node v6 [3,2,1] 3 1
v1 [1,0,0] -> v2 [1,1,0]: B writes
v2 [1,1,0] -> v4 [3,1,0]: A writes twice
v2 [1,1,0] -> v5 [1,1,1]: C writes
v4 [3,1,0] -> v6 [3,2,1]: B joins
v5 [1,1,1] -> v6 [3,2,1]: B joins
```

If a new version contains the old one, the store replaces the old one. If the two are concurrent, it keeps **both**. They are called **siblings**. The next reader joins them and writes the result with a vector that covers both.

## Worked example
The same story as a table. The replicas are A, B, C, and each vector is written in this order.

| Version | Written at | Writer had seen | Vector | Lamport |
|---|---|---|---|---|
| v1: milk | A | nothing | [1, 0, 0] | 1 |
| v2: milk, bread | B | v1 | [1, 1, 0] | 2 |
| v3: adds eggs | A | v2 | [2, 1, 0] | 3 |
| v4: adds rice | A | v3 | [3, 1, 0] | 4 |
| v5: v2 plus tea | C | v2 | [1, 1, 1] | 3 |
| v6: everything | B | v4 and v5 | [3, 2, 1] | 5 |

Compare v4 and v5 by hand. First place: 3 > 1. Third place: 0 < 1. So they are concurrent. The Lamport numbers say 4 and 3, and nothing in them shows the conflict. If you kept only the higher number, the tea would be lost.

For v6, take the larger value in each place of v4 and v5: [3, 1, 1]. Then B adds 1 to its own place: [3, 2, 1]. This is larger than both, so v6 replaces both.

## In code
The program builds the six versions of the table. Then one replica receives them, with v3 late, after v4. The function `store` contains the whole rule.

```python
class Version:
    def __init__(self, name, replica, seen):
        self.name = name
        self.vector = [max((v.vector[i] for v in seen), default=0) for i in range(3)]
        self.vector[replica] += 1                       # only the own place grows
        self.lamport = max((v.lamport for v in seen), default=0) + 1

def covers(a, b):       # a contains everything that b had seen
    return all(x >= y for x, y in zip(a.vector, b.vector))

def relation(a, b):
    if covers(a, b):
        return "after"
    return "before" if covers(b, a) else "concurrent"

def store(kept, new):
    if any(covers(old, new) for old in kept):
        return kept                                     # an old message, ignore it
    return [old for old in kept if not covers(new, old)] + [new]

A, B, C = 0, 1, 2
v1 = Version("v1", A, [])
v2 = Version("v2", B, [v1])
v3 = Version("v3", A, [v2])
v4 = Version("v4", A, [v3])
v5 = Version("v5", C, [v2])
v6 = Version("v6", B, [v4, v5])

print("v1 is", relation(v1, v4), "v4")
print("v5 is", relation(v5, v4), "to v4, Lamport", v5.lamport, "and", v4.lamport)
kept = []
for v in [v1, v2, v4, v3, v5, v6]:
    kept = store(kept, v)
    print(f"{v.name} arrives, kept:", *[k.name for k in kept])
print("v6 vector:", *v6.vector)
```

```java
import java.util.*;
import java.util.stream.*;

public class Main {
    static class Version {
        final String name;
        final int[] vector = new int[3];
        int lamport = 1;

        Version(String name, int replica, Version... seen) {
            this.name = name;
            for (Version v : seen) {
                for (int i = 0; i < 3; i++) vector[i] = Math.max(vector[i], v.vector[i]);
                lamport = Math.max(lamport, v.lamport + 1);
            }
            vector[replica]++;                          // only the own place grows
        }

        boolean covers(Version b) {     // this contains everything that b had seen
            return IntStream.range(0, 3).allMatch(i -> vector[i] >= b.vector[i]);
        }
    }

    static String relation(Version a, Version b) {
        return a.covers(b) ? "after" : b.covers(a) ? "before" : "concurrent";
    }

    static void store(List<Version> kept, Version v) {
        if (kept.stream().anyMatch(old -> old.covers(v))) return;   // an old message, ignore it
        kept.removeIf(v::covers);
        kept.add(v);
    }

    public static void main(String[] args) {
        final int A = 0, B = 1, C = 2;
        var v1 = new Version("v1", A);
        var v2 = new Version("v2", B, v1);
        var v3 = new Version("v3", A, v2);
        var v4 = new Version("v4", A, v3);
        var v5 = new Version("v5", C, v2);
        var v6 = new Version("v6", B, v4, v5);
        System.out.println("v1 is " + relation(v1, v4) + " v4");
        System.out.println("v5 is " + relation(v5, v4) + " to v4, Lamport "
            + v5.lamport + " and " + v4.lamport);
        var kept = new ArrayList<Version>();
        for (var v : List.of(v1, v2, v4, v3, v5, v6)) {
            store(kept, v);
            System.out.println(v.name + " arrives, kept: "
                + kept.stream().map(k -> k.name).collect(Collectors.joining(" ")));
        }
        System.out.println("v6 vector: "
            + Arrays.stream(v6.vector).mapToObj(String::valueOf).collect(Collectors.joining(" ")));
    }
}
```

```cpp
#include <algorithm>
#include <array>
#include <functional>
#include <iostream>
#include <string>
#include <vector>

struct Version {
    std::string name;
    std::array<int, 3> vec{};
    int lamport = 1;

    Version(std::string n, int replica, const std::vector<Version>& seen) : name(std::move(n)) {
        for (auto& v : seen) {
            for (size_t i = 0; i < 3; i++) vec[i] = std::max(vec[i], v.vec[i]);
            lamport = std::max(lamport, v.lamport + 1);
        }
        vec[static_cast<size_t>(replica)]++;            // only the own place grows
    }
    bool covers(const Version& b) const {   // this contains everything that b had seen
        return std::ranges::equal(vec, b.vec, std::greater_equal{});
    }
};

std::string relation(const Version& a, const Version& b) {
    return a.covers(b) ? "after" : b.covers(a) ? "before" : "concurrent";
}

void store(std::vector<Version>& kept, const Version& v) {
    if (std::ranges::any_of(kept, [&](auto& old) { return old.covers(v); })) return;  // old message
    std::erase_if(kept, [&](auto& old) { return v.covers(old); });
    kept.push_back(v);
}

int main() {
    const int A = 0, B = 1, C = 2;
    Version v1("v1", A, {}), v2("v2", B, {v1}), v3("v3", A, {v2});
    Version v4("v4", A, {v3}), v5("v5", C, {v2}), v6("v6", B, {v4, v5});

    std::cout << "v1 is " << relation(v1, v4) << " v4\n";
    std::cout << "v5 is " << relation(v5, v4) << " to v4, Lamport "
              << v5.lamport << " and " << v4.lamport << "\n";
    std::vector<Version> kept;
    for (auto& v : {v1, v2, v4, v3, v5, v6}) {
        store(kept, v);
        std::cout << v.name << " arrives, kept:";
        for (auto& k : kept) std::cout << " " << k.name;
        std::cout << "\n";
    }
    std::cout << "v6 vector:";
    for (int n : v6.vec) std::cout << " " << n;
    std::cout << "\n";
}
```

```go
package main

import (
	"fmt"
	"slices"
)

type Version struct {
	name    string
	vector  [3]int
	lamport int
}

func join(a, b [3]int) [3]int { // the larger value in each place
	return [3]int{max(a[0], b[0]), max(a[1], b[1]), max(a[2], b[2])}
}

func write(name string, replica int, seen ...Version) Version {
	n := Version{name: name, lamport: 1}
	for _, v := range seen {
		n.vector = join(n.vector, v.vector)
		n.lamport = max(n.lamport, v.lamport+1)
	}
	n.vector[replica]++ // only the own place grows
	return n
}

// covers: a contains everything that b had seen, so joining b adds nothing
func (a Version) covers(b Version) bool { return join(a.vector, b.vector) == a.vector }

func relation(a, b Version) string {
	if a.covers(b) {
		return "after"
	} else if b.covers(a) {
		return "before"
	}
	return "concurrent"
}

func store(kept []Version, v Version) []Version {
	if slices.ContainsFunc(kept, func(old Version) bool { return old.covers(v) }) {
		return kept // an old message, ignore it
	}
	return append(slices.DeleteFunc(kept, v.covers), v)
}

func main() {
	const A, B, C = 0, 1, 2
	v1 := write("v1", A)
	v2 := write("v2", B, v1)
	v3 := write("v3", A, v2)
	v4 := write("v4", A, v3)
	v5 := write("v5", C, v2)
	v6 := write("v6", B, v4, v5)
	fmt.Println("v1 is", relation(v1, v4), "v4")
	fmt.Println("v5 is", relation(v5, v4), "to v4, Lamport", v5.lamport, "and", v4.lamport)
	var kept []Version
	for _, v := range []Version{v1, v2, v4, v3, v5, v6} {
		kept = store(kept, v)
		fmt.Print(v.name, " arrives, kept:")
		for _, k := range kept {
			fmt.Print(" ", k.name)
		}
		fmt.Println()
	}
	fmt.Println("v6 vector:", v6.vector[0], v6.vector[1], v6.vector[2])
}
```

```js
class Version {
  constructor(name, replica, seen) {
    this.name = name;
    this.vector = [0, 1, 2].map(i => Math.max(0, ...seen.map(v => v.vector[i])));
    this.vector[replica]++;               // only the own place grows
    this.lamport = Math.max(0, ...seen.map(v => v.lamport)) + 1;
  }
  covers(b) {                             // this contains everything that b had seen
    return this.vector.every((n, i) => n >= b.vector[i]);
  }
}

const relation = (a, b) => (a.covers(b) ? 'after' : b.covers(a) ? 'before' : 'concurrent');

function store(kept, v) {
  if (kept.some(old => old.covers(v))) return kept; // an old message, ignore it
  return [...kept.filter(old => !v.covers(old)), v];
}

const [A, B, C] = [0, 1, 2];
const v1 = new Version('v1', A, []);
const v2 = new Version('v2', B, [v1]);
const v3 = new Version('v3', A, [v2]);
const v4 = new Version('v4', A, [v3]);
const v5 = new Version('v5', C, [v2]);
const v6 = new Version('v6', B, [v4, v5]);

console.log('v1 is', relation(v1, v4), 'v4');
console.log('v5 is', relation(v5, v4), 'to v4, Lamport', v5.lamport, 'and', v4.lamport);
let kept = [];
for (const v of [v1, v2, v4, v3, v5, v6]) {
  kept = store(kept, v);
  console.log(`${v.name} arrives, kept:`, ...kept.map(k => k.name));
}
console.log('v6 vector:', ...v6.vector);
```

```output
v1 is before v4
v5 is concurrent to v4, Lamport 3 and 4
v1 arrives, kept: v1
v2 arrives, kept: v2
v4 arrives, kept: v4
v3 arrives, kept: v4
v5 arrives, kept: v4 v5
v6 arrives, kept: v6
v6 vector: 3 2 1
```

**What differs between the languages.** A Go array such as `[3]int` and a C++ `std::array` are values, so an assignment copies them. In Python, Java and JavaScript an assignment copies only the reference. If two versions share one list and you increase one of them, both change, and the comparison is silently wrong.

## What goes wrong
- **One counter per client.** Every browser or phone adds a new place, and the vector becomes larger than the data. Count per replica: there are three of them, not three million.
- **The client drops the context.** It writes without reading first. The store must treat the write as concurrent with everything, and each such write adds one more sibling. Always send the vector from the last read.
- **Nobody joins the siblings.** A conflict that is only stored is not solved. Decide the rule early: a union for a cart, a question to the user for a text, a data type that merges by itself (a CRDT) for a counter.
- **A union brings deleted things back.** One side removed the bread, the other side still has it. After the union, it is in the cart again. Store "bread was removed" as an own entry, a **tombstone**.
- **A replica returns from an old backup.** It gives out counters a second time, and other replicas ignore its new writes as "already seen". Give a restored replica a new identity.

| Choose | When |
|---|---|
| One sequence number | One owner accepts all writes. This is the simplest answer |
| Lamport clock | You need one total order that respects causes, and conflicts do not matter |
| Version vector | Several replicas accept writes, and no change may be lost silently |

## One level deeper
**What real stores use.** Amazon's Dynamo paper (2007) made vector clocks popular, and Riak followed it. Cassandra decided against them: it keeps the newest timestamp for each column, which is simpler and can lose a concurrent write.

**The subtle point: one counter per replica is a little too coarse.** Two clients both read version [A:1], and both write through replica A. A keeps both values, but it has only one vector for the pair: [A:3]. Now the first client, which has seen only its own write [A:2], writes again. The store cannot tell which sibling this client had seen. So it must keep all three, and the number of siblings grows without a real conflict. This is called sibling explosion. **Dotted version vectors** solve it: each sibling also remembers its own single event, such as (A, 2). A context of [A:2] then removes exactly that sibling. Riak has them since version 2.0.

**Can the vector be shorter?** Not in general. To detect every concurrency between N independent nodes, you need N numbers. A **hybrid logical clock** joins the wall time with a small counter that decides ties. It has a fixed size and stays near real time, but like a Lamport clock it only orders.

Vector clocks only show conflicts afterwards, which fits [[eventual-consistency]]. If a conflict must never happen, such as two buyers for one seat, let one node decide the order.

## Check yourself
? What does a vector clock tell you that a Lamport clock cannot?
! Whether two events are concurrent. With Lamport numbers, a smaller number can mean "before" or "independent". Vectors separate the two cases.

? Compare [2, 5, 1] with [3, 5, 1], and [2, 5, 1] with [3, 4, 1].
! The first pair: before, because no place is larger and one is less. The second pair: concurrent, because 2 < 3 but 5 > 4.

? A store finds two concurrent versions of a cart. What should it do?
! Keep both and return both at the next read. The application joins them and writes the result with a vector that covers both.

? The same key has 400 siblings, and reads are slow. What do you check first?
! Whether the clients send the context back with their writes. A client that writes without a context creates a new sibling each time.

? Why not simply use very exact clocks?
! Exact clocks tell you which write was later. They do not tell you whether the later writer had seen the earlier one. Only the second question shows if a change would be lost.
