short: A container has its own network stack. A virtual cable connects it to a virtual switch in the host, and address translation connects it to the rest of the world.
lessons: containers/12, networks/19, networks/20
---
## In plain words
Think of an office building. Each room has its own telephone with a short internal number. Rooms call each other directly. For a call to the city, the reception puts the number of the building in front. A visitor from outside calls the building, and the reception needs a list: "extension 8080 goes to room 2".

In **container networking**, the room is a container with its own network [[namespaces|namespace]]. The cable is a **veth pair**, the internal exchange is a **bridge**, and the reception is [[nat|NAT]] in the kernel of the host.

## Why it exists
Two programs on one machine cannot both listen on port 80 of the same address. With 30 containers you would have to give each program another port and write it into every configuration.

A **network namespace** solves this. It gives a group of processes its own interfaces, addresses, routes and ports. Now each container can use port 80. But a new namespace is empty. It has one interface, `lo`, which is switched off, and no way out. It is a computer without a network card.

So the container runtime must do what a technician does in an office: put in a card, connect a cable, give an address, and set the way out.

## How it works
When Docker starts a container on its default network, it does these steps:

1. It creates a network namespace and switches `lo` on.
2. It creates a **veth pair**, a virtual cable. A packet that enters one end leaves the other. One end goes into the container and is called `eth0`.
3. It connects the other end to `docker0`, a **bridge**. This is a switch made of software, see [[arp-switching]].
4. It gives `eth0` an address from the network `172.17.0.0/16`, and a default route to `172.17.0.1`, the address of the bridge.
5. It adds a NAT rule to the host for each published port. The rule for outgoing traffic exists since the network was created.

```graph
node api 172.17.0.2 0 0
node web 172.17.0.3 0 2
node Bridge docker0 1 1
node Routing and NAT 2 1
node Network card 3 1
node Outside 4 1 user
api 172.17.0.2 -> Bridge docker0: veth
web 172.17.0.3 -> Bridge docker0: veth
Bridge docker0 -> Routing and NAT
Routing and NAT -> Network card
Network card -> Outside
```

### Three paths
- **Container to container.** Both are on the same bridge, so the bridge delivers the frame. The addresses do not change.
- **Container to outside.** No router outside knows `172.17.0.2`. The host replaces the source address by its own. This rule is called **masquerade**.
- **Outside to container.** With `docker run -p 8080:80`, the host replaces the **destination**: its own port 8080 becomes port 80 of the container. This is a **published port**.

The kernel saves each change in a table, **conntrack**. The NAT rules are asked only for the **first** packet of a connection. All later packets, in both directions, follow the table. So no rule for answers is needed.

### Names
On a network that you create yourself, Docker runs a small DNS server at `127.0.0.11`. So `web` can find `db` by its name. The default bridge does not have this.

## Worked example
The host has the address `192.168.1.10`. A client in the same office network, `192.168.1.50`, opens `http://192.168.1.10:8080`, and `web` listens on port 80.

| Place | Source | Destination |
|---|---|---|
| Request arrives at the host | 192.168.1.50:50000 | 192.168.1.10:8080 |
| After the rule for port 8080 | 192.168.1.50:50000 | **172.17.0.3:80** |
| `web` answers | 172.17.0.3:80 | 192.168.1.50:50000 |
| conntrack changes it back | **192.168.1.10:8080** | 192.168.1.50:50000 |

The last line is necessary. The client opened a connection to `192.168.1.10:8080`. An answer from `172.17.0.3` would belong to no connection, and the client would reject it.

The change of the destination happens **before** the host decides where the packet goes. So the packet is not for the host any more. It is **forwarded**, like in a router. This explains a famous surprise: a [[firewall]] rule on the INPUT path, such as one from `ufw`, never sees it.

## In code
This is a simulation of the host's NAT with one table. `api` and `worker` use the same source port to the same server. Real kernels may choose another free port than the next one.

