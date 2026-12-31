short: The network does not report lost packets. TCP keeps a copy of all unconfirmed data, decides from later ACKs or from a timer that a segment is lost, and sends it again.
lessons: tcp-udp/15, tcp-udp/6, tcp-udp/2
---
## In plain words
You send ten numbered letters to a friend. The friend confirms letters 1 to 3, and then 5, 6 and 7. You conclude that letter 4 is lost, because later letters already arrived. You send it again at once. But if **letter 10** is lost, no later letter exists. You hear nothing, and at some point you stop waiting and send it again.

These are the two ways in which TCP finds a loss. **Retransmission** means that the sender transmits a segment again because it believes that the first copy was lost.

## Why it exists
A router with a full queue drops packets. A radio link damages some of them. In both cases no error message goes back to the sender. The only sign is an ACK that does not come.

So the sender must guess, and both mistakes are expensive:

- **Too early:** the packet was only slow. The copy wastes capacity, and it does so on a network that is probably already busy.
- **Too late:** the program waits for nothing. All later bytes wait too, because TCP delivers in order.

A fixed waiting time cannot be right. One second is far too long inside a data centre with 0.5 ms round trips, and may be too short on a bad satellite link. TCP must measure each path and calculate its own limit.

## How it works
The sender keeps every segment in memory until an ACK covers it (see [[tcp-segment|sequence numbers]]). Then two mechanisms watch for loss.

### Evidence: fast recovery
The receiver answers every segment behind a hole immediately. It repeats the old ACK number and adds SACK ranges.

```seq
Sender -> Receiver: segments 1, 2, 3, 4, 5
note: Segment 2 is lost
Receiver --> Sender: ACK 2
Receiver --> Sender: ACK 2, SACK 3
Receiver --> Sender: ACK 2, SACK 3-4
Receiver --> Sender: ACK 2, SACK 3-5
Sender -> Receiver: segment 2 again
Receiver --> Sender: ACK 6
```

The classic rule is **fast retransmit**: three duplicate ACKs mean a loss. Three, because one or two can also come from packets that only changed their order. Modern stacks use **RACK**, which compares send times: if a segment that left clearly later has arrived, the earlier one is lost. Both need about one extra round trip.

### No evidence: the timer
If no useful ACK arrives, the **retransmission timeout** (RTO) fires. The sender calculates it from measured round trips `R`:

1. `SRTT` is the smoothed round trip: `7/8` of the old value plus `1/8` of the new sample.
2. `RTTVAR` is the usual deviation: `3/4` of the old value plus `1/4` of the new difference.
3. `RTO = SRTT + 4 x RTTVAR`, with a lower limit.

The deviation is important. A path with a steady 100 ms needs little extra time. A path that jumps between 50 and 300 ms needs a lot, although the average may be similar.

Each time the timer fires for the same data, it **doubles**, on Linux up to 120 seconds. A network that drops everything is probably overloaded, and constant copies would keep it so. The same idea in applications is called [[retry-backoff|retry with backoff]].

## Worked example
A server sends 8 segments, one each millisecond. The round trip is 100 ms and very steady. Linux uses at least 200 ms for the variation part, so the RTO is `100 + 200 = 300 ms`.

| Lost | How the sender finds out | Sent again at | Last byte arrives at |
|---|---|---|---|
| None | | | 57 ms |
| Segment 3 | SACKs for 4, 5 and 6. The last one arrives at 5 + 100 | 105 ms | 155 ms |
| Segment 8 | No later data. The ACK for segment 7 arrives at 106 ms, then 300 ms of silence | 406 ms | 456 ms |

Segment 6 leaves at 5 ms, because the first one leaves at 0.

The same single loss costs 98 ms in the middle and 399 ms at the end. Most API requests and answers fit into one or two segments. For them there is hardly any "middle", so nearly every loss is the expensive kind.

## In code
A simulation in two parts. The first part calculates the RTO from samples, in whole microseconds, with the lower limit of Linux. The second part sends segments with a 40 ms round trip and loses one. It uses the classic rule of three later segments, and the timer when this rule cannot work. RACK and the tail loss probe (see below) are left out.

