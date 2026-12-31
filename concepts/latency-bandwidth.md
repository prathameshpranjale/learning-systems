short: Latency is how long one item needs to arrive. Bandwidth is how much a line can carry per second. Throughput is what you really get. Many small steps wait for latency, one big copy waits for bandwidth.
lessons: networks/11, networks/4, networks/16, system-design/19
---
## In plain words
Think of a road between two cities. The travel time of one car is the latency. The number of lanes is the bandwidth. With more lanes, more cars arrive per hour, but a single car is not one minute faster.

In a network, **latency** is the time that data needs from one side to the other. The **round-trip time** (RTT) is the way there and back. **Bandwidth** is the largest amount of data per second that the line can carry. **Throughput** is the amount per second that you really measure. It is never higher than the bandwidth.

## Why it exists
"The network is slow" can mean two different things, and each one needs a different repair. A backup of 2 TB needs bandwidth. A page that makes 20 small requests one after the other needs low latency. If you buy a faster line for the page, almost nothing changes.

The two numbers also have different limits. You can add bandwidth with better cables and more of them. But a signal in glass fibre travels about 200,000 km per second, so 1,000 km cost about 5 ms in one direction. No money changes this. You can only move closer, or ask fewer times.

## How it works
### What one packet waits for
The time for one [[packet]] has two large parts that you can calculate:

- **Transmission time** = size / bandwidth. It is the time to push all bits onto the line.
- **Propagation time** = distance / speed of the signal.

Two more parts are added at each router: a very short processing time, and the time in the **queue** behind other packets.

Here a packet of 1,500 bytes travels 1,000 km on two lines:

```bars
10 Mbit/s, transmission: 1.2 ms
10 Mbit/s, propagation: 5 ms
1 Gbit/s, transmission: 0.012 ms
1 Gbit/s, propagation: 5 ms
```

The line became 100 times faster, but the packet still needs about 5 ms and not 6.2 ms.

### How much is on the way
A sender does not wait for the confirmation of each packet. It keeps many packets in flight. To fill the line without a pause, it needs this much data on the way:

**bandwidth × RTT**, called the **bandwidth-delay product**.

If the sender may have only one *window* of unconfirmed data in flight, then the throughput is at most window / RTT, on any line.

### Why a new connection starts slowly
TCP does not know the line, so it starts with a small window, usually 10 segments or 14,600 bytes. It doubles the window in each round trip while no packet is lost. This is the start of [[congestion-control]]. Short transfers end before the window is large, so they never use the full bandwidth.

```timeline
unit ms
Connect: 0-80 one round trip
Data: 80-160 14,600 bytes; 160-240 29,200 bytes; 240-324 the rest
```

This is a file of 100,000 bytes on a line with 100 Mbit/s and an RTT of 80 ms. The pure transmission time would be 8 ms. It takes about 324 ms.

## Worked example
A page makes 12 API calls, one after the other. Each reply has 1,000 bytes. The line has 50 Mbit/s and an RTT of 60 ms. The connection is open already.

One call: 60 ms + 1,000 × 8 / 50,000,000 s = 60 + 0.16 = **60.16 ms**.

| Change | Calculation | Total |
|---|---|---|
| Nothing | 12 × 60.16 | 722 ms |
| Ten times the bandwidth | 12 × 60.016 | 720 ms |
| A server nearby, RTT 20 ms | 12 × 20.16 | 242 ms |
| One call that returns everything | 60 + 1.92 | **62 ms** |

Ten times the bandwidth saves about 2 ms. One better API call saves 660 ms. Its 12,000 bytes still fit into the first window.

## In code
This program is a small model, not a measurement. It counts one round trip to connect (TLS 1.3 would add one more), then the rounds of a TCP start with doubling windows. When the window is large enough to fill the line, the rest flows at full bandwidth. Times are rounded down to whole milliseconds.

