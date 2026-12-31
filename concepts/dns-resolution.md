short: DNS resolution turns a name such as www.example.com into an IP address. A resolver follows hints from server to server, from the root down, and remembers what it learns.
lessons: dns/0, dns/16, dns/4, dns/7
---
## In plain words
You look for a colleague in a very large company. The front desk does not know her, but it knows where her division sits. The division does not know her desk, but it knows her team. The team knows the desk. Next time you go to the team directly, because you wrote the way down.

**DNS resolution** is this walk for names. A program asks a **recursive resolver** for the address of a name. The resolver asks one server after another, starting at the root of the name tree. Each server gives either the answer or the servers to ask next.

## Why it exists
Computers send each [[packet|packet]] to an IP address, but people and configuration files use names. Something must translate.

The first network solved this with one text file, `HOSTS.TXT`. One office edited it, and every machine copied it. This stopped working when the network grew: the file was always old, the copies cost too much traffic, and two people could want the same name.

DNS (1983) changed two things. The data is **split**: the owner of `example.com` edits only that part. The answers are **cached**: most questions never reach the owner. The price is that finding a name needs a search, and that copies can be old for some time.

## How it works
Three roles take part:

- The **stub resolver** is the small client in your operating system. It sends one question and waits.
- The **recursive resolver** does the search. Your provider or company runs one. Public ones are `1.1.1.1` and `8.8.8.8`.
- The **authoritative servers** hold the real data. Each one knows only its own part of the tree.

```graph
node Your program 0 1 user
node Resolver 1 1
node Root server 2 0 store
node .com server 2 1 store
node ns1.example.com 2 2 store
Your program -> Resolver: one question
Resolver -> Root server: 1
Resolver -> .com server: 2
Resolver -> ns1.example.com: 3
```

### The walk
1. The program calls `getaddrinfo`. The system checks its hosts file first. Then the stub sends the question to the resolver, normally in one UDP packet to port 53.
2. The resolver looks in its cache. If it has the address, it answers at once.
3. If not, it looks for the **closest zone that it already knows**. With an empty cache this is the root. The root addresses are built into the software.
4. It asks a server of that zone. The reply is a **referral** ("ask the `.com` servers, here they are") or the answer.
5. It stores the referral and repeats step 4, one level deeper each time, until an authoritative server gives the answer.
6. It stores the answer too, and sends it to the program.

The question from the program is **recursive**: "give me the final result". The questions from the resolver are **iterative**: "give me what you know". Root servers refuse to do the walk for others, and that keeps them simple and fast.

Step 3 is the reason why DNS is quick. The resolver does not start at the root each time. It starts at the deepest point that it remembers. How long it may remember is the subject of [[dns-ttl|TTL and DNS caching]].

## Worked example
Suppose these round trip times: program to resolver 5 ms, resolver to root 10 ms, to `.com` 20 ms, to `ns1.example.com` 80 ms.

| Lookup | Resolver already knows | Queries it sends | Total time |
|---|---|---|---|
| `www.example.com`, first time | only the root | root, `.com`, `ns1` | 5 + 10 + 20 + 80 = 115 ms |
| `www.example.com`, again | the address | none | 5 ms |
| `api.example.com` | the servers of `example.com` | `ns1` | 5 + 80 = 85 ms |
| `www.example.net` | only the root for `.net` | root, `.net`, its own server | a full walk again |

If 95 of 100 lookups are hits and 5 need the full walk, the average is (95 × 5 + 5 × 115) / 100 = 10.5 ms. But the unlucky five still wait 115 ms. The distance to your own name servers is the largest part of it, so large sites place name servers in many countries.

## In code
This is a simulation: a table plays the servers, and nothing goes over the network. The resolver code is the real idea, though. The same function `closest` serves both sides. A server uses it to choose the best referral, and the resolver uses it to choose where to start. Use only names that are in the tables: the program has no "does not exist" answer (NXDOMAIN), and an unknown name would loop for ever.

