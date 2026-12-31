short: QUIC is a transport protocol on top of UDP. It gives reliable, encrypted, independent streams with a faster start than TCP plus TLS. HTTP/3 is HTTP carried by QUIC.
lessons: tcp-udp/9, http-https/18, http-https/19
---
## In plain words
Imagine three families in one long queue at a single supermarket checkout. One customer forgot his wallet, and everybody behind him waits, although they have nothing to do with him. Now give each family its own checkout. The forgotten wallet stops one family only.

TCP is the single queue: all bytes have one global order. **QUIC** is the supermarket with many checkouts: one connection that carries many independent, reliable and encrypted streams of bytes, built on top of UDP. A **stream** is one ordered flow of bytes, for example one file. **HTTP/3** is the version of HTTP that sends each request on its own QUIC stream.

## Why it exists
HTTP/2 already sends many requests over one TCP connection. But TCP does not know about requests. It sees one row of bytes. When one packet is lost, TCP holds back all later bytes, also those of other requests. This is [[head-of-line-blocking]].

TCP has two more limits that are hard to repair:

- **A late first request.** TCP does its handshake first, then comes the [[tls-handshake]]. With TLS 1.3 that is two round trips before the first request.
- **Tied to addresses.** A [[tcp-connection]] is named by two IP addresses and two ports. When a phone leaves the Wi-Fi, its address changes and the connection is dead.

Why not change TCP? It lives in the kernel of every machine, and many firewalls and routers on the path look into its header and drop what they do not know. A new kind of IP protocol would be dropped even more often. [[udp]] passes most networks and adds almost nothing. So QUIC puts its own rules inside UDP datagrams, encrypts them, and runs inside the application, where an update is easy.

## How it works
```layers
HTTP/3 | Requests and responses, one stream for each
QUIC | Streams, resending, flow and congestion control, TLS 1.3
UDP | Ports and a checksum
IP | Addresses and routing
```

### One handshake for both jobs
The first packet of the client already contains the first TLS message. After **one** round trip the keys are ready and the client sends its request. A client that was here before can send a request in its very first packet. This is called **0-RTT**.

### Packets and frames
A QUIC packet contains **frames**. A STREAM frame says: stream number, offset, data. The packet has a packet number.

```graph
node Packet 7 0 0
node Stream 0 frame 1 0 queue
node Stream 4 frame 1 1 queue
node File A 2 0
node File B 2 1
Packet 7 -> Stream 0 frame
Packet 7 -> Stream 4 frame
Stream 0 frame -> File A: offset 0
Stream 4 frame -> File B: offset 900
```

1. The receiver puts each piece in its stream by the offset. A gap in one stream does not stop another stream.
2. The receiver confirms **packet numbers**.
3. A packet is declared lost when a packet sent at least 3 numbers later was confirmed, or when it is older than about 9/8 of a round trip and a later one was confirmed.
4. The sender puts the lost **frames** into a new packet with a **new number**. A number is never used twice. So an acknowledgement always says exactly which delivery arrived, and the measured round trip is clean. In TCP a resent segment has the same sequence number, and the sender may have to guess.

### Connection IDs
Each packet to the server carries a **connection ID**. The server gives the client several of these IDs in advance. When the client moves to a new network, it uses a fresh one. The server knows all of them and still finds the connection, but an observer cannot link the two networks. The server first sends a random challenge to the new address, so that nobody can redirect traffic to a victim.

## Worked example
The round trip is 60 ms, so one direction takes 30 ms. The server sends five packets, one per millisecond. Packet 2 is lost. The client confirms each packet at once.

| Packet | Contains | Sent at | Arrives at |
|---|---|---|---|
| 1 | A, bytes 0 to 3 | 0 | 30 |
| 2 | B, bytes 0 to 3 | 1 | lost |
| 3 | A, bytes 4 to 7 | 2 | 32 |
| 4 | C, bytes 0 to 2 | 3 | 33 |
| 5 | B, bytes 4 to 6 | 4 | 34 |
| 6 | B, bytes 0 to 3 again | 64 | 94 |

The confirmation of packet 5 reaches the server at 34 + 30 = 64 ms. Now packet 2 is 3 numbers behind, so its data leaves again in packet 6.

```timeline
unit ms
QUIC, file A: 30-32 complete
QUIC, file C: 30-33 complete
QUIC, file B: 30-94! waits for its own gap
One order, file A: 30-94! waits for B
One order, file C: 30-94! waits for B
```

