short: A CDN keeps copies of your content in many cities. Anycast and GeoDNS are two ways to lead each user to a near city: the first through internet routing, the second through the DNS answer.
lessons: dns/3, caching/3, networks/3, networks/15
---
## In plain words
A bakery in one city cannot serve warm bread to a whole country. So it opens small shops in many towns and fills their shelves with the most popular bread. That is a **CDN** (content delivery network): servers in many cities, called **edge servers**, that keep copies near the users.

How does a customer find the nearest shop? One way is one phone number for all shops, and the telephone network connects each caller to a near one. That is **anycast**. The other way is an operator who asks where you are and gives you the number of one shop. That is **GeoDNS**.

## Why it exists
Distance costs time, and no faster server can remove it. Light in a glass fibre covers about 200,000 km per second. From Frankfurt to Sydney it is about 16,500 km. There and back takes at least 165 ms. Opening a secure connection needs several such trips.

The second reason is load. If one site answers every request in the world, it needs all the capacity in one place, and one fault or one attack stops everything. With many small sites, a failure is only a detour.

## How it works
Keep the two questions separate. *What do the edge servers do?* They store copies. *How does the user reach one?* By anycast, by GeoDNS, or by both.

### The copy at the edge
```seq
User -> Edge server: GET /logo.png
note: Not in the cache: a miss
Edge server -> Origin: GET /logo.png
Origin --> Edge server: file, keep for 1 day
Edge server --> User: file
note: The next user of this city gets a hit. The origin sees nothing
```

The **origin** is your own server. It decides with headers such as `Cache-Control` how long a copy may live. See [[http-cache|HTTP caching]].

### Anycast: one address, many places
1. Every site announces the **same** IP prefix to its neighbour networks with BGP, the protocol of internet [[routing|routing]].
2. Each router sees several paths to this prefix and keeps the best one. It does not know that the paths end in different buildings.
3. So users in different networks arrive at different sites.
4. When a site stops its announcement, routers choose the next path. The address does not change.

```graph
node User in Berlin 0 0 user
node User in Tokyo 0 1 user
node Router EU 1 0
node Router Asia 1 1
node Site Frankfurt 2 0 store
node Site Singapore 2 1 store
User in Berlin -> Router EU: 192.0.2.1
Router EU -> Site Frankfurt: short path
User in Tokyo -> Router Asia: 192.0.2.1
Router Asia -> Site Singapore: short path
```

### GeoDNS: different answers
Here each site has its own address. The authoritative DNS server looks at who asks and returns the address of a near site. It sees the address of the **resolver**, not of the user, because [[dns-resolution|DNS resolution]] goes through a resolver. After a failure it returns another address, but old copies live until their [[dns-ttl|TTL]] ends.

| | Anycast | GeoDNS |
|---|---|---|
| Who chooses the site | Routers on the internet | Your DNS server |
| Addresses | One for all sites | One for each site |
| Reaction to a failure | Seconds to a few minutes | Detection time + TTL |
| Fine control ("5% to site B") | Hard | Easy |
| You need | Your own prefix and BGP, or a provider | Only a DNS service |

## Worked example
A user in Berlin loads a file. One round trip (RTT) to the origin in Virginia takes 100 ms, and one to the edge in Frankfurt takes 10 ms. A new connection needs one RTT for TCP, one for TLS 1.3 and one for the request itself.

| Case | Calculation | Time |
|---|---|---|
| No CDN | 3 × 100 | 300 ms |
| Hit at the edge | 3 × 10 | 30 ms |
| Miss at the edge | 3 × 10 + 1 × 100 | 130 ms |

Even the miss is faster. The user makes the handshakes with the near server, and the edge already has an open connection to the origin.

With a hit rate of 90%, the average is 0.9 × 30 + 0.1 × 130 = 40 ms. The origin load falls as well: of 10,000 requests per second only 1,000 arrive.

## In code
A simulation with three sites. `HOPS` stands for the length of the network path. Frankfurt (`fra`) fails at second 30. The user in Lagos has a resolver in the USA. Real routers use more rules than the path length, and real DNS servers need some time to notice a failure.

