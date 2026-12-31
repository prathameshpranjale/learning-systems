short: An overlay network is a virtual network on top of a real one. Each host packs the virtual frames into normal packets, so containers or VMs on many hosts seem to share one network.
lessons: networks/20, containers/12
---
## In plain words
A company has offices in two cities. Inside the company, letters carry only a room number, such as "room 12". The public post does not know these rooms. So the mail desk puts each letter into a bigger envelope with the street address of the other office. The desk there opens the envelope and brings the letter to room 12.

An **overlay network** does this with packets. The inner packet uses virtual addresses. The host wraps it in an outer packet with the real address of the other host. **VXLAN** is the best-known format for the envelope.

## Why it exists
A cloud runs machines of many customers on the same hardware. Two customers may both use the address `10.0.0.5`. A container platform wants an address for each container that does not depend on the physical network.

The older answer was to teach the physical network about each virtual network. With VLANs, every switch must know every VLAN, and the VLAN number has 12 bits, so there are only 4,094 usable networks. Without VLANs, every router needs a route to each group of containers.

An overlay turns this around. The real network, the **underlay**, only needs to carry packets between the hosts. It does this already. Everything virtual is known only to the hosts.

## How it works
Four words are enough:

- **VTEP**: the endpoint that wraps and unwraps, usually the kernel of the host.
- **VNI**: the number of the virtual network, 24 bits.
- **Forwarding table**: "in network 42, this MAC address is behind that host".
- **Encapsulation**: putting one packet inside another one as data.

```graph
node Pod A 0 0 user
node VTEP host 1 1 0
node Forwarding table 1 1 store
node VTEP host 2 2 0
node Pod B 3 0 user
Pod A -> VTEP host 1: frame
VTEP host 1 -> Forwarding table: which host?
VTEP host 1 -> VTEP host 2: UDP packet
VTEP host 2 -> Pod B: frame
```

The steps below show the basic form, in which both pods are in one virtual Ethernet network.

### Sending
1. Pod A sends a normal frame. It does not know about the overlay.
2. The VTEP looks up the pair (VNI, destination MAC) and finds the real address of host 2.
3. It adds a VXLAN header with the VNI, a [[udp]] header with destination port 4789, and an IP header from host 1 to host 2.
4. The underlay carries this packet with its usual [[routing]]. It sees only two hosts that exchange UDP.

### Receiving
1. The kernel of host 2 sees UDP port 4789 and gives the packet to its VTEP.
2. The VTEP reads the VNI. It selects the virtual network, and only there it looks for the inner MAC address.
3. The inner frame goes to pod B, unchanged.

This is why two customers can use the same address. The lookup never uses the address alone.

### Where the table comes from
The first version of VXLAN learns like a switch: send unknown frames to all hosts, and remember who answered. That is wasteful with many hosts. Kubernetes networks and clouds use a **control plane**. A program knows where each pod or VM runs, and it writes the entries before the first packet.

## Worked example
Pod A sends 1,000 bytes of HTTP data to pod B on another node. Follow the size:

| Added part | Bytes | Size so far |
|---|---|---|
| Data | 1,000 | 1,000 |
| Inner TCP and IP headers | 20 + 20 | 1,040 |
| Inner Ethernet header | 14 | 1,054 |
| VXLAN header | 8 | 1,062 |
| Outer UDP header | 8 | 1,070 |
| Outer IP header | 20 | **1,090** |
| Outer Ethernet header | 14 | 1,104 |

Compare the two IP packets: 1,040 bytes inside, 1,090 outside. The difference is **50 bytes**: 14 + 8 + 8 + 20. The *inner* Ethernet header counts, because it is data for the outer packet. The *outer* one does not, because an [[mtu]] never includes the header of its own link.

So if the hosts have an MTU of 1,500, the pods must use 1,450.

## In code
This is a simulation of a VTEP. It builds and reads the real 8 bytes of a VXLAN header, but it sends nothing. The same MAC address exists in two virtual networks.

