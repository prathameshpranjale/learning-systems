short: A SYN flood fills a server with half-open TCP connections, so that real clients cannot connect. SYN cookies stop it: the server stores nothing until the client has proved its address.
lessons: tcp-udp/8, tcp-udp/17
---
## In plain words
A restaurant accepts reservations by phone. For each call it writes a name in the book and waits for a confirmation. One evening somebody calls a thousand times with invented names. The book is full, nobody comes, and real guests hear "no table".

A smarter restaurant writes nothing down. It gives each caller a code that only the restaurant can calculate. Whoever calls back with a correct code gets a table.

A **SYN flood** is an attack that starts very many TCP connections and never finishes them, so that the server's memory for unfinished connections is full. **SYN cookies** are the code: the server hides its notes in the number that it sends to the client.

## Why it exists
A [[tcp-connection]] starts with three packets: SYN, SYN-ACK, ACK. After the first one, the server must remember something: who asked, which sequence number was used, which options were offered. It also needs a timer, because its answer may be lost.

This is the weak point. The client sends one small packet and forgets it. The server stores a record and waits for about a minute. And the client can put a **false source address** into the packet. The answer goes to a stranger or to nobody, and the attacker does not need to see it.

The attack became widely known in 1996, when many systems had little room for unfinished connections. In September of that year a flood disturbed the provider Panix in New York for days, and the defences of today were developed.

## How it works
### The queue that fills up
The kernel keeps half-open connections in the **SYN queue**. When the last ACK comes, the connection moves to the accept queue, and the program can take it from there through its [[socket]].

```seq
Attacker -> Server: SYN from a false address
note: The server stores a record in the SYN queue
Server --> Stranger: SYN-ACK
note: No ACK comes. The record stays until the retries end
Real client -> Server: SYN
note: No place is free. The SYN is dropped
```

### The cookie
In its SYN-ACK the server may choose any first sequence number. So it chooses one that contains its notes. Linux starts with this 32-bit value:

```fields
Minute counter:8, Hash B plus a code for the segment size:24
```

1. A SYN arrives. The server calculates two hashes from the addresses, the ports and a **secret** that only it knows. Hash B also includes the minute. Hash A does not.
2. It builds the value above. The code is a number from 0 to 3. It stands for the maximum segment size (MSS) that the client offered, rounded down to one of four sizes.
3. It adds hash A and the client's sequence number, so the minute is not visible outside. It sends the sum and **stores nothing**.
4. A real client answers with this number + 1.
5. The server subtracts 1, hash A and the client's number. Now it can read the minute and calculate hash B again. If the rest is a known size code and the minute is this one or the last one, it creates the connection.

A sender with a false address never sees the SYN-ACK. It would have to guess the number.

```flow
SYN arrives > calculate cookie > send SYN-ACK > forget
ACK arrives > calculate again > compare > create the connection
```

## Worked example
**How little traffic is enough?** Take a simple server with a SYN queue of 4,096 places. An answer to a false address gets no reply, so the server sends it again after 1, 2, 4, 8 and 16 seconds, and gives up after 32 more.

| Step | Calculation | Result |
|---|---|---|
| One record stays | 1 + 2 + 4 + 8 + 16 + 32 | 63 s |
| SYNs to keep the queue full | 4,096 / 63 | about 65 per second |
| Size of a small SYN on Ethernet, with all gaps | 84 bytes x 8 | 672 bits |
| Traffic for the attack | 65 x 672 | about **44 kbit/s** |

Even a very slow line could block the server. The attack does not use much bandwidth. It uses the server's patience.

**How hard is guessing?** In the Linux layout, 2 minute values and 4 size codes are valid at any moment. That is 8 good numbers out of 4,294,967,296, or **1 in about 537 million**.

## In code
This simulation first uses a queue with 3 places. Then it uses cookies with the same layout as Linux. The hash is a toy (FNV-1a), chosen because it is short. A real server needs a keyed hash that nobody can calculate without the secret, such as SipHash.

