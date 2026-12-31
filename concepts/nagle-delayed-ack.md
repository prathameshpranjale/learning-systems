short: Nagle's algorithm holds back small writes, and delayed ACK holds back confirmations. Both save packets. Together they can make a small request wait about 40 ms for nothing.
lessons: tcp-udp/3, tcp-udp/18
---
## In plain words
Two polite people stand at a door. The first one says: "I will bring the second box when you confirm the first." The other one thinks: "I will confirm when I have something else to say too." Both wait, although the door is open. After a moment, the second person gives up and confirms.

The first person is **Nagle's algorithm** in the sender: while earlier data is unconfirmed, keep small new pieces and collect them. The second person is **delayed ACK** in the receiver: do not confirm small data at once, because an answer may leave soon and can carry the ACK for free.

## Why it exists
Each TCP segment has at least 40 bytes of headers: 20 for IP and 20 for TCP. If a program sends one byte, the packet has 41 bytes. In 1984, on slow lines with many people who typed in remote terminals, such tiny packets caused congestion. John Nagle described the problem and his solution in RFC 896.

The receiver had a similar problem. A remote terminal gets one key, confirms it, and then sends the same letter back for the screen. That is an empty ACK packet and an answer packet a moment later. If the receiver waits a little, one packet does both jobs.

Each idea is good alone, but neither side knows what the other one waits for.

## How it works
### The sender: Nagle
When the program writes data, the kernel asks:

1. Is there enough for a full segment (often 1,460 bytes)? Send it now.
2. Is nothing unconfirmed on the way? Send it now, even if it is small.
3. Otherwise keep it. Add later writes to it. Send when an ACK arrives or when the segment is full.

There is no timer in this rule. The ACK is the clock. On a fast network it comes quickly, and on a slow network more data is collected.

### The receiver: delayed ACK
1. Two full segments arrived? Send an ACK now.
2. The program sends an answer? Put the ACK into this packet.
3. Otherwise start a timer. On Linux it is 40 ms at least and 200 ms at most. The standard allows up to 500 ms.

### Together
The program sends a header in one `write` and the body in a second one. The server can answer only when it has both.

```seq
Client -> Server: header, 200 bytes
note: The client keeps the body until the header is confirmed
note: The server keeps the ACK, because the request is not complete
Server --> Client: ACK after 40 ms
Client -> Server: body, 300 bytes
Server --> Client: answer
```

The pattern that hurts is **write, write, read**. A program that does write, read, write, read has no problem, because each answer carries the ACK.

## Worked example
The round trip is 10 ms, so one direction needs 5 ms. The server needs no time to calculate. The delayed ACK timer is 40 ms.

| Time | Two writes with Nagle | One write |
|---|---|---|
| 0 ms | Header leaves, body waits | Header and body leave together |
| 5 ms | Header arrives, ACK timer starts | Request is complete, answer leaves |
| 10 ms | | **Answer arrives** |
| 45 ms | Timer ends, ACK leaves | |
| 50 ms | ACK arrives, body leaves | |
| 55 ms | Request is complete, answer leaves | |
| 60 ms | **Answer arrives** | |

The request takes 60 ms and not 10 ms. The 50 extra milliseconds are the 40 ms timer plus one more round trip. No packet was lost.

Now the good side of Nagle. A program writes 100 pieces of 20 bytes. Without Nagle this makes 100 packets: `100 x (20 + 40) = 6,000` bytes for 2,000 bytes of data. With Nagle the first 20 bytes leave alone, then one full segment of 1,460 bytes, then the remaining 520 bytes. That is 3 packets and `2,000 + 3 x 40 = 2,120` bytes.

## In code
A simulation of one request with a round trip of 2 ms, as inside a company network. The input is a list of write sizes, all made at time 0. The function applies the classic rules above (Linux confirms a little sooner, see below) and calculates packets, bytes on the wire, and the time until the answer is back.

```python
MSS, HEADERS, ONE_WAY, DELAYED_ACK = 1460, 40, 1, 40      # bytes, bytes, ms, ms

def request(name, writes, nagle):
    packets = full = waiting = 0
    for size in writes:                      # every write happens at time 0
        waiting += size
        while waiting >= MSS:                # a full segment never waits
            packets, full, waiting = packets + 1, full + 1, waiting - MSS
        if waiting > 0 and (not nagle or packets == 0):
            packets, waiting = packets + 1, 0
    last = 0                                 # when the last data leaves
    if waiting > 0:                          # Nagle keeps the rest until an ACK arrives
        ack_delay = 0 if full >= 2 else DELAYED_ACK
        last = ONE_WAY + ack_delay + ONE_WAY
        packets += 1
    wire = sum(writes) + packets * HEADERS
    print(f"{name}: {packets} packets, {wire} bytes, answer after {last + 2 * ONE_WAY} ms")

request("header + body, Nagle", [200, 300], True)
request("header + body, NODELAY", [200, 300], False)
request("one write, Nagle", [500], True)
request("100 small writes, Nagle", [20] * 100, True)
request("100 small writes, NODELAY", [20] * 100, False)
```

