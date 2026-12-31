short: A packet is a small piece of data with an address label that routers use to send it across networks. A frame is the wrapper that carries this packet over one single link, for example one cable.
lessons: networks/0, networks/12, networks/11
---
## In plain words
You send a book to a friend, but the post accepts only thin envelopes. So you tear the book into pages, put each page into its own envelope, and write the full address on every one. The envelopes may travel on different trucks. One may get lost, and you send only that one again. Each truck has its own loading list, which is thrown away at the next depot.

The envelope is the **packet**: a header with the source and destination IP address, followed by a piece of data. The loading list is the **frame**: a header and a check value that carry the packet to the next device only. The packet makes the whole journey. The frame lives for one link.

## Why it exists
The old telephone network reserved a line for each call. While nobody spoke, the line was wasted. Computers send in short bursts with long pauses, so a reserved line would be empty most of the time.

Without a size limit, sharing would not work either. A file of 1 GB sent as one block over a link of 100 Mbit/s would block everybody else for 80 seconds. A packet of 1,500 bytes takes 0.12 milliseconds, and then another sender gets a turn.

Small pieces also make errors cheap. One wrong bit costs one packet, not the whole file. Each packet carries its full address, so if one path breaks, the next packet can take another.

## How it works
Look at one Ethernet frame that carries an IPv4 packet. Sizes are in bytes, and the widths are not to scale.

```fields
Dest. MAC 6:7, Source MAC 6:7, Type 2:4, IP packet 46 to 1500:22, FCS 4:4
IP header 20:9, TCP header 20:9, Data:22
```

The packet header says who gets it in the end. These are the fields that matter most in practice:

| Field | Size | Purpose |
|---|---|---|
| Total length | 16 bits | Size of the packet, at most 65,535 bytes |
| TTL | 8 bits | Goes down by 1 at each router. At 0 the packet is dropped |
| Protocol | 8 bits | What is inside: 6 TCP, 17 UDP, 1 ICMP |
| Header checksum | 16 bits | Finds damage in the header, not in the data |
| Source, destination | 32 bits each | The two ends |

### What a router does with it
1. Check the FCS of the frame. This is a CRC, a check value over all bytes of the frame. If it is wrong, drop the frame without a message.
2. Remove the frame. Check the IP header.
3. Find the next step for the destination address. See [[routing]].
4. Lower the TTL by 1 and correct the header checksum, because the header changed.
5. Build a new frame with the MAC address of the next device and a new FCS.

```flow
Frame 1 arrives > Remove it > Read IP header > TTL minus 1 > Build frame 2 > Send
```

The TTL exists because routes can be wrong. If two routers send a packet to each other, it would circle forever. With a TTL of 64 it dies after at most 64 routers.

IP promises very little. Packets can be lost, doubled, delayed, or arrive in the wrong order. A higher layer such as TCP repairs this. See [[network-layers]].

## Worked example
How much of the wire does your data really use? Two extra costs are easy to forget. An Ethernet frame must carry at least 46 bytes, so short packets are filled up with zeros. And before each frame there are 8 bytes of start signal and after it a pause of 12 bytes.

| | 1 byte of data | 1,460 bytes of data |
|---|---|---|
| + TCP 20 + IP 20 | 41 | 1,500 |
| Filled up to 46 | 46 | 1,500 |
| + Ethernet 14 + 4 | 64 | 1,518 |
| + start signal 8 + pause 12 | 84 | 1,538 |
| Useful part | 1 / 84 = 1.2% | 1,460 / 1,538 = 94.9% |

Now the packet rate on a link of 1 Gbit/s:

- Small: 1,000,000,000 / (84 x 8) = about 1,488,000 packets per second.
- Large: 1,000,000,000 / (1,538 x 8) = about 81,000 packets per second.

The same link needs 18 times more decisions per second when the packets are small. This is why a device can fail far below its bandwidth limit.

## In code
The program builds a real 20-byte IPv4 header, does the work of a router, and then damages the header in two ways. The checksum adds all 16-bit numbers, adds the overflow back, and inverts the bits.

