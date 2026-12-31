short: A load balancer stands in front of several equal servers and gives each connection or request to one of them. It spreads the work and leaves out servers that are ill.
lessons: distributed-systems/13, networks/3, networks/13, system-design/4
---
## In plain words
In a supermarket with six open checkouts, a helper stands at the start of one common queue. The helper sends each customer to a checkout with little work. When a checkout closes, the helper sends nobody there. The customers do not need to know which checkouts exist.

A **load balancer** is this helper for a service. Clients know one address. Behind it stand several servers that can all do the same work. For each new connection or request, the balancer picks one server that is healthy.

## Why it exists
One server has two limits. It can do only so much work per second, and it can fail. A second server helps with both, but only if somebody decides who goes where.

You could put both addresses into DNS. Many sites did this first. But clients and resolvers keep old answers, so a dead server still gets traffic for minutes. DNS also does not know how busy a server is. And one stored answer may serve a whole company, so thousands of users go to the same server.

A balancer in the path sees each connection. It can react within seconds, and you can add, remove or restart servers while the service runs.

## How it works
### Two kinds
| | Layer 4 | Layer 7 |
|---|---|---|
| Decides once per | [[tcp-connection]] | [[http-request]] |
| Can see | Addresses and ports | Path, headers, cookies |
| TLS | Usually passes through | Usually ends here |
| Can also | Carry any TCP protocol | Retry, route by path, add headers |
| Examples | Linux IPVS, AWS NLB | nginx, HAProxy, Envoy, AWS ALB |

A layer 7 balancer is a [[reverse-proxy]]: it reads the request and opens its own connection to the server.

### One decision
```graph
node Client 0 1 user
node Balancer 1 1
node Server 1 2 0
node Server 2 2 1
node Server 3 (ill) 2 2
Client -> Balancer: one address
Balancer -> Server 1: 4 open
Balancer -> Server 2: 2 open, chosen
Balancer --> Server 3 (ill): only checks
```

1. Take the list of servers. It comes from a configuration file or from [[service-discovery]].
2. Remove those that failed their [[health-check]].
3. Choose one with the algorithm.
4. Forward, and count the request as open until the answer is complete.

### The usual algorithms
- **Round robin**: one after the other. It needs no knowledge. It is good when all requests cost about the same.
- **Least connections**: the server with the fewest open connections (layer 4) or open requests (layer 7). A slow server keeps its requests longer, so it gets fewer new ones.
- **Two random choices**: pick two servers at random and take the less busy one. It is almost as good and avoids that many balancers run to the same "best" server.
- **Hash of a key**: the same user or key always goes to the same server. This is good for local caches. [[consistent-hashing]] keeps most keys in place when the list changes.

## Worked example
Four servers handle 1,500 requests per second, so each one gets 375. Each can do at most 500. The balancer checks every 5 seconds, waits 2 seconds for an answer, and removes a server after 2 failed checks.

One server freezes right after a good check:

```timeline
unit s
Frozen server: 0-12! still gets 375 requests per second
Checks: 5-7 first one fails; 10-12 second one fails
Other three: 0-12 375 each; 12-20 500 each
```

- It is removed after **12 seconds** in the worst case.
- Until then, 12 × 375 = **4,500 requests** go to a server that does not answer.
- After that, 1,500 / 3 = 500 per server. This is **100%** of the limit. Queues grow, and the next server may fail too.

With five servers, each gets 300 before the failure and 375 after it, which is 75%. Plan the number of servers so that the rest can carry the load.

## In code
This is a simulation with a clock that counts in ticks. One request arrives in each tick. Every third one is slow. The last part sends two connections with six requests each, once with a choice per connection and once per request.

