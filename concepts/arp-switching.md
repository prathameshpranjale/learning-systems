short: ARP finds the hardware address (MAC) that belongs to an IP address on the same link. A switch then uses this address to send each frame only to the port where the target is connected.
lessons: networks/2, networks/9, networks/7
---
## In plain words
You are in an office and must bring a paper to "Ana Lopez". You know the name, but not the desk. So you call into the room: "Who is Ana Lopez?" Everybody hears it, only Ana answers: "Desk 14." You write it down, and next time you walk there directly. The porter at the door never asks anybody. He only watches who comes out of which corridor, and remembers it.

Your question is **ARP**: it turns an IP address into a **MAC address**, the 48-bit address of a network card. The porter is the **switch**: it learns which MAC address is behind which port. Both keep a table, and the two tables know nothing of each other.

## Why it exists
An IP [[packet]] travels inside a frame, and the frame needs the MAC address of the next device. But your program knows only an IP address. Something must connect the two. A list written by hand would be wrong after every new laptop.

The switch solves another problem. Its ancestor, the hub, copied every frame to all ports. All shared one line, and anybody could read everything. A switch gives each pair its own path, so many pairs can talk at full speed at the same moment.

## How it works
### ARP: from IP address to MAC address
1. The host decides if the target is in its own subnet (see [[ip-subnet]]). If not, it needs the MAC address of the **gateway**, not of the target.
2. It looks into its ARP table. A hit ends the search.
3. On a miss it sends a broadcast frame to `ff:ff:ff:ff:ff:ff`: "Who has 10.0.1.9? Tell 10.0.1.5."
4. Every machine on the link reads it. The owner answers directly, not by broadcast. It also notes the sender, because it will need that address for its reply.
5. The host stores the answer and sends the packet that waited.

### The switch: learn, forward, flood
A switch does two things with every frame:

- **Learn** from the source: "MAC aa came in at port 1".
- **Decide** by the target. Known: send to that one port. Unknown or broadcast: send to all other ports. This is **flooding**.

```seq
Laptop aa -> Switch: ARP request to all
note: Learn aa = port 1. A broadcast is always flooded
Switch -> Printer bb: request
Switch -> Gateway gg: request, ignored
Printer bb -> Switch: ARP reply to aa
note: Learn bb = port 2. aa is known
Switch -> Laptop aa: reply, port 1 only
```

Entries are removed when a MAC address was quiet for some time, 300 seconds by default on many switches and in the Linux bridge.

### VLANs: one switch, several networks
A **VLAN** is a number given to a port. A frame stays inside its VLAN, even when it is flooded. So VLAN 10 and VLAN 20 behave like two separate switches. On a cable between two switches, a tag of 4 bytes in the frame carries the number. To go from one VLAN to another, a packet needs a router.

## Worked example
A laptop (`10.0.1.5`, MAC aa) sends a packet to `8.8.8.8`. The gateway is `10.0.1.1` (MAC gg). The switch and the ARP table are empty.

| Frame | Source MAC | Target MAC | Target IP inside | Switch sends to |
|---|---|---|---|---|
| 1. ARP request | aa | all | asks for 10.0.1.1 | all other ports |
| 2. ARP reply | gg | aa | | port of aa |
| 3. The packet | aa | gg | **8.8.8.8** | port of gg |
| 4. Next packet | aa | gg | 8.8.8.8 | port of gg |

Look at frame 3. The MAC address says "gateway" and the IP address says "8.8.8.8". ARP never asks for `8.8.8.8`, because a broadcast does not leave the link.

## In code
This is a simulation of one switch with four ports. (A real switch looks up the VLAN and the MAC address together. The program leaves this out.) The camera has an address in the same subnet, but its port is in VLAN 20. After three sends, the switch forgets the printer while the laptop still remembers it.

```python
HOSTS = {1: ("10.0.1.5", "aa", 10), 2: ("10.0.1.9", "bb", 10),    # port: ip, mac, vlan
         3: ("10.0.1.1", "gg", 10), 4: ("10.0.1.77", "cc", 20)}
mac_table = {}      # in the switch: mac -> port
arp_table = {}      # in the laptop: ip -> mac

def switch(kind, port, target):
    _, source, vlan = HOSTS[port]
    mac_table[source] = port                                # learn from the source
    if target in mac_table:
        out = [mac_table[target]]
    else:                                                   # flood, but only in this VLAN
        out = [p for p in HOSTS if p != port and HOSTS[p][2] == vlan]
    print(f"  {kind} {source} -> {target}: port", *out)
    return out

def resolve(ip):
    if ip not in arp_table:
        for p in switch("ARP request", 1, "all"):
            if HOSTS[p][0] == ip:                           # only the owner answers
                switch("ARP reply", p, "aa")
                arp_table[ip] = HOSTS[p][1]
    return arp_table.get(ip)

def send(ip):
    print("laptop sends to", ip)
    next_hop = ip if ip.startswith("10.0.1.") else "10.0.1.1"
    mac = resolve(next_hop)
    if mac:
        switch("data", 1, mac)
    else:
        print("  no answer: no route to host")

send("10.0.1.9")
send("10.0.1.9")
send("8.8.8.8")
del mac_table["bb"]                                         # the printer was quiet too long
print("switch forgets bb")
send("10.0.1.9")
send("10.0.1.77")
```

