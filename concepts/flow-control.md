short: The receiver tells the sender how many more bytes it can store. The sender never sends more, so a fast machine cannot flood a slow program.
lessons: tcp-udp/6, tcp-udp/2, tcp-udp/18, http-https/22
---
## In plain words
A kitchen passes plates to a waiter through a small shelf with room for eight plates. The cook looks at the free places before cooking more. If the waiter is slow, the shelf fills up and the cook pauses. When the waiter takes plates away, the cook continues.

**Flow control** is this rule in TCP. The shelf is the receive buffer in the kernel. With every ACK, the receiver sends the number of free bytes, called the **receive window**. The sender may have at most this many unconfirmed bytes on the way. The allowed range moves forward through the stream, so it is called a **sliding window**.

## Why it exists
A server can send 1 GB per second. A phone that decodes video may read 1 MB per second. The kernel of the phone stores what the program has not read yet.

Without a limit there are two bad results. If the kernel stores everything, one connection can use all memory. If it drops what does not fit, the sender transmits the same bytes again and again, and the network is busy with useless copies.

The oldest solution is "stop and wait": send one segment, then wait for its ACK. With 1,460 bytes and a round trip of 40 ms this gives about 36 KB per second on any link. A window keeps the protection and allows many segments on the way at once.

## How it works
Each side of a connection has its own receive buffer, so there is one window per direction.

```graph
node Sender 0 0
node Send buffer 1 0 queue
node Receive buffer 2 0 queue
node Reader 3 0
Sender -> Send buffer: send()
Send buffer -> Receive buffer: data
Receive buffer --> Send buffer: ACK + window
Receive buffer -> Reader: recv()
```

1. Data arrives in the receive buffer. The kernel confirms it (see [[tcp-segment|sequence numbers]]).
2. The ACK carries the free space: roughly buffer size minus bytes that the program has not read.
3. The sender may send up to `ACK number + window`. This limit is the right edge.
4. When the program reads, space becomes free, and the right edge moves forward.
5. If the program does not read, the window falls to zero and the sender stops.
6. Now the send buffer fills as well. In the end `send()` blocks the sending program.

A slow reader therefore slows down the program at the far end, without any code for it. This is [[backpressure|backpressure]] across a network.

### What happens at zero
When the program reads again, the receiver sends a **window update**. This is an empty ACK, which TCP never repeats. If it is lost, the receiver waits for data and the sender waits for permission, forever. So the sender starts the **persist timer** and sends small **window probes**. Each probe forces an answer with the present window. The pause between probes grows while the window stays closed.

## Worked example
A server sends a 100 MB file at 100 MB per second. The client writes it to a slow disk at 20 MB per second. Its receive buffer has 4 MB. The round trip is very short.

| Time | Sent | Read by the program | In the buffer | Window |
|---|---|---|---|---|
| 0 ms | 0 MB | 0 MB | 0 MB | 4 MB |
| 25 ms | 2.5 MB | 0.5 MB | 2 MB | 2 MB |
| 50 ms | 5 MB | 1 MB | 4 MB | 0 |
| 1,050 ms | 25 MB | 21 MB | 4 MB | 0 or very small |

The buffer grows by 80 MB per second, so 4 MB are full after 50 ms. From then on the sender can send only what the program reads: 20 MB per second. The transfer ends on the disk after `100 / 20 = 5` seconds. A buffer of 40 MB would only be full later, after 500 ms.

Now a different limit. The program is fast, but the round trip is 80 ms and the window is 256 KB. The sender transmits 256 KB, then waits for the first ACK. The speed is `262,144 bytes x 8 / 0.08 s`, about **26 Mbit/s**, also on a 10 Gbit/s line. Here a larger window does help. To fill 1 Gbit/s you need `1,000,000,000 x 0.08 / 8 = 10 MB`. See [[latency-bandwidth|bandwidth and delay]].

## In code
A simulation with whole kilobytes and time steps. The sender has 20 KB and can send 4 KB per step. The receive buffer holds 8 KB. The program reads 1 KB per step at first, and 4 KB per step from step 6. The receiver reports free space below 2 KB as zero, so that the sender does not send tiny pieces.