The loss costs file B the same in both worlds. The difference is that A and C are ready about 60 ms earlier.

**The start.** With the same 60 ms, a new connection gets the first byte of the answer after 180 ms with TCP and TLS 1.3 (3 round trips), after 120 ms with QUIC, and after 60 ms with 0-RTT, plus the time of the server.

## In code
This simulation replays the table without a network. It puts each packet into two receivers: one keeps an order for each stream, the other keeps one order for everything, like TCP.

```python
frames = [("A", 0, "red-"), ("B", 0, "one-"), ("A", 4, "blue"), ("C", 0, "sun"), ("B", 4, "two")]
packets = list(enumerate(frames, start=1))    # (packet number, frame)
LOST = 2

next_offset = {}      # stream -> first byte that is still missing
waiting = {}          # (stream, offset) -> data that came too early
arrived, next_frame = set(), 0                # the receiver with one global order
resent = False

for number, frame in packets:                 # the list grows when data is sent again
    if number == LOST:
        print(f"packet {number}: lost")
        continue
    stream, offset, data = frame
    waiting[stream, offset] = data
    ready = ""
    while (stream, next_offset.get(stream, 0)) in waiting:
        piece = waiting.pop((stream, next_offset.get(stream, 0)))
        next_offset[stream] = next_offset.get(stream, 0) + len(piece)
        ready += piece
    arrived.add(frames.index(frame))
    ordered = []
    while next_frame in arrived:
        ordered.append(frames[next_frame][0] + ":" + frames[next_frame][2])
        next_frame += 1
    print(f"packet {number}: streams give {stream + ':' + ready if ready else 'nothing'}"
          f" | one order gives {' '.join(ordered) or 'nothing'}")
    if not resent and number - LOST >= 3:     # the loss rule of QUIC
        resent = True
        packets.append((len(packets) + 1, frames[LOST - 1]))   # same data, new number
        print(f"packet {LOST} is 3 behind, its data goes into packet {len(packets)}")
```

```java
import java.util.*;

public class Main {
    record Frame(String stream, int offset, String data) {}
    static final int LOST = 2;

    public static void main(String[] args) {
        List<Frame> frames = List.of(new Frame("A", 0, "red-"), new Frame("B", 0, "one-"),
            new Frame("A", 4, "blue"), new Frame("C", 0, "sun"), new Frame("B", 4, "two"));
        List<Frame> packets = new ArrayList<>(frames);        // index + 1 = packet number
        Map<String, Integer> nextOffset = new HashMap<>();    // first byte still missing
        Map<String, String> waiting = new HashMap<>();        // "stream@offset" -> early data
        Set<Integer> arrived = new HashSet<>();               // receiver with one global order
        int nextFrame = 0;
        boolean resent = false;

        for (int number = 1; number <= packets.size(); number++) {  // the list can grow
            if (number == LOST) {
                System.out.println("packet " + number + ": lost");
                continue;
            }
            Frame f = packets.get(number - 1);
            waiting.put(f.stream() + "@" + f.offset(), f.data());
            StringBuilder ready = new StringBuilder();
            String piece;
            while ((piece = waiting.remove(
                    f.stream() + "@" + nextOffset.getOrDefault(f.stream(), 0))) != null) {
                nextOffset.merge(f.stream(), piece.length(), Integer::sum);
                ready.append(piece);
            }
            arrived.add(frames.indexOf(f));
            List<String> ordered = new ArrayList<>();
            while (arrived.contains(nextFrame)) {
                Frame o = frames.get(nextFrame++);
                ordered.add(o.stream() + ":" + o.data());
            }
            System.out.printf("packet %d: streams give %s | one order gives %s%n", number,
                ready.isEmpty() ? "nothing" : f.stream() + ":" + ready,
                ordered.isEmpty() ? "nothing" : String.join(" ", ordered));
            if (!resent && number - LOST >= 3) {              // the loss rule of QUIC
                resent = true;
                packets.add(frames.get(LOST - 1));            // same data, new number
                System.out.printf("packet %d is 3 behind, its data goes into packet %d%n",
                    LOST, packets.size());
            }
        }
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <set>
#include <string>
#include <vector>

struct Frame { char stream; size_t offset; std::string data; size_t index; };

int main() {
    const std::vector<Frame> frames{{'A', 0, "red-", 0}, {'B', 0, "one-", 1},
        {'A', 4, "blue", 2}, {'C', 0, "sun", 3}, {'B', 4, "two", 4}};
    const size_t lost = 2;
    std::vector<Frame> packets = frames;                       // index + 1 = packet number
    std::map<char, size_t> next_offset;                        // first byte still missing
    std::map<std::pair<char, size_t>, std::string> waiting;    // data that came too early
    std::set<size_t> arrived;                                  // receiver with one global order
    size_t next_frame = 0;
    bool resent = false;

    for (size_t number = 1; number <= packets.size(); number++) {   // the vector can grow
        if (number == lost) { std::cout << "packet " << number << ": lost\n"; continue; }
        const Frame f = packets[number - 1];                   // a copy: push_back may move all
        waiting[{f.stream, f.offset}] = f.data;
        std::string ready, ordered;
        size_t& next = next_offset[f.stream];                  // starts at 0
        for (auto it = waiting.find({f.stream, next}); it != waiting.end();
             it = waiting.find({f.stream, next})) {
            ready += it->second;
            next += it->second.size();
            waiting.erase(it);
        }
        arrived.insert(f.index);
        for (; arrived.contains(next_frame); next_frame++)
            ordered += std::string(" ") + frames[next_frame].stream + ":" + frames[next_frame].data;
        std::cout << "packet " << number << ": streams give "
                  << (ready.empty() ? "nothing" : std::string(1, f.stream) + ":" + ready)
                  << " | one order gives" << (ordered.empty() ? " nothing" : ordered) << "\n";
        if (!resent && number >= lost + 3) {                   // the loss rule of QUIC
            resent = true;
            packets.push_back(frames[lost - 1]);               // same data, new number
            std::cout << "packet " << lost << " is 3 behind, its data goes into packet "
                      << packets.size() << "\n";
        }
    }
}
```

