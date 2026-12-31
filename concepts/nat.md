short: NAT rewrites the addresses of packets on their way, so that many private machines can share one public address. Connection tracking is the table that remembers each rewrite and sends the answers back to the right machine.
lessons: networks/19, networks/1, networks/10
---
## In plain words
A company has one phone number, and the front desk makes the calls for everyone. Ana wants to call a supplier. The desk dials for her and writes in a notebook: "Line 7 belongs to Ana's call with this supplier". When the supplier calls back on line 7, the desk looks into the notebook and connects Ana. If a stranger calls on a line without an entry, the desk does not know whom he wants and hangs up.

**NAT** (network address translation) is this desk for packets. It replaces the private address and port of the sender with its own public ones. The notebook is **connection tracking**, in Linux called **conntrack**.

## Why it exists
IPv4 has about 4.3 billion addresses, far too few for all phones, laptops and servers. So homes, offices and cloud networks use private addresses such as `10.0.1.5`. Millions of networks use the same ones. A server on the internet cannot answer to `10.0.1.5`, because no router there has a way to it.

NAT gives such a machine a borrowed public address, only for the time of the connection.

The price is memory. A normal router looks at each packet alone and forgets it. A NAT router must remember every connection.

## How it works
A [[tcp-connection]] is identified by four values: source address, source port, target address, target port. NAT changes the first two on the way out.

```seq
Laptop -> NAT router: 10.0.1.5 port 51000 to server 443
note: No row yet. Check the rules, choose a public port, write a row
NAT router -> Server: 203.0.113.9 port 51000 to server 443
Server --> NAT router: to 203.0.113.9 port 51000
note: Row found. Write the old address back
NAT router --> Laptop: to 10.0.1.5 port 51000
```

1. **First packet.** There is no row, so the rules decide if it may pass and which address it gets. Linux keeps the source port if that is possible, and chooses another one if not.
2. **The row** is stored under two keys: how packets look on the way out, and how the answers will look. Both searches use a [[hash-table]].
3. **Later packets** find the row. The rules are not asked again. Addresses, ports and checksums are rewritten.
4. **The end.** Each row has a timer that starts again with each packet. When it runs out, the row is deleted. Nobody tells the two ends.

There are two directions of NAT:

| Name | Changes | Typical use |
|---|---|---|
| SNAT (masquerade) | the source | Private machines call the internet |
| DNAT (port forwarding) | the target | Port 8080 of a host leads to a container, one service address leads to many servers |

Docker uses both. `docker run -p 8080:80` creates a DNAT rule, and calls from a container to the outside use SNAT. See [[container-network]].

## Worked example
Two laptops behind `203.0.113.9` use the same source port by chance. The server S is `198.51.100.7:443`, the server T is `192.0.2.8:443`.

| Inside | Target | Public port | Why |
|---|---|---|---|
| 10.0.1.5:51000 | S | 51000 | free, so it is kept |
| 10.0.1.6:51000 | S | 40001 | 51000 to S is taken |
| 10.0.1.6:51000 | T | 51000 | the target is different, so answers cannot be mixed up |

The third line is the important one. One public port can be used many times, once for each target. So the limit is not "65,000 connections". It is about **65,000 connections to the same target address and port**.

Now calculate when it hurts. A NAT router may use the ports from 1024 to 65535, which are 64,512. A service calls one payment API with a new connection for each order. After the end, a row stays for 120 seconds in the state TIME_WAIT.

64,512 / 120 = about **538 new connections per second**. Above this rate no port is free, although the connections themselves live only milliseconds. (Newer Linux kernels can reuse such closing rows, but many other devices cannot.) With a [[connection-pool]] the same service needs perhaps 50 connections in total.

## In code
This is a simulation of a NAT router with one public address. It has only two spare ports, so that you can see them run out. The time is a plain number, and a row dies after 350 seconds without a packet.

