short: Two ways to handle more load. Vertical scaling buys a bigger machine. Horizontal scaling adds more machines next to the first. Real systems use both, for different parts.
lessons: system-design/5, system-design/6, system-design/20, system-design/22
---
## In plain words
A bakery cannot bake enough bread. It has two choices. It can buy a bigger oven, and nobody has to change how they work. Or it can put a second oven next to the first. That works for any number of ovens, but now somebody must decide which bread goes where, and one narrow door to the shop can still hold up everything.

**Vertical scaling** (scale up) means that you give one machine more CPU, memory or faster disks. **Horizontal scaling** (scale out) means that you add more machines that share the work.

## Why it exists
A machine has fixed limits: a number of CPU cores, an amount of memory, a disk speed. When the load reaches the first of these limits, requests wait in a queue. Response times climb quickly, and then requests fail.

First look for waste. A missing index can cost more than ten servers. When the work is really needed, you must add capacity, and the question is in which direction.

The bigger machine is the older answer. It needs no change in the program. But it ends at the largest machine that you can buy, and one machine is still one machine: when it dies or restarts, the service is gone. Horizontal scaling avoids both problems for the servers that share the work. The price is paid in the design of the software.

## How it works
| | Vertical | Horizontal |
|---|---|---|
| Change in the code | None, or little | No local state, no local files |
| Limit | The largest machine | The first shared part |
| One machine dies | Everything stops | The others go on |
| Change of size | Often a restart | Add or remove while running |
| Typical for | Databases | Web and app servers |

### What horizontal scaling needs
```graph
node Clients 0 1 user
node Load balancer 1 1
node App 1 2 0
node App 2 2 1
node App 3 (new) 2 2
node Database 3 1 store
Clients -> Load balancer
Load balancer -> App 1
Load balancer -> App 2
Load balancer --> App 3 (new)
App 1 -> Database
App 2 -> Database
App 3 (new) --> Database
```

1. A [[load-balancer]] gives each request to one of the servers.
2. Any server can answer any request. So sessions and files must not live inside one server. This is what [[stateless]] means.
3. Work that must happen only once, such as a nightly job, needs an owner. Otherwise each server does it.
4. The shared parts behind the servers must carry the total.

### Why data is harder
Two app servers are equal, because they own nothing. A database owns the data. A second copy helps with reads: [[replication]] sends every change to it. But each copy must still do **every write**, so copies do not add write capacity. For more writes you split the data, so that each machine owns a part. This is [[sharding]], and it makes joins and transactions across the parts expensive. That is why teams scale databases up first.

## Worked example
Each request needs 10 ms of CPU on an app server and then 2 ms on the database. For simplicity, each machine does one thing at a time.

- One app server can do 1,000 / 10 = **100 requests per second**.
- The database can do 1,000 / 2 = **500 requests per second**.

The slower side decides the total:

| App servers | App limit | Database limit | Total |
|---|---|---|---|
| 1 | 100 | 500 | 100 |
| 2 | 200 | 500 | 200 |
| 5 | 500 | 500 | 500 |
| 10 | 1,000 | 500 | 500 |
| 20 | 2,000 | 500 | 500 |
| 10, database twice as fast | 1,000 | 1,000 | 1,000 |

The step from 5 to 20 servers costs four times the money and brings nothing. The limit has moved to the database. One **vertical** step there doubles the total.

### What a lost server costs
The load is 180 requests per second:

| App servers | Load each | After one dies |
|---|---|---|
| 2 | 90% | 180%, overload |
| 3 | 60% | 90%, very tight |
| 4 | 45% | 60%, fine |

Two servers are not automatically safe. They are safe only if one of them can carry everything.

## In code
A small simulation of the example. 1,000 requests wait at the start. Request `i` goes to app server `i % n` (round robin) and then to the one database. The program prints when the last request is finished. The rates are a little below the table, because at the start or the end one side has nothing to do, and the program rounds down.

