short: Nobody tells a sender how much the network can carry. Congestion control lets each sender search for the limit, slow down at signs of overload, and share the line with others.
lessons: tcp-udp/16, tcp-udp/2, tcp-udp/15
---
## In plain words
You fill a sink with a hose and the drain has an unknown size. You open the tap a little, then more and more. When the water rises, you turn it back and then open it again slowly. After some time you stay close to the speed that the drain can take.

**Congestion control** does this for a network path. The sender keeps a number called the **congestion window** (`cwnd`): how many segments may be on the way without confirmation. It grows while ACKs arrive and shrinks when the path shows signs of overload.

## Why it exists
[[flow-control|Flow control]] protects the receiver, because the receiver can say how much space it has. The routers between the two machines cannot say this. They only have queues. When packets arrive faster than the next link can send them, the queue grows, and when it is full, packets are dropped.

In October 1986 the early internet showed what happens without a limit. Senders reacted to loss by sending copies at full speed. The queues were full of copies. On one path in Berkeley the useful speed fell from 32 kbit/s to 40 bit/s. This is a **congestion collapse**: the network is completely busy and delivers almost nothing. Van Jacobson then added slow start and congestion avoidance to TCP.

The second goal is sharing. If ten downloads use one link, each should get a fair part, although no sender knows the others.

## How it works
The amount on the way is limited by the smaller of two numbers: `min(cwnd, receive window)`. The ACKs set the rhythm. Each ACK says that something has left the network, so something new may enter.

```graph
node Slow start 0 0
node Avoidance 2 0
node Recovery 2 1
node Timeout 0 1
Slow start -> Avoidance: threshold reached
Avoidance -> Recovery: loss by SACK
Recovery -> Avoidance: loss repaired
Avoidance -> Timeout: no ACKs
Timeout -> Slow start: cwnd = 1
```

1. **Slow start.** Begin with 10 segments, about 14 KB. Each confirmed segment allows two new ones, so the window doubles in each round trip.
2. **Congestion avoidance.** Above a threshold (`ssthresh`), the classic algorithm Reno adds one segment per round trip.
3. **Loss found by later ACKs.** Data still arrives, so the overload is mild. Reno halves the window and sets the threshold to this value. Then it continues to add one per round trip.
4. **Loss found by a timeout.** Nothing arrives at all. The window falls to 1 segment and slow start begins again, up to half of the old value.

The diagram shows the usual path. A loss or a timeout can also happen during slow start, and the reaction is the same.

How the sender finds a loss is described in [[retransmission|retransmission]].

Add slowly, reduce by a factor: this rule is called AIMD (additive increase, multiplicative decrease). It also creates fairness. Suppose two flows have windows of 30 and 10 on the same link. After a shared loss they have 15 and 5. The difference fell from 20 to 10. Both then grow by the same amount, so the difference stays, and the next loss halves it again.

## Worked example
A client downloads 500 KB over a new connection. The round trip is 100 ms, the link has 1 Gbit/s, and nothing is lost. The file needs `500,000 / 1,460`, so 343 segments.

| Round trip | Window | Sent in total | Part of the file |
|---|---|---|---|
| 1 | 10 | 10 | 3% |
| 2 | 20 | 30 | 9% |
| 3 | 40 | 70 | 20% |
| 4 | 80 | 150 | 44% |
| 5 | 160 | 310 | 90% |
| 6 | 320 | 343 | 100% |

The data needs 6 round trips, or 600 ms. That is `500,000 x 8 / 0.6 s`, about 6.7 Mbit/s on a line of 1,000 Mbit/s. At 20 ms the same download needs only 120 ms. For small files the round trip decides.

A connection that is already warm, with a window of 343 or more, needs one round trip. This is why a [[connection-pool|connection pool]] helps, and why the first 14 KB of a web page should contain the important part.

## In code
A simulation of Reno, one line per round trip. The path holds 12 segments, and the queue in front of the slow link has room for 6 more. A window above 18 loses packets. The start value is 4, so that the output stays short. In round 12 all ACKs are lost, and the timer fires.