```python
HOSTS = {                                  # (network, MAC) -> real address of the host
    (42, "02:00:00:00:00:07"): "192.168.50.2",
    (43, "02:00:00:00:00:07"): "192.168.50.3",
}
PODS = {(42, "02:00:00:00:00:07"): "shop web", (43, "02:00:00:00:00:07"): "bank api"}

def source_port(flow):                     # same inner connection -> same port -> same path
    h = 0
    for c in flow.encode():
        h = (h * 31 + c) % 16384
    return 49152 + h

def wrap(vni):                             # flag "VNI is valid", 3 zero bytes, VNI, 1 zero byte
    return bytes([8, 0, 0, 0]) + vni.to_bytes(3, "big") + b"\0"

def unwrap(header):
    if not header[0] & 8:
        raise ValueError("no VNI")
    return int.from_bytes(header[4:7], "big")

def send(vni, mac, flow):
    host = HOSTS.get((vni, mac))
    if host is None:
        print(f"network {vni}: no entry for this MAC, dropped")
        return
    header = wrap(vni)
    print(f"network {vni}: to {host}, source port {source_port(flow)}, header {header.hex()}")
    print("  arrives at:", PODS[(unwrap(header), mac)])

MAC = "02:00:00:00:00:07"
send(42, MAC, "10.0.0.5:40001>10.0.0.7:80")
send(42, MAC, "10.0.0.5:40002>10.0.0.7:80")
send(43, MAC, "10.0.0.5:40001>10.0.0.7:80")
send(44, MAC, "10.0.0.5:40001>10.0.0.7:80")
for name, extra in [("IPv4", 14 + 8 + 8 + 20), ("IPv6", 14 + 8 + 8 + 40)]:
    print(f"inner MTU over {name}: {1500 - extra}")
```

```java
import java.util.*;

public class Main {
    record Key(int vni, String mac) {}

    static final String MAC = "02:00:00:00:00:07";
    static final Map<Key, String> HOSTS = Map.of(      // -> real address of the host
        new Key(42, MAC), "192.168.50.2", new Key(43, MAC), "192.168.50.3");
    static final Map<Key, String> PODS = Map.of(
        new Key(42, MAC), "shop web", new Key(43, MAC), "bank api");

    static int sourcePort(String flow) {   // same inner connection -> same port -> same path
        int h = 0;
        for (char c : flow.toCharArray()) h = (h * 31 + c) % 16384;
        return 49152 + h;
    }
    static byte[] wrap(int vni) {          // flag "VNI is valid", 3 zero bytes, VNI, 1 zero byte
        return new byte[] {8, 0, 0, 0, (byte) (vni >> 16), (byte) (vni >> 8), (byte) vni, 0};
    }
    static int unwrap(byte[] h) {          // & 0xff, because a Java byte has a sign
        if ((h[0] & 8) == 0) throw new IllegalArgumentException("no VNI");
        return (h[4] & 0xff) << 16 | (h[5] & 0xff) << 8 | (h[6] & 0xff);
    }
    static void send(int vni, String mac, String flow) {
        String host = HOSTS.get(new Key(vni, mac));
        if (host == null) {
            System.out.println("network " + vni + ": no entry for this MAC, dropped");
            return;
        }
        byte[] header = wrap(vni);
        System.out.println("network " + vni + ": to " + host + ", source port "
            + sourcePort(flow) + ", header " + HexFormat.of().formatHex(header));
        System.out.println("  arrives at: " + PODS.get(new Key(unwrap(header), mac)));
    }
    public static void main(String[] args) {
        send(42, MAC, "10.0.0.5:40001>10.0.0.7:80");
        send(42, MAC, "10.0.0.5:40002>10.0.0.7:80");
        send(43, MAC, "10.0.0.5:40001>10.0.0.7:80");
        send(44, MAC, "10.0.0.5:40001>10.0.0.7:80");
        System.out.println("inner MTU over IPv4: " + (1500 - (14 + 8 + 8 + 20)));
        System.out.println("inner MTU over IPv6: " + (1500 - (14 + 8 + 8 + 40)));
    }
}
```

