short: A way to divide keys among servers so that adding or removing one server moves only the keys of that server. With hash % N, nearly all keys would get a new place.
lessons: system-design/8, distributed-systems/9, caching/13, case-studies/16
---
## In plain words
Imagine a round track with a few drink stands on it. Every runner stops at a random point, walks on in the same direction, and drinks at the first stand. When a new stand opens, only the runners in the stretch just before it change their stand. For all others nothing changes.

**Consistent hashing** places servers and keys on such a circle with a [[hash-function]]. A key belongs to the first server that follows it. When the group of servers changes, only the keys next to the change get a new owner. The circle is also called a **hash ring**.

## Why it exists
Take 4 cache servers and the rule `hash(key) % 4`. It is short and spreads the keys evenly. Then you add a fifth server, and the rule becomes `% 5`. A key stays only if both rules give the same number. That is true for 4 of every 20 hash values, so 80% of the keys point to a server that does not have them.

For a cache, this means that most requests miss at the same moment, and the database behind it gets the full load. For a database with [[sharding]], it means that 80% of the data must travel through the network.

The best possible result is easy to calculate. The new server should hold one fifth of the keys, so one fifth must move, and not more. Consistent hashing comes close to that.

## How it works
1. Think of all hash values, for example 0 to 4,294,967,295, as a circle. After the last value comes 0 again.
2. Hash the name of each server. The result is its point on the circle.
3. To find a key, hash the key and go forward to the first server point. After the last point, start again at the first one.

In memory, the circle is just a sorted list of points. The lookup is a [[binary-search]], so it costs O(log n).

```timeline
P Q R: 0-120 P; 120-400 Q; 400-850 R; 850-1000 P
S joins: 0-120 P; 120-400 Q; 400-600 S; 600-850 R; 850-1000 P
```

### Virtual nodes
One point per server gives very uneven pieces, because random points do not have equal distances. So each server gets many points, for example the hashes of `A#0`, `A#1` up to `A#199`. These are **virtual nodes**. A server then owns many small pieces, and the differences cancel out. As a rule of thumb, the typical deviation from the average is about 1 divided by the square root of the number of points: about 10% with 100 points, about 3% with 1,000.

A stronger machine can simply get more points.

## Worked example
A circle from 0 to 999. The points are P = 120, Q = 400, R = 850. Each server owns the stretch that ends at its point.

| Server | Owns | Size | After S joins at 600 | After Q dies as well |
|---|---|---|---|---|
| P | 850 to 120, over the end | 270 | 270 | 270 |
| Q | 120 to 400 | 280 | 280 | gone |
| R | 400 to 850 | 450 | 250 | 250 |
| S | 400 to 600 | | 200 | **480** |

Follow three keys. Hash 90 goes to P, always. Hash 500 goes to R, and to S after it has joined. Hash 900 passes the end of the circle and goes to P.

When S joins, 200 of 1,000 values move, all from R to S. P and Q notice nothing. When Q dies, S gets **everything** that Q had and now carries almost half of the load. That is the second reason for virtual nodes: with many points, the pieces of Q would have different followers, and P, R and S would share the work.

## In code
The program places 10,000 keys, first with `hash % N`, then with a ring with 1 and with 200 points per node. It counts how many keys move when E joins, and who gets the keys when B dies.

