short: UDP sends single messages from one program to another without a handshake, without resending and without order. It fits live data, tiny questions, and protocols that build their own rules on top.
lessons: tcp-udp/0, tcp-udp/14, tcp-udp/4, tcp-udp/5
---
## In plain words
Think of postcards. You write an address, drop the card in the box and walk away. Each card travels alone. One may get lost, two may arrive in the wrong order, and nobody tells you. But you did not have to call first, and one lost card does not hold back the others.

**UDP** (User Datagram Protocol) is the postcard service of the internet: it delivers a separate message, called a **datagram**, to a port on another machine, and it promises only that a damaged message is thrown away.

TCP is more like a phone call: first a greeting, then one ordered conversation in which nothing is skipped.

## Why it exists
IP can bring a [[packet]] to a machine, but not to a program. A machine runs many programs, so something must say which one gets the data. UDP adds that: a port number for each side, a length and a checksum. Nothing more.

Why not use TCP for everything? Because its promises have a price.

- **The handshake.** A [[tcp-connection]] costs one round trip before the first byte. A DNS lookup is one small question and one small answer. With TCP it would wait twice as long.
- **The order.** TCP holds back everything after a gap until the lost part is sent again. In a live call, a sound that arrives 200 ms late is useless, and holding back the newer sound makes it worse.
- **The state.** A TCP server keeps memory for each client. A DNS server can answer a UDP question and forget it.

UDP gives the decision to the application. It can resend, skip, or send the next state.

## How it works
The header has 8 bytes:

```fields
Source port:16, Destination port:16
Length:16, Checksum:16
```

1. The program calls `sendto()` with some bytes and an address. No connection exists.
2. The kernel adds the 8 bytes, gives the result to IP, and forgets it. There is no copy for a resend.
3. The network may deliver the datagram, drop it, deliver it twice, or let a later one overtake it.
4. The receiving kernel checks the checksum. If it is wrong, the datagram disappears without a message.
5. The kernel looks for a [[socket]] that is bound to the destination port and puts the datagram in its receive buffer. If the buffer is full, the datagram is dropped.
6. One `recvfrom()` returns exactly one datagram and the address of the sender.

```seq
App -> Server: question, first packet carries data
Server --> App: answer
App -> Server: next question
note: This one is lost. Nobody reports it
App -> Server: same question, sent by the app's own timer
Server --> App: answer
```

Step 6 is a real difference to TCP. UDP keeps the borders of messages: two sends are two receives, never one joined block. So you need no [[message-framing]].

If no program listens on the port, the other machine normally answers with an ICMP "port unreachable" message. Firewalls often drop it, so do not depend on it.

## Worked example
**The cost of small packets.** An internet call sends 20 ms of sound in each packet. With the simple G.711 codec these are 160 bytes.

| Part | Bytes |
|---|---|
| Sound | 160 |
| RTP header (sequence number and time, added by the app) | 12 |
| UDP header | 8 |
| IPv4 header | 20 |
| Together | 200 |

50 packets per second x 200 bytes = 10,000 bytes per second, or **80 kbit/s**. The sound alone needs 64 kbit/s. A fifth of each packet is headers.

**The cost of big datagrams.** You send 8,000 bytes in one datagram over normal Ethernet with an [[mtu]] of 1,500. IP must transport 8,008 bytes in pieces of at most 1,480, so it makes **6 fragments**. If any one is lost, the whole datagram is lost. With 1% packet loss, the chance that all six arrive is 0.99^6 = 94.1%. So your loss grows from 1% to almost **6%**. This is why many protocols stay near 1,200 bytes for each datagram.

## In code
This is a simulation without a real network. A game sends its position seven times as "number,position". A fixed script reorders, loses, repeats and damages the datagrams. The "kernel" checks the UDP checksum. The application uses its own number, because UDP has none.

```python
def checksum(data):
    if len(data) % 2:
        data += b"\0"
    total = 0
    for i in range(0, len(data), 2):
        total += data[i] << 8 | data[i + 1]
        total = (total & 0xFFFF) + (total >> 16)   # add the carry back in
    return ~total & 0xFFFF

# (number sent, damaged on the way?). Number 4 is lost, 2 is late, 5 comes twice.
network = [(1, False), (3, False), (2, False), (5, False), (5, False), (6, True), (7, False)]
newest = position = used = 0
for number, damaged in network:
    text = f"{number},{number * 10}"
    check = checksum(text.encode())      # written by the sender
    if damaged:
        text = text.replace("60", "90")
    if checksum(text.encode()) != check:
        print(text, "-> kernel: bad checksum, dropped")
        continue
    seq, value = map(int, text.split(","))
    if seq <= newest:
        print(text, "-> app: old or repeated, ignored")
        continue
    print(text, f"-> app: used, {seq - newest - 1} missing before it")
    newest, position, used = seq, value, used + 1
print(f"sent 7, used {used}, position {position}")
```

