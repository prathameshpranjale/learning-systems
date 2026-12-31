short: A firewall decides for each packet whether it may pass, by a list of rules and a memory of open connections. It limits who can reach a service at all.
lessons: networks/10, networks/19, networks/14, containers/12
---
## In plain words
Think of the reception desk of an office. The guard has a short list: visitors for the shop may enter, everybody else may not. The guard also has a notebook. When an employee goes out to buy lunch, the guard writes it down, and the same person may come back in without a check of the list.

A **firewall** does this with packets. It compares the addresses and ports of each packet with a list of rules, and it keeps a table of the connections that it has already allowed. A **security group** is the same idea in a cloud: a firewall around the network interface of one virtual machine.

## Why it exists
A server listens on more ports than you think. Next to the web server on port 443 there may be SSH on 22, a database on 5432 and a metrics page on 9100. Without a filter, everybody who can send a packet to the machine can talk to all of them. Then one weak password or one unpatched program is enough.

Each program could accept only some addresses. But some cannot do this, and a new program starts open. A firewall decides in one place, before the packet reaches any program. It is [[least-privilege]] for the network: block everything, then allow what is needed.

## How it works
### The rule list
A rule has conditions and an action. Typical conditions are the direction, the protocol, the source [[ip-subnet|address range]] and the destination port. Typical actions are:

- **accept**: the packet goes on.
- **drop**: the packet disappears. The client waits until its timeout.
- **reject**: the packet is refused with an answer, so the client fails at once.

In iptables the rules are read from top to bottom, and the first accept or drop that matches decides. If nothing matches, the **default policy** decides. It should be drop for incoming packets.

### The connection table
A connection has packets in two directions. You allow your server to call an API on port 443. The reply comes from port 443 of the API to a random high port of your server. Which rule should allow that?

A **stateless** filter sees each packet alone, so it needs a wide rule for replies. A **stateful** firewall remembers. The first packet of a connection must pass the rules, and then it gets a row in the connection table. Later packets of both directions match the row. Linux uses the same table for [[nat]].

```graph
node Packet 0 0 user
node Known row? 1 0
node Rule list 2 0
node Dropped 3 0
node Program 1 1
node Connection table 2 1 store
Packet -> Known row?
Known row? -> Rule list: no
Rule list -> Dropped: no rule fits
Known row? -> Program: yes
Rule list -> Connection table: accept, add a row
Connection table -> Program: deliver
```

The picture is exact for a security group. On Linux, the arrow "yes" is itself a rule. The table only gives each packet a label, such as `NEW` or `ESTABLISHED`, and you must accept the label near the top of the list:

```bash
iptables -A INPUT -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
```

`RELATED` covers, for example, an ICMP error about a known connection. Without this rule, the replies to your own requests are dropped by default.

### Where it stands
On Linux, the kernel calls the rules at fixed points, called hooks. `INPUT` is for packets to this machine, `OUTPUT` for packets from it, and `FORWARD` for packets that only pass through, for example to a container.

## Worked example
A server has this list for incoming packets. The default is drop.

| No. | Source | Port | Action |
|---|---|---|---|
| 1 | 10.0.0.0/8 | 22 | accept |
| 2 | any | 443 | accept |
| 3 | 198.51.100.0/24 | any | drop |

Four new packets arrive:

| From | To port | Rule 1 | Rule 2 | Rule 3 | Result |
|---|---|---|---|---|---|
| 10.0.4.7 | 22 | match | | | accept |
| 203.0.113.9 | 22 | no | no | no | default: drop |
| 198.51.100.20 | 22 | no | no | match | drop |
| 198.51.100.20 | 443 | no | match | | **accept** |

The last line is a surprise. Somebody wanted to block 198.51.100.0/24 completely, but rule 2 decides first. Rule 3 can never stop a packet to port 443. The narrow drop must stand **above** the wide accept.

## In code
This is a simulation of a packet filter, not a real one. The same five packets meet three filters: without a connection table, with one, and with one plus a better rule order. To keep it short, all outgoing packets may pass, and only outgoing connections are remembered.