```python
S, T = "198.51.100.7:443", "192.0.2.8:443"
SPARE, IDLE = (40001, 40002), 350
by_inside = {}      # (inside, remote) -> row, for packets on the way out
by_public = {}      # (public port, remote) -> row, for the answers

def alive(row, now):
    return row is not None and now - row["seen"] <= IDLE

def out(now, inside, remote):
    row = by_inside.get((inside, remote))
    if not alive(row, now):
        own = int(inside.split(":")[1])                     # try to keep the source port
        for port in (own, *SPARE):
            if not alive(by_public.get((port, remote)), now):
                row = {"inside": inside, "port": port}
                break
        else:
            print(f"t={now} out {inside} > {remote}: dropped, no port free")
            return
        by_inside[inside, remote] = by_public[row["port"], remote] = row
    row["seen"] = now                                       # every packet restarts the timer
    print(f"t={now} out {inside} > {remote}: public port {row['port']}")

def back(now, remote, port):
    row = by_public.get((port, remote))
    if alive(row, now):
        row["seen"] = now
        print(f"t={now} in  {remote} > port {port}: to {row['inside']}")
    else:
        print(f"t={now} in  {remote} > port {port}: dropped, no row")

out(0, "10.0.1.5:51000", S)
out(1, "10.0.1.6:51000", S)
out(2, "10.0.1.6:51000", T)               # same public port, other target
back(3, S, 40001)
back(4, T, 40001)                         # T never got a packet from this port
out(5, "10.0.1.7:51000", S)
out(6, "10.0.1.8:51000", S)
out(300, "10.0.1.5:51000", S)             # a keepalive
back(500, S, 51000)
back(500, S, 40001)                       # quiet since t=3
```

```java
import java.util.*;

public class Main {
    record Key(String address, String remote) {}
    static class Row { String inside; int port, seen; }

    static final String S = "198.51.100.7:443", T = "192.0.2.8:443";
    static final int IDLE = 350;
    static final Map<Key, Row> byInside = new HashMap<>();  // for packets on the way out
    static final Map<Key, Row> byPublic = new HashMap<>();  // for the answers

    static boolean alive(Row r, int now) { return r != null && now - r.seen <= IDLE; }

    static Row create(int now, String inside, String remote) {
        int own = Integer.parseInt(inside.split(":")[1]);   // try to keep the source port
        for (int port : new int[] {own, 40001, 40002}) {
            var key = new Key("" + port, remote);
            if (alive(byPublic.get(key), now)) continue;
            var row = new Row();
            row.inside = inside;
            row.port = port;
            byPublic.put(key, row);
            byInside.put(new Key(inside, remote), row);
            return row;
        }
        return null;
    }

    static void out(int now, String inside, String remote) {
        Row row = byInside.get(new Key(inside, remote));
        if (!alive(row, now)) row = create(now, inside, remote);
        if (row != null) row.seen = now;                    // every packet restarts the timer
        System.out.println("t=" + now + " out " + inside + " > " + remote + ": "
            + (row == null ? "dropped, no port free" : "public port " + row.port));
    }

    static void back(int now, String remote, int port) {
        Row row = byPublic.get(new Key("" + port, remote));
        boolean found = alive(row, now);
        if (found) row.seen = now;
        System.out.println("t=" + now + " in  " + remote + " > port " + port + ": "
            + (found ? "to " + row.inside : "dropped, no row"));
    }

    public static void main(String[] args) {
        out(0, "10.0.1.5:51000", S);
        out(1, "10.0.1.6:51000", S);
        out(2, "10.0.1.6:51000", T);      // same public port, other target
        back(3, S, 40001);
        back(4, T, 40001);                // T never got a packet from this port
        out(5, "10.0.1.7:51000", S);
        out(6, "10.0.1.8:51000", S);
        out(300, "10.0.1.5:51000", S);    // a keepalive
        back(500, S, 51000);
        back(500, S, 40001);              // quiet since t=3
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <memory>
#include <string>
#include <utility>

using std::string;
struct Row { string inside; int port, seen; };
using RowPtr = std::shared_ptr<Row>;      // both tables lead to the same row

const string S = "198.51.100.7:443", T = "192.0.2.8:443";
const int IDLE = 350;
std::map<std::pair<string, string>, RowPtr> by_inside;   // for packets on the way out
std::map<std::pair<int, string>, RowPtr> by_public;      // for the answers

bool alive(const RowPtr& r, int now) { return r && now - r->seen <= IDLE; }

RowPtr create(int now, const string& inside, const string& remote) {
    int own = std::stoi(inside.substr(inside.find(':') + 1));   // try to keep the source port
    for (int port : {own, 40001, 40002}) {
        auto& place = by_public[{port, remote}];
        if (alive(place, now)) continue;
        place = std::make_shared<Row>(Row{inside, port, now});
        return by_inside[{inside, remote}] = place;
    }
    return nullptr;
}

void out(int now, const string& inside, const string& remote) {
    RowPtr row = by_inside[{inside, remote}];
    if (!alive(row, now)) row = create(now, inside, remote);
    if (row) row->seen = now;             // every packet restarts the timer
    std::cout << "t=" << now << " out " << inside << " > " << remote << ": "
              << (row ? "public port " + std::to_string(row->port) : "dropped, no port free")
              << "\n";
}

void back(int now, const string& remote, int port) {
    RowPtr row = by_public[{port, remote}];
    bool found = alive(row, now);
    if (found) row->seen = now;
    std::cout << "t=" << now << " in  " << remote << " > port " << port << ": "
              << (found ? "to " + row->inside : "dropped, no row") << "\n";
}

int main() {
    out(0, "10.0.1.5:51000", S);
    out(1, "10.0.1.6:51000", S);
    out(2, "10.0.1.6:51000", T);          // same public port, other target
    back(3, S, 40001);
    back(4, T, 40001);                    // T never got a packet from this port
    out(5, "10.0.1.7:51000", S);
    out(6, "10.0.1.8:51000", S);
    out(300, "10.0.1.5:51000", S);        // a keepalive
    back(500, S, 51000);
    back(500, S, 40001);                  // quiet since t=3
}
```