```python
SERVERS = {   # what each server knows: a name it can answer, or a zone it passes on
    "root": {"com": ("NS", "com-server"), "net": ("NS", "net-server")},
    "com-server": {"example.com": ("NS", "ns-com")},
    "net-server": {"example.net": ("NS", "ns-net")},
    "ns-com": {"www.example.com": ("A", "192.0.2.10"), "api.example.com": ("A", "192.0.2.20")},
    "ns-net": {"www.example.net": ("A", "192.0.2.30")},
}
zones = {".": "root"}   # the resolver is born with this one entry
answers = {}

def closest(name, table):
    while name not in table:             # cut the first label: www.example.com -> example.com
        name = name.partition(".")[2] or "."
    return name

def lookup(name):
    print("lookup", name)
    queries = 0
    if name not in answers:
        server = zones[closest(name, zones)]     # start as deep as the cache allows
        while True:
            queries += 1
            known = SERVERS[server]
            key = closest(name, known)
            kind, value = known[key]
            print(f"  {server} says {key} {kind} {value}")
            if kind == "A":
                answers[name] = value
                break
            zones[key] = server = value          # a referral: remember it and go on
    print(f"  = {answers[name]}, queries: {queries}")

for n in ["www.example.com", "www.example.com", "api.example.com", "www.example.net"]:
    lookup(n)
```

```java
import java.util.*;

public class Main {
    record Rec(String kind, String value) {}

    static final Map<String, Map<String, Rec>> SERVERS = Map.of(   // what each server knows
        "root", Map.of("com", new Rec("NS", "com-server"), "net", new Rec("NS", "net-server")),
        "com-server", Map.of("example.com", new Rec("NS", "ns-com")),
        "net-server", Map.of("example.net", new Rec("NS", "ns-net")),
        "ns-com", Map.of("www.example.com", new Rec("A", "192.0.2.10"),
                         "api.example.com", new Rec("A", "192.0.2.20")),
        "ns-net", Map.of("www.example.net", new Rec("A", "192.0.2.30")));
    static final Map<String, String> zones = new HashMap<>(Map.of(".", "root")); // known at birth
    static final Map<String, String> answers = new HashMap<>();

    static String closest(String name, Map<String, ?> table) {
        while (!table.containsKey(name)) {      // cut the first label
            int dot = name.indexOf('.');
            name = dot < 0 ? "." : name.substring(dot + 1);
        }
        return name;
    }

    static void lookup(String name) {
        System.out.println("lookup " + name);
        int queries = 0;
        String server = zones.get(closest(name, zones));   // start as deep as the cache allows
        while (!answers.containsKey(name)) {
            queries++;
            var known = SERVERS.get(server);
            String key = closest(name, known);
            Rec r = known.get(key);
            System.out.println("  " + server + " says " + key + " " + r.kind() + " " + r.value());
            if (r.kind().equals("A")) answers.put(name, r.value());
            else { zones.put(key, r.value()); server = r.value(); }   // a referral: remember it
        }
        System.out.println("  = " + answers.get(name) + ", queries: " + queries);
    }

    public static void main(String[] args) {
        for (String n : List.of("www.example.com", "www.example.com",
                                "api.example.com", "www.example.net")) lookup(n);
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <string>

struct Rec { std::string kind, value; };
using Table = std::map<std::string, Rec>;

const std::map<std::string, Table> SERVERS = {   // what each server knows
    {"root", {{"com", {"NS", "com-server"}}, {"net", {"NS", "net-server"}}}},
    {"com-server", {{"example.com", {"NS", "ns-com"}}}},
    {"net-server", {{"example.net", {"NS", "ns-net"}}}},
    {"ns-com", {{"www.example.com", {"A", "192.0.2.10"}},
                {"api.example.com", {"A", "192.0.2.20"}}}},
    {"ns-net", {{"www.example.net", {"A", "192.0.2.30"}}}}};
std::map<std::string, std::string> zones = {{".", "root"}};   // known at birth
std::map<std::string, std::string> answers;

template <class M>
std::string closest(std::string name, const M& table) {
    while (!table.contains(name)) {              // cut the first label
        auto dot = name.find('.');
        name = dot == std::string::npos ? "." : name.substr(dot + 1);
    }
    return name;
}

void lookup(const std::string& name) {
    std::cout << "lookup " << name << "\n";
    int queries = 0;
    std::string server = zones[closest(name, zones)];   // start as deep as the cache allows
    while (!answers.contains(name)) {
        queries++;
        const Table& known = SERVERS.at(server);
        std::string key = closest(name, known);
        const Rec& r = known.at(key);
        std::cout << "  " << server << " says " << key << " " << r.kind << " " << r.value << "\n";
        if (r.kind == "A") answers[name] = r.value;
        else zones[key] = server = r.value;             // a referral: remember it and go on
    }
    std::cout << "  = " << answers[name] << ", queries: " << queries << "\n";
}

int main() {
    for (auto n : {"www.example.com", "www.example.com", "api.example.com", "www.example.net"})
        lookup(n);
}
```

