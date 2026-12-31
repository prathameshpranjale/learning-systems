short: TCP numbers every byte. The receiver answers with the number of the next byte it expects, so both sides can find lost, repeated and reordered data.
lessons: tcp-udp/6, tcp-udp/4, tcp-udp/15
---
## In plain words
You send a long book to a friend as loose pages in many envelopes. The envelopes arrive in any order, and some never arrive. But every page has a number. Your friend sorts the pages and writes back: "I have everything up to page 80. Please continue with 81." You know at once what to send.

TCP does this with bytes. A **segment** is one piece of the stream with a TCP header in front. Its **sequence number** is the position of its first byte. The **acknowledgement number** (ACK) in the other direction is the position of the next byte that the receiver expects.

## Why it exists
A program writes a stream of bytes. The network carries [[packet|packets]] of about 1,500 bytes. TCP must cut the stream into pieces and build it again on the other side, although packets can be lost, repeated, or overtaken by later ones.

Why number the bytes and not the segments? Because segments can change. Perhaps the sender wrote two small segments of 100 bytes and both were lost. It may send them again as one segment of 200 bytes. With segment numbers this would be confusing. With byte numbers, "bytes 501 to 700" is always clear.

Why send ACKs at all? The network does not report a loss. Silence is the only sign. The sender must keep a copy of all data until the receiver confirms it.

## How it works
Both directions of a [[tcp-connection|TCP connection]] count separately. Each starts at its own **initial sequence number** (ISN), which the handshake exchanges.

1. The sender writes the position of the first byte into the header and sends the segment.
2. The receiver compares this position with the next byte it expects.
3. If they are equal, it gives the data to the program and moves its expected position forward.
4. If the segment starts later, there is a **hole**. The receiver keeps the data in its buffer, and repeats the old ACK number.
5. If the data is old, the receiver drops it and sends an ACK again.

```cells
Arrived, ACK is 501: 1-500, *hole, 1001-1500, 1501-2000
Hole filled, ACK jumps to 2001: 1-500, 501-1000, 1001-1500, 1501-2000
```

Three rules explain every number in a capture:

- **An ACK is cumulative.** ACK 2001 means "I have every byte before 2001". If one ACK is lost, the next one covers it.
- **SYN and FIN each use one number**, although they carry no data. So they can be confirmed like a byte.
- **An empty ACK uses no number.** Nobody confirms an ACK, or the two sides would never stop.

The cumulative ACK cannot say what arrived after the hole. The option **SACK** (selective acknowledgement) adds these ranges: "ACK 501, and I also have 1001 to 2000". The sender then repeats only the missing part.

## Worked example
The client starts at 700 and the server at 9000. The client asks with 300 bytes. The answer has 2,920 bytes, which is two segments of 1,460. The first one is lost.

| From | Sequence number | Data | ACK | Meaning |
|---|---|---|---|---|
| Client | 700 | SYN | | My first number is 700 |
| Server | 9000 | SYN | 701 | The SYN used number 700 |
| Client | 701 | 300 bytes | 9001 | Bytes 701 to 1000 |
| Server | 9001 | 1,460 bytes | 1001 | **Lost** |
| Server | 10461 | 1,460 bytes | 1001 | Bytes 10461 to 11920 |
| Client | 1001 | none | 9001 | SACK 10461-11921: the start is missing |
| Server | 9001 | 1,460 bytes | 1001 | Sent again |
| Client | 1001 | none | 11921 | Now I have everything |
| Client | 1001 | FIN | 11921 | The FIN uses number 1001 |
| Server | 11921 | none | 1002 | FIN confirmed |

Check it: `9001 + 2,920 = 11,921`. The number is always "first byte plus length", which is the first byte that has **not** arrived. The end of a SACK range follows the same rule.

## In code
This simulates a receiver. It keeps early segments, reports them as SACK ranges, and moves the ACK when a hole is filled. The numbers start just below 2^32, so they also pass through zero. The input contains one late and one repeated segment.

```python
def distance(a, b):
    """How far a is after b. Negative: a is older. Correct when numbers wrap at 2^32."""
    d = (a - b) & 0xFFFFFFFF
    return d - 2**32 if d >= 2**31 else d

expected = 4294966296            # 1000 bytes before the end of the number range
early = {}                       # start -> end of segments behind a hole

def receive(seq, length):
    global expected
    if distance(seq, expected) < 0:
        what = "old"
    else:
        what = "in order" if seq == expected else "early"
        early[seq] = (seq + length) & 0xFFFFFFFF
    while expected in early:     # fill the hole and everything that follows it
        expected = early.pop(expected)
    ranges = []
    for start in sorted(early, key=lambda s: distance(s, expected)):
        if ranges and ranges[-1][1] == start:
            ranges[-1][1] = early[start]         # touches the range before it
        else:
            ranges.append([start, early[start]])
    sack = "".join(f" SACK {a}-{b}" for a, b in ranges)
    print(f"seq {seq}: {what}, ACK {expected}{sack}")

for s in [4294966296, 0, 500, 4294966796, 4294966796, 1000]:
    receive(s, 500)
```