```python
def total(h):
    s = sum(h[i] << 8 | h[i + 1] for i in range(0, len(h), 2))
    while s >> 16:
        s = (s & 0xFFFF) + (s >> 16)      # add the overflow back at the bottom
    return s

def seal(h):
    h[10] = h[11] = 0                     # the field counts as zero while we calculate
    c = ~total(h) & 0xFFFF
    h[10], h[11] = c >> 8, c & 0xFF

def show(name, h):
    state = "ok" if total(h) == 0xFFFF else "damaged"
    print(f"{name}: ttl {h[8]}, checksum {h[10]:02x}{h[11]:02x}, {state}")

h = [0x45, 0, 0, 240,                     # version 4, 5 rows of 4 bytes, total length 240
     0x1C, 0x46, 0x40, 0,                 # id, flag "do not fragment"
     64, 6, 0, 0,                         # TTL, protocol TCP, checksum
     192, 168, 1, 20, 203, 0, 113, 10]    # source, destination
seal(h)
print("bytes:", " ".join(f"{b:02x}" for b in h))
show("sender", h)
h[8] -= 1
show("ttl changed", h)
seal(h)
show("router", h)
h[19] ^= 1                                # one bit of the destination flips
show("one bit wrong", h)
h[19] ^= 1
h[12:14], h[14:16] = h[14:16], h[12:14]   # source is now 1.20.192.168
show("two halves swapped", h)
```

```java
public class Main {
    static int total(int[] h) {
        int s = 0;
        for (int i = 0; i < h.length; i += 2) s += h[i] << 8 | h[i + 1];
        while (s >> 16 != 0) s = (s & 0xFFFF) + (s >> 16);  // add the overflow back
        return s;
    }

    static void seal(int[] h) {
        h[10] = h[11] = 0;                // the field counts as zero while we calculate
        int c = ~total(h) & 0xFFFF;
        h[10] = c >> 8;
        h[11] = c & 0xFF;
    }

    static void show(String name, int[] h) {
        System.out.printf("%s: ttl %d, checksum %02x%02x, %s%n", name, h[8], h[10], h[11],
            total(h) == 0xFFFF ? "ok" : "damaged");
    }

    static void swap(int[] h, int a, int b) { int t = h[a]; h[a] = h[b]; h[b] = t; }

    public static void main(String[] args) {
        int[] h = {0x45, 0, 0, 240,       // version 4, 5 rows of 4 bytes, total length 240
            0x1C, 0x46, 0x40, 0,          // id, flag "do not fragment"
            64, 6, 0, 0,                  // TTL, protocol TCP, checksum
            192, 168, 1, 20, 203, 0, 113, 10};   // source, destination
        seal(h);
        var hex = new StringBuilder("bytes:");
        for (int b : h) hex.append(String.format(" %02x", b));
        System.out.println(hex);
        show("sender", h);
        h[8]--;
        show("ttl changed", h);
        seal(h);
        show("router", h);
        h[19] ^= 1;                       // one bit of the destination flips
        show("one bit wrong", h);
        h[19] ^= 1;
        swap(h, 12, 14);                  // source is now 1.20.192.168
        swap(h, 13, 15);
        show("two halves swapped", h);
    }
}
```