```python
TOTAL, BUFFER, LINK, SEGMENT = 20, 8, 4, 2     # KB; LINK is per step

sent = buffered = step = 0
window = BUFFER
while sent < TOTAL or buffered > 0:
    step += 1
    data = min(LINK, window, TOTAL - sent)     # never more than the window
    sent += data
    buffered += data
    assert buffered <= BUFFER                  # the promise of flow control
    read = min(buffered, 1 if step < 6 else 4) # the program is slow, then fast
    buffered -= read
    free = BUFFER - buffered
    window = free if free >= SEGMENT else 0    # do not offer tiny pieces
    note = "  sender must wait" if window == 0 and sent < TOTAL else ""
    print(f"step {step}: sent {data}, read {read}, buffered {buffered}, window {window}{note}")
print(f"{sent} KB delivered, nothing dropped")
```

```java
public class Main {
    static final int TOTAL = 20, BUFFER = 8, LINK = 4, SEGMENT = 2; // KB; LINK is per step

    public static void main(String[] args) {
        int sent = 0, buffered = 0, step = 0, window = BUFFER;
        while (sent < TOTAL || buffered > 0) {
            step++;
            int data = Math.min(LINK, Math.min(window, TOTAL - sent)); // never above the window
            sent += data;
            buffered += data;
            if (buffered > BUFFER) throw new IllegalStateException("overflow"); // the promise
            int read = Math.min(buffered, step < 6 ? 1 : 4); // the program is slow, then fast
            buffered -= read;
            int free = BUFFER - buffered;
            window = free >= SEGMENT ? free : 0; // do not offer tiny pieces
            String note = window == 0 && sent < TOTAL ? "  sender must wait" : "";
            System.out.printf("step %d: sent %d, read %d, buffered %d, window %d%s%n",
                    step, data, read, buffered, window, note);
        }
        System.out.println(sent + " KB delivered, nothing dropped");
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <stdexcept>

constexpr int TOTAL = 20, BUFFER = 8, LINK = 4, SEGMENT = 2;  // KB; LINK is per step

int main() {
    int sent = 0, buffered = 0, step = 0, window = BUFFER;
    while (sent < TOTAL || buffered > 0) {
        step++;
        const int data = std::min({LINK, window, TOTAL - sent});  // never more than the window
        sent += data;
        buffered += data;
        if (buffered > BUFFER) throw std::logic_error("overflow");  // the promise
        const int read = std::min(buffered, step < 6 ? 1 : 4);  // the program is slow, then fast
        buffered -= read;
        const int free = BUFFER - buffered;
        window = free >= SEGMENT ? free : 0;  // do not offer tiny pieces
        std::cout << "step " << step << ": sent " << data << ", read " << read << ", buffered "
                  << buffered << ", window " << window
                  << (window == 0 && sent < TOTAL ? "  sender must wait" : "") << "\n";
    }
    std::cout << sent << " KB delivered, nothing dropped\n";
}
```

```go
package main

import "fmt"

const total, buffer, link, segment = 20, 8, 4, 2 // KB; link is per step

func main() {
	sent, buffered, window := 0, 0, buffer
	for step := 1; sent < total || buffered > 0; step++ {
		data := min(link, window, total-sent) // never more than the window
		sent += data
		buffered += data
		if buffered > buffer {
			panic("overflow") // the promise of flow control
		}
		speed := 1 // the program is slow, then fast
		if step >= 6 {
			speed = 4
		}
		read := min(buffered, speed)
		buffered -= read
		window = buffer - buffered
		if window < segment {
			window = 0 // do not offer tiny pieces
		}
		note := ""
		if window == 0 && sent < total {
			note = "  sender must wait"
		}
		fmt.Printf("step %d: sent %d, read %d, buffered %d, window %d%s\n",
			step, data, read, buffered, window, note)
	}
	fmt.Println(sent, "KB delivered, nothing dropped")
}
```

```js
const TOTAL = 20, BUFFER = 8, LINK = 4, SEGMENT = 2; // KB; LINK is per step

let sent = 0, buffered = 0, step = 0, window = BUFFER;
while (sent < TOTAL || buffered > 0) {
  step++;
  const data = Math.min(LINK, window, TOTAL - sent); // never more than the window
  sent += data;
  buffered += data;
  if (buffered > BUFFER) throw new Error('overflow'); // the promise of flow control
  const read = Math.min(buffered, step < 6 ? 1 : 4); // the program is slow, then fast
  buffered -= read;
  const free = BUFFER - buffered;
  window = free >= SEGMENT ? free : 0;               // do not offer tiny pieces
  const note = window === 0 && sent < TOTAL ? '  sender must wait' : '';
  console.log(`step ${step}: sent ${data}, read ${read}, buffered ${buffered}, ` +
    `window ${window}${note}`);
}
console.log(`${sent} KB delivered, nothing dropped`);
```

