short: The MTU is the largest IP packet that a link can carry, usually 1,500 bytes. If a packet is larger, somebody must split it, shrink it or drop it.
lessons: networks/8, networks/12, networks/0, networks/20
---
## In plain words
You drive a truck through several tunnels. Each tunnel has a sign with its maximum height. The lowest tunnel decides how high your truck may be, but you see each sign only when you stand in front of it. If a sign is missing, you find out the hard way.

The **MTU** (maximum transmission unit) is this sign. It is the size in bytes of the largest IP [[packet]] that a link carries in one frame. The smallest MTU on the way from sender to receiver is the **path MTU**.

## Why it exists
A link cannot carry frames of any length. A long frame blocks a shared link for others, needs more buffer memory in each device, and is lost completely when one bit is damaged. A very short frame wastes space, because each one carries its own headers. Ethernet settled on 1,500 bytes of content, and most of the internet still uses that number.

The problem starts when links differ. A phone line with PPPoE has 1,492. A VPN tunnel wraps each packet in new headers, so less space remains inside. The sender knows only its own link. Something must happen when a packet of 1,500 bytes arrives at a tunnel for 1,400.

## How it works
### Two sizes that people mix up
The MTU counts the IP header, the TCP header and the data. The **MSS** (maximum segment size) counts only the TCP data. With IPv4 and no header options:

```fields
IP 20:20, TCP 20:20, TCP data up to 1460 = MSS:110
```

The whole row is the MTU of 1,500. The Ethernet header (14 bytes) and its checksum (4 bytes) are not included. With IPv6 the IP header has 40 bytes, so the MSS is 1,440.

Each side of a [[tcp-connection]] announces its MSS in the first packets. The sender never sends more data per segment than the other side announced. This protects the two **ends**. It says nothing about a small link in the middle.

### Answer 1: fragmentation
An IPv4 router may cut the packet into fragments. Each fragment gets its own IP header with an **offset**, the place of its data in the original. Only the receiver puts them together. If one fragment is lost, the whole packet is lost. IPv6 routers never do this.

### Answer 2: path MTU discovery
The sender sets the flag "do not fragment" (DF). A router with a smaller next link drops the packet and sends an ICMP message with the size that fits. The sender stores this size for the destination and sends again.

```seq
Server -> Router: 1500 bytes, do not fragment
Router --> Server: ICMP: too big, next link takes 1400
note: The server stores 1400 for this destination
Server -> Router: 1400 bytes
Router -> Client: 1400 bytes
```

Linux does this for TCP by default. It forgets the stored value after 10 minutes and tries the larger size again, because the path may have changed.

## Worked example
An IPv4 packet of 3,000 bytes (20 header and 2,980 data) must cross a link with an MTU of 1,400. DF is not set.

The offset field counts in units of 8 bytes, so the data of each fragment except the last must be a multiple of 8. There is room for 1,400 − 20 = 1,380 bytes. The next multiple of 8 below is 172 × 8 = **1,376**.

| Fragment | Data bytes | Total length | Offset field | More fragments? |
|---|---|---|---|---|
| 1 | 1,376 | 1,396 | 0 | yes |
| 2 | 1,376 | 1,396 | 172 | yes |
| 3 | 228 | 248 | 344 | no |

Check: 1,376 + 1,376 + 228 = 2,980. One packet became three. If each packet is lost with 1% probability, the original is now lost with almost 3%.

## In code
This is a simulation without real packets. The first part cuts the packet from the example. The second part sends 1,500 bytes over a path with a smaller link, in three situations: ICMP arrives, ICMP is blocked, and ICMP is blocked but the sender probes by itself.

```python
def fragment(size, mtu):
    data, offset = size - 20, 0
    room = (mtu - 20) // 8 * 8             # the offset field counts in units of 8 bytes
    while data > 0:
        part = min(data, room)
        data -= part
        more = "yes" if data > 0 else "no"
        print(f"offset {offset // 8}: data {part}, total {part + 20}, more {more}")
        offset += part

def send(title, path, icmp, probing):
    print("==", title)
    size, silent = path[0], 0              # the sender knows only its own link
    while True:
        small = next((mtu for mtu in path if mtu < size), None)
        if small is None:
            print(f"{size} bytes arrive, MSS {size - 40}")
            return
        if icmp:
            print(f"{size} dropped, ICMP says {small}")
            size = small
            continue
        silent += 1
        print(f"{size} dropped, no message")
        if silent == 3:
            if not probing:
                print("black hole: the connection hangs")
                return
            size = 1024 + 40               # a safe size, as Linux uses for its first probe

fragment(3000, 1400)
PATH = [1500, 1400, 1300, 1500]
send("ICMP arrives", PATH, True, False)
send("ICMP blocked", PATH, False, False)
send("ICMP blocked, probing on", PATH, False, True)
```