```python
SLOW, FAST = 9, 2

def run(title, choose, broken=None):
    open_until = [[], [], []]              # for each server: when its open requests end
    total, peak = [0] * 3, [0] * 3
    for now in range(12):
        for s in range(3):
            open_until[s] = [end for end in open_until[s] if end > now]
        s = choose(now, [len(o) for o in open_until])
        work = SLOW if now % 3 == 0 else FAST
        if s == broken:
            work = 0                       # it fails at once, so it always looks idle
        open_until[s].append(now + work)
        total[s] += 1
        if work > 0:
            peak[s] = max(peak[s], len(open_until[s]))
    print(f"{title}: requests {total[0]} {total[1]} {total[2]},"
          f" most open {peak[0]} {peak[1]} {peak[2]}")

def round_robin(n, _):
    return n % 3

def least_open(_, load):
    return load.index(min(load))           # equal: the first one wins

run("round robin", round_robin)
run("least connections", least_open)
run("round robin, server 3 broken", round_robin, broken=2)
run("least connections, server 3 broken", least_open, broken=2)

per_connection, per_request = [0] * 3, [0] * 3
for connection in range(2):
    for request in range(6):
        per_connection[connection % 3] += 1
        per_request[(connection * 6 + request) % 3] += 1
print("choice per connection:", *per_connection)
print("choice per request:", *per_request)
```

```java
import java.util.*;

public class Main {
    static final int SLOW = 9, FAST = 2;
    interface Chooser { int choose(int n, int[] load); }

    static void run(String title, Chooser c, int broken) {
        List<List<Integer>> openUntil = List.of(   // for each server: when its open requests end
            new ArrayList<>(), new ArrayList<>(), new ArrayList<>());
        int[] total = new int[3], peak = new int[3];
        for (int now = 0; now < 12; now++) {
            final int t = now;
            for (var o : openUntil) o.removeIf(end -> end <= t);
            int s = c.choose(now, openUntil.stream().mapToInt(List::size).toArray());
            int work = now % 3 == 0 ? SLOW : FAST;
            if (s == broken) work = 0;     // it fails at once, so it always looks idle
            openUntil.get(s).add(now + work);
            total[s]++;
            if (work > 0) peak[s] = Math.max(peak[s], openUntil.get(s).size());
        }
        System.out.println(title + ": requests " + text(total) + ", most open " + text(peak));
    }
    static String text(int[] a) { return a[0] + " " + a[1] + " " + a[2]; }

    static int leastOpen(int n, int[] load) {
        int best = 0;                      // equal: the first one wins
        for (int s = 1; s < 3; s++) if (load[s] < load[best]) best = s;
        return best;
    }
    public static void main(String[] args) {
        Chooser roundRobin = (n, load) -> n % 3;
        run("round robin", roundRobin, -1);
        run("least connections", Main::leastOpen, -1);
        run("round robin, server 3 broken", roundRobin, 2);
        run("least connections, server 3 broken", Main::leastOpen, 2);

        int[] perConnection = new int[3], perRequest = new int[3];
        for (int connection = 0; connection < 2; connection++)
            for (int request = 0; request < 6; request++) {
                perConnection[connection % 3]++;
                perRequest[(connection * 6 + request) % 3]++;
            }
        System.out.println("choice per connection: " + text(perConnection));
        System.out.println("choice per request: " + text(perRequest));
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

using Three = std::array<int, 3>;
using Chooser = std::function<int(int, const Three&)>;
constexpr int SLOW = 9, FAST = 2;

std::ostream& operator<<(std::ostream& out, const Three& a) {
    return out << a[0] << " " << a[1] << " " << a[2];
}

void run(const std::string& title, const Chooser& choose, int broken = -1) {
    std::array<std::vector<int>, 3> open_until;   // for each server: when its open requests end
    Three total{}, peak{};
    for (int now = 0; now < 12; now++) {
        Three load{};
        for (int s = 0; s < 3; s++) {
            std::erase_if(open_until[s], [&](int end) { return end <= now; });
            load[s] = int(open_until[s].size());
        }
        int s = choose(now, load);
        int work = now % 3 == 0 ? SLOW : FAST;
        if (s == broken) work = 0;         // it fails at once, so it always looks idle
        open_until[s].push_back(now + work);
        total[s]++;
        if (work > 0) peak[s] = std::max(peak[s], int(open_until[s].size()));
    }
    std::cout << title << ": requests " << total << ", most open " << peak << "\n";
}

int main() {
    Chooser round_robin = [](int n, const Three&) { return n % 3; };
    Chooser least_open = [](int, const Three& load) {   // equal: the first one wins
        return int(std::min_element(load.begin(), load.end()) - load.begin());
    };
    run("round robin", round_robin);
    run("least connections", least_open);
    run("round robin, server 3 broken", round_robin, 2);
    run("least connections, server 3 broken", least_open, 2);

    Three per_connection{}, per_request{};
    for (int connection = 0; connection < 2; connection++)
        for (int request = 0; request < 6; request++) {
            per_connection[connection % 3]++;
            per_request[(connection * 6 + request) % 3]++;
        }
    std::cout << "choice per connection: " << per_connection << "\n";
    std::cout << "choice per request: " << per_request << "\n";
}
```