```go
package main

import "fmt"

type frame struct {
	stream string
	offset int
	data   string
}

func orNothing(s string) string {
	if s == "" {
		return " nothing"
	}
	return s
}
func main() {
	frames := []frame{{"A", 0, "red-"}, {"B", 0, "one-"}, {"A", 4, "blue"},
		{"C", 0, "sun"}, {"B", 4, "two"}}
	const lost = 2
	packets := []int{0, 1, 2, 3, 4}         // packet number - 1 -> which frame it carries
	nextOffset := map[string]int{}          // first byte still missing
	waiting := map[string]string{}          // "stream offset" -> data that came too early
	arrived, nextFrame := map[int]bool{}, 0 // the receiver with one global order
	for number := 1; number <= len(packets); number++ { // the slice can grow
		if number == lost {
			fmt.Printf("packet %d: lost\n", number)
			continue
		}
		f := frames[packets[number-1]]
		waiting[fmt.Sprint(f.stream, f.offset)] = f.data
		ready, ordered := "", ""
		for {
			at := fmt.Sprint(f.stream, nextOffset[f.stream])
			if waiting[at] == "" {
				break
			}
			ready += waiting[at]
			nextOffset[f.stream] += len(waiting[at])
			delete(waiting, at)
		}
		if ready != "" {
			ready = " " + f.stream + ":" + ready
		}
		for arrived[packets[number-1]] = true; arrived[nextFrame]; nextFrame++ {
			ordered += " " + frames[nextFrame].stream + ":" + frames[nextFrame].data
		}
		fmt.Printf("packet %d: streams give%s | one order gives%s\n",
			number, orNothing(ready), orNothing(ordered))
		if len(packets) == len(frames) && number-lost >= 3 { // the loss rule of QUIC
			packets = append(packets, lost-1) // same data, new number
			fmt.Printf("packet %d is 3 behind, its data goes into packet %d\n", lost, len(packets))
		}
	}
}
```