```go
package main

import (
	"fmt"
	"strings"
)

type rec struct{ kind, value string }

var servers = map[string]map[string]rec{ // what each server knows
	"root":       {"com": {"NS", "com-server"}, "net": {"NS", "net-server"}},
	"com-server": {"example.com": {"NS", "ns-com"}},
	"net-server": {"example.net": {"NS", "ns-net"}},
	"ns-com":     {"www.example.com": {"A", "192.0.2.10"}, "api.example.com": {"A", "192.0.2.20"}},
	"ns-net":     {"www.example.net": {"A", "192.0.2.30"}},
}
var zones, answers = map[string]string{".": "root"}, map[string]string{}

func closest[V any](name string, table map[string]V) string {
	for {
		if _, ok := table[name]; ok {
			return name
		}
		_, rest, found := strings.Cut(name, ".") // cut the first label
		if !found {
			rest = "."
		}
		name = rest
	}
}

func lookup(name string) {
	fmt.Println("lookup", name)
	queries := 0
	server := zones[closest(name, zones)] // start as deep as the cache allows
	for answers[name] == "" {
		queries++
		key := closest(name, servers[server])
		r := servers[server][key]
		fmt.Println(" ", server, "says", key, r.kind, r.value)
		if r.kind == "A" {
			answers[name] = r.value
		} else { // a referral: remember it and go on
			zones[key], server = r.value, r.value
		}
	}
	fmt.Printf("  = %s, queries: %d\n", answers[name], queries)
}

func main() {
	for _, n := range []string{"www.example.com", "www.example.com",
		"api.example.com", "www.example.net"} {
		lookup(n)
	}
}
```

```js
const SERVERS = {   // what each server knows: a name it can answer, or a zone it passes on
  'root': { 'com': ['NS', 'com-server'], 'net': ['NS', 'net-server'] },
  'com-server': { 'example.com': ['NS', 'ns-com'] },
  'net-server': { 'example.net': ['NS', 'ns-net'] },
  'ns-com': { 'www.example.com': ['A', '192.0.2.10'], 'api.example.com': ['A', '192.0.2.20'] },
  'ns-net': { 'www.example.net': ['A', '192.0.2.30'] },
};
const zones = { '.': 'root' };   // the resolver is born with this one entry
const answers = {};

function closest(name, table) {
  while (!(name in table)) {               // cut the first label
    const dot = name.indexOf('.');
    name = dot < 0 ? '.' : name.slice(dot + 1);
  }
  return name;
}

function lookup(name) {
  console.log('lookup', name);
  let queries = 0;
  let server = zones[closest(name, zones)];   // start as deep as the cache allows
  while (!(name in answers)) {
    queries++;
    const key = closest(name, SERVERS[server]);
    const [kind, value] = SERVERS[server][key];
    console.log(`  ${server} says ${key} ${kind} ${value}`);
    if (kind === 'A') answers[name] = value;
    else zones[key] = server = value;         // a referral: remember it and go on
  }
  console.log(`  = ${answers[name]}, queries: ${queries}`);
}

['www.example.com', 'www.example.com', 'api.example.com', 'www.example.net'].forEach(lookup);
```