```python
SITES = ["fra", "sin", "iad"]
HOPS = {"berlin": [1, 4, 3], "lagos": [2, 4, 3], "tokyo": [4, 1, 2]}
RESOLVER = {"berlin": "eu", "lagos": "us", "tokyo": "asia"}
NEAR = {"eu": ["fra", "iad", "sin"], "us": ["iad", "fra", "sin"], "asia": ["sin", "iad", "fra"]}
TTL = 60

stored = set()       # sites that already have the file
dns_copy = {}        # user -> (site, end of the copy)

def up(site, now):
    return site != "fra" or now < 30

def anycast(user, now):      # the routers choose, for every request again
    paths = [(HOPS[user][i], s) for i, s in enumerate(SITES) if up(s, now)]
    site = min(paths)[1]
    result = "hit" if site in stored else "miss"
    stored.add(site)
    return f"{site} ({result})"

def geodns(user, now):       # the DNS server chooses, and the client keeps the answer
    site, end = dns_copy.get(user, ("", 0))
    if now >= end:
        site = next(s for s in NEAR[RESOLVER[user]] if up(s, now))
        dns_copy[user] = site, now + TTL
    return site if up(site, now) else site + " (no answer)"

for now in 0, 40, 70:
    print(f"t={now}")
    for user in HOPS:
        print(f"  {user}: anycast {anycast(user, now)}, geodns {geodns(user, now)}")
```

```java
import java.util.*;

public class Main {
    record User(String name, List<Integer> hops, List<String> nearResolver) {}
    record Copy(String site, int end) {}

    static final List<String> SITES = List.of("fra", "sin", "iad");
    static final List<User> USERS = List.of(      // Lagos uses a resolver in the USA
        new User("berlin", List.of(1, 4, 3), List.of("fra", "iad", "sin")),
        new User("lagos", List.of(2, 4, 3), List.of("iad", "fra", "sin")),
        new User("tokyo", List.of(4, 1, 2), List.of("sin", "iad", "fra")));
    static final int TTL = 60;

    static final Set<String> stored = new HashSet<>();           // sites that have the file
    static final Map<String, Copy> dnsCopy = new HashMap<>();

    static boolean up(String site, int now) { return !site.equals("fra") || now < 30; }

    static String anycast(User u, int now) {      // the routers choose, for every request again
        String site = SITES.stream().filter(s -> up(s, now))
            .min(Comparator.comparing(s -> u.hops().get(SITES.indexOf(s)))).orElseThrow();
        return site + (stored.add(site) ? " (miss)" : " (hit)");
    }

    static String geodns(User u, int now) {       // the DNS server chooses, the client keeps it
        Copy c = dnsCopy.get(u.name());
        if (c == null || now >= c.end()) {
            var alive = u.nearResolver().stream().filter(s -> up(s, now));
            c = new Copy(alive.findFirst().orElseThrow(), now + TTL);
            dnsCopy.put(u.name(), c);
        }
        return c.site() + (up(c.site(), now) ? "" : " (no answer)");
    }

    public static void main(String[] args) {
        for (int now : new int[]{0, 40, 70}) {
            System.out.println("t=" + now);
            for (User u : USERS)
                System.out.println("  " + u.name() + ": anycast " + anycast(u, now)
                    + ", geodns " + geodns(u, now));
        }
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <set>
#include <string>
#include <vector>
using Str = std::string;

struct User {
    Str name;
    std::map<Str, int> hops;
    std::vector<Str> near_resolver;               // sites, the nearest to the resolver first
};
const std::vector<User> USERS = {                 // Lagos uses a resolver in the USA
    {"berlin", {{"fra", 1}, {"sin", 4}, {"iad", 3}}, {"fra", "iad", "sin"}},
    {"lagos", {{"fra", 2}, {"sin", 4}, {"iad", 3}}, {"iad", "fra", "sin"}},
    {"tokyo", {{"fra", 4}, {"sin", 1}, {"iad", 2}}, {"sin", "iad", "fra"}}};
const int TTL = 60;

std::set<Str> stored;                             // sites that already have the file
struct Copy { Str site; int end = 0; };
std::map<Str, Copy> dns_copy;

bool up(const Str& site, int now) { return site != "fra" || now < 30; }

Str anycast(const User& u, int now) {             // the routers choose, for every request again
    Str best;
    for (auto& [site, hops] : u.hops)
        if (up(site, now) && (best.empty() || hops < u.hops.at(best))) best = site;
    bool is_new = stored.insert(best).second;
    return best + (is_new ? " (miss)" : " (hit)");
}

Str geodns(const User& u, int now) {              // the DNS server chooses, the client keeps it
    Copy& c = dns_copy[u.name];
    if (now >= c.end) {
        for (auto& s : u.near_resolver)
            if (up(s, now)) { c = {s, now + TTL}; break; }
    }
    return c.site + (up(c.site, now) ? "" : " (no answer)");
}

int main() {
    for (int now : {0, 40, 70}) {
        std::cout << "t=" << now << "\n";
        for (auto& u : USERS)
            std::cout << "  " << u.name << ": anycast " << anycast(u, now)
                      << ", geodns " << geodns(u, now) << "\n";
    }
}
```