```js
const frames = [['A', 0, 'red-'], ['B', 0, 'one-'], ['A', 4, 'blue'],
  ['C', 0, 'sun'], ['B', 4, 'two']];
const LOST = 2;
const packets = [...frames];      // index + 1 = packet number
const nextOffset = {};            // stream -> first byte that is still missing
const waiting = new Map();        // 'stream@offset' -> data that came too early
const arrived = new Set();        // the receiver with one global order
let nextFrame = 0, resent = false;

for (let number = 1; number <= packets.length; number++) { // the array can grow
  if (number === LOST) {
    console.log(`packet ${number}: lost`);
    continue;
  }
  const frame = packets[number - 1], [stream, offset, data] = frame;
  waiting.set(`${stream}@${offset}`, data);
  nextOffset[stream] ??= 0;
  let ready = '';
  for (let key; waiting.has(key = `${stream}@${nextOffset[stream]}`);) {
    const piece = waiting.get(key);
    waiting.delete(key);
    nextOffset[stream] += piece.length;
    ready += piece;
  }
  arrived.add(frames.indexOf(frame));
  const ordered = [];
  for (; arrived.has(nextFrame); nextFrame++) {
    ordered.push(`${frames[nextFrame][0]}:${frames[nextFrame][2]}`);
  }
  console.log(`packet ${number}: streams give ${ready ? stream + ':' + ready : 'nothing'}` +
    ` | one order gives ${ordered.join(' ') || 'nothing'}`);
  if (!resent && number - LOST >= 3) {      // the loss rule of QUIC
    resent = true;
    packets.push(frames[LOST - 1]);         // same data, new number
    console.log(`packet ${LOST} is 3 behind, its data goes into packet ${packets.length}`);
  }
}
```

```output
packet 1: streams give A:red- | one order gives A:red-
packet 2: lost
packet 3: streams give A:blue | one order gives nothing
packet 4: streams give C:sun | one order gives nothing
packet 5: streams give nothing | one order gives nothing
packet 2 is 3 behind, its data goes into packet 6
packet 6: streams give B:one-two | one order gives B:one- A:blue C:sun B:two
```

**What differs between the languages.** The programs loop over a list that grows. In C++ that is dangerous: `push_back` can move all elements, so a reference to an old element becomes invalid. The program makes a copy for this reason. It also writes `number >= lost + 3`, because `number - lost` with unsigned numbers becomes huge when it should be negative. In Java, a for-each loop over the growing list would throw `ConcurrentModificationException`.

## What goes wrong
- **UDP port 443 is blocked.** Some company networks allow only TCP. Keep HTTP/2 working, and start TCP soon after QUIC gets no answer.
- **0-RTT data is repeated.** An attacker can record the first packets and send them again. Accept only requests with [[idempotency]], such as a plain GET.
- **The load balancer breaks migration.** It chooses a server by a hash of addresses and ports. After a network change the packets reach a server that does not know the connection. The [[load-balancer]] must read a server number inside the connection ID.
- **CPU use grows.** Each packet is encrypted alone, and kernels and network cards were tuned for TCP for decades. Send and receive UDP in batches.

| Choose | When |
|---|---|
| HTTP/3 | Phones, long distances, lossy networks, many files at once |
| HTTP/2 over TCP | Inside a data centre, or as the fallback |

## One level deeper
**Streams are independent for order, not for speed.** All streams share one [[congestion-control]] state. When packet 2 is lost, the window shrinks for the whole connection, so A and C also become slower. A very good answer names this limit.

Two more places where streams still wait for each other:

- One packet can carry frames of several streams. If it is lost, all of them have a gap.
- HTTP/3 compresses headers with QPACK. A header may refer to a table entry that comes on another stream. If that entry is late, the request waits. The encoder can avoid such references and lose some compression.

**Protection against fake addresses.** UDP has no handshake that proves an address. So the client must fill its first datagram to at least **1,200 bytes**, and the server may send at most **three times** the bytes it received until the address is confirmed. A large certificate chain can exceed this limit and cost one more round trip.

**How a browser learns about HTTP/3.** The first visit often uses TCP. The answer has the header `alt-svc: h3=":443"; ma=86400`, or a DNS record of type HTTPS says the same.

QUIC version 1 is RFC 9000 from 2021. HTTP/3 is RFC 9114 from 2022.

## Check yourself
? HTTP/3 uses UDP. Can parts of a page get lost?
! No. QUIC numbers packets, confirms them and sends lost data again. UDP only carries the packets.

? Why does a resent frame travel under a new packet number?
! An acknowledgement then names exactly one delivery. The sender knows which copy arrived and measures a correct round trip. The stream number and the offset say where the bytes belong.

? A page loads one single large file over a clean fibre line. How much does HTTP/3 help?
! Little. There is one stream, so there is nothing to separate, and almost nothing is lost. Only the start is one round trip faster.

? After the change to HTTP/3, users who walk from Wi-Fi to mobile data still lose their connection. What do you suspect?
! The load balancer. It probably hashes addresses and ports, so the packets from the new address reach another server. Route by the connection ID.
