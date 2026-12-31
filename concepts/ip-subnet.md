short: An IP address names one place in a network. The prefix length, such as /24, says how many of its first bits name the network. All addresses with the same first bits form a subnet, and they reach each other without a router.
lessons: networks/1, networks/6, networks/14
---
## In plain words
Think of a phone number with an area code. The first digits say which city, the rest says which phone in that city. If both phones have the same area code, the call stays in the city. If not, it goes to the long-distance exchange. No exchange needs a list of all phones in the world. It needs a list of cities.

An **IPv4 address** is a number of 32 bits, written as four numbers from 0 to 255. A **subnet** is a block of addresses that share their first bits. The notation `172.20.64.0/19` means: the first 19 bits are the network part, and the remaining 13 bits number the hosts. This notation is called **CIDR**.

## Why it exists
With plain addresses and no structure, every router would need one entry for every machine on earth. That is billions of entries. With blocks, one entry covers a whole company.

Blocks also set a border inside a company. Every machine must answer one question for each [[packet]] that it sends: "Is the target near me, so that I can send directly, or do I need the router?" The prefix answers it with one calculation, without asking anybody.

Until 1993 there were only three sizes: about 16 million, 65,536 or 256 addresses. A company with 1,000 machines took 65,536 and wasted most of them, or took several blocks of 256, and each one was a separate entry in the routers. CIDR allows every power of two.

## How it works
The **subnet mask** is another way to write the prefix: as many 1 bits as the prefix says, then only 0 bits. For /19 it is `255.255.224.0`. Two operations give everything else:

- **Network address** = address AND mask. All host bits become 0.
- **Last address** = network address OR inverted mask. All host bits become 1.

Here is the third number of `172.20.77.130/19`. The prefix ends inside it: 16 bits come before, so 3 of these 8 bits belong to the network.

```cells
Address 77: *0, *1, *0, 0, 1, 1, 0, 1
Mask 224: *1, *1, *1, 0, 0, 0, 0, 0
Network 64: *0, *1, *0, 0, 0, 0, 0, 0
Last 95: *0, *1, *0, 1, 1, 1, 1, 1
```

The number of addresses is 2^(32 - prefix). One step more in the prefix halves the block: a /19 has 8,192 addresses, a /20 has 4,096.

In a normal subnet, the first address names the network and the last one is the **broadcast** address, which reaches all hosts. So 8,190 are left for machines.

### What a host does with it
1. It has its own address and prefix, for example `172.20.77.130/19`.
2. For each target it calculates `target AND mask` and compares the result with its own network.
3. Equal: the target is on the same link. The host asks for its MAC address with ARP and sends directly. See [[arp-switching]].
4. Different: the host sends the packet to its default gateway. See [[routing]].

The target is never asked for **its** prefix. Each side uses only its own. This explains one of the failures below.

### Addresses with a special job
| Block | Use |
|---|---|
| 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16 | Private. Anyone may use them, nobody routes them on the internet |
| 100.64.0.0/10 | Shared space for providers that put many customers behind one address |
| 127.0.0.0/8 | This machine itself |
| 169.254.0.0/16 | Only on this link, chosen without a server |

Machines with private addresses reach the internet through [[nat]].

## Worked example
**Find the block by hand.** The address is `172.20.77.130/19`.

1. The prefix ends in the third number. The mask there is 224.
2. Block size = 256 - 224 = 32. Blocks start at 0, 32, 64, 96 and so on.
3. 77 lies between 64 and 96. The network is `172.20.64.0`.
4. The next block starts at `172.20.96.0`, so the last address is `172.20.95.255`.

**Plan a cloud network.** You own `10.40.0.0/16` and need three zones, each with one large private subnet and one small public one. A /19 takes 3 bits more than a /16, so the block has room for 2^3 = 8 of them.

| Subnet | Range | Use |
|---|---|---|
| 10.40.0.0/19 | 10.40.0.0 to 10.40.31.255 | Private, zone A |
| 10.40.32.0/19 | 10.40.32.0 to 10.40.63.255 | Private, zone B |
| 10.40.64.0/19 | 10.40.64.0 to 10.40.95.255 | Private, zone C |
| 10.40.96.0/24, .97.0/24, .98.0/24 | 256 addresses each | Public, zones A to C |
| 10.40.128.0/17 | 32,768 addresses | Free for later |