```python
from bisect import bisect_left

def hash32(text):
    h = 2166136261                          # FNV-1a, then a mixing step (MurmurHash3)
    for byte in text.encode():
        h = ((h ^ byte) * 16777619) & 0xFFFFFFFF
    h = ((h ^ (h >> 16)) * 0x85EBCA6B) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 0xC2B2AE35) & 0xFFFFFFFF
    return h ^ (h >> 16)

class Ring:
    def __init__(self, nodes, points):      # each node gets many places on the ring
        self.at = sorted((hash32(f"{n}#{i}"), n) for n in nodes for i in range(points))
        self.pos = [p for p, _ in self.at]

    def owner(self, key):
        i = bisect_left(self.pos, hash32(key))      # the first point at or after the key
        return self.at[i % len(self.at)][1]         # past the end: go on at the start

KEYS = [f"photo-{i}" for i in range(10000)]
NODES = ["A", "B", "C", "D"]

def compare(name, before, after):
    moved = [k for k in KEYS if before(k) != after(k)]
    wrong = sum(after(k) != "E" for k in moved)
    print(f"{name}: {len(moved)} keys move, {wrong} of them between old nodes")

def modulo(nodes):
    return lambda key: nodes[hash32(key) % len(nodes)]

def count(name, owner, keys, nodes):
    owners = [owner(k) for k in keys]
    print(f"  {name}:", *(f"{n}={owners.count(n)}" for n in nodes))

print("E joins A, B, C, D")
compare("  hash % N", modulo(NODES), modulo(NODES + ["E"]))
for points in (1, 200):
    ring = Ring(NODES, points)
    compare(f"  ring, {points} per node", ring.owner, Ring(NODES + ["E"], points).owner)
for points in (1, 200):
    ring = Ring(NODES, points)
    print(f"{points} per node")
    count("load", ring.owner, KEYS, NODES)
    lost = [k for k in KEYS if ring.owner(k) == "B"]
    count("B dies, its keys go to", Ring(["A", "C", "D"], points).owner, lost, ["A", "C", "D"])
```

```java
import java.util.*;
import java.util.function.*;
import java.util.stream.*;

public class Main {
    static long hash32(String text) {               // a long, so that the order is unsigned
        int h = 0x811C9DC5;                         // FNV-1a, then a mixing step (MurmurHash3)
        for (char c : text.toCharArray()) h = (h ^ c) * 16777619;
        h = (h ^ (h >>> 16)) * 0x85EBCA6B;
        h = (h ^ (h >>> 13)) * 0xC2B2AE35;
        return Integer.toUnsignedLong(h ^ (h >>> 16));
    }

    static UnaryOperator<String> ring(String nodes, int points) {  // many places per node
        var at = new TreeMap<Long, String>();
        for (String n : nodes.split(""))
            for (int i = 0; i < points; i++) at.put(hash32(n + "#" + i), n);
        return key -> {
            var e = at.ceilingEntry(hash32(key));   // the first point at or after the key
            return (e != null ? e : at.firstEntry()).getValue();   // past the end: the start
        };
    }

    static final List<String> KEYS = IntStream.range(0, 10000).mapToObj(i -> "photo-" + i).toList();

    static UnaryOperator<String> modulo(String nodes) {
        return key -> "" + nodes.charAt((int) (hash32(key) % nodes.length()));
    }
    static void compare(String name, UnaryOperator<String> before, UnaryOperator<String> after) {
        var moved = KEYS.stream().filter(k -> !before.apply(k).equals(after.apply(k))).toList();
        long wrong = moved.stream().filter(k -> !after.apply(k).equals("E")).count();
        System.out.println(name + ": " + moved.size() + " keys move, " + wrong
            + " of them between old nodes");
    }
    static void count(String name, UnaryOperator<String> owner, List<String> keys, String nodes) {
        var n = keys.stream().collect(Collectors.groupingBy(owner, Collectors.counting()));
        System.out.println("  " + name + ": " + Arrays.stream(nodes.split(""))
            .map(x -> x + "=" + n.getOrDefault(x, 0L)).collect(Collectors.joining(" ")));
    }

    public static void main(String[] args) {
        System.out.println("E joins A, B, C, D");
        compare("  hash % N", modulo("ABCD"), modulo("ABCDE"));
        for (int p : new int[] {1, 200})
            compare("  ring, " + p + " per node", ring("ABCD", p), ring("ABCDE", p));
        for (int p : new int[] {1, 200}) {
            var owner = ring("ABCD", p);
            System.out.println(p + " per node");
            count("load", owner, KEYS, "ABCD");
            var lost = KEYS.stream().filter(k -> owner.apply(k).equals("B")).toList();
            count("B dies, its keys go to", ring("ACD", p), lost, "ACD");
        }
    }
}
```

