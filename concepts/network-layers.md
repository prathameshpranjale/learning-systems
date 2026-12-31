short: Network software is split into layers. Each layer solves one problem, adds its own header, and treats everything from the layer above as plain data. So you can change one part without touching the others.
lessons: networks/0, networks/5, networks/18
---
## In plain words
You write a letter and put it in an envelope with a name on it. The office post room puts the envelope in a bag for the right city. A driver puts the bag in a box for the next depot. The driver never reads your letter, and you never learn which road the driver took. Each person reads one label and ignores what is inside.

**Network layers** work the same way: each layer offers a service to the layer above, uses only the layer below, and speaks with the same layer on the other machine through its own header. Putting a header in front of the data is **encapsulation**. Taking it off again is **decapsulation**.

## Why it exists
Imagine a browser without layers. It must know how to send radio signals over Wi-Fi, how to find a path through the internet, how to repeat lost data, and how to ask for a page. For 5 kinds of application and 4 kinds of link you would need 5 x 4 = 20 different programs. A new kind of link would mean a change in every application.

With a common middle layer you need 5 + 4 = 9 parts. Every application talks to the middle, and every link carries the middle. On the internet this middle is **IP**. People draw it as an hourglass: many applications at the top, many links at the bottom, and one narrow protocol between them.

## How it works
Two models are in use. **OSI** has seven layers and is mostly a language for talking: "a layer 7 load balancer". **TCP/IP** has four and describes what really runs.

```layers
Application (OSI 5 to 7) | HTTP, DNS, SSH. What does the message mean?
Transport (OSI 4) | TCP, UDP. Which program? In order and complete?
Internet (OSI 3) | IP. Which computer, and what is the next step on the way?
Link (OSI 1 and 2) | Ethernet, Wi-Fi. How do the bits reach the next device?
```

### Going down on the sender
1. The application makes a message, for example an [[http-request]].
2. TCP adds a header with port numbers and sequence numbers. The result is a segment.
3. IP adds a header with the two IP addresses. The result is a [[packet]].
4. The link layer adds a header with the address of the **next device** and a check value at the end. The result is a frame.

### Going up on the receiver
Every header has one field that names what comes next. This field is what makes the layers independent. The Ethernet header says "inside is IPv4" (`0x0800`). The IP header says "inside is TCP" (6). The TCP header says "this is for port 443". At each step the receiver reads the field, removes the header, and gives the rest to the right handler.

### In the middle
Devices on the path open only the layers they need.

```graph
node Client 0 0 user
node Switch 1 0
node Router 2 0
node Server 3 0
Client -> Switch: frame
Switch -> Router: same frame
Router -> Server: new frame
```

A switch reads the link header and stops. A router removes the link header, reads the IP header, and builds a **new** link header for the next link. A plain router has no reason to look at TCP.

## Worked example
A client sends an HTTP request of 200 bytes over Ethernet. Follow the size:

| Layer | Adds | Total |
|---|---|---|
| Application | the message | 200 |
| TCP, no options | 20 | 220 |
| IPv4, no options | 20 | 240 |
| Ethernet header and check value | 14 + 4 | 258 |

Now the frame crosses the path. The table shows who opens what.

| Device | Opens | Changes |
|---|---|---|
| Switch | Ethernet | nothing |
| Router | Ethernet, IP | new Ethernet header, TTL minus 1, IP checksum |
| Home router with [[nat]] | Ethernet, IP, TCP | also the IP address and maybe the port |
| Layer 7 [[load-balancer]] | everything | ends the connection and opens its own |

NAT must read the port, and often change it, although the port belongs to the transport layer. So a real network does not follow the model strictly.

## In code
This is a simulation with text instead of bits. Each header ends with `|`, and its last word names what is inside. The receiver has one small loop and never needs to know the whole format in advance.

