short: A connection pool keeps open connections ready and lends them to requests. It saves the handshake each time, and it limits how much work reaches the database at once.
lessons: tcp-udp/10, sql/17, http-https/21, java/16
---
## In plain words
A ski resort does not make a new pair of skis for each guest. It owns a fixed number. A guest borrows a pair, uses it and brings it back, and the next guest gets the same pair. If all are out, the guest waits. If someone forgets to return them, there is one pair less for everybody.

A **connection pool** does this with network connections: it is a small set of open connections inside your program that requests borrow and return, so that they do not open and close a connection each time. The largest number of connections is the **pool size**. It protects the other side as much as it helps you.

## Why it exists
A new connection to a database is expensive. First comes the handshake of the [[tcp-connection]], then usually TLS, then the login. PostgreSQL also starts a new process for each connection. A simple query may need 1 ms, and the preparation can take many times longer.

Without a pool, more things break:

- **Ports run out.** The side that closes keeps the connection in TIME_WAIT, for 60 seconds on Linux. With about 28,000 local ports, you can open only about 470 new connections per second to one destination.
- **Nobody limits the load.** 2,000 requests at once become 2,000 connections. PostgreSQL allows 100 by default and refuses the rest.
- **Each new connection starts slowly**, because [[congestion-control]] must first learn how fast the path is.

## How it works
```graph
node Request 0 1 user
node Pool 1 1 queue
node Idle connection 2 0
node New connection 2 1
node Wait in line 2 2 queue
node Database 3 0 store
Request -> Pool: borrow
Pool -> Idle connection: 1. one is free
Pool -> New connection: 2. below the maximum
Pool -> Wait in line: 3. all are busy
Idle connection -> Database: query
New connection -> Database: handshake first
```

1. The request asks for a connection. If one is idle, it gets it at once.
2. If none is idle and the pool is below its maximum, the pool opens a new one.
3. If the maximum is reached, the request waits, but only up to a time limit. After that it gets an error.
4. The request uses the [[socket]] alone. Two requests must never mix their bytes on one connection, unless the protocol has numbers for them, as HTTP/2 has.
5. The request returns the connection, also after an error. The pool gives it to the first one in line or marks it as idle.

The pool also throws connections away: after a long idle time, after an error, and after a maximum lifetime, so that the load can move to newly added servers.

### Two things with almost the same name
- **HTTP keep-alive** means: do not close the connection after the response. It is the reuse that a pool of HTTP connections needs. It is normal since HTTP/1.1.
- **TCP keepalive** is a small probe that the kernel sends on a silent connection to learn if the peer still lives. On Linux it is off for each socket until you turn it on, and the first probe comes after 2 hours.