```cpp
#include <cstdint>
#include <functional>
#include <iostream>
#include <map>
#include <string>

using Owner = std::function<char(const std::string&)>;

std::uint32_t hash32(const std::string& text) {
    std::uint32_t h = 2166136261u;                  // FNV-1a, then a mixing step (MurmurHash3)
    for (unsigned char c : text) h = (h ^ c) * 16777619u;
    h = (h ^ (h >> 16)) * 0x85EBCA6Bu;
    h = (h ^ (h >> 13)) * 0xC2B2AE35u;
    return h ^ (h >> 16);
}
Owner ring(const std::string& nodes, int points) {  // each node gets many places on the ring
    std::map<std::uint32_t, char> at;
    for (char n : nodes)
        for (int i = 0; i < points; i++)
            at[hash32(std::string(1, n) + "#" + std::to_string(i))] = n;
    return [at](const std::string& key) {
        auto it = at.lower_bound(hash32(key));                  // first point at or after the key
        return (it != at.end() ? it : at.begin())->second;      // past the end: the start
    };
}
Owner modulo(const std::string& nodes) {
    return [nodes](const std::string& key) { return nodes[hash32(key) % nodes.size()]; };
}
std::string key_of(int i) { return "photo-" + std::to_string(i); }

void compare(const std::string& name, const Owner& before, const Owner& after) {
    int moved = 0, wrong = 0;
    for (int i = 0; i < 10000; i++) {
        char now = after(key_of(i));
        if (before(key_of(i)) != now) { moved++; wrong += now != 'E'; }
    }
    std::cout << name << ": " << moved << " keys move, " << wrong << " of them between old nodes\n";
}

int main() {
    std::cout << "E joins A, B, C, D\n";
    compare("  hash % N", modulo("ABCD"), modulo("ABCDE"));
    for (int p : {1, 200})
        compare("  ring, " + std::to_string(p) + " per node", ring("ABCD", p), ring("ABCDE", p));
    for (int p : {1, 200}) {
        Owner owner = ring("ABCD", p), later = ring("ACD", p);
        std::map<char, int> load, heirs{{'A', 0}, {'C', 0}, {'D', 0}};
        for (int i = 0; i < 10000; i++) {
            load[owner(key_of(i))]++;
            if (owner(key_of(i)) == 'B') heirs[later(key_of(i))]++;
        }
        std::cout << p << " per node\n  load:";
        for (auto [n, c] : load) std::cout << " " << n << "=" << c;
        std::cout << "\n  B dies, its keys go to:";
        for (auto [n, c] : heirs) std::cout << " " << n << "=" << c;
        std::cout << "\n";
    }
}
```

