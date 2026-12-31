short: A zone is the part of the name tree that one owner manages. Delegation passes a branch on to other name servers, and glue is the address that makes these servers findable.
lessons: dns/6, dns/8, dns/9
---
## In plain words
A city library has one main catalogue. The children's department grows, so it gets its own catalogue and its own staff. In the main catalogue remains one card: "for children's books, ask the desk on floor 2". The main desk no longer knows these books. It knows only who to ask.

In DNS, each catalogue is a **zone**: a part of the name tree that one set of name servers manages. The card is a **delegation**: `NS` records in the upper zone that name the servers of the lower one. If the card also says how to reach the desk, that is **glue**: the address of the name server, stored next to the delegation.

## Why it exists
Nobody can manage all names of the internet in one place. The `.com` zone alone has well over 100 million names below it, and their owners change records all day. If each change went through one office, that office would be the slowest part of the internet.

Delegation solves it with a very small amount of shared data. The `.com` operator stores for `example.com` only which name servers are responsible. All other [[dns-records|DNS records]] of the domain stay with its owner. The same step works inside a company: one team can own `dev.example.com` without access to the rest.

## How it works
A **domain** is a name with everything below it. A **zone** is a domain minus the branches that were delegated away. The border between two zones is a **zone cut**.

```tree
. | root zone
  com | zone of the .com registry
    example.com | your zone
      www.example.com | a record in your zone
      dev.example.com | zone cut: NS records lead to another team
        app.dev.example.com | a record in the zone of that team
```

A server that gets a question looks for the deepest cut on the way to the name:

1. The name is inside its own zone, and no cut is in between: it gives the final answer.
2. A cut is in between: it sends a **referral**, the `NS` records of the lower zone. This is a hint and not a final answer.

### Why glue is needed
Suppose that `example.com` uses the name server `ns1.example.com`. To reach that server you need its address. The address is a record in the zone `example.com`. To read that zone you must reach the server. This is a circle.

The upper zone breaks it. It stores the address too and sends it together with the referral.

```seq
Resolver -> .com server: www.example.com?
.com server --> Resolver: NS ns1.example.com, glue 192.0.2.1
Resolver -> ns1.example.com: www.example.com?
ns1.example.com --> Resolver: 192.0.2.10
```

Glue is necessary when the name of the server lies **inside the zone that it serves**. With a name server at a DNS company, such as `ns1.dnshost.net`, no circle exists. The resolver finds that address with a separate lookup.

You do not write into the `.com` zone yourself. You tell your **registrar** (the company that sold you the name), and it passes the `NS` names and the glue on to the registry.

## Worked example
You give `dev.example.com` to another team. The zone `example.com` gets three lines, and nothing else:

```text
dev.example.com.      NS   ns1.dev.example.com.
dev.example.com.      NS   ns2.dnshost.net.
ns1.dev.example.com.  A    198.51.100.7          ; glue
```

Now follow three questions to the server of `example.com`:

| Question | Zone cut on the way? | Reply |
|---|---|---|
| `www.example.com A` | none | final answer, 192.0.2.10 |
| `app.dev.example.com A` | `dev.example.com` | referral: two `NS` names and one glue address |
| `mydev.example.com A` | none, `mydev` is another label | final answer, or NXDOMAIN |

The third row shows that DNS compares whole labels, not letters. Only one glue address appears in the second row, because `ns2.dnshost.net` lies outside `example.com`.

Suppose that an old record `app.dev.example.com A 192.0.2.99` is still in your zone. It has no effect. It lies below the cut, so your server never uses it as an answer.

## In code
A simulation of the search for a name server. To keep it short, one table holds all delegations, and the walk from the root is left out. The code finds the deepest zone, uses glue if there is some, and otherwise looks up the server first. It also notices the circle.