```python
def number(ip):
    n = 0
    for part in ip.split("."):
        n = n * 256 + int(part)
    return n

def inside(ip, net, bits):                 # compare only the first `bits` bits
    return number(ip) >> (32 - bits) == number(net) >> (32 - bits)

WEB = ("pass", "0.0.0.0", 0, 443)          # action, network, prefix, port (0 = any)
BAD = ("drop", "198.51.100.0", 24, 0)
ME = "10.0.1.5"
PACKETS = [                                # name, source, port, destination, port
    ("our request", ME, 50000, "203.0.113.7", 443),
    ("its reply", "203.0.113.7", 443, ME, 50000),
    ("stray packet", "203.0.113.8", 443, ME, 50000),
    ("bad net to 443", "198.51.100.9", 6000, ME, 443),
    ("bad net to 22", "198.51.100.9", 6001, ME, 22),
]

def run(title, stateful, rules):
    print("==", title)
    table = set()

    def check(src, sport, dst, dport):
        if src == ME:                      # outgoing: allowed, and remembered
            table.add((src, sport, dst, dport))
            return "pass, outgoing"
        if stateful and (dst, dport, src, sport) in table:
            return "pass, known connection"
        for i, (action, net, bits, port) in enumerate(rules, 1):
            if inside(src, net, bits) and port in (0, dport):
                return f"{action}, rule {i}"   # the first match decides
        return "drop, default"

    for name, *packet in PACKETS:
        print(f"{name}: {check(*packet)}")

run("stateless", False, [WEB, BAD])
run("stateful", True, [WEB, BAD])
run("stateful, narrow rule first", True, [BAD, WEB])
```

```java
import java.util.*;

public class Main {
    record Rule(String action, String net, int bits, int port) {}      // port 0 = any
    record Conn(String src, int sport, String dst, int dport) {}
    record Packet(String name, Conn c) {}

    static final String ME = "10.0.1.5";
    static final List<Packet> PACKETS = List.of(
        new Packet("our request", new Conn(ME, 50000, "203.0.113.7", 443)),
        new Packet("its reply", new Conn("203.0.113.7", 443, ME, 50000)),
        new Packet("stray packet", new Conn("203.0.113.8", 443, ME, 50000)),
        new Packet("bad net to 443", new Conn("198.51.100.9", 6000, ME, 443)),
        new Packet("bad net to 22", new Conn("198.51.100.9", 6001, ME, 22)));

    static long number(String ip) {        // long, because an int has a sign
        long n = 0;
        for (String part : ip.split("\\.")) n = n * 256 + Integer.parseInt(part);
        return n;
    }
    static boolean inside(String ip, Rule r) {   // compare only the first `bits` bits
        return number(ip) >> (32 - r.bits()) == number(r.net()) >> (32 - r.bits());
    }
    static String check(Conn c, boolean stateful, List<Rule> rules, Set<Conn> table) {
        if (c.src().equals(ME)) {          // outgoing: allowed, and remembered
            table.add(c);
            return "pass, outgoing";
        }
        if (stateful && table.contains(new Conn(c.dst(), c.dport(), c.src(), c.sport())))
            return "pass, known connection";
        for (int i = 0; i < rules.size(); i++) {
            Rule r = rules.get(i);
            if (inside(c.src(), r) && (r.port() == 0 || r.port() == c.dport()))
                return r.action() + ", rule " + (i + 1);   // the first match decides
        }
        return "drop, default";
    }
    static void run(String title, boolean stateful, List<Rule> rules) {
        System.out.println("== " + title);
        var table = new HashSet<Conn>();
        for (Packet p : PACKETS)
            System.out.println(p.name() + ": " + check(p.c(), stateful, rules, table));
    }
    public static void main(String[] args) {
        var web = new Rule("pass", "0.0.0.0", 0, 443);
        var bad = new Rule("drop", "198.51.100.0", 24, 0);
        run("stateless", false, List.of(web, bad));
        run("stateful", true, List.of(web, bad));
        run("stateful, narrow rule first", true, List.of(bad, web));
    }
}
```