```go
package main

import (
	"fmt"
	"slices"
)

func hash32(text string) uint32 {
	h := uint32(2166136261) // FNV-1a, then a mixing step (MurmurHash3)
	for _, c := range []byte(text) {
		h = (h ^ uint32(c)) * 16777619
	}
	h = (h ^ (h >> 16)) * 0x85EBCA6B
	h = (h ^ (h >> 13)) * 0xC2B2AE35
	return h ^ (h >> 16)
}

func ring(nodes string, points int) func(string) byte { // each node gets many places
	at, pos := map[uint32]byte{}, []uint32{}
	for i := range len(nodes) * points {
		p := hash32(fmt.Sprintf("%c#%d", nodes[i/points], i%points))
		at[p], pos = nodes[i/points], append(pos, p)
	}
	slices.Sort(pos)
	return func(key string) byte {
		i, _ := slices.BinarySearch(pos, hash32(key)) // the first point at or after the key
		return at[pos[i%len(pos)]]                    // past the end: go on at the start
	}
}

func modulo(nodes string) func(string) byte {
	return func(key string) byte { return nodes[hash32(key)%uint32(len(nodes))] }
}

func compare(name string, before, after func(string) byte) {
	moved, wrong := 0, 0
	for i := range 10000 {
		key := fmt.Sprintf("photo-%d", i)
		if now := after(key); before(key) != now {
			moved++
			if now != 'E' {
				wrong++
			}
		}
	}
	fmt.Printf("%s: %d keys move, %d of them between old nodes\n", name, moved, wrong)
}

func main() {
	fmt.Println("E joins A, B, C, D")
	compare("  hash % N", modulo("ABCD"), modulo("ABCDE"))
	for _, p := range []int{1, 200} {
		compare(fmt.Sprintf("  ring, %d per node", p), ring("ABCD", p), ring("ABCDE", p))
	}
	for _, p := range []int{1, 200} {
		owner, later := ring("ABCD", p), ring("ACD", p)
		load, heirs := map[byte]int{}, map[byte]int{}
		for i := range 10000 {
			key := fmt.Sprintf("photo-%d", i)
			load[owner(key)]++
			if owner(key) == 'B' {
				heirs[later(key)]++
			}
		}
		fmt.Printf("%d per node\n  load: A=%d B=%d C=%d D=%d\n",
			p, load['A'], load['B'], load['C'], load['D'])
		fmt.Printf("  B dies, its keys go to: A=%d C=%d D=%d\n", heirs['A'], heirs['C'], heirs['D'])
	}
}
```

```js
function hash32(text) {
  let h = 2166136261;                       // FNV-1a, then a mixing step (MurmurHash3)
  for (const byte of Buffer.from(text)) h = Math.imul(h ^ byte, 16777619);
  h = Math.imul(h ^ (h >>> 16), 0x85EBCA6B);
  h = Math.imul(h ^ (h >>> 13), 0xC2B2AE35);
  return (h ^ (h >>> 16)) >>> 0;            // >>> 0 makes the number unsigned
}

function ring(nodes, points) {              // each node gets many places on the ring
  const at = [];
  for (const node of nodes)
    for (let i = 0; i < points; i++) at.push({ pos: hash32(`${node}#${i}`), node });
  at.sort((a, b) => a.pos - b.pos);
  return (key) => {
    const h = hash32(key);
    let lo = 0, hi = at.length;             // binary search: first point at or after the key
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (at[mid].pos < h) lo = mid + 1; else hi = mid;
    }
    return at[lo % at.length].node;         // past the end: go on at the start
  };
}

const modulo = (nodes) => (key) => nodes[hash32(key) % nodes.length];
const KEYS = Array.from({ length: 10000 }, (_, i) => `photo-${i}`);

function compare(name, before, after) {
  const moved = KEYS.filter((k) => before(k) !== after(k));
  const wrong = moved.filter((k) => after(k) !== 'E').length;
  console.log(`${name}: ${moved.length} keys move, ${wrong} of them between old nodes`);
}

function count(name, owner, keys, nodes) {
  const owners = keys.map(owner);
  const text = [...nodes].map((n) => `${n}=${owners.filter((o) => o === n).length}`);
  console.log(`  ${name}: ${text.join(' ')}`);
}

console.log('E joins A, B, C, D');
compare('  hash % N', modulo('ABCD'), modulo('ABCDE'));
for (const p of [1, 200]) compare(`  ring, ${p} per node`, ring('ABCD', p), ring('ABCDE', p));
for (const p of [1, 200]) {
  const owner = ring('ABCD', p);
  console.log(`${p} per node`);
  count('load', owner, KEYS, 'ABCD');
  count('B dies, its keys go to', ring('ACD', p), KEYS.filter((k) => owner(k) === 'B'), 'ACD');
}
```

```output
E joins A, B, C, D
  hash % N: 7992 keys move, 6059 of them between old nodes
  ring, 1 per node: 704 keys move, 0 of them between old nodes
  ring, 200 per node: 2132 keys move, 0 of them between old nodes