```python
MASK, LOW = 0xFFFFFFFF, 0xFFFFFF
MSS = [536, 1300, 1440, 1460]          # each extra size is one more good number to guess

def toy_hash(peer, count):             # NOT safe for real use
    h = 2166136261
    for byte in f"secret|{peer}|{count}".encode():
        h = (h ^ byte) * 16777619 & MASK
    return h

def make_cookie(peer, client_seq, mss, minute):
    code = max(i for i, size in enumerate(MSS) if size <= mss)
    low = (toy_hash(peer, minute) + code) & LOW
    # count -1 gives hash A, without the minute. It hides the minute counter
    return (toy_hash(peer, -1) + client_seq + (minute << 24) + low) & MASK

def check(peer, client_seq, ack, minute):
    rest = (ack - 1 - toy_hash(peer, -1) - client_seq) & MASK
    made = rest >> 24
    code = (rest - toy_hash(peer, made)) & LOW
    if (minute - made) & 0xFF >= 2 or code >= len(MSS):
        return "refused"
    return f"accepted, segment size {MSS[code]}"

queue, dropped = [], 0
for peer in ["fake1", "fake2", "fake3", "fake4", "fake5", "client:5001"]:
    if len(queue) < 3:
        queue.append(peer)             # stays here, because no ACK comes
    else:
        dropped += 1
print(f"queue: {len(queue)} stored, {dropped} dropped")
print("queue: real client", "stored" if "client:5001" in queue else "dropped")

ack = make_cookie("client:5001", 9000, 1400, 7) + 1
print("cookie: real client", check("client:5001", 9000, ack, 7))
print("cookie: one minute later", check("client:5001", 9000, ack, 8))
print("cookie: three minutes later", check("client:5001", 9000, ack, 10))
print("cookie: other address", check("fake1", 9000, ack, 7))
print("cookie: guessed number", check("client:5001", 9000, ack + 100, 7))
```

```java
import java.util.*;

public class Main {
    static final int LOW = 0xFFFFFF;
    static final int[] MSS = {536, 1300, 1440, 1460};   // more sizes = easier to guess

    static int toyHash(String peer, int count) {        // NOT safe for real use
        int h = (int) 2166136261L;
        for (char c : ("secret|" + peer + "|" + count).toCharArray()) h = (h ^ c) * 16777619;
        return h;                                       // int overflow wraps, as we want
    }

    static int makeCookie(String peer, int clientSeq, int mss, int minute) {
        int code = MSS.length - 1;
        while (code > 0 && MSS[code] > mss) code--;
        int low = (toyHash(peer, minute) + code) & LOW;
        // count -1 gives hash A, without the minute. It hides the minute counter
        return toyHash(peer, -1) + clientSeq + (minute << 24) + low;
    }

    static String check(String peer, int clientSeq, int ack, int minute) {
        int rest = ack - 1 - toyHash(peer, -1) - clientSeq;
        int made = rest >>> 24;                         // >>> fills with zeros, >> does not
        int code = (rest - toyHash(peer, made)) & LOW;
        if (((minute - made) & 0xFF) >= 2 || code >= MSS.length) return "refused";
        return "accepted, segment size " + MSS[code];
    }

    public static void main(String[] args) {
        List<String> queue = new ArrayList<>();
        int dropped = 0;
        for (String peer : List.of("fake1", "fake2", "fake3", "fake4", "fake5", "client:5001")) {
            if (queue.size() < 3) queue.add(peer);      // stays here, because no ACK comes
            else dropped++;
        }
        System.out.println("queue: " + queue.size() + " stored, " + dropped + " dropped");
        System.out.println("queue: real client "
            + (queue.contains("client:5001") ? "stored" : "dropped"));

        String me = "client:5001";
        int ack = makeCookie(me, 9000, 1400, 7) + 1;
        System.out.println("cookie: real client " + check(me, 9000, ack, 7));
        System.out.println("cookie: one minute later " + check(me, 9000, ack, 8));
        System.out.println("cookie: three minutes later " + check(me, 9000, ack, 10));
        System.out.println("cookie: other address " + check("fake1", 9000, ack, 7));
        System.out.println("cookie: guessed number " + check(me, 9000, ack + 100, 7));
    }
}
```

```cpp
#include <algorithm>
#include <cstdint>
#include <iostream>
#include <string>
#include <vector>

constexpr uint32_t LOW = 0xFFFFFF;
const std::vector<uint32_t> MSS{536, 1300, 1440, 1460};   // more sizes = easier to guess

uint32_t toy_hash(const std::string& peer, int count) {   // NOT safe for real use
    uint32_t h = 2166136261u;
    for (char c : "secret|" + peer + "|" + std::to_string(count))
        h = (h ^ static_cast<uint8_t>(c)) * 16777619u;    // unsigned overflow wraps
    return h;
}

uint32_t make_cookie(const std::string& peer, uint32_t client_seq, uint32_t mss, int minute) {
    uint32_t code = 3;
    while (code > 0 && MSS[code] > mss) code--;
    uint32_t low = (toy_hash(peer, minute) + code) & LOW;
    // count -1 gives hash A, without the minute. It hides the minute counter
    return toy_hash(peer, -1) + client_seq + (static_cast<uint32_t>(minute) << 24) + low;
}

std::string check(const std::string& peer, uint32_t client_seq, uint32_t ack, int minute) {
    uint32_t rest = ack - 1 - toy_hash(peer, -1) - client_seq;
    int made = static_cast<int>(rest >> 24);
    uint32_t code = (rest - toy_hash(peer, made)) & LOW;
    if (((minute - made) & 0xFF) >= 2 || code >= MSS.size()) return "refused";
    return "accepted, segment size " + std::to_string(MSS[code]);
}

int main() {
    const std::string me = "client:5001";
    std::vector<std::string> queue;
    int dropped = 0;
    for (const auto& peer : {std::string("fake1"), std::string("fake2"), std::string("fake3"),
                             std::string("fake4"), std::string("fake5"), me}) {
        if (queue.size() < 3) queue.push_back(peer);      // stays here, because no ACK comes
        else dropped++;
    }
    bool stored = std::find(queue.begin(), queue.end(), me) != queue.end();
    std::cout << "queue: " << queue.size() << " stored, " << dropped << " dropped\n"
              << "queue: real client " << (stored ? "stored" : "dropped") << "\n";

    uint32_t ack = make_cookie(me, 9000, 1400, 7) + 1;
    std::cout << "cookie: real client " << check(me, 9000, ack, 7) << "\n"
              << "cookie: one minute later " << check(me, 9000, ack, 8) << "\n"
              << "cookie: three minutes later " << check(me, 9000, ack, 10) << "\n"
              << "cookie: other address " << check("fake1", 9000, ack, 7) << "\n"
              << "cookie: guessed number " << check(me, 9000, ack + 100, 7) << "\n";
}
```