```python
# Units: bytes, microseconds, and Mbit/s, because 1 Mbit/s is exactly 1 bit per microsecond
def transfer_ms(size, mbit, rtt):
    in_flight = mbit * rtt // 8            # bandwidth-delay product in bytes
    window, left = 10 * 1460, size
    time = rtt                             # connect
    while True:
        time += rtt
        if window >= left or window >= in_flight:   # the sender need not wait again
            return (time + left * 8 // mbit) // 1000
        left -= window
        window *= 2

LINES = [("100 Mbit/s, 80 ms", 100, 80_000), ("1000 Mbit/s, 80 ms", 1000, 80_000),
         ("100 Mbit/s, 40 ms", 100, 40_000)]
for size in (10_000, 100_000, 10_000_000, 1_000_000_000):
    print(f"{size} bytes")
    for name, mbit, rtt in LINES:
        print(f"  {name}: {transfer_ms(size, mbit, rtt)} ms")

print("in flight to fill 1000 Mbit/s at 80 ms:", 1000 * 80_000 // 8, "bytes")
print("limit with a window of 65535 bytes at 80 ms:", 65535 * 8 // 80, "kbit/s")
calls, rtt_ms = 20, 80
print(f"{calls} small calls: {calls * rtt_ms} ms in a row, {rtt_ms} ms side by side")
```

```java
import java.util.*;

public class Main {
    record Line(String name, long mbit, long rtt) {}

    // Units: bytes, microseconds, and Mbit/s, because 1 Mbit/s is exactly 1 bit per microsecond
    static long transferMs(long size, long mbit, long rtt) {
        long inFlight = mbit * rtt / 8;    // bandwidth-delay product in bytes
        long window = 10 * 1460, left = size;
        long time = rtt;                   // connect
        while (true) {
            time += rtt;
            if (window >= left || window >= inFlight)   // the sender need not wait again
                return (time + left * 8 / mbit) / 1000;
            left -= window;
            window *= 2;
        }
    }

    public static void main(String[] args) {
        var lines = List.of(new Line("100 Mbit/s, 80 ms", 100, 80_000),
            new Line("1000 Mbit/s, 80 ms", 1000, 80_000),
            new Line("100 Mbit/s, 40 ms", 100, 40_000));
        for (long size : new long[] {10_000, 100_000, 10_000_000, 1_000_000_000}) {
            System.out.println(size + " bytes");
            for (Line l : lines)
                System.out.println("  " + l.name() + ": "
                    + transferMs(size, l.mbit(), l.rtt()) + " ms");
        }
        System.out.println("in flight to fill 1000 Mbit/s at 80 ms: "
            + 1000L * 80_000 / 8 + " bytes");
        System.out.println("limit with a window of 65535 bytes at 80 ms: "
            + 65535 * 8 / 80 + " kbit/s");
        int calls = 20, rttMs = 80;
        System.out.println(calls + " small calls: " + calls * rttMs + " ms in a row, "
            + rttMs + " ms side by side");
    }
}
```

```cpp
#include <cstdint>
#include <iostream>
#include <string>

struct Line { std::string name; int64_t mbit, rtt; };

// Units: bytes, microseconds, and Mbit/s, because 1 Mbit/s is exactly 1 bit per microsecond
int64_t transfer_ms(int64_t size, int64_t mbit, int64_t rtt) {
    const int64_t in_flight = mbit * rtt / 8;   // bandwidth-delay product in bytes
    int64_t window = 10 * 1460, left = size;
    int64_t time = rtt;                         // connect
    while (true) {
        time += rtt;
        if (window >= left || window >= in_flight)   // the sender need not wait again
            return (time + left * 8 / mbit) / 1000;
        left -= window;
        window *= 2;
    }
}

int main() {
    const Line lines[] = {{"100 Mbit/s, 80 ms", 100, 80'000},
                          {"1000 Mbit/s, 80 ms", 1000, 80'000},
                          {"100 Mbit/s, 40 ms", 100, 40'000}};
    for (int64_t size : {10'000, 100'000, 10'000'000, 1'000'000'000}) {
        std::cout << size << " bytes\n";
        for (auto& [name, mbit, rtt] : lines)
            std::cout << "  " << name << ": " << transfer_ms(size, mbit, rtt) << " ms\n";
    }
    std::cout << "in flight to fill 1000 Mbit/s at 80 ms: " << 1000 * 80'000 / 8 << " bytes\n";
    std::cout << "limit with a window of 65535 bytes at 80 ms: " << 65535 * 8 / 80 << " kbit/s\n";
    const int calls = 20, rtt_ms = 80;
    std::cout << calls << " small calls: " << calls * rtt_ms << " ms in a row, "
              << rtt_ms << " ms side by side\n";
}
```