## Worked example
One instance of a service gets 300 requests per second. Each holds a connection for 40 ms. How many are busy? [[littles-law|Little's law]] says: rate x time.

300 x 0.040 s = **12 busy connections** on average. You set the maximum to 15.

Now a missing index makes the query slower: 100 ms in place of 40 ms.

| | Before | After |
|---|---|---|
| Time for each query | 40 ms | 100 ms |
| Connections needed | 12 | 30 |
| The pool of 15 can serve | 15 / 0.040 = 375 per second | 15 / 0.100 = 150 per second |
| Requests left over | none | 300 - 150 = 150 each second |

Assume that the wait has no time limit. After 10 seconds, 1,500 requests stand in line. The last one waits 1,500 / 150 = **10 seconds** for a query of 100 ms. The query became 2.5 times slower, but the user sees a delay that is 100 times longer than the query.

And the other side: 12 instances of the service x 15 connections = **180**. That is above the 100 of a default PostgreSQL. Always multiply by the number of instances.

## In code
This simulation uses a clock made of numbers. A handshake costs 30 ms and a query 50 ms. The pool has at most 2 connections and closes those that were idle for more than 1,000 ms.

```python
HANDSHAKE, QUERY, MAX_SIZE, MAX_IDLE = 30, 50, 2, 1000
pool = {}            # name -> time at which the connection is free again
opened = 0
arrivals = [0, 10, 20, 100, 2000]

for number, now in enumerate(arrivals, start=1):
    for name in [n for n, free in pool.items() if now - free > MAX_IDLE]:
        del pool[name]                       # a firewall may have forgotten it already
        print(f"{now} ms: closes {name}, idle too long")
    first = min(pool, key=pool.get, default=None)      # the one that is free first
    if first and pool[first] <= now:
        name, start, how = first, now, f"reuses {first}"
    elif len(pool) < MAX_SIZE:
        opened += 1
        name, start = f"c{opened}", now + HANDSHAKE
        how = f"opens {name}"
    else:
        name, start = first, pool[first]
        how = f"waits {start - now} ms for {name}"
    pool[name] = start + QUERY
    print(f"{now} ms: request {number} {how}, done at {pool[name]}")
print(f"handshakes: {opened} with the pool, {len(arrivals)} without")
```

```java
import java.util.*;

public class Main {
    static final int HANDSHAKE = 30, QUERY = 50, MAX_SIZE = 2, MAX_IDLE = 1000;

    public static void main(String[] args) {
        // name -> time at which the connection is free again; a TreeMap has a fixed order
        Map<String, Integer> pool = new TreeMap<>();
        int opened = 0, number = 0;
        int[] arrivals = {0, 10, 20, 100, 2000};

        for (int now : arrivals) {
            number++;
            for (var it = pool.entrySet().iterator(); it.hasNext(); ) {
                var e = it.next();
                if (now - e.getValue() <= MAX_IDLE) continue;
                System.out.println(now + " ms: closes " + e.getKey() + ", idle too long");
                it.remove();                     // a firewall may have forgotten it already
            }
            String name = pool.isEmpty() ? null      // the one that is free first
                : Collections.min(pool.entrySet(), Map.Entry.comparingByValue()).getKey();
            int start;
            String how;
            if (name != null && pool.get(name) <= now) {
                start = now;
                how = "reuses " + name;
            } else if (pool.size() < MAX_SIZE) {
                name = "c" + ++opened;
                start = now + HANDSHAKE;
                how = "opens " + name;
            } else {
                start = pool.get(name);
                how = "waits " + (start - now) + " ms for " + name;
            }
            pool.put(name, start + QUERY);
            System.out.println(now + " ms: request " + number + " " + how
                + ", done at " + pool.get(name));
        }
        System.out.println("handshakes: " + opened + " with the pool, "
            + arrivals.length + " without");
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <map>
#include <string>
#include <vector>

int main() {
    const int HANDSHAKE = 30, QUERY = 50, MAX_IDLE = 1000;
    const size_t MAX_SIZE = 2;
    std::map<std::string, int> pool;    // name -> time at which the connection is free again
    int opened = 0, number = 0;
    const std::vector<int> arrivals{0, 10, 20, 100, 2000};

    for (int now : arrivals) {
        number++;
        std::erase_if(pool, [&](const auto& c) {
            if (now - c.second <= MAX_IDLE) return false;
            std::cout << now << " ms: closes " << c.first << ", idle too long\n";
            return true;                 // a firewall may have forgotten it already
        });
        auto first = std::min_element(pool.begin(), pool.end(),    // the one that is free first
            [](const auto& a, const auto& b) { return a.second < b.second; });
        std::string name, how;
        int start;
        if (first != pool.end() && first->second <= now) {
            name = first->first;
            start = now;
            how = "reuses " + name;
        } else if (pool.size() < MAX_SIZE) {
            name = "c" + std::to_string(++opened);
            start = now + HANDSHAKE;
            how = "opens " + name;
        } else {
            name = first->first;
            start = first->second;
            how = "waits " + std::to_string(start - now) + " ms for " + name;
        }
        pool[name] = start + QUERY;
        std::cout << now << " ms: request " << number << " " << how
                  << ", done at " << pool[name] << "\n";
    }
    std::cout << "handshakes: " << opened << " with the pool, "
              << arrivals.size() << " without\n";
}
```

```go
package main

import "fmt"

const handshake, query, maxSize, maxIdle = 30, 50, 2, 1000

type conn struct {
	name string
	free int // time at which the connection is free again
}

func main() {
	var pool []*conn
	opened := 0
	arrivals := []int{0, 10, 20, 100, 2000}

	for i, now := range arrivals {
		var kept []*conn
		var first *conn // the one that is free first
		for _, c := range pool {
			if now-c.free > maxIdle { // a firewall may have forgotten it already
				fmt.Printf("%d ms: closes %s, idle too long\n", now, c.name)
				continue
			}
			kept = append(kept, c)
			if first == nil || c.free < first.free {
				first = c
			}
		}
		pool = kept
		start, how := now, ""
		if first != nil && first.free <= now {
			how = "reuses " + first.name
		} else if len(pool) < maxSize {
			opened++
			first = &conn{name: fmt.Sprintf("c%d", opened)}
			pool = append(pool, first)
			start = now + handshake
			how = "opens " + first.name
		} else {
			start = first.free
			how = fmt.Sprintf("waits %d ms for %s", start-now, first.name)
		}
		first.free = start + query
		fmt.Printf("%d ms: request %d %s, done at %d\n", now, i+1, how, first.free)
	}
	fmt.Printf("handshakes: %d with the pool, %d without\n", opened, len(arrivals))
}
```

```js
const HANDSHAKE = 30, QUERY = 50, MAX_SIZE = 2, MAX_IDLE = 1000;
let pool = [];            // { name, free }: free = time at which it can be used again
let opened = 0;
const arrivals = [0, 10, 20, 100, 2000];

arrivals.forEach((now, i) => {
  pool = pool.filter(c => {
    if (now - c.free <= MAX_IDLE) return true;
    console.log(`${now} ms: closes ${c.name}, idle too long`);
    return false;         // a firewall may have forgotten it already
  });
  let conn = pool.toSorted((a, b) => a.free - b.free)[0];  // the one that is free first
  let start = now, how;
  if (conn && conn.free <= now) {
    how = `reuses ${conn.name}`;
  } else if (pool.length < MAX_SIZE) {
    conn = { name: `c${++opened}`, free: 0 };
    pool.push(conn);
    start = now + HANDSHAKE;
    how = `opens ${conn.name}`;
  } else {
    start = conn.free;
    how = `waits ${start - now} ms for ${conn.name}`;
  }
  conn.free = start + QUERY;
  console.log(`${now} ms: request ${i + 1} ${how}, done at ${conn.free}`);
});
console.log(`handshakes: ${opened} with the pool, ${arrivals.length} without`);
```

```output
0 ms: request 1 opens c1, done at 80
10 ms: request 2 opens c2, done at 90
20 ms: request 3 waits 60 ms for c1, done at 130
100 ms: request 4 reuses c2, done at 150
2000 ms: closes c1, idle too long
2000 ms: closes c2, idle too long
2000 ms: request 5 opens c3, done at 2080
handshakes: 3 with the pool, 5 without
```

Request 3 is an honest detail: with its own connection it would finish at 100 ms, not at 130. A pool that is too small costs time.

**What differs between the languages.** In real projects you use a library, and the defaults differ. HikariCP for Java allows 10 connections and waits up to 30 seconds. SQLAlchemy for Python keeps 5, opens up to 10 more under load, and also waits 30 seconds. `pg` for Node allows 10, but waits **without a limit**. Go's `database/sql` has **no** maximum and keeps only 2 idle ones, so set both. Go's HTTP client also keeps 2 idle connections for each host. To reuse one, always close the response body. Before Go 1.27 you must also read it to the end.

## What goes wrong
- **A leak.** An error path does not return the connection. After some hours the pool is empty and every request times out, while the database is idle. Use `with`, try-with-resources or `defer`.
- **The first request after a quiet time fails.** A firewall forgot the silent connection. Set the maximum idle time below the shortest limit on the path.
- **The connection is held during other work.** Code borrows a connection, then calls a slow web service. The hold time grows from 5 ms to 500 ms, and you need 100 times more connections. Borrow late, return early.
- **The pool is made larger because requests wait.** The database has a fixed number of cores and disks. More queries at once make each one slower. Find the slow query first.

## One level deeper
**A pool can deadlock with itself.** A request holds one connection and asks for a second one, for example to write a log entry in its own transaction. If 10 requests do this at the same moment with a pool of 10, each holds one and waits for one. Nobody can continue. It is a normal [[deadlock]]. Use one connection for each request, or make the pool larger than `requests x (connections each - 1)`.

**Connections carry state.** A borrower may leave an open transaction, a changed time zone or a temporary table. The next borrower inherits it. Good pools roll back and reset some settings on return, but not everything.

**A race that no timeout removes fully.** The server closes an idle connection at the same moment as the client sends a request on it. The client gets a reset and does not know if the request ran. Keep the client's idle time shorter than the server's, and repeat only requests that are safe to repeat. See [[idempotency]].

**Many instances.** With 200 instances, even 5 connections each are 1,000. Then a second pool stands before the database, for example PgBouncer. In transaction mode it lends a server connection only for one transaction, so thousands of clients share a few dozen. The price: settings of a session do not survive between transactions.

**The best number to watch** is the time a request waits for a connection. The database cannot see it. A slow page with fast queries in the database log often means a full pool.

## Check yourself
? What does a pool save, and what does it protect?
! It saves the handshakes and the login for each request. It protects the database, because no more than the maximum number of queries can run at once.

? 500 requests per second each hold a connection for 20 ms. How many connections do you need?
! 500 x 0.020 = 10 on average. Traffic is uneven, so start with about 15 to 20, test, and multiply by the number of instances.

? The page is slow, the database shows only fast queries and low load. Where do you look?
! At the wait time of the pool. Requests may stand in line, because connections leak or are held during other work, such as a call to another service.

? A service works for months. Then traffic doubles for a minute, and all requests hang forever, although the database is idle. Each request uses two connections. What happened?
! A pool deadlock. All connections were given out as "the first one", and every request waits for its second. Use one connection for each request, and set a time limit for the wait.