The three small blocks come from the fourth /19. Leave free space, because an existing subnet in AWS cannot be made larger. Google Cloud can expand one, but only if the addresses next to it are free.

## In code
The program treats an address as one 32-bit number. It finds the borders of a block, decides like a host, and tests if two blocks overlap.

```python
def parse(ip):
    n = 0
    for part in ip.split("."):
        n = n << 8 | int(part)
    return n

def text(n):
    return ".".join(str(n >> s & 255) for s in (24, 16, 8, 0))

def mask(bits):
    return 0xFFFFFFFF << (32 - bits) & 0xFFFFFFFF    # cut off what is above 32 bits

def block(cidr):
    ip, bits = cidr.split("/")
    m = mask(int(bits))
    first = parse(ip) & m
    return first, first | ~m & 0xFFFFFFFF, m

def describe(cidr):
    first, last, m = block(cidr)
    print(f"{cidr}: mask {text(m)}, {text(first)} to {text(last)}, {last - first + 1} addresses")

def send(own, target):
    first, last, _ = block(own)
    way = "direct" if first <= parse(target) <= last else "to the gateway"
    print(f"{own} -> {target}: {way}")

def overlap(a, b):
    (a1, a2, _), (b1, b2, _) = block(a), block(b)
    print(f"{a} and {b}: {'overlap' if a1 <= b2 and b1 <= a2 else 'separate'}")

for c in ("172.20.77.130/19", "10.9.8.7/32", "10.9.8.7/0"):
    describe(c)
send("172.20.77.130/19", "172.20.90.5")
send("172.20.77.130/19", "172.20.96.1")
overlap("172.16.0.0/12", "172.17.0.0/16")
overlap("10.40.0.0/19", "10.40.32.0/19")
```

```java
public class Main {
    record Block(long first, long last, long mask) {}      // long: an int would be signed

    static long parse(String ip) {
        long n = 0;
        for (String part : ip.split("\\.")) n = n << 8 | Integer.parseInt(part);
        return n;
    }

    static String text(long n) {
        return (n >> 24 & 255) + "." + (n >> 16 & 255) + "." + (n >> 8 & 255) + "." + (n & 255);
    }

    static long mask(int bits) { return 0xFFFFFFFFL << (32 - bits) & 0xFFFFFFFFL; }

    static Block block(String cidr) {
        String[] p = cidr.split("/");
        long m = mask(Integer.parseInt(p[1])), first = parse(p[0]) & m;
        return new Block(first, first | ~m & 0xFFFFFFFFL, m);
    }

    static void describe(String cidr) {
        var b = block(cidr);
        System.out.println(cidr + ": mask " + text(b.mask) + ", " + text(b.first) + " to "
            + text(b.last) + ", " + (b.last - b.first + 1) + " addresses");
    }

    static void send(String own, String target) {
        var b = block(own);
        long t = parse(target);
        String way = b.first <= t && t <= b.last ? "direct" : "to the gateway";
        System.out.println(own + " -> " + target + ": " + way);
    }

    static void overlap(String x, String y) {
        Block a = block(x), b = block(y);
        boolean both = a.first <= b.last && b.first <= a.last;
        System.out.println(x + " and " + y + ": " + (both ? "overlap" : "separate"));
    }

    public static void main(String[] args) {
        for (String c : new String[] {"172.20.77.130/19", "10.9.8.7/32", "10.9.8.7/0"}) describe(c);
        send("172.20.77.130/19", "172.20.90.5");
        send("172.20.77.130/19", "172.20.96.1");
        overlap("172.16.0.0/12", "172.17.0.0/16");
        overlap("10.40.0.0/19", "10.40.32.0/19");
    }
}
```

