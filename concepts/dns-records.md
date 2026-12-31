short: A DNS record is one typed fact about a name: its address, its alias, its mail servers, its owner's notes. The type decides what the value means and who reads it.
lessons: dns/1, dns/8, dns/11, dns/5
---
## In plain words
Think of a contact card. One card has several lines, and each line has a label: phone, office address, assistant, note. Nobody asks for "everything". You ask for the phone line of Asha, and you get only that.

A **DNS record** is one such line. It has a name, a **type** (the label), a value, and a time that says how long you may keep a copy. A question always names both parts: "the `A` record of `www.example.com`". The type tells the reader how to use the value: connect to it, look up another name, or check a signature.

## Why it exists
The first idea of a name system was simple: a name gives an address. That is not enough. Mail for `example.com` often goes to another company than the website. One machine has an IPv4 and an IPv6 address. A certificate authority wants a proof that you own the name.

Without types, each of these uses would need its own directory. With types, one system carries all of them, and new uses arrive without a new protocol. The `HTTPS` type was standardised in 2023, and old servers and resolvers can pass it on, because a record type is only a number to them.

## How it works
Every record has the same outer form on the wire. Only the last part depends on the type. This is an `A` record, with sizes in bytes. The name is often only a 2-byte pointer to the name in the question:

```fields
name:2, type:2, class:2, TTL:4, length:2, address:4
```

The class is practically always `IN` (internet). All records with the same name and type form a **record set**. A server always returns the whole set, never a part of it.

| Type | Number | Value | Who reads it |
|---|---|---|---|
| A | 1 | an IPv4 address | every client |
| AAAA | 28 | an IPv6 address | every client |
| CNAME | 5 | another name: "continue there" | resolvers |
| MX | 15 | preference and name of a mail server | mail servers |
| TXT | 16 | free text, such as SPF | checks of all kinds |
| NS | 2 | name server of a zone | resolvers |
| SRV | 33 | priority, weight, port, host | some protocols, such as SIP |
| CAA | 257 | which authorities may issue certificates | certificate authorities |

### From one record to the next
Some values are addresses. Others are names, and a name needs one more lookup.

```graph
node www 0 0
node example.com 1 0
node 192.0.2.10 2 0 store
node mail 1 1
node 192.0.2.25 2 1 store
www -> example.com: CNAME
example.com -> 192.0.2.10: A
example.com -> mail: MX
mail -> 192.0.2.25: A
```

When a server gets a question for a name and a type, it decides in this order:

1. Is there a record with this name **and** this type? Return the set.
2. Does the name have a `CNAME`? Return it. The resolver starts again with the target. This is part of normal [[dns-resolution|DNS resolution]].
3. Does the name exist with other types? Return an empty answer. People call this **NODATA**.
4. Otherwise return **NXDOMAIN**: this name does not exist, for any type.

Step 2 explains the strict rule for `CNAME`. It answers for **all** types, so other ordinary records next to it would contradict it. The top of a zone (`example.com` itself) must have `SOA` and `NS` records, so it cannot have a `CNAME`.

## Worked example
A mail server has a message for `info@example.com`. The zone contains:

```text
example.com.         MX     20 backup.example.com.
example.com.         MX     10 mail.example.com.
mail.example.com.    A      192.0.2.25
backup.example.com.  A      192.0.2.26
```

| Step | Question | Answer | Decision |
|---|---|---|---|
| 1 | `example.com MX` | both records | sort: 10 before 20 |
| 2 | `mail.example.com A` | 192.0.2.25 | connect to port 25 |
| 3 | connection fails | | go to the next one |
| 4 | `backup.example.com A` | 192.0.2.26 | connect, deliver |

The **lower** number wins. The website is not involved: nobody asked for the `A` record of `example.com`.

## In code
A small simulation of the four decisions above, with an in-memory zone. The last lookup meets two aliases that point at each other.

