short: A hot key gets so many requests that its single cache node is overloaded while the others are idle. Two relatives are the cache avalanche, where many keys expire together, and cache penetration, where the key exists nowhere.
lessons: caching/8, caching/13, caching/9
---
## In plain words
A supermarket has eight checkouts. Each customer must go to the checkout that belongs to the first letter of the family name. Then a large family party arrives, and all of them are called Miller. One queue goes out of the door, and seven cashiers have nothing to do. More checkouts do not help, because M still belongs to one of them.

A **hot key** is that letter M: one cache key that gets so many requests that the one node which stores it reaches its limit, although the cache as a whole has plenty of room.

## Why it exists
One cache server is often not enough, so the keys are divided between several nodes. This is [[sharding]]. A hash of the key decides the node, and a good [[hash-function]] spreads the *keys* evenly.

But it does not spread the *requests* evenly. In real traffic a few items get most of the attention: a famous person, a product on sale, the settings that every request reads. All requests for one key have the same hash, so they go to the same node.

The usual answer to load, "add more nodes", fails here. The hot key itself still lives on one node.

## How it works
```graph
node App servers 0 1
node Node A 2 0 store
node Node B 2 1 store
node Node C 2 2 store
App servers -> Node A: 35,000 per s
App servers -> Node B: 155,000 per s
App servers -> Node C: 35,000 per s
```

The picture shows three of the eight nodes from the worked example below. Node B stores the hot key. When it reaches its limit, its replies become slow. The clients time out and try again, which adds even more load. All other keys on node B suffer too.

### Three ways to fix it
1. **A local cache in front.** Each application process keeps the hot key in its own memory for about one second. Then a process asks the node once per second, not thousands of times.
2. **Copies under different names.** Store the value as `star#0` to `star#7`. Each reader picks one of the eight names. The names have different hashes, so they usually live on different nodes. A write must change all eight, and until it is done, some readers get the old value.
3. **Read replicas.** Several servers hold a copy of the node, and reads are spread over them. The copies can be slightly old.

### The two relatives
People often confuse hot keys with other problems of [[cache-aside]]:

| Problem | What happens | First defence |
|---|---|---|
| **Hot key** | One key, very many **hits** | Local cache, copies |
| [[cache-stampede]] | One key expires, many equal misses | One request loads |
| **Cache avalanche** | **Many** keys expire together | Random part in the TTL |
| **Cache penetration** | The key exists **nowhere**, so each request misses | Store "not found" |

## Worked example
### The hot key
A cache has 8 nodes, and one node can serve about 100,000 requests per second. The site sends 400,000 per second, and 30% of them ask for one key.

- Hot key: 400,000 × 0.3 = 120,000 per second, all on one node.
- All others: 280,000 / 8 = 35,000 per node.
- The hot node must serve 120,000 + 35,000 = **155,000**. That is too much.

Now double the cluster to 16 nodes. The others fall to 17,500 per node, and the hot node has 120,000 + 17,500 = 137,500. It is still too much.

With a local cache of 1 second in 60 processes, the hot key costs only 60 requests per second.

### The avalanche
A job loads 90,000 keys within 15 seconds, each with a TTL of one hour. An hour later they all expire within 15 seconds. If all are popular and requested again at once, the database gets 90,000 / 15 = 6,000 reloads per second. Now multiply each TTL by a random factor between 0.9 and 1.1. They expire between 54 and 66 minutes, so over 12 minutes: 90,000 / 720 = **125** per second. This random part is called **jitter**.

### The penetration
A broken client asks 2,000 times per second for order numbers that do not exist. The database answers "nothing", nothing is stored, and the next request misses again. If you store a marker "not found" for 30 seconds, repeated numbers are answered by the cache.

## In code
This is a simulation of a cache with four nodes. 10,000 requests arrive in 10 seconds, and 6 of every 10 want the key `star`. The program counts the requests per node: without a defence, with 8 copies, and with a local cache of one second in 20 processes. FNV-1a is a small hash function that is easy to write in each language.

```python
def fnv1a(text):
    h = 2166136261
    for b in text.encode():
        h = ((h ^ b) * 16777619) & 0xFFFFFFFF     # keep 32 bits
    return h

def run(name, mode):
    load = [0] * 4
    local = set()                                  # what each process has in this second
    hot = 0
    for i in range(10_000):
        second, process = i // 1000, i // 10 % 20
        key = "star" if i % 10 < 6 else f"user:{i % 997}"
        if key == "star":
            hot += 1
            if mode == "copies":
                key = f"star#{hot % 8}"            # another name, another node
            elif mode == "local":
                if (second, process) in local:
                    continue                       # answered inside the process
                local.add((second, process))
        load[fnv1a(key) % 4] += 1
    print(f"{name}: {' '.join(map(str, load))}, busiest {max(load)}")

run("no defence", "none")
run("8 copies", "copies")
run("local cache", "local")
```