```cpp
#include <cstdint>
#include <iostream>
#include <sstream>
#include <string>

using std::string;
struct Block { uint32_t first, last, mask; };

uint32_t parse(const string& ip) {
    std::istringstream in(ip);
    uint32_t n = 0;
    for (string part; std::getline(in, part, '.');) n = n << 8 | uint32_t(std::stoul(part));
    return n;
}

string text(uint32_t n) {
    return std::to_string(n >> 24) + "." + std::to_string(n >> 16 & 255) + "."
         + std::to_string(n >> 8 & 255) + "." + std::to_string(n & 255);
}

uint32_t mask(int bits) {                 // a shift by 32 is undefined for a 32-bit number
    return bits == 0 ? 0 : 0xFFFFFFFFu << (32 - bits);
}

Block block(const string& cidr) {
    auto cut = cidr.find('/');
    uint32_t m = mask(std::stoi(cidr.substr(cut + 1))), first = parse(cidr.substr(0, cut)) & m;
    return {first, first | ~m, m};
}

void describe(const string& cidr) {
    auto b = block(cidr);
    std::cout << cidr << ": mask " << text(b.mask) << ", " << text(b.first) << " to "
              << text(b.last) << ", " << uint64_t(b.last) - b.first + 1 << " addresses\n";
}

void send(const string& own, const string& target) {
    auto b = block(own);
    uint32_t t = parse(target);
    std::cout << own << " -> " << target << ": "
              << (b.first <= t && t <= b.last ? "direct" : "to the gateway") << "\n";
}

void overlap(const string& x, const string& y) {
    auto a = block(x), b = block(y);
    std::cout << x << " and " << y << ": "
              << (a.first <= b.last && b.first <= a.last ? "overlap" : "separate") << "\n";
}

int main() {
    for (auto c : {"172.20.77.130/19", "10.9.8.7/32", "10.9.8.7/0"}) describe(c);
    send("172.20.77.130/19", "172.20.90.5");
    send("172.20.77.130/19", "172.20.96.1");
    overlap("172.16.0.0/12", "172.17.0.0/16");
    overlap("10.40.0.0/19", "10.40.32.0/19");
}
```

```go
package main

import (
	"fmt"
	"strconv"
	"strings"
)

func parse(ip string) uint32 {
	var n uint32
	for _, part := range strings.Split(ip, ".") {
		v, _ := strconv.Atoi(part)
		n = n<<8 | uint32(v)
	}
	return n
}

func text(n uint32) string {
	return fmt.Sprintf("%d.%d.%d.%d", n>>24, n>>16&255, n>>8&255, n&255)
}

func block(cidr string) (first, last, mask uint32) {
	ip, size, _ := strings.Cut(cidr, "/")
	bits, _ := strconv.Atoi(size)
	mask = ^uint32(0) << (32 - bits) // a shift by 32 gives 0 in Go
	first = parse(ip) & mask
	return first, first | ^mask, mask
}

func describe(cidr string) {
	first, last, m := block(cidr)
	fmt.Printf("%s: mask %s, %s to %s, %d addresses\n",
		cidr, text(m), text(first), text(last), uint64(last)-uint64(first)+1)
}

func send(own, target string) {
	first, last, _ := block(own)
	way := "to the gateway"
	if t := parse(target); first <= t && t <= last {
		way = "direct"
	}
	fmt.Printf("%s -> %s: %s\n", own, target, way)
}

func overlap(a, b string) {
	a1, a2, _ := block(a)
	b1, b2, _ := block(b)
	result := "separate"
	if a1 <= b2 && b1 <= a2 {
		result = "overlap"
	}
	fmt.Printf("%s and %s: %s\n", a, b, result)
}

func main() {
	for _, c := range []string{"172.20.77.130/19", "10.9.8.7/32", "10.9.8.7/0"} {
		describe(c)
	}
	send("172.20.77.130/19", "172.20.90.5")
	send("172.20.77.130/19", "172.20.96.1")
	overlap("172.16.0.0/12", "172.17.0.0/16")
	overlap("10.40.0.0/19", "10.40.32.0/19")
}
```

```js
// ">>> 0" turns the signed result of a bit operation into a number from 0 to 2^32 - 1
const parse = ip => ip.split('.').reduce((n, part) => (n << 8 | Number(part)) >>> 0, 0);
const text = n => [24, 16, 8, 0].map(s => n >>> s & 255).join('.');
const mask = bits => bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;   // x << 32 is x

function block(cidr) {
  const [ip, bits] = cidr.split('/');
  const m = mask(Number(bits)), first = (parse(ip) & m) >>> 0;
  return { first, last: (first | ~m) >>> 0, m };
}

function describe(cidr) {
  const { first, last, m } = block(cidr);
  const size = last - first + 1;
  console.log(`${cidr}: mask ${text(m)}, ${text(first)} to ${text(last)}, ${size} addresses`);
}

function send(own, target) {
  const { first, last } = block(own), t = parse(target);
  console.log(`${own} -> ${target}: ${first <= t && t <= last ? 'direct' : 'to the gateway'}`);
}

function overlap(x, y) {
  const a = block(x), b = block(y);
  const both = a.first <= b.last && b.first <= a.last;
  console.log(`${x} and ${y}: ${both ? 'overlap' : 'separate'}`);
}

for (const c of ['172.20.77.130/19', '10.9.8.7/32', '10.9.8.7/0']) describe(c);
send('172.20.77.130/19', '172.20.90.5');
send('172.20.77.130/19', '172.20.96.1');
overlap('172.16.0.0/12', '172.17.0.0/16');
overlap('10.40.0.0/19', '10.40.32.0/19');
```