```python
ZONE = {
    ("example.com", "A"): ["192.0.2.10"],
    ("example.com", "MX"): ["20 backup.example.com", "10 mail.example.com"],
    ("www.example.com", "CNAME"): ["example.com"],
    ("mail.example.com", "A"): ["192.0.2.25"],
    ("backup.example.com", "A"): ["192.0.2.26"],
    ("old.example.com", "CNAME"): ["new.example.com"],
    ("new.example.com", "CNAME"): ["old.example.com"],
}

def exists(name):   # a name also exists when something stands below it
    return any(n == name or n.endswith("." + name) for n, _ in ZONE)

def resolve(name, kind):
    path = [name]
    for _ in range(5):                          # a limit, because aliases can form a circle
        if (name, kind) in ZONE:
            return path, ZONE[name, kind]
        if (name, "CNAME") not in ZONE:
            return path, ["NODATA" if exists(name) else "NXDOMAIN"]
        name = ZONE[name, "CNAME"][0]
        path.append(name)
    return path[:2], ["SERVFAIL, too many aliases"]

def show(name, kind):
    path, values = resolve(name, kind)
    print(f"{kind} {' > '.join(path)}: {', '.join(values)}")

show("www.example.com", "A")
show("www.example.com", "AAAA")
show("wwww.example.com", "A")
show("old.example.com", "A")
servers = [v.split() for v in resolve("example.com", "MX")[1]]
for preference, host in sorted(servers, key=lambda s: int(s[0])):
    print("mail", preference, host, resolve(host, "A")[1][0])
```

```java
import java.util.*;

public class Main {
    record Result(List<String> path, List<String> values) {}

    static final Map<String, List<String>> ZONE = Map.of(        // the key is "name type"
        "example.com A", List.of("192.0.2.10"),
        "example.com MX", List.of("20 backup.example.com", "10 mail.example.com"),
        "www.example.com CNAME", List.of("example.com"),
        "mail.example.com A", List.of("192.0.2.25"),
        "backup.example.com A", List.of("192.0.2.26"),
        "old.example.com CNAME", List.of("new.example.com"),
        "new.example.com CNAME", List.of("old.example.com"));

    static boolean exists(String name) {   // a name also exists when something stands below it
        return ZONE.keySet().stream().map(k -> k.split(" ")[0])
            .anyMatch(n -> n.equals(name) || n.endsWith("." + name));
    }

    static Result resolve(String name, String type) {
        var path = new ArrayList<>(List.of(name));
        for (int i = 0; i < 5; i++) {              // a limit, because aliases can form a circle
            var found = ZONE.get(name + " " + type);
            if (found != null) return new Result(path, found);
            var alias = ZONE.get(name + " CNAME");
            if (alias == null)
                return new Result(path, List.of(exists(name) ? "NODATA" : "NXDOMAIN"));
            name = alias.getFirst();
            path.add(name);
        }
        return new Result(path.subList(0, 2), List.of("SERVFAIL, too many aliases"));
    }

    static void show(String name, String type) {
        Result r = resolve(name, type);
        System.out.println(type + " " + String.join(" > ", r.path()) + ": "
            + String.join(", ", r.values()));
    }

    public static void main(String[] args) {
        show("www.example.com", "A");
        show("www.example.com", "AAAA");
        show("wwww.example.com", "A");
        show("old.example.com", "A");
        resolve("example.com", "MX").values().stream().map(v -> v.split(" "))
            .sorted(Comparator.comparingInt(s -> Integer.parseInt(s[0])))
            .forEach(s -> System.out.println("mail " + s[0] + " " + s[1] + " "
                + resolve(s[1], "A").values().getFirst()));
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <sstream>
#include <string>
#include <vector>
using Str = std::string;
using List = std::vector<Str>;

const std::map<std::pair<Str, Str>, List> ZONE = {
    {{"example.com", "A"}, {"192.0.2.10"}},
    {{"example.com", "MX"}, List{"20 backup.example.com", "10 mail.example.com"}},
    {{"www.example.com", "CNAME"}, {"example.com"}},
    {{"mail.example.com", "A"}, {"192.0.2.25"}},
    {{"backup.example.com", "A"}, {"192.0.2.26"}},
    {{"old.example.com", "CNAME"}, {"new.example.com"}},
    {{"new.example.com", "CNAME"}, {"old.example.com"}}};

bool exists(const Str& name) {   // a name also exists when something stands below it
    for (auto& [key, values] : ZONE)
        if (key.first == name || key.first.ends_with("." + name)) return true;
    return false;
}

std::pair<Str, List> resolve(Str name, const Str& type) {
    Str path = name;
    for (int i = 0; i < 5; i++) {             // a limit, because aliases can form a circle
        if (auto it = ZONE.find({name, type}); it != ZONE.end()) return {path, it->second};
        auto alias = ZONE.find({name, "CNAME"});
        if (alias == ZONE.end()) return {path, List{exists(name) ? "NODATA" : "NXDOMAIN"}};
        name = alias->second[0];
        if (i == 0) path += " > " + name;     // one step is enough for the printed line
    }
    return {path, List{"SERVFAIL, too many aliases"}};
}

void show(const Str& name, const Str& type) {
    auto [path, values] = resolve(name, type);
    std::cout << type << " " << path << ": " << values[0] << "\n";
}

int main() {
    show("www.example.com", "A");
    show("www.example.com", "AAAA");
    show("wwww.example.com", "A");
    show("old.example.com", "A");
    std::multimap<int, Str> servers;          // sorted, and equal preferences are allowed
    for (auto& v : resolve("example.com", "MX").second) {
        std::istringstream in(v);
        int preference; Str host;
        in >> preference >> host;
        servers.emplace(preference, host);
    }
    for (auto& [p, h] : servers)
        std::cout << "mail " << p << " " << h << " " << resolve(h, "A").second[0] << "\n";
}
```

