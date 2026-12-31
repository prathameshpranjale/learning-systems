short: Routing decides the next step for each packet. A router compares the target address with its table and uses the most specific entry. BGP is the protocol that fills these tables between the networks of the internet.
lessons: networks/2, networks/12, networks/15
---
## In plain words
You drive to a small village in another country. At the first crossing no sign shows the village, but one says "All other directions: motorway". Later a sign shows the country, then the region, then the village itself. No sign describes the whole trip. Each one gives only the next step, and you always follow the sign that fits your goal most exactly.

**Routing** works like this. Each router has a table of address blocks, and for each block the **next hop**: the neighbour to which the packet goes. The most exact block wins. No router knows the complete way, and the packet does not know it either.

## Why it exists
Inside one [[ip-subnet|subnet]], machines reach each other directly. This cannot work for the whole world, because the question "who has this address?" would have to reach every machine on earth.

So the internet is cut into blocks, and routers connect them. A table with one entry for each block is still small enough: the largest tables have a bit more than one million IPv4 entries, for about 3.7 billion usable addresses. Most machines need far fewer.

Early networks had tables written by hand. When a cable broke, a person had to change them. Routing protocols do this alone: routers tell each other what they can reach, and find another path in seconds or minutes.

## How it works
Two jobs are easy to mix up. **Forwarding** uses the table, for each packet, in less than a microsecond. **Routing protocols** fill the table, slowly, in the background.

### Forwarding: the longest prefix wins
1. Read the target address of the packet.
2. Find all entries whose first bits match it.
3. Take the one with the **longest prefix**. The order of the lines has no meaning.
4. Lower the TTL, find the MAC address of the next hop, and send the packet in a new frame. See [[arp-switching]].
5. If nothing matches, drop the packet and normally report "destination unreachable" to the sender.

The entry `0.0.0.0/0` has zero fixed bits, so it matches everything and wins only if nothing else does. This is the **default route**, and its next hop is the **default gateway**.

```graph
node Packet 10.7.100.4 0 1 user
node Router 1 1
node Internet /0 2 0
node Office /8 2 1
node Shop VPC /16 2 2
node Payment VPC /19 2 3
Packet 10.7.100.4 -> Router
Router --> Internet /0: matches
Router --> Office /8: matches
Router --> Shop VPC /16: matches
Router -> Payment VPC /19: longest, wins
```

### Filling the table
- **Connected**: an interface with an address adds the route to its own subnet.
- **Static**: a person or a tool writes it.
- **Inside one company**: with OSPF, each router tells all others about its links. Everyone then has the same map and calculates the shortest paths with [[dijkstra]].
- **Between companies**: with **BGP**. Each network has a number, its AS number. It tells its neighbours "you can reach this block through me", together with the list of networks on the way.

BGP does not look for the fastest path. A network first applies its own policy, usually about money, and only then prefers the shorter list.

## Worked example
A router has these four entries.

| Entry | Fixed part | Next hop |
|---|---|---|
| 0.0.0.0/0 | nothing | internet |
| 10.0.0.0/8 | 10 | office |
| 10.7.0.0/16 | 10.7 | shop |
| 10.7.96.0/19 | 10.7.96 to 10.7.127 | payment |

| Target | Matches | Winner |
|---|---|---|
| 10.7.100.4 | /0, /8, /16, /19 | payment |
| 10.7.200.1 | /0, /8, /16 | shop, because 200 is above 127 |
| 10.9.1.1 | /0, /8 | office |
| 198.51.100.9 | /0 | internet |

Now the choice in BGP. A provider hears three paths to the same block `203.0.113.0/24`:

| Path | Local preference | AS path |
|---|---|---|
| From a paid provider | 100 | 2 networks |
| From a free peer | 200 | 3 networks |
| From a customer | 300 | 5 networks |

The customer path wins, although it is the longest one. The customer pays for the traffic, and this rule comes before the length. If somebody now announces `203.0.113.0/25`, none of this matters for the first 128 addresses. The /25 is longer, so it wins wherever it is accepted. Most networks refuse anything longer than /24, so real cases usually show a /24 inside a larger block.

## In code
The program stores the routes in a binary [[trie]]: each step down reads one bit of the address. On the way it remembers the last route that it saw, and that is the longest match. Then two routes are withdrawn.