```cpp
#include <cstdint>
#include <iostream>
#include <set>
#include <sstream>
#include <string>
#include <tuple>
#include <vector>

struct Rule { std::string action, net; int bits, port; };          // port 0 = any
using Conn = std::tuple<std::string, int, std::string, int>;       // source, destination
struct Packet { std::string name; Conn c; };
const std::string ME = "10.0.1.5";

uint64_t number(const std::string& ip) {   // 64 bits, so that a shift by 32 is defined
    std::istringstream in(ip);
    std::string part;
    uint64_t n = 0;
    while (std::getline(in, part, '.')) n = n * 256 + std::stoul(part);
    return n;
}
bool inside(const std::string& ip, const Rule& r) {   // compare only the first `bits` bits
    return number(ip) >> (32 - r.bits) == number(r.net) >> (32 - r.bits);
}
std::string check(const Conn& c, bool stateful, const std::vector<Rule>& rules,
                  std::set<Conn>& table) {
    const auto& [src, sport, dst, dport] = c;
    if (src == ME) {                       // outgoing: allowed, and remembered
        table.insert(c);
        return "pass, outgoing";
    }
    if (stateful && table.contains({dst, dport, src, sport})) return "pass, known connection";
    for (size_t i = 0; i < rules.size(); i++)
        if (inside(src, rules[i]) && (rules[i].port == 0 || rules[i].port == dport))
            return rules[i].action + ", rule " + std::to_string(i + 1);   // first match decides
    return "drop, default";
}
void run(const std::string& title, bool stateful, const std::vector<Rule>& rules) {
    static const std::vector<Packet> packets{
        {"our request", {ME, 50000, "203.0.113.7", 443}},
        {"its reply", {"203.0.113.7", 443, ME, 50000}},
        {"stray packet", {"203.0.113.8", 443, ME, 50000}},
        {"bad net to 443", {"198.51.100.9", 6000, ME, 443}},
        {"bad net to 22", {"198.51.100.9", 6001, ME, 22}}};
    std::cout << "== " << title << "\n";
    std::set<Conn> table;
    for (auto& p : packets)
        std::cout << p.name << ": " << check(p.c, stateful, rules, table) << "\n";
}
int main() {
    Rule web{"pass", "0.0.0.0", 0, 443}, bad{"drop", "198.51.100.0", 24, 0};
    run("stateless", false, {web, bad});
    run("stateful", true, {web, bad});
    run("stateful, narrow rule first", true, {bad, web});
}
```

```go
package main

import (
	"fmt"
	"net/netip"
)

type rule struct {
	action string
	net    netip.Prefix
	port   int // 0 = any
}
type conn struct { // comparable, so it can be a map key
	src   string
	sport int
	dst   string
	dport int
}

const me = "10.0.1.5"

func check(c conn, stateful bool, rules []rule, table map[conn]bool) string {
	if c.src == me { // outgoing: allowed, and remembered
		table[c] = true
		return "pass, outgoing"
	}
	if stateful && table[conn{c.dst, c.dport, c.src, c.sport}] {
		return "pass, known connection"
	}
	for i, r := range rules {
		if r.net.Contains(netip.MustParseAddr(c.src)) && (r.port == 0 || r.port == c.dport) {
			return fmt.Sprintf("%s, rule %d", r.action, i+1) // the first match decides
		}
	}
	return "drop, default"
}
func run(title string, stateful bool, rules ...rule) {
	fmt.Println("==", title)
	table := map[conn]bool{}
	names := []string{"our request", "its reply", "stray packet", "bad net to 443", "bad net to 22"}
	for i, c := range []conn{
		{me, 50000, "203.0.113.7", 443}, {"203.0.113.7", 443, me, 50000},
		{"203.0.113.8", 443, me, 50000}, {"198.51.100.9", 6000, me, 443},
		{"198.51.100.9", 6001, me, 22},
	} {
		fmt.Printf("%s: %s\n", names[i], check(c, stateful, rules, table))
	}
}
func main() {
	web := rule{"pass", netip.MustParsePrefix("0.0.0.0/0"), 443}
	bad := rule{"drop", netip.MustParsePrefix("198.51.100.0/24"), 0}
	run("stateless", false, web, bad)
	run("stateful", true, web, bad)
	run("stateful, narrow rule first", true, bad, web)
}
```

```js
const number = ip => ip.split('.').reduce((n, part) => n * 256 + Number(part), 0);
// Division and not >>, because JavaScript shifts work on signed 32-bit numbers
const prefix = (ip, bits) => Math.floor(number(ip) / 2 ** (32 - bits));

const WEB = { action: 'pass', net: '0.0.0.0', bits: 0, port: 443 };       // port 0 = any
const BAD = { action: 'drop', net: '198.51.100.0', bits: 24, port: 0 };
const ME = '10.0.1.5';
const PACKETS = [                          // name, source, port, destination, port
  ['our request', ME, 50000, '203.0.113.7', 443],
  ['its reply', '203.0.113.7', 443, ME, 50000],
  ['stray packet', '203.0.113.8', 443, ME, 50000],
  ['bad net to 443', '198.51.100.9', 6000, ME, 443],
  ['bad net to 22', '198.51.100.9', 6001, ME, 22],
];

function run(title, stateful, rules) {
  console.log('==', title);
  const table = new Set();                 // holds strings: arrays are compared by identity

  function check(src, sport, dst, dport) {
    if (src === ME) {                      // outgoing: allowed, and remembered
      table.add([src, sport, dst, dport].join());
      return 'pass, outgoing';
    }
    if (stateful && table.has([dst, dport, src, sport].join())) return 'pass, known connection';
    const i = rules.findIndex(r =>
      prefix(src, r.bits) === prefix(r.net, r.bits) && (r.port === 0 || r.port === dport));
    return i < 0 ? 'drop, default' : `${rules[i].action}, rule ${i + 1}`; // first match decides
  }
  for (const [name, ...packet] of PACKETS) console.log(`${name}: ${check(...packet)}`);
}

run('stateless', false, [WEB, BAD]);
run('stateful', true, [WEB, BAD]);
run('stateful, narrow rule first', true, [BAD, WEB]);
```