```go
package main

import (
	"fmt"
	"slices"
	"strings"
)

type key struct{ name, kind string }

var zone = map[key][]string{
	{"example.com", "MX"}:        {"20 backup.example.com", "10 mail.example.com"},
	{"www.example.com", "CNAME"}: {"example.com"},
	{"example.com", "A"}:         {"192.0.2.10"}, {"mail.example.com", "A"}: {"192.0.2.25"},
	{"backup.example.com", "A"}:  {"192.0.2.26"},
	{"old.example.com", "CNAME"}: {"new.example.com"},
	{"new.example.com", "CNAME"}: {"old.example.com"},
}

func missing(name string) string {
	for k := range zone { // a name also exists when something stands below it
		if k.name == name || strings.HasSuffix(k.name, "."+name) {
			return "NODATA"
		}
	}
	return "NXDOMAIN"
}

func resolve(name, kind string) (path, values []string) {
	for path = []string{name}; len(path) <= 5; path = append(path, name) { // stops a circle
		if v, ok := zone[key{name, kind}]; ok {
			return path, v
		}
		alias, ok := zone[key{name, "CNAME"}]
		if !ok {
			return path, []string{missing(name)}
		}
		name = alias[0]
	}
	return path[:2], []string{"SERVFAIL, too many aliases"}
}

func main() {
	for _, k := range []key{{"www.example.com", "A"}, {"www.example.com", "AAAA"},
		{"wwww.example.com", "A"}, {"old.example.com", "A"}} {
		path, values := resolve(k.name, k.kind)
		fmt.Printf("%s %s: %s\n", k.kind, strings.Join(path, " > "), strings.Join(values, ", "))
	}
	_, servers := resolve("example.com", "MX")
	for _, s := range slices.Sorted(slices.Values(servers)) { // fine here: two digits each
		_, ip := resolve(strings.Fields(s)[1], "A")
		fmt.Println("mail", s, ip[0])
	}
}
```

