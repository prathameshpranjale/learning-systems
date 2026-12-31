short: Service discovery answers one question: at which addresses do healthy copies of this service run right now? Callers use a name, and the list behind the name changes by itself.
lessons: microservices/5, distributed-systems/13, dns/3, dns/13
---
## In plain words
You want a taxi. You do not keep the phone numbers of fifty drivers, because drivers start and stop work all day. You call the taxi office. Every driver on duty tells the office "I am here" every few minutes. If a driver is silent for too long, the office stops sending customers to him.

**Service discovery** is this office for programs. Each running copy of a service, called an **instance**, appears in a list under the name of the service. A caller asks for the name and gets the addresses of the copies that seem to be alive.

## Why it exists
With three servers that never move, you write their addresses into a configuration file. For a small system this still works.

In a container platform it fails. Every release creates new containers with new IP addresses. [[autoscaling|Autoscaling]] adds ten copies in the evening and removes them at night. A crashed copy appears again on another machine. An address in a file is wrong after hours or minutes.

Plain DNS helps only partly. A [[dns-resolution|DNS lookup]] turns a name into addresses, which is the right idea. But answers are cached for a time, someone must remove dead addresses from the zone, and many programs look a name up once and never again.

## How it works
The heart is a **service registry**: a small database of the form name → addresses.

```graph
node Orders 0 1
node Registry 1 0 store
node Stock A 2 0
node Stock B 2 1
Stock A -> Registry: heartbeat
Stock B -> Registry: heartbeat
Orders -> Registry: where is stock?
Orders -> Stock B: request
```

1. **Register.** A new instance adds its address. It does this itself, or the platform does it.
2. **Renew.** The entry is a **lease**: it is valid for a limited time. A heartbeat extends it.
3. **Expire.** No heartbeat, no renewal. The registry removes the entry. Other systems use an active [[health-check|health check]] here.
4. **Look up.** The caller gets the list. It keeps a copy in memory and refreshes it regularly, or the registry pushes changes.
5. **Choose** one address from the list, for example in turn.
6. **Leave.** An instance that stops cleanly removes its entry first. Nobody has to wait for the lease.

### Who chooses the instance?
| | Client side | Server side |
|---|---|---|
| How | A library in the caller has the list and chooses | The caller uses one fixed address. A [[load-balancer]] behind it has the list |
| Examples | Eureka with Spring Cloud LoadBalancer, gRPC with DNS | Kubernetes Service, AWS load balancers |
| Price | A library for each language | One more part on the path |

A **service mesh** stands between the two: a proxy next to each program, or one per machine, does the client-side work, and the program knows nothing about it.

## Worked example
A registry has these settings: heartbeat every 10 s, lease 30 s, a cleaning job every 15 s, and callers refresh their list every 20 s. An instance crashes right after its heartbeat at second 0. In the worst case the waiting times add up:

| Step | Takes at most | Second |
|---|---|---|
| The lease ends | 30 s | 30 |
| The next cleaning removes the entry | 15 s | 45 |
| The caller fetches the new list | 20 s | **65** |

There are 3 instances and 60 requests per second, so the dead one gets 20 per second. That gives up to 65 × 20 = **1,300** failed tries. If the caller tries another instance after a failure, users see no error, only a small delay.

Now a clean stop. The instance removes itself at second 0. Only the last step remains, so callers may still arrive for **20 s**. The instance must go on serving during this time. This is a part of [[graceful-shutdown|graceful shutdown]].

## In code
This is a simulation with a clock that counts in ticks. A lease lasts 3 ticks, and the caller refreshes its list every 4 ticks. Instance B crashes at tick 5, C starts at tick 7, and the registry itself is down from tick 12.

```python
LEASE, REFRESH = 3, 4
registry = {}                                    # instance -> tick at which the lease ends

def alive(name, t):
    return {"A": True, "B": t < 5, "C": t >= 7}[name]

cached, failed_tries, failed_calls = [], 0, 0
for t in range(1, 15):
    registry_up = t < 12
    if registry_up:
        for name in "ABC":
            if alive(name, t):
                registry[name] = t + LEASE       # the heartbeat extends the lease
    if t % REFRESH == 1:
        if registry_up:
            cached = sorted(n for n, end in registry.items() if end > t)
        else:
            print(f"t{t} registry down, keep the old list")   # old is better than empty

    line, ok = f"t{t} list {' '.join(cached)}:", False
    for i in range(len(cached)):                 # after a failure try the next instance
        name = cached[(t + i) % len(cached)]
        ok = alive(name, t)
        line += f" {name} {'ok' if ok else 'dead'}"
        if ok:
            break
        failed_tries += 1
    failed_calls += not ok
    print(line)
print(f"failed tries {failed_tries}, failed calls {failed_calls}")
```