```cpp
#include <array>
#include <cstdint>
#include <iomanip>
#include <iostream>
#include <map>
#include <stdexcept>
#include <string>

using Key = std::pair<uint32_t, std::string>;          // network and MAC
using Header = std::array<uint8_t, 8>;
const std::string MAC = "02:00:00:00:00:07";
const std::map<Key, std::string> HOSTS{{{42, MAC}, "192.168.50.2"}, {{43, MAC}, "192.168.50.3"}};
const std::map<Key, std::string> PODS{{{42, MAC}, "shop web"}, {{43, MAC}, "bank api"}};

int source_port(const std::string& flow) {   // same inner connection -> same port -> same path
    int h = 0;
    for (char c : flow) h = (h * 31 + c) % 16384;
    return 49152 + h;
}
Header wrap(uint32_t vni) {            // flag "VNI is valid", 3 zero bytes, VNI, 1 zero byte
    return {8, 0, 0, 0, uint8_t(vni >> 16), uint8_t(vni >> 8), uint8_t(vni), 0};
}
uint32_t unwrap(const Header& h) {
    if (!(h[0] & 8)) throw std::invalid_argument("no VNI");
    return uint32_t(h[4]) << 16 | uint32_t(h[5]) << 8 | h[6];
}
void send(uint32_t vni, const std::string& mac, const std::string& flow) {
    auto host = HOSTS.find({vni, mac});
    if (host == HOSTS.end()) {
        std::cout << "network " << vni << ": no entry for this MAC, dropped\n";
        return;
    }
    Header header = wrap(vni);
    std::cout << "network " << vni << ": to " << host->second << ", source port "
              << source_port(flow) << ", header " << std::hex << std::setfill('0');
    for (int b : header) std::cout << std::setw(2) << b;
    std::cout << std::dec << "\n  arrives at: " << PODS.at({unwrap(header), mac}) << "\n";
}
int main() {
    send(42, MAC, "10.0.0.5:40001>10.0.0.7:80");
    send(42, MAC, "10.0.0.5:40002>10.0.0.7:80");
    send(43, MAC, "10.0.0.5:40001>10.0.0.7:80");
    send(44, MAC, "10.0.0.5:40001>10.0.0.7:80");
    std::cout << "inner MTU over IPv4: " << 1500 - (14 + 8 + 8 + 20) << "\n";
    std::cout << "inner MTU over IPv6: " << 1500 - (14 + 8 + 8 + 40) << "\n";
}
```

```go
package main

import (
	"encoding/binary"
	"fmt"
)

type key struct {
	vni uint32
	mac string
}

const mac = "02:00:00:00:00:07"

var hosts = map[key]string{{42, mac}: "192.168.50.2", {43, mac}: "192.168.50.3"}
var pods = map[key]string{{42, mac}: "shop web", {43, mac}: "bank api"}

func sourcePort(flow string) int { // same inner connection -> same port -> same path
	h := 0
	for _, c := range []byte(flow) {
		h = (h*31 + int(c)) % 16384
	}
	return 49152 + h
}

func wrap(vni uint32) []byte { // flag "VNI is valid", 3 zero bytes, VNI, 1 zero byte
	h := binary.BigEndian.AppendUint32(nil, 8<<24)
	return binary.BigEndian.AppendUint32(h, vni<<8)
}

func unwrap(h []byte) uint32 {
	if h[0]&8 == 0 {
		panic("no VNI")
	}
	return binary.BigEndian.Uint32(h[4:]) >> 8
}

func send(vni uint32, mac, flow string) {
	host, ok := hosts[key{vni, mac}]
	if !ok {
		fmt.Printf("network %d: no entry for this MAC, dropped\n", vni)
		return
	}
	h := wrap(vni)
	fmt.Printf("network %d: to %s, source port %d, header %x\n", vni, host, sourcePort(flow), h)
	fmt.Println("  arrives at:", pods[key{unwrap(h), mac}])
}
func main() {
	send(42, mac, "10.0.0.5:40001>10.0.0.7:80")
	send(42, mac, "10.0.0.5:40002>10.0.0.7:80")
	send(43, mac, "10.0.0.5:40001>10.0.0.7:80")
	send(44, mac, "10.0.0.5:40001>10.0.0.7:80")
	fmt.Println("inner MTU over IPv4:", 1500-(14+8+8+20))
	fmt.Println("inner MTU over IPv6:", 1500-(14+8+8+40))
}
```

```js
const MAC = '02:00:00:00:00:07';
const key = (vni, mac) => vni + '/' + mac; // a Map compares objects by identity, so use a string
const HOSTS = new Map([[key(42, MAC), '192.168.50.2'], [key(43, MAC), '192.168.50.3']]);
const PODS = new Map([[key(42, MAC), 'shop web'], [key(43, MAC), 'bank api']]);

function sourcePort(flow) {                // same inner connection -> same port -> same path
  let h = 0;
  for (const c of Buffer.from(flow)) h = (h * 31 + c) % 16384;
  return 49152 + h;
}

function wrap(vni) {                       // flag "VNI is valid", 3 zero bytes, VNI, 1 zero byte
  const h = Buffer.alloc(8);
  h[0] = 8;
  h.writeUIntBE(vni, 4, 3);
  return h;
}

function unwrap(h) {
  if (!(h[0] & 8)) throw new Error('no VNI');
  return h.readUIntBE(4, 3);
}

function send(vni, mac, flow) {
  const host = HOSTS.get(key(vni, mac));
  if (!host) {
    console.log(`network ${vni}: no entry for this MAC, dropped`);
    return;
  }
  const h = wrap(vni), port = sourcePort(flow);
  console.log(`network ${vni}: to ${host}, source port ${port}, header ${h.toString('hex')}`);
  console.log('  arrives at:', PODS.get(key(unwrap(h), mac)));
}

send(42, MAC, '10.0.0.5:40001>10.0.0.7:80');
send(42, MAC, '10.0.0.5:40002>10.0.0.7:80');
send(43, MAC, '10.0.0.5:40001>10.0.0.7:80');
send(44, MAC, '10.0.0.5:40001>10.0.0.7:80');
console.log('inner MTU over IPv4:', 1500 - (14 + 8 + 8 + 20));
console.log('inner MTU over IPv6:', 1500 - (14 + 8 + 8 + 40));
```