```java
import java.util.*;

public class Main {
    static void fragment(int size, int mtu) {
        int data = size - 20, offset = 0;
        int room = (mtu - 20) / 8 * 8;     // the offset field counts in units of 8 bytes
        while (data > 0) {
            int part = Math.min(data, room);
            data -= part;
            System.out.println("offset " + offset / 8 + ": data " + part + ", total "
                + (part + 20) + ", more " + (data > 0 ? "yes" : "no"));
            offset += part;
        }
    }

    static void send(String title, List<Integer> path, boolean icmp, boolean probing) {
        System.out.println("== " + title);
        int size = path.getFirst(), silent = 0;   // the sender knows only its own link
        while (true) {
            final int now = size;          // a lambda may use only variables that never change
            Optional<Integer> small = path.stream().filter(mtu -> mtu < now).findFirst();
            if (small.isEmpty()) {
                System.out.println(size + " bytes arrive, MSS " + (size - 40));
                return;
            }
            if (icmp) {
                System.out.println(size + " dropped, ICMP says " + small.get());
                size = small.get();
                continue;
            }
            silent++;
            System.out.println(size + " dropped, no message");
            if (silent == 3) {
                if (!probing) {
                    System.out.println("black hole: the connection hangs");
                    return;
                }
                size = 1024 + 40;          // a safe size, as Linux uses for its first probe
            }
        }
    }

    public static void main(String[] args) {
        fragment(3000, 1400);
        var path = List.of(1500, 1400, 1300, 1500);
        send("ICMP arrives", path, true, false);
        send("ICMP blocked", path, false, false);
        send("ICMP blocked, probing on", path, false, true);
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <string>
#include <vector>

void fragment(int size, int mtu) {
    int data = size - 20, offset = 0;
    const int room = (mtu - 20) / 8 * 8;   // the offset field counts in units of 8 bytes
    while (data > 0) {
        int part = std::min(data, room);
        data -= part;
        std::cout << "offset " << offset / 8 << ": data " << part << ", total " << part + 20
                  << ", more " << (data > 0 ? "yes" : "no") << "\n";
        offset += part;
    }
}

void send(const std::string& title, const std::vector<int>& path, bool icmp, bool probing) {
    std::cout << "== " << title << "\n";
    int size = path.front(), silent = 0;   // the sender knows only its own link
    while (true) {
        auto small = std::find_if(path.begin(), path.end(), [&](int mtu) { return mtu < size; });
        if (small == path.end()) {
            std::cout << size << " bytes arrive, MSS " << size - 40 << "\n";
            return;
        }
        if (icmp) {
            std::cout << size << " dropped, ICMP says " << *small << "\n";
            size = *small;
            continue;
        }
        std::cout << size << " dropped, no message\n";
        if (++silent == 3) {
            if (!probing) {
                std::cout << "black hole: the connection hangs\n";
                return;
            }
            size = 1024 + 40;              // a safe size, as Linux uses for its first probe
        }
    }
}

int main() {
    fragment(3000, 1400);
    const std::vector<int> path{1500, 1400, 1300, 1500};
    send("ICMP arrives", path, true, false);
    send("ICMP blocked", path, false, false);
    send("ICMP blocked, probing on", path, false, true);
}
```

```go
package main

import (
	"fmt"
	"slices"
)

func fragment(size, mtu int) {
	data, offset := size-20, 0
	room := (mtu - 20) / 8 * 8 // the offset field counts in units of 8 bytes
	for data > 0 {
		part := min(data, room)
		data -= part
		more := "no"
		if data > 0 {
			more = "yes"
		}
		fmt.Printf("offset %d: data %d, total %d, more %s\n", offset/8, part, part+20, more)
		offset += part
	}
}

func send(title string, path []int, icmp, probing bool) {
	fmt.Println("==", title)
	size := path[0] // the sender knows only its own link
	for silent := 0; ; {
		i := slices.IndexFunc(path, func(mtu int) bool { return mtu < size })
		if i < 0 {
			fmt.Printf("%d bytes arrive, MSS %d\n", size, size-40)
			return
		}
		if icmp {
			fmt.Printf("%d dropped, ICMP says %d\n", size, path[i])
			size = path[i]
			continue
		}
		silent++
		fmt.Println(size, "dropped, no message")
		if silent == 3 && !probing {
			fmt.Println("black hole: the connection hangs")
			return
		} else if silent == 3 {
			size = 1024 + 40 // a safe size, as Linux uses for its first probe
		}
	}
}

func main() {
	fragment(3000, 1400)
	path := []int{1500, 1400, 1300, 1500}
	send("ICMP arrives", path, true, false)
	send("ICMP blocked", path, false, false)
	send("ICMP blocked, probing on", path, false, true)
}
```