```output
lookup www.example.com
  root says com NS com-server
  com-server says example.com NS ns-com
  ns-com says www.example.com A 192.0.2.10
  = 192.0.2.10, queries: 3
lookup www.example.com
  = 192.0.2.10, queries: 0
lookup api.example.com
  ns-com says api.example.com A 192.0.2.20
  = 192.0.2.20, queries: 1
lookup www.example.net
  root says net NS net-server
  net-server says example.net NS ns-net
  ns-net says www.example.net A 192.0.2.30
  = 192.0.2.30, queries: 3
```

**What differs between the languages.** For real lookups, Python has `socket.getaddrinfo`, Java `InetAddress.getAllByName`, Go `net.DefaultResolver.LookupHost`, and Node `dns.lookup`. All of these are only stubs: they send the question to a resolver. Java keeps results in its own cache for 30 seconds by default. The others keep nothing. In Go the lookup accepts a context, so it can have a deadline. The Python call has no timeout argument.

## What goes wrong
| Symptom | Cause | Fix |
|---|---|---|
| Lookups take exactly 5 seconds | One UDP packet was lost, and 5 s is the default wait of the Linux C library (glibc) | Use a resolver close by, or lower it with `options timeout:1` |
| `SERVFAIL` for one domain only | Its servers gave no usable answer, or the [[dnssec]] check failed | Ask each server with `dig @server`. If `dig +cd` works, it is DNSSEC |
| The name works in `dig` and fails in the program | `dig` skips the hosts file and the search list | Compare with `getent ahosts name` |
| Large answers never arrive | A firewall blocks DNS over TCP | Allow port 53 for UDP **and** TCP |

One more misuse: listing two resolvers that know different names in `/etc/resolv.conf`. The second is a spare for a silent first one. It is not asked when the first one says "does not exist".

## One level deeper
**What each server sees.** In the classic design the resolver sends the full name to the root. With **QNAME minimisation** (RFC 9156) it asks the root only about `com`, and the `.com` servers only about `example.com`. This protects privacy.

**Which server of many?** `.com` has 13 name server names. Resolvers such as Unbound and BIND measure the response time of each address and prefer fast ones, but still try the others from time to time.

**Why fake answers are hard.** UDP has no connection, so an attacker can send a reply that claims to come from the server. The resolver accepts a reply only if it fits the question, the address, the 16-bit ID and the source port. In 2008 Dan Kaminsky showed that the ID alone can be guessed quickly, because an attacker can start new races with random names such as `a1.example.com`. Random source ports made this far harder. Only signed data closes the gap: see [[dnssec|DNSSEC]].

**The very good answer** names the two kinds of cached data. The cache holds final answers *and* referrals. So a root outage of an hour would hardly be noticed: resolvers keep the `.com` referral for up to two days, or one day where they limit the time.

## Check yourself
? What is the difference between a recursive resolver and an authoritative server?
! The resolver searches for clients and keeps copies. The authoritative server holds the original data of its zone and answers only for that. It does not search.

? Why does a lookup of `api.example.com` cost one query right after `www.example.com`?
! The resolver stored the referral for `example.com` during the first walk. It starts there and skips the root and `.com`.

? A new resolver starts with an empty cache. How can it find the root without DNS?
! The names and addresses of the root servers come with the software. The resolver asks one of them for the current list and then uses that.

? A page is slow only for the first visitor after a quiet night. The server logs show fast responses. What do you suspect?
! A cold DNS cache. The resolver has to do the full walk, and that time never appears in the web server's log. Measure it with `curl -w '%{time_namelookup}'`. Name servers closer to the users, or longer cache times, help.