```python
def run(app_servers, app_ms, db_ms, requests=1000):
    app_free = [0] * app_servers         # when each app server is free again
    db_free = 0
    for i in range(requests):
        s = i % app_servers              # round robin
        app_free[s] += app_ms
        db_free = max(db_free, app_free[s]) + db_ms   # one shared database
    return db_free

def show(label, ms):
    print(f"{label}: {ms} ms, {1000 * 1000 // ms} requests/s")

for n in (1, 2, 5, 10, 20):
    show(f"app servers = {n}", run(n, 10, 2))
show("1 app server, twice as fast", run(1, 5, 2))
show("10 app servers, database twice as fast", run(10, 10, 1))
```

```java
public class Main {
    static long run(int appServers, int appMs, int dbMs) {
        long[] appFree = new long[appServers];    // when each app server is free again
        long dbFree = 0;
        for (int i = 0; i < 1000; i++) {
            int s = i % appServers;               // round robin
            appFree[s] += appMs;
            dbFree = Math.max(dbFree, appFree[s]) + dbMs;   // one shared database
        }
        return dbFree;
    }

    static void show(String label, long ms) {
        System.out.println(label + ": " + ms + " ms, " + 1000 * 1000 / ms + " requests/s");
    }

    public static void main(String[] args) {
        for (int n : new int[] {1, 2, 5, 10, 20}) {
            show("app servers = " + n, run(n, 10, 2));
        }
        show("1 app server, twice as fast", run(1, 5, 2));
        show("10 app servers, database twice as fast", run(10, 10, 1));
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <string>
#include <vector>

long long run(int app_servers, int app_ms, int db_ms) {
    std::vector<long long> app_free(app_servers, 0);   // when each app server is free again
    long long db_free = 0;
    for (int i = 0; i < 1000; ++i) {
        auto& app = app_free[i % app_servers];         // round robin
        app += app_ms;
        db_free = std::max(db_free, app) + db_ms;      // one shared database
    }
    return db_free;
}

void show(const std::string& label, long long ms) {
    std::cout << label << ": " << ms << " ms, " << 1000 * 1000 / ms << " requests/s\n";
}

int main() {
    for (int n : {1, 2, 5, 10, 20}) show("app servers = " + std::to_string(n), run(n, 10, 2));
    show("1 app server, twice as fast", run(1, 5, 2));
    show("10 app servers, database twice as fast", run(10, 10, 1));
}
```

```go
package main

import "fmt"

func run(appServers, appMs, dbMs int) int {
	appFree := make([]int, appServers) // when each app server is free again
	dbFree := 0
	for i := range 1000 {
		s := i % appServers // round robin
		appFree[s] += appMs
		dbFree = max(dbFree, appFree[s]) + dbMs // one shared database
	}
	return dbFree
}

func show(label string, ms int) {
	fmt.Printf("%s: %d ms, %d requests/s\n", label, ms, 1000*1000/ms)
}

func main() {
	for _, n := range []int{1, 2, 5, 10, 20} {
		show(fmt.Sprint("app servers = ", n), run(n, 10, 2))
	}
	show("1 app server, twice as fast", run(1, 5, 2))
	show("10 app servers, database twice as fast", run(10, 10, 1))
}
```

```js
function run(appServers, appMs, dbMs) {
  const appFree = new Array(appServers).fill(0);   // when each app server is free again
  let dbFree = 0;
  for (let i = 0; i < 1000; i++) {
    const s = i % appServers;                      // round robin
    appFree[s] += appMs;
    dbFree = Math.max(dbFree, appFree[s]) + dbMs;  // one shared database
  }
  return dbFree;
}

function show(label, ms) {
  console.log(`${label}: ${ms} ms, ${Math.floor(1000 * 1000 / ms)} requests/s`);
}

for (const n of [1, 2, 5, 10, 20]) show(`app servers = ${n}`, run(n, 10, 2));
show('1 app server, twice as fast', run(1, 5, 2));
show('10 app servers, database twice as fast', run(10, 10, 1));
```