```python
HOST = "192.168.1.10"
published = {HOST + ":8080": "172.17.0.3:80"}
known = {}                              # a packet that we expect -> how to change it

def inside(end):
    return end.startswith("172.17.")

def packet(src, dst):
    if (src, dst) in known:             # not the first packet: no rule is asked
        new_src, new_dst = known[src, dst]
        why = "known connection"
    else:
        new_src, new_dst, why = src, published.get(dst, dst), "no change"
        if new_dst != dst:
            why = "published port"
        elif inside(src) and not inside(dst):
            port = int(src.split(":")[1])
            while (dst, f"{HOST}:{port}") in known:
                port += 1               # another container has this port to this server
            new_src, why = f"{HOST}:{port}", "masquerade"
        if why != "no change":
            known[src, dst] = (new_src, new_dst)    # later packets of this connection
            known[new_dst, new_src] = (dst, src)    # its answers
    to = "container" if inside(new_dst) else "host" if new_dst.startswith(HOST) else "outside"
    print(f"{src} > {dst}\n  {why}: {new_src} > {new_dst}, to {to}")

CLIENT, SERVER = "192.168.1.50:50000", "203.0.113.9:443"
packet(CLIENT, HOST + ":8080")
packet("172.17.0.3:80", CLIENT)
packet("172.17.0.2:40000", "172.17.0.3:80")
packet("172.17.0.2:40000", SERVER)      # api
packet("172.17.0.2:40000", SERVER)      # the same connection again
packet("172.17.0.4:40000", SERVER)      # worker, the same source port
packet(SERVER, HOST + ":40001")
packet(CLIENT, HOST + ":5432")          # nobody published this port
```

```java
import java.util.*;

public class Main {
    record Flow(String src, String dst) {}

    static final String HOST = "192.168.1.10";
    static final Map<String, String> published = Map.of(HOST + ":8080", "172.17.0.3:80");
    static final Map<Flow, Flow> known = new HashMap<>(); // expected packet -> its change

    static boolean inside(String end) { return end.startsWith("172.17."); }

    static void packet(String src, String dst) {
        String why = "known connection";
        Flow now = known.get(new Flow(src, dst));         // no rule is asked
        if (now == null) {
            why = "no change";
            now = new Flow(src, published.getOrDefault(dst, dst));
            if (!now.dst.equals(dst)) {
                why = "published port";
            } else if (inside(src) && !inside(dst)) {
                int port = Integer.parseInt(src.split(":")[1]);
                while (known.containsKey(new Flow(dst, HOST + ":" + port)))
                    port++;                               // another container has this port
                now = new Flow(HOST + ":" + port, dst);
                why = "masquerade";
            }
            if (!why.equals("no change")) {
                known.put(new Flow(src, dst), now);       // later packets of this connection
                known.put(new Flow(now.dst, now.src), new Flow(dst, src));       // its answers
            }
        }
        String to = inside(now.dst) ? "container" : now.dst.startsWith(HOST) ? "host" : "outside";
        System.out.println(src + " > " + dst);
        System.out.println("  " + why + ": " + now.src + " > " + now.dst + ", to " + to);
    }

    public static void main(String[] args) {
        String client = "192.168.1.50:50000", server = "203.0.113.9:443";
        packet(client, HOST + ":8080");
        packet("172.17.0.3:80", client);
        packet("172.17.0.2:40000", "172.17.0.3:80");
        packet("172.17.0.2:40000", server);               // api
        packet("172.17.0.2:40000", server);               // the same connection again
        packet("172.17.0.4:40000", server);               // worker, the same source port
        packet(server, HOST + ":40001");
        packet(client, HOST + ":5432");                   // nobody published this port
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <string>
#include <utility>

using Flow = std::pair<std::string, std::string>;       // source, destination

const std::string host = "192.168.1.10";
const std::map<std::string, std::string> published = {{host + ":8080", "172.17.0.3:80"}};
std::map<Flow, Flow> known;                             // expected packet -> how to change it

bool inside(const std::string& end) { return end.starts_with("172.17."); }

void packet(const std::string& src, const std::string& dst) {
    std::string why = "no change";
    Flow now{src, dst};
    if (auto it = known.find(now); it != known.end()) { // not the first packet: no rule
        now = it->second;
        why = "known connection";
    } else {
        if (auto rule = published.find(dst); rule != published.end()) {
            now.second = rule->second;
            why = "published port";
        } else if (inside(src) && !inside(dst)) {
            int port = std::stoi(src.substr(src.find(':') + 1));
            while (known.contains({dst, host + ":" + std::to_string(port)}))
                ++port;                                 // another container has this port
            now.first = host + ":" + std::to_string(port);
            why = "masquerade";
        }
        if (why != "no change") {
            known[{src, dst}] = now;                    // later packets of this connection
            known[{now.second, now.first}] = {dst, src};        // its answers
        }
    }
    const char* to = inside(now.second) ? "container"
                   : now.second.starts_with(host) ? "host" : "outside";
    std::cout << src << " > " << dst << "\n  " << why << ": "
              << now.first << " > " << now.second << ", to " << to << "\n";
}

int main() {
    const std::string client = "192.168.1.50:50000", server = "203.0.113.9:443";
    packet(client, host + ":8080");
    packet("172.17.0.3:80", client);
    packet("172.17.0.2:40000", "172.17.0.3:80");
    packet("172.17.0.2:40000", server);                 // api
    packet("172.17.0.2:40000", server);                 // the same connection again
    packet("172.17.0.4:40000", server);                 // worker, the same source port
    packet(server, host + ":40001");
    packet(client, host + ":5432");                     // nobody published this port
}
```