```python
FLOOR = 200_000                    # Linux: the variation part is at least 200 ms

def show_timer(samples):
    srtt = var = 0
    for r in samples:              # microseconds
        if srtt == 0:
            srtt, var = r, r // 2
        else:
            var = (3 * var + abs(srtt - r)) // 4     # uses the old srtt
            srtt = (7 * srtt + r) // 8
        print(f"sample {r}: srtt {srtt}, var {var}, rto {srtt + max(FLOOR, 4 * var)}")

def send(count, lost):
    rtt, rto = 40, 240             # milliseconds; segment i leaves at i ms
    if lost + 3 < count:           # three later segments arrive and are reported
        why, again = "fast retransmit", lost + 3 + rtt
    else:                          # the last ACK that moved forward started the timer
        why, again = "timeout", (lost - 1 + rtt if lost > 0 else 0) + rto
    print(f"{count} sent, number {lost + 1} lost: {why} at {again} ms, "
          f"confirmed at {again + rtt} ms")

show_timer([40_000, 200_000, 40_000, 40_000])
send(10, 3)
send(10, 9)
send(1, 0)
at, rto = 0, 240
tries = []
for _ in range(5):                 # the path is dead: every copy is lost
    at += rto
    tries.append(str(at))
    rto *= 2                       # backoff
print("dead path, copies at ms:", " ".join(tries))
```

```java
public class Main {
    static final int FLOOR = 200_000; // Linux: the variation part is at least 200 ms

    static void showTimer(int... samples) {
        int srtt = 0, var = 0;
        for (int r : samples) { // microseconds
            if (srtt == 0) {
                srtt = r;
                var = r / 2;
            } else {
                var = (3 * var + Math.abs(srtt - r)) / 4; // uses the old srtt
                srtt = (7 * srtt + r) / 8;
            }
            System.out.printf("sample %d: srtt %d, var %d, rto %d%n",
                    r, srtt, var, srtt + Math.max(FLOOR, 4 * var));
        }
    }

    static void send(int count, int lost) {
        int rtt = 40, rto = 240; // milliseconds; segment i leaves at i ms
        boolean fast = lost + 3 < count; // three later segments arrive and are reported
        // Otherwise the last ACK that moved forward started the timer
        int again = fast ? lost + 3 + rtt : (lost > 0 ? lost - 1 + rtt : 0) + rto;
        System.out.printf("%d sent, number %d lost: %s at %d ms, confirmed at %d ms%n",
                count, lost + 1, fast ? "fast retransmit" : "timeout", again, again + rtt);
    }

    public static void main(String[] args) {
        showTimer(40_000, 200_000, 40_000, 40_000);
        send(10, 3);
        send(10, 9);
        send(1, 0);
        var line = new StringBuilder("dead path, copies at ms:");
        for (int i = 0, at = 0, rto = 240; i < 5; i++, rto *= 2) { // every copy is lost: backoff
            at += rto;
            line.append(" ").append(at);
        }
        System.out.println(line);
    }
}
```

```cpp
#include <algorithm>
#include <cstdlib>
#include <iostream>
#include <vector>

constexpr int FLOOR = 200'000;  // Linux: the variation part is at least 200 ms

void showTimer(const std::vector<int>& samples) {
    int srtt = 0, var = 0;
    for (int r : samples) {  // microseconds
        if (srtt == 0) {
            srtt = r;
            var = r / 2;
        } else {
            var = (3 * var + std::abs(srtt - r)) / 4;  // uses the old srtt
            srtt = (7 * srtt + r) / 8;
        }
        std::cout << "sample " << r << ": srtt " << srtt << ", var " << var << ", rto "
                  << srtt + std::max(FLOOR, 4 * var) << "\n";
    }
}

void send(int count, int lost) {
    const int rtt = 40, rto = 240;        // milliseconds; segment i leaves at i ms
    const bool fast = lost + 3 < count;   // three later segments arrive and are reported
    // Otherwise the last ACK that moved forward started the timer
    const int again = fast ? lost + 3 + rtt : (lost > 0 ? lost - 1 + rtt : 0) + rto;
    std::cout << count << " sent, number " << lost + 1 << " lost: "
              << (fast ? "fast retransmit" : "timeout") << " at " << again
              << " ms, confirmed at " << again + rtt << " ms\n";
}

int main() {
    showTimer({40'000, 200'000, 40'000, 40'000});
    send(10, 3);
    send(10, 9);
    send(1, 0);
    std::cout << "dead path, copies at ms:";
    for (int i = 0, at = 0, rto = 240; i < 5; i++, rto *= 2) {  // every copy is lost: backoff
        at += rto;
        std::cout << " " << at;
    }
    std::cout << "\n";
}
```