```output
app servers = 1: 10002 ms, 99 requests/s
app servers = 2: 5004 ms, 199 requests/s
app servers = 5: 2010 ms, 497 requests/s
app servers = 10: 2010 ms, 497 requests/s
app servers = 20: 2010 ms, 497 requests/s
1 app server, twice as fast: 5002 ms, 199 requests/s
10 app servers, database twice as fast: 1010 ms, 990 requests/s
```

**What differs between the languages.** The simulation is the same, but the first step of real scaling is not. One Go or Java server process can use all cores of a bigger machine, because it handles requests on many threads. A C++ program does so only if you start the threads yourself or use a library that does. One Node.js process runs JavaScript on one thread, and in the standard build of Python the [[gil]] lets one thread run bytecode at a time. There, a machine with 16 cores helps only if you start several processes. So Python and Node.js teams scale out already inside one machine.

## What goes wrong
- **You add servers in front of a full database.** Each one opens its own [[connection-pool]]. With 20 servers and 20 connections each, the database gets 400 connections. The default limit of PostgreSQL is 100. Find the full part first.
- **Hidden local state.** Uploads on the local disk, counters in memory, a timer in the app. All work with one server and fail with two. Test with two copies from the start.
- **"Horizontal is always better."** Ten machines bring network calls, partial failures and more operations work. If one machine twice as big solves the problem for two years, it is often the better answer.
- **A bigger machine is not faster for one request.** More cores let more requests run side by side. A single slow request that uses one core takes as long as before.

| Choose | When |
|---|---|
| Fix the query or add a cache | The same work is done again and again |
| Vertical | Databases, early products, software that cannot be split |
| Horizontal | Stateless servers, a need to survive failures, load that rises and falls |

## One level deeper
**Amdahl's law.** If 3% of the work cannot run in parallel, 1 / 0.03 = 33 is the largest possible speedup, even with 1,000 machines. A shared lock, a primary database or one hot row is such a part.

**It can even get slower.** The Universal Scalability Law of Neil Gunther adds a second cost: machines or threads that must agree with each other. This cost grows with the number of pairs:

```
speedup(N) = N / (1 + a(N - 1) + bN(N - 1))      a = waiting, b = agreeing
```

With a = 0.03 and b = 0.0005 the curve rises, stops at about 44 machines, and falls:

```bars
10 machines: 7.6 times
20 machines: 11.4 times
44 machines: 13.6 times
100 machines: 11.2 times
```

The same law holds inside one big machine. Threads on many cores fight for the same [[mutex]], and memory on another processor socket is slower to reach ([[numa]]). A machine with twice the cores seldom gives twice the throughput.

**Scale up can go far.** Stack Overflow served its sites in 2016 with 9 production web servers and 4 SQL servers, at about 209 million HTTP requests per day ([their description](https://nickcraver.com/blog/2016/02/17/stack-overflow-the-architecture-2016-edition/)). The author says that the load needed only one web server. He adds that this works, but is not a good idea. The databases were scaled up, with 384 to 768 GB of memory each.

The subtle point: horizontal scaling does not remove the limit. It **moves** it to the next shared part. A very good answer names that part before the interviewer does.

## Check yourself
? What is the difference between vertical and horizontal scaling?
! Vertical: one machine becomes bigger. Horizontal: more machines share the work. Vertical needs little change but has an upper limit and one point of failure. Horizontal needs a balancer and servers without local state.

? Do three read replicas make a database four times as fast?
! For reads, up to about four times, if they are spread well. For writes, no. Each replica must repeat every write, so the write capacity stays that of one machine.

? You double the app servers. The throughput stays the same, and the response times get worse. Why?
! The limit is not in the app servers. A shared part behind them is full, often the database. More servers send it more parallel queries and open more connections, so everything waits longer. Look at the CPU, locks and connections of the database.

? A team runs two servers at 80% CPU each and says "we have redundancy". Is that right?
! No. If one dies, the other needs 160%. It overloads and fails too. They need a third server at least: then each has 53%, and 80% after a loss.