```python
class Node:
    def __init__(self):
        self.child, self.route = [None, None], None

root = Node()

def parse(ip):
    n = 0
    for part in ip.split("."):
        n = n * 256 + int(part)
    return n

def bit(n, i):
    return n >> (31 - i) & 1              # bit 0 is the first one on the left

def put(cidr, route):                     # route None = withdraw
    ip, size = cidr.split("/")
    node = root
    for i in range(int(size)):
        b = bit(parse(ip), i)
        node.child[b] = node.child[b] or Node()
        node = node.child[b]
    node.route = route and f"{route} (/{size})"

def look(ip):
    node, best, steps = root, root.route, 0
    while steps < 32 and (node := node.child[bit(parse(ip), steps)]):
        steps += 1
        best = node.route or best         # deeper = more specific
    print(f"{ip} -> {best or 'unreachable'}, {steps} steps")

put("10.7.96.0/19", "payment")            # the order of the entries does not matter
put("0.0.0.0/0", "internet")
put("10.7.0.0/16", "shop")
put("10.0.0.0/8", "office")
for ip in ("10.7.100.4", "10.7.200.1", "10.9.1.1", "198.51.100.9"):
    look(ip)
put("10.7.96.0/19", None)
print("payment withdrawn")
look("10.7.100.4")
put("0.0.0.0/0", None)
print("default withdrawn")
look("198.51.100.9")
```

```java
public class Main {
    static class Node { final Node[] child = new Node[2]; String route; }

    static final Node root = new Node();

    static long parse(String ip) {
        long n = 0;
        for (String part : ip.split("\\.")) n = n * 256 + Integer.parseInt(part);
        return n;
    }

    static int bit(long n, int i) { return (int) (n >> (31 - i) & 1); }  // bit 0 is on the left

    static void put(String cidr, String route) {            // route null = withdraw
        String[] p = cidr.split("/");
        long ip = parse(p[0]);
        Node node = root;
        for (int i = 0; i < Integer.parseInt(p[1]); i++) {
            int b = bit(ip, i);
            if (node.child[b] == null) node.child[b] = new Node();
            node = node.child[b];
        }
        node.route = route == null ? null : route + " (/" + p[1] + ")";
    }

    static void look(String target) {
        long ip = parse(target);
        String best = root.route;
        int steps = 0;
        for (Node n = root.child[bit(ip, 0)]; n != null; ) {
            steps++;
            if (n.route != null) best = n.route;            // deeper = more specific
            n = steps < 32 ? n.child[bit(ip, steps)] : null;
        }
        System.out.println(target + " -> " + (best == null ? "unreachable" : best)
            + ", " + steps + " steps");
    }

    public static void main(String[] args) {
        put("10.7.96.0/19", "payment");                     // the order does not matter
        put("0.0.0.0/0", "internet");
        put("10.7.0.0/16", "shop");
        put("10.0.0.0/8", "office");
        for (String ip : new String[] {"10.7.100.4", "10.7.200.1", "10.9.1.1", "198.51.100.9"})
            look(ip);
        put("10.7.96.0/19", null);
        System.out.println("payment withdrawn");
        look("10.7.100.4");
        put("0.0.0.0/0", null);
        System.out.println("default withdrawn");
        look("198.51.100.9");
    }
}
```