```go
package main

import "fmt"

type user struct {
	name string
	hops map[string]int
	near []string // sites, the nearest to the resolver first
}
type dnsCopy struct {
	site string
	end  int
}

const ttl = 60
var sites = []string{"fra", "sin", "iad"}
var stored = map[string]bool{} // sites that already have the file
var copies = map[string]dnsCopy{}
func up(site string, now int) bool { return site != "fra" || now < 30 }

func anycast(u user, now int) string { // the routers choose, for every request again
	best := ""
	for _, s := range sites {
		if up(s, now) && (best == "" || u.hops[s] < u.hops[best]) {
			best = s
		}
	}
	result := map[bool]string{true: " (hit)", false: " (miss)"}[stored[best]]
	stored[best] = true
	return best + result
}
func geodns(u user, now int) string { // the DNS server chooses, the client keeps it
	for _, s := range u.near {
		if now >= copies[u.name].end && up(s, now) {
			copies[u.name] = dnsCopy{s, now + ttl}
		}
	}
	if site := copies[u.name].site; !up(site, now) {
		return site + " (no answer)"
	}
	return copies[u.name].site
}
func main() {
	users := []user{ // Lagos uses a resolver in the USA
		{"berlin", map[string]int{"fra": 1, "sin": 4, "iad": 3}, []string{"fra", "iad", "sin"}},
		{"lagos", map[string]int{"fra": 2, "sin": 4, "iad": 3}, []string{"iad", "fra", "sin"}},
		{"tokyo", map[string]int{"fra": 4, "sin": 1, "iad": 2}, []string{"sin", "iad", "fra"}},
	}
	for _, now := range []int{0, 40, 70} {
		fmt.Printf("t=%d\n", now)
		for _, u := range users {
			fmt.Printf("  %s: anycast %s, geodns %s\n", u.name, anycast(u, now), geodns(u, now))
		}
	}
}
```

```js
const SITES = ['fra', 'sin', 'iad'];
const USERS = [   // near: sites, the nearest to the resolver first. Lagos has one in the USA
  { name: 'berlin', hops: { fra: 1, sin: 4, iad: 3 }, near: ['fra', 'iad', 'sin'] },
  { name: 'lagos', hops: { fra: 2, sin: 4, iad: 3 }, near: ['iad', 'fra', 'sin'] },
  { name: 'tokyo', hops: { fra: 4, sin: 1, iad: 2 }, near: ['sin', 'iad', 'fra'] },
];
const TTL = 60;

const stored = new Set();      // sites that already have the file
const dnsCopy = new Map();     // user -> { site, end of the copy }

const up = (site, now) => site !== 'fra' || now < 30;

function anycast(user, now) {  // the routers choose, for every request again
  const paths = SITES.filter(s => up(s, now)).sort((a, b) => user.hops[a] - user.hops[b]);
  const result = stored.has(paths[0]) ? 'hit' : 'miss';
  stored.add(paths[0]);
  return `${paths[0]} (${result})`;
}

function geodns(user, now) {   // the DNS server chooses, and the client keeps the answer
  let copy = dnsCopy.get(user.name);
  if (!copy || now >= copy.end) {
    copy = { site: user.near.find(s => up(s, now)), end: now + TTL };
    dnsCopy.set(user.name, copy);
  }
  return copy.site + (up(copy.site, now) ? '' : ' (no answer)');
}

for (const now of [0, 40, 70]) {
  console.log(`t=${now}`);
  for (const u of USERS)
    console.log(`  ${u.name}: anycast ${anycast(u, now)}, geodns ${geodns(u, now)}`);
}
```