```python
DELEGATIONS = {   # zone: name server, and glue if the upper zone has it
    "example.com": ("ns1.example.com", "192.0.2.1"),
    "dev.example.com": ("ns1.dnshost.net", None),
    "dnshost.net": ("ns1.dnshost.net", "198.51.100.1"),
    "broken.com": ("ns1.broken.com", None),
}
RECORDS = {       # what the name servers of the zones would answer
    "www.example.com": "192.0.2.10", "app.dev.example.com": "192.0.2.20",
    "ns1.dnshost.net": "198.51.100.1", "www.broken.com": "192.0.2.30",
}

def zone_of(name):
    while name and name not in DELEGATIONS:
        name = name.partition(".")[2]            # whole labels, from left to right
    return name

def resolve(name, waiting=()):
    zone = zone_of(name)
    if not zone:
        print("  no delegation for", name)
        return None
    if zone in waiting:                          # we are already trying to reach this zone
        print("  circle:", zone, "is needed to find itself")
        return None
    server, address = DELEGATIONS[zone]
    if address:
        print(f"  {zone}: {server} has glue {address}")
    else:
        print(f"  {zone}: no glue, look up {server} first")
        address = resolve(server, waiting + (zone,))
        if not address:
            return None
    print(f"  ask {address} for {name}")
    return RECORDS[name]

for n in "www.example.com", "app.dev.example.com", "www.broken.com", "www.badexample.com":
    print(n)
    print("  =", resolve(n) or "SERVFAIL")
```

```java
import java.util.*;

public class Main {
    record Delegation(String server, String glue) {}   // glue may be null

    static final Map<String, Delegation> DELEGATIONS = Map.of(
        "example.com", new Delegation("ns1.example.com", "192.0.2.1"),
        "dev.example.com", new Delegation("ns1.dnshost.net", null),
        "dnshost.net", new Delegation("ns1.dnshost.net", "198.51.100.1"),
        "broken.com", new Delegation("ns1.broken.com", null));
    static final Map<String, String> RECORDS = Map.of(  // what the name servers would answer
        "www.example.com", "192.0.2.10", "app.dev.example.com", "192.0.2.20",
        "ns1.dnshost.net", "198.51.100.1", "www.broken.com", "192.0.2.30");
    static final Set<String> waiting = new HashSet<>(); // zones that we try to reach now

    static String zoneOf(String name) {
        while (!name.isEmpty() && !DELEGATIONS.containsKey(name)) {
            int dot = name.indexOf('.');                // whole labels, from left to right
            name = dot < 0 ? "" : name.substring(dot + 1);
        }
        return name;
    }

    static void say(String text) { System.out.println("  " + text); }

    static Optional<String> resolve(String name) {
        String zone = zoneOf(name);
        if (zone.isEmpty()) { say("no delegation for " + name); return Optional.empty(); }
        if (!waiting.add(zone)) {
            say("circle: " + zone + " is needed to find itself");
            return Optional.empty();
        }
        Delegation d = DELEGATIONS.get(zone);
        Optional<String> address = Optional.ofNullable(d.glue());
        if (address.isPresent()) say(zone + ": " + d.server() + " has glue " + d.glue());
        else {
            say(zone + ": no glue, look up " + d.server() + " first");
            address = resolve(d.server());
        }
        waiting.remove(zone);
        address.ifPresent(a -> say("ask " + a + " for " + name));
        return address.map(a -> RECORDS.get(name));
    }

    public static void main(String[] args) {
        for (String n : List.of("www.example.com", "app.dev.example.com",
                                "www.broken.com", "www.badexample.com")) {
            System.out.println(n);
            say("= " + resolve(n).orElse("SERVFAIL"));
        }
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <optional>
#include <set>
#include <string>
using Str = std::string;
using Address = std::optional<Str>;

struct Delegation { Str server; Address glue; };
const std::map<Str, Delegation> DELEGATIONS = {
    {"example.com", {"ns1.example.com", "192.0.2.1"}},
    {"dev.example.com", {"ns1.dnshost.net", std::nullopt}},
    {"dnshost.net", {"ns1.dnshost.net", "198.51.100.1"}},
    {"broken.com", {"ns1.broken.com", std::nullopt}}};
const std::map<Str, Str> RECORDS = {         // what the name servers would answer
    {"www.example.com", "192.0.2.10"}, {"app.dev.example.com", "192.0.2.20"},
    {"ns1.dnshost.net", "198.51.100.1"}, {"www.broken.com", "192.0.2.30"}};

Str zone_of(Str name) {
    while (!name.empty() && !DELEGATIONS.contains(name)) {
        auto dot = name.find('.');           // whole labels, from left to right
        name = dot == Str::npos ? "" : name.substr(dot + 1);
    }
    return name;
}

void say(const Str& text) { std::cout << "  " << text << "\n"; }

Address resolve(const Str& name, std::set<Str> waiting = {}) {
    Str zone = zone_of(name);
    if (zone.empty()) { say("no delegation for " + name); return {}; }
    if (!waiting.insert(zone).second) {      // we are already trying to reach this zone
        say("circle: " + zone + " is needed to find itself");
        return {};
    }
    auto [server, address] = DELEGATIONS.at(zone);
    if (address) say(zone + ": " + server + " has glue " + *address);
    else {
        say(zone + ": no glue, look up " + server + " first");
        address = resolve(server, waiting);
        if (!address) return {};
    }
    say("ask " + *address + " for " + name);
    return RECORDS.at(name);
}

int main() {
    for (Str n : {"www.example.com", "app.dev.example.com",
                  "www.broken.com", "www.badexample.com"}) {
        std::cout << n << "\n";
        say("= " + resolve(n).value_or("SERVFAIL"));
    }
}
```