```python
def wrap(header, data):
    return header + "|" + data

def unwrap(data):
    header, rest = data.split("|", 1)     # only the first header, the rest stays closed
    return header.split(" "), rest

def router(frame):
    _, packet = unwrap(frame)             # the old link header is thrown away
    ip, segment = unwrap(packet)
    ip[2] = str(int(ip[2]) - 1)           # TTL
    return wrap("eth router>server ip", wrap(" ".join(ip), segment))

def server(frame):
    inside, data = "eth", frame
    while inside in ("eth", "ip", "tcp"):
        header, data = unwrap(data)
        inside = header[-1]               # this header names the next handler
        print(f"  {header[0]} {header[1]} -> give the rest to {inside}")
    print("  web program reads:", data if inside == "80" else "nothing, dropped")

segment = wrap("tcp 51000>80 80", "GET /menu")
packet = wrap("ip 192.168.1.20>203.0.113.10 64 tcp", segment)
frame = wrap("eth laptop>router ip", packet)
print("laptop:", frame)
frame = router(frame)
print("router:", frame)
print("server:")
server(frame)
print("server, unknown content:")
server("eth router>server ipx|hello")
```

```java
import java.util.*;

public class Main {
    static String wrap(String header, String data) { return header + "|" + data; }

    record Opened(String[] header, String rest) {}

    static Opened unwrap(String data) {
        int cut = data.indexOf('|');          // only the first header, the rest stays closed
        return new Opened(data.substring(0, cut).split(" "), data.substring(cut + 1));
    }

    static String router(String frame) {
        var ip = unwrap(unwrap(frame).rest());   // the old link header is thrown away
        ip.header()[2] = String.valueOf(Integer.parseInt(ip.header()[2]) - 1);  // TTL
        return wrap("eth router>server ip", wrap(String.join(" ", ip.header()), ip.rest()));
    }

    static void server(String frame) {
        String inside = "eth", data = frame;
        while (Set.of("eth", "ip", "tcp").contains(inside)) {
            var o = unwrap(data);
            var h = o.header();
            data = o.rest();
            inside = h[h.length - 1];         // this header names the next handler
            System.out.println("  " + h[0] + " " + h[1] + " -> give the rest to " + inside);
        }
        System.out.println("  web program reads: "
            + (inside.equals("80") ? data : "nothing, dropped"));
    }

    public static void main(String[] args) {
        String segment = wrap("tcp 51000>80 80", "GET /menu");
        String packet = wrap("ip 192.168.1.20>203.0.113.10 64 tcp", segment);
        String frame = wrap("eth laptop>router ip", packet);
        System.out.println("laptop: " + frame);
        frame = router(frame);
        System.out.println("router: " + frame);
        System.out.println("server:");
        server(frame);
        System.out.println("server, unknown content:");
        server("eth router>server ipx|hello");
    }
}
```

```cpp
#include <iostream>
#include <set>
#include <sstream>
#include <string>
#include <vector>

using std::string;

string wrap(const string& header, const string& data) { return header + "|" + data; }

std::vector<string> unwrap(string& data) {    // removes the first header from data
    auto cut = data.find('|');
    std::istringstream in(data.substr(0, cut));
    data.erase(0, cut + 1);                   // the rest stays closed
    std::vector<string> words;
    for (string w; in >> w;) words.push_back(w);
    return words;
}

string router(string frame) {
    unwrap(frame);                            // the old link header is thrown away
    auto ip = unwrap(frame);
    ip[2] = std::to_string(std::stoi(ip[2]) - 1);   // TTL
    return wrap("eth router>server ip",
                wrap(ip[0] + " " + ip[1] + " " + ip[2] + " " + ip[3], frame));
}

void server(string data) {
    const std::set<string> known{"eth", "ip", "tcp"};
    string inside = "eth";
    while (known.contains(inside)) {
        auto h = unwrap(data);
        inside = h.back();                    // this header names the next handler
        std::cout << "  " << h[0] << " " << h[1] << " -> give the rest to " << inside << "\n";
    }
    std::cout << "  web program reads: " << (inside == "80" ? data : "nothing, dropped") << "\n";
}

int main() {
    string segment = wrap("tcp 51000>80 80", "GET /menu");
    string packet = wrap("ip 192.168.1.20>203.0.113.10 64 tcp", segment);
    string frame = wrap("eth laptop>router ip", packet);
    std::cout << "laptop: " << frame << "\n";
    frame = router(frame);
    std::cout << "router: " << frame << "\nserver:\n";
    server(frame);
    std::cout << "server, unknown content:\n";
    server("eth router>server ipx|hello");
}
```