```js
const ZONE = {   // the key is "name type"
  'example.com A': ['192.0.2.10'],
  'example.com MX': ['20 backup.example.com', '10 mail.example.com'],
  'www.example.com CNAME': ['example.com'],
  'mail.example.com A': ['192.0.2.25'],
  'backup.example.com A': ['192.0.2.26'],
  'old.example.com CNAME': ['new.example.com'],
  'new.example.com CNAME': ['old.example.com'],
};

// a name also exists when something stands below it
const exists = name => Object.keys(ZONE).map(k => k.split(' ')[0])
  .some(n => n === name || n.endsWith('.' + name));

function resolve(name, type) {
  const path = [name];
  for (let i = 0; i < 5; i++) {            // a limit, because aliases can form a circle
    const found = ZONE[`${name} ${type}`];
    if (found) return { path, values: found };
    const alias = ZONE[`${name} CNAME`];
    if (!alias) return { path, values: [exists(name) ? 'NODATA' : 'NXDOMAIN'] };
    name = alias[0];
    path.push(name);
  }
  return { path: path.slice(0, 2), values: ['SERVFAIL, too many aliases'] };
}

function show(name, type) {
  const { path, values } = resolve(name, type);
  console.log(`${type} ${path.join(' > ')}: ${values.join(', ')}`);
}

show('www.example.com', 'A');
show('www.example.com', 'AAAA');
show('wwww.example.com', 'A');
show('old.example.com', 'A');
const servers = resolve('example.com', 'MX').values.map(v => v.split(' '));
for (const [preference, host] of servers.sort((a, b) => a[0] - b[0]))
  console.log('mail', preference, host, resolve(host, 'A').values[0]);
```

```output
A www.example.com > example.com: 192.0.2.10
AAAA www.example.com > example.com: NODATA
A wwww.example.com: NXDOMAIN
A old.example.com > new.example.com: SERVFAIL, too many aliases
mail 10 mail.example.com 192.0.2.25
mail 20 backup.example.com 192.0.2.26
```

**What differs between the languages.** Go (`net.LookupMX`, `net.LookupTXT`) and Node (`dns.resolveMx`, `dns.resolveTxt`) can ask for other types than addresses. Go already sorts mail servers by preference. The Python standard library offers only address lookups, so people use the package `dnspython`. Preferences are numbers: sorted as text, `5` would come after `10`.

## What goes wrong
- **A missing final dot.** In a zone file, `www CNAME example.com` without a dot at the end becomes `example.com.example.com.` Write the dot, or check the result with `dig`.
- **Two SPF records.** A domain may have only one `TXT` record that starts with `v=spf1`. With two, the check ends in an error. Merge them into one.
- **An `MX` that points to an address or an alias.** The value must be a name with its own `A` or `AAAA` record. Some sending servers tolerate an alias, others refuse it.
- **A forgotten alias.** `shop CNAME myshop.hosting.example` stays in the zone after the hosting contract ends. Someone else registers `myshop` there and now controls a page under your name. This is a **subdomain takeover**. Delete the record before you delete the service.

| You want | Use |
|---|---|
| Your own server with a fixed address | A and AAAA |
| A subdomain at a provider whose addresses change | CNAME |
| The bare domain at such a provider | The ALIAS or ANAME function of your DNS host |

## One level deeper
**ALIAS is not a record type on the wire.** The DNS host looks up the target itself and answers with ordinary `A` records. Amazon Route 53 has alias records that work this way for its own services. The standard answer to the same need is the `HTTPS` record with priority 0, but clients that do not know it still need an address.

**Size matters.** One string in a `TXT` record holds at most 255 bytes. A longer value, such as a 2,048-bit DKIM key, is split into several strings, and the reader joins them without a space. A large set may not fit into one UDP packet, and then the client asks again over TCP.

**The subtle point is what "exists" means.** If only `a.b.example.com` has a record, then `b.example.com` exists too, with nothing in it. The answer is NODATA, not NXDOMAIN. This matters for a **wildcard** such as `*.example.com`, which covers only names that do not exist. Suppose that `shop.example.com` works through the wildcard. Now a tool adds `_acme-challenge.shop.example.com` for a certificate. From this moment `shop` exists, the wildcard no longer covers it, and the shop is gone.

## Check yourself
? What is the difference between an `A` record and a `CNAME`?
! An `A` record gives an address. A `CNAME` gives another name, and the resolver must continue with that name.

? Why can `example.com` itself not be a `CNAME`?
! The top of a zone must hold `SOA` and `NS` records. A `CNAME` answers for all types, so it cannot stand next to them.

? A lookup for `AAAA` returns status NOERROR with zero answers. Is something broken?
! No. The name exists but has no IPv6 address. NXDOMAIN would mean that the name does not exist for any type.

? A website runs on a new host, and since the move no mail arrives. What do you check first?
! The `MX` records. Often the zone was created again at a new DNS host, and only the web records were copied. Check `TXT` for SPF and DKIM as well.