```java
import java.util.*;

public class Main {
    static int expected = (int) 4294966296L; // 1000 bytes before the end of the number range
    static final Map<Integer, Integer> early = new HashMap<>(); // start -> end, behind a hole

    static void receive(int seq, int length) {
        String what;
        if (seq - expected < 0) {            // int overflow gives the right distance
            what = "old";
        } else {
            what = seq == expected ? "in order" : "early";
            early.put(seq, seq + length);
        }
        while (early.containsKey(expected)) expected = early.remove(expected); // fill the hole
        var starts = new ArrayList<>(early.keySet());
        starts.sort(Comparator.comparingInt(s -> s - expected));
        var ranges = new ArrayList<int[]>();
        for (int s : starts) {
            if (!ranges.isEmpty() && ranges.getLast()[1] == s) ranges.getLast()[1] = early.get(s);
            else ranges.add(new int[] {s, early.get(s)});
        }
        var out = new StringBuilder("seq " + text(seq) + ": " + what + ", ACK " + text(expected));
        for (int[] r : ranges) out.append(" SACK " + text(r[0]) + "-" + text(r[1]));
        System.out.println(out);
    }

    static String text(int n) { return Integer.toUnsignedString(n); }

    public static void main(String[] args) {
        long[] input = {4294966296L, 0, 500, 4294966796L, 4294966796L, 1000};
        for (long s : input) receive((int) s, 500);
    }
}
```

```cpp
#include <algorithm>
#include <cstdint>
#include <iostream>
#include <unordered_map>
#include <utility>
#include <vector>

// How far a is after b. Negative: a is older. Correct when the numbers wrap.
int32_t distance32(uint32_t a, uint32_t b) { return static_cast<int32_t>(a - b); }

struct Receiver {
    uint32_t expected;
    std::unordered_map<uint32_t, uint32_t> early{};  // start -> end, behind a hole

    void receive(uint32_t seq, uint32_t length) {
        const char* what = "old";
        if (distance32(seq, expected) >= 0) {
            what = seq == expected ? "in order" : "early";
            early[seq] = seq + length;
        }
        for (auto it = early.find(expected); it != early.end(); it = early.find(expected)) {
            expected = it->second;  // fill the hole and everything that follows it
            early.erase(it);
        }
        std::vector<std::pair<uint32_t, uint32_t>> all(early.begin(), early.end()), ranges;
        std::sort(all.begin(), all.end(), [this](const auto& a, const auto& b) {
            return distance32(a.first, expected) < distance32(b.first, expected);
        });
        for (const auto& s : all) {
            if (!ranges.empty() && ranges.back().second == s.first) ranges.back().second = s.second;
            else ranges.push_back(s);
        }
        std::cout << "seq " << seq << ": " << what << ", ACK " << expected;
        for (const auto& [a, b] : ranges) std::cout << " SACK " << a << "-" << b;
        std::cout << "\n";
    }
};

int main() {
    Receiver r{4294966296u};  // 1000 bytes before the end of the number range
    for (uint32_t s : {4294966296u, 0u, 500u, 4294966796u, 4294966796u, 1000u}) r.receive(s, 500);
}
```

```go
package main

import (
	"fmt"
	"slices"
)

// distance says how far a is after b. Negative: a is older. Correct when the numbers wrap.
func distance(a, b uint32) int32 { return int32(a - b) }

var expected uint32 = 4294966296 // 1000 bytes before the end of the number range
var early = map[uint32]uint32{}  // start -> end of segments behind a hole

func receive(seq, length uint32) {
	what := "old"
	if distance(seq, expected) >= 0 {
		what = "early"
		if seq == expected {
			what = "in order"
		}
		early[seq] = seq + length
	}
	for end, ok := early[expected]; ok; end, ok = early[expected] {
		delete(early, expected) // fill the hole and everything that follows it
		expected = end
	}
	starts := []uint32{}
	for s := range early {
		starts = append(starts, s)
	}
	slices.SortFunc(starts, func(a, b uint32) int { return int(distance(a, b)) })
	ranges := [][2]uint32{}
	for _, s := range starts {
		if n := len(ranges); n > 0 && ranges[n-1][1] == s {
			ranges[n-1][1] = early[s] // touches the range before it
		} else {
			ranges = append(ranges, [2]uint32{s, early[s]})
		}
	}
	fmt.Printf("seq %d: %s, ACK %d", seq, what, expected)
	for _, r := range ranges {
		fmt.Printf(" SACK %d-%d", r[0], r[1])
	}
	fmt.Println()
}

func main() {
	for _, s := range []uint32{4294966296, 0, 500, 4294966796, 4294966796, 1000} {
		receive(s, 500)
	}
}
```