```go
package main

import (
	"fmt"
	"slices"
)

const slow, fast = 9, 2

func run(title string, choose func(n int, load []int) int, broken int) {
	var openUntil [3][]int // for each server: when its open requests end
	var total, peak [3]int
	for now := range 12 {
		load := make([]int, 3)
		for s := range openUntil {
			done := func(end int) bool { return end <= now }
			openUntil[s] = slices.DeleteFunc(openUntil[s], done)
			load[s] = len(openUntil[s])
		}
		s, work := choose(now, load), fast
		if now%3 == 0 {
			work = slow
		}
		if s == broken {
			work = 0 // it fails at once, so it always looks idle
		}
		openUntil[s] = append(openUntil[s], now+work)
		total[s]++
		if work > 0 {
			peak[s] = max(peak[s], len(openUntil[s]))
		}
	}
	fmt.Printf("%s: requests %d %d %d, most open %d %d %d\n", title,
		total[0], total[1], total[2], peak[0], peak[1], peak[2])
}

func main() {
	roundRobin := func(n int, _ []int) int { return n % 3 }
	leastOpen := func(_ int, load []int) int { // equal: the first one wins
		return slices.Index(load, slices.Min(load))
	}
	run("round robin", roundRobin, -1)
	run("least connections", leastOpen, -1)
	run("round robin, server 3 broken", roundRobin, 2)
	run("least connections, server 3 broken", leastOpen, 2)

	var perConn, perReq [3]int
	for i := range 12 { // two connections with six requests each
		perConn[i/6%3]++
		perReq[i%3]++
	}
	fmt.Println("choice per connection:", perConn[0], perConn[1], perConn[2])
	fmt.Println("choice per request:", perReq[0], perReq[1], perReq[2])
}
```

```js
const SLOW = 9, FAST = 2;

function run(title, choose, broken = -1) {
  const openUntil = [[], [], []];          // for each server: when its open requests end
  const total = [0, 0, 0], peak = [0, 0, 0];
  for (let now = 0; now < 12; now++) {
    for (let s = 0; s < 3; s++) openUntil[s] = openUntil[s].filter(end => end > now);
    const s = choose(now, openUntil.map(o => o.length));
    let work = now % 3 === 0 ? SLOW : FAST;
    if (s === broken) work = 0;            // it fails at once, so it always looks idle
    openUntil[s].push(now + work);
    total[s]++;
    if (work > 0) peak[s] = Math.max(peak[s], openUntil[s].length);
  }
  console.log(`${title}: requests ${total.join(' ')}, most open ${peak.join(' ')}`);
}

const roundRobin = n => n % 3;
const leastOpen = (_, load) => load.indexOf(Math.min(...load)); // equal: the first one wins

run('round robin', roundRobin);
run('least connections', leastOpen);
run('round robin, server 3 broken', roundRobin, 2);
run('least connections, server 3 broken', leastOpen, 2);

const perConnection = [0, 0, 0], perRequest = [0, 0, 0];
for (let connection = 0; connection < 2; connection++) {
  for (let request = 0; request < 6; request++) {
    perConnection[connection % 3]++;
    perRequest[(connection * 6 + request) % 3]++;
  }
}
console.log('choice per connection:', ...perConnection);
console.log('choice per request:', ...perRequest);
```