```java
import java.util.*;

public class Main {
    record Host(String ip, String mac, int vlan) {}

    static final Host[] HOSTS = {null,                      // ports start at 1
        new Host("10.0.1.5", "aa", 10), new Host("10.0.1.9", "bb", 10),
        new Host("10.0.1.1", "gg", 10), new Host("10.0.1.77", "cc", 20)};
    static final Map<String, Integer> macTable = new HashMap<>();   // in the switch
    static final Map<String, String> arpTable = new HashMap<>();    // in the laptop

    static List<Integer> toSwitch(String kind, int port, String target) {
        Host from = HOSTS[port];
        macTable.put(from.mac(), port);                     // learn from the source
        var out = new ArrayList<Integer>();
        if (macTable.containsKey(target)) out.add(macTable.get(target));
        else for (int p = 1; p < HOSTS.length; p++)         // flood, but only in this VLAN
            if (p != port && HOSTS[p].vlan() == from.vlan()) out.add(p);
        var line = new StringBuilder("  " + kind + " " + from.mac() + " -> " + target + ": port");
        for (int p : out) line.append(" ").append(p);
        System.out.println(line);
        return out;
    }

    static String resolve(String ip) {
        if (!arpTable.containsKey(ip))
            for (int p : toSwitch("ARP request", 1, "all"))
                if (HOSTS[p].ip().equals(ip)) {             // only the owner answers
                    toSwitch("ARP reply", p, "aa");
                    arpTable.put(ip, HOSTS[p].mac());
                }
        return arpTable.get(ip);
    }

    static void send(String ip) {
        System.out.println("laptop sends to " + ip);
        String mac = resolve(ip.startsWith("10.0.1.") ? ip : "10.0.1.1");
        if (mac != null) toSwitch("data", 1, mac);
        else System.out.println("  no answer: no route to host");
    }

    public static void main(String[] args) {
        send("10.0.1.9");
        send("10.0.1.9");
        send("8.8.8.8");
        macTable.remove("bb");                              // the printer was quiet too long
        System.out.println("switch forgets bb");
        send("10.0.1.9");
        send("10.0.1.77");
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <string>
#include <unordered_map>
#include <vector>

using std::string;
struct Host { string ip, mac; int vlan; };

const std::map<int, Host> hosts{{1, {"10.0.1.5", "aa", 10}}, {2, {"10.0.1.9", "bb", 10}},
                                {3, {"10.0.1.1", "gg", 10}}, {4, {"10.0.1.77", "cc", 20}}};
std::unordered_map<string, int> mac_table;      // in the switch: mac -> port
std::unordered_map<string, string> arp_table;   // in the laptop: ip -> mac

std::vector<int> to_switch(const string& kind, int port, const string& target) {
    const Host& from = hosts.at(port);
    mac_table[from.mac] = port;                 // learn from the source
    std::vector<int> out;
    if (auto it = mac_table.find(target); it != mac_table.end()) {
        out.push_back(it->second);
    } else {                                    // flood, but only in this VLAN
        for (auto& [p, h] : hosts) if (p != port && h.vlan == from.vlan) out.push_back(p);
    }
    std::cout << "  " << kind << " " << from.mac << " -> " << target << ": port";
    for (int p : out) std::cout << " " << p;
    std::cout << "\n";
    return out;
}

string resolve(const string& ip) {
    if (!arp_table.contains(ip)) {
        for (int p : to_switch("ARP request", 1, "all")) {
            if (hosts.at(p).ip != ip) continue;     // only the owner answers
            to_switch("ARP reply", p, "aa");
            arp_table[ip] = hosts.at(p).mac;
        }
    }
    auto it = arp_table.find(ip);
    return it == arp_table.end() ? "" : it->second;
}

void send(const string& ip) {
    std::cout << "laptop sends to " << ip << "\n";
    string mac = resolve(ip.starts_with("10.0.1.") ? ip : "10.0.1.1");
    if (!mac.empty()) to_switch("data", 1, mac);
    else std::cout << "  no answer: no route to host\n";
}

int main() {
    send("10.0.1.9");
    send("10.0.1.9");
    send("8.8.8.8");
    mac_table.erase("bb");                      // the printer was quiet too long
    std::cout << "switch forgets bb\n";
    send("10.0.1.9");
    send("10.0.1.77");
}
```