```go
package main

import (
	"fmt"
	"slices"
	"strings"
)

var delegations = map[string][2]string{ // name server and glue, "" = no glue
	"example.com":     {"ns1.example.com", "192.0.2.1"},
	"dev.example.com": {"ns1.dnshost.net", ""},
	"dnshost.net":     {"ns1.dnshost.net", "198.51.100.1"},
	"broken.com":      {"ns1.broken.com", ""},
}
var records = map[string]string{ // what the name servers would answer
	"www.example.com": "192.0.2.10", "app.dev.example.com": "192.0.2.20",
	"ns1.dnshost.net": "198.51.100.1", "www.broken.com": "192.0.2.30",
}

func resolve(name string, waiting ...string) (address string, err error) {
	zone := name
	for zone != "" && delegations[zone][0] == "" {
		_, zone, _ = strings.Cut(zone, ".") // whole labels, from left to right
	}
	if zone == "" {
		return "", fmt.Errorf("no delegation for %s", name)
	}
	if slices.Contains(waiting, zone) { // we are already trying to reach this zone
		return "", fmt.Errorf("circle: %s is needed to find itself", zone)
	}
	server, address := delegations[zone][0], delegations[zone][1]
	if address != "" {
		fmt.Printf("  %s: %s has glue %s\n", zone, server, address)
	} else {
		fmt.Printf("  %s: no glue, look up %s first\n", zone, server)
		if address, err = resolve(server, append(waiting, zone)...); err != nil {
			return "", err
		}
	}
	fmt.Printf("  ask %s for %s\n", address, name)
	return records[name], nil
}

func main() {
	for _, n := range []string{"www.example.com", "app.dev.example.com",
		"www.broken.com", "www.badexample.com"} {
		fmt.Println(n)
		address, err := resolve(n)
		if err != nil {
			fmt.Printf("  %v\n", err)
			address = "SERVFAIL"
		}
		fmt.Println("  =", address)
	}
}
```

```js
const DELEGATIONS = {   // zone: name server, and glue if the upper zone has it
  'example.com': ['ns1.example.com', '192.0.2.1'],
  'dev.example.com': ['ns1.dnshost.net', null],
  'dnshost.net': ['ns1.dnshost.net', '198.51.100.1'],
  'broken.com': ['ns1.broken.com', null],
};
const RECORDS = {       // what the name servers of the zones would answer
  'www.example.com': '192.0.2.10', 'app.dev.example.com': '192.0.2.20',
  'ns1.dnshost.net': '198.51.100.1', 'www.broken.com': '192.0.2.30',
};

function zoneOf(name) {
  const labels = name.split('.');
  while (labels.length && !(labels.join('.') in DELEGATIONS)) labels.shift();   // whole labels
  return labels.join('.');
}

function resolve(name, waiting = []) {
  const zone = zoneOf(name);
  if (!zone) return console.log('  no delegation for', name);        // returns undefined
  if (waiting.includes(zone))   // we are already trying to reach this zone
    return console.log('  circle:', zone, 'is needed to find itself');
  let [server, address] = DELEGATIONS[zone];
  if (address) console.log(`  ${zone}: ${server} has glue ${address}`);
  else {
    console.log(`  ${zone}: no glue, look up ${server} first`);
    address = resolve(server, [...waiting, zone]);
    if (!address) return undefined;
  }
  console.log(`  ask ${address} for ${name}`);
  return RECORDS[name];
}

for (const n of ['www.example.com', 'app.dev.example.com',
  'www.broken.com', 'www.badexample.com']) {
  console.log(n);
  console.log('  =', resolve(n) ?? 'SERVFAIL');
}
```