```js
function fragment(size, mtu) {
  let data = size - 20, offset = 0;
  const room = Math.floor((mtu - 20) / 8) * 8; // the offset field counts in units of 8 bytes
  while (data > 0) {
    const part = Math.min(data, room);
    data -= part;
    const more = data > 0 ? 'yes' : 'no';
    console.log(`offset ${offset / 8}: data ${part}, total ${part + 20}, more ${more}`);
    offset += part;
  }
}

function send(title, path, icmp, probing) {
  console.log('==', title);
  let size = path[0], silent = 0;          // the sender knows only its own link
  while (true) {
    const small = path.find(mtu => mtu < size);
    if (small === undefined) {
      console.log(`${size} bytes arrive, MSS ${size - 40}`);
      return;
    }
    if (icmp) {
      console.log(`${size} dropped, ICMP says ${small}`);
      size = small;
      continue;
    }
    console.log(`${size} dropped, no message`);
    if (++silent === 3) {
      if (!probing) {
        console.log('black hole: the connection hangs');
        return;
      }
      size = 1024 + 40;                    // a safe size, as Linux uses for its first probe
    }
  }
}

fragment(3000, 1400);
const path = [1500, 1400, 1300, 1500];
send('ICMP arrives', path, true, false);
send('ICMP blocked', path, false, false);
send('ICMP blocked, probing on', path, false, true);
```

```output
offset 0: data 1376, total 1396, more yes
offset 172: data 1376, total 1396, more yes
offset 344: data 228, total 248, more no
== ICMP arrives
1500 dropped, ICMP says 1400
1400 dropped, ICMP says 1300
1300 bytes arrive, MSS 1260
== ICMP blocked
1500 dropped, no message
1500 dropped, no message
1500 dropped, no message
black hole: the connection hangs
== ICMP blocked, probing on
1500 dropped, no message
1500 dropped, no message
1500 dropped, no message
1064 bytes arrive, MSS 1024
```

**What differs between the languages.** The rounding to 8 bytes uses integer division. Python needs `//` for it, and JavaScript needs `Math.floor`, because its `/` gives 172.5. In real programs you seldom see the path MTU for TCP, in any language: the kernel handles it. With UDP it is your problem. A datagram that is too large may be fragmented, or the send call fails with the error `EMSGSIZE`.

## What goes wrong
- **The black hole.** A [[firewall]] blocks all ICMP. Pings and small requests work, but large answers hang. Allow ICMP type 3 code 4 (IPv4) and ICMPv6 type 2.
- **A tunnel is forgotten.** An [[overlay-network]] or a VPN adds headers, but the interface inside still says 1,500. Set the inner MTU to the outer one minus the headers.
- **Jumbo frames only on some machines.** One server uses 9,000 and the switch or the neighbour 1,500. Inside one network there is no router that could send the ICMP message, so large frames just disappear. If only the other server has 1,500, TCP still works, because the ends exchange their MSS. If the switch is the small one, TCP hangs too. All devices of the segment need the same value.
- **Large UDP messages.** A DNS answer of 3,000 bytes is fragmented. Only the first fragment contains the port numbers, so some firewalls drop the others. Keep UDP messages below about 1,200 bytes, or use TCP.

To find the path MTU on Linux, send pings with DF and different sizes. The size counts only the ping data, so add 28 bytes for the headers:

```bash
ping -M do -s 1472 203.0.113.10   # tests 1500
ping -M do -s 1372 203.0.113.10   # tests 1400
```

## One level deeper
**MSS clamping.** Many tunnel routers change the MSS value in passing SYN packets to a size that fits the tunnel. Both ends then send small segments from the start, and no ICMP is needed. It is a practical repair, but it helps only TCP.

**Discovery without ICMP.** With packetization layer path MTU discovery (RFC 4821), the sender tries sizes and watches which ones are confirmed. In Linux, `net.ipv4.tcp_mtu_probing` is 0 (off) by default. The value 1 turns it on when a black hole is suspected. Linux then falls back to an MSS of 1,024 (`tcp_base_mss`) and later tries larger sizes again. The simulation shows only the first step. [[quic]] cannot rely on fragments at all: every path must carry datagrams of 1,200 bytes, and larger sizes are probed.

**IPv6.** Each link must support at least 1,280 bytes. Routers only drop and report, so blocked ICMPv6 hurts even more than in IPv4.

**Larger frames save work.** With 9,000 bytes a server handles about one sixth of the packets for the same data. Network cards give much of this gain without a larger MTU. The kernel hands over a block of up to about 64 KB, and the card cuts it into segments. This is why `tcpdump` on the sender may show "packets" of 20,000 bytes on a link with an MTU of 1,500. They are not on the wire in this form.

## Check yourself
? What is the difference between MTU and MSS?
! The MTU is the largest IP packet on a link, with headers. The MSS is the largest amount of TCP data in one segment. For IPv4 without options, the MSS is the MTU minus 40.

? Why is losing one fragment so expensive?
! The receiver can only use the complete packet, and IP does not ask for one missing fragment. TCP must send all the data of that packet again. A UDP message is lost.

? SSH to a server connects and you can log in. As soon as you print a long file, the session freezes. What do you suspect, and how do you test it?
! A path MTU black hole. The login uses mostly small packets, the file fills packets to the maximum. Send pings with DF and sizes such as 1,472 and 1,372. If only the small one works, allow the ICMP message, or lower the MTU or the MSS at the tunnel.

? Both ends announce an MSS of 1,460. Why can a segment of this size still be too large?
! The announcement describes only the links of the two ends. A link in the middle, for example a tunnel, may be smaller. Only path MTU discovery, probing or MSS clamping finds that.