```java
import java.util.*;

public class Main {
    static final int LEASE = 3, REFRESH = 4;

    static boolean alive(String name, int t) {
        return switch (name) {
            case "A" -> true;
            case "B" -> t < 5;
            default -> t >= 7;
        };
    }

    public static void main(String[] args) {
        var registry = new TreeMap<String, Integer>(); // instance -> tick at which the lease ends
        List<String> cached = List.of();
        int failedTries = 0, failedCalls = 0;
        for (int t = 1; t < 15; t++) {
            boolean registryUp = t < 12;
            if (registryUp)
                for (String name : List.of("A", "B", "C"))
                    if (alive(name, t)) registry.put(name, t + LEASE); // the heartbeat
            if (t % REFRESH == 1) {
                final int now = t;                     // a lambda may not use a changing variable
                if (registryUp)
                    cached = registry.entrySet().stream().filter(e -> e.getValue() > now)
                        .map(Map.Entry::getKey).toList();
                else System.out.println("t" + t + " registry down, keep the old list");
            }

            var line = new StringBuilder("t" + t + " list " + String.join(" ", cached) + ":");
            boolean ok = false;
            for (int i = 0; i < cached.size() && !ok; i++) { // after a failure try the next one
                String name = cached.get((t + i) % cached.size());
                ok = alive(name, t);
                line.append(" ").append(name).append(ok ? " ok" : " dead");
                if (!ok) failedTries++;
            }
            if (!ok) failedCalls++;
            System.out.println(line);
        }
        System.out.println("failed tries " + failedTries + ", failed calls " + failedCalls);
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <string>
#include <vector>

constexpr int lease = 3, refresh = 4;

bool alive(char name, int t) {
    if (name == 'B') return t < 5;
    if (name == 'C') return t >= 7;
    return true;
}

int main() {
    std::map<char, int> registry;                // instance -> tick at which the lease ends
    std::vector<char> cached;
    int failed_tries = 0, failed_calls = 0;
    for (int t = 1; t < 15; t++) {
        const bool registry_up = t < 12;
        if (registry_up)
            for (char name : {'A', 'B', 'C'})
                if (alive(name, t)) registry[name] = t + lease;   // the heartbeat
        if (t % refresh == 1) {
            if (registry_up) {
                cached.clear();
                for (auto [name, end] : registry)
                    if (end > t) cached.push_back(name);
            } else {                             // an old list is better than an empty one
                std::cout << "t" << t << " registry down, keep the old list\n";
            }
        }

        std::cout << "t" << t << " list";
        for (char name : cached) std::cout << " " << name;
        std::cout << ":";
        bool ok = false;
        for (size_t i = 0; i < cached.size() && !ok; i++) {       // after a failure try the next
            const char name = cached[(static_cast<size_t>(t) + i) % cached.size()];
            ok = alive(name, t);
            std::cout << " " << name << (ok ? " ok" : " dead");
            failed_tries += !ok;
        }
        failed_calls += !ok;
        std::cout << "\n";
    }
    std::cout << "failed tries " << failed_tries << ", failed calls " << failed_calls << "\n";
}
```

```go
package main

import (
	"fmt"
	"strings"
)

const lease, refresh = 3, 4

func alive(name string, t int) bool {
	return name == "A" || (name == "B" && t < 5) || (name == "C" && t >= 7)
}

func main() {
	names := []string{"A", "B", "C"}
	registry := map[string]int{} // instance -> tick at which the lease ends
	var cached []string
	failedTries, failedCalls := 0, 0
	for t := 1; t < 15; t++ {
		registryUp := t < 12
		for _, name := range names {
			if registryUp && alive(name, t) {
				registry[name] = t + lease // the heartbeat extends the lease
			}
		}
		if t%refresh == 1 && registryUp {
			cached = nil
			for _, name := range names { // not over the map: its order is random
				if registry[name] > t {
					cached = append(cached, name)
				}
			}
		} else if t%refresh == 1 {
			fmt.Printf("t%d registry down, keep the old list\n", t)
		}

		fmt.Printf("t%d list %s:", t, strings.Join(cached, " "))
		ok := false
		for i := 0; i < len(cached) && !ok; i++ { // after a failure try the next instance
			name := cached[(t+i)%len(cached)]
			if ok = alive(name, t); ok {
				fmt.Print(" ", name, " ok")
			} else {
				fmt.Print(" ", name, " dead")
				failedTries++
			}
		}
		if !ok {
			failedCalls++
		}
		fmt.Println()
	}
	fmt.Printf("failed tries %d, failed calls %d\n", failedTries, failedCalls)
}
```

```js
const LEASE = 3, REFRESH = 4;
const alive = { A: () => true, B: t => t < 5, C: t => t >= 7 };
const registry = new Map();                      // instance -> tick at which the lease ends

let cached = [], failedTries = 0, failedCalls = 0;
for (let t = 1; t < 15; t++) {
  const registryUp = t < 12;
  if (registryUp) {
    for (const name of 'ABC') {
      if (alive[name](t)) registry.set(name, t + LEASE); // the heartbeat extends the lease
    }
  }
  if (t % REFRESH === 1) {
    if (registryUp) cached = [...registry].filter(([, end]) => end > t).map(([n]) => n).sort();
    else console.log(`t${t} registry down, keep the old list`); // old is better than empty
  }

  let line = `t${t} list ${cached.join(' ')}:`, ok = false;
  for (let i = 0; i < cached.length && !ok; i++) { // after a failure try the next instance
    const name = cached[(t + i) % cached.length];
    ok = alive[name](t);
    line += ` ${name} ${ok ? 'ok' : 'dead'}`;
    if (!ok) failedTries++;
  }
  if (!ok) failedCalls++;
  console.log(line);
}
console.log(`failed tries ${failedTries}, failed calls ${failedCalls}`);
```