```cpp
#include <cstdint>
#include <iostream>
#include <memory>
#include <sstream>
#include <string>

using std::string;
struct Node { std::unique_ptr<Node> child[2]; string route; };   // empty route = none

Node root;

uint32_t parse(const string& ip) {
    std::istringstream in(ip);
    uint32_t n = 0;
    for (string part; std::getline(in, part, '.');) n = n * 256 + uint32_t(std::stoul(part));
    return n;
}

int bit(uint32_t n, int i) { return n >> (31 - i) & 1; }         // bit 0 is on the left

void put(const string& cidr, const string& route) {              // empty route = withdraw
    auto cut = cidr.find('/');
    uint32_t ip = parse(cidr.substr(0, cut));
    string size = cidr.substr(cut + 1);
    Node* node = &root;
    for (int i = 0; i < std::stoi(size); i++) {
        auto& next = node->child[bit(ip, i)];
        if (!next) next = std::make_unique<Node>();
        node = next.get();
    }
    node->route = route.empty() ? "" : route + " (/" + size + ")";
}

void look(const string& target) {
    uint32_t ip = parse(target);
    string best = root.route;
    int steps = 0;
    const Node* node = root.child[bit(ip, 0)].get();
    while (node) {
        steps++;
        if (!node->route.empty()) best = node->route;            // deeper = more specific
        node = steps < 32 ? node->child[bit(ip, steps)].get() : nullptr;
    }
    std::cout << target << " -> " << (best.empty() ? "unreachable" : best)
              << ", " << steps << " steps\n";
}

int main() {
    put("10.7.96.0/19", "payment");                              // the order does not matter
    put("0.0.0.0/0", "internet");
    put("10.7.0.0/16", "shop");
    put("10.0.0.0/8", "office");
    for (auto ip : {"10.7.100.4", "10.7.200.1", "10.9.1.1", "198.51.100.9"}) look(ip);
    put("10.7.96.0/19", "");
    std::cout << "payment withdrawn\n";
    look("10.7.100.4");
    put("0.0.0.0/0", "");
    std::cout << "default withdrawn\n";
    look("198.51.100.9");
}
```

```go
package main

import (
	"fmt"
	"strconv"
	"strings"
)

type node struct {
	child [2]*node
	route string // empty = none
}

var root = &node{}

func parse(ip string) (n uint32) {
	for _, part := range strings.Split(ip, ".") {
		v, _ := strconv.Atoi(part)
		n = n*256 + uint32(v)
	}
	return n
}

func bit(n uint32, i int) uint32 { return n >> (31 - i) & 1 } // bit 0 is on the left

func put(cidr, route string) { // empty route = withdraw
	ip, size, _ := strings.Cut(cidr, "/")
	bits, _ := strconv.Atoi(size)
	n := root
	for i := 0; i < bits; i++ {
		b := bit(parse(ip), i)
		if n.child[b] == nil {
			n.child[b] = &node{}
		}
		n = n.child[b]
	}
	if route != "" {
		route += " (/" + size + ")"
	}
	n.route = route
}

func look(target string) {
	ip, best, steps := parse(target), "unreachable", 0
	for n := root; n != nil; steps++ {
		if n.route != "" {
			best = n.route // deeper = more specific
		}
		if steps == 32 {
			break
		}
		if n = n.child[bit(ip, steps)]; n == nil {
			break
		}
	}
	fmt.Printf("%s -> %s, %d steps\n", target, best, steps)
}

func main() {
	put("10.7.96.0/19", "payment") // the order does not matter
	put("0.0.0.0/0", "internet")
	put("10.7.0.0/16", "shop")
	put("10.0.0.0/8", "office")
	for _, ip := range []string{"10.7.100.4", "10.7.200.1", "10.9.1.1", "198.51.100.9"} {
		look(ip)
	}
	put("10.7.96.0/19", "")
	fmt.Println("payment withdrawn")
	look("10.7.100.4")
	put("0.0.0.0/0", "")
	fmt.Println("default withdrawn")
	look("198.51.100.9")
}
```

```js
const makeNode = () => ({ child: [null, null], route: null });
const root = makeNode();

const parse = ip => ip.split('.').reduce((n, part) => n * 256 + Number(part), 0);
const bit = (n, i) => n >>> (31 - i) & 1;           // bit 0 is the first one on the left

function put(cidr, route) {                         // route null = withdraw
  const [ip, size] = cidr.split('/');
  let node = root;
  for (let i = 0; i < Number(size); i++) node = node.child[bit(parse(ip), i)] ??= makeNode();
  node.route = route && `${route} (/${size})`;
}

function look(target) {
  const ip = parse(target);
  let best = root.route, steps = 0, node = root.child[bit(ip, 0)];
  while (node) {
    steps++;
    best = node.route ?? best;                      // deeper = more specific
    node = steps < 32 ? node.child[bit(ip, steps)] : null;
  }
  console.log(`${target} -> ${best ?? 'unreachable'}, ${steps} steps`);
}

put('10.7.96.0/19', 'payment');                     // the order does not matter
put('0.0.0.0/0', 'internet');
put('10.7.0.0/16', 'shop');
put('10.0.0.0/8', 'office');
for (const ip of ['10.7.100.4', '10.7.200.1', '10.9.1.1', '198.51.100.9']) look(ip);
put('10.7.96.0/19', null);
console.log('payment withdrawn');
look('10.7.100.4');
put('0.0.0.0/0', null);
console.log('default withdrawn');
look('198.51.100.9');
```