```python
PIPE, QUEUE = 12, 6                # segments

cwnd, ssthresh = 4, 10**9          # no threshold is known yet
for rnd in range(1, 17):
    queued = max(0, min(cwnd, PIPE + QUEUE) - PIPE)
    if rnd == 12:
        event, after = "timeout", 1               # nothing came back: start again
        ssthresh = cwnd // 2
    elif cwnd > PIPE + QUEUE:
        event, after = "loss", cwnd // 2          # other data still arrives: halve
        ssthresh = after
    elif cwnd < ssthresh:
        event, after = "slow start", min(2 * cwnd, ssthresh)
    else:
        event, after = "avoidance", cwnd + 1
    print(f"round {rnd}: cwnd {cwnd}, queue {queued}, {event}")
    cwnd = after
```

```java
public class Main {
    static final int PIPE = 12, QUEUE = 6; // segments

    public static void main(String[] args) {
        int cwnd = 4, ssthresh = 1_000_000_000; // no threshold is known yet
        for (int round = 1; round <= 16; round++) {
            int queued = Math.max(0, Math.min(cwnd, PIPE + QUEUE) - PIPE);
            String event;
            int after;
            if (round == 12) {
                event = "timeout"; // nothing came back: start again
                ssthresh = cwnd / 2;
                after = 1;
            } else if (cwnd > PIPE + QUEUE) {
                event = "loss"; // other data still arrives: halve
                ssthresh = after = cwnd / 2;
            } else if (cwnd < ssthresh) {
                event = "slow start";
                after = Math.min(2 * cwnd, ssthresh);
            } else {
                event = "avoidance";
                after = cwnd + 1;
            }
            System.out.printf("round %d: cwnd %d, queue %d, %s%n", round, cwnd, queued, event);
            cwnd = after;
        }
    }
}
```

```cpp
#include <algorithm>
#include <iostream>

constexpr int PIPE = 12, QUEUE = 6;  // segments

int main() {
    int cwnd = 4, ssthresh = 1'000'000'000;  // no threshold is known yet
    for (int round = 1; round <= 16; round++) {
        const int queued = std::max(0, std::min(cwnd, PIPE + QUEUE) - PIPE);
        const char* event = "avoidance";
        int after = cwnd + 1;
        if (round == 12) {
            event = "timeout";  // nothing came back: start again
            ssthresh = cwnd / 2;
            after = 1;
        } else if (cwnd > PIPE + QUEUE) {
            event = "loss";  // other data still arrives: halve
            ssthresh = after = cwnd / 2;
        } else if (cwnd < ssthresh) {
            event = "slow start";
            after = std::min(2 * cwnd, ssthresh);
        }
        std::cout << "round " << round << ": cwnd " << cwnd << ", queue " << queued << ", "
                  << event << "\n";
        cwnd = after;
    }
}
```

```go
package main

import "fmt"

const pipe, queue = 12, 6 // segments

func main() {
	cwnd, ssthresh := 4, 1_000_000_000 // no threshold is known yet
	for round := 1; round <= 16; round++ {
		queued := max(0, min(cwnd, pipe+queue)-pipe)
		event, after := "avoidance", cwnd+1
		switch {
		case round == 12:
			event, after = "timeout", 1 // nothing came back: start again
			ssthresh = cwnd / 2
		case cwnd > pipe+queue:
			event, after = "loss", cwnd/2 // other data still arrives: halve
			ssthresh = after
		case cwnd < ssthresh:
			event, after = "slow start", min(2*cwnd, ssthresh)
		}
		fmt.Printf("round %d: cwnd %d, queue %d, %s\n", round, cwnd, queued, event)
		cwnd = after
	}
}
```

```js
const PIPE = 12, QUEUE = 6; // segments

let cwnd = 4, ssthresh = Infinity; // no threshold is known yet
for (let round = 1; round <= 16; round++) {
  const queued = Math.max(0, Math.min(cwnd, PIPE + QUEUE) - PIPE);
  let event = 'avoidance', after = cwnd + 1;
  if (round === 12) {
    event = 'timeout'; // nothing came back: start again
    ssthresh = Math.floor(cwnd / 2);
    after = 1;
  } else if (cwnd > PIPE + QUEUE) {
    event = 'loss'; // other data still arrives: halve
    ssthresh = after = Math.floor(cwnd / 2);
  } else if (cwnd < ssthresh) {
    event = 'slow start';
    after = Math.min(2 * cwnd, ssthresh);
  }
  console.log(`round ${round}: cwnd ${cwnd}, queue ${queued}, ${event}`);
  cwnd = after;
}
```

