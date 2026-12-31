short: Head-of-line blocking means that the first item in a queue is stuck and holds up all items behind it. HTTP/2 removed one such queue with multiplexing, but TCP below it still has another one.
lessons: http-https/0, http-https/6, http-https/18, http-https/13
---
## In plain words
One checkout is open in a supermarket. The first customer looks for a lost card. You have one bottle of water and exact change, but you wait, because the order of the queue is fixed. The delay is not your fault and not caused by your purchase.

This is **head-of-line blocking**: things must leave in order, so one slow item at the front delays everything behind it. In web traffic it happens in two places. The first is the order of the answers in HTTP/1.1. The second is the order of the bytes in TCP. **HTTP/2** solves the first and not the second.

## Why it exists
A modern page needs dozens of files. In HTTP/1.1 a connection handles one [[http-request]] at a time: send, wait for the whole answer, send the next one. A slow answer blocks the connection.

The standard allowed **pipelining**, which means sending several requests without waiting. But the answers have no number, so the client can match them only by order. The server must return them in the order of the requests. If the first one needs a slow database query, finished answers wait behind it. Many proxies also handled pipelining badly, and browsers gave it up.

The workaround was about six connections per host. Each one needs its own handshakes and starts slowly. With 60 files, 54 of them still wait at first.

## How it works
### HTTP/2: many streams on one connection
HTTP/2 cuts each message into **frames** and writes a **stream** number on each frame. One request and its response share one stream. Now frames of different answers can be mixed, because the receiver sorts them by number. This is **multiplexing**.

```seq
Browser -> Server: HEADERS stream 1 (GET /report)
Browser -> Server: HEADERS stream 3 (GET /logo)
note: The report needs 300 ms, the logo is ready
Server --> Browser: HEADERS + DATA stream 3, end
Server --> Browser: HEADERS + DATA stream 1, end
```

The logo overtakes the report. The queue at the HTTP level is gone, and one connection is enough.

### TCP: still one queue
All these frames travel inside one [[tcp-connection]]. TCP promises a single ordered row of bytes. It numbers the bytes (see [[tcp-segment]]), but it knows nothing about streams. When one segment is lost:

1. The segments behind it arrive, and the kernel of the receiver keeps them in its buffer.
2. The kernel may not give them to the application, because there is a gap.
3. The sender notices the loss and sends the segment again. This takes about one round trip or more.
4. The gap closes, and all waiting bytes are delivered at once.

During step 3 **every** stream stands still, although only one of them lost data.

### HTTP/3: one queue per stream
HTTP/3 runs over [[quic]]. There the transport itself knows the streams. A lost packet delays only the streams that had data in it.

## Worked example
Three answers, A, B and C, have three packets each. They are sent mixed, and one packet arrives every 10 ms. Packet 4 belongs to A. It is lost, and the second copy arrives 100 ms later than planned.

```cells
Packet: 1, 2, 3, *4, 5, 6, 7, 8, 9
Stream: A, B, C, *A, B, C, A, B, C
Arrives at ms: 10, 20, 30, *140, 50, 60, 70, 80, 90
```

With one order for all, packets 5 to 9 are there but must wait for packet 4. With one order per stream, only packet 7 waits, because it is the only later one of A.

| Complete after | A | B | C | Packets that wait |
|---|---|---|---|---|
| No loss | 70 ms | 80 ms | 90 ms | 0 |
| HTTP/2 over TCP | 140 ms | **140 ms** | **140 ms** | 5 |
| HTTP/3 over QUIC | 140 ms | 80 ms | 90 ms | 1 |

A is not faster with QUIC. Its data really was lost. The difference is that B and C do not pay for it.

## In code
A simulation of both queues. The first part uses its own numbers, the second part uses the packets from above. In the first part, HTTP/1.1 handles the three requests one after another, and HTTP/2 works on all three at the same time. The second part delivers the nine packets under each rule. The function gets a "lane" for each packet, and packets in one lane must stay in order.

```python
def lanes_done(arrival, lane_of):
    ready, done, waiting = {}, {}, 0
    for n, at in enumerate(arrival):
        lane = lane_of(n)
        # A packet leaves only after all earlier packets of its lane
        ready[lane] = max(ready.get(lane, 0), at)
        waiting += ready[lane] > at
        done["ABC"[n % 3]] = ready[lane]
    return done, waiting

def show(title, done, tail=""):
    print(title + ":", ", ".join(f"{s} {done[s]}" for s in "ABC") + tail)

work = {"A": 300, "B": 20, "C": 20}
print("1. The server works on three requests (ms)")
clock, in_order = 0, {}
for name, ms in work.items():
    clock += ms
    in_order[name] = clock
show("HTTP/1.1, one connection", in_order)
show("HTTP/2, one stream each", work)

print("2. Packet 4 is lost and comes 100 ms later")
planned = [10 * (n + 1) for n in range(9)]
actual = [at + 100 if n == 3 else at for n, at in enumerate(planned)]
for title, arrival, lane_of in [
    ("no loss", planned, lambda n: 0),
    ("one order for all, TCP", actual, lambda n: 0),
    ("one order per stream, QUIC", actual, lambda n: n % 3),
]:
    done, waiting = lanes_done(arrival, lane_of)
    show(title, done, f" ({waiting} packets wait)")
```