```java
import java.util.*;

public class Main {
    static final int MSS = 1460, HEADERS = 40, ONE_WAY = 1, DELAYED_ACK = 40; // bytes and ms

    static void request(String name, List<Integer> writes, boolean nagle) {
        int packets = 0, full = 0, waiting = 0, total = 0;
        for (int size : writes) { // every write happens at time 0
            total += size;
            waiting += size;
            for (; waiting >= MSS; waiting -= MSS) { // a full segment never waits
                packets++;
                full++;
            }
            if (waiting > 0 && (!nagle || packets == 0)) {
                packets++;
                waiting = 0;
            }
        }
        int last = 0; // when the last data leaves
        if (waiting > 0) { // Nagle keeps the rest until an ACK arrives
            last = ONE_WAY + (full >= 2 ? 0 : DELAYED_ACK) + ONE_WAY;
            packets++;
        }
        System.out.printf("%s: %d packets, %d bytes, answer after %d ms%n",
                name, packets, total + packets * HEADERS, last + 2 * ONE_WAY);
    }

    public static void main(String[] args) {
        request("header + body, Nagle", List.of(200, 300), true);
        request("header + body, NODELAY", List.of(200, 300), false);
        request("one write, Nagle", List.of(500), true);
        request("100 small writes, Nagle", Collections.nCopies(100, 20), true);
        request("100 small writes, NODELAY", Collections.nCopies(100, 20), false);
    }
}
```

```cpp
#include <iostream>
#include <string>
#include <vector>

constexpr int MSS = 1460, HEADERS = 40, ONE_WAY = 1, DELAYED_ACK = 40;  // bytes and ms

void request(const std::string& name, const std::vector<int>& writes, bool nagle) {
    int packets = 0, full = 0, waiting = 0, total = 0;
    for (int size : writes) {  // every write happens at time 0
        total += size;
        waiting += size;
        for (; waiting >= MSS; waiting -= MSS) {  // a full segment never waits
            packets++;
            full++;
        }
        if (waiting > 0 && (!nagle || packets == 0)) {
            packets++;
            waiting = 0;
        }
    }
    int last = 0;       // when the last data leaves
    if (waiting > 0) {  // Nagle keeps the rest until an ACK arrives
        last = ONE_WAY + (full >= 2 ? 0 : DELAYED_ACK) + ONE_WAY;
        packets++;
    }
    std::cout << name << ": " << packets << " packets, " << total + packets * HEADERS
              << " bytes, answer after " << last + 2 * ONE_WAY << " ms\n";
}

int main() {
    const std::vector<int> small(100, 20);
    request("header + body, Nagle", {200, 300}, true);
    request("header + body, NODELAY", {200, 300}, false);
    request("one write, Nagle", {500}, true);
    request("100 small writes, Nagle", small, true);
    request("100 small writes, NODELAY", small, false);
}
```

```go
package main

import (
	"fmt"
	"slices"
)

const mss, headers, oneWay, delayedAck = 1460, 40, 1, 40 // bytes, bytes, ms, ms

func request(name string, writes []int, nagle bool) {
	packets, full, waiting, total := 0, 0, 0, 0
	for _, size := range writes { // every write happens at time 0
		total += size
		waiting += size
		for ; waiting >= mss; waiting -= mss { // a full segment never waits
			packets++
			full++
		}
		if waiting > 0 && (!nagle || packets == 0) {
			packets++
			waiting = 0
		}
	}
	last := 0        // when the last data leaves
	if waiting > 0 { // Nagle keeps the rest until an ACK arrives
		last = oneWay + delayedAck + oneWay
		if full >= 2 {
			last -= delayedAck
		}
		packets++
	}
	fmt.Printf("%s: %d packets, %d bytes, answer after %d ms\n",
		name, packets, total+packets*headers, last+2*oneWay)
}

func main() {
	small := slices.Repeat([]int{20}, 100)
	request("header + body, Nagle", []int{200, 300}, true)
	request("header + body, NODELAY", []int{200, 300}, false)
	request("one write, Nagle", []int{500}, true)
	request("100 small writes, Nagle", small, true)
	request("100 small writes, NODELAY", small, false)
}
```