```java
import java.nio.charset.StandardCharsets;

public class Main {
    record Datagram(int number, boolean damaged) {}

    static int checksum(String text) {
        byte[] b = text.getBytes(StandardCharsets.US_ASCII);
        int total = 0;
        for (int i = 0; i < b.length; i += 2) {
            int low = i + 1 < b.length ? b[i + 1] & 0xFF : 0;   // bytes are signed in Java
            total += (b[i] & 0xFF) << 8 | low;
            total = (total & 0xFFFF) + (total >> 16);           // add the carry back in
        }
        return ~total & 0xFFFF;
    }

    public static void main(String[] args) {
        // Number 4 is lost, 2 is late, 5 comes twice, 6 is damaged
        Datagram[] network = { new Datagram(1, false), new Datagram(3, false),
            new Datagram(2, false), new Datagram(5, false), new Datagram(5, false),
            new Datagram(6, true), new Datagram(7, false) };
        int newest = 0, position = 0, used = 0;
        for (Datagram d : network) {
            String text = d.number() + "," + d.number() * 10;
            int check = checksum(text);                         // written by the sender
            if (d.damaged()) text = text.replace("60", "90");
            if (checksum(text) != check) {
                System.out.println(text + " -> kernel: bad checksum, dropped");
                continue;
            }
            String[] parts = text.split(",");
            int seq = Integer.parseInt(parts[0]);
            if (seq <= newest) {
                System.out.println(text + " -> app: old or repeated, ignored");
                continue;
            }
            System.out.printf("%s -> app: used, %d missing before it%n", text, seq - newest - 1);
            newest = seq;
            position = Integer.parseInt(parts[1]);
            used++;
        }
        System.out.printf("sent 7, used %d, position %d%n", used, position);
    }
}
```

```cpp
#include <cstdint>
#include <iostream>
#include <string>
#include <vector>

struct Datagram { int number; bool damaged; };

uint16_t checksum(const std::string& s) {
    uint32_t total = 0;
    for (size_t i = 0; i < s.size(); i += 2) {
        uint32_t high = static_cast<uint8_t>(s[i]);
        uint32_t low = i + 1 < s.size() ? static_cast<uint8_t>(s[i + 1]) : 0;
        total += high << 8 | low;
        total = (total & 0xFFFF) + (total >> 16);   // add the carry back in
    }
    return static_cast<uint16_t>(~total);
}

int main() {
    // Number 4 is lost, 2 is late, 5 comes twice, 6 is damaged
    std::vector<Datagram> network{{1, false}, {3, false}, {2, false}, {5, false},
                                  {5, false}, {6, true}, {7, false}};
    int newest = 0, position = 0, used = 0;
    for (auto [number, damaged] : network) {
        std::string text = std::to_string(number) + "," + std::to_string(number * 10);
        uint16_t check = checksum(text);            // written by the sender
        if (damaged) text.replace(text.find("60"), 2, "90");
        if (checksum(text) != check) {
            std::cout << text << " -> kernel: bad checksum, dropped\n";
            continue;
        }
        size_t comma = text.find(',');
        int seq = std::stoi(text.substr(0, comma));
        if (seq <= newest) {
            std::cout << text << " -> app: old or repeated, ignored\n";
            continue;
        }
        std::cout << text << " -> app: used, " << seq - newest - 1 << " missing before it\n";
        newest = seq;
        position = std::stoi(text.substr(comma + 1));
        used++;
    }
    std::cout << "sent 7, used " << used << ", position " << position << "\n";
}
```

```go
package main

import (
	"fmt"
	"strings"
)

type datagram struct {
	number  int
	damaged bool
}

func checksum(s string) uint16 {
	var total uint32
	for i := 0; i < len(s); i += 2 {
		word := uint32(s[i]) << 8
		if i+1 < len(s) {
			word |= uint32(s[i+1])
		}
		total += word
		total = total&0xFFFF + total>>16 // add the carry back in
	}
	return ^uint16(total)
}

func main() {
	// Number 4 is lost, 2 is late, 5 comes twice, 6 is damaged
	network := []datagram{{1, false}, {3, false}, {2, false}, {5, false},
		{5, false}, {6, true}, {7, false}}
	newest, position, used := 0, 0, 0
	for _, d := range network {
		text := fmt.Sprintf("%d,%d", d.number, d.number*10)
		check := checksum(text) // written by the sender
		if d.damaged {
			text = strings.Replace(text, "60", "90", 1)
		}
		if checksum(text) != check {
			fmt.Println(text, "-> kernel: bad checksum, dropped")
			continue
		}
		var seq, value int
		fmt.Sscanf(text, "%d,%d", &seq, &value)
		if seq <= newest {
			fmt.Println(text, "-> app: old or repeated, ignored")
			continue
		}
		fmt.Printf("%s -> app: used, %d missing before it\n", text, seq-newest-1)
		newest, position = seq, value
		used++
	}
	fmt.Printf("sent 7, used %d, position %d\n", used, position)
}
```