```go
package main

import "fmt"

const floor = 200_000 // Linux: the variation part is at least 200 ms

func showTimer(samples ...int) {
	srtt, dev := 0, 0
	for _, r := range samples { // microseconds
		if srtt == 0 {
			srtt, dev = r, r/2
		} else {
			dev = (3*dev + max(srtt-r, r-srtt)) / 4 // uses the old srtt
			srtt = (7*srtt + r) / 8
		}
		fmt.Printf("sample %d: srtt %d, var %d, rto %d\n", r, srtt, dev, srtt+max(floor, 4*dev))
	}
}

func send(count, lost int) {
	const rtt, rto = 40, 240 // milliseconds; segment i leaves at i ms
	why, again := "timeout", rto
	if lost+3 < count { // three later segments arrive and are reported
		why, again = "fast retransmit", lost+3+rtt
	} else if lost > 0 { // the last ACK that moved forward started the timer
		again = lost - 1 + rtt + rto
	}
	fmt.Printf("%d sent, number %d lost: %s at %d ms, confirmed at %d ms\n",
		count, lost+1, why, again, again+rtt)
}

func main() {
	showTimer(40_000, 200_000, 40_000, 40_000)
	send(10, 3)
	send(10, 9)
	send(1, 0)
	fmt.Print("dead path, copies at ms:")
	at, rto := 0, 240
	for range 5 { // every copy is lost
		at += rto
		fmt.Print(" ", at)
		rto *= 2 // backoff
	}
	fmt.Println()
}
```

```js
const FLOOR = 200_000; // Linux: the variation part is at least 200 ms

function showTimer(samples) {
  let srtt = 0, dev = 0;
  for (const r of samples) { // microseconds
    if (srtt === 0) {
      srtt = r;
      dev = Math.floor(r / 2);
    } else {
      dev = Math.floor((3 * dev + Math.abs(srtt - r)) / 4); // uses the old srtt
      srtt = Math.floor((7 * srtt + r) / 8);
    }
    const rto = srtt + Math.max(FLOOR, 4 * dev);
    console.log(`sample ${r}: srtt ${srtt}, var ${dev}, rto ${rto}`);
  }
}

function send(count, lost) {
  const rtt = 40, rto = 240;       // milliseconds; segment i leaves at i ms
  const fast = lost + 3 < count;   // three later segments arrive and are reported
  // Otherwise the last ACK that moved forward started the timer
  const again = fast ? lost + 3 + rtt : (lost > 0 ? lost - 1 + rtt : 0) + rto;
  const why = fast ? 'fast retransmit' : 'timeout';
  console.log(`${count} sent, number ${lost + 1} lost: ${why} at ${again} ms, ` +
    `confirmed at ${again + rtt} ms`);
}

showTimer([40_000, 200_000, 40_000, 40_000]);
send(10, 3);
send(10, 9);
send(1, 0);
const tries = [];
for (let i = 0, at = 0, rto = 240; i < 5; i++, rto *= 2) { // every copy is lost: backoff
  at += rto;
  tries.push(at);
}
console.log('dead path, copies at ms:', ...tries);
```