```output
step 1: sent 4, read 1, buffered 3, window 5
step 2: sent 4, read 1, buffered 6, window 2
step 3: sent 2, read 1, buffered 7, window 0  sender must wait
step 4: sent 0, read 1, buffered 6, window 2
step 5: sent 2, read 1, buffered 7, window 0  sender must wait
step 6: sent 0, read 4, buffered 3, window 5
step 7: sent 4, read 4, buffered 3, window 5
step 8: sent 4, read 4, buffered 3, window 5
step 9: sent 0, read 3, buffered 0, window 8
20 KB delivered, nothing dropped
```

**What differs between the languages.** A full send buffer looks different in each one. `sendall()` in Python, `OutputStream.write()` in Java and `send()` in C++ stop the thread. `conn.Write()` in Go stops only the goroutine. Node never stops: `socket.write()` returns `false` and keeps the data in the memory of your process. You must wait for the `drain` event, or use `pipeline()`.

## What goes wrong
- **The reader does slow work between two reads.** It calls a database for each message, the buffer fills, and the sender stops. Read in one place and work in another, with a queue of limited size.
- **The sender ignores the signal.** A Node server writes to 5,000 slow clients and never checks the result of `write()`. The data collects in the process until the memory is full. Respect `drain`, or close clients that are too slow.
- **A fixed buffer "for speed".** Setting `SO_RCVBUF` on Linux turns off the automatic growth for this socket. The fixed value is often smaller than the size that the kernel would reach.
- **Two programs wait for each other.** Both sides send a lot and read nothing. Both buffers fill in both directions, and both block in `send()`. One side must read while it writes.

| What you see on the sender | Where the limit is |
|---|---|
| Window near zero, `rwnd_limited` in `ss -ti` | The receiving program is slow, or its buffer is small |
| `cwnd` (the congestion window) small, retransmissions grow | The network path |
| Send queue empty | The sending program itself |

## One level deeper
**Window scale.** The window field has only 16 bits. RFC 7323 adds a shift of 0 to 14 bits. A field value of 512 with a scale of 7 means `512 x 128 = 65,536` bytes. The largest window is about 1 GB. The factor is sent only in the SYN packets. A capture that starts later shows wrong sizes. If a middlebox removes the option, the window stays at 65,535 bytes, which gives about 5 Mbit/s at 100 ms.

**Linux grows the buffer itself.** The setting `tcp_rmem` has three values: 4 KB minimum, 131,072 bytes at the start, and a maximum that depends on memory and kernel version. The kernel measures how fast the program reads, and makes the buffer larger if that helps. The window is smaller than the buffer, because the kernel also counts its own packet structures. With the start value, the first window is about 64 KB.

**Silly window syndrome.** Suppose the program reads 1 byte at a time, and each time the receiver offers 1 byte. Then every byte travels with 40 bytes of headers. So the receiver waits until it can offer a full segment or half of its buffer. [[nagle-delayed-ack|Nagle's algorithm]] does the same for the sender.

**There are two windows.** The receive window protects the receiver. The window of [[congestion-control|congestion control]] protects the network. The sender uses the **smaller** one.

**HTTP/2 repeats the idea.** Many streams share one TCP connection, so TCP alone cannot stop a single stream. HTTP/2 therefore has its own window of 65,535 bytes at the start, for each stream and for the whole connection.

## Check yourself
? Why does the sender need window probes?
! The message that opens a closed window is an empty ACK, and nobody repeats it if it is lost. Without probes both sides would wait forever.

? The receive buffer is made ten times larger, but a download to a slow disk is not faster. Why?
! The disk is the slowest part. A larger buffer fills later, and then the sender is again limited to the speed of the disk. A buffer helps against a long round trip or a short pause, not against a reader that is always too slow.

? A chat server in Node uses more and more memory in the evening. The number of clients is stable. What do you suspect?
! Some clients read slowly, for example on weak mobile networks. Their receive windows are closed, and `socket.write()` stores the messages in the process. Check `socket.writableLength`, and drop old messages or close clients above a limit.