```go
package main

import (
	"fmt"
	"strconv"
	"strings"
)

const S, T, idle = "198.51.100.7:443", "192.0.2.8:443", 350

type row struct {
	inside     string
	port, seen int
}
type outKey struct{ inside, remote string }
type backKey struct {
	port   int
	remote string
}

var byInside = map[outKey]*row{}  // for packets on the way out
var byPublic = map[backKey]*row{} // for the answers

func (r *row) alive(now int) bool { return r != nil && now-r.seen <= idle }

func create(now int, inside, remote string) *row {
	_, p, _ := strings.Cut(inside, ":")
	own, _ := strconv.Atoi(p) // try to keep the source port
	for _, port := range []int{own, 40001, 40002} {
		if byPublic[backKey{port, remote}].alive(now) {
			continue
		}
		r := &row{inside, port, now}
		byPublic[backKey{port, remote}] = r
		byInside[outKey{inside, remote}] = r
		return r
	}
	return nil
}

func out(now int, inside, remote string) {
	r := byInside[outKey{inside, remote}]
	if !r.alive(now) {
		r = create(now, inside, remote)
	}
	result := "dropped, no port free"
	if r != nil {
		r.seen = now // every packet restarts the timer
		result = fmt.Sprint("public port ", r.port)
	}
	fmt.Printf("t=%d out %s > %s: %s\n", now, inside, remote, result)
}

func back(now int, remote string, port int) {
	r, result := byPublic[backKey{port, remote}], "dropped, no row"
	if r.alive(now) {
		r.seen = now
		result = "to " + r.inside
	}
	fmt.Printf("t=%d in  %s > port %d: %s\n", now, remote, port, result)
}

func main() {
	out(0, "10.0.1.5:51000", S)
	out(1, "10.0.1.6:51000", S)
	out(2, "10.0.1.6:51000", T) // same public port, other target
	back(3, S, 40001)
	back(4, T, 40001) // T never got a packet from this port
	out(5, "10.0.1.7:51000", S)
	out(6, "10.0.1.8:51000", S)
	out(300, "10.0.1.5:51000", S) // a keepalive
	back(500, S, 51000)
	back(500, S, 40001) // quiet since t=3
}
```

```js
const S = '198.51.100.7:443', T = '192.0.2.8:443', IDLE = 350;
const byInside = new Map();   // "inside remote" -> row, for packets on the way out
const byPublic = new Map();   // "public port remote" -> row, for the answers

const alive = (row, now) => row !== undefined && now - row.seen <= IDLE;

function create(now, inside, remote) {
  const own = Number(inside.split(':')[1]);            // try to keep the source port
  const port = [own, 40001, 40002].find(p => !alive(byPublic.get(`${p} ${remote}`), now));
  if (port === undefined) return undefined;
  const row = { inside, port, seen: now };
  byPublic.set(`${port} ${remote}`, row);
  byInside.set(`${inside} ${remote}`, row);
  return row;
}

function out(now, inside, remote) {
  let row = byInside.get(`${inside} ${remote}`);
  if (!alive(row, now)) row = create(now, inside, remote);
  if (row) row.seen = now;                             // every packet restarts the timer
  const result = row ? `public port ${row.port}` : 'dropped, no port free';
  console.log(`t=${now} out ${inside} > ${remote}: ${result}`);
}

function back(now, remote, port) {
  const row = byPublic.get(`${port} ${remote}`), found = alive(row, now);
  if (found) row.seen = now;
  const result = found ? `to ${row.inside}` : 'dropped, no row';
  console.log(`t=${now} in  ${remote} > port ${port}: ${result}`);
}

out(0, '10.0.1.5:51000', S);
out(1, '10.0.1.6:51000', S);
out(2, '10.0.1.6:51000', T);              // same public port, other target
back(3, S, 40001);
back(4, T, 40001);                        // T never got a packet from this port
out(5, '10.0.1.7:51000', S);
out(6, '10.0.1.8:51000', S);
out(300, '10.0.1.5:51000', S);            // a keepalive
back(500, S, 51000);
back(500, S, 40001);                      // quiet since t=3
```