```go
package main

import (
	"fmt"
	"strings"
)

type flow struct{ src, dst string }

const host = "192.168.1.10"

var published = map[string]string{host + ":8080": "172.17.0.3:80"}
var known = map[flow]flow{} // a packet that we expect -> how to change it

func inside(end string) bool { return strings.HasPrefix(end, "172.17.") }

func packet(src, dst string) {
	now, why := flow{src, dst}, "no change"
	if back, ok := known[now]; ok { // not the first packet: no rule is asked
		now, why = back, "known connection"
	} else if target, ok := published[dst]; ok {
		now.dst, why = target, "published port"
	} else if inside(src) && !inside(dst) {
		var port int
		fmt.Sscan(src[strings.Index(src, ":")+1:], &port)
		for known[flow{dst, fmt.Sprint(host, ":", port)}] != (flow{}) {
			port++ // another container has this port to this server
		}
		now.src, why = fmt.Sprint(host, ":", port), "masquerade"
	}
	if why == "published port" || why == "masquerade" {
		known[flow{src, dst}] = now                    // later packets of this connection
		known[flow{now.dst, now.src}] = flow{dst, src} // its answers
	}
	to := "outside"
	if inside(now.dst) {
		to = "container"
	} else if strings.HasPrefix(now.dst, host) {
		to = "host"
	}
	fmt.Printf("%s > %s\n  %s: %s > %s, to %s\n", src, dst, why, now.src, now.dst, to)
}

func main() {
	client, server := "192.168.1.50:50000", "203.0.113.9:443"
	packet(client, host+":8080")
	packet("172.17.0.3:80", client)
	packet("172.17.0.2:40000", "172.17.0.3:80")
	packet("172.17.0.2:40000", server) // api
	packet("172.17.0.2:40000", server) // the same connection again
	packet("172.17.0.4:40000", server) // worker, the same source port
	packet(server, host+":40001")
	packet(client, host+":5432") // nobody published this port
}
```

```js
const HOST = '192.168.1.10';
const published = { [HOST + ':8080']: '172.17.0.3:80' };
const known = new Map();                // a packet that we expect -> how to change it

const inside = end => end.startsWith('172.17.');
const id = (src, dst) => src + ' > ' + dst; // text, because a Map compares arrays by identity

function packet(src, dst) {
  let now = known.get(id(src, dst));    // not the first packet: no rule is asked
  let why = 'known connection';
  if (!now) {
    now = [src, published[dst] ?? dst];
    why = 'no change';
    if (now[1] !== dst) {
      why = 'published port';
    } else if (inside(src) && !inside(dst)) {
      let port = Number(src.split(':')[1]);
      while (known.has(id(dst, `${HOST}:${port}`))) port++; // another container has this port
      now[0] = `${HOST}:${port}`;
      why = 'masquerade';
    }
    if (why !== 'no change') {
      known.set(id(src, dst), now);                  // later packets of this connection
      known.set(id(now[1], now[0]), [dst, src]);     // its answers
    }
  }
  const to = inside(now[1]) ? 'container' : now[1].startsWith(HOST) ? 'host' : 'outside';
  console.log(`${src} > ${dst}\n  ${why}: ${now[0]} > ${now[1]}, to ${to}`);
}

const client = '192.168.1.50:50000', server = '203.0.113.9:443';
packet(client, HOST + ':8080');
packet('172.17.0.3:80', client);
packet('172.17.0.2:40000', '172.17.0.3:80');
packet('172.17.0.2:40000', server);     // api
packet('172.17.0.2:40000', server);     // the same connection again
packet('172.17.0.4:40000', server);     // worker, the same source port
packet(server, HOST + ':40001');
packet(client, HOST + ':5432');         // nobody published this port
```