```go
package main

import (
	"fmt"
	"hash/fnv"
)

const low = 0xFFFFFF

var sizes = []uint32{536, 1300, 1440, 1460} // each extra size is one more good number to guess

func toyHash(peer string, count int) uint32 { // NOT safe for real use
	h := fnv.New32a()
	fmt.Fprintf(h, "secret|%s|%d", peer, count)
	return h.Sum32()
}

func makeCookie(peer string, clientSeq, mss uint32, minute int) uint32 {
	code := uint32(3)
	for code > 0 && sizes[code] > mss {
		code--
	}
	// count -1 gives hash A, without the minute. It hides the minute counter
	return toyHash(peer, -1) + clientSeq + uint32(minute)<<24 + (toyHash(peer, minute)+code)&low
}

func check(peer string, clientSeq, ack uint32, minute int) string {
	rest := ack - 1 - toyHash(peer, -1) - clientSeq // uint32 wraps around, as we want
	made := int(rest >> 24)
	code := (rest - toyHash(peer, made)) & low
	if (minute-made)&0xFF >= 2 || code >= 4 {
		return "refused"
	}
	return fmt.Sprint("accepted, segment size ", sizes[code])
}

func main() {
	const me = "client:5001"
	queue, dropped := map[string]bool{}, 0
	for _, peer := range []string{"fake1", "fake2", "fake3", "fake4", "fake5", me} {
		if len(queue) < 3 {
			queue[peer] = true // stays here, because no ACK comes
		} else {
			dropped++
		}
	}
	fmt.Printf("queue: %d stored, %d dropped\n", len(queue), dropped)
	fmt.Println("queue: real client", map[bool]string{true: "stored", false: "dropped"}[queue[me]])
	ack := makeCookie(me, 9000, 1400, 7) + 1
	fmt.Println("cookie: real client", check(me, 9000, ack, 7))
	fmt.Println("cookie: one minute later", check(me, 9000, ack, 8))
	fmt.Println("cookie: three minutes later", check(me, 9000, ack, 10))
	fmt.Println("cookie: other address", check("fake1", 9000, ack, 7))
	fmt.Println("cookie: guessed number", check(me, 9000, ack+100, 7))
}
```

```js
const LOW = 0xffffff;
const MSS = [536, 1300, 1440, 1460];         // each extra size is one more good number to guess

function toyHash(peer, count) {              // NOT safe for real use
  let h = 2166136261;
  for (const byte of Buffer.from(`secret|${peer}|${count}`)) {
    h = Math.imul(h ^ byte, 16777619);       // imul multiplies as 32-bit numbers
  }
  return h >>> 0;                            // >>> 0 makes the result unsigned
}

function makeCookie(peer, clientSeq, mss, minute) {
  const code = MSS.findLastIndex(size => size <= mss);
  const low = (toyHash(peer, minute) + code) & LOW;
  // count -1 gives hash A, without the minute. It hides the minute counter
  return (toyHash(peer, -1) + clientSeq + minute * 2 ** 24 + low) >>> 0;
}

function check(peer, clientSeq, ack, minute) {
  const rest = (ack - 1 - toyHash(peer, -1) - clientSeq) >>> 0;
  const made = rest >>> 24;
  const code = (rest - toyHash(peer, made)) & LOW;
  if (((minute - made) & 0xff) >= 2 || code >= MSS.length) return 'refused';
  return `accepted, segment size ${MSS[code]}`;
}

const me = 'client:5001', queue = [];
let dropped = 0;
for (const peer of ['fake1', 'fake2', 'fake3', 'fake4', 'fake5', me]) {
  if (queue.length < 3) queue.push(peer);    // stays here, because no ACK comes
  else dropped++;
}
console.log(`queue: ${queue.length} stored, ${dropped} dropped`);
console.log('queue: real client', queue.includes(me) ? 'stored' : 'dropped');

const ack = makeCookie(me, 9000, 1400, 7) + 1;
console.log('cookie: real client', check(me, 9000, ack, 7));
console.log('cookie: one minute later', check(me, 9000, ack, 8));
console.log('cookie: three minutes later', check(me, 9000, ack, 10));
console.log('cookie: other address', check('fake1', 9000, ack, 7));
console.log('cookie: guessed number', check(me, 9000, ack + 100, 7));
```