```output
== stateless
our request: pass, outgoing
its reply: drop, default
stray packet: drop, default
bad net to 443: pass, rule 1
bad net to 22: drop, rule 2
== stateful
our request: pass, outgoing
its reply: pass, known connection
stray packet: drop, default
bad net to 443: pass, rule 1
bad net to 22: drop, rule 2
== stateful, narrow rule first
our request: pass, outgoing
its reply: pass, known connection
stray packet: drop, default
bad net to 443: drop, rule 1
bad net to 22: drop, rule 1
```

**What differs between the languages.** Go uses a type for address ranges from its standard library here (`net/netip`). The other four do the arithmetic by hand, so that you can see it. In real code, Python has the module `ipaddress` and Node.js has `net.BlockList`. A prefix of 0 needs a shift by 32 bits. With 32-bit numbers that is undefined in C++, and in Java and JavaScript it shifts by 0, so `0.0.0.0/0` would match almost nothing.

## What goes wrong
- **Timeout or refused?** A timeout often means that a firewall dropped the packet. "Connection refused" means that something answered: usually no program listens on the port. A reject rule can look the same.
- **All ICMP is blocked "for security".** Then the message "packet too big" is lost, and large transfers hang. See [[mtu]].
- **Docker opens a port that you closed.** A published port is redirected to the container and goes through `FORWARD`, so rules in `INPUT` (and `ufw`) never see it. Publish on `127.0.0.1`, or put your rule in the chain `DOCKER-USER`.
- **You lock yourself out.** You set the default to drop before SSH is allowed. Allow SSH first, and plan an automatic undo, for example with `iptables-apply`.
- **The connection table is full.** Old connections work and new ones time out, although no rule changed. Compare `nf_conntrack_count` with `nf_conntrack_max`.

## One level deeper
**Security groups have no order.** AWS security groups contain only allow rules. All rules of all groups are combined, and one match is enough. You cannot write "everybody except this address". For that you need a network ACL. It belongs to a subnet, has numbered rules and is **stateless**. A web server behind it needs an outbound rule for ports 1024 to 65535, because the replies go to the random port of the client. If you forget it, the first packet of the client arrives, but the answer to it (SYN-ACK) is dropped on the way out. The [[tcp-connection]] never opens, so the log of the web server stays empty.

**A group can name another group.** "Port 5432 from the group `app`" stays correct when servers come and go. An address list does not.

**A rule change does not always end old connections.** A tracked connection can live on after you removed its rule, because its packets still count as established. To block an attacker at once on Linux, put the drop **above** the rule for `ESTABLISHED`, or delete the row with `conntrack -D`.

**Speed.** iptables checks rules one after the other, so 10,000 blocked addresses are 10,000 comparisons for each new connection. A set (`ipset`, or a set in nftables) finds the address with one lookup in a [[hash-table]]. On most current Linux systems the command `iptables` only translates to nftables inside the kernel.

**The limit of the idea.** A packet filter sees addresses and ports, not intentions. An SQL injection arrives on port 443 like every other request. A web application firewall reads the HTTP content, so it must stand where TLS ends.

## Check yourself
? What does a stateful firewall know that a stateless one does not?
! It knows which connections were already allowed. A reply matches the row of its connection, so you need no wide rule for incoming packets to high ports.

? Port 443 is open for everybody. Below it you add a rule that drops one bad network. Its requests still arrive. Why?
! In a list where the first match decides, the accept for port 443 matches first. Move the drop above it. In an AWS security group you cannot write a drop at all. Use a network ACL there.

? A client gets "connection refused" from one server and a timeout from another. What do you check in each case?
! Refused: the packet got an answer, so check whether the program runs and on which address and port it listens. Timeout: no answer came, so check firewall rules, security groups, routes and whether the host is up.

? You move a web server to a new subnet. Now clients time out, and the web server's log is empty. A packet capture on the server shows that SYN packets arrive and SYN-ACK packets leave. The security group is the same as before. What do you suspect?
! The way out, because the way in works. First the network ACL of the new subnet: it is stateless, so the replies need their own outbound rule for the high ports of the clients. Another candidate is the route back to the clients.