```output
round 1: cwnd 4, queue 0, slow start
round 2: cwnd 8, queue 0, slow start
round 3: cwnd 16, queue 4, slow start
round 4: cwnd 32, queue 6, loss
round 5: cwnd 16, queue 4, avoidance
round 6: cwnd 17, queue 5, avoidance
round 7: cwnd 18, queue 6, avoidance
round 8: cwnd 19, queue 6, loss
round 9: cwnd 9, queue 0, avoidance
round 10: cwnd 10, queue 0, avoidance
round 11: cwnd 11, queue 0, avoidance
round 12: cwnd 12, queue 0, timeout
round 13: cwnd 1, queue 0, slow start
round 14: cwnd 2, queue 0, slow start
round 15: cwnd 4, queue 0, slow start
round 16: cwnd 6, queue 0, avoidance
```

**What differs between the languages.** The real algorithm runs in the kernel, so your language does not matter for the speed. On Linux you can choose it for one socket with the option `TCP_CONGESTION`. Python has it as `socket.TCP_CONGESTION`, C++ uses `setsockopt`, and Go can set it in the `Control` function of a `net.Dialer`. The standard sockets of Java and Node offer no such option, so there you change the system setting `net.ipv4.tcp_congestion_control`, which applies to new connections.

## What goes wrong
| Symptom | Cause | Fix |
|---|---|---|
| The first request is slow, later ones are fast | Handshake and slow start | Keep connections open, use a server near the user |
| Slow again after a pause | Linux reduces `cwnd` after an idle time longer than the RTO | Test `tcp_slow_start_after_idle=0` for internal long paths |
| Slow over radio links, but the line is not full | A damaged packet looks like a full queue | Test BBR on the sending server |
| Calls become bad during an upload | The upload fills a large queue in the router (**bufferbloat**) | A smart queue such as `fq_codel` or `cake`, or limit the upload |
| A UDP program ruins all other traffic | UDP has no congestion control | Limit the rate, or use QUIC |

A small loss rate has a large effect on long paths. For Reno the rule of thumb is `speed = 1.22 x MSS / (RTT x sqrt(loss))`. With 1,460 bytes, 100 ms and 0.01% loss, this gives about 14 Mbit/s. MSS is the largest amount of data in one segment. A faster link changes nothing.

## One level deeper
**CUBIC** is the default in Linux, Windows and Apple systems. After a loss it keeps 70% of the window. Then it follows a cubic curve of **time**: quickly back toward the old maximum, slowly around it, and then faster again. Reno needs one round trip for each added segment, so it is very slow on long paths. CUBIC depends much less on the round trip.

**Loss is a late signal.** In the output above, the queue grows several rounds before a packet is lost. A full queue means delay for everybody. Two ideas react earlier:

- **BBR**, developed at Google, measures the delivery rate and the smallest round trip. It sends at the measured speed and tries to keep the queue short. The version in the main Linux kernel is version 1. It mostly ignores loss, so it can cause many retransmissions when the queue is small.
- **ECN** (explicit congestion notification) lets a router mark a packet in place of dropping it. The receiver reports the mark, and the sender slows down without a loss. DCTCP uses such marks inside data centres.

**Pacing.** A window alone allows a burst of 100 packets at once, which can overflow a small queue. Pacing puts small gaps between packets. BBR depends on it.

**Fair per connection, not per user.** On a full link, a program with 10 connections gets about ten times the share of a program with one.

## Check yourself
? What is the difference between flow control and congestion control?
! Flow control protects the receiver, and the receiver announces its free space. Congestion control protects the network, and the sender must estimate the limit from loss, delay or marks. The smaller window wins.

? Why does a timeout reduce the window much more than a loss found by later ACKs?
! After a normal loss, other segments still arrive, so the path works. After a timeout the sender has heard nothing. Its old estimate may be completely wrong, so it starts with 1 segment.

? A 100 KB answer over a new connection takes 4 round trips. How many does it take if the bandwidth is doubled?
! Still 4. It needs 69 segments: 10, then 20, then 39, so 3 round trips for the data and 1 for the TCP handshake. The bandwidth does not appear in this calculation.

? Every night a copy job runs, and at the same time interactive users see round trips of 300 ms where 40 ms is normal. No packets are lost. Explain it.
! The copy job increases its window until the queue in the router is nearly full. All other packets wait in the same queue. This is bufferbloat. Separate the flows with a smart queue or limit the job below the line speed.