```output
sample 40000: srtt 40000, var 20000, rto 240000
sample 200000: srtt 60000, var 55000, rto 280000
sample 40000: srtt 57500, var 46250, rto 257500
sample 40000: srtt 55312, var 39062, rto 255312
10 sent, number 4 lost: fast retransmit at 46 ms, confirmed at 86 ms
10 sent, number 10 lost: timeout at 288 ms, confirmed at 328 ms
1 sent, number 1 lost: timeout at 240 ms, confirmed at 280 ms
dead path, copies at ms: 240 720 1680 3600 7440
```

**What differs between the languages.** All versions use integers, as a kernel does. JavaScript has only one normal number type, so each division needs `Math.floor`. No language shows retransmissions to your program: `send()` succeeds, and a loss looks like a slow answer. You must ask the operating system, for example with `ss -ti` or `nstat` on Linux.

## What goes wrong
| Symptom | Cause | Fix |
|---|---|---|
| The slowest 1% of calls (p99) need about 200 ms more than the median | Loss of the last or only segment, the sender waits for the minimum RTO | Find the drops: network card, switch, traffic limits |
| Calls that take 1 second longer | The first SYN was lost. No sample exists yet, so the timer starts at 1 second | Reuse connections |
| The network is repaired, but old connections stay silent | The timer has doubled several times | Close them after a total time limit and open new ones |
| Many copies, but nothing was lost | Reordering or a sudden rise in delay | Check `TcpExtTCPDSACKRecv`. It counts reports from receivers that data arrived twice. Then look for a path that reorders |
| Load grows during an outage | The application retries on top of TCP | Limit retries and add random waiting time |

A small loss rate is not harmless. With 0.1% loss, a page that needs 200 packets meets at least one loss in about 18% of its loads (`1 - 0.999^200`).

## One level deeper
**The limit in the standard and in Linux.** RFC 6298 says that an RTO below 1 second should be rounded up to 1 second. Linux instead keeps the variation part at 200 ms or more. For an internal route you can lower it with the `rto_min` route option. Newer kernels also have the setting `tcp_rto_min_us`.

**Tail loss probe.** To help the last segment, Linux sends a probe after about two round trips of silence. The probe is new data or a copy of the last segment, so the receiver answers, and the answer gives the missing evidence. If only **one** segment is open, Linux adds 200 ms, because the receiver may delay its ACK. The probe never waits longer than the RTO. So it helps when several segments are open at the end, but a single small request still waits about one RTO. Linux usually counts this first copy as a probe (`TcpExtTCPLossProbes`) and not as a timeout.

**Karn's rule.** If a segment was sent twice and one ACK comes, which copy does it confirm? Nobody knows, so this round trip must not become a sample. TCP timestamps solve the problem, because the ACK returns the timestamp of the segment that caused it.

**Loss changes the speed too.** The sender reads a loss as a sign of a full network. Recovery with evidence makes the window somewhat smaller. After a timeout it falls to 1 segment. See [[congestion-control|congestion control]].

**When TCP gives up.** With the default `tcp_retries2` of 15, Linux tries for at least 924.6 seconds, which is about 15 minutes. The socket option `TCP_USER_TIMEOUT` sets a shorter limit for one connection.

## Check yourself
? What are the two ways to detect a loss, and which one is faster?
! Evidence from later segments (duplicate ACKs, SACK, RACK) and the retransmission timeout. Evidence is faster. It needs about one round trip, and the timer needs at least 200 ms more than a round trip on Linux.

? Why does the RTO use the variation and not only the average round trip?
! The timer must be longer than nearly all normal round trips. If the path jumps a lot, the average alone would cause many useless copies.

? Why does the timer double after each failure?
! If packets are lost because the network is overloaded, sending copies at the same speed keeps it overloaded. Doubling removes load quickly without any information about the reason.

? A service inside one data centre has a median (p50) of 2 ms, but the slowest 0.1% of calls (p99.9) need 204 ms. CPU and database are fine. What do you check?
! The step of about 200 ms points to the minimum RTO. Compare `TcpRetransSegs`, `TcpExtTCPLossProbes` and `TcpExtTCPTimeouts` in `nstat` before and after, and look at the drop counters on the path. Each request fits in one segment, so no later data can reveal the loss.