1 per node
  load: A=2512 B=1499 C=5475 D=514
  B dies, its keys go to: A=1499 C=0 D=0
200 per node
  load: A=2596 B=2458 C=2334 D=2612
  B dies, its keys go to: A=696 C=1044 D=718
```

`hash % N` moves 80% of the keys, and three quarters of these go from one old node to another, which helps nobody. The ring never does that. Look at the two last blocks as well: with one point, C has ten times the load of D, and A alone gets all keys of B.

**What differs between the languages.** Java and C++ have a sorted map with "first entry at or after": `ceilingEntry` and `lower_bound`. Python and Go search in a sorted list, and JavaScript needs a search of its own. In Java and JavaScript, 32-bit results can be negative, so they must be made unsigned before you compare them. Otherwise two services would order the ring differently.

## What goes wrong
- **Clients have different lists of servers.** One has seen that B is dead, another has not. For a short time, two servers are asked for the same key. All clients should get the list from one place, see [[service-discovery]].
- **A hash that differs between programs.** The Python service and the Go service must use the same algorithm, the same names and the same number of points. Test it with a few fixed keys.
- **One key is very popular.** The ring spreads keys, not requests. A [[hot-key]] still sits on one server.
- **Copies land on the same machine.** The next point on the ring can belong to the same server. When you choose places for [[replication]], go forward until you have enough **different** servers, best in different zones.

| Choose | When |
|---|---|
| `hash % N` | N never changes, or moving everything is cheap |
| Ring with virtual nodes | Servers come and go, and clients must find the owner without a central table |
| Fixed slots and a directory | You want to decide yourself which data moves, and when |

## One level deeper
**Cassandra** places its nodes on a ring. The setting `num_tokens` gives the number of points per node. The default was 256 and is 16 since version 4.0. More is not always better: with many points, each node shares data with nearly every other node. If any two nodes fail, some piece of data has probably lost two copies. Fewer points, placed by an algorithm and not at random, keep the balance and lower this risk.

**Other methods with the same goal:**

- **Rendezvous hashing** calculates a score from each pair of server and key, and takes the highest. It needs no ring and is very even, but one lookup costs one hash per server.
- **Jump hash** needs no memory at all. The servers are only numbers from 0 to N - 1, so you can add or remove one only at the end. That fits shards, not caches that can die at any time.
- **Bounded loads** add a limit, for example 125% of the average load. If the owner is full, the request goes to another server, which is also chosen from the hash. In the original method, this is the next one on the ring. A [[load-balancer]] such as Envoy or HAProxy offers bounded loads.

**The subtle point: a server that comes back.** Cache server B loses its network for ten minutes. Its keys go to others, and there they are changed or deleted. Then B returns to the same points on the ring, with its old memory. Now it serves values that are ten minutes old, although every single step was correct. A returning cache server must start empty, or its entries need a short lifetime.

## Check yourself
? What problem does consistent hashing solve?
! When the number of servers changes, `hash % N` gives nearly every key a new server. Consistent hashing moves only about 1/N of the keys: those that the new server takes, or those that the lost one had.

? Why does each server get many points on the ring?
! For two reasons. The load is more even, because many small random pieces add up to nearly the same size. And if a server dies, its keys are shared by all the others and do not fall on one neighbour.

? You go from 9 to 10 cache servers. About how many keys move with the ring, and how many with `hash % N`?
! With the ring about one tenth, all to the new server. With `% N`, a key stays if both rests are equal, which is 9 of every 90 values, so 10%. The other 90% move.

? The ring is balanced within 3%, but one of 20 servers runs at 95% CPU. How can that be?
! The balance counts keys, not requests. One or a few very popular keys lie on this server. More points do not help. Put a small local cache in front, keep copies of the key on several servers, or use a limit per server.