```go
package main

import (
	"fmt"
	"strings"
)

type host struct {
	ip, mac string
	vlan    int
}

var hosts = []host{{}, // ports start at 1
	{"10.0.1.5", "aa", 10}, {"10.0.1.9", "bb", 10}, {"10.0.1.1", "gg", 10}, {"10.0.1.77", "cc", 20}}
var macTable = map[string]int{}    // in the switch: mac -> port
var arpTable = map[string]string{} // in the laptop: ip -> mac

func toSwitch(kind string, port int, target string) (out []int) {
	from := hosts[port]
	macTable[from.mac] = port // learn from the source
	if p, ok := macTable[target]; ok {
		out = append(out, p)
	} else {
		for p := 1; p < len(hosts); p++ { // flood, but only in this VLAN
			if p != port && hosts[p].vlan == from.vlan {
				out = append(out, p)
			}
		}
	}
	fmt.Printf("  %s %s -> %s: port %s\n", kind, from.mac, target, strings.Trim(fmt.Sprint(out), "[]"))
	return out
}

func resolve(ip string) (string, bool) {
	if _, ok := arpTable[ip]; !ok {
		for _, p := range toSwitch("ARP request", 1, "all") {
			if hosts[p].ip == ip { // only the owner answers
				toSwitch("ARP reply", p, "aa")
				arpTable[ip] = hosts[p].mac
			}
		}
	}
	mac, ok := arpTable[ip]
	return mac, ok
}

func send(ip string) {
	fmt.Println("laptop sends to", ip)
	nextHop := "10.0.1.1"
	if strings.HasPrefix(ip, "10.0.1.") {
		nextHop = ip
	}
	if mac, ok := resolve(nextHop); ok {
		toSwitch("data", 1, mac)
	} else {
		fmt.Println("  no answer: no route to host")
	}
}

func main() {
	send("10.0.1.9")
	send("10.0.1.9")
	send("8.8.8.8")
	delete(macTable, "bb") // the printer was quiet too long
	fmt.Println("switch forgets bb")
	send("10.0.1.9")
	send("10.0.1.77")
}
```

```js
const hosts = new Map([                         // port -> ip, mac, vlan
  [1, { ip: '10.0.1.5', mac: 'aa', vlan: 10 }], [2, { ip: '10.0.1.9', mac: 'bb', vlan: 10 }],
  [3, { ip: '10.0.1.1', mac: 'gg', vlan: 10 }], [4, { ip: '10.0.1.77', mac: 'cc', vlan: 20 }]]);
const macTable = new Map();                     // in the switch: mac -> port
const arpTable = new Map();                     // in the laptop: ip -> mac

function toSwitch(kind, port, target) {
  const from = hosts.get(port);
  macTable.set(from.mac, port);                 // learn from the source
  const out = macTable.has(target)
    ? [macTable.get(target)]                    // else flood, but only in this VLAN
    : [...hosts.keys()].filter(p => p !== port && hosts.get(p).vlan === from.vlan);
  console.log(`  ${kind} ${from.mac} -> ${target}: port`, ...out);
  return out;
}

function resolve(ip) {
  if (!arpTable.has(ip)) {
    for (const p of toSwitch('ARP request', 1, 'all')) {
      if (hosts.get(p).ip !== ip) continue;     // only the owner answers
      toSwitch('ARP reply', p, 'aa');
      arpTable.set(ip, hosts.get(p).mac);
    }
  }
  return arpTable.get(ip);
}

function send(ip) {
  console.log('laptop sends to', ip);
  const mac = resolve(ip.startsWith('10.0.1.') ? ip : '10.0.1.1');
  if (mac) toSwitch('data', 1, mac);
  else console.log('  no answer: no route to host');
}

send('10.0.1.9');
send('10.0.1.9');
send('8.8.8.8');
macTable.delete('bb');                          // the printer was quiet too long
console.log('switch forgets bb');
send('10.0.1.9');
send('10.0.1.77');
```