```output
queue: 3 stored, 3 dropped
queue: real client dropped
cookie: real client accepted, segment size 1300
cookie: one minute later accepted, segment size 1300
cookie: three minutes later refused
cookie: other address refused
cookie: guessed number refused
```

The client offered 1,400 bytes and gets 1,300, because Linux knows only four sizes here. Each further size would be one more number that a guess can hit. The smaller segments are a real cost.

**What differs between the languages.** Sequence numbers are 32 bits and wrap around. `uint32_t` in C++ and `uint32` in Go do this alone. Java wraps too, but its `int` is signed, so use `>>>` to get the top bits. Python numbers grow without limit and need a mask. JavaScript needs `Math.imul`, because a normal multiplication loses the low bits of large results.

## What goes wrong
| Symptom | Real cause | What to do |
|---|---|---|
| Many `SYN-RECV`, few `ESTAB` | SYN flood, or your SYN-ACKs are lost on the way back | Cookies on, then check the return path |
| Few `SYN-RECV`, the **accept** queue is full | The program is too slow | Repair the program. Cookies do not help |
| The kernel log says "possible SYN flooding", but the users are real | A small backlog and a burst | Raise the backlog and `somaxconn` |
| Cookies are on, and still nobody gets through | The network link itself is full | Filter before your network, at a provider |

- **Cookies are switched off "for speed".** With `net.ipv4.tcp_syncookies=1`, the usual value, Linux uses them only when the queue is full. In normal times they cost nothing.
- **Blocking the source addresses.** They are false and change with each packet. You may block real users. [[rate-limiting]] by address fails for the same reason.

## One level deeper
**Linux loses its patience earlier.** When more than half of the queue is full and most records are old, it lowers the number of resent SYN-ACKs step by step, from 5 to as few as 2. A record then stays for only 1 + 2 + 4 = 7 seconds. The attacker now needs 4,096 / 7, about 590 SYNs per second, or 0.4 Mbit/s. That is still very little, so a shorter wait alone is no cure.

**What a cookie cannot remember.** A SYN also offers options: window scaling, selective acknowledgements (SACK) and more. There is no space for them. Without window scaling, at most 65,535 bytes can be on the way at once. With a round trip of 80 ms that is about 0.8 MB per second, on any line. Linux saves the most important options in the low 6 bits of the **timestamp** that it sends. The client returns the timestamp in its ACK. If the client does not use timestamps, the options are lost.

**A lost ACK becomes a silent problem.** Normally the server sends its SYN-ACK again when no ACK comes. With cookies it remembers nothing, so it cannot. If the client speaks first, its data packet carries the cookie again and repairs everything. If the **server** speaks first, as in MySQL or SMTP, the client believes that it is connected and waits for a greeting that never comes.

**Cookies move the cost, they do not remove it.** Each SYN now costs a hash and an answer. At 10 Gbit/s, about 15 million small packets arrive each second. Large sites therefore drop attack packets before the normal network code, for example with XDP programs on the network card's receive path, and spread the traffic over many places with [[anycast-cdn|anycast]].

The idea is larger than TCP: **do not store anything for a stranger until he has proved his address.** QUIC does the same with its Retry token, and DNS has cookies too.

## Check yourself
? Which resource does a SYN flood use up?
! The places for half-open connections in the SYN queue. It needs neither much bandwidth nor much CPU.

? Why can an attacker with a false address not finish the handshake when cookies are used?
! The SYN-ACK with the cookie goes to the false address. The attacker does not see it and would have to guess a 32-bit number. The hash uses a secret, so he cannot calculate it either.

? Why does the cookie contain the time?
! So that it expires. Without it, an attacker could collect valid cookies from his own real address and use them much later, all at once.

? During an attack, downloads by real users far away become slow, although they connect without trouble. Why?
! Their connections were made with cookies. If the client sends no timestamps, window scaling is lost and at most 64 KB can be on the way. With a long round trip, this limits the speed.