```js
function checksum(text) {
  const b = Buffer.from(text, 'ascii');
  let total = 0;
  for (let i = 0; i < b.length; i += 2) {
    total += (b[i] << 8) | (b[i + 1] ?? 0);
    total = (total & 0xffff) + (total >> 16); // add the carry back in
  }
  return ~total & 0xffff;
}

// [number sent, damaged on the way?]. Number 4 is lost, 2 is late, 5 comes twice.
const network = [[1, false], [3, false], [2, false], [5, false], [5, false], [6, true], [7, false]];
let newest = 0, position = 0, used = 0;
for (const [number, damaged] of network) {
  let text = `${number},${number * 10}`;
  const check = checksum(text);              // written by the sender
  if (damaged) text = text.replace('60', '90');
  if (checksum(text) !== check) {
    console.log(`${text} -> kernel: bad checksum, dropped`);
    continue;
  }
  const [seq, value] = text.split(',').map(Number);
  if (seq <= newest) {
    console.log(`${text} -> app: old or repeated, ignored`);
    continue;
  }
  console.log(`${text} -> app: used, ${seq - newest - 1} missing before it`);
  newest = seq;
  position = value;
  used++;
}
console.log(`sent 7, used ${used}, position ${position}`);
```

```output
1,10 -> app: used, 0 missing before it
3,30 -> app: used, 1 missing before it
2,20 -> app: old or repeated, ignored
5,50 -> app: used, 1 missing before it
5,50 -> app: old or repeated, ignored
6,90 -> kernel: bad checksum, dropped
7,70 -> app: used, 1 missing before it
sent 7, used 4, position 70
```

Only four of seven were used, and the final position is still correct. Each datagram carries the full position, so the newest one is enough. The real checksum also covers the ports, the length and the IP addresses.

**What differs between the languages.** Java bytes are signed, so `& 0xFF` is needed before any arithmetic on network data. With real sockets, look at the size of the buffer that you pass to the read call. If it is smaller than the datagram, the rest is lost. Java's `DatagramPacket` and `recvfrom()` on Linux cut it without an error. Windows also cuts it, but `recvfrom()` reports error 10040 there.

## What goes wrong
- **The app waits forever.** The answer was lost and `recvfrom()` has no time limit. Set a [[timeout]], and send again a few times with growing pauses.
- **Datagrams disappear on a healthy network.** The program reads too slowly and the receive buffer overflows. On Linux look at `UdpRcvbufErrors` in `nstat -az`. Read faster, or ask for a larger buffer with `SO_RCVBUF`. Linux limits that request to `net.core.rmem_max`, so you may have to raise this too.
- **Your server attacks somebody else.** The sender address can be faked. A small question with the victim's address makes your server send a large answer to the victim. This is called **amplification**. Check the address before you send more than you received.
- **It works at home and fails in the office.** Some company networks block UDP. Plan a second way over TCP.

| Choose | When |
|---|---|
| UDP | Late data is useless, or question and answer are tiny |
| TCP | Every byte must arrive, in order |
| [[quic]] | You need reliable delivery without one global order |

## One level deeper
**`connect()` works on a UDP socket.** It sends nothing. It only stores the address of the peer in the kernel. After that the socket accepts datagrams from this peer only, and it can report an ICMP "port unreachable" as "connection refused". On Linux, a socket without `connect()` normally does not show this error at all.

**One system call for each datagram is expensive.** At 1 Gbit/s with 1,200-byte datagrams, a server handles about 100,000 per second. Linux therefore offers `recvmmsg()` for many datagrams in one [[system-call]], and segmentation offload, where the program gives the kernel one large block that is cut late.

**The subtle point: UDP removes the rules, not the reasons for them.** Without [[congestion-control]], a sender that never slows down fills the queues of everybody on the same path. RFC 8085 asks applications to react to loss, and to send at most about one datagram per round trip if they have no real control. A very good answer says: "If I need reliability, order and congestion control on top of UDP, I do not write it. I use QUIC."

The checksum can be zero ("not used") over IPv4. Over IPv6 it is required, apart from special tunnels.

## Check yourself
? What does UDP add to IP?
! Ports, so that the data reaches the right program, a length, and a checksum that finds damaged data. It adds no resending, no order and no speed control.

? You send three datagrams of 100 bytes. Can one read return 300 bytes?
! No. One read returns one datagram. The three can arrive in another order, or some not at all, but they are never joined. With TCP, one read could return all 300 bytes.

? A metrics service receives about 1% fewer datagrams than the clients send, but only at busy times. The network shows no loss. What do you check?
! The receive buffer of the socket. At busy times the program does not read fast enough, and the kernel drops datagrams. The counter `UdpRcvbufErrors` grows. Read in a separate thread, read in batches, or use a larger buffer.

? Why does a game send full positions and not "moved 2 to the left"?
! A lost "moved 2" makes the position wrong forever. A lost full position is repaired by the next datagram, so nothing must be sent again.