```go
package main

import (
	"fmt"
	"strconv"
	"strings"
)

func wrap(header, data string) string { return header + "|" + data }

func unwrap(data string) ([]string, string) {
	header, rest, _ := strings.Cut(data, "|") // only the first header, the rest stays closed
	return strings.Split(header, " "), rest
}

func router(frame string) string {
	_, packet := unwrap(frame) // the old link header is thrown away
	ip, segment := unwrap(packet)
	ttl, _ := strconv.Atoi(ip[2])
	ip[2] = strconv.Itoa(ttl - 1)
	return wrap("eth router>server ip", wrap(strings.Join(ip, " "), segment))
}

func server(data string) {
	known := map[string]bool{"eth": true, "ip": true, "tcp": true}
	inside := "eth"
	for known[inside] {
		var h []string
		h, data = unwrap(data)
		inside = h[len(h)-1] // this header names the next handler
		fmt.Printf("  %s %s -> give the rest to %s\n", h[0], h[1], inside)
	}
	if inside != "80" {
		data = "nothing, dropped"
	}
	fmt.Println("  web program reads:", data)
}

func main() {
	segment := wrap("tcp 51000>80 80", "GET /menu")
	packet := wrap("ip 192.168.1.20>203.0.113.10 64 tcp", segment)
	frame := wrap("eth laptop>router ip", packet)
	fmt.Println("laptop:", frame)
	frame = router(frame)
	fmt.Println("router:", frame)
	fmt.Println("server:")
	server(frame)
	fmt.Println("server, unknown content:")
	server("eth router>server ipx|hello")
}
```

```js
const wrap = (header, data) => header + '|' + data;

function unwrap(data) {
  const cut = data.indexOf('|');          // only the first header, the rest stays closed
  return [data.slice(0, cut).split(' '), data.slice(cut + 1)];
}

function router(frame) {
  const [, packet] = unwrap(frame);       // the old link header is thrown away
  const [ip, segment] = unwrap(packet);
  ip[2] = Number(ip[2]) - 1;              // TTL
  return wrap('eth router>server ip', wrap(ip.join(' '), segment));
}

function server(data) {
  const known = new Set(['eth', 'ip', 'tcp']);
  let inside = 'eth', header;
  while (known.has(inside)) {
    [header, data] = unwrap(data);
    inside = header.at(-1);               // this header names the next handler
    console.log(`  ${header[0]} ${header[1]} -> give the rest to ${inside}`);
  }
  console.log('  web program reads:', inside === '80' ? data : 'nothing, dropped');
}

const segment = wrap('tcp 51000>80 80', 'GET /menu');
const packet = wrap('ip 192.168.1.20>203.0.113.10 64 tcp', segment);
let frame = wrap('eth laptop>router ip', packet);
console.log('laptop:', frame);
frame = router(frame);
console.log('router:', frame);
console.log('server:');
server(frame);
console.log('server, unknown content:');
server('eth router>server ipx|hello');
```