```output
t=0
  berlin: anycast fra (miss), geodns fra
  lagos: anycast fra (hit), geodns iad
  tokyo: anycast sin (miss), geodns sin
t=40
  berlin: anycast iad (miss), geodns fra (no answer)
  lagos: anycast iad (hit), geodns iad
  tokyo: anycast sin (hit), geodns sin
t=70
  berlin: anycast iad (hit), geodns iad
  lagos: anycast iad (hit), geodns iad
  tokyo: anycast sin (hit), geodns sin
```

Read the line for Berlin at second 40. Anycast has already moved, but the first request there is a miss. The GeoDNS user still holds the dead address and waits for the end of the TTL. Lagos shows the other weakness: GeoDNS sends the user to the USA, because the resolver is there.

**What differs between the languages.** Nothing in the client code knows about anycast. For every language it is a normal address. With GeoDNS the client matters: Java keeps an answer for 30 seconds by default, whatever the TTL says, so it can stay longer on a dead site.

## What goes wrong
- **"Nearest" is wrong.** BGP counts networks and follows contracts, not milliseconds. A user in one country may land on another continent. Measure from real users.
- **Private pages in the cache.** The account page of one user is stored and shown to another. Send `Cache-Control: private, no-store` for everything personal.
- **The origin is still open.** Attackers who know its address go around the CDN. Accept connections only from the CDN.
- **All sites leave together.** An automatic check withdraws a site that looks sick. If the check itself is wrong, every site disappears. In October 2021 the DNS sites of Facebook withdrew their routes when the internal network failed, and the names of the company stopped resolving. Always keep a minimum number of sites up.

| Choose | When |
|---|---|
| A CDN | Static files, or users far away from your origin |
| Anycast | DNS, short requests, attacks that must be spread |
| GeoDNS | A few regions, and you want to control the shares. For legal rules, check the user in the application |

## One level deeper
**TCP and anycast.** A TCP connection lives in one machine. If a route changes, the next packet can arrive at another site, which does not know the connection and answers with a reset. In practice, most connections end long before a route changes. Inside a site, a load balancer hashes the connection data, so that packets of one connection reach the same machine.

**Limits of BGP.** Most networks refuse IPv4 prefixes smaller than a `/24`. So the smallest unit that you can move is 256 addresses, not one server. To drain a site for maintenance, operators withdraw its announcement or make its path look longer.

**A better location for GeoDNS.** With **EDNS Client Subnet** (RFC 7871) the resolver adds a shortened address of the user, normally the first 24 bits. The answer fits better, but the resolver must store one copy for each network, and the DNS host learns more about the user.

**Mixed designs are normal.** The very good answer names the layers. The DNS servers use anycast. The web address is anycast or chosen by GeoDNS. The edge asks a second cache, the **shield**, before the origin, so that a miss in 300 cities does not become 300 requests. For the data behind it you still need a plan for [[multi-region|more than one region]].

## Check yourself
? What is the difference between a CDN and anycast?
! A CDN is a network of caches in many places. Anycast is a way to reach the nearest place through one shared IP address. A CDN can use anycast, GeoDNS or both, and anycast also works without a cache, for example for DNS servers.

? Why can anycast react faster to a dead site than GeoDNS?
! The address stays the same, and only routes change. With GeoDNS the user must get a new address, and old copies live until the TTL ends.

? A cache miss at the edge is still faster than no CDN. How is that possible?
! The TCP and TLS handshakes end at the near edge. Only one round trip goes to the far origin, over a connection that is already open.

? Users of one company in India are always sent to your London region. You use GeoDNS. What do you suspect?
! Their resolver is in London, for example through a company network. GeoDNS sees the resolver and not the user. EDNS Client Subnet helps if the resolver supports it. Otherwise use anycast, or let the application send users to the right region.