```output
172.20.77.130/19: mask 255.255.224.0, 172.20.64.0 to 172.20.95.255, 8192 addresses
10.9.8.7/32: mask 255.255.255.255, 10.9.8.7 to 10.9.8.7, 1 addresses
10.9.8.7/0: mask 0.0.0.0, 0.0.0.0 to 255.255.255.255, 4294967296 addresses
172.20.77.130/19 -> 172.20.90.5: direct
172.20.77.130/19 -> 172.20.96.1: to the gateway
172.16.0.0/12 and 172.17.0.0/16: overlap
10.40.0.0/19 and 10.40.32.0/19: separate
```

**What differs between the languages.** The prefix /0 is the trap, because the mask needs a shift by 32. In Go the result is 0, as you want. In JavaScript, and in Java with `int`, only the lowest 5 bits of the shift count, so a shift by 32 does nothing and /0 becomes /32. In C++ it is undefined behaviour. In real code use a library: `ipaddress` in Python, `net/netip` in Go.

## What goes wrong
- **Overlapping ranges.** The office uses `10.0.0.0/16`, and so does the cloud network. When you connect them, one address means two machines, and routing cannot decide. Docker is a frequent hidden case: its default network is `172.17.0.0/16`. If the company VPN uses the same range, a developer cannot reach those servers. Write one shared address plan.
- **A wrong prefix on one machine.** Server B has `10.1.5.30` with /16 in place of /24. It believes that `10.1.4.20` is on its own link, asks for it with ARP, and gets no answer. Its neighbours in `10.1.5.x` work. So "some targets work, others do not" is a reason to compare prefixes.
- **The subnet is full.** With several Kubernetes network plugins, each pod takes an address from the subnet. A /24 is then used up by a few large nodes. AWS also reserves 5 addresses in every subnet, so a /28 gives 11.
- **A firewall rule that is too wide.** `10.1.5.30/8` looks like one machine. The host bits are ignored, and the rule allows 16 million addresses. One machine is `/32`.

## One level deeper
**A subnet is really a route.** When you give an interface the address `172.20.77.130/19`, Linux adds the route `172.20.64.0/19 dev eth0` to its table. Step 2 above is not a special test. It is a normal route lookup that finds this entry. You can see it with `ip route`.

**The first and last address are a habit, not a law.** A link between two routers needs only two addresses. RFC 3021 allows a /31 there and uses both. Many container networks give each pod a /32: the pod has no neighbours at all, and everything goes through the host.

**Private does not mean protected.** The address block only says that internet routers do not carry it. A machine that is already inside can reach all others, unless a [[firewall]] stops it.

**IPv6 changes the question.** Addresses have 128 bits, and a normal subnet is almost always a /64. Nobody counts hosts any more. You count subnets: a site with a /56 has 2^8 = 256 of them. There is no broadcast address, because IPv6 uses multicast.

A very good answer also mentions **summarisation**: if one region owns `10.40.0.0/16`, all other regions need one route for it. Give out addresses in blocks by place, and the tables stay small.

## Check yourself
? What does /26 mean, and how many machines fit?
! The first 26 bits name the network, 6 bits remain. 2^6 = 64 addresses, and 62 for machines after the network and the broadcast address. AWS leaves 59.

? Are 10.3.18.9 and 10.3.35.9 in the same /20?
! No. The block size in the third number is 16. 18 lies in the block from 16 to 31, and 35 in the block from 32 to 47. They need a router.

? How do you test if two blocks overlap?
! Compare the borders: they overlap if each one starts before the other ends. With CIDR blocks there is a simpler view: two blocks are either separate, or one contains the other completely.

? A new server reaches every machine in its own rack, but nothing on the internet. Name two causes.
! The default gateway is missing or wrong, so only direct delivery works. Or the prefix is far too short, for example /0. Then the server believes that the whole internet is on its own link and never uses the gateway.