```go
package main

import "fmt"

type line struct {
	name      string
	mbit, rtt int
}

// Units: bytes, microseconds, and Mbit/s, because 1 Mbit/s is exactly 1 bit per microsecond
func transferMs(size, mbit, rtt int) int {
	inFlight := mbit * rtt / 8 // bandwidth-delay product in bytes
	window, left := 10*1460, size
	time := rtt // connect
	for {
		time += rtt
		if window >= left || window >= inFlight { // the sender need not wait again
			return (time + left*8/mbit) / 1000
		}
		left -= window
		window *= 2
	}
}

func main() {
	lines := []line{
		{"100 Mbit/s, 80 ms", 100, 80_000},
		{"1000 Mbit/s, 80 ms", 1000, 80_000},
		{"100 Mbit/s, 40 ms", 100, 40_000},
	}
	for _, size := range []int{10_000, 100_000, 10_000_000, 1_000_000_000} {
		fmt.Println(size, "bytes")
		for _, l := range lines {
			fmt.Printf("  %s: %d ms\n", l.name, transferMs(size, l.mbit, l.rtt))
		}
	}
	fmt.Println("in flight to fill 1000 Mbit/s at 80 ms:", 1000*80_000/8, "bytes")
	fmt.Println("limit with a window of 65535 bytes at 80 ms:", 65535*8/80, "kbit/s")
	calls, rttMs := 20, 80
	fmt.Printf("%d small calls: %d ms in a row, %d ms side by side\n", calls, calls*rttMs, rttMs)
}
```

```js
// Units: bytes, microseconds, and Mbit/s, because 1 Mbit/s is exactly 1 bit per microsecond
function transferMs(size, mbit, rtt) {
  const inFlight = mbit * rtt / 8;         // bandwidth-delay product in bytes
  let window = 10 * 1460, left = size;
  let time = rtt;                          // connect
  while (true) {
    time += rtt;
    if (window >= left || window >= inFlight) { // the sender need not wait again
      return Math.floor((time + left * 8 / mbit) / 1000);
    }
    left -= window;
    window *= 2;
  }
}

const lines = [['100 Mbit/s, 80 ms', 100, 80_000], ['1000 Mbit/s, 80 ms', 1000, 80_000],
  ['100 Mbit/s, 40 ms', 100, 40_000]];
for (const size of [10_000, 100_000, 10_000_000, 1_000_000_000]) {
  console.log(size, 'bytes');
  for (const [name, mbit, rtt] of lines) {
    console.log(`  ${name}: ${transferMs(size, mbit, rtt)} ms`);
  }
}

console.log('in flight to fill 1000 Mbit/s at 80 ms:', 1000 * 80_000 / 8, 'bytes');
const limit = Math.floor(65535 * 8 / 80);
console.log('limit with a window of 65535 bytes at 80 ms:', limit, 'kbit/s');
const calls = 20, rttMs = 80;
console.log(`${calls} small calls: ${calls * rttMs} ms in a row, ${rttMs} ms side by side`);
```

```output
10000 bytes
  100 Mbit/s, 80 ms: 160 ms
  1000 Mbit/s, 80 ms: 160 ms
  100 Mbit/s, 40 ms: 80 ms
100000 bytes
  100 Mbit/s, 80 ms: 324 ms
  1000 Mbit/s, 80 ms: 320 ms
  100 Mbit/s, 40 ms: 164 ms
10000000 bytes
  100 Mbit/s, 80 ms: 1371 ms
  1000 Mbit/s, 80 ms: 900 ms
  100 Mbit/s, 40 ms: 1046 ms
1000000000 bytes
  100 Mbit/s, 80 ms: 80571 ms
  1000 Mbit/s, 80 ms: 8840 ms
  100 Mbit/s, 40 ms: 80246 ms
in flight to fill 1000 Mbit/s at 80 ms: 10000000 bytes
limit with a window of 65535 bytes at 80 ms: 6553 kbit/s
20 small calls: 1600 ms in a row, 80 ms side by side
```