```java
import java.util.*;
import java.util.stream.*;

public class Main {
    static int node(String text) {
        int h = (int) 2166136261L;
        for (char c : text.toCharArray()) h = (h ^ c) * 16777619;   // int keeps 32 bits
        return Integer.remainderUnsigned(h, 4);                     // h can be negative
    }

    static void run(String name, String mode) {
        int[] load = new int[4];
        var local = new HashSet<Integer>();        // what each process has in this second
        int hot = 0;
        for (int i = 0; i < 10_000; i++) {
            int second = i / 1000, process = i / 10 % 20;
            String key = i % 10 < 6 ? "star" : "user:" + i % 997;
            if (key.equals("star")) {
                hot++;
                if (mode.equals("copies")) key = "star#" + hot % 8;  // another name, another node
                else if (mode.equals("local") && !local.add(second * 20 + process))
                    continue;                      // answered inside the process
            }
            load[node(key)]++;
        }
        String all = Arrays.stream(load).mapToObj(String::valueOf).collect(Collectors.joining(" "));
        System.out.println(name + ": " + all + ", busiest " + Arrays.stream(load).max().getAsInt());
    }

    public static void main(String[] args) {
        run("no defence", "none");
        run("8 copies", "copies");
        run("local cache", "local");
    }
}
```

```cpp
#include <algorithm>
#include <array>
#include <cstdint>
#include <iostream>
#include <set>
#include <string>

std::uint32_t fnv1a(const std::string& text) {
    std::uint32_t h = 2166136261u;
    for (unsigned char b : text) h = (h ^ b) * 16777619u;   // unsigned keeps 32 bits
    return h;
}

void run(const std::string& name, const std::string& mode) {
    std::array<int, 4> load{};
    std::set<int> local;                           // what each process has in this second
    int hot = 0;
    for (int i = 0; i < 10'000; i++) {
        int second = i / 1000, process = i / 10 % 20;
        std::string key = i % 10 < 6 ? "star" : "user:" + std::to_string(i % 997);
        if (key == "star") {
            hot++;
            if (mode == "copies") key += "#" + std::to_string(hot % 8);   // another node
            else if (mode == "local" && !local.insert(second * 20 + process).second)
                continue;                          // answered inside the process
        }
        load[fnv1a(key) % 4]++;
    }
    std::cout << name << ":";
    for (int n : load) std::cout << " " << n;
    std::cout << ", busiest " << *std::max_element(load.begin(), load.end()) << "\n";
}

int main() {
    run("no defence", "none");
    run("8 copies", "copies");
    run("local cache", "local");
}
```

```go
package main

import (
	"fmt"
	"hash/fnv"
	"slices"
)

func node(key string) uint32 {
	h := fnv.New32a() // FNV-1a is in the standard library
	h.Write([]byte(key))
	return h.Sum32() % 4
}

func run(name, mode string) {
	load := make([]int, 4)
	local := map[[2]int]bool{} // what each process has in this second
	hot := 0
	for i := 0; i < 10_000; i++ {
		at := [2]int{i / 1000, i / 10 % 20} // second and process
		key := fmt.Sprint("user:", i%997)
		if i%10 < 6 {
			key = "star"
			hot++
			if mode == "copies" {
				key = fmt.Sprint("star#", hot%8) // another name, another node
			} else if mode == "local" {
				if local[at] {
					continue // answered inside the process
				}
				local[at] = true
			}
		}
		load[node(key)]++
	}
	fmt.Printf("%s: %d %d %d %d, busiest %d\n",
		name, load[0], load[1], load[2], load[3], slices.Max(load))
}

func main() {
	run("no defence", "none")
	run("8 copies", "copies")
	run("local cache", "local")
}
```

```js
function fnv1a(text) {
  let h = 2166136261;
  for (const b of Buffer.from(text)) h = Math.imul(h ^ b, 16777619); // imul keeps 32 bits
  return h >>> 0;                                 // make it unsigned
}

function run(name, mode) {
  const load = [0, 0, 0, 0];
  const local = new Set();                        // what each process has in this second
  let hot = 0;
  for (let i = 0; i < 10_000; i++) {
    const second = Math.floor(i / 1000), process = Math.floor(i / 10) % 20;
    let key = i % 10 < 6 ? 'star' : `user:${i % 997}`;
    if (key === 'star') {
      hot++;
      if (mode === 'copies') {
        key = `star#${hot % 8}`;                  // another name, another node
      } else if (mode === 'local') {
        const place = `${second}/${process}`;
        if (local.has(place)) continue;           // answered inside the process
        local.add(place);
      }
    }
    load[fnv1a(key) % 4]++;
  }
  console.log(`${name}: ${load.join(' ')}, busiest ${Math.max(...load)}`);
}