```output
laptop: eth laptop>router ip|ip 192.168.1.20>203.0.113.10 64 tcp|tcp 51000>80 80|GET /menu
router: eth router>server ip|ip 192.168.1.20>203.0.113.10 63 tcp|tcp 51000>80 80|GET /menu
server:
  eth router>server -> give the rest to ip
  ip 192.168.1.20>203.0.113.10 -> give the rest to tcp
  tcp 51000>80 -> give the rest to 80
  web program reads: GET /menu
server, unknown content:
  eth router>server -> give the rest to ipx
  web program reads: nothing, dropped
```

**What differs between the languages.** Cutting at the first separator is the core of the program. Go has `strings.Cut` for it, and Python has `split` with a limit. In JavaScript `'a|b|c'.split('|', 2)` is a trap: it gives `a` and `b` and throws `c` away. Java's `split("|")` is another trap, because the text is a regular expression and `|` means "or".

## What goes wrong
- **Testing one layer and trusting all of them.** `ping` works, so "the network is fine". But ping tests only layer 3. A [[firewall]] can still block the port, and TLS can still fail. Test from the bottom up, one layer at a time.
- **Looking for the client in the wrong header.** A server sees the same source MAC address for all visitors from outside. It belongs to the last router, because link headers live for one link only. Behind a layer 7 proxy even the source IP is that of the proxy. The real one is in an HTTP header such as `X-Forwarded-For`.
- **Forgetting that headers need room.** A VPN adds headers below your data. The packet becomes larger than the link allows, and large transfers hang while small ones work. See [[mtu]].

| Symptom | First layer to check |
|---|---|
| "No route to host" | Internet or link |
| "Connection refused" | Transport: nobody listens on the port |
| "Certificate has expired" | TLS, between transport and application |
| Status 502 | Application, behind the proxy |

## One level deeper
**Layers do not mean copies.** If each layer copied the data, sending would be slow. Linux keeps one buffer for a packet, the `sk_buff`, and leaves free space at its front. To add a header, the kernel moves a pointer back and writes the header into that space. To remove one, it moves the pointer forward.

**The borders leak.** The TCP checksum also covers the IP addresses, so TCP is not independent of IP. A NAT device that changes an address must repair the TCP checksum too.

**Order and repetition can sit at the wrong layer.** HTTP/2 sends many answers over one TCP connection. TCP knows nothing about them, so one lost packet delays all of them. See [[head-of-line-blocking]]. [[quic]] solves this by building streams, repetition and encryption together, on top of UDP.

**Why not invent a new transport next to TCP?** In theory you may use any number in the protocol field. In practice many NAT devices and firewalls know only TCP and UDP and drop the rest. This is called **ossification**. It is the reason why QUIC runs inside UDP and encrypts most of its own header: a device that cannot read a field cannot come to depend on it.

A strong answer also names the **end-to-end argument**: a function such as "the file arrived correctly" can be completed only at the two ends. TCP confirms that bytes reached the other kernel, not that the program stored them.

## Check yourself
? What does each layer add, and who reads it?
! It adds a header for the same layer on another machine. The link header is read by the next device, the IP header by every router and the target, the TCP header by the target kernel, and the message by the program.

? How does the receiver know that a frame contains IPv4 and then TCP?
! Each header names its content. EtherType `0x0800` in the Ethernet header means IPv4. Protocol 6 in the IPv4 header means TCP. The destination port then selects the socket.

? A colleague changes the office from cable to Wi-Fi. Why does no application need a change?
! Only the link layer changed. IP packets look the same above it, and applications talk to TCP or UDP. This is the main benefit of layers.

? Ping to a server works, but the browser reports a timeout. Which layers are proven good, and what do you test next?
! Link and internet layers work in both directions, at least for small ICMP packets. Test the TCP port next, for example with `nc -vz host 443`. A timeout there points to a firewall that drops the packets, a refusal to a missing program.

? Is NAT a violation of the layer model?
! Yes. It works for the internet layer but reads and often rewrites ports, which belong to the transport layer. The price is that a new transport protocol does not pass most NAT devices, so new protocols hide inside UDP.