```output
laptop sends to 10.0.1.9
  ARP request aa -> all: port 2 3
  ARP reply bb -> aa: port 1
  data aa -> bb: port 2
laptop sends to 10.0.1.9
  data aa -> bb: port 2
laptop sends to 8.8.8.8
  ARP request aa -> all: port 2 3
  ARP reply gg -> aa: port 1
  data aa -> gg: port 3
switch forgets bb
laptop sends to 10.0.1.9
  data aa -> bb: port 2 3
laptop sends to 10.0.1.77
  ARP request aa -> all: port 2 3
  no answer: no route to host
```

**What differs between the languages.** The logic is the same, but "not found" is not. Python's `get` gives `None`, Java's gives `null`, JavaScript's gives `undefined`. In Go a missing key gives an empty string, so you need the second result `ok`. In C++ `arp_table[ip]` **inserts** an empty entry when the key is missing, and the next search would then be a false hit. That is why the program uses `find`.

## What goes wrong
- **Two machines with one IP address.** Both answer. Which answer a client keeps depends on timing and on its system, and it can change at the next question. Connections break at random moments. In the ARP table the MAC address for one IP changes from time to time.
- **A server was replaced, but some clients still talk to the old one.** Their ARP entry holds the old MAC address. A machine that takes over an address should send a **gratuitous ARP**, an announcement that nobody asked for. Failover tools such as keepalived do this.
- **The port is in the wrong VLAN.** The link light is on, the address is correct, and nobody answers. The last send in the program shows exactly this.
- **A false answer.** ARP has no proof of identity. An attacker on the same link can say "I am the gateway" and read all traffic. Managed switches can compare each answer with the addresses that the DHCP server gave out (Dynamic ARP Inspection). TLS keeps the content secret in any case.
- **A loop.** Someone connects two wall sockets with one cable. Ethernet frames have no TTL, so a broadcast circles and multiplies until the network stops. The Spanning Tree Protocol finds loops and blocks a port.

## One level deeper
**The two tables have different timers, and that matters.** Look at the send after "switch forgets bb". The laptop still knows the MAC address, so it asks nobody. The switch no longer knows the port, so it floods the data. On Cisco devices the defaults are 4 hours for ARP and 300 seconds for the MAC table. If a target receives much but its own frames take another way, the switch never learns it again, and a large stream goes to all ports for hours. The usual repair is to make the MAC timer at least as long as the ARP timer.

**Linux does not simply delete old entries.** After about 30 seconds an entry becomes `STALE`. It is still used, but Linux checks it soon after the next use, first by looking for signs of life such as TCP answers. Look at the states with `ip neigh`. The table holds 1,024 entries by default (`gc_thresh3`). A node that talks directly to thousands of pods can fill it, and then new neighbours fail.

**Large flat networks do not scale.** Every broadcast reaches every machine, and every CPU must look at it. So big data centres route between racks and keep each link small. Where machines need one common link anyway, an [[overlay-network]] simulates it.

**In a public cloud there is often no real broadcast.** In an AWS VPC, the platform knows all addresses and answers the ARP question itself. This is why some failover tricks with gratuitous ARP do not work there, and you must move the address with an API call.

IPv6 has no ARP. Neighbor Discovery does the same work with ICMPv6 and multicast, so fewer machines are disturbed.

## Check yourself
? What is the difference between the ARP table and the MAC table?
! The ARP table lives in hosts and routers and maps an IP address to a MAC address. The MAC table lives in the switch and maps a MAC address to a port. A simple switch does not look at IP addresses at all.

? Your laptop opens a page on a server in another country. Which IP address does it ask for with ARP?
! That of the default gateway. The server is not on the link, so its MAC address is neither reachable nor useful.

? A switch receives a frame for a MAC address that it does not know. What does it do, and how does it stop doing this?
! It floods the frame to all other ports of the VLAN. When the target sends any frame, the switch learns its port from the source address, and later frames go to one port only.

? connect() to a neighbour fails after about three seconds with "No route to host", but a wrong address on the internet takes much longer. Why?
! For a neighbour, the kernel sends three ARP questions, one second apart, and then knows that nobody is there. For a far address, the frame goes to the gateway successfully. Only the TCP timeout ends the wait, because no error comes back.

? A log server only receives UDP data, which arrives through a router, and sends almost nothing. Other machines on its VLAN see all that traffic. Explain it.
! The switch learns only from source addresses. The server is quiet, so its MAC entry expires after about 300 seconds. The router may keep its ARP entry for hours, so it asks nothing, and the server has no reason to answer. Until then every frame is flooded. Make the MAC timer at least as long as the ARP timer, or let the server send something regularly.