```cpp
#include <array>
#include <cstdint>
#include <cstdio>
#include <utility>

using Header = std::array<uint8_t, 20>;

uint32_t total(const Header& h) {
    uint32_t s = 0;
    for (size_t i = 0; i < h.size(); i += 2) s += uint32_t(h[i]) << 8 | h[i + 1];
    while (s >> 16) s = (s & 0xFFFF) + (s >> 16);   // add the overflow back at the bottom
    return s;
}

void seal(Header& h) {
    h[10] = h[11] = 0;                    // the field counts as zero while we calculate
    uint32_t c = ~total(h) & 0xFFFF;
    h[10] = uint8_t(c >> 8);
    h[11] = uint8_t(c & 0xFF);
}

void show(const char* name, const Header& h) {
    std::printf("%s: ttl %d, checksum %02x%02x, %s\n", name, h[8], h[10], h[11],
                total(h) == 0xFFFF ? "ok" : "damaged");
}

int main() {
    Header h{0x45, 0, 0, 240,             // version 4, 5 rows of 4 bytes, total length 240
             0x1C, 0x46, 0x40, 0,         // id, flag "do not fragment"
             64, 6, 0, 0,                 // TTL, protocol TCP, checksum
             192, 168, 1, 20, 203, 0, 113, 10};   // source, destination
    seal(h);
    std::printf("bytes:");
    for (auto b : h) std::printf(" %02x", b);
    std::printf("\n");
    show("sender", h);
    h[8]--;
    show("ttl changed", h);
    seal(h);
    show("router", h);
    h[19] ^= 1;                           // one bit of the destination flips
    show("one bit wrong", h);
    h[19] ^= 1;
    std::swap(h[12], h[14]);              // source is now 1.20.192.168
    std::swap(h[13], h[15]);
    show("two halves swapped", h);
}
```

```go
package main

import (
	"encoding/binary"
	"fmt"
)

func total(h []byte) uint32 {
	var s uint32
	for i := 0; i < len(h); i += 2 {
		s += uint32(binary.BigEndian.Uint16(h[i:]))
	}
	for s>>16 != 0 {
		s = s&0xFFFF + s>>16 // add the overflow back at the bottom
	}
	return s
}

func seal(h []byte) {
	h[10], h[11] = 0, 0 // the field counts as zero while we calculate
	binary.BigEndian.PutUint16(h[10:], ^uint16(total(h)))
}

func show(name string, h []byte) {
	state := "damaged"
	if total(h) == 0xFFFF {
		state = "ok"
	}
	fmt.Printf("%s: ttl %d, checksum %x, %s\n", name, h[8], h[10:12], state)
}

func main() {
	h := []byte{0x45, 0, 0, 240, // version 4, 5 rows of 4 bytes, total length 240
		0x1C, 0x46, 0x40, 0, // id, flag "do not fragment"
		64, 6, 0, 0, // TTL, protocol TCP, checksum
		192, 168, 1, 20, 203, 0, 113, 10} // source, destination
	seal(h)
	fmt.Printf("bytes: % x\n", h)
	show("sender", h)
	h[8]--
	show("ttl changed", h)
	seal(h)
	show("router", h)
	h[19] ^= 1 // one bit of the destination flips
	show("one bit wrong", h)
	h[19] ^= 1
	h[12], h[13], h[14], h[15] = h[14], h[15], h[12], h[13] // source is now 1.20.192.168
	show("two halves swapped", h)
}
```

```js
function total(h) {
  let s = 0;
  for (let i = 0; i < h.length; i += 2) s += h.readUInt16BE(i);
  while (s >> 16) s = (s & 0xffff) + (s >> 16);   // add the overflow back at the bottom
  return s;
}

function seal(h) {
  h.writeUInt16BE(0, 10);                 // the field counts as zero while we calculate
  h.writeUInt16BE(~total(h) & 0xffff, 10);
}

function show(name, h) {
  const state = total(h) === 0xffff ? 'ok' : 'damaged';
  console.log(`${name}: ttl ${h[8]}, checksum ${h.toString('hex', 10, 12)}, ${state}`);
}

const h = Buffer.from([0x45, 0, 0, 240,   // version 4, 5 rows of 4 bytes, total length 240
  0x1c, 0x46, 0x40, 0,                    // id, flag "do not fragment"
  64, 6, 0, 0,                            // TTL, protocol TCP, checksum
  192, 168, 1, 20, 203, 0, 113, 10]);     // source, destination
seal(h);
console.log('bytes:', h.toString('hex').match(/../g).join(' '));
show('sender', h);
h[8]--;
show('ttl changed', h);
seal(h);
show('router', h);
h[19] ^= 1;                               // one bit of the destination flips
show('one bit wrong', h);
h[19] ^= 1;
h.subarray(12, 16).swap32().swap16();     // source is now 1.20.192.168
show('two halves swapped', h);
```