```js
// How far a is after b. Negative: a is older. "| 0" makes a signed 32-bit number.
const distance = (a, b) => (a - b) | 0;

let expected = 4294966296;       // 1000 bytes before the end of the number range
const early = new Map();         // start -> end of segments behind a hole

function receive(seq, length) {
  let what = 'old';
  if (distance(seq, expected) >= 0) {
    what = seq === expected ? 'in order' : 'early';
    early.set(seq, (seq + length) >>> 0); // ">>> 0" makes an unsigned 32-bit number
  }
  while (early.has(expected)) {  // fill the hole and everything that follows it
    const end = early.get(expected);
    early.delete(expected);
    expected = end;
  }
  const ranges = [];
  for (const [start, end] of [...early].sort((a, b) => distance(a[0], b[0]))) {
    const last = ranges.at(-1);
    if (last && last[1] === start) last[1] = end; // touches the range before it
    else ranges.push([start, end]);
  }
  const sack = ranges.map(([a, b]) => ` SACK ${a}-${b}`).join('');
  console.log(`seq ${seq}: ${what}, ACK ${expected}${sack}`);
}

for (const s of [4294966296, 0, 500, 4294966796, 4294966796, 1000]) receive(s, 500);
```

```output
seq 4294966296: in order, ACK 4294966796
seq 0: early, ACK 4294966796 SACK 0-500
seq 500: early, ACK 4294966796 SACK 0-1000
seq 4294966796: in order, ACK 1000
seq 4294966796: old, ACK 1000
seq 1000: in order, ACK 1500
```

**What differs between the languages.** The numbers wrap at 2^32, so `a < b` gives a wrong answer near the end of the range. The trick is to subtract first and read the result as a **signed** 32-bit number. C++ and Go cast an unsigned value. Java's `int` overflows in a defined way, so a plain subtraction works. JavaScript needs `| 0`, and Python has no fixed size, so it needs a mask.

## What goes wrong
- **Reading ACK as "last byte received".** It is the next byte expected. ACK 1001 means that byte 1000 arrived and byte 1001 did not.
- **Believing that an ACK means "processed".** The kernel sends it when the data is in its buffer. The program may crash before it reads one byte. If you must know that an order was saved, the application must send its own answer.
- **Treating segments as messages.** TCP may join two writes in one segment or cut one write in two. The reader sees only bytes. Use [[message-framing|message framing]].
- **A middlebox changes the numbers but not SACK.** Some firewalls replace the initial number. If they forget the numbers inside the SACK option, the sender gets ranges that make no sense, and recovery becomes slow. Update the device or turn off its sequence rewriting.

## One level deeper
**Why the start number must be hard to guess.** If an attacker knows the next number, they can send a forged segment with your address and put data into the stream. RFC 6528 describes the solution: a clock plus a hash of both addresses, both ports and a secret key. The clock keeps a new connection away from the numbers of an old one with the same ports.

**Fast links use up all numbers quickly.** There are 4,294,967,296 numbers. At 10 Gbit/s they repeat after about 3.4 seconds. A delayed packet from the previous round could then look valid. The timestamp option solves this: a segment with a timestamp older than the last accepted one is dropped. This check is called PAWS (protection against wrapped sequences).

**SACK has little space.** TCP options have at most 40 bytes. One range needs 8 bytes, so there is room for 4 ranges, or 3 together with timestamps. The range that changed last comes first. Older ranges are repeated in later ACKs, so a lost ACK does little harm.

**SACK is only a hint.** The receiver is allowed to throw away early data when it needs memory. So the sender must keep its copy until the **cumulative** ACK covers it.

**Few ACKs are needed.** A receiver normally confirms every second full segment, and waits a moment for small ones. See [[nagle-delayed-ack|delayed ACK]]. After a hole, however, it answers each segment at once, because the sender needs this signal for [[retransmission|retransmission]].

## Check yourself
? A segment has sequence number 5000 and 200 bytes of data. Which ACK confirms it?
! 5200. The bytes are 5000 to 5199, and the ACK names the next byte that is expected.

? The receiver sends ACK 100, 200 and 300. The first two ACKs are lost. What must the sender repeat?
! Nothing. ACK 300 confirms every byte before 300, so it includes the two lost ones.

? Why does a FIN use a sequence number?
! So that it can be confirmed and repeated like data. Without its own number, the sender could not see whether an ACK covers only the last byte or also the FIN.

? A capture shows the same ACK number ten times, each with a growing SACK range. What happened, and what does the sender do?
! One segment is missing, and later data continues to arrive. The sender repeats only the segment at the ACK number. When it arrives, the ACK jumps over all the data that waited in the buffer.

? A payment service logs "sent" as soon as `send()` returns. Some payments never appear on the other side. What is wrong?
! A successful `send()` only copies the bytes into the local kernel. Even a TCP ACK would only show that the other kernel has them. The service must wait for an answer from the other application, and it needs an [[idempotency|idempotency]] key to repeat safely.