```output
t1 list A B: B ok
t2 list A B: A ok
t3 list A B: B ok
t4 list A B: A ok
t5 list A B: B dead A ok
t6 list A B: A ok
t7 list A B: B dead A ok
t8 list A B: A ok
t9 list A C: C ok
t10 list A C: A ok
t11 list A C: C ok
t12 list A C: A ok
t13 registry down, keep the old list
t13 list A C: C ok
t14 list A C: A ok
failed tries 2, failed calls 0
```

B is dead from tick 5, but it leaves the caller's list only at tick 9. The refresh at tick 5 came too early, because the lease of B ended at tick 7. C works from tick 7 and also gets its first request at tick 9.

**What differs between the languages.** The order of the list must be stable, or taking turns does not work well. `TreeMap` and `std::map` are sorted, the Python and JavaScript versions sort the names, and Go goes over a fixed slice because the order of a Go map is random. In a real client, a background task replaces the whole list at once, so that a request never sees half of it. For this use an atomic reference in Java, C++ and Go.

## What goes wrong
- **Discovery without retry.** The list is always a little old, so some calls go to dead instances. Use a short connect [[timeout|timeout]] and one more try on another instance. Repeat only calls that are safe to repeat.
- **The empty list.** The registry has a problem and returns nothing. The client believes it and stops all calls. Keep the last good list when the new one is suddenly empty.
- **The address is looked up once.** A program resolves the name at start and keeps the IP address, or one connection, for days. New instances get no traffic. Limit the lifetime of pooled connections.
- **The wrong address is registered.** In a container, a program may register its inner address, such as `172.17.0.3`, which other machines cannot reach. Every call times out.

| Choose | When |
|---|---|
| A fixed list in a file | A few servers that seldom change |
| The Service of the platform | You run on Kubernetes. This is the normal case |
| A registry such as Consul or Eureka | Virtual machines, or a mix of platforms |

## One level deeper
**Kubernetes in detail.** You do not register anything. A controller watches the Pods, and it writes their addresses into **EndpointSlice** objects, each with a mark that says if the Pod is ready. Normally only ready Pods get traffic. The name `stock` resolves to one virtual IP address that belongs to no machine. Rules in the kernel of each node, usually written by kube-proxy, replace it by the address of a Pod when a connection is opened. So the DNS answer can stay the same for months while the Pods change. With a **headless** Service, DNS returns the Pod addresses themselves, and the client chooses.

**Eureka is slower than its settings suggest.** The lease is 90 seconds by default. But a comment in its source code admits a mistake: a heartbeat stores the time *plus* 90 seconds, and the expiry check adds 90 seconds again. So an entry really expires after 180 seconds. The cleaning job runs every 60 seconds, the server caches answers for 30, and clients fetch every 30. In the worst case that adds up to 180 + 60 + 30 + 30 = 300 seconds. Spring Cloud LoadBalancer keeps its own copy for another 35. A clean stop avoids most of it.

**Available or consistent?** Consul and etcd store their data with [[raft|Raft]]. In a network split, the smaller side cannot change the list. Eureka servers copy entries to each other without agreement, so each side continues with data that may be old. For discovery, old data is often acceptable, because the caller notices a dead address anyway. The subtle point: the registry only gives *hints*. The connection attempt is the real test.

**Many silent instances at once.** If 80% of all heartbeats stop in one minute, the network is a more likely cause than 80% dead programs. Eureka stops removing entries when fewer than 85% of the expected heartbeats arrive. This is called self-preservation. In a small test system, one crashed instance can be enough to trigger it, and then its entry stays.

## Check yourself
? Why is a list of IP addresses in a configuration file not enough in a container platform?
! Instances start, stop and move all the time, and each new one usually gets a new address. The file would be wrong after the next release or scaling step.

? What is the difference between client-side and server-side discovery?
! On the client side, the caller gets the whole list and chooses an instance. On the server side, the caller knows one stable address, and a balancer or kernel rules behind it choose.

? Heartbeats arrive every 5 s, the lease is 15 s, there is no cleaning delay, and callers refresh every 10 s. How long can a crashed instance get requests?
! Up to 15 + 10 = 25 seconds, if it crashed right after a heartbeat and the caller refreshed just before the lease ended.

? During every release, callers get "connection refused" for some seconds, although new instances are ready. What is missing?
! The old instances stop at once, while callers still have them in their lists. An old instance should leave the registry first, serve for at least one refresh interval, and stop then.