```output
www.example.com
  example.com: ns1.example.com has glue 192.0.2.1
  ask 192.0.2.1 for www.example.com
  = 192.0.2.10
app.dev.example.com
  dev.example.com: no glue, look up ns1.dnshost.net first
  dnshost.net: ns1.dnshost.net has glue 198.51.100.1
  ask 198.51.100.1 for ns1.dnshost.net
  ask 198.51.100.1 for app.dev.example.com
  = 192.0.2.20
www.broken.com
  broken.com: no glue, look up ns1.broken.com first
  circle: broken.com is needed to find itself
  = SERVFAIL
www.badexample.com
  no delegation for www.badexample.com
  = SERVFAIL
```

In real DNS the last name gets NXDOMAIN from the `.com` servers, because they know that nobody owns `badexample.com`.

**What differs between the languages.** The missing address is the interesting part. Java and C++ put it into the type (`Optional`, `std::optional`), so the caller sees that it must check. Go returns an error with the reason. In Python and JavaScript a forgotten check would pass `None` or `undefined` on as an address. In all of them, never test with "ends with `example.com`": `badexample.com` would match.

## What goes wrong
| Symptom | Cause | Fix |
|---|---|---|
| Some lookups are slow or fail | **Lame delegation**: the upper zone lists a server that does not answer for the zone | Compare the `NS` records on both sides, remove the dead one |
| The whole domain fails after a server move | The address of `ns1` changed in the zone, but the glue is old | Change the glue at the registrar, often called "host" or "child name server" |
| A new record in `dev` is ignored | It was added to the upper zone, below the cut | Add it in the zone that owns the name |
| Two domains fail together | Each has its name servers inside the other, without glue | Give one of them servers with glue |

A typing error in an `NS` name is also a security problem. If `ns1.dnshots.net` is free, a stranger can register that domain and answer for yours.

## One level deeper
**Two copies of the same fact.** The `NS` records exist in the upper zone and again at the top of the lower one. Only the lower copy is authoritative. The upper copy is what a resolver sees first. They can have different TTLs: `.com` uses two days for its delegations. Resolvers do not all prefer the same copy, so a difference between the two gives results that change from one user to the next.

**Moving to a new DNS provider** follows from this. Copy the zone, change the `NS` records in both places, and keep the old servers running until the longest TTL has ended.

**You can see a delegation** with `dig +norecurse @a.gtld-servers.net example.com NS`. The `NS` lines stand in the AUTHORITY section, glue stands in ADDITIONAL, and the flag `aa` (authoritative answer) is missing.

**The subtle point is trust.** A server may send any extra address in its reply. A resolver must accept only data that lies within the zone it is asking about. Without this **bailiwick rule**, the server of one domain could place a false address for another into the cache. It was a real attack in the 1990s. Signatures do not cover glue or the `NS` records in the upper zone either. What is signed there is the `DS` record: see [[dnssec|DNSSEC]].

## Check yourself
? What is the difference between a domain and a zone?
! A domain is a name and everything below it. A zone is the part that one set of name servers manages. When `dev.example.com` is delegated, it is still in the domain `example.com`, but in its own zone.

? When is glue necessary?
! When the name server has a name inside the zone that it serves. Its address could otherwise be found only by asking that same server.

? You changed the IP address of `ns1.example.com` in your zone. Resolvers still go to the old machine after days. Why?
! The `.com` zone still has the old glue. Your own zone cannot change it. Update the address at the registrar.

? About one of four lookups for a domain takes some seconds longer. The domain lists four name servers. What do you suspect?
! One of the four is dead or does not know the zone. Resolvers sometimes try it first and wait. Ask each one directly for the `SOA` record, and remove the bad one from the upper zone too.