```js
const MSS = 1460, HEADERS = 40, ONE_WAY = 1, DELAYED_ACK = 40; // bytes, bytes, ms, ms

function request(name, writes, nagle) {
  let packets = 0, full = 0, waiting = 0, total = 0;
  for (const size of writes) {           // every write happens at time 0
    total += size;
    waiting += size;
    for (; waiting >= MSS; waiting -= MSS) { // a full segment never waits
      packets++;
      full++;
    }
    if (waiting > 0 && (!nagle || packets === 0)) {
      packets++;
      waiting = 0;
    }
  }
  let last = 0;                          // when the last data leaves
  if (waiting > 0) {                     // Nagle keeps the rest until an ACK arrives
    last = ONE_WAY + (full >= 2 ? 0 : DELAYED_ACK) + ONE_WAY;
    packets++;
  }
  console.log(`${name}: ${packets} packets, ${total + packets * HEADERS} bytes, ` +
    `answer after ${last + 2 * ONE_WAY} ms`);
}

const small = Array(100).fill(20);
request('header + body, Nagle', [200, 300], true);
request('header + body, NODELAY', [200, 300], false);
request('one write, Nagle', [500], true);
request('100 small writes, Nagle', small, true);
request('100 small writes, NODELAY', small, false);
```

```output
header + body, Nagle: 2 packets, 580 bytes, answer after 44 ms
header + body, NODELAY: 2 packets, 580 bytes, answer after 2 ms
one write, Nagle: 1 packets, 540 bytes, answer after 2 ms
100 small writes, Nagle: 3 packets, 2120 bytes, answer after 44 ms
100 small writes, NODELAY: 100 packets, 6000 bytes, answer after 2 ms
```

**What differs between the languages.** The option is always `TCP_NODELAY`, but the start value differs. Go turns it **on** for every TCP connection. Python's plain sockets, Java's `Socket` and C++ keep the system default, which is off. Python's asyncio turns it on since version 3.6. In Node, a plain `net` socket has it off, but the HTTP server (since version 18) and the default HTTP agent of the client turn it on.

## What goes wrong
| Symptom | Cause | Fix |
|---|---|---|
| Small requests take about 40 ms, large ones are fast | Write, write, read with Nagle | Build the message in one buffer and write once. Set `TCP_NODELAY` too |
| Many tiny packets and high CPU after `TCP_NODELAY` | The program writes in small pieces, and each one is now a packet | Use a buffered writer and flush at the end of a message |
| The delay is still there with `TCP_NODELAY` | The other side also writes in pieces, or a proxy between them does | Set it on both sides and check each socket on the path |
| The buffered writer never sends | The program forgot `flush()` | Flush before you wait for an answer |

`TCP_NODELAY` does not make the network faster, and it does not turn off delayed ACK. It only removes the wait in the sender. Writing once is the better fix, because it removes the wait **and** the extra packet.

## One level deeper
**Linux uses a softer Nagle.** The original rule holds small data while **anything** is unconfirmed. Linux holds it only while an earlier **small** segment is unconfirmed. This is Minshall's change. It helps a program that writes 2,000 bytes: one full segment leaves, and the small rest of 540 bytes leaves at once too. The problem with two small writes remains.

**Linux also confirms sooner.** It does not wait for two full segments. It sends the ACK as soon as **more than one** full segment of data is unconfirmed. In the example with 100 small writes, 20 + 1,460 bytes are enough, so on Linux the answer would come after about 4 ms and not 44. Header and body stay slow, because 200 bytes are far below the limit.

**A quick test may hide the problem.** At the start of a connection, Linux confirms the first segments at once, so that the sender's window can grow. This is quick ACK mode. A test with one request looks fine, and the delay appears later on a connection that is reused. The option `TCP_QUICKACK` asks for this mode, but it is not permanent.

**The opposite option.** `TCP_CORK` on Linux tells the kernel: send only full segments until I remove the cork. A web server can cork the socket, write the headers, call `sendfile()` for the file, and remove the cork. The kernel waits at most 200 ms. The flag `MSG_MORE` does the same for one `send()`.

**Do not turn off everything.** Delayed ACK also lowers the number of packets for normal request and answer traffic. A server that answers within some milliseconds sends no empty ACK at all.

**How to see it.** In a capture, look for a gap of about 40 ms that ends with an **empty ACK**, followed at once by a small data segment from the other side. The [[tcp-segment|sequence numbers]] show that nothing was lost. A gap of 200 ms that ends with a repeated sequence number is a different problem: [[retransmission|retransmission]].

## Check yourself
? What does Nagle's algorithm wait for?
! For an ACK of the data on the way, or for enough data to fill a segment. It has no timer of its own.

? Why does a delayed ACK usually cost nothing?
! In a request and answer protocol, the answer leaves soon and carries the ACK. The delay hurts only when the sender waits for this ACK before it sends the rest of the request.

? You may change only one thing: set `TCP_NODELAY`, or join the two writes. Which do you choose?
! Join the writes. The request then leaves as one packet, with or without Nagle. `TCP_NODELAY` also removes the delay, but it sends two packets, and each later small write becomes a packet too.

? A client was moved from Go to Java. The server did not change. Now each small call on a reused connection takes 44 ms and not 2 ms. What is your first idea?
! Go sets `TCP_NODELAY` by default, and a Java `Socket` does not. The new client probably writes the header and the body separately. Join them with a `BufferedOutputStream` and one `flush()`, and call `setTcpNoDelay(true)`.