```output
bytes: 45 00 00 f0 1c 46 40 00 40 06 1f fb c0 a8 01 14 cb 00 71 0a
sender: ttl 64, checksum 1ffb, ok
ttl changed: ttl 63, checksum 1ffb, damaged
router: ttl 63, checksum 20fb, ok
one bit wrong: ttl 63, checksum 20fb, damaged
two halves swapped: ttl 63, checksum 20fb, ok
```

**What differs between the languages.** Network headers put the high byte first (big endian), and most processors store the low byte first. Go and JavaScript have functions that name the byte order. In C++ you must shift by hand or call `htons`, and copying a `struct` straight onto the wire is a classic mistake. Java has no unsigned byte, so the program uses `int`. With a real `byte[]` you must write `b & 0xFF`.

## What goes wrong
- **Many tiny packets.** A chat server writes each character with its own `write` call. Each call costs time, and with `TCP_NODELAY` each byte can cost 84 bytes on the wire. Without this option, TCP holds small writes back for a moment and joins them (Nagle's algorithm). Collect data and write once.
- **The device is slow at half the bandwidth.** Firewalls and small cloud machines have a limit in packets per second. Watch this number as well as Mbit/s.
- **One packet is taken for one message.** TCP gives a stream of bytes and does not keep packet borders. See [[message-framing]].
- **The packet is too big for a link on the way.** It is split or dropped, depending on a flag. [[mtu]] explains both cases.
- **Silent loss.** A bad cable damages frames, and the receiver drops them without a message. You see only slow transfers. Look for a growing error counter with `ip -s link`.

## One level deeper
**The IP checksum is weak on purpose.** Addition does not care about order. The last line of the program shows it: two halves of the source address were swapped, and the checksum still says "ok". It is cheap, and that was the goal. The strong check is the CRC of the frame. But the CRC is calculated again on each link. If the faulty memory of a router changes a byte between two links, the new frame gets a correct CRC over wrong data. Only an end-to-end check can find that, such as the one inside TLS.

**The checksum need not be calculated again in full.** Compare the lines "sender" and "router" in the output. The TTL went down by 1 in the high byte, so the checksum went up by `0x0100`. Routers use this shortcut (RFC 1624). IPv6 removed the header checksum completely, because the other layers already check.

**Your kernel sees other packets than the wire.** With segmentation offload, Linux gives the network card one block of up to 64 KB, and the card cuts it into packets. On the way in, the kernel joins neighbours again. So `tcpdump` can show a packet of 20,000 bytes on a link that allows 1,500. This is normal.

**Frames can grow.** Data centres often use **jumbo frames** with about 9,000 bytes of payload. They need fewer packets for the same data, but every device in the same network must accept them.

## Check yourself
? What is the difference between a packet and a frame?
! A packet belongs to the IP layer and travels from the source to the final destination. A frame belongs to one link. Each router removes the old frame and builds a new one around the same packet.

? Which parts of a packet does a normal router change?
! The TTL, which goes down by 1, and the header checksum, which must match again. The addresses stay the same, unless the router also does [[nat]].

? Why does IP have a TTL, but an Ethernet frame has none? What follows?
! The TTL ends packets that circle because of wrong routes. Ethernet was made for one small network without loops. If switches are connected in a loop, a broadcast frame circles forever, so switches need a protocol that blocks extra links.

? A firewall is rated for 1 Gbit/s. During an attack with the smallest possible frames it fails at about 200 Mbit/s. Explain.
! The work is per packet, not per byte. Minimum-size frames mean about 1.5 million packets per second at 1 Gbit/s, against 81,000 for full-size ones. At 200 Mbit/s that is already about 300,000 packets per second, which can be more than the device can decide.

? All checks passed, but a file arrived with a wrong byte. How is this possible?
! The byte changed in the memory of a device between two links, so the next CRC covered the wrong value. The TCP checksum is only a 16-bit sum and misses some errors. Compare a SHA-256 hash at the two ends, or use TLS.