```output
192.168.1.50:50000 > 192.168.1.10:8080
  published port: 192.168.1.50:50000 > 172.17.0.3:80, to container
172.17.0.3:80 > 192.168.1.50:50000
  known connection: 192.168.1.10:8080 > 192.168.1.50:50000, to outside
172.17.0.2:40000 > 172.17.0.3:80
  no change: 172.17.0.2:40000 > 172.17.0.3:80, to container
172.17.0.2:40000 > 203.0.113.9:443
  masquerade: 192.168.1.10:40000 > 203.0.113.9:443, to outside
172.17.0.2:40000 > 203.0.113.9:443
  known connection: 192.168.1.10:40000 > 203.0.113.9:443, to outside
172.17.0.4:40000 > 203.0.113.9:443
  masquerade: 192.168.1.10:40001 > 203.0.113.9:443, to outside
203.0.113.9:443 > 192.168.1.10:40001
  known connection: 203.0.113.9:443 > 172.17.0.4:40000, to container
192.168.1.50:50000 > 192.168.1.10:5432
  no change: 192.168.1.50:50000 > 192.168.1.10:5432, to host
```

The last packet stays at the host itself, because no rule changed it. There, no program listens on 5432, so the client gets "connection refused".

**What differs between the languages.** The table needs a key of two parts. Tuples, records, pairs and Go structs compare by value. JavaScript needs a text as the key. Go returns an empty `flow` for a missing key, and the loop uses this to test if a port is free.

## What goes wrong
- **`localhost` does not reach the other container.** Each network namespace has its own `lo`. Use the name of the container on a common network.
- **The port is published, but the connection fails.** The program listens on `127.0.0.1` inside the container. The packet arrives at `eth0`, so nobody accepts it. Listen on `0.0.0.0`.
- **The database is open to the internet.** `-p 5432:5432` publishes on all addresses of the host and goes around `ufw`. Write `-p 127.0.0.1:5432:5432`, or do not publish at all.
- **Names do not work.** Both containers are on the default bridge. Create a network with `docker network create`.
- **Small answers arrive, large ones hang.** A VPN or an overlay on the path takes smaller packets than the bridge allows. Lower the [[mtu|MTU]] of the Docker network.

| Choose | When |
|---|---|
| Own bridge network | Several containers on one host. The normal case |
| `--network host` | Very many packets or ports, and you accept no isolation |
| `--network none` | A job that must not talk to anybody |
| [[overlay-network]] | Containers on several hosts must reach each other |

## One level deeper
**You can look at every part.** `iptables -t nat -S` shows the rules: `DNAT` for published ports, used before the routing decision, and `MASQUERADE` for outgoing packets, used after it. `ip link` on the host shows the veth ends, and `bridge link` shows which of them are ports of the bridge. In the container, the file `/sys/class/net/eth0/iflink` has the interface number of the other end. `nsenter -t PID -n ss -tln` shows the listening ports of a container that has no tools inside.

**`EXPOSE` opens nothing.** It is a note in the image, and only `docker run -P` uses it to publish ports. Before version 28, a machine in the same local network could sometimes reach unpublished ports: it needed a route to `172.17.0.0/16`, and the host had to forward packets and accept them in its FORWARD rules. Docker Engine 28 drops such packets by default.

**Kubernetes has another model.** Each Pod gets one address, and all its containers share one network namespace. Pods must reach each other **without NAT**, also between nodes. A plug-in (CNI) such as Calico, Cilium or Flannel builds this with routes or an overlay. The address of a Service often belongs to no interface at all. With kube-proxy in the usual mode, each node has rules that change this address to that of one ready Pod. It is the same trick as a published port. See [[service-discovery]].

**What it costs.** A packet passes through the network code of two namespaces, the bridge and conntrack. For a web service this is small compared with the work of the request. For very high packet rates it counts. The table is also a shared limit: when conntrack is full, the host drops new connections of all containers.

## Check yourself
? What is a veth pair?
! A virtual network cable with two ends. What enters one end leaves the other. One end is `eth0` in the container, the other is connected to the bridge of the host.

? Why can ten containers on one host all listen on port 80?
! Each has its own network namespace with its own ports and address. Only the published ports of the host must be different.

? The answer of a container leaves the host with the host's address, although no rule for it exists. How?
! conntrack saved the change when the request came in. It recognizes the answer and applies the reverse change.

? `curl http://localhost:80` works inside the container. From outside, the published port accepts nothing. What do you check?
! The address on which the program listens. `127.0.0.1:80` is reachable only from inside the same namespace. It must be `0.0.0.0:80`. Then check the mapping with `docker port` and a firewall in front of the host.