```output
t=0 out 10.0.1.5:51000 > 198.51.100.7:443: public port 51000
t=1 out 10.0.1.6:51000 > 198.51.100.7:443: public port 40001
t=2 out 10.0.1.6:51000 > 192.0.2.8:443: public port 51000
t=3 in  198.51.100.7:443 > port 40001: to 10.0.1.6:51000
t=4 in  192.0.2.8:443 > port 40001: dropped, no row
t=5 out 10.0.1.7:51000 > 198.51.100.7:443: public port 40002
t=6 out 10.0.1.8:51000 > 198.51.100.7:443: dropped, no port free
t=300 out 10.0.1.5:51000 > 198.51.100.7:443: public port 51000
t=500 in  198.51.100.7:443 > port 51000: to 10.0.1.5:51000
t=500 in  198.51.100.7:443 > port 40001: dropped, no row
```

**What differs between the languages.** The key has two parts. Python tuples, Java records and Go structs compare by value, so they work as keys. In JavaScript a `Map` compares objects by identity: two equal arrays are two different keys. That is why the program builds a text. In C++ `std::map` can order a `pair`, but `std::unordered_map` has no ready hash for it.

## What goes wrong
- **The idle connection dies in silence.** A program holds a database connection open and calculates for ten minutes. An AWS NAT gateway forgets the row after 350 seconds. The next query fails with a reset or hangs. Send a TCP keepalive more often than the shortest timer on the path. The Linux default of two hours is too late.
- **The table is full.** Linux logs `nf_conntrack: table full, dropping packet`. Old connections continue and new ones time out, while the CPU has nothing to do. Compare `nf_conntrack_count` with `nf_conntrack_max`, and first look for connections that nobody reuses.
- **The ports run out.** Calls to **one** service fail, and calls to all others work. An AWS NAT gateway allows 55,000 connections to one target for each public address. Reuse connections, add public addresses, or use a private endpoint without NAT.
- **One address, many people.** A rate limit of 100 requests per minute for each IP address blocks a whole school. Count per user or per token.

## One level deeper
**NAT is not a firewall.** It drops unknown packets from outside because it has no row for them, not because a rule forbids them. Port forwarding, or a router that a neighbour uses as its gateway, can change that. A stateful [[firewall]] uses the same conntrack table but makes the decision on purpose. IPv6 needs no NAT, but it still needs the firewall.

**The table also explains rule changes.** In Linux, the `nat` rules are read only for the first packet of a connection. If you change a port forwarding, open connections keep the old target until their row is gone. `conntrack -D` deletes rows by hand.

**Two packets can want the same port at the same moment.** Linux chooses a port first and enters the row a little later. Two cores can choose the same one, and then one packet is dropped. The client repeats its SYN after one second, so you see a few connects that take slightly more than a second. The counter `insert_failed` in `conntrack -S` grows. The option `--random-fully` makes it much rarer.

**Peer-to-peer calls depend on the kind of NAT.** Some routers use the same public port for all targets. A helper server tells each user the port of the other. Both send first, so both routers have a row, and the packets get through. Others, like the program above when a port is taken, may give a new port for each target. Then the learned port is useless, and the call needs a relay.

**There may be two NATs in a row.** Many mobile providers put thousands of customers behind one address (carrier-grade NAT) and use `100.64.0.0/10` between them. Port forwarding on your own router does not help there.

## Check yourself
? How does the router know which laptop an answer belongs to?
! It looks up the public port together with the remote address and port. The row contains the inside address and port, and the router writes them back into the packet.

? Can two laptops behind one address use the same public port at the same time?
! Yes, if they talk to different targets. The key contains the target, so the answers stay different. For the same target address and port, each connection needs its own public port.

? Why can nobody on the internet open a connection to your laptop at home?
! Its private address has no route on the internet, and a new packet to the public address finds no row. The router does not know which machine is meant.

? Every night a job fails with "connection reset" after a calculation of ten minutes. On the test system without NAT it works. Why?
! The connection was quiet for longer than the idle timer of the NAT device. The row is gone, and the gateway answers the next packet with a reset. Turn on keepalive with an interval below the timer, or open the connection only when it is needed.

? One node cannot open connections to one external API, but other nodes can, and this node reaches other sites. What do you suspect?
! The ports for this one target are used up, and the node has a fixed share of ports or its own SNAT. Look for many rows in TIME_WAIT to the API. The repair is one shared client with keep-alive.