```java
import java.util.function.IntUnaryOperator;

public class Main {
    static void show(String title, int[] done, String tail) {
        System.out.printf("%s: A %d, B %d, C %d%s%n", title, done[0], done[1], done[2], tail);
    }

    static void deliver(String title, int[] arrival, IntUnaryOperator laneOf) {
        int[] ready = new int[3], done = new int[3];
        int waiting = 0;
        for (int n = 0; n < arrival.length; n++) {
            int lane = laneOf.applyAsInt(n);
            // A packet leaves only after all earlier packets of its lane
            ready[lane] = Math.max(ready[lane], arrival[n]);
            if (ready[lane] > arrival[n]) waiting++;
            done[n % 3] = ready[lane];
        }
        show(title, done, " (" + waiting + " packets wait)");
    }

    public static void main(String[] args) {
        int[] work = {300, 20, 20}, inOrder = new int[3];
        System.out.println("1. The server works on three requests (ms)");
        int clock = 0;
        for (int i = 0; i < 3; i++) inOrder[i] = clock += work[i];
        show("HTTP/1.1, one connection", inOrder, "");
        show("HTTP/2, one stream each", work, "");

        System.out.println("2. Packet 4 is lost and comes 100 ms later");
        int[] planned = new int[9];
        for (int n = 0; n < 9; n++) planned[n] = 10 * (n + 1);
        int[] actual = planned.clone();
        actual[3] += 100;
        deliver("no loss", planned, n -> 0);
        deliver("one order for all, TCP", actual, n -> 0);
        deliver("one order per stream, QUIC", actual, n -> n % 3);
    }
}
```

```cpp
#include <algorithm>
#include <array>
#include <iostream>
#include <string>

using Three = std::array<int, 3>;
using Packets = std::array<int, 9>;

void show(const std::string& title, const Three& done, const std::string& tail = "") {
    std::cout << title << ": A " << done[0] << ", B " << done[1] << ", C " << done[2]
              << tail << "\n";
}

template <class LaneOf>
void deliver(const std::string& title, const Packets& arrival, LaneOf lane_of) {
    Three ready{}, done{};
    int waiting = 0;
    for (int n = 0; n < 9; ++n) {
        int& lane = ready[lane_of(n)];
        // A packet leaves only after all earlier packets of its lane
        lane = std::max(lane, arrival[n]);
        waiting += lane > arrival[n];
        done[n % 3] = lane;
    }
    show(title, done, " (" + std::to_string(waiting) + " packets wait)");
}

int main() {
    Three work{300, 20, 20}, in_order{};
    std::cout << "1. The server works on three requests (ms)\n";
    int clock = 0;
    for (int i = 0; i < 3; ++i) in_order[i] = clock += work[i];
    show("HTTP/1.1, one connection", in_order);
    show("HTTP/2, one stream each", work);

    std::cout << "2. Packet 4 is lost and comes 100 ms later\n";
    Packets planned{};
    for (int n = 0; n < 9; ++n) planned[n] = 10 * (n + 1);
    Packets actual = planned;
    actual[3] += 100;
    deliver("no loss", planned, [](int) { return 0; });
    deliver("one order for all, TCP", actual, [](int) { return 0; });
    deliver("one order per stream, QUIC", actual, [](int n) { return n % 3; });
}
```

```go
package main

import "fmt"

func show(title string, done [3]int, tail string) {
	fmt.Printf("%s: A %d, B %d, C %d%s\n", title, done[0], done[1], done[2], tail)
}

func deliver(title string, arrival [9]int, laneOf func(n int) int) {
	var ready, done [3]int
	waiting := 0
	for n, at := range arrival {
		lane := laneOf(n)
		// A packet leaves only after all earlier packets of its lane
		ready[lane] = max(ready[lane], at)
		if ready[lane] > at {
			waiting++
		}
		done[n%3] = ready[lane]
	}
	show(title, done, fmt.Sprintf(" (%d packets wait)", waiting))
}

func main() {
	work, inOrder := [3]int{300, 20, 20}, [3]int{}
	fmt.Println("1. The server works on three requests (ms)")
	clock := 0
	for i, ms := range work {
		clock += ms
		inOrder[i] = clock
	}
	show("HTTP/1.1, one connection", inOrder, "")
	show("HTTP/2, one stream each", work, "")

	fmt.Println("2. Packet 4 is lost and comes 100 ms later")
	var planned [9]int
	for n := range planned {
		planned[n] = 10 * (n + 1)
	}
	actual := planned // an array is copied, a slice would be shared
	actual[3] += 100
	oneLane := func(int) int { return 0 }
	deliver("no loss", planned, oneLane)
	deliver("one order for all, TCP", actual, oneLane)
	deliver("one order per stream, QUIC", actual, func(n int) int { return n % 3 })
}
```