```output
round robin: requests 4 4 4, most open 3 1 1
least connections: requests 5 4 3, most open 2 2 1
round robin, server 3 broken: requests 4 4 4, most open 3 1 0
least connections, server 3 broken: requests 2 2 8, most open 1 1 0
choice per connection: 6 6 0
choice per request: 4 4 4
```

Round robin gives all slow requests to server 1, because the pattern repeats. The broken server never has open work, so least connections gives it 8 of 12 requests and not 4.

**What differs between the languages.** The choice is a function that you pass in, and each language has its own form for it: an interface with one method in Java, `std::function` in C++, a plain function in the others. The simulation has one thread. In a real balancer many threads change the counters, so they must be atomic.

## What goes wrong
- **All traffic of a gRPC client lands on one server.** HTTP/2 puts many requests on one long connection, and a layer 4 balancer chooses only once. Use layer 7, balance in the client, or close connections after some minutes.
- **A broken server attracts work.** It answers each request with an error in 1 ms, so it always has the fewest open requests. Watch the error rate of each server, and remove one that is far above the others.
- **Users are logged out at random.** The session lives in the memory of one server. Store it in a shared place, so that servers are [[stateless]]. Sticky sessions hide the problem until that server restarts.
- **Every deployment causes some 502 errors.** The process ends while the balancer still sends requests to it. Report "not ready" first, wait, finish the open work, then stop. See [[graceful-shutdown]].
- **Rare 502 errors at quiet times.** The server closes an idle connection at the same moment as the balancer uses it. The idle timeout of the server must be longer. An AWS ALB waits 60 seconds by default, so set the server to 75, for example.

## One level deeper
**The balancer itself can fail.** Run at least two. They share one address with VRRP, or routers spread connections over several of them by a hash (ECMP). Otherwise you only moved the [[single-point-of-failure]].

**Connections must survive a change of the balancers.** When one layer 4 node disappears, its connections arrive at another node that knows nothing about them. Google's Maglev and similar systems compute the server from a hash of the addresses and ports. Every node gets the same result without shared memory.

**Direct server return.** Answers are often much larger than requests. Some layer 4 balancers forward only the incoming packets, and the server answers the client directly.

**Checks can be wrong too.** If all servers fail their check at the same moment, the cause is often the check or a shared database. Envoy then ignores the health status when less than 50% are healthy (the *panic threshold*), because an ill server is better than none.

**A new server is slow at first.** Its caches are empty, yet it has the fewest connections and gets a flood. A slow start raises its share over some seconds.

**Retries need care.** A balancer may repeat a request on another server only if the first try did no harm. nginx does not repeat a `POST` by default once it was sent. See [[idempotency]].

## Check yourself
? What is the main difference between layer 4 and layer 7 balancing?
! Layer 4 sees addresses and ports and chooses a server for each connection. Layer 7 reads the HTTP request and can choose for each request, by path or header, and it can retry.

? When is least connections better than round robin?
! When requests take very different times or servers have different speed. Open requests show how busy a server is. Round robin counts only how many it received.

? You add a third server behind a layer 4 balancer, but it stays idle for an hour. Why?
! The clients hold long connections that were opened before. The choice happens only at connect. New connections reach the new server, old ones stay. Limit the age of connections or balance per request.

? One of 20 servers has a wrong password for the database. Suddenly half of all requests fail, not 5%. Explain this.
! The server fails very quickly, so with least connections it always looks free and receives far more than its share. Count errors in the choice, or remove servers with many errors for some time.