For 100,000 bytes, ten times the bandwidth saves 4 ms, and half the RTT saves 160 ms. For one billion bytes it is the other way round.

**What differs between the languages.** One billion bytes are 8 billion bits, which does not fit into 32 bits. Java and C++ need `long` and `int64_t` here. An `int` would overflow, silently in Java and with undefined behaviour in C++. Go's `int` has 64 bits on normal servers, Python integers have no limit, and JavaScript numbers are exact up to 2^53.

## What goes wrong
- **Many small steps.** Each step in a row costs one RTT. Join the calls, run them at the same time, or move the code closer to the data.
- **A database in another region.** A request with 40 queries needs 40 × 0.5 ms = 20 ms inside one data centre. With an RTT of 80 ms it needs 3.2 seconds.
- **Mbit and MB are mixed up.** Lines are sold in megabits, files are measured in megabytes. 100 Mbit/s are 12.5 MB per second at best.
- **A full queue.** One large upload fills the buffer of the router. The bandwidth looks fine, but every other packet waits behind it. This is called bufferbloat. Limit the upload or use smart queues.

| Symptom | Probably | What helps |
|---|---|---|
| Small requests are slow, a big download is fast | Latency | Fewer round trips, a CDN, open connections |
| Everything is fine until a big transfer starts | Queue or bandwidth | Limit it, compress, a faster line |
| One transfer is slow, ten at once are fast | Window or packet loss | Larger buffers, find the loss |

## One level deeper
**It is Little's law.** The amount in flight equals the throughput times the time that each byte is on the way. The bandwidth-delay product is [[littles-law]] for a cable.

**Why a fast long line can feel slow.** The window field in the TCP header has 16 bits, so without an extension it ends at 65,535 bytes. With an RTT of 80 ms this gives 6.5 Mbit/s, even on a 10 Gbit/s line. The *window scale* option solves this, and all current systems use it. But the receive buffer is still a limit. A maximum of 6 MB, common for `tcp_rmem` in older Linux kernels (new ones go up to 32 MB), allows at most 240 Mbit/s at an RTT of 200 ms. In practice it is less, because the buffer also holds the kernel's own data about each packet.

**Loss hurts more over a distance.** Older TCP algorithms halve the window after a loss and then add one segment per RTT. A long RTT makes this recovery slow. For the classic algorithm, throughput is about 1.22 × MSS / (RTT × √loss). With 1,460 bytes, 80 ms and a loss of 0.01%, that is about 18 Mbit/s. CUBIC and BBR do better.

**Load turns into latency.** When a line is almost full, queues grow quickly. So latency and bandwidth are separate on an empty line, but not on a busy one. Test it *while* the line is under load, and look at the [[tail-latency]].

**You can trade one for the other.** Batching saves round trips, but the first item waits. Compression uses CPU time to save bytes.

## Check yourself
? What is the difference between bandwidth and throughput?
! Bandwidth is the maximum of the line. Throughput is what a transfer really reaches. Small windows, packet loss, other traffic and slow programs make it lower.

? A user has a line with 1 Gbit/s, and your page still needs two seconds. The files are small. What do you check first?
! The number of round trips in a row: DNS, connect, TLS, redirects, and requests that wait for other requests. Multiply them by the RTT.

? How much data must be in flight to fill a line of 200 Mbit/s with an RTT of 50 ms?
! 200,000,000 × 0.05 = 10,000,000 bits, which is 1.25 MB. A smaller window leaves the line empty for a part of the time.

? One copy between two continents runs at 30 Mbit/s. Eight copies at the same time reach 240 Mbit/s together. What does this tell you?
! The line has enough bandwidth. A limit per connection holds each copy back: the window, or slow recovery after loss. Check the buffer sizes and the loss rate, or use several connections on purpose.