```js
function show(title, done, tail = '') {
  console.log(`${title}: A ${done[0]}, B ${done[1]}, C ${done[2]}${tail}`);
}

function deliver(title, arrival, laneOf) {
  const ready = [0, 0, 0], done = [0, 0, 0];
  let waiting = 0;
  arrival.forEach((at, n) => {
    const lane = laneOf(n);
    // A packet leaves only after all earlier packets of its lane
    ready[lane] = Math.max(ready[lane], at);
    if (ready[lane] > at) waiting++;
    done[n % 3] = ready[lane];
  });
  show(title, done, ` (${waiting} packets wait)`);
}

const work = [300, 20, 20];
console.log('1. The server works on three requests (ms)');
let clock = 0;
show('HTTP/1.1, one connection', work.map(ms => clock += ms));
show('HTTP/2, one stream each', work);

console.log('2. Packet 4 is lost and comes 100 ms later');
const planned = Array.from({ length: 9 }, (_, n) => 10 * (n + 1));
const actual = planned.with(3, planned[3] + 100);
deliver('no loss', planned, () => 0);
deliver('one order for all, TCP', actual, () => 0);
deliver('one order per stream, QUIC', actual, n => n % 3);
```

```output
1. The server works on three requests (ms)
HTTP/1.1, one connection: A 300, B 320, C 340
HTTP/2, one stream each: A 300, B 20, C 20
2. Packet 4 is lost and comes 100 ms later
no loss: A 70, B 80, C 90 (0 packets wait)
one order for all, TCP: A 140, B 140, C 140 (5 packets wait)
one order per stream, QUIC: A 140, B 80, C 90 (1 packets wait)
```

**What differs between the languages.** The simulation is the same, but the HTTP clients are not. Go's default client in `net/http` uses HTTP/2 by itself for `https` addresses, but a `Transport` that you configure yourself may need `ForceAttemptHTTP2`. Java's `HttpClient` also prefers HTTP/2. Python's `urllib` speaks only HTTP/1.1. In Node.js, HTTP/2 has its own module, `node:http2`.

## What goes wrong
- **HTTP/2 is slower on a bad mobile network.** One loss stops everything, but with HTTP/1.1 it stalls only one of six connections. Offer HTTP/3, and keep HTTP/2 for networks that block UDP.
- **Files are still split over many domains.** `img1`, `img2` and `img3` helped HTTP/1.1. With HTTP/2 they only cost more handshakes. Use one host.
- **One busy server, idle neighbours.** A layer 4 balancer chooses a server per connection. HTTP/2 has one long connection, so all calls go to one server. Use a [[load-balancer]] that understands HTTP/2, above all for [[grpc|gRPC]].
- **The stream limit becomes a new queue.** A server limits the parallel streams of a connection, 128 by default in Nginx. The next call waits in the client, and the server log shows nothing. Measure the wait in the client, and open a second connection if needed.

| Situation | What helps |
|---|---|
| Many small files, good network | HTTP/2 or HTTP/3, about the same |
| Many small files, lossy network | HTTP/3 |
| One large file | The version matters little |

## One level deeper
**Six connections are six lanes.** If you give each answer its own TCP connection, the simulation prints the same times as QUIC. HTTP/1.1 therefore had less blocking below and more above. QUIC keeps the separate lanes and shares one handshake and one [[congestion-control]].

**HTTP/3 is not free of blocking.** Inside one stream the order still holds. Header compression can connect streams too: if a header points to a table entry that has not arrived, that request waits. The compression format QPACK lets the sender avoid this and write the header in full. And if one QUIC packet carries data of three streams, its loss delays all three.

**A slow reader can block its neighbours.** HTTP/2 has [[flow-control]] for each stream **and** for the whole connection. Both windows start with 65,535 bytes. If an application stops reading one stream, its unread bytes may use up the window of the connection. Then all streams stop, without any packet loss.

**The pattern is everywhere.** A partition of an [[event-log]] is processed in order, so one message that always fails holds up all messages behind it. The questions are always the same: do these items really need one order, and can I give independent items separate lanes?

## Check yourself
? What does multiplexing mean in HTTP/2?
! Many requests and answers share one connection at the same time. They are cut into frames, and each frame has a stream number, so the receiver can put them together again.

? HTTP/2 has independent streams. Why does one lost packet stop all of them?
! The streams exist only in HTTP/2. TCP below sees one row of bytes and holds back everything after the gap, until the lost segment has arrived again.

? Why did pipelining in HTTP/1.1 not solve the problem?
! Answers have no number, so they must come back in the order of the requests. A slow first answer blocks the finished ones behind it.

? Your gRPC service has a p99 of 2 seconds in the client, but the server measures 20 ms. CPU is low. What do you check?
! The number of open calls per connection. If the limit of parallel streams is reached, new calls wait in the client before they are sent. Check also whether one large or slow stream uses up the connection window, and whether packets are lost. Use more connections or shorter streams.