run('no defence', 'none');
run('8 copies', 'copies');
run('local cache', 'local');
```

```output
no defence: 1003 6999 999 999, busiest 6999
8 copies: 2503 2499 2499 2499, busiest 2503
local cache: 1003 1199 999 999, busiest 1199
```

**What differs between the languages.** The hash needs exactly 32 bits. C++ and Go have unsigned types that drop the higher bits. Python integers grow without limit, so the mask is necessary. Java has only signed integers, so `h % 4` can be negative, which would be a crash as an array index. JavaScript numbers lose precision above 2^53, so a plain `*` gives a wrong hash. `Math.imul` multiplies as 32-bit integers.

## What goes wrong
- **You find it too late.** The average load looks fine. Watch the *busiest* node. `redis-cli --hotkeys` finds candidates, but only if Redis uses an LFU eviction policy (it then counts how often keys are used). Redis 8.6 added the command `HOTKEYS`, which measures the CPU time and network bytes per key for a while.
- **The value is large.** 50,000 requests per second for a value of 30 KB are 1.5 GB per second, about 12 Gbit per second. The network card is full before the CPU is. Make the value smaller first.
- **The local copy creates a stampede.** It expires, and all threads of the process ask at once. Use single flight.
- **"Not found" stays after the item was created.** Delete the marker when you create the item, and keep its TTL short. Never store a database error as "not found".

| Choose | When |
|---|---|
| Local cache, 1 to 5 s | Slightly old data is fine. This is the best first step |
| Copies of the key | Local memory is not possible, and writes are rare |
| Jitter | Always, for every TTL |
| [[bloom-filter]] in front | Very many *different* missing keys, so markers would fill the memory |

## One level deeper
The hot key can also be a **hot write**, such as a counter that everybody raises. Local copies and replicas do not help, because each replica must repeat each write. The answer is a [[sharded-counter]]: split the number into 20 keys, add to a random one, and sum all 20 for a read.

Copies have a weakness that is easy to miss. The simulation spreads them perfectly, 2 on each node, but only because the names end in the digits 0 to 7 and FNV-1a modulo 4 keeps this regular pattern. In general a hash places the names as if *by chance*. With 8 names on 8 nodes, each node stays empty with a chance of (7/8)^8, about 34%. So on average almost 3 nodes get no copy, and others get 2 or 3. In the worked example each copy carries 120,000 / 8 = 15,000 requests per second. A node with 3 copies must serve 45,000 + 35,000 = 80,000, which still fits. Plan for this node, not for the average.

Managed systems have the same limit. A partition of Amazon DynamoDB serves at most 3,000 read units and 1,000 write units per second. The service can move a hot item to a partition of its own, but one item cannot get more than that.

Redis can also help a local cache to stay correct. Since version 6 it offers **client-side caching** (`CLIENT TRACKING`): the server remembers which keys a client has read and sends a message when one of them changes.

The subtle point: a hot key is a problem of *hits*. A better hit ratio does not help, because a hit also costs the node work. So if a cache is slow although 99.9% are hits, ask for the load per node.

## Check yourself
? Why does a good hash function not prevent a hot key?
! It spreads different keys over the nodes. All requests for the *same* key have the same hash, so they always go to the same node.

? One of 12 cache nodes runs at 100% CPU, the others at 15%. The team wants to add 12 nodes. What do you say?
! It will not help much. The hot key stays on one node, and only its neighbours move away. Find the key first. Then put a local cache of a second in front of it, or store copies under different names.

? What is the difference between a cache stampede and a cache avalanche?
! In a stampede one popular key is missing, and many requests run the same query. In an avalanche many keys expire at the same time, and the database gets many different queries.

? Every day at 09:00 the database load jumps for about a minute. At 08:00 a job fills the cache. What happened, and what is the fix?
! The job gave all keys the same TTL of one hour, so they expire together. Multiply each TTL by a random factor, for example 0.9 to 1.1.

? The database gets thousands of queries for products that do not exist. The cache is healthy. What do you do?
! This is cache penetration. Reject impossible numbers first. Then store a short-lived "not found" marker. If the attacker uses new numbers each time, put a Bloom filter with all existing numbers in front.