```output
network 42: to 192.168.50.2, source port 60781, header 0800000000002a00
  arrives at: shop web
network 42: to 192.168.50.2, source port 62446, header 0800000000002a00
  arrives at: shop web
network 43: to 192.168.50.3, source port 60781, header 0800000000002b00
  arrives at: bank api
network 44: no entry for this MAC, dropped
inner MTU over IPv4: 1450
inner MTU over IPv6: 1430
```

**What differs between the languages.** The three bytes of the VNI are the hard part. Python and Node.js can write a number of 3 bytes directly. Go writes 4 bytes and shifts by 8, because the last byte is zero anyway. Java has only signed bytes, so without `& 0xff` a VNI with a byte above 127 comes back wrong.

## What goes wrong
- **Large answers hang between nodes.** Pods have an MTU that does not leave room for the extra headers. On the same node all works, because nothing is wrapped there. Lower the pod MTU, and count every tunnel on the way, also a VPN between the hosts.
- **Pods on other nodes are unreachable.** A [[firewall]] between the hosts drops the UDP port. Check which one you need: 4789 is the official port, but Flannel and Cilium use 8472 by default on Linux.
- **A capture shows nothing useful.** On the network card you see only UDP between hosts. Capture on the VXLAN interface, or let the tool decode the outer packets.
- **People think that an overlay encrypts.** It does not. VXLAN has neither encryption nor a check of the sender. Allow the port only between the hosts, and use WireGuard, IPsec or TLS when the underlay is not trusted.

| Choose | When |
|---|---|
| An overlay | You do not control the routers, or addresses overlap |
| Plain routes to each host's pod range | You control the network and want the full MTU and simple captures |
| Addresses from the cloud's own network | The cloud supports it and you have enough addresses |

## One level deeper
**Why the source port is a hash.** Data centres have several equal paths. A router picks one by a hash of addresses and ports. If all wrapped traffic between two hosts used the same ports, it would take one path, and on the receiver one queue and one CPU core. So the VTEP computes the outer source port from the inner connection. Different connections spread out, and the packets of one connection stay in order. RFC 7348 recommends the range 49152 to 65535.

**What a node needs to know.** Flannel gives each node a range such as `10.244.2.0/24`. For each other node, it writes three entries into the kernel: a route for the range, the MAC address of the other VTEP, and the real address of that host. So the table grows with the nodes, not with the pods.

This works because Flannel routes *before* it wraps. Host 1 is the router for pod A, and the next hop is the VTEP of host 2. So the inner frame carries the MAC address of that VTEP, not of pod B. Host 2 unwraps the frame, reads the inner IP address, and routes the packet to the pod.

**Cost.** Each packet needs one more lookup and 50 more bytes. A network card that understands VXLAN can also cut large inner blocks into segments. With other cards the CPU does this work.

**Other envelopes.** Geneve (UDP port 6081) has a header with optional fields, so a platform can send extra information, such as a security label.

How the frame gets from a container to the host in the first place is a topic of its own: [[container-network]].

## Check yourself
? What do the words underlay and overlay mean?
! The underlay is the real network. It carries packets between hosts. The overlay is the virtual network. Its frames travel as data inside the packets of the underlay.

? Two customers both have a VM with the address 10.0.0.5 on the same host. How does the host keep them apart?
! Each packet carries a VNI, the number of its virtual network. The host first selects the network by this number, and only then looks for the address in it.

? Why does VXLAN over IPv4 cost 50 bytes of MTU and not 36?
! The outer IP, UDP and VXLAN headers are 20 + 8 + 8 = 36 bytes. The complete inner frame is the data, so its Ethernet header of 14 bytes is also inside the outer packet.

? Two pods can talk when they run on the same node. On different nodes, not even a ping works. Where do you look?
! At everything that only the wrapped path uses: is the UDP port open between the nodes, does the forwarding table have an entry for the other node, and can the nodes reach each other at all? The MTU is not the first suspect, because a small ping fails too.