```output
10.7.100.4 -> payment (/19), 19 steps
10.7.200.1 -> shop (/16), 16 steps
10.9.1.1 -> office (/8), 12 steps
198.51.100.9 -> internet (/0), 0 steps
payment withdrawn
10.7.100.4 -> shop (/16), 19 steps
default withdrawn
198.51.100.9 -> unreachable, 0 steps
```

**What differs between the languages.** C++ frees the whole tree by itself, because each node owns its children through `unique_ptr`. JavaScript has two right shifts. `>>` treats a large address as a negative number, and `>>>` does not. Here both give the same result, because `& 1` keeps only one bit, but without this mask `>>` would be wrong. For real work, Go has the type `netip.Prefix`, and Python has `ipaddress`, but neither standard library has a table with longest match.

## What goes wrong
- **The answer takes a different way.** The request reaches the server, but the server has another default gateway for the way back. A [[firewall]] there never saw the first packet and drops the answer. Always check the route in **both** directions.
- **A route is more specific, but dead.** A static /24 through a broken VPN wins over a healthy /16. Longest match knows nothing about health. The table does not notice when a device far behind the next hop fails.
- **A loop.** Router A has a default route to B, and B has one to A. Packets for unknown addresses go back and forth until the TTL is 0. In `traceroute` you see the same two addresses again and again.
- **The machine does not forward.** A Linux server with two network cards is not a router by default. `net.ipv4.ip_forward` is 0. Container tools and VPN servers must set it to 1.
- **A network disappears from BGP.** On 4 October 2021, a wrong maintenance command cut the internal network between Facebook's data centres. Its DNS servers could no longer reach them and, as designed, withdrew their own BGP routes. The DNS servers ran, but nobody could reach them. The outage lasted about six hours.

## One level deeper
**Linux has more than one table.** `ip rule` lists the rules that choose a table, and `ip route` shows only the table called `main`. VPNs and some container networks add rules. So do not read the table and guess. Ask the kernel: `ip route get 10.7.100.4` shows the real decision.

**Two halves beat a whole.** A VPN client wants all your traffic, but it should not delete your default route. OpenVPN can add `0.0.0.0/1` and `128.0.0.0/1`. Together they cover every address, and each is more specific than `/0`. When the VPN ends, the two routes vanish and the old one works again.

**Metrics come second.** The metric, or cost, compares only entries with the **same** prefix. If the cost is equal too, routers share the traffic over several paths (ECMP). They choose a path with a hash, so that one connection stays on one path. By default, Linux uses only the addresses for this hash and not the ports (`fib_multipath_hash_policy` = 0). One pair of machines then never uses more than one path.

**Tables must be fast and have a limit.** Linux uses a compressed trie that skips bits without a branch. Large routers use special memory, called TCAM, that compares all entries at once. It has a fixed size. In August 2014 the internet table passed 512,000 entries, and some older routers ran out of space and became slow.

**BGP trusts its neighbours.** A network can announce blocks of others by mistake. With RPKI, owners sign which network may announce a block, and others refuse the rest.

## Check yourself
? A table has 10.0.0.0/8 and 10.7.0.0/16. Which one is used for 10.7.3.3, and does the order matter?
! The /16, because it has the longer matching prefix. The order does not matter. This is different from most firewall rule lists, where the first match wins.

? What does a router do with a packet if no entry matches?
! It drops the packet and normally sends an ICMP message "destination unreachable" back. With a default route this case cannot happen, because /0 matches every address.

? What changes in a packet at each router, and what stays?
! The frame with its MAC addresses is new, the TTL is 1 lower, and the header checksum is corrected. The two IP addresses stay, unless [[nat]] is used.

? Why does BGP sometimes send traffic a long way round?
! It compares policy and the number of networks on the path. It does not measure delay or load. A path through two very large networks counts as shorter than one through three small ones nearby.

? After a new VPN was connected, one internal service is unreachable, and all others work. What do you check?
! Run `ip route get` with the address of the service. Probably the VPN added a more specific route that contains this address, for example because both sides use the same private range. Then check the way back from the service.
