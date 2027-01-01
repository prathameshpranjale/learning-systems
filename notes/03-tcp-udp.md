# TCP and UDP
> Handshake, reliability, flow and congestion control, connection states and production problems.
@@lesson TCP or UDP?
A contract that you send must arrive complete and in order. That is a job for **TCP**. In a voice call, a sound that arrives half a second late is useless. That is a job for **UDP**. Both carry data between two programs, but they promise different things:

| | TCP | UDP |
|---|---|---|
| Connection | Yes, handshake first | No |
| Delivery | Retransmits lost data | Best effort |
| Order | In order | None guaranteed |
| Data model | **Byte stream** | Separate messages |
| Flow and congestion control | Built in | None, up to the app |
| Header | 20 to 60 bytes | 8 bytes |
| Used by | HTTP/1.1, HTTP/2, SSH, databases | DNS, voice, games, QUIC (HTTP/3) |

UDP is chosen when **late data is useless** (live voice), when the exchange is a tiny question and answer (DNS), or when an app builds its own reliability (QUIC).

## TCP is a stream, not messages
Two `send()` calls of 100 bytes may arrive as one `recv()` of 200 bytes, or as 50 and 150. The application must mark message boundaries, usually with a length prefix or a delimiter. HTTP/1.1 uses `Content-Length` or chunked encoding for this reason.

```cells
Sender calls send(): A 100 bytes, B 100 bytes
Reader may get: *A + B together (200)
Or: first half of A (50), *rest of A + B (150)
```

## What identifies a connection?
The tuple of **source IP, source port, destination IP, destination port** (plus protocol). So one server port 443 can serve huge numbers of clients. The "65,535 limit" applies to one client IP talking to one server IP and port.

```graph
node 10.0.0.5:51000 0 0 user
node 10.0.0.5:51001 0 1 user
node 10.0.0.6:51000 0 2 user
node Server:443 1.5 1
10.0.0.5:51000 -> Server:443: connection 1
10.0.0.5:51001 -> Server:443: connection 2
10.0.0.6:51000 -> Server:443: connection 3
```

Connections 1 and 2 come from one machine and differ only in the source port. Connections 1 and 3 use the same source port and differ in the IP address. All three are separate.

```real
Where: A video interview app uses both. Your camera and microphone travel as UDP datagrams, because a picture that is half a second old is useless. The chat box, the shared file and the login use TCP, because every byte must arrive.
Problem: In some offices the call never starts, although the chat works. The company firewall allows only TCP port 443 and drops all other traffic, so the UDP packets disappear without any error message.
Fix: Try UDP first, and move to a relay over TCP or TLS on port 443 after a few seconds without a reply. Quality is lower, because lost packets are now resent, but the user has a call. Record which path each call used.
Story: Discord wrote in 2018 that it served more than 2.6 million concurrent voice users, with more than 220 Gbit/s of outgoing traffic. Its clients send no audio during silence, because even in a very large channel only a few people speak at once. | https://discord.com/blog/how-discord-handles-two-and-half-million-concurrent-voice-users-using-webrtc
```

@@lesson Opening and closing a connection
## Three-way handshake
Before data can flow, both sides open a connection. **SYN** means "I want to connect", and **ACK** means "I have received this". TCP numbers every byte, and each side chooses its own starting number, here `x` and `y`. An ACK names the next number that is expected:

```seq
Client -> Server: SYN, seq=x
Server --> Client: SYN-ACK, seq=y, ack=x+1
Client -> Server: ACK, ack=y+1
note: Connection established, data can flow
```

**Why three messages?** Both sides must send a starting sequence number and have it confirmed. It also stops an old duplicate SYN from creating a connection the client does not want.

The handshake costs **one round trip** before the client can send data. At 150 ms across an ocean this matters, which is why connections are reused.

## Closing
**FIN** means "I have no more data to send":

```seq
Client -> Server: FIN
Server --> Client: ACK
note: Server may still send remaining data
Server -> Client: FIN
Client --> Server: ACK
note: Client waits in TIME_WAIT
```

Each direction closes separately. A **RST** is an abrupt end: no waiting, and unsent data is dropped.

## States that appear in incidents
| State | Who has it | Meaning |
|---|---|---|
| TIME_WAIT | Side that closed first | Waits so late packets are not mixed into a new connection. Normal. |
| CLOSE_WAIT | Side that received FIN | **Your app has not called close().** Growing numbers mean a leak. |
| SYN_SENT | Client | No answer yet, often a firewall drop |
| SYN_RECV | Server | Handshake half done; many may mean a SYN flood |

> Many TIME_WAIT: use connection pooling. Many CLOSE_WAIT: fix a bug in your code. This pair is a favourite interview question.

```real
Where: A food app at 8 pm calls a maps service for each delivery estimate. Every call opens a new TCP connection, uses it once and closes it. With a round trip of 40 ms, the handshake alone adds 40 ms to each estimate, and TLS adds more.
Problem: During a deployment some users see "connection reset", although the new version is fine. The old process exits at once, and the kernel ends its open connections while requests are still running.
Fix: On the stop signal, stop accepting, finish the running requests, close idle connections, and then exit. Give this a limit, for example 30 seconds. Tell the load balancer first, so that it sends no new work.
Problem: The connection count of one small service grows until new clients are refused. `ss` shows thousands of sockets in CLOSE_WAIT. The numbers only go up, and a restart helps for one day.
Fix: Find the code path that does not call `close()`, usually an early return or an error branch. Close in a `finally` block and add an alert on open file descriptors, because each socket uses one.
```

@@lesson Reliability, flow control and congestion control
## Reliability
- Every byte has a **sequence number**. The receiver returns the number of the next byte it expects. For example, `ack=1001` means "I have everything up to byte 1000".
- If no ACK arrives before the **retransmission timeout**, the data is sent again.
- **Fast retransmit**: if a part is missing and later data arrives, the receiver repeats its last ACK. Three such **duplicate ACKs** signal a loss without waiting for the timer.
- **SACK** lets the receiver say exactly which ranges arrived.

## Flow control protects the receiver
The receiver advertises a **window**: how much buffer it has free. If the application reads slowly the window shrinks, possibly to zero, and the sender pauses.

## Congestion control protects the network
Nobody tells the sender how busy the path is, so it must find out by trying. It keeps a **congestion window (cwnd)**, the amount of data that may be on the way without an ACK.

1. **Slow start**: begin small (commonly 10 segments, which are TCP packets, about 14 KB) and double each round trip: 10, 20, 40, 80.
2. **Congestion avoidance**: past a threshold, grow gently.
3. **On loss**: reduce the window. After a timeout, start again from very small.

The amount in flight is limited by the **smaller** of the two windows. Linux uses CUBIC by default. **BBR** estimates bandwidth and round-trip time instead of treating loss as the main signal. The lesson "CUBIC and BBR from the inside" calculates both.

The two controls protect two different places:

```graph
node Sender 0 0
node Router queue 1 1 queue
node Receive buffer 2 0 queue
node App 3 0
Sender -> Router queue: limited by cwnd
Router queue -> Receive buffer
Receive buffer --> Sender: advertised window
Receive buffer -> App: recv()
```

A full receive buffer means that the **application** is slow. A full router queue means that the **path** is busy. The receiver tells the sender about the first. The sender must guess the second, from loss or from growing delay.

```viz cwnd
```


## Why this matters to you
- Throughput is at most **window / round-trip time**, because the sender must then wait for an ACK. A 64 KB window over 100 ms gives 640 KB/s, about 5 Mbit/s, however fast the link is.
- A new connection is slow at first, so reusing warm connections helps twice.
- Keeping the first critical response under about 14 KB lets it arrive in the first round trip of data.

```real
Where: A film app downloads an episode over hotel Wi-Fi. The receive window protects the slow tablet, and the congestion window protects the crowded Wi-Fi. The app only sees the result, which is a download speed that goes up and down.
Problem: On mobile networks the speed drops sharply again and again, although the line is not full. Some packets are lost because of the radio signal, but a loss-based sender believes that each loss is congestion and slows down.
Fix: Test another congestion control algorithm on the **sending** server, for example BBR against CUBIC, with a random half of the users. Compare real numbers such as stalls per hour and speed of the slowest 10%, by country.
Story: In 2018 Spotify sent the audio of a random group of users with BBR instead of CUBIC. Stutter fell by 6 to 10%, and bandwidth for the slower downloads rose by 10 to 15%. The gain was largest in the Asia-Pacific region. | https://engineering.atspotify.com/2018/08/smoother-streaming-with-bbr
```

@@lesson TCP problems in production
## Head-of-line blocking
TCP delivers bytes in order. If one packet is lost, everything behind it waits. HTTP/2 suffers from this, because it sends many requests over one TCP connection, each as its own **stream**. A lost packet of one stream stops all the others too. **QUIC** fixes this with independent streams over UDP.

## Nagle and delayed ACK
**Nagle's algorithm** holds small writes until earlier data is acknowledged. **Delayed ACK** makes the receiver wait before acknowledging. Together they can add around 40 ms to small request and reply traffic. Latency-sensitive apps set `TCP_NODELAY`.

Example: the client writes a small header, then a small body, in two calls. A packet needs 10 ms for one way, and the server delays its ACK by 40 ms:

```timeline
unit ms
Client: 0-60! holds the body back; 60-70 body travels
Server: 0-10 header travels; 10-50! delays the ACK; 50-60 ACK travels; 70-80 can answer
step 0 The header leaves at once. The body is ready too, but Nagle keeps it until the header is confirmed.
step 10 The header arrives. The server cannot answer without the body, and it waits before it sends an ACK.
step 50 The ACK timer ends after 40 ms. In all this time the network was idle.
step 60 The ACK reaches the client. Only now Nagle lets the body go.
step 70 The server has the whole request. Without the two waits it would have been complete after about 10 ms.
```

Both sides wait for each other, although the network is idle. The body is 60 ms late: 40 ms for the delayed ACK, and 20 ms for the round trip that Nagle waits for. `TCP_NODELAY` turns Nagle off. Writing header and body in **one** call also avoids the wait.

## Keepalive and idle timeouts
Firewalls and load balancers silently drop idle connections. A connection pool, which keeps open connections for the next request, may then hand out a dead one, and the first request fails. Fixes:

- Make the pool's idle timeout **shorter** than the load balancer's.
- Make the backend's keep-alive timeout **longer** than the load balancer's, or the balancer may reuse a connection the backend is closing (seen as random 502s).
- Enable TCP keepalive or validate connections before use.

The second fix is worth drawing. Here the backend closes first:

```seq
Balancer -> Backend: request 1
Backend --> Balancer: response 1
note: The connection is idle until the backend timeout
Backend -> Balancer: FIN
Balancer -> Backend: request 2, sent before the FIN arrives
Backend --> Balancer: RST
note: The balancer returns 502 to its client
```

The two messages cross on the wire, so the error is rare and looks random. If the balancer always closes first, this race cannot happen.

## Timeouts
Always set both:

- **Connect timeout**: short, for example 1 second inside a data centre.
- **Read timeout**: based on the expected response time, for example a little above p99, the time in which 99 of 100 requests are finished.

With no timeout, one slow dependency can hold every thread and take down the caller.

## Ephemeral port exhaustion
Each outgoing connection to the same destination needs its own local port, a temporary number called an **ephemeral port**. Linux offers about 28,000 by default, and TIME_WAIT holds each for 60 seconds after the close. 28,000 / 60 allows only about 470 new connections per second to one destination. Pooling solves it, because it reuses connections.

## The accept backlog
Completed handshakes wait in a queue until the app calls `accept()`. If the app is too slow the queue overflows and clients see timeouts:

```graph
node Clients 0 0 users
node SYN queue 1 0 queue
node Accept queue 1 1 queue
node App 0 1 server
Clients -> SYN queue
SYN queue -> Accept queue
Accept queue -> App
step Client A sends a SYN. The kernel notes it in the SYN queue, because the handshake is not finished yet. | Clients -> SYN queue: SYN of A | SYN queue: A
step The final ACK of A arrives. The connection is complete and moves to the accept queue. | SYN queue -> Accept queue: A | SYN queue: - | Accept queue: A
step The app calls accept() and gets A. The queue is empty again. | Accept queue -> App: A | Accept queue: - | App: A
step The work for A takes long. B, C and D finish their handshakes and wait. In this example, the queue is now full. | App: !A, slow work | Accept queue: !B, !C, !D
step E sends a SYN. There is no place for it, so the kernel drops it and sends no error. | Clients -x SYN queue: SYN of E
step The app is ready and accepts B. One place is free now, but E does not know that. | Accept queue -> App: B | App: B | Accept queue: C, D
step E's timer ends after about one second, and it tries again. Now it works, but the user saw a long delay. | Clients -> SYN queue: SYN of E again | SYN queue: E
```

Check with `ss -ltn`: for listening sockets, `Recv-Q` is the current queue and `Send-Q` is the limit. The limit is the smaller of the number passed to `listen()` and the kernel setting `net.core.somaxconn`. Raising it helps with a short burst. It does not help if the app is always too slow.

```real
Where: A hospital booking page keeps ten open connections to its database. At night nobody books, so the connections are silent for hours. A firewall between the two forgets silent connections after some minutes and tells nobody.
Problem: The first patient in the morning waits 30 seconds and then sees an error. The second try works. The pool gave out a connection that looked open but was dead in the middle.
Fix: Find the shortest idle timeout on the path. Close idle pool connections before that time, or send TCP keepalive probes earlier than that. Set a read timeout, so that a dead connection fails in seconds.
Story: AWS changed the default idle timeout for tracked TCP connections on its newer Nitro V6 instances from 5 days to 350 seconds. Its 2026 article warns that database pools may see unexpected drops after a move, and suggests starting keepalive probes at 240 seconds or less. | https://aws.amazon.com/blogs/networking-and-content-delivery/best-practices-for-tcp-connection-management-on-ec2/
```
@@lesson Inside a segment and a datagram
Interviewers often ask what is inside a TCP segment. You do not need every bit, but you should know what each field is **for**.

## The TCP header
Each row of this picture is 32 bits, which is 4 bytes. Five rows make the fixed 20 bytes.

```fields
Source port:16, Destination port:16
Sequence number:32
Acknowledgement number:32
Offset:4, Unused:4, Flags:8, Window:16
Checksum:16, Urgent pointer:16
Options (0 to 40 bytes):32
```

| Field | Size | Job |
|---|---|---|
| Source and destination port | 16 bits each | Find the right socket on each machine |
| Sequence number | 32 bits | Position of the first data byte in this segment |
| Acknowledgement number | 32 bits | The next byte the sender of this segment expects |
| Data offset | 4 bits | Length of the header, because options vary |
| Flags | 8 bits | SYN, ACK, FIN and others, see below |
| Window | 16 bits | Free receive buffer, for flow control |
| Checksum | 16 bits | Detects damaged headers or data |
| Urgent pointer | 16 bits | Rarely used today |
| Options | 0 to 40 bytes | MSS, window scale, SACK, timestamps |

The fixed part is 20 bytes. With options the header can reach 60 bytes.

## The flags
| Flag | Meaning | Shown by tcpdump as |
|---|---|---|
| SYN | Start, and here is my first sequence number | `S` |
| ACK | The acknowledgement number is valid | `.` |
| FIN | I have no more data to send | `F` |
| RST | Abort this connection now | `R` |
| PSH | Pass this data to the application soon | `P` |
| URG | Urgent pointer is valid (rare) | `U` |
| ECE, CWR | A router marked congestion without dropping | `E`, `W` |

Almost every segment after the first SYN has the ACK flag set. So `[S.]` in a capture means SYN plus ACK.

## The UDP header
UDP has four fields of 16 bits: source port, destination port, length and checksum. That is the whole 8 bytes.

```fields
Source port:16, Destination port:16
Length:16, Checksum:16
```

There is no sequence number, so UDP cannot detect loss or reordering for you. The checksum is optional over IPv4 and normally required over IPv6.

## How data is wrapped
```flow
HTTP message > TCP segment (ports) > IP packet (addresses) > Ethernet frame (MAC)
```

Each layer adds its own header. The receiver removes them in the opposite order.

## MTU and MSS
**MTU** is the largest IP packet a link carries, commonly 1500 bytes on Ethernet. **MSS** is the largest amount of TCP *data* in one segment.

- MSS over IPv4: 1500 - 20 (IP) - 20 (TCP) = **1460 bytes**.
- MSS over IPv6: 1500 - 40 (IP) - 20 (TCP) = **1440 bytes**.
- TCP options take space from the data. With timestamps (12 bytes) an IPv4 segment carries 1448 bytes.

Example: a 10,000 byte response with an MSS of 1460 needs 10,000 / 1460 = 6.85, so **7 segments**. Six are full (8,760 bytes) and the last holds 1,240 bytes.

Each side announces its MSS in the SYN. TCP then cuts the stream to fit, so IP fragmentation is normally avoided. UDP does not do this. A large UDP datagram may be split by IP, and losing **one** fragment loses the whole datagram. This is why many UDP protocols keep messages near 1200 bytes.

## When big packets disappear
A VPN or tunnel adds headers and lowers the usable MTU. The router should reply with an ICMP message saying the packet is too big. If a firewall blocks ICMP, the sender never learns. The symptom is very typical:

- The handshake works, because those packets are small.
- Small requests work.
- Large responses or uploads hang.

This is called an **MTU black hole**. Fix it by allowing the ICMP messages, or by lowering the MSS on the tunnel (MSS clamping).

```seq
Sender -> Tunnel: 1500 bytes, do not fragment
note: The tunnel can carry only 1420 bytes
Tunnel --> Firewall: ICMP packet too big, use 1420
note: The firewall drops the ICMP message
Sender -> Tunnel: the same 1500 bytes again
note: Dropped again, and the transfer hangs
```

The value 1420 is only an example. It depends on the type of tunnel.

> Common mistake: saying the checksum makes TCP secure. It finds accidental damage only. An attacker can change the data and compute a new checksum. Security comes from TLS.

## Likely follow-ups
- *Where are the IP addresses?* In the IP header, not the TCP header.
- *Why does a port have a maximum of 65,535?* The field is 16 bits, and 2 to the power 16 is 65,536 values including 0.
- *How big can a UDP payload be?* 65,507 bytes over IPv4 (65,535 - 20 - 8), though such a datagram will be fragmented.

```real
Where: An employee opens the company wiki through a VPN from home. Every packet gets extra headers for the tunnel, so the largest useful packet is smaller than the normal 1500 bytes.
Problem: The login page opens, but a page with a large table stays white. Small packets pass, and full-size packets are dropped. The ICMP message that should tell the sender does not arrive.
Fix: Compare `ping -M do -s 1472` with a smaller size to prove it. Then allow the ICMP "too big" messages, and limit the MSS on the VPN gateway, so that both sides send smaller segments from the start.
Story: In 2015 a few Cloudflare visitors behind IP tunnels could not connect. Traffic was spread over many servers, and the ICMP messages about packet size reached a different server from the one with the connection. Cloudflare built a small daemon that sends these messages to all servers. | https://blog.cloudflare.com/path-mtu-discovery-in-practice/
```

@@lesson Socket programming and message framing
A **socket** is the object your program uses to talk to the network. The operating system does the handshake, ACKs and retransmissions. Your code only calls a few functions.

## The calls, in order
| Server | Client | What the kernel does |
|---|---|---|
| `socket()` | `socket()` | Creates the endpoint |
| `bind()` | | Reserves an address and port |
| `listen()` | | Starts accepting handshakes |
| | `connect()` | Sends SYN and waits for SYN-ACK |
| `accept()` | | Returns a **new** socket for this client |
| `recv()`, `send()` | `send()`, `recv()` | Copies bytes to or from kernel buffers |
| `close()` | `close()` | Sends FIN |

Two details that interviewers check:

- `accept()` returns a new socket for each client. The listening socket stays open for others. All of them share the same server port.
- The kernel completes the handshake **before** your code calls `accept()`.

A successful `send()` means only that the bytes are in the local kernel buffer. It does not mean the other application read them. If you need that proof, the other application must send a reply.

The same calls, seen on the wire:

```seq
note: Server has called socket, bind and listen
Client -> Server: SYN, caused by connect()
Server --> Client: SYN-ACK, sent by the kernel
Client -> Server: ACK, and connect() returns
note: accept() returns the new socket
Client -> Server: data, from send()
Server --> Client: ACK from the kernel, then a reply
Client -> Server: FIN, caused by close()
note: Server recv() returns 0 bytes, so it calls close()
```

## The framing bug
Beginners often write "one `recv()` is one message". It passes on a laptop, then fails in production when messages are joined or cut. The usual cure is a **length prefix**:

```flow
length = 3 (4 bytes) > one > length = 3 (4 bytes) > two
```

This Node.js program sends two framed messages, and cuts the bytes in the middle of the first one on purpose:

```js
const net = require('net');

function encode(text) {
  const body = Buffer.from(text, 'utf8');
  const head = Buffer.alloc(4);
  head.writeUInt32BE(body.length);      // 4-byte length, network byte order
  return Buffer.concat([head, body]);
}

function decoder(sock, onMessage) {
  let buf = Buffer.alloc(0);
  return chunk => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 4) {
      const len = buf.readUInt32BE(0);
      if (len > 1_000_000) { sock.destroy(); return; }   // too large: drop this client only
      if (buf.length < 4 + len) return;  // wait for more bytes
      onMessage(buf.subarray(4, 4 + len).toString('utf8'));
      buf = buf.subarray(4 + len);
    }
  };
}

const server = net.createServer(sock => {
  sock.on('data', decoder(sock, msg => sock.write(encode('echo ' + msg))));
  sock.on('end', () => sock.end());      // peer sent FIN, so close our side
  sock.on('error', err => console.log('socket error', err.code));
});

server.listen(5000, '127.0.0.1', () => {
  const c = net.connect(5000, '127.0.0.1');
  c.on('data', decoder(c, msg => {
    console.log('client got:', msg);
    if (msg === 'echo two') c.end();     // sends FIN
  }));
  c.on('close', () => server.close());
  const bytes = Buffer.concat([encode('one'), encode('two')]);
  c.write(bytes.subarray(0, 5));         // cut in the middle of a message
  setTimeout(() => c.write(bytes.subarray(5)), 50);
});
```

Output:

```text
client got: echo one
client got: echo two
```

Read the decoder slowly, because it is the part to remember. This is its buffer `buf` on the server:

```cells
After read 1: *0, *0, *0, *3, o
After read 2: *0, *0, *0, *3, o, n, e, *0, *0, *0, *3, t, w, o
"one" handed over: *0, *0, *0, *3, t, w, o
"two" handed over: empty
step Five bytes have arrived. The prefix says that 3 bytes must follow, but only 1 is here. So the decoder waits.
step The second read is added to the end. Now all 3 bytes of the first message are here, and more.
step The decoder hands over "one" and removes its 7 bytes. The next prefix is now at the front.
step The loop finds a second complete message and hands over "two". Without the loop it would stay in the buffer.
```

The highlighted bytes are length prefixes. In words, the decoder does this:

1. Add the new bytes to a buffer.
2. If fewer than 4 bytes are present, wait.
3. Read the length. If the whole body has not arrived, wait.
4. Hand over one complete message, remove it, and loop, because another may already be there.

The size check matters too. Without it, a bad client can announce a 4 GB message and make you store data until memory runs out. Close only that client's socket. In Node, an error thrown inside the `data` handler is not caught, so one bad client would stop the whole server.

## The same idea with UDP
UDP keeps message boundaries, so no framing is needed. But a reply may never come, so the client needs its own timer:

```js
const dgram = require('dgram');
const server = dgram.createSocket('udp4');
server.on('message', (msg, from) => {
  console.log(`server got "${msg}"`);
  server.send('pong', from.port, from.address);
});
server.bind(5001, '127.0.0.1', () => {
  const client = dgram.createSocket('udp4');
  const timer = setTimeout(() => { console.log('no reply'); client.close(); }, 1000);
  client.on('message', m => {
    clearTimeout(timer);
    console.log(`client got "${m}"`);
    client.close(); server.close();
  });
  client.send('ping', 5001, '127.0.0.1');
});
```

Output on one machine: `server got "ping"`, then `client got "pong"`. There is no `listen()`, `accept()` or handshake. The first packet already carries data.

## Serving many clients
| Model | Idea | Limit |
|---|---|---|
| One thread per connection | Simple blocking code | Memory and switching with very many clients |
| Event loop | One thread asks the kernel which sockets are ready (`epoll` on Linux) | CPU-heavy work blocks everyone |
| Event loop plus workers | Loop does the I/O, workers do the CPU work | More complex |

The lesson "I/O models: from the network card to your code, and epoll inside" in the concurrency topic explains how these models work in the kernel. "Socket options, and one careful client in Python, Java and C" in this topic shows the client side with deadlines.

> Common mistakes: ignoring a partial `send()`, setting no timeout, and forgetting `close()` on the error path. The last one creates the CLOSE_WAIT leak.

```real
Where: A card terminal in a shop talks to a payment gateway over one long TCP connection. Each message is a few hundred bytes with a length in front, so that the gateway knows where one payment ends and the next begins.
Problem: On a busy Saturday the gateway logs "invalid message", but every test in the office passes. Under load, two payments arrive in one read, or one payment is cut in two, and the code expected one message for each read.
Fix: Put the bytes in a buffer, read the length, and handle only complete messages. Test the parser by sending the same data one byte at a time and all at once. Refuse lengths above a clear maximum.
Problem: The server creates one thread for each connection. It works with 200 terminals and stops at some thousands, because it reaches a limit of the operating system.
Fix: Use an event loop with a few workers, and set an alert on the number of threads and open files long before the limit. The number of threads then stays the same when connections grow.
Story: On 25 November 2020 AWS added a little capacity to the front-end fleet of Kinesis. Each server kept a thread for every other server, so the addition pushed **all** of them over the operating system's thread limit, and requests could not be routed. | https://aws.amazon.com/message/11201/
```

@@lesson Tracing sequence numbers and the sliding window
Sequence numbers look hard until you follow one connection with small numbers.

## A complete trace
The client starts at 1000 and the server at 5000. Real starting numbers are hard to guess, so an outsider cannot easily inject data. The client sends 100 bytes and gets 500 bytes back.

```seq
Client -> Server: SYN seq=1000
Server --> Client: SYN-ACK seq=5000 ack=1001
Client -> Server: ACK seq=1001 ack=5001
Client -> Server: seq=1001, 100 bytes
Server --> Client: ACK ack=1101
Server -> Client: seq=5001, 500 bytes
Client --> Server: ACK ack=5501
Client -> Server: FIN seq=1101
Server --> Client: ACK ack=1102
Server -> Client: FIN seq=5501
Client --> Server: ACK ack=5502
```

Three rules explain every number:

1. ACK = the next byte I expect. After bytes 1001 to 1100, that is 1101.
2. SYN and FIN each use up **one** number, although they carry no data.
3. Each direction counts separately.

An ACK is **cumulative**: `ack=1101` confirms everything before 1101. If an ACK is lost, a later one covers it.

## Why a window is needed
If the sender waited for an ACK after every segment (stop and wait), it would send one segment per round trip. With 1460 bytes and a 100 ms round trip that is 14,600 bytes per second, on any link. A window lets many segments be in flight together.

## Sliding window, step by step
Receive buffer: 4,000 bytes. Segments: 1,000 bytes. First byte: 1. The sender may send up to **ack + window - 1**.

| Event | ACK | Window | May send up to | Sender does |
|---|---|---|---|---|
| Start | 1 | 4000 | 4000 | Sends 1 to 4000, then stops |
| App read the first 2,000 bytes | 2001 | 4000 | 6000 | Sends 4001 to 6000 |
| Next 2,000 arrive, app is busy | 4001 | 2000 | 6000 | Nothing new allowed |
| Next 2,000 arrive, app still busy | 6001 | 0 | 6000 | Stops, window is zero |
| App reads 3,000 bytes | 6001 | 3000 | 9000 | Sends 6001 to 9000 |

Each box below is one segment of 1,000 bytes. Highlighted boxes are the ones that the window allows at that moment.

```cells
ACK 1, window 4000: *1, *2, *3, *4, 5, 6, 7, 8, 9
ACK 2001, window 4000: 1, 2, *3, *4, *5, *6, 7, 8, 9
ACK 4001, window 2000: 1, 2, 3, 4, *5, *6, 7, 8, 9
ACK 6001, window 0: 1, 2, 3, 4, 5, 6, 7, 8, 9
ACK 6001, window 3000: 1, 2, 3, 4, 5, 6, *7, *8, *9
step The receiver has space for 4,000 bytes. The sender sends segments 1 to 4 and must stop.
step Segments 1 and 2 have arrived, and the app has read them. The window slides, so 5 and 6 may leave.
step Segments 3 and 4 arrive, but the app is busy. They fill half of the buffer. 5 and 6 are on the way, and nothing new may leave.
step Segments 5 and 6 arrive, and nobody has read 3 to 6. The buffer is full, so the window is 0 and the sender stops.
step The app reads 3,000 bytes. The receiver reports the free space, and segments 7 to 9 may leave.
```

The window slides right as data is acknowledged **and** read. At zero window the sender sends small **window probes** now and then. Without them, a lost window update would leave both sides waiting forever.

## One lost segment
Five segments of 1,000 bytes are sent. The second is lost.

```seq
Sender -> Receiver: seq=1
Sender -> Receiver: seq=1001 (lost)
Receiver --> Sender: ack=1001
Sender -> Receiver: seq=2001, 3001, 4001
Receiver --> Sender: ack=1001 three times + SACK
Sender -> Receiver: seq=1001 again
Receiver --> Sender: ack=5001
```

The three duplicate ACKs trigger fast retransmit. (Three duplicates is the classic rule. Newer stacks, including Linux, mostly decide by **time**: a segment is lost if one sent clearly later has already arrived. This is called RACK.) SACK said that 2001 to 5000 had arrived, so only one segment is sent again. The final ACK jumps to 5001 because the gap is filled.

The lesson "Loss recovery by hand: RTO, SACK, RACK and the tail probe" follows such a loss with real times and SACK blocks.

If the lost segment is the **last** one, no later data exists to cause duplicate ACKs. The sender may have to wait for the retransmission timeout (RTO). The RTO is computed from the measured round-trip time and its variation, and it **doubles** after each failed try. This is why a single loss can turn a 50 ms request into a 300 ms one. Modern stacks add a tail loss probe to reduce this wait.

## How large should the window be?
The **bandwidth-delay product** is the data needed to fill the path:

1 Gbit/s x 80 ms = 80,000,000 bits = **10 MB** in flight.

The window field has 16 bits, so it stops at 65,535 bytes. The **window scale** option, agreed in the SYN packets, multiplies it, up to about 1 GB. If a middlebox (a firewall or a similar device on the path) removes that option, long-distance transfers become very slow.

> Follow-up: *is the sender always allowed to fill the window?* No. It also obeys the congestion window and uses the smaller one.

```real
Where: A nightly backup goes from Mumbai to a data centre in the United States. The line is 1 Gbit/s and the round trip is about 220 ms, so more than 27 MB must be in flight to use the whole line.
Problem: The backup reaches only 100 Mbit/s and is not finished in the morning. Nobody else uses the line, and no packets are lost. The receive buffer has a maximum of a few megabytes, so the sender often stops and waits.
Fix: Read the window and `cwnd` with `ss -ti` during the copy. If there is no loss, raise the maximum of `tcp_rmem` on the receiver and `tcp_wmem` on the sender. Without access to the servers, copy in several parallel streams.
Story: In June 2019 Netflix published "SACK Panic". Specially made selective acknowledgements could cause an integer overflow in the Linux kernel and crash the machine over the network. Until systems were patched, one workaround was to turn SACK off. | https://github.com/Netflix/security-bulletins/blob/master/advisories/third-party/2019-001.md
```

@@lesson The full TCP state machine
A connection has 11 states. Learn them as two paths, not as a list.

## The side that opens and closes first
```flow
CLOSED > SYN_SENT > ESTABLISHED
FIN_WAIT_1 > FIN_WAIT_2 > TIME_WAIT > CLOSED
```

## The other side
```flow
LISTEN > SYN_RECEIVED > ESTABLISHED
CLOSE_WAIT > LAST_ACK > CLOSED
```

The eleventh state is **CLOSING**. It appears when both sides send FIN at the same moment.

Here are both paths together, for one connection from start to end:

```graph
node Client 0 0 laptop
node Server 1 0 server
Client -> Server
start Client: CLOSED
start Server: LISTEN
step The client program calls connect(). The kernel sends a SYN and waits for an answer. | Client -> Server: SYN | Client: *SYN_SENT
step The server's kernel answers. It now waits for the last message of the handshake. | Server -> Client: SYN-ACK | Server: *SYN_RECEIVED
step The client confirms. Both sides are connected, and data can flow. | Client -> Server: ACK | Client: *ESTABLISHED | Server: *ESTABLISHED
step The client has finished and calls close(). Its FIN says "I send no more". | Client -> Server: FIN | Client: *FIN_WAIT_1
step The server's kernel confirms at once. But its program must call close() too, and the kernel cannot do that for it. | Server -> Client: ACK | Server: !CLOSE_WAIT | Client: *FIN_WAIT_2
step The server program calls close(). If it forgets this, the connection stays in CLOSE_WAIT. | Server -> Client: FIN | Server: *LAST_ACK
step The client confirms, and the server is done. The client waits, because this last ACK could get lost. | Client -> Server: ACK | Server: CLOSED | Client: *TIME_WAIT
step After 60 seconds on Linux, the client side is closed as well. | Client: CLOSED
```

The boxes show the state of this one connection. The listening socket of the server stays in LISTEN all the time, ready for the next client.

## The whole machine in one picture
The label shows what happens, and after the slash what is sent. The left side closes first. The right side is told about it.

```graph
node CLOSED 1 0
node SYN_SENT 0 1
node LISTEN 2 1
node SYN_RECEIVED 2 2
node ESTABLISHED 1 3 user
node FIN_WAIT_1 0 4
node CLOSE_WAIT 2 4 bad
node FIN_WAIT_2 0 5
node CLOSING 1 5
node LAST_ACK 2 5
node TIME_WAIT 0 6
node CLOSED again 1 7
CLOSED -> SYN_SENT: connect() / SYN
CLOSED -> LISTEN: listen()
LISTEN -> SYN_RECEIVED: SYN / SYN-ACK
SYN_SENT -> ESTABLISHED: SYN-ACK / ACK
SYN_RECEIVED -> ESTABLISHED: ACK
ESTABLISHED -> FIN_WAIT_1: close() / FIN
ESTABLISHED -> CLOSE_WAIT: FIN / ACK
FIN_WAIT_1 -> FIN_WAIT_2: ACK
FIN_WAIT_1 -> CLOSING: FIN / ACK
FIN_WAIT_2 -> TIME_WAIT: FIN / ACK
CLOSING -> TIME_WAIT: ACK
CLOSE_WAIT -> LAST_ACK: close() / FIN
TIME_WAIT -> CLOSED again: timer ends
LAST_ACK -> CLOSED again: ACK
```

CLOSE_WAIT is red because normally only your code can leave it. The kernel has no timer that ends this state. Something from outside can end it too, for example a RST from the peer or a failed keepalive.

## What moves it
| State | Waiting for | If you see many |
|---|---|---|
| SYN_SENT | SYN-ACK | Packets are dropped, or the host is down |
| SYN_RECEIVED | The final ACK of the handshake | SYN flood or lost replies |
| ESTABLISHED | Data or FIN | Normal, or a pool that is too large |
| FIN_WAIT_1 | ACK of our FIN | The peer has vanished |
| FIN_WAIT_2 | The peer's FIN | The **peer** is not closing |
| CLOSE_WAIT | **Our** application to call `close()` | A leak in our code |
| LAST_ACK | ACK of our FIN | The peer has vanished |
| TIME_WAIT | A timer | We open and close many short connections |

FIN_WAIT_2 on one machine and CLOSE_WAIT on the other are two views of the same bug. After a full `close()`, Linux does not wait forever: it removes the FIN_WAIT_2 socket after `tcp_fin_timeout`, 60 seconds by default. Many people think this setting shortens TIME_WAIT. It does not. TIME_WAIT is fixed in the kernel.

Names differ a little between tools. SYN_RECEIVED in the standard is `SYN-RECV` in `ss` and `SYN_RECV` in `netstat`.

## Why TIME_WAIT exists
The side that closes first waits for **2 x MSL** (maximum segment lifetime). The standard sets MSL to 2 minutes, so 4 minutes in total. Linux uses a fixed 60 seconds. There are two reasons:

1. **The last ACK may be lost.** The peer then sends its FIN again. A socket in TIME_WAIT can answer. If it were gone, the peer would receive a RST and might report an error.
2. **Old packets may still be travelling.** If the same four-part tuple were reused at once, an old packet could land in the new connection.

The first reason, step by step:

```seq
A -> B: FIN
B --> A: ACK
B -> A: FIN
A --> B: ACK (lost)
note: A is in TIME_WAIT, B is still in LAST_ACK
B -> A: FIN again, after a timeout
A --> B: ACK again, and B can close
```

## "Address already in use"
You restart a server and `bind()` fails. Old connections on that port are still in TIME_WAIT. Servers set `SO_REUSEADDR` before `bind()` to allow this. Many frameworks set it for you. If the error stays, another process is really listening: check with `ss -ltnp`.

## Half-close
FIN means "I will send no more", not "I will not read". A client can call `shutdown(SHUT_WR)`, then keep reading the answer. That is why closing takes four messages. When the other side has nothing left to send, its ACK and FIN can travel together, and you see only three.

## RST: the abrupt end
Common causes of a reset:

- A SYN arrives at a port where nothing is listening.
- Data arrives for a connection the machine no longer knows, for example after a reboot.
- A program closes a socket while unread data is still in its receive buffer.
- A firewall or load balancer decides to end the connection.

## Three errors, three meanings
| Error in your log | What happened | Look at |
|---|---|---|
| Connection **refused** | RST in reply to the SYN | Is the process running, on that port and address? |
| Connection **timed out** | No reply at all | Firewall, routing, dead host |
| Connection **reset** by peer | RST on an open connection | Peer crash, idle timeout, proxy |

A refused connection fails at once and proves that something answered. Usually it is the host itself, but a firewall set to **reject** gives the same error. A timeout is slow and proves nothing about the server process.

> Common mistake: reducing TIME_WAIT when the real problem is one new connection per request. Reuse connections first. The old Linux setting `tcp_tw_recycle` broke clients behind NAT and was removed in kernel 4.12.

```real
Where: A travel site asks many hotel partners for prices. Some partners close the connection after each answer and some keep it open. The table of socket states on the server shows who closes first and who forgets to close.
Problem: The service works for days and then fails with "too many open files". A count by state shows 20,000 sockets in CLOSE_WAIT, all with the same partner address.
Fix: The peer address leads to one HTTP client in the code. Close or fully read each response body, also when the status is an error. Graph the number of sockets per state, so that a slow leak is visible on the first day.
Story: In 2016 Cloudflare investigated connections that sometimes timed out on one machine. An application had leaked sockets in CLOSE_WAIT. When the kernel used the same port pair again, the new connection stayed in SYN_SENT until it failed. | https://blog.cloudflare.com/this-is-strictly-a-violation-of-the-tcp-specification/
```

@@lesson SYN floods and reading live traffic
## How a SYN flood works
When a SYN arrives, the server stores a small record and sends a SYN-ACK. An attacker sends very many SYNs, often with fake source addresses, and never sends the final ACK.

```seq
Attacker -> Server: SYN from a fake address
Server --> Fake address: SYN-ACK
note: No ACK comes. The record stays queued
Real user -> Server: SYN
note: Queue full, so the real SYN may be dropped
```

There are two queues. The **SYN queue** holds half-open connections. The **accept queue** holds finished ones waiting for `accept()`. A flood fills the first. A slow application fills the second. What the kernel does with each packet when a queue is full is measured in "The SYN queue and the accept queue, packet by packet".

## SYN cookies
With SYN cookies the server stores **nothing** for the half-open connection. It hides the information in its own starting sequence number:

1. Compute a keyed hash from the addresses, the ports and a slow counter. Add a small code for the MSS.
2. Use the result as the sequence number in the SYN-ACK, then forget the client.
3. A real client replies with that number + 1. Subtract 1, check the hash, and create the connection.

```seq
Client -> Server: SYN seq=700
note: Server calculates cookie C and stores nothing
Server --> Client: SYN-ACK seq=C ack=701
Client -> Server: ACK ack=C+1
note: Server checks C, then creates the connection
```

A fake address never sees the SYN-ACK, so it cannot send a valid ACK. The cost: few bits are available, so options such as window scaling can be lost unless timestamps carry them. On Linux the usual setting `net.ipv4.tcp_syncookies=1` uses cookies only when the queue overflows. Very large attacks fill the network link itself, so they must be stopped earlier, by a CDN or a DDoS protection service.

UDP has a related problem, **amplification**. The attacker sends a small query with the victim's address as the source, and a public server sends a large answer to the victim:

```graph
node Victim 0 0 server
node Public server 1 0 server
node Attacker 1 1 user-x
Victim -> Public server
Attacker -> Public server
step Normal use: a machine sends a small question, for example to an open DNS server. | Victim -> Public server: question
step The server sends the answer to the source address of the packet. | Public server -> Victim: answer
step The attacker sends a question too, but writes the address of the victim as the source. | Attacker -> Public server: question | Public server: !from: victim
step UDP has no handshake, so the server cannot notice the lie. It sends a large answer to the victim. | Public server -> Victim: large answer | Victim: !large answer
step The attacker repeats this with many servers. Small questions become a flood that fills the victim's line. | Attacker -> Public server: many questions | !Victim
step One cure is at the attacker's provider: it drops packets whose source address does not belong to its network. | Attacker -x Public server: question | +Victim | Victim: - | Public server: -
```

## Counting states with ss
```bash
ss -tan | awk 'NR>1 {print $1}' | sort | uniq -c | sort -rn
```

Example output:

```text
   1840 CLOSE-WAIT
    212 ESTAB
     95 TIME-WAIT
      6 LISTEN
```

Here CLOSE-WAIT is the story. Next, find the process and the peer:

```bash
ss -tnp state close-wait | head
```

If all rows show the same peer, for example a payment service on port 443, look for a response or client that this code does not close.

## Connection details
`ss -ti` adds numbers for each connection. An example line:

```text
cubic rto:228 rtt:27.5/4.1 mss:1448 cwnd:10 retrans:0/14 bytes_acked:88210
```

- `rtt:27.5/4.1` is the average round trip and its variation in milliseconds.
- `cwnd:10` is the congestion window in segments.
- `retrans:0/14` means 0 being resent now and 14 in total. A number that keeps growing means loss.

## Reading tcpdump
```bash
sudo tcpdump -nn -i any 'tcp port 5432'
```

An example capture, shortened:

```text
10.0.0.5.51612 > 10.0.0.9.5432: Flags [S],  seq 812, win 64240, length 0
10.0.0.9.5432 > 10.0.0.5.51612: Flags [S.], seq 377, ack 813, length 0
10.0.0.5.51612 > 10.0.0.9.5432: Flags [.],  ack 1, length 0
10.0.0.5.51612 > 10.0.0.9.5432: Flags [P.], seq 1:101, ack 1, length 100
10.0.0.9.5432 > 10.0.0.5.51612: Flags [.],  ack 101, length 0
```

After the handshake tcpdump prints **relative** numbers, starting at 1. Match what you see to a cause:

| Pattern | Likely meaning |
|---|---|
| `[S]` repeated, no reply | Firewall drop, or the host is down |
| `[S]` then `[R.]` | Nothing listens on that port |
| Same `seq` range sent twice | Loss and retransmission |
| Data acknowledged fast, answer comes late | The **application** is slow, not the network |
| `win 0` | The receiver is not reading |

> The fourth row settles many arguments. The kernel's ACK shows that the network is fine. The gap before the answer is time spent in the server program.

Here is that fourth row as a picture, with a round trip of 80 ms:

```timeline
unit ms
Network: 0-40 request; 40-80 ACK; 240-280 answer
Server app: 40-240! works on the request
```

The client waits 280 ms. The network needs 80 ms of it, and the program 200 ms.

```real
Where: An exam board publishes results at 10 am. A million students arrive in a few minutes. From outside this looks similar to an attack, because the number of new connections suddenly grows very fast.
Problem: The page does not open, and somebody says "it is a SYN flood". In a real flood there are many `SYN-RECV` entries. Here the **accept** queue is full, because the application is too slow to take finished connections.
Fix: Look at `ss -tan` by state and at `ss -ltn` before you decide. For a flood, use SYN cookies and a provider that filters traffic. For real users, serve the result page from a CDN and scale the application.
Story: Cloudflare described in 2018 how it handles attacks of more than 200 million packets per second. It does not answer them all with SYN cookies, because the replies would only fill the internet. It recognises the attack packets by a fingerprint and drops them in the firewall. | https://blog.cloudflare.com/syn-packet-handling-in-the-wild/
```

@@lesson QUIC and HTTP/3 under the surface
QUIC is a transport protocol that runs on top of UDP. HTTP/3 is HTTP carried by QUIC. UDP is used mostly because networks already allow it. QUIC itself provides reliability, ordering, flow control and congestion control.

```layers
HTTP/3 | Requests, responses, headers
QUIC | Streams, resending, flow and congestion control, TLS 1.3 inside
UDP | Ports and a checksum, nothing more
IP | Addresses and routing
```

With HTTP/2 the middle of this stack is different: HTTP/2 over TLS over TCP. TLS and TCP are two separate layers there, so they need two separate handshakes.

## Setup time
```seq
Client -> Server: QUIC Initial with TLS ClientHello
Server --> Client: ServerHello, certificate, Finished
Client -> Server: Finished + HTTP request
note: One round trip before the request
```

| Setup before the first request | Round trips |
|---|---|
| TCP + TLS 1.2 | 3 |
| TCP + TLS 1.3 | 2 |
| QUIC, new server | 1 |
| QUIC, returning with 0-RTT | 0 |

With an 80 ms round trip, TCP + TLS 1.3 needs 160 ms before the request leaves. QUIC needs 80 ms. The answer then takes one more round trip in both cases, so the first byte arrives at about 240 ms against 160 ms, plus server time.

```timeline
unit ms
TCP + TLS 1.2: 0-80 TCP; 80-240 TLS, two round trips; 240-320 request
TCP + TLS 1.3: 0-80 TCP; 80-160 TLS; 160-240 request
QUIC, new: 0-80 QUIC + TLS; 80-160 request
QUIC, 0-RTT: 0-80 request
```

**0-RTT has a price.** An attacker who records the first packets can send them again, and the server may run the request twice. So use it only for requests that are safe to repeat, such as a simple GET. TLS 1.3 over TCP also offers 0-RTT, but the TCP handshake still costs one round trip.

## Independent streams
Suppose one page loads three files on three streams, and one packet of file A is lost.

- **HTTP/2 over TCP**: TCP sees a single stream of bytes. Files B and C may already be in the kernel buffer, but TCP will not deliver them until the gap is filled.
- **HTTP/3 over QUIC**: the lost packet held data only for A. B and C go to the browser at once. Only A waits.

```timeline
unit ms
HTTP/2 file A: 0-100! waits for the resend
HTTP/2 file B: 0-100! has arrived, but is held back
HTTP/2 file C: 0-100! has arrived, but is held back
HTTP/3 file A: 0-100! waits for the resend
HTTP/3 file B: 0-20 delivered
HTTP/3 file C: 0-20 delivered
step 0 Three files are on the way. In both cases, one packet of file A is lost.
step 20 B and C are complete on the machine. QUIC gives them to the browser. TCP holds them back because of the gap in A.
step 100 The missing packet arrives again. Only now does TCP hand over all three files.
```

Order **inside** one stream is still kept. If one packet carried data of several streams, all of those wait.

## Connection IDs
A TCP connection is tied to IP addresses and ports. When a phone moves from Wi-Fi to mobile data its address changes, so the TCP connection dies. QUIC names a connection with a **connection ID**. After checking that the client really owns the new address, the server continues the same connection. This also helps when a NAT changes the port.

**A trap for load balancers.** A classic layer 4 balancer chooses the server by a hash of addresses and ports. After a change of network the hash gives a **different** server, which does not know the connection. The new server cannot decrypt the packet, and may answer with a *stateless reset*, which ends the connection. To keep the promise of QUIC, the balancer must read the connection ID, and the servers must write their own number into the IDs that they give out:

```graph
node Phone 0 0 smartphone
node Balancer 1 0 shuffle
node Server 1 0 1 server
node Server 2 1 1 server
Phone -> Balancer
Balancer -> Server 1
Balancer -> Server 2
start Phone: Wi-Fi address
step The phone opens a QUIC connection over Wi-Fi. | Phone -> Balancer: from Wi-Fi
step The balancer calculates a hash of the addresses and ports, and it points to server 1. This server now knows the connection. | Balancer -> Server 1: packet | Server 1: knows the phone
step The phone leaves the house. Its next packet comes from a new address. | Phone: *mobile address | Phone -> Balancer: from mobile data
step The new address gives another hash. The packet goes to server 2, which does not know the connection. | Balancer -> Server 2: packet | Server 2: !unknown packet
step Server 2 answers with a reset. The connection is lost, although QUIC itself could have kept it. | Server 2 -> Balancer: reset
step The reset reaches the phone, and the download stops. | Balancer -> Phone: reset | Phone: mobile address, !disconnected
step Now with a better balancer. Server 1 has put its own number into the connection IDs that the phone uses. | Phone: mobile address, *ID with number 1 | Balancer: *reads the ID | Server 2: -
step The phone sends from its new address again. The ID is for server 1. | Phone -> Balancer: from mobile data
step The balancer reads the number and sends the packet to the right server. The download continues. | Balancer -> Server 1: packet
```

The same problem exists on one machine with several worker processes: the kernel's `SO_REUSEPORT` hash does not know connection IDs, so a program must steer the packets. Check this before you list "survives a network change" as a benefit in a design.

## Better loss detection
In TCP, a retransmission uses the same sequence number. When the ACK comes, the sender cannot always tell which copy it confirms. QUIC gives every packet a **new packet number**, even when it carries old data. Round-trip measurements are therefore cleaner.

There are three separate number spaces, one for each stage: **Initial**, **Handshake** and **application data**. Each has its own packet numbers, its own ACKs and its own keys. The data itself is addressed inside the packet, by STREAM frames:

```fields
Type:12, Stream ID (1 to 8 bytes):22, Offset (1 to 8 bytes):22, Length (1 to 8 bytes):22, Data:30
```

So the packet number says **which delivery** this is, and stream ID plus offset say **which bytes** it carries. When packet 7 is lost, its frames are put into a new packet, for example number 12. The receiver places the bytes by their offset and does not care that 7 never came.

A packet counts as lost when one of two things is true:

- A packet sent at least 3 numbers later was confirmed.
- Any later packet was confirmed, and more than 9/8 of a round trip has passed since this one was sent.

If nothing is confirmed at all, a **probe timeout** (PTO) sends one or two probe packets: `SRTT + 4 x RTTVAR + max_ack_delay`. A PTO alone marks nothing as lost, so it does not shrink the window. Before the first measurement a client assumes a round trip of 333 ms, so the first probe comes after about one second.

## Encryption and speed of change
TLS 1.3 is built in and cannot be turned off. Most of the transport header is encrypted too. This gives privacy, and it stops middleboxes from depending on details of the protocol. QUIC usually lives in the application or a library, not in the kernel, so it can be updated without a new operating system.

## How a browser finds HTTP/3
The browser often starts with HTTP/2 over TCP. The server advertises HTTP/3 with a header:

```http
alt-svc: h3=":443"; ma=86400
```

This says "HTTP/3 is available on UDP port 443, remember it for a day". A DNS HTTPS record can say the same before the first connection.

## What it costs
- Some company networks block UDP port 443. Browsers then fall back to TCP, so keep HTTP/2 working.
- It often uses more CPU than TCP, because kernels and network cards have had many years of TCP tuning.
- Captures show encrypted data, so debugging needs endpoint logs such as qlog.
- Inside one data centre with low loss and warm connections, the gain can be small.

To stop abuse with fake addresses, a server may send at most three times the bytes it has received until the client's address is confirmed.

> A common wrong answer: "HTTP/3 uses UDP, so it can lose data". Lost data is sent again by QUIC. It has the reliability of TCP, without one global order for all streams.

```real
Where: A short-video app on a train. The phone changes from station Wi-Fi to mobile data in the middle of a clip. A QUIC connection is recognised by a connection ID, not by the address, so the download can continue on the new address. The phone then uses a fresh ID that the server gave it earlier.
Problem: After HTTP/3 is switched on, the average improves, but some users wait two seconds longer for the first request. Their network drops UDP, and the app waits before it tries TCP.
Fix: Start TCP shortly after QUIC and use the one that answers first. Remember for some time that QUIC failed on this network. Compare results by network type, and keep HTTP/2 healthy, because it is the fallback.
Problem: Server CPU grows for the same number of users. The kernel and the network card have done much of the TCP work for years, but now the program handles and encrypts each UDP packet itself.
Fix: Turn on batching of UDP packets, start with small dynamic requests or with the mobile app only, and add large files later. Compare the cost per user before each step.
Story: Facebook reported in 2020 that more than 75% of its internet traffic used QUIC and HTTP/3. Video stalls in the app fell by 20%. But code tuned for TCP first made other things worse: the app asked for too many images at once, and the feed loaded more slowly. | https://engineering.fb.com/2020/10/21/networking-traffic/how-facebook-is-bringing-quic-to-billions/
```
@@lesson Connection pools, timeouts and dead peers
"Use a connection pool" is the answer to many TCP questions. The next question is usually "how does it work, and how big should it be?"

## What a pool does
Opening a connection costs at least one round trip, and more with TLS and a login. So a pool keeps open connections ready. A request borrows a connection, uses it and gives it back. If no connection is free, the pool opens a new one, and this request has to wait for the handshake. But a pool has a maximum size. What happens when it is reached?

```graph
node Requests 0 0 users
node Pool 1 0 queue
node Database 1 1 store
Requests -> Pool
Pool -> Database
start Pool: conn 1: free, conn 2: free
step This pool has two connections at most. Request A borrows one. It is already open, so no handshake is needed. | Requests -> Pool: A | Pool: *conn 1: A, conn 2: free
step The query of A runs on connection 1. | Pool -> Database: query A | Database: query A
step The result comes back, and A returns its connection to the pool. | Database -> Pool: rows for A | Database: - | Pool: conn 1: free, conn 2: free
step Two slow reports, B and C, take both connections. Each one needs some seconds. | Requests -> Pool: B, C | Pool: !conn 1: B, !conn 2: C | Database: !slow B, !slow C
step Request D arrives. Its query needs only 5 ms, but no connection is free, so it must wait. | Requests -> Pool: D | Pool: !conn 1: B, !conn 2: C, *D waits
step D looks like a slow query, but the database does not even know that D exists. | *Database
step B is finished, so D gets connection 1 after seconds of waiting. | Database -> Pool: rows for B | Database: !slow C | Pool: *conn 1: D, !conn 2: C
step Now the query of D runs for 5 ms. Almost all of its time was the wait in front of the pool. | Pool -> Database: query D | Database: !slow C, query D
```

If every connection is busy and the pool is at its maximum, the request **waits**. This wait looks like a slow database, but the database never saw the query. So measure pool wait time separately.

## How big?
Busy connections = requests per second x seconds each one holds a connection.

200 requests per second x 0.05 seconds = **10 busy connections** on average. Traffic is not even, so allow some room, for example 15 to 20, and then test under load.

If queries become slow and take 0.5 seconds, the same traffic needs 100. The pool is empty at once. This is why one slow query can stop the whole service. A much bigger pool is rarely the cure, because it sends more work to a database that is already struggling.

Also multiply by your instances: 20 instances x 20 connections = 400 on the database.

## Timeouts form a budget
The caller gives you 1,000 ms in total. Each step must fit inside.

```timeline
unit ms
Caller waits: 0-1000 total deadline
Get connection: 0-100 wait
First try: 100-500! times out
Second try: 550-950 answer
```

If your own timeout is longer than the caller's, you continue to work on an answer that nobody will read.

**Retries multiply.** If three services in a chain each try 3 times, the last one can receive 3 x 3 x 3 = 27 requests for one click. Retry in one layer, limit the number, and add a growing, random delay. Retry only what is safe to repeat.

## How long until you notice a dead peer?
A machine loses power. No FIN and no RST are sent. With Linux defaults:

```bars
log
Your own read timeout: 2 s
connect() to a dead host: 131 s
Sent data, no ACK: 925 s
Idle, keepalive on: 7,875 s
```

- The read timeout is the only one that you choose in code. Here it is 2 seconds.
- 131 seconds is for new kernels. The exact time depends on the kernel version.
- 7,875 seconds is 2 hours before the first probe, then 9 probes, 75 seconds apart.
- With keepalive off, which is the default for a socket, a program that only waits to read may **never** notice.

So the kernel defaults are far too slow for a web service. Set your own timeouts.

## Keeping a pool healthy
- **Maximum idle time**, shorter than every firewall and balancer on the path.
- **Maximum lifetime**, for example 30 minutes with some random variation. It lets connections move to new servers after you scale out or after DNS changes.
- **Always return** the connection, also after an error. A forgotten one is a pool leak.
- **Do not hold** a connection while you call another service.

## Closing without errors
On a deployment, a server should stop accepting new connections, finish the open requests, close idle connections, and only then exit. This is called **draining**. A process that exits at once resets the open connections, and users see errors.

> Good answer: "I start from requests per second times hold time, add some room, check the total against the database limit, and watch the pool wait time." It shows a method, not a magic number.

```real
Where: A bank app on salary day. Traffic is three times the normal level, and all balance requests share a pool of 20 database connections for each server.
Problem: The database CPU is at 30%, but the app answers after 5 seconds. One report query holds connections for 4 seconds each, so the quick balance queries wait in line for a free connection.
Fix: Measure pool wait time apart from query time. Give reports their own small pool, set a limit on query time, and let a request fail fast if it cannot get a connection within about 100 ms.
Problem: One database server loses power, and some requests hang for many minutes instead of failing. No FIN or RST was sent, so the client still believes that the connection is alive.
Fix: Set a read timeout in the client. On Linux, `TCP_USER_TIMEOUT` also limits how long sent data may stay unacknowledged. Then the pool opens a new connection to the replica in seconds.
Story: Cloudflare engineers tested in 2019 how long Linux keeps a dead connection. With data waiting for an ACK, the kernel sent it again 15 times and gave up only after about 16 minutes. They recommend keepalive **and** `TCP_USER_TIMEOUT` together. | https://blog.cloudflare.com/when-tcp-sockets-refuse-to-die/
```

@@lesson Mock interview: TCP and UDP
Cover the answers and speak first. The follow-ups matter more than the opening.

## Chain 1: One slow call
**"A call to a service in another region takes 400 ms. The server log says 20 ms. Where is the rest?"**

Probably round trips. I would ask for the round-trip time. If it is 125 ms, a new connection explains it: one trip for TCP, one for TLS 1.3 and one for the request is 375 ms. Add 20 ms, and we are near 400.

```timeline
unit ms
New connection: 0-125 TCP; 125-250 TLS; 250-395 request + 20 ms work
Reused: 0-145 request + 20 ms work
```

**"How do you prove it?"** `curl -w` prints the time after connect, after TLS and to the first byte. A capture shows the same.

**"You reuse connections now. Some calls still take 400 ms. Why?"** The pool may open new ones, because the idle time is too short or the pool is too small. I would count new connections per second.

**"Could you make it faster than one round trip?"** Not for a fresh answer from that server. I would move the data closer with a cache or a replica, or make fewer calls.

*Weak answer:* "The network is slow, so we need more bandwidth." Bandwidth does not shorten a round trip.

## Chain 2: What does TCP promise?
**"TCP is reliable. So if send() works, the order is saved, right?"**

No. It means that my kernel has the bytes. The peer can crash before its program reads them.

**"And if the ACK arrives?"** Then the other **kernel** has the bytes. The program may still fail before it saves the order.

**"So how do you know?"** The server answers after its database commit. Only that reply is proof.

**"The reply never comes. What now?"** I do not know if the order was saved. I send it again with the same idempotency key, so the server can recognise it and not create a second order.

*Weak answer:* "TCP guarantees delivery, so no reply is needed."

## Chain 3: A strange upload speed
**"The link is 1 Gbit/s. One upload to another continent reaches only 25 Mbit/s. Why?"**

One connection is limited by window divided by round-trip time. With 160 ms, 25 Mbit/s means about 500 KB in flight: 25,000,000 x 0.16 / 8.

**"Which window is the limit?"** It can be the receiver's window or the congestion window. `ss -ti` on the sender shows cwnd and retransmissions. If there are few retransmissions, I suspect buffers. If they grow, I suspect loss.

**"How much would you need?"** 1 Gbit/s x 0.16 s / 8 = 20 MB in flight.

**"You cannot change the servers. What can you do?"** Use several connections in parallel. Each has its own window. Many upload tools send a file in parts for this reason.

*Weak answer:* "Somebody else is using the bandwidth." It is possible, but there is no measurement behind it.

## Chain 4: The service that slowly dies
**"Every three days the service stops accepting requests. A restart helps. What do you look at?"**

Something grows. I check memory, open file descriptors and socket states over time.

**"There are 60,000 sockets in CLOSE_WAIT."** The peers have closed, and our process has not. It is a leak in our code. When the descriptor limit is reached, `accept()` fails.

**"Can you lower a kernel timeout?"** No. CLOSE_WAIT has no timer of its own. Normally only `close()` ends it.

**"How do you find the line of code?"** `ss -tnp` shows the peer. That leads to one client. Then I read its error paths, because the normal path usually closes correctly.

*Weak answer:* "Increase ulimit and restart it every night." That hides the leak.

## Chain 5: Design a game protocol
**"You send player positions 30 times per second. TCP or UDP?"**

UDP. If one position is lost, the next one comes 33 ms later and is better. TCP would hold back the new positions until the old one is resent.

**"Packets can arrive in the wrong order."** I put a counter in each packet. The receiver ignores any position older than the last one it has.

**"A player buys an item in the game. Also UDP?"** No. That must arrive exactly as sent. I use a reliable channel for it, for example TCP or a reliable QUIC stream.

**"What else do you lose without TCP?"** Congestion control. I must limit my rate and send less when I see loss. I must also check the source of packets and keep them under about 1200 bytes.

*Weak answer:* "UDP is faster." Packets do not travel faster. It only avoids waiting.

## Chain 6: Reading a capture
**"You see SYN, SYN, SYN with growing pauses and nothing else. What is it?"**

No answer comes back. Either the SYN is dropped on the way, or the reply is dropped. The client repeats the SYN.

**"How do you find out which?"** I capture on the server too. If the SYN arrives there and a SYN-ACK leaves, the way back is the problem. If nothing arrives, it is the way in.

**"The SYN arrives, but the server sends nothing. The process is listening."** I check for a local firewall, and whether the accept queue is full with `ss -ltn`. In both cases the kernel can drop the SYN silently.

**"And if you had seen RST instead?"** Then something answered. I would check the port, and whether the program listens only on 127.0.0.1.

*Weak answer:* "The server is down." A dropped packet and a dead server look the same from the client.
@@lesson Tuning and measuring a real service
"How would you tune TCP for this service?" is a trap. The good answer starts with a measurement, because the kernel defaults are good for most services, and most slow services are slow for another reason.

## Rule one: reuse connections first
This was measured with Node.js on one laptop. 20 clients sent 10,000 small requests in total to a server on the same machine:

| | New connection each time | Keep-alive |
|---|---|---|
| Connections opened | 10,000 | 20 |
| Requests per second | About 1,200 | About 5,500 |
| Median time | About 15 ms | About 3 ms |

This is without any real network and without TLS. Your numbers will be different, but the direction will not. Between two cities, each new connection also costs full round trips. No kernel setting gives a similar gain.

## Rule two: test with open load
There are two kinds of load test, and they give different answers.

- **Closed**: 50 virtual users send a request, wait for the answer, then send the next one. If the server slows down, the test slows down too. So it hides the problem.
- **Open**: requests arrive at a fixed rate, for example 200 per second, whether or not the earlier ones are finished. Real users behave like this.

A closed test also has a hard maximum. 50 users who each wait 100 ms can never send more than 50 / 0.1 = 500 requests per second.

## Why latency explodes before 100%
A small simulation: one worker, exactly 10 ms of work for each request, random arrivals. The worker can do 100 requests per second at most. The bars show the 99th percentile (p99), the time in which 99 of 100 requests are finished:

```bars
log
50 per second: 44 ms
80 per second: 113 ms
90 per second: 231 ms
95 per second: 459 ms
99 per second: 2240 ms
```

The work is always 10 ms. All the rest is **waiting in line**. At 110 per second the line never ends, and the time only grows. So do not plan for 100%. Find the point where p99 bends upward, and stay clearly below it.

```flow
Requests per second go up > Queue appears > p99 grows > Clients time out > Clients retry > Even more requests
```

## The settings that matter, and when
| Setting | What it does | Change it when |
|---|---|---|
| Server keep-alive timeout | Closes idle client connections | It is shorter than the balancer's timeout |
| `listen()` backlog and `somaxconn` | Length of the accept queue | `ListenOverflows` grows in short bursts |
| `tcp_rmem`, `tcp_wmem` | Smallest, default and largest buffer | Fast link, long distance, no loss, low speed |
| `TCP_NODELAY` | Sends small writes at once | Small messages wait about 40 ms |
| Open file limit | Each socket is a file descriptor | You expect many thousands of connections |
| `ip_local_port_range` | Ports for outgoing connections | Only after pooling, if ports still run out |

Two warnings:

1. The backlog is the smaller of two numbers. `somaxconn` is 4096 on current Linux kernels, but many programs ask for less in `listen()`. Then raising the kernel value changes nothing.
2. Do not set `SO_RCVBUF` by hand without a reason. On Linux it turns off automatic buffer tuning for that socket. Raise the **maximum** in `tcp_rmem` and let the kernel choose.

## A test you can describe in an interview
1. **Goal**: "300 requests per second, p99 under 200 ms, errors under 0.1%".
2. **Real mix**: the same requests, body sizes and data volume as production. Not only one cached page.
3. **Client on another machine.** Otherwise the client and the server fight for the same CPU, and there is no real network.
4. **Warm up**, then raise the rate in steps of some minutes: 50, 100, 200, 300, 400.
5. **Watch both sides**: p50, p99, errors, CPU, open connections, `ss -ltn`, retransmissions, pool wait time.
6. **Find the first limit**, change **one** thing, and run the same test again.
7. Let one test run for hours. Leaks do not appear in five minutes.

## Reading the result
| What you see | First suspect |
|---|---|
| CPU at 100%, p99 grows | The code, or too few instances |
| CPU low, p99 grows | Waiting: pool, lock, slow dependency |
| CPU low, connection timeouts | Accept queue full, or file limit reached |
| Only far users are slow | Round trips, slow start, buffer limits |
| Errors after exactly 60 seconds | A timeout in a proxy |

> Common mistake: copying a list of `sysctl` settings from a blog. You cannot say what each line does, and you did not measure before. An interviewer will ask about exactly one of those lines.

```real
Where: A ticket shop opens the sale for a big concert at noon. Normal traffic is 50 requests per second. At noon it is 3,000. The team has two weeks to find out what breaks first.
Problem: The load test says "all good", but the last sale failed. The test used 100 users who waited for each answer, so when the server became slow, the test politely sent less. Real buyers press refresh and send more.
Fix: Test with a fixed arrival rate and include refreshes. Raise the rate until p99 bends, note which resource is full, and repeat. Put a waiting page in front that lets in only the rate that was tested.
Problem: A new server far away downloads slowly, although both machines have fast links. A copy between two servers in the same building is quick, and no packets are lost on the long path.
Fix: Calculate bandwidth times round trip. If the result is larger than the maximum buffer, raise the maximum on both sides, and check that latency for small requests stays the same.
Story: Cloudflare published its buffer tuning in 2022. Between Iowa and Marseille, with a round trip of 121 ms, the speed went from 276 to 6,600 Mbit/s with a larger receive buffer. Large buffers had caused latency spikes before, so the team also limited the kernel work behind those spikes. | https://blog.cloudflare.com/optimizing-tcp-for-high-throughput-and-low-latency/
```
@@lesson Build it: a small HTTP server on raw sockets
"Write an HTTP server without a framework" is a good practice task. It joins everything: sockets, framing, keep-alive, limits and errors. This version is about 55 lines and was tested.

## The plan
```flow
Bytes arrive > Add to buffer > Empty line found? > Read headers > Body complete? > Answer > Keep the rest
```

If the answer to one of the questions is "no", the code waits for more bytes.

## The code
```js
const net = require('net');

const pages = { '/': 'home\n', '/time': () => new Date().toISOString() + '\n' };

function reply(sock, status, body, close) {
  const data = Buffer.from(body, 'utf8');
  const head = `HTTP/1.1 ${status}\r\nContent-Type: text/plain; charset=utf-8\r\n` +
    `Content-Length: ${data.length}\r\nConnection: ${close ? 'close' : 'keep-alive'}\r\n\r\n`;
  sock.write(Buffer.concat([Buffer.from(head), data]));  // one write for both parts
  if (close) sock.end();
}

const server = net.createServer(sock => {
  let buf = Buffer.alloc(0), done = false;
  const fail = status => { done = true; reply(sock, status, status + '\n', true); };
  sock.setNoDelay(true);
  sock.setTimeout(10_000, () => sock.destroy());       // silent client
  sock.on('error', () => {});                          // a reset must not stop the server
  sock.on('data', chunk => {
    if (done) return;
    buf = Buffer.concat([buf, chunk]);
    while (!done) {                                    // several requests may be waiting
      const end = buf.indexOf('\r\n\r\n');
      if (end < 0) return buf.length > 8192 ? fail('431 Request Header Fields Too Large') : undefined;
      const [first, ...lines] = buf.subarray(0, end).toString('latin1').split('\r\n');
      const [method, path, version] = first.split(' ');
      const headers = {};
      for (const l of lines) {
        const i = l.indexOf(':');
        headers[l.slice(0, i).toLowerCase()] = l.slice(i + 1).trim();
      }
      if (version !== 'HTTP/1.1' || !headers.host) return fail('400 Bad Request');
      if (headers['transfer-encoding']) return fail('501 Not Implemented');
      const length = headers['content-length'] ?? '0';
      if (!/^\d+$/.test(length)) return fail('400 Bad Request');
      if (+length > 1_000_000) return fail('413 Content Too Large');
      if (buf.length < end + 4 + +length) return;      // body not complete, wait
      const body = buf.subarray(end + 4, end + 4 + +length);
      buf = buf.subarray(end + 4 + +length);           // keep the next request
      done = headers.connection?.toLowerCase() === 'close';
      if (method === 'POST' && path === '/echo') reply(sock, '200 OK', body, done);
      else if (method !== 'GET') reply(sock, '405 Method Not Allowed', 'GET only\n', done);
      else if (!Object.hasOwn(pages, path)) reply(sock, '404 Not Found', 'no such page\n', done);
      else reply(sock, '200 OK', typeof pages[path] === 'function' ? pages[path]() : pages[path], done);
    }
  });
});

server.listen(8080, '127.0.0.1', 511, () => console.log('ready on 8080'));
```

## What each part protects
- **`buf` and the loop**: one read may hold half a request or two requests. The loop handles both.
- **`Content-Length` in bytes**: `data.length` of a Buffer counts bytes. The length of the string would be wrong for `é`.
- **Limits** on headers, body and silent time: without them, one client can fill the memory or hold a connection forever.
- **`Object.hasOwn`**: a request for `/toString` or `/__proto__` must not find something that every JavaScript object has.
- **The `error` listener**: in Node, a socket error without a listener stops the whole process.
- **Refusing chunked bodies**: an honest 501 is better than a wrong guess about where the body ends. A wrong guess is how request smuggling starts.

## Test it like an attacker
Two pages in one curl command show the reuse:

```text
$ curl -v http://127.0.0.1:8080/ http://127.0.0.1:8080/nope
< HTTP/1.1 200 OK
* Connection #0 to host 127.0.0.1:8080 left intact
* Reusing existing http: connection with host 127.0.0.1
< HTTP/1.1 404 Not Found
```

These cases were sent over a raw socket:

| Input | Result |
|---|---|
| A valid request, one byte at a time | 200 |
| Two requests in one packet | Two answers, in order |
| No `Host` header | 400 |
| 9,000 bytes of headers without an end | 431 |
| `Content-Length: -5` | 400 |
| Bytes that are not HTTP | 400 |
| Chunked body | 501 |

## What a real server adds
TLS, HTTP/2, chunked bodies, compression, streaming of large files, access logs, a limit on connections for each client, and a clean stop. The timeout here is also weak: a client that sends one byte every 9 seconds never triggers it. This is the **Slowloris** attack. The cure is a limit for the time of the **whole** request, not only for silence. So use this code to learn, and use a tested server in production.

## Turn it into a chat server
Keep a `Set` of sockets. Add on connect, remove on `close`. For each complete line, write it to all other sockets. Then answer the next question before it is asked: what about a client that reads too slowly? `sock.write()` returns `false` when its buffer is over the limit. Skip messages for this client or disconnect it. Otherwise your server's memory grows for one bad phone.

> Good sentence for the interview: "HTTP/1.1 is text on a TCP stream. The hard part is not the text. It is to know where each message ends, and to survive clients that are slow, broken or hostile."

```real
Where: A smart door lock has a tiny web page for its settings. The chip has little memory, so the maker wrote a small HTTP server on raw sockets instead of using a full one.
Problem: The page works in one browser and hangs in another. The second browser sends more cookies, so the headers come in two reads. The code looked for the empty line only in the first read.
Fix: Collect bytes in a buffer until the empty line arrives, with a maximum size. Test with one byte per write, and with two requests in one write. Both tests are short and find most parser bugs.
Problem: One phone with a bad connection blocks the page for everybody, because the server handles one client at a time and waits for it. The lock looks broken.
Fix: Use non-blocking sockets or one task for each client, and set a time limit for the full request. Put a proven proxy in front if the device is reachable from the internet.
```
@@lesson UDP in practice: voice, games and NAT
UDP gives you a datagram and nothing more. This lesson shows what an application must build on top, using the two most common cases.

## Voice: the jitter buffer
The microphone produces one packet every 20 ms. The network delays each packet by a different time. This variation is called **jitter**. If you play each packet when it arrives, the sound breaks. So the receiver waits a little on purpose and plays each packet at a fixed time after it was sent.

| Packet | Sent at | Arrives at | Played with 60 ms delay | Played with 100 ms delay |
|---|---|---|---|---|
| 1 | 0 | 40 | at 60 | at 100 |
| 2 | 20 | 65 | at 80 | at 120 |
| 3 | 40 | 135 | **too late**, dropped | at 140 |
| 4 | 60 | 110 | at 120 | at 160 |
| 5 | 80 | lost | gap | gap |
| 6 | 100 | 142 | at 160 | at 200 |

A larger buffer saves packet 3, but everybody hears each other 40 ms later. A smaller one feels more direct, but loses more sound. Real apps change the size during the call. A lost packet is not sent again. The app fills the 20 ms with something similar to the last sound, or uses extra copies of older data that travel in newer packets.

```timeline
unit ms
Packet 3 on the network: 40-135 slow
Player, 60 ms delay: 100-120! gap
Player, 100 ms delay: 140-160 ok
step 40 The microphone side sends packet 3. Both players know at which time it must be played.
step 100 The player with 60 ms of delay needs packet 3 now. It is still on the way, so there is a gap in the sound.
step 135 Packet 3 arrives. For the first player it is too late, and it is thrown away.
step 140 The player with 100 ms of delay needs it only now. The longer wait has saved the packet.
```

## Games: send the state, not the change
- **Send full positions**, not "moved 2 left". Then a lost packet does not matter, because the next one contains the truth.
- **Number each packet** and ignore older ones.
- **Predict**: your own player moves at once on your screen. When the server's answer comes, the game corrects small differences.
- **Interpolate**: other players are shown slightly in the past, so that the movement between two updates looks smooth.
- **The server decides.** A client can send any bytes it likes, so "I hit him" is only a request.

## Getting through NAT
Two players at home both have private addresses. Neither router lets an unknown packet in. A router normally opens a way back only after a packet has gone **out**. Both sides use this fact:

```seq
Asha -> Server: which address do you see for me?
Server --> Asha: 203.0.113.5:40001
Ravi -> Server: which address do you see for me?
Server --> Ravi: 198.51.100.7:52000
Server -> Asha: Ravi is at 198.51.100.7:52000
Server -> Ravi: Asha is at 203.0.113.5:40001
Asha -> Ravi: packet, may be dropped, opens Asha's side
Ravi -> Asha: packet, passes, opens Ravi's side
note: Both directions are open now
```

This is **UDP hole punching**. The server that answers "which address do you see" is a **STUN** server. The question must be sent from the **same socket** that will carry the game.

It does not always work. Some NATs choose a new public port for each destination, so the address that STUN saw is wrong for the other player. Then both send through a relay, called a **TURN** server. It always costs bandwidth and some delay, but the call works. WebRTC tries all of these ways and picks the best one. The method is called **ICE**.

The hole closes again when it is quiet. RFC 4787 asks NATs to keep a UDP mapping for at least two minutes, but many devices use a shorter time, and 30 seconds is common. So apps send a small keepalive packet about every 15 to 25 seconds.

## Peer to peer or a server?
| | Peer to peer | Through a media server |
|---|---|---|
| Delay | Lowest for two people | One extra stop |
| Upload with 6 people | 5 copies from each phone | 1 copy |
| Your IP address | Visible to the others | Hidden |
| Your cost | Almost none | Bandwidth for everyone |

So peer to peer fits calls between two people, and larger groups use a server that forwards the streams.

## Checklist before you use raw UDP
1. Packets under about 1,200 bytes.
2. A sequence number and a session ID in each packet.
3. Encryption and authentication. The source address can be faked.
4. Never send a big answer to an address you have not checked.
5. A sending rate that goes down when loss goes up.
6. A plan for networks that block UDP.

> If you need all of this **and** reliable delivery, do not write it yourself. Use WebRTC for media, or QUIC for data.

```real
Where: A doctor gives a video consultation. The patient is on mobile data in a village, and the clinic is behind a strict firewall. The app must connect two devices that cannot accept connections from outside.
Problem: The call shows "connecting" for some patients and never starts. Tests in the office work, because both phones are on the same network and need no hole in a NAT.
Fix: Offer a TURN relay, also over TCP port 443, and log which kind of path each call used. Test with two different networks, for example home Wi-Fi and mobile data. Plan and pay for relay bandwidth.
Problem: The voice sounds like a robot every evening, although the speed test is good. The loss is small, but the jitter is larger than the buffer.
Fix: Show jitter and late packets in the call statistics, let the buffer grow by itself, and lower the video quality first, because people accept a poor picture more easily than broken sound.
Story: Tailscale, which connects private machines, explained in 2020 how it gets through NAT with STUN, packets sent from both sides at the same time, and relays. The author estimates that these methods give a direct connection more than 90% of the time. | https://tailscale.com/blog/how-nat-traversal-works
```

@@lesson Loss recovery by hand: RTO, SACK, RACK and the tail probe
A lost packet sends no message. The sender must **decide** that it is lost. It has three tools: evidence from later packets, a short probe timer, and a long timeout. Which one fires decides whether the user waits one extra round trip or a quarter of a second.

In the table, `cwnd` is the **congestion window**: how much data the sender may have on the way without an ACK. **SACK** is a list, sent by the receiver, of the parts that arrived after a gap. After a loss the sender slows down, so a wrong decision costs speed too.

| Tool | Fires when | Typical extra wait | What happens to `cwnd` |
|---|---|---|---|
| RACK with SACK | A segment sent later has already arrived | About one round trip | Reduced to about 70% by CUBIC |
| Tail loss probe (TLP) | No ACK for about 2 round trips | 2 to 3 round trips | Reduced only if the probe proves a loss |
| Retransmission timeout (RTO) | No useful ACK for the whole timer | 200 ms or more on Linux | Falls to 1 segment |

## The RTO, calculated with real numbers
The timer must be longer than a normal round trip, but not by much. RFC 6298 keeps two running values: the smoothed round trip `SRTT`, and `RTTVAR`, which says how much the samples jump.

```text
first sample R:   SRTT = R          RTTVAR = R / 2
each later R:     RTTVAR = 3/4 RTTVAR + 1/4 |SRTT - R|     (uses the old SRTT)
                  SRTT   = 7/8 SRTT   + 1/8 R
always:           RTO    = SRTT + 4 x RTTVAR
```

Four samples, worked through:

| Sample | RTTVAR | SRTT | SRTT + 4 x RTTVAR |
|---|---|---|---|
| 100 ms | 50.0 | 100.0 | 300 ms |
| 120 ms | 42.5 | 102.5 | 273 ms |
| 300 ms | 81.3 | 127.2 | 452 ms |
| 100 ms | 67.7 | 123.8 | 395 ms |

One slow sample moved the average by only 25 ms, but the timer grew by 180 ms. That is the purpose: on a path that jumps, waiting longer is cheaper than sending copies that nobody needs.

- **The floor.** The RFC says that the result should be at least 1 second. Linux uses a much lower floor: it never lets the variation part fall below 200 ms. So on a calm 50 ms path the timer is about 250 ms, and on a 0.5 ms path in a data centre it is still about 200 ms.
- **The first SYN.** No sample exists yet, so the timer starts at 1 second. A lost SYN therefore costs a full second.
- **Karn's rule.** A segment that was sent twice gives no sample, because the ACK could belong to either copy. The timestamp option solves this: the ACK repeats the time stamp of the copy that arrived.
- **Backoff.** Each timeout in a row doubles the timer. It returns to normal after a new valid sample.

## Watching the backoff
I measured this on Linux 6.6. The round trip was 50 ms, and `ss` showed `rto:252`. Then every packet was dropped. The numbers are read by polling `ss`, so each can be some milliseconds late.

| Time after the send | Event | Next timer | `cwnd` |
|---|---|---|---|
| 0 ms | Segment sent | 252 ms | 10 |
| 259 ms | Tail loss probe | 252 ms | 10 |
| 514 ms | First timeout | 504 ms | 1 |
| 1.0 s | Second timeout | 1.0 s | 1 |
| 2.1 s | Third timeout | 2.0 s | 1 |
| 4.3 s | Fourth timeout | 4.0 s | 1 |
| 8.4 s | Fifth timeout | 8.1 s | 1 |

The doubling explains a strange thing in incidents. If a network is broken for 5 seconds, a connection may not recover at second 5. Its next try may come at second 8.4. New connections already work, while old ones still seem dead:

```timeline
unit s
Network: 0-5! broken; 5-9 works again
Old connection: 0-1! first tries; 1-2.1! waits 1 s; 2.1-4.3! waits 2 s; 4.3-8.4! waits 4 s; 8.4-9 works
New connection: 5-9 works at once
step 1 The second timeout. The copy is lost like the others, so the next timer is twice as long: 1 second.
step 2.1 The third timeout, and the copy is lost again. The timer grows to 2 seconds.
step 4.3 The fourth timeout comes shortly before the repair. This copy is lost too, and the timer is now 4 seconds.
step 5 The network works again. A new connection succeeds at once, but the old one waits for its timer.
step 8.4 The timer ends, and this copy arrives. The old connection works again, 3.4 seconds after the repair.
```

## What SACK really carries
The ACK number says "I have everything before this byte". SACK is a TCP **option** that adds the ranges that arrived after the hole:

```fields
Kind = 5 (8 bits):12, Length = 10 (8 bits):12, Left edge of block 1 (32 bits):32, Right edge of block 1 (32 bits):32
```

Each block needs 8 bytes and the options have at most 40, so four blocks fit. With the timestamp option only three fit. The right edge is the first byte that is **missing** after the block.

Eight segments of 1,000 bytes leave the sender, one each millisecond. The round trip is 40 ms and the fourth segment (bytes 3001 to 4000) is lost:

```seq
Sender -> Receiver: 0 to 7 ms, segments 1 to 8, number 4 is lost
Receiver --> Sender: 42 ms, ack=3001
Receiver --> Sender: 44 ms, ack=3001 SACK 4001-5001
Receiver --> Sender: 45 ms, ack=3001 SACK 4001-6001
Receiver --> Sender: 46 ms, ack=3001 SACK 4001-7001
note: Three later segments have arrived, so number 4 is lost
Sender -> Receiver: 46 ms, bytes 3001 to 4000 again
Receiver --> Sender: 86 ms, ack=8001
```

The receiver had bytes 4001 to 8000 in its buffer the whole time. It could not give them to the program because of the hole. When the hole was filled, the ACK jumped to 8001.

## RACK: time instead of counting
Packets sometimes only change their order. If the sender resends too early, it wastes capacity and slows down without a reason. **RACK** (recent acknowledgement) keeps the **send time** of every segment and asks one question: was something sent clearly later already delivered?

```text
segment is lost if:  now >= its send time + latest round trip + reordering window
```

The reordering window starts at a quarter of the smallest round trip, which is 10 ms here. If the path has shown no reordering and three segments were already SACKed, RACK uses a window of zero. That gives the 46 ms in the trace. If the receiver reports duplicates (**DSACK**), the sender learns that it was too hasty and widens the window.

RACK also finds a loss that counting cannot: a **resent** segment that is lost again. It has a new send time, so the same test works.

## The tail: the case that hurts small requests
All of this needs later packets. The last segment of a message has none. Most API requests are one or two segments, so for them **every** loss is a tail loss.

A tail loss probe helps. After 2 round trips without an ACK the sender sends the last segment again (or a new one). The probe causes an ACK, and that ACK carries the evidence that RACK needs. But there is a catch. When only one segment is in flight, the sender adds time, because the receiver may be delaying its ACK. I measured both cases with a 50 ms round trip:

```timeline
unit ms
4 segments, all lost: 0-110! wait; 110-115 probe
1 segment, lost: 0-265! wait; 265-270 probe
```

So a small request that loses its only packet waits about 250 ms on Linux, even though the path needs 50. QUIC does better here. Its probe timer is `SRTT + 4 x RTTVAR + max_ack_delay`, where the last value is 25 ms unless the peer says something else, and it has no 200 ms floor.

## What this means for a design
- A step in p99 at **your median plus about 200 ms** is the sign of the minimum RTO. A step at plus 1 second is a lost SYN.
- Inside a data centre, one timeout costs hundreds of round trips. Linux can lower the floor for one route: `ip route change 10.0.0.0/8 via 10.0.0.1 rto_min 20ms`. Do it only for internal routes, because a floor below the delayed ACK time of the peer causes useless copies.
- If a request may be repeated safely, a **hedged** request on a second connection can beat the timer. The lesson "Overload and resilience: retries, breakers, shedding, cells" in the distributed systems topic shows how to limit it.

```bash
nstat -az TcpRetransSegs TcpExtTCPLossProbes TcpExtTCPTimeouts TcpExtTCPDSACKRecv
```

`TCPTimeouts` is the painful one, because each count is a long wait. A growing `TCPDSACKRecv` means that copies were sent without need, for example because of reordering or a sudden growth in delay.

```real
Where: A checkout service calls a stock service in the same data centre. The round trip is 0.5 ms and the usual answer takes 3 ms. Requests and answers fit in one packet.
Problem: p50 is 3 ms, but p99.9 is 205 ms. The stock service shows no slow request in its own log. A switch port drops a few packets in short bursts, and each lost single-packet request waits for the 200 ms floor.
Fix: Compare `TcpExtTCPTimeouts` on the caller before and after a slow minute, and the drop counters of the network card and the switch. Repair the drops first. Then set a client timeout of about 50 ms with one retry, because reading stock is safe to repeat.
Problem: After a network fault of 20 seconds the fault is gone, but some workers stay silent for many more seconds. Their connections had doubled the timer several times and are waiting for the next try.
Fix: Set a total time limit on every call and close the connection when it is reached. A new connection starts with a fresh timer. `TCP_USER_TIMEOUT` gives the same limit inside the kernel.
```


@@lesson CUBIC and BBR from the inside
Both algorithms answer one question for the sender: **how many bytes may be on the way now?** This amount is the **congestion window**, `cwnd`. If it is too small, the link is partly idle. If it is too large, packets pile up in a router and get lost. The two algorithms see the same path and use different evidence. CUBIC waits for a loss. BBR measures speed and delay.

First, the path itself. Between two machines there is one slowest link, and a queue in front of it. Think of a 20 Mbit/s link with a 50 ms round trip. The pipe holds 20,000,000 x 0.05 / 8 = 125,000 bytes, about 86 segments of 1,448 bytes.

| In flight | What the path does |
|---|---|
| Less than 86 segments | The link is partly idle |
| 86 segments | Full speed, lowest delay. This is the ideal point |
| More than 86 | Same speed. The extra segments only stand in the queue and add delay |
| More than pipe plus queue | Packets are dropped |

CUBIC finds the **last** line and steps back. BBR tries to stay near the **second** one.

## CUBIC: a curve that remembers
When a loss is found, CUBIC stores the window as `W_max` and continues with 70% of it. Then the window follows a curve of **time**, not of round trips (RFC 9438):

```text
W(t) = 0.4 x (t - K)^3 + W_max        t in seconds, W in segments
K    = cube root of (W_max x 0.3 / 0.4)
```

`K` is the time that the curve needs to come back to `W_max`. With `W_max` = 100 the window starts at 70, and `K` is the cube root of 75, which is 4.2 seconds:

| Seconds after the loss | Window | Phase |
|---|---|---|
| 0 | 70 | Start |
| 1 | 87 | Fast return |
| 2 | 96 | Slowing down |
| 3 | 99 | Very careful, the last loss happened here |
| 4.2 | 100 | Flat |
| 6 | 102 | Searching for new space |
| 8 | 122 | Growing faster and faster |

Why this shape? The old limit is probably still there, so CUBIC goes back quickly and then waits near it. If nothing is lost, the path has changed, so it searches with growing speed.

Why time? Reno adds one segment per round trip. After a loss at 100 it needs 50 round trips: 1 second at 20 ms, but 10 seconds at 200 ms. The CUBIC curve is the same for both. On short paths the curve would be slower than Reno, so CUBIC also calculates what Reno would do and uses the larger value.

Two details:

- **Fast convergence.** If a loss comes before the window reached the old `W_max`, there is probably a new neighbour on the link. CUBIC then remembers a lower `W_max` (85% of the present window) to give up space sooner.
- **Slow start ends early.** Doubling until something breaks would lose many packets at once. Linux CUBIC watches the round trip, and leaves slow start when the delay begins to grow (HyStart).

## A real trace
I sent data over a simulated path on Linux 6.6: 20 Mbit/s, 50 ms, and a limited queue. I read `cwnd` and the round trip with `ss -ti`.

| Time | Event | `cwnd` | Round trip |
|---|---|---|---|
| 0.05 s | Slow start | 10 | 50 ms |
| 0.23 s | Three doublings | 80 | 60 ms |
| 0.25 s | Delay grows, slow start ends, **no loss** | 98 | 70 ms |
| 3.1 s | Queue full, first loss | 295 | 181 ms |
| 3.6 s | After the reduction | 220 | 144 ms |
| 5.1 s | On the curve | 267 | 166 ms |
| 7.6 s | Near the old maximum | 297 | 186 ms |
| 7.9 s | Next loss | 298 | 183 ms |

The formula with `W_max` = 295 gives about 268 segments two seconds after the loss and 294 after 4.5 seconds. The measured values are 267 and 297.

Now read the last column. The link never carried more than 20 Mbit/s, but the round trip grew from 50 to 186 ms. CUBIC did what it was built for: it filled the queue. Any video call on the same link now suffers from that delay. This is **bufferbloat**.

## BBR: measure, then pace
BBR keeps two measurements:

- **Bandwidth**: the highest delivery rate seen recently (bytes confirmed, divided by the time that took).
- **Minimum round trip**: the lowest value of the last 10 seconds, which is the path with an empty queue.

Their product is the size of the pipe. BBR sends at the measured bandwidth with **pacing**: the kernel puts small gaps between packets, so that they do not leave in one burst. The window is only a safety limit.

But the two values cannot be measured together. To see more bandwidth you must send faster and build a queue. To see the lowest delay the queue must be empty. So BBR changes between phases:

```flow
Startup > Drain > ProbeBW: down, cruise, refill, up > ProbeRTT > ProbeBW again
```

| Phase | Sending rate | Purpose |
|---|---|---|
| Startup | 2.77 x the estimate | Find the bandwidth. Ends when the rate no longer grows by 25% |
| Drain | 0.5 x | Empty the queue that Startup made |
| ProbeBW down | 0.90 x | Leave room for others |
| ProbeBW cruise | 1.0 x | The normal state |
| ProbeBW up | 1.25 x | Test whether there is more bandwidth |
| ProbeRTT | Window cut to half | For at least 200 ms, if the lowest round trip was not seen again for 10 s |

These numbers come from the IETF draft of November 2026 (`draft-ietf-ccwg-bbr-07`), which describes BBR version 3. Older drafts use 0.35 for Drain and a ProbeRTT about every 5 s. Mainline Linux still ships **version 1** under the name `bbr`, with other values. Version 1 does not react to loss, so it can cause many retransmissions on a path with a small queue. Version 3 lowers its limits when a round trip loses more than 2%.

## What random loss does to each
Suppose that radio noise, and not a full queue, destroys one packet in a thousand. CUBIC cannot see the difference. RFC 9438 gives the average window that results. With a round trip of 100 ms:

```bars
CUBIC, loss 1 in 100: 1.4 Mbit/s
CUBIC, loss 1 in 1,000: 4.4 Mbit/s
CUBIC, loss 1 in 10,000: 22 Mbit/s
```

The values are the RFC's 12, 38 and 187 segments of 1,460 bytes in each round trip. The speed of the link does not appear in the calculation at all. A 10 Gbit/s link with this loss still gives 4.4 Mbit/s for each connection. BBR measures what arrives, so a loss of 0.1% changes little.

## Choosing one
| Situation | Choice |
|---|---|
| Inside a data centre or one region | CUBIC is fine. Round trips are short and losses are rare |
| Large downloads to users far away or on mobile | Test BBR on the sending server |
| Small API answers | It hardly matters. Most answers end inside slow start |
| Many flows share a link with a very small queue | Test carefully. Look at retransmissions and at the other traffic |

```bash
sysctl net.ipv4.tcp_available_congestion_control
ss -tin state established | grep -oE 'cubic|bbr' | sort | uniq -c
```

The algorithm works on the **sender**. For downloads you change your server, not the client. It can be set for one socket, so a fair test is possible in one process:

```python
import socket

s = socket.socket()
s.setsockopt(socket.IPPROTO_TCP, socket.TCP_CONGESTION, b"cubic")   # b"bbr" if the module is loaded
print(s.getsockopt(socket.IPPROTO_TCP, socket.TCP_CONGESTION, 16).rstrip(b"\0"))
```

An idle connection also loses its speed. Linux halves the window for each RTO without traffic, down to the initial window (`tcp_slow_start_after_idle` is 1 by default). A warm pool saves the handshakes, but not always the slow start.

```real
Where: A company in Europe lets customers in Australia download reports of 200 MB. The round trip is about 280 ms. The server has a 10 Gbit/s connection and an idle CPU.
Problem: Customers get 2 Mbit/s and ask for "a bigger server". `ss -ti` on the server shows `cwnd` near 40 and `retrans` slowly growing. The path loses a small part of the packets, and CUBIC treats each loss as a full queue.
Fix: Put the files on a CDN, so that the long path is used once and the customer has a short one. For what must stay on the server, test BBR for half of the connections and compare download time and retransmissions.
Problem: A nightly copy between two offices makes voice calls bad, although the copy uses "only TCP". The copy fills the router's queue, and voice packets wait behind it for more than 100 ms.
Fix: Give the router a smart queue (`fq_codel` or `cake`) that separates flows and drops early, or limit the copy to a little less than the line speed.
Story: In 2019 Dropbox compared versions on its edge network. BBR version 2 lost about 4 times fewer packets than version 1, but still 2 times more than CUBIC. Its round trips were lower than with version 1 and still higher than with CUBIC. | https://dropbox.tech/infrastructure/evaluating-bbrv2-on-the-dropbox-edge-network
```


@@lesson The SYN queue and the accept queue, packet by packet
A client opens a connection with three messages: its SYN, the server's SYN-ACK, and a final ACK. The kernel handles them. Your program only takes the finished connection with `accept()`. Between the client's first packet and your `accept()` call, a new connection waits in two places inside the kernel. When either place is full, the server sends **no error**. This is why an overloaded server looks like a broken network.

```flow
SYN arrives > SYN queue: SYN_RECV > final ACK arrives > accept queue: ESTABLISHED > accept() > your code
```

| | SYN queue | Accept queue |
|---|---|---|
| Contains | A small request record: addresses, ports, both sequence numbers, options, timer | A complete socket with buffers |
| Size of one entry | About 300 bytes | Some kilobytes |
| State shown by `ss` | `SYN-RECV` | `ESTAB`, but with no process name |
| Leaves when | The final ACK arrives, or 5 resent SYN-ACKs get no answer (about 63 s) | Your program calls `accept()` |
| Usual reason for "full" | Flood, or replies are lost | The program is too slow or stopped |

## What the kernel checks for each packet
For every **SYN** to a listening port, Linux runs these checks in this order:

1. Is the SYN queue full? With `tcp_syncookies=1` answer with a cookie and store nothing. With 0, drop the SYN.
2. Is the **accept** queue full? Drop the SYN, and add 1 to `ListenOverflows`.
3. Otherwise store the record, send the SYN-ACK and start its timer.

For the **final ACK**:

1. Find the record (or check the cookie).
2. Is the accept queue full? **Ignore the ACK** and add 1 to `ListenOverflows`. The record stays in the SYN queue.
3. Otherwise build the full socket and put it in the accept queue.

What limits the SYN queue? Many texts say `tcp_max_syn_backlog`. In current kernels the first check compares it with the **listen backlog**, the same number that limits the accept queue. I sent 300 fake SYNs to a listener with a backlog of 64. The kernel kept 65 records and answered the other 235 with cookies. `tcp_max_syn_backlog` is an additional limit that matters when cookies are off.

## Experiment: a queue of two
On Linux 6.6 I opened a listener with `listen(2)` and never called `accept()`. Then clients connected one after the other. `ss` shows a queue of 3, because the kernel allows the limit plus one:

```text
State      Recv-Q Send-Q   Local Address:Port    Peer Address:Port
LISTEN     3      2        127.0.0.1:9000        0.0.0.0:*
SYN-SENT   0      1        127.0.0.1:53062       127.0.0.1:9000
```

Client 4 stays in `SYN-SENT`. Its SYN was dropped, so it tries again:

```seq
Client 4 -> Server: SYN (0 s)
note: Accept queue full, SYN dropped, ListenOverflows + 1
Client 4 -> Server: SYN again (1.0 s, 2.0 s, 3.1 s, 4.1 s, 5.1 s)
note: Now the program calls accept() three times
Client 4 -> Server: SYN again (7.1 s)
Server --> Client 4: SYN-ACK
Client 4 -> Server: ACK
```

There was space after 5.4 seconds, but the client got its connection only at 7.1 seconds, because it waits for its own timer. **The delay that users see is the client's retry timer, not your queue.** Kernels since 6.5 send the first retries one second apart. Older ones doubled from the start: 1, 3, 7, 15 seconds. Peaks in connect time at 1 and 3 seconds (on new kernels at 1, 2 and 3) are therefore a typical sign of this problem.

## The worse case: only the client is connected
Now five clients connect **at the same moment** over a path of 50 ms. All five SYNs arrive while the queue is empty, so all five get a SYN-ACK. The final ACKs come later, and only three fit.

```seq
Client 5 -> Server: SYN
Server --> Client 5: SYN-ACK
Client 5 -> Server: ACK
note: Queue is full now. The ACK is ignored
note: connect() has returned: client is ESTABLISHED, server is not
Client 5 -> Server: GET / (5 bytes)
Client 5 -> Server: same bytes at +0.27, +0.52, +1.0 and +2.1 s
note: The server stays silent the whole time
```

The client reports a successful connect and then a **read timeout**. Its log says "connected in 50 ms, no response", so people look for a slow query. The server log has no line for this client, because the program never saw it.

There is an even stranger form. In MySQL, SMTP and FTP the **server** speaks first. If the final ACK is lost and the server has forgotten the record, the client waits for a greeting and sends nothing. Without a read timeout it waits forever.

## Who chooses the limit?
The effective limit is the smaller of `net.core.somaxconn` (4096 since Linux 5.4, 128 before) and the number in the program:

| Program | Backlog it asks for |
|---|---|
| Python `socketserver` and `http.server` | 5 |
| Python `socket.listen()` without a number | 128 at most |
| Java `new ServerSocket(port)` | 50 |
| Node.js, Nginx on Linux | 511 |
| Go `net.Listen` | The value of `somaxconn` |

A Java service with 50 places meets a problem that a Go service with 4096 never sees. For Java write `new ServerSocket(port, 1024)`. In a framework look for "accept count" or "backlog".

## How large should it be?
The queue holds arrivals while the program is busy, so think in time:

**backlog = new connections per second x longest pause of the accept loop**

With 2,000 connections per second and a garbage collection pause of 200 ms, 400 arrive during the pause. A backlog of 50 loses most of them, and 1,024 is comfortable. But if the program can accept only 1,800 per second, **no** size is enough. The queue will be full after some seconds, and every client in it waits longer. A queue of 4,096 that is served at 1,800 per second means 2.3 seconds of waiting before your code even starts.

```bash
ss -ltn 'sport = :8080'                      # Recv-Q = waiting now, Send-Q = the limit
nstat -az TcpExtListenOverflows TcpExtListenDrops TcpExtTCPReqQFullDoCookies
ss -tan state syn-recv | wc -l
```

`ListenOverflows` counts a full accept queue. `ListenDrops` contains those and other drops of new connections. `TCPReqQFullDoCookies` counts cookies that were sent because the SYN queue was full. All of them are counted since boot and for the whole machine (or container), so watch the **change**.

One setting looks attractive: `tcp_abort_on_overflow=1` sends a RST in place of silence. Clients then fail fast, but a burst of 100 ms, which a retry would have hidden, becomes visible errors. The kernel documentation advises it only if you are sure that the program cannot be made faster.

```real
Where: A ticket shop runs a Java service behind a load balancer. At 10:00 a concert goes on sale, and the balancer opens many new connections at once.
Problem: The balancer reports connect times of exactly 1 and 3 seconds, and some 504 errors. CPU is at 40% and the service log shows only fast requests. The backlog is 50, and each garbage collection of 80 ms fills it.
Fix: `nstat` shows `ListenOverflows` growing at 10:00. Raise the backlog to 1,024, and let the balancer keep connections open, so that a burst of users is not a burst of handshakes.
Problem: After that change the errors stop, but p99 stays high for minutes. All workers wait for a database, so accepted requests only stand in a longer line.
Fix: Do not raise the number again. Limit the number of requests in work, answer 503 early when the limit is reached, and repair the database call.
Story: Evan Jones found MySQL test clients that waited forever. About 200 clients connected at once, the queue overflowed, and the server switched to SYN cookies. When the final ACK of a client was lost, the server knew nothing about it, and the client waited for a greeting that never came. | https://www.evanjones.ca/tcp-stuck-connection-mystery.html
```


@@lesson Socket options, and one careful client in Python, Java and C
A socket has about thirty switches. Defaults are made for a file copy between two honest machines, not for a service that must answer in 200 ms. This lesson sorts the important switches by the moment at which they act, and then builds the same client three times.

```layers
Before connect or listen | SO_REUSEADDR, SO_REUSEPORT, SO_RCVBUF, bind to a source address
During the handshake | connect timeout, TCP_FASTOPEN, TCP_DEFER_ACCEPT
While data moves | TCP_NODELAY, TCP_QUICKACK, buffers, TCP_NOTSENT_LOWAT
When the peer is silent | read timeout, SO_KEEPALIVE, TCP_USER_TIMEOUT
At the end | shutdown, SO_LINGER
```

## The options that matter
| Option | Default on Linux | What it changes | Typical mistake |
|---|---|---|---|
| `TCP_NODELAY` | Off | Small writes leave at once | Turning it on and still writing header and body in two calls |
| `SO_KEEPALIVE` | Off | Probes an idle connection | Leaving the first probe at 2 hours |
| `TCP_KEEPIDLE`, `TCP_KEEPINTVL`, `TCP_KEEPCNT` | 7200 s, 75 s, 9 | Times of those probes for this socket | Setting them without `SO_KEEPALIVE` |
| `TCP_USER_TIMEOUT` | Off | Longest time that sent data may stay unconfirmed | Believing that keepalive covers this case. It does not, because keepalive works only on idle connections |
| `SO_RCVBUF`, `SO_SNDBUF` | Automatic | Fixed buffer size. The kernel doubles your number | Setting them "for speed", which stops automatic growth |
| `TCP_NOTSENT_LOWAT` | No limit | Limits data that waits in the kernel but is not sent yet | Not knowing it. Without it, old data waits in front of new data |
| `SO_LINGER` with 0 seconds | Off | `close()` sends RST and drops unsent data | Using it to "remove TIME_WAIT" and losing the end of answers |
| `SO_REUSEPORT` | Off | Several sockets listen on one port | See below |

**The send buffer hides trouble.** I connected to a program that never reads, and called `send()` until it would block. The kernel accepted 2.7 MB. For all of that `send()` reported success, and nothing had been read. So a "successful" write says nothing about the peer, and a slow client can hold megabytes in your kernel. With 10,000 slow clients that is 27 GB.

## Two options with similar names
`SO_REUSEADDR` and `SO_REUSEPORT` behave differently on each system. I tried to bind two listening sockets to the same address and port:

| Both sockets set | Linux 6.6 | Windows 11 |
|---|---|---|
| Nothing | Error: address in use | Error: address in use |
| `SO_REUSEADDR` | Error: address in use | **Both succeed** |
| `SO_REUSEPORT` | Both succeed | Does not exist |

- On **Linux**, `SO_REUSEADDR` only allows binding while old connections are in TIME_WAIT. Every server should set it.
- On **Windows**, it allows a second program to take the port, and Microsoft calls the result indeterminate. Do not set it there. `SO_EXCLUSIVEADDRUSE` protects a server.
- `SO_REUSEPORT` on Linux gives each socket its **own accept queue**. The kernel picks one with a hash of the addresses and ports. All sockets must belong to the same user, so another user cannot steal traffic.

With one shared accept queue, a free worker takes the next connection. With `SO_REUSEPORT` the load is spread evenly, but a connection that was hashed to a blocked worker waits, although others are idle. When a worker stops, the connections in its queue are lost.

## Ports for outgoing connections
A client port is chosen at one of two moments, and that changes the limit. I allowed only 100 local ports and opened connections until an error came:

| How the port was chosen | To server A | Then to server B | Error |
|---|---|---|---|
| By `connect()` | 100 | 100 more | `EADDRNOTAVAIL` |
| By `bind()` to a source address, port 0 | 100 | **0** | `EADDRINUSE` |
| The same with `IP_BIND_ADDRESS_NO_PORT` | 100 | 100 more | `EADDRNOTAVAIL` |

At `bind()` the kernel does not know the destination yet, so it must reserve a port for all destinations. Proxies that bind to a source address meet this limit first. The option `IP_BIND_ADDRESS_NO_PORT` delays the choice until `connect()`.

## The same client three times
The task: connect, send one message with a 4-byte length, read one answer, and never take longer than the caller allows. All three versions handle five things that short examples leave out:

1. A separate limit for the connect.
2. One **total** deadline. A timeout for each read is not enough: a peer that sends one byte every second would never reach it.
3. Partial reads and writes.
4. A maximum size for the answer.
5. Closing the socket on every path.

```python
import socket, struct, time

def call(host, port, body, connect_s=1.0, total_s=2.0):
    end = time.monotonic() + total_s
    with socket.create_connection((host, port), timeout=connect_s) as s:
        s.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        s.setsockopt(socket.SOL_SOCKET, socket.SO_KEEPALIVE, 1)
        for name, value in (("TCP_KEEPIDLE", 60), ("TCP_KEEPINTVL", 10), ("TCP_KEEPCNT", 3)):
            s.setsockopt(socket.IPPROTO_TCP, getattr(socket, name), value)
        s.settimeout(max(0.001, end - time.monotonic()))   # what is left after the connect
        s.sendall(struct.pack("!I", len(body)) + body)     # one write: header and body
        size = struct.unpack("!I", read_exactly(s, 4, end))[0]
        if size > 1_000_000:
            raise ValueError("reply too large")
        return read_exactly(s, size, end)

def read_exactly(s, n, end):
    data = b""
    while len(data) < n:
        left = end - time.monotonic()
        if left <= 0:
            raise TimeoutError("total deadline reached")
        s.settimeout(left)                                 # shrinks with every read
        part = s.recv(n - len(data))
        if not part:
            raise ConnectionError(f"closed after {len(data)} of {n} bytes")
        data += part
    return data
```

```java
import java.io.*;
import java.net.*;
import jdk.net.ExtendedSocketOptions;

public class Client {
    static byte[] call(String host, int port, byte[] body, int connectMs, int totalMs) throws IOException {
        long end = System.nanoTime() + totalMs * 1_000_000L;
        try (Socket s = new Socket()) {
            s.setOption(StandardSocketOptions.TCP_NODELAY, true);
            s.setOption(StandardSocketOptions.SO_KEEPALIVE, true);
            s.setOption(ExtendedSocketOptions.TCP_KEEPIDLE, 60);
            s.setOption(ExtendedSocketOptions.TCP_KEEPINTERVAL, 10);
            s.setOption(ExtendedSocketOptions.TCP_KEEPCOUNT, 3);
            s.connect(new InetSocketAddress(host, port), connectMs);
            var out = new DataOutputStream(new BufferedOutputStream(s.getOutputStream()));
            out.writeInt(body.length);                 // big endian, like "!I" in Python
            out.write(body);
            out.flush();                               // header and body leave together
            int size = new DataInputStream(new ByteArrayInputStream(readExactly(s, 4, end))).readInt();
            if (size < 0 || size > 1_000_000) throw new IOException("bad length " + size);
            return readExactly(s, size, end);
        }
    }

    static byte[] readExactly(Socket s, int n, long end) throws IOException {
        byte[] data = new byte[n];
        for (int got = 0; got < n; ) {
            long left = (end - System.nanoTime()) / 1_000_000;
            if (left <= 0) throw new SocketTimeoutException("total deadline reached");
            s.setSoTimeout((int) left);                // limit for the next read only
            int k = s.getInputStream().read(data, got, n - got);
            if (k < 0) throw new EOFException("closed after " + got + " of " + n + " bytes");
            got += k;
        }
        return data;
    }

    public static void main(String[] a) throws Exception {
        for (String m : new String[]{"echo", "drip me slowly", "silent"}) {
            long t = System.nanoTime();
            String r;
            try { r = new String(call("127.0.0.1", 9100, m.getBytes(), 1000, 2000)); } catch (IOException e) { r = e.toString(); }
            System.out.println(m + " -> " + r + " " + (System.nanoTime() - t) / 1_000_000 + " ms");
        }
    }
}
```

```c
#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <netinet/tcp.h>
#include <poll.h>
#include <string.h>
#include <sys/socket.h>
#include <time.h>
#include <unistd.h>

static long now_ms(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return t.tv_sec * 1000L + t.tv_nsec / 1000000;
}

/* Wait until the socket is ready, but never longer than the deadline. */
static int wait_for(int fd, short what, long end) {
    for (;;) {
        long left = end - now_ms();
        struct pollfd p = { .fd = fd, .events = what };
        int r = left > 0 ? poll(&p, 1, (int)left) : 0;
        if (r > 0) return 0;
        if (r == 0) { errno = ETIMEDOUT; return -1; }
        if (errno != EINTR) return -1;                 /* EINTR: a signal, try again */
    }
}

static int move_all(int fd, char *buf, size_t n, int sending, long end) {
    for (size_t done = 0; done < n; ) {
        ssize_t k = sending ? send(fd, buf + done, n - done, MSG_NOSIGNAL)
                            : recv(fd, buf + done, n - done, 0);
        if (k > 0) { done += (size_t)k; continue; }    /* a partial read or write is normal */
        if (k == 0) { errno = ECONNRESET; return -1; } /* the peer closed too early */
        if (errno == EINTR) continue;
        if (errno != EAGAIN && errno != EWOULDBLOCK) return -1;
        if (wait_for(fd, sending ? POLLOUT : POLLIN, end)) return -1;
    }
    return 0;
}

/* Returns the reply length, or -1 with errno set. */
int call(const char *ip, int port, const char *body, size_t len, char *reply, size_t cap,
         int connect_ms, int total_ms) {
    long start = now_ms(), end = start + total_ms;
    struct sockaddr_in a = { .sin_family = AF_INET, .sin_port = htons((uint16_t)port) };
    if (inet_pton(AF_INET, ip, &a.sin_addr) != 1) { errno = EINVAL; return -1; }
    int fd = socket(AF_INET, SOCK_STREAM | SOCK_NONBLOCK | SOCK_CLOEXEC, 0), on = 1, result = -1;
    if (fd < 0) return -1;
    setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &on, sizeof on);
    unsigned dead_ms = 5000;                           /* unacknowledged data: give up after 5 s */
    setsockopt(fd, IPPROTO_TCP, TCP_USER_TIMEOUT, &dead_ms, sizeof dead_ms);

    if (connect(fd, (struct sockaddr *)&a, sizeof a) < 0) {
        int err = 0; socklen_t sz = sizeof err;
        if (errno != EINPROGRESS || wait_for(fd, POLLOUT, start + connect_ms)) goto done;
        getsockopt(fd, SOL_SOCKET, SO_ERROR, &err, &sz);   /* the real result of connect */
        if (err) { errno = err; goto done; }
    }
    uint32_t head = htonl((uint32_t)len);
    char out[4 + 1024];
    if (len > 1024) { errno = EMSGSIZE; goto done; }
    memcpy(out, &head, 4);
    memcpy(out + 4, body, len);
    if (move_all(fd, out, 4 + len, 1, end) || move_all(fd, (char *)&head, 4, 0, end)) goto done;
    uint32_t size = ntohl(head);
    if (size > cap) { errno = EMSGSIZE; goto done; }
    if (move_all(fd, reply, size, 0, end) == 0) result = (int)size;
done:;
    int saved = errno;                                 /* close() may overwrite errno */
    close(fd);
    errno = saved;
    return result;
}
```

I ran all three against a test server on one machine, with a total limit of 2 seconds:

```text
echo                              -> the answer, in a few milliseconds
one byte every 0.5 s              -> timeout after 2.0 s
no answer at all                  -> timeout after 2.0 s
port with no listener (Python, C) -> connection refused at once
address that never answers (same) -> timeout after 1.0 s, the connect limit
```

The second line is the important one. With a simple 2-second read timeout, each byte would restart the clock and the call would take 9 seconds:

```timeline
unit s
Peer: 0-9! one byte every 0.5 s
Timeout for each read: 0-9! starts again and again
Total deadline: 0-2 ends the call
step 0.5 The first byte arrives. The timeout for each read starts again at 2 seconds. The total deadline does not.
step 1 The next byte, and a new start. This timeout can never end while the peer sends something.
step 2 The total deadline is reached. The careful client closes the socket and reports an error.
step 9 The client without a total deadline has its whole answer only now. Its thread was busy for 9 seconds.
```

Two things are still outside these limits: the name lookup in Python and Java, and a blocked write in Java.

## What differs between the languages
| Point | Python | Java | C |
|---|---|---|---|
| Default timeout | None, waits forever | 0, which means forever | None |
| Timeout applies to | One call (`sendall` as a whole) | One `read()`. Writes have **no** timeout | What you build with `poll` |
| Name with several addresses | `create_connection` tries each, with the timeout **for each** | `InetSocketAddress` keeps the first one | You loop over `getaddrinfo` |
| Write to a closed connection | `BrokenPipeError` | `IOException` | The signal `SIGPIPE` ends the process, unless you use `MSG_NOSIGNAL` |
| Forgotten `close()` | Closed when the object is freed, at some time | Leaks until garbage collection, or longer | Leaks until the process ends |
| End of stream | `recv` returns `b""` | `read` returns -1 | `recv` returns 0 |

- **Python**: use `with`. A `TimeoutError` in the middle of a message leaves the stream at an unknown position, so close the connection and never return it to a pool.
- **Java**: a blocked write can hang for minutes if the peer stops reading, since `setSoTimeout` covers only reads. Close the socket from another thread, or use a client such as `java.net.http.HttpClient` with a request timeout.
- **C**: check **every** return value. `errno` changes with each call, so save it before `close()`. `EINTR` means that a signal arrived, and is not a network error.

For thousands of connections in one process you would not use a blocking call for each. The lesson "I/O models: from the network card to your code, and epoll inside" in the concurrency topic continues there. More on sockets in C is in "Systems programming: files, sockets, processes and signals" in the C topic.

```real
Where: A map service in Java calls a small routing server written in C++. Both were tested with fast local machines.
Problem: One evening all 200 Java threads hang in a socket write. The C++ side stopped reading because of a deadlock. The team had set `setSoTimeout(2000)` and believed that nothing could wait longer than 2 seconds.
Fix: Use a client library with a timeout for the whole request, because a plain Java socket has no limit for writes and Java does not offer `TCP_USER_TIMEOUT`. Limit how many threads may use one dependency, so that the other pages stay alive.
Problem: The C++ server sometimes ends without a crash report. Its exit code is 141, which is 128 + 13, and signal 13 is `SIGPIPE`. A client closed early, and the next `send()` killed the server.
Fix: Use `MSG_NOSIGNAL` for each `send()`, or ignore `SIGPIPE` once at start. Then `send()` returns -1 with `EPIPE`, and only that client is closed.
Story: Cloudflare tested Nginx with several listening models. With one shared queue the busiest worker used about 30% CPU and the last almost none. With `SO_REUSEPORT` the range was 9.3% to 13.2%, but latency varied far more, because connections waited behind busy workers. | https://blog.cloudflare.com/the-sad-state-of-linux-socket-balancing/
```

@@quiz
? Your server shows thousands of CLOSE_WAIT sockets that keep growing. What is wrong?
- Clients are too slow
+ Your application is not closing sockets after the peer closed
- The kernel needs a shorter TIME_WAIT
- A SYN flood is in progress
! CLOSE_WAIT means the peer sent FIN and the kernel is waiting for your code to call close().
? What does flow control protect?
- Routers from overload
+ The receiver from being sent more than it can buffer
- Packets from being read by others
- The DNS resolver
! The advertised receive window protects the receiver. Congestion control protects the network.
? You send two 100-byte messages over TCP. What can the receiver read?
- Always two reads of 100 bytes
- Always one read of 200 bytes
+ Any split of the 200 bytes, in order
- The messages in either order
! TCP is a byte stream with no message boundaries, so the app needs framing.
? How many round trips does the TCP handshake take before the client can send data?
- 0
+ 1
- 2
- 3
! SYN out, SYN-ACK back is one round trip. The client can send data along with its ACK.
? Which side normally enters TIME_WAIT?
- Always the server
- Always the client
+ The side that closes first
- Both sides
! The active closer waits, so delayed packets cannot corrupt a new connection on the same tuple.
? What problem does QUIC solve that HTTP/2 over TCP has?
- Large headers
- Lack of encryption
+ One lost packet blocking all streams
- Too few status codes
! TCP must deliver in order, so a loss stalls every stream. QUIC streams are independent.
? With a 64 KB window and a 100 ms round trip, roughly what is the maximum throughput?
- 640 Mbit/s
- 64 Mbit/s
+ 5 Mbit/s
- 0.5 Mbit/s
! 64 KB per 0.1 s is 640 KB/s, or about 5 Mbit/s.
? What triggers fast retransmit?
- A zero window
+ Three duplicate ACKs
- A FIN packet
- A DNS timeout
! Duplicate ACKs show that later data arrived but one segment is missing.
? A load balancer returns occasional 502s on reused backend connections. What is a likely cause?
- The DNS TTL is too high
+ The backend's keep-alive timeout is shorter than the balancer's
- The client sent too many cookies
- UDP is disabled
! The backend closes an idle connection just as the balancer reuses it. The backend timeout should be longer.
? Which workload suits UDP best?
- Money transfer
- File download
+ Live voice call
- Database replication
! A late audio packet is useless, so retransmitting it only adds delay.
? A TCP segment carries bytes 2001 to 3000 and all earlier data has arrived. Which acknowledgement number is returned?
- 2001
- 3000
+ 3001
- 1000
! The acknowledgement number is the next byte expected, so it is one more than the last byte received.
? A client sends SYN with seq=700. What does the server put in the ack field of its SYN-ACK?
- 700
+ 701
- 1
- 699
! SYN uses up one sequence number even though it carries no data.
? What does accept() return on a server?
- The same listening socket, now marked as busy
- The first bytes that the client has sent
+ A new socket that belongs to one client connection
- A new local port chosen for that client
! The listening socket stays open. Each accepted client gets its own socket, and all share the server port.
? Your client logs "connection refused" at once. What most likely happened?
- A firewall between the two hosts silently dropped the SYN
+ The host replied with RST because nothing listens on the port
- The server accepted, then the read timed out
- The TLS certificate was rejected
! A silent drop gives a timeout. An instant refusal means that a RST came back.
? A send() call returns success. What do you know for certain?
- The remote application has processed the data
- The remote kernel has received and acknowledged the data
+ The data was copied to the local kernel buffer
- The data has left the network card
! TCP sends later and on its own schedule. Only an application-level reply proves processing.
? What does a server save by using SYN cookies during a flood?
+ Memory for each half-open connection
- Network bandwidth used by the incoming SYN packets
- The need to send a SYN-ACK reply
- CPU time used to encrypt the data
! The state is encoded in the server's sequence number, so nothing is stored until a valid ACK arrives.
? What is the TCP MSS on a 1500-byte MTU with IPv4 and no options?
- 1500 bytes
- 1480 bytes
+ 1460 bytes
- 1440 bytes
! Subtract 20 bytes for IPv4 and 20 for TCP. The IPv6 value is 1440.
? How much data must be in flight to fill a 100 Mbit/s path with a 40 ms round trip?
- 50 KB
+ 500 KB
- 4 MB
- 40 MB
! 100,000,000 x 0.04 = 4,000,000 bits, which is 500,000 bytes.
? Small requests over a VPN work, but large downloads hang after the handshake. What should you suspect first?
- A full accept queue on the server
- A DNS record that points to the wrong server address
+ An MTU problem with ICMP messages blocked
- Too many sockets in TIME_WAIT
! Small packets fit. Large ones are dropped, and the message that would tell the sender is filtered.
? In tcpdump, what does Flags [S.] mean?
- SYN sent twice
+ SYN and ACK together
- SYN with an error
- A stopped connection
! The dot stands for ACK, so this is the second step of the handshake.
? Why can a QUIC connection survive a move from Wi-Fi to mobile data?
- UDP packets keep the old source address
- The phone keeps both networks open forever
- DNS sends the client to a new server
+ The connection is identified by a connection ID
! TCP is tied to the address and port pair. QUIC identifies the connection by ID and validates the new address.
? The advertised window is zero and the update that reopens it is lost. How does TCP recover?
- The receiver sends RST after a minute
+ The sender sends window probes
- Both sides repeat the handshake
- The sender ignores the window
! A probe makes the receiver answer with its current window, so the two sides do not wait forever.
? Host A is in FIN_WAIT_2 for a long time. What does that say about host B?
- B never received the FIN from A
- B is still waiting for the last step of the handshake
+ B acknowledged the FIN but has not closed its side
- B has already left TIME_WAIT
! B is in CLOSE_WAIT. Its application still has to close the socket.
? Which statement about a lost UDP datagram is correct?
- The kernel sends it again after a timeout
- The receiver's kernel asks for it again
- The sender always gets an ICMP error message
+ Nothing happens unless the application handles it
! UDP has no acknowledgement. The application needs its own timeout and retry if the data matters.
? A load test uses 50 users who wait for each answer. Every answer takes 200 ms. What is the highest rate this test can create?
- 50 requests per second
+ 250 requests per second
- 1,000 requests per second
- There is no limit, because the users send at the same time
! Each user sends 1 / 0.2 = 5 requests per second, and 50 x 5 = 250. A closed test can never go faster, so it can hide overload.
? One worker needs 10 ms per request. Why is p99 far above 10 ms at 90 requests per second?
- The CPU becomes slower when it is busy
- TCP resends 1% of the requests
+ Requests arrive unevenly and wait in line
- The work for each request grows with the load
! The worker can do 100 per second. Near this limit, random groups of requests create a queue, and waiting becomes the largest part of the time.
? You raise net.core.somaxconn from 4096 to 16384, but the accept queue limit of your program stays at 511. Why?
+ The program passes 511 to listen(), and the smaller value wins
- The new value is used only after the SYN queue is full
- The setting works only for UDP sockets
- The accept queue is limited by the number of ports
! The limit is the minimum of the listen() argument and somaxconn. Change the program's setting too.
? A raw-socket HTTP server receives two complete requests in one read. What must it do?
- Answer the second one first, because it is newer
- Close the connection, because this is not allowed
- Handle the first and ignore the remaining bytes
+ Handle the first, then loop over the bytes that remain
! TCP is a byte stream, so one read can contain several messages. The rest of the buffer belongs to the next request.
? Why must Content-Length be calculated from bytes and not from the length of the string?
- Strings also contain the header length
+ Some characters need more than one byte in UTF-8
- TCP adds padding to short strings
- Browsers count each line break twice
! For example, é is one character but two bytes in UTF-8. A length that is too small cuts the body.
? What does a larger jitter buffer give you in a voice call?
- Less delay, but more lost packets
- Better compression of the sound
+ Fewer late packets, but more delay
- Lost packets are sent again in time
! Waiting longer lets slow packets arrive before their playing time, but each side hears the other later.
? Why does UDP hole punching need both sides to send?
+ Each NAT opens a way back only after a packet has gone out
- UDP needs a handshake with two messages
- The STUN server forwards only the second packet
- Each side must encrypt the address of the other
! The outgoing packet creates the mapping in the sender's own NAT. After that, packets from the other side can pass.
? Hole punching fails because one NAT uses a different public port for each destination. What is the normal solution?
- Ask the STUN server again with a longer timeout
- Send larger packets, so that the NAT keeps the port
- Change the private IP address of the client
+ Send the traffic through a relay (TURN) server
! The port that STUN saw is not the port used for the other player. A relay has a public address that both sides can reach.
? A client sends a request that fits in one TCP segment. The segment is lost. The round trip is 1 ms. Why does the client on Linux wait about 200 ms before it sends again?
- The receiver must send three duplicate ACKs first, and it sends them slowly
- The congestion window is zero until the server answers
+ No later segment exists as evidence, and the timer has a floor of about 200 ms
- Nagle's algorithm holds the copy back until more data is written
! With one segment in flight there is nothing after it, so there are no SACKs. Only a timer can help, and the variation part of the Linux timer does not go below 200 ms.
? The receiver has bytes 1 to 3000 and 4001 to 7000. What does its ACK look like?
+ ack=3001 with SACK 4001-7001
- ack=7001 with SACK 3001-4001
- ack=3001 with SACK 3001-4001
- ack=4001 with SACK 4001-7000
! The ACK number is the next byte that is missing. SACK lists what has arrived, and the right edge is the byte after the end of the block.
? CUBIC loses a packet when its window is 200 segments. What does it do next?
- It continues with 100 segments and adds one segment in each round trip
- It starts again at 10 segments and doubles until the next loss
- It keeps 200 segments and only makes the gaps between packets longer
+ It continues with about 140, returns quickly, and gets careful near 200
! CUBIC keeps 70% and follows a cubic curve of time. The curve is flat around the old maximum, because the last loss happened there.
? A path has a 100 ms round trip and loses one packet in a thousand at random. The link is upgraded from 1 to 10 Gbit/s. What does one CUBIC connection gain?
- About ten times the speed
+ Almost nothing, because loss and round trip limit it
- About three times the speed, because of the cube root
- It gets slower, because a fast link loses more bytes
! The average window depends on the loss rate and the round trip. At this loss it is about 38 segments, or 4.4 Mbit/s, on any link that is faster than that.
? A client logs "connected in 40 ms" and then a read timeout. The server has no trace of the request. The accept queue was full. What happened?
- The server sent a RST, and the client library hid it
- The SYN was dropped, so the connect time is wrong
+ The kernel ignored the final ACK, so only the client believes in the connection
- The request was stored in the SYN queue and will be answered later
! The client is ESTABLISHED as soon as it gets the SYN-ACK. The server ignores the final ACK when the accept queue is full, and its program never sees the connection.
? A service can accept 1,000 connections per second, and 1,200 arrive every second, all day. What does a larger backlog do?
+ It makes clients wait longer, and the queue still overflows
- It removes the overflow, because the queue absorbs the difference
- It lets the program accept faster
- It moves the waiting clients to the SYN queue, where they cost nothing
! A queue helps with short bursts. If arrivals are always faster than the service, any queue fills up, and its length only adds waiting time.
? A client sets a read timeout of 2 seconds. The server sends one byte every second and never finishes. What happens?
- The call fails after 2 seconds
- The call fails after 4 seconds, because the kernel adds a retry
+ The call can run without end, because each byte restarts the timeout
- The kernel closes the connection, because the window is too small
! A socket timeout limits one read. Only a total deadline, checked before each read, limits the whole call.
? Two processes on Windows both set SO_REUSEADDR and bind to the same port. What is true?
- The second bind always fails, as on Linux
+ Both can succeed, and it is not defined who receives a connection
- Windows balances connections evenly between them
- The first process is stopped by the system
! On Windows this option allows sharing or taking over a port. Use SO_EXCLUSIVEADDRUSE for a server. On Linux the option only helps with sockets in TIME_WAIT.
@@qa
? {0-1*} Why is the TCP handshake three-way and not two-way?
! Both sides need their initial sequence number acknowledged. With two messages the server would not know that the client received its number, and an old duplicate SYN could open a connection nobody wants.
? {1-2*} Explain flow control and congestion control.
! Flow control matches the sender to the receiver's free buffer with an advertised window. Congestion control matches the sender to the network's capacity with a congestion window that grows with success and shrinks on loss. The sender uses the smaller of the two.
? {2-3} Can a server handle more than 65,535 connections on one port?
! Yes. A connection is identified by source and destination IP and port, so clients differ by their own address and port. The real limits are file descriptors, memory and CPU. The port limit applies to one client IP connecting to one destination IP and port.
? {2-3*} How do you deal with a lot of TIME_WAIT sockets?
! First, it is normal and cheap. If it causes port exhaustion, reuse connections through keep-alive and pooling. Widening `ip_local_port_range` or setting `tcp_tw_reuse=1` for outgoing connections can help. On current Linux kernels its default is 2, which means loopback traffic only. It does nothing for incoming connections. Avoid hacks that remove the protection.
? {2-3} Why do services set separate connect and read timeouts?
! They detect different failures. A connect should finish in about one round trip, so a short limit finds dead hosts fast. A read limit must allow for real processing time. One combined value is too long for the first or too short for the second.
? {2-3} How would you add reliability on top of UDP?
! Add sequence numbers, acknowledgements, retransmission timers, a receive window and congestion control. That is roughly QUIC, so use QUIC unless you have a special need.
? {0-1*} What is the difference between TCP and UDP? Give an example of each.
! TCP is connection-oriented. It does a handshake, numbers every byte, resends lost data, delivers in order, and controls its speed. UDP just sends separate datagrams. It has no handshake, no retransmission and no ordering, so its header is 8 bytes instead of at least 20.

Use TCP when every byte matters: web pages over HTTP/1.1 and HTTP/2, SSH, databases, file transfer. Use UDP when speed matters more than a lost packet, such as live voice and games, or for a short question and answer such as DNS.

One more difference shows depth: TCP is a byte stream with no message boundaries, while UDP keeps each message separate.
? {0-1*} Walk me through the TCP three-way handshake.
! There are three steps.

1. The client sends **SYN** with a starting sequence number, say x. It is now in SYN_SENT.
2. The server replies with **SYN-ACK**. It sends its own number y, and acknowledges x + 1. It is in SYN_RECEIVED.
3. The client sends **ACK** for y + 1. Both sides become ESTABLISHED.

After this, both sides know that packets travel in both directions, and both starting numbers are confirmed. They also agree on options such as MSS, window scaling and SACK. It costs the client one round trip before it can send data, which is why we reuse connections.
? {0-1*} What is a port number, and what are the port ranges?
! An IP address finds the machine. A port finds the program on that machine. It is a 16-bit number, from 0 to 65,535.

| Range | Name | Example |
|---|---|---|
| 0 to 1023 | Well-known | 22 SSH, 53 DNS, 80 HTTP, 443 HTTPS |
| 1024 to 49151 | Registered | 3306 MySQL, 5432 PostgreSQL |
| 49152 to 65535 | Dynamic or ephemeral | Chosen by the OS for a client |

These are the official ranges. Linux by default picks client ports from 32768 to 60999. TCP and UDP ports are separate, so TCP 53 and UDP 53 can both be in use.
? {0-1*} What is a socket, and how is it different from a port?
! A port is only a number. A socket is an endpoint that a program uses to communicate, given by the operating system as a file descriptor.

A connected TCP socket is tied to four values: local IP, local port, remote IP and remote port. So many sockets can share one port. A web server listening on 443 with 5,000 clients has one listening socket and 5,000 connected sockets, all using local port 443.

A simple comparison: the port is the office phone number, and each socket is one call in progress.
? {0-1*} When would you choose UDP even though it is unreliable?
! I choose UDP in three cases.

- **Late data is useless.** In a voice call or a fast game, a packet that arrives after 300 ms has no value. Resending it would only delay the newer data.
- **The exchange is tiny.** A DNS query is one packet out and one back. A TCP handshake would add a round trip.
- **I need one-to-many delivery**, or I build on a protocol such as QUIC that adds its own reliability.

I would also mention the cost: the application must handle loss, duplicates, order and sending speed. For most business applications TCP is the better default. Recorded video streaming, for example, normally uses HTTP, not raw UDP.
? {0-1} What do connection-oriented and connectionless mean?
! Connection-oriented means both sides set up shared state before data moves, and remove it afterwards. In TCP that state includes sequence numbers, windows and timers. It is not a physical line. Routers in the middle do not need to know about it.

Connectionless means that each message stands alone. With UDP the sender does not check whether the receiver exists. IP itself is connectionless too: packets of one TCP connection may take different paths, and TCP puts them back in order.
? {0-1*} How is a TCP connection closed?
! Each direction is closed separately, so the usual close has four messages.

1. A sends FIN: "I have no more data".
2. B sends ACK. B can still send its remaining data.
3. B sends its own FIN when it is finished.
4. A sends the last ACK and stays in TIME_WAIT for a while.

If B has nothing left to send, it can combine its ACK and FIN, so a capture may show three messages. A RST is different. It ends the connection immediately and data still in the buffers can be lost.
? {0-1} What are the main parts of a TCP segment?
! A header and the data. The header is 20 bytes without options. The important fields are source and destination port, sequence number, acknowledgement number, flags, window size and checksum. Options such as MSS, SACK and window scaling can add up to 40 bytes.

The ports select the application, the numbers give order and reliability, the window gives flow control, and the checksum detects damage. IP addresses are not in this header. They are in the IP packet around it.
? {0-1*} Can you write a basic TCP server and explain the steps?
! The steps are: create a socket, bind it to a port, listen, accept a client, read and write, then close. Here is an echo server in Python:

```python
import socket

with socket.create_server(("127.0.0.1", 5000)) as server:   # socket + bind + listen
    while True:
        conn, addr = server.accept()       # new socket for this client
        with conn:                         # closes it even after an error
            conn.settimeout(10)
            try:
                while data := conn.recv(4096):   # empty bytes: peer closed
                    conn.sendall(data)
            except OSError as err:
                print("client failed:", addr, err)
```

I would then name its limits. It serves one client at a time, so a real server uses threads or an event loop. And `recv()` can return part of a message, so a real protocol needs framing. Also, `sendall` is used because plain `send` may write only some of the bytes.
? {1-2*} How do sequence and acknowledgement numbers work?
! Each byte in the stream has a number. A segment carries the number of its first byte. The receiver answers with the number of the **next** byte it wants.

For example, a segment with seq=1001 and 100 bytes covers 1001 to 1100. The reply is ack=1101.

These numbers give four things: the receiver can put data in order, drop duplicates, notice gaps, and tell the sender what arrived. ACKs are cumulative, so a lost ACK is covered by the next one. SYN and FIN also use one number each. The starting number is chosen to be unpredictable, which makes it hard for an outsider to inject packets.
? {1-2*} What happens when a packet is lost in TCP?
! The sender finds out in one of two ways.

- **Duplicate ACKs**: later segments arrive, so the receiver keeps repeating the same ACK number. After three duplicates the sender resends the missing part at once. This is fast retransmit.
- **Timeout**: no useful ACK arrives before the retransmission timer ends. The sender resends and doubles the timer for the next try.

With SACK the receiver also lists the ranges it has, so only the gap is sent again. The sender treats loss as congestion and lowers its congestion window. A timeout is more serious than duplicate ACKs, so the window drops much further. Meanwhile, the application sees only a delay, not an error, unless the retries finally fail.
? {1-2*} Explain the TCP sliding window.
! The sender may have several segments in flight without waiting for each ACK. The amount is limited by the window that the receiver advertises. When data is acknowledged and the application reads it, the window moves forward and new bytes may be sent.

Example: window 4,000 bytes. The sender sends bytes 1 to 4000 and stops. An ACK of 2001 with window 4,000 allows it to continue up to byte 6000.

It gives higher throughput than sending one segment and waiting, and it gives flow control, because a slow reader advertises a smaller window. At zero, the sender pauses and sends probes. The real limit is the smaller of this window and the congestion window.
? {1-2*} What is TCP slow start?
! A new connection does not know how much the network can carry. So it begins with a small congestion window, commonly 10 segments, and grows it by one segment for each segment acknowledged. In effect the window doubles every round trip: 10, 20, 40, 80.

It ends when the window reaches a threshold called ssthresh, or when loss appears. After that, congestion avoidance grows it more slowly.

The name is confusing, because the growth is exponential. It is slow only compared with sending everything at once. The practical result: a short transfer on a new connection may finish before full speed is reached, so warm, reused connections are faster.
? {1-2*} What is Nagle's algorithm, and when would you disable it?
! Nagle's algorithm reduces tiny packets. If there is unacknowledged data in flight, a small write is held until an ACK arrives or a full segment is ready.

The problem is its mix with delayed ACK. An application writes a header, then a small body. The body waits for the ACK of the header. The receiver delays that ACK, hoping to send it with a reply. Both wait, often around 40 ms on Linux.

I would set `TCP_NODELAY` for interactive traffic, such as RPC, games or trading. The better first step is to write the whole message in one call, so the small second write does not exist.
? {1-2*} Why does TIME_WAIT exist, and what if the final ACK is lost?
! The side that closes first stays in TIME_WAIT for twice the maximum segment lifetime. Linux uses 60 seconds.

If the final ACK is lost, the other side is still in LAST_ACK and sends its FIN again. Because the socket still exists in TIME_WAIT, it can send the ACK again, and the other side closes cleanly. Without it, the kernel would answer with RST.

The second reason is safety. Delayed packets from the old connection must disappear before the same address and port pair is used again. So TIME_WAIT is a protection, not an error. It is a problem only when we create so many short connections that local ports run out.
? {1-2*} What are MTU, MSS and fragmentation?
! MTU is the largest IP packet that a link can carry, usually 1500 bytes on Ethernet. MSS is the largest TCP payload in one segment: 1500 minus 20 for IPv4 and 20 for TCP gives 1460.

Fragmentation means splitting an IP packet that is too big. In IPv4 a router may do this unless the "don't fragment" bit is set. In IPv6 only the sender can do it. Fragmentation is bad because losing one piece loses the whole packet.

TCP avoids it by respecting the MSS and by path MTU discovery: it sends packets marked "don't fragment" and lowers the size when an ICMP "too big" message returns.
? {1-2} Your service reads JSON from a TCP socket. It works locally but sometimes fails with "unexpected end of JSON" in production. Why?
! The code probably assumes that one read gives one full message. TCP is a byte stream. On a laptop small messages usually arrive in one piece. On a real network a message can be split into segments, or two messages can arrive together.

The fix is framing. I would either send a 4-byte length before every message, or put one JSON document per line and split on the newline. JSON escapes newlines inside strings, so that is safe with compact output. The reader keeps a buffer, extracts complete messages, and keeps the rest for the next read. I would add a maximum size and a test that feeds the parser one byte at a time.
? {1-2} What is the difference between connection refused, connection timed out and connection reset?
! - **Refused**: the SYN reached a machine and it answered with RST. Usually nothing is listening on that port, or the service listens only on 127.0.0.1. A firewall rule that rejects gives the same result. It fails fast.
- **Timed out**: no answer came. A firewall may drop packets, the route may be wrong, or the host is down. It fails slowly.
- **Reset by peer**: the connection was open, then a RST arrived. The peer may have crashed, or a proxy or load balancer removed an idle connection.

So for refused I check the process with `ss -ltnp`. For timeout I check security groups and routes. For reset I compare idle timeouts and read the peer's logs.
? {1-2} What happens to an open connection if the server machine suddenly loses power?
! No FIN or RST is sent, so the client does not know.

- If the client is **sending**, it gets no ACK. It resends with growing delays and finally reports a timeout. On Linux that can take many minutes with default settings.
- If the client is only **waiting to read**, it can wait forever.
- If the server **reboots** and the client sends something, the new kernel does not know the connection and answers RST.

This is different from a process crash. Then the kernel is still alive and closes the sockets for the process, so the client hears quickly. The protection is a read timeout in the application, plus TCP keepalive or application heartbeats for long idle connections.
? {1-2} What is the difference between TCP keepalive and HTTP keep-alive?
! They solve different problems.

**HTTP keep-alive** means that the connection stays open after a response, so the next request can reuse it. It saves handshakes. It is the default in HTTP/1.1.

**TCP keepalive** is a small probe sent by the kernel on an idle connection to check that the peer is still there. On Linux the default is to start after 2 hours, which is too long for most load balancers and NAT devices. So if I depend on it, I lower the time, for example to 60 seconds. It must also be enabled on the socket.
? {1-2} A UDP client sends a request and never gets a reply. What could have happened, and how should the code handle it?
! The request may be lost, the reply may be lost, the server may be down, a firewall may drop it, or the server is just slow. UDP does not tell us which one. If the port is closed, an ICMP "port unreachable" message may come back, but it is often filtered.

The code needs a timeout and a limited number of retries with growing delays and some random jitter. Each request needs an ID, so that a late reply can be matched or ignored. The request must also be safe to repeat, because if only the reply was lost, the server has already done the work.
? {2-3*} What is head-of-line blocking?
! It means the first item in a queue is stuck, so everything behind it waits, even when it is ready.

It happens at two levels on the web:

- **HTTP/1.1**: one connection handles one response at a time. A slow response delays the next ones. Browsers open about six connections for each host to reduce this.
- **TCP under HTTP/2**: many streams share one TCP connection. One lost packet stops delivery of all later bytes, including data of other streams.

HTTP/3 removes the second type, because QUIC keeps order per stream. The first type can also appear in our own systems, for example one slow message in a Kafka partition. The general cure is independent queues.
? {2-3} What is a SYN flood, and how do you defend against it?
! The attacker sends many SYN packets, often from fake addresses, and never completes the handshake. The server keeps half-open entries until its SYN queue is full, and real users cannot connect. I would see many `SYN-RECV` entries in `ss`.

Defences:

1. **SYN cookies**: the server encodes the state in its sequence number and stores nothing until a valid ACK returns.
2. A larger backlog and fewer SYN-ACK retries, which help with small attacks.
3. A CDN, load balancer or DDoS service in front, because a big attack can fill the network link before my server sees it.

I would first check that it is an attack. If the **accept** queue is full instead, the application is too slow.
? {2-3*} Compare TCP Tahoe, Reno and CUBIC.
! They differ in how they react to loss and how they grow afterwards.

| | After three duplicate ACKs | Growth later |
|---|---|---|
| Tahoe | Window to 1 segment, slow start again | One segment per round trip |
| Reno | Window halved, fast recovery | One segment per round trip |
| CUBIC | Window reduced to about 70% | A cubic curve based on time since the last loss |

All of them fall back to a very small window after a timeout. CUBIC is better on fast, long-distance links, because its growth depends on time and not on the round-trip time. It is the default in Linux. BBR is another family: it models bandwidth and round-trip time, so a little random loss, as on Wi-Fi, hurts it less.
? {2-3*} What is the bandwidth-delay product, and why does it matter?
! It is bandwidth multiplied by round-trip time: the amount of data that must be in flight to keep the path full.

For 1 Gbit/s and 100 ms it is 100 million bits, or 12.5 MB. If the window is only 1 MB, throughput is at most 1 MB per 100 ms, which is 80 Mbit/s. The link would be 92% idle.

This explains a common scenario: copying a file is fast inside one region and slow between continents on the same type of link. I would check that window scaling is on, raise the maximum socket buffers, or use several parallel connections. I would also look for loss, because it keeps the congestion window small.
? {2-3} What is QUIC, and what does it improve over TCP?
! QUIC is a reliable, encrypted transport over UDP. HTTP/3 runs on it. Its main improvements are:

- **Faster setup**: transport and TLS 1.3 handshakes are combined, so one round trip instead of two. With 0-RTT, a returning client can send at once.
- **Independent streams**: a lost packet delays only the streams whose data it carried.
- **Connection migration**: a connection ID survives a change of IP address.
- **Faster evolution**: it lives mostly in user space.

The trade-offs are more CPU use, harder debugging, and networks that block UDP, so a TCP fallback is needed. I would not promise a big gain inside a data centre with low loss.
? {2-3} A service has thousands of CLOSE_WAIT sockets. How do you find the bug?
! CLOSE_WAIT means that the peer closed and our process did not. No kernel setting repairs that, so I look for the code.

1. Run `ss -tnp state close-wait` to see the process and the remote address. The peer tells me which client or handler is involved.
2. Check whether the number only grows. If so, it will end with "too many open files".
3. Read the code for that dependency. Typical causes are a response body that is never closed, an early return or exception before `close()`, or a thread stuck before it reaches the close.
4. Fix it with `finally`, `with`, `defer` or try-with-resources, and add timeouts.
5. Restarting frees the sockets for now. After the fix I add an alert on open file descriptors.
? {2-3} You restart a server and get "address already in use". What do you check?
! First, is another process listening? `ss -ltnp 'sport = :8080'` shows it. Often the old process has not stopped yet, or a second copy is running. Then I stop it properly and wait for it to exit.

If nothing is listening, old connections from the previous run are probably in TIME_WAIT. The server should set `SO_REUSEADDR` before `bind()`. On Linux this allows binding while old connections are in TIME_WAIT. It does not allow two active listeners on the same address and port. That is `SO_REUSEPORT`, which is used on purpose to share load between processes.

To avoid downtime I would start the new instance, move traffic with a load balancer, and drain the old one.
? {2-3} When does a host send a RST packet?
! A RST says "this connection is not valid, stop now". Typical cases:

- A SYN arrives for a port with no listener.
- Data arrives for a connection that the host does not know, for example after a reboot.
- An application closes a socket with unread data, or closes with linger time zero.
- A firewall, NAT device or load balancer rejects or ends a flow.

The receiver of a RST gets "connection reset by peer", and data not yet delivered can be lost. If resets appear only after a quiet period, I suspect an idle timeout in the middle. If they appear under load, I check for crashes and full queues.
? {2-3} Average latency is fine, but p99 is about 200 ms higher. How would you check whether TCP is the cause?
! A jump of about 200 ms is a hint, because the minimum retransmission timeout on Linux is 200 ms. So I would test for packet loss.

1. Look at retransmission counters with `nstat -az TcpRetransSegs` and per connection with `ss -ti`.
2. Capture traffic with tcpdump for a slow request. If the same sequence range is sent twice with a gap of around 200 ms, it is a loss at the end of a message.
3. If the ACK comes fast but the answer comes late, the application is slow. Then I check garbage collection, locks and the database.
4. Check whether slow requests use **new** connections, which add handshakes and slow start.

I would not blame the network before seeing this evidence.
? {2-3} SSH to a server works, but copying a large file through the VPN freezes. What is going on?
! It looks like an MTU problem. Login uses small packets. The file copy uses full-size packets, and the VPN adds headers, so those are too big for the tunnel. The router should send an ICMP "fragmentation needed" message. If a firewall blocks it, the sender repeats the same large packet and it is dropped each time.

I would test with pings that may not be fragmented:

```bash
ping -M do -s 1472 host   # 1472 + 28 bytes of headers = 1500
ping -M do -s 1300 host
```

If the small one works and the large one fails, I have found it. The fix is to allow that ICMP type, lower the MTU on the VPN interface, or clamp the MSS on the gateway.
? {0-1} Your server runs, and curl works on the machine itself, but other machines get "connection refused". Why?
! The program probably listens on 127.0.0.1 only. That address is the loopback, so only programs on the same machine can reach it. Other machines arrive on the real network address, and nothing listens there, so the kernel answers with RST.

I check with `ss -ltnp`:

```text
LISTEN 0 511 127.0.0.1:8080     only local clients
LISTEN 0 511 0.0.0.0:8080       every IPv4 address of the machine
```

The fix is to bind to `0.0.0.0` or to one network address. This happens often in containers, because each container has its own loopback. Before I open a service to all addresses, I check that it should be public.
? {0-1} Can the client send data during the handshake?
! The third message, the ACK, may already carry data. That is why the handshake costs the client one round trip and not one and a half.

Data in the first SYN is not used in normal TCP. The extension **TCP Fast Open** allows it for a returning client, which shows a cookie from an earlier connection. It is not used widely, because some network devices drop such packets, and because the server may receive the same data twice. QUIC with 0-RTT follows a similar idea.
? {1-2} A request timed out. Is it safe to send it again?
! A timeout does not tell me what happened. There are three cases:

- The request never arrived. A retry is safe.
- The server is still working on it. A retry adds more load.
- The server finished, and only the answer was lost. A retry does the work twice.

So it depends on the operation. Reading, or setting a value to a fixed result, is safe to repeat. Creating a payment is not, unless the client sends an **idempotency key** that the server stores together with the result. I also limit the retries and add a random, growing delay, so that all clients do not come back at the same moment.
? {1-2} Both machines show ESTABLISHED, but no data moves. What can be wrong?
! ESTABLISHED only means that the handshake finished and no close was seen. I check, in this order:

1. **Who should speak?** Perhaps both programs are waiting to read. This is a deadlock in the protocol, for example a missing newline or a wrong length.
2. **Is data stuck in a queue?** In `ss -tn`, a growing `Recv-Q` means that the local program does not read. A growing `Send-Q` means that the peer does not acknowledge.
3. **Is the peer alive?** After a power failure or a dropped NAT entry, one side can show ESTABLISHED for hours.
4. **Do only large packets fail?** Then it may be an MTU problem.

A read timeout and an application heartbeat turn this silent state into a clear error.
? {1-2} The round trip is 100 ms. About how long does a 100 KB response take on a new HTTPS connection?
! I count round trips. TCP needs 1 and TLS 1.3 needs 1. Then slow start sends about 10, 20 and 40 segments:

| Round trip with data | Segments | Total received |
|---|---|---|
| 1 | 10 | 14.6 KB |
| 2 | 20 | 43.8 KB |
| 3 | 40 | 102.2 KB |

So 3 round trips carry the data. The total is 5 x 100 = **500 ms**, plus server time. On a warm connection with a large window, the same response needs about 100 ms.

The link speed is not in this calculation. For small responses, the number of round trips decides.
? {2-3} We went from 3 servers to 6, but the new ones receive almost no traffic. Why?
! The clients probably hold long-lived connections, for example a pool, gRPC or HTTP/2. A layer 4 load balancer chooses a server when the **connection** opens. Existing connections stay where they are.

```graph
node Client pool 0 0.5 user
node L4 balancer 1 0.5
node Old server 2 0
node New server 2 1
Client pool -> L4 balancer: open connections
L4 balancer -> Old server: all requests
L4 balancer --> New server: only new connections
```

I can set a maximum connection lifetime with some random variation, so connections are opened again over time. Or I use a layer 7 balancer, which chooses a server for each **request**. Client-side balancing is a third way.
? {2-3} Is a bigger buffer always better?
! No. A buffer at the receiver that is too small limits a long, fast path. There a bigger one helps.

A buffer inside a router is different. If it is very large, it fills up before it drops anything. Classic TCP slows down only after loss, so it keeps the queue full, and every packet waits in it. This is called **bufferbloat**. The sign is that ping is 20 ms on an idle line and 500 ms during an upload.

The cures are active queue management, such as CoDel, a sender that watches delay, such as BBR, or a rate limit slightly below the line speed. The lesson is that throughput and latency are different goals.
? {2-3} What happens on Linux when the accept queue is full?
! The kernel finishes handshakes and puts them in the accept queue. If the program does not call `accept()` fast enough, the queue fills up. By default Linux then **ignores** the final ACK and also drops new SYNs. It does not send an error.

The client has received the SYN-ACK, so it believes that it is connected. It sends its request and gets no answer. This is why the problem looks like a slow network.

I check `ss -ltn` for a `Recv-Q` near `Send-Q`, and `nstat -az TcpExtListenOverflows` for a growing number. Then I look for what blocks the accept loop, for example long garbage collection or all workers being busy. A bigger backlog helps only for short bursts.
? {2-3} The sequence number has only 32 bits. What happens in a large transfer?
! It wraps around to 0 after 4 GB. TCP compares numbers relative to the current window, so wrapping itself is normal.

The danger is speed. At 10 Gbit/s, 4,294,967,296 bytes take only about 3.4 seconds. An old, delayed segment could then carry a number that looks valid again. The **timestamps** option solves this: a segment with an older timestamp than expected is dropped. The name is PAWS, protection against wrapped sequence numbers. The same option also gives better round-trip measurements.
? {2-3} Why can QUIC 0-RTT data be dangerous?
! In 0-RTT the client sends its request in the first packet, encrypted with a key from an earlier connection. The server has not yet seen anything fresh from this client. So an attacker who copied the packet can send it again. It is still encrypted, and the attacker cannot read it, but the server may run it a second time.

For a GET of a public page this does no harm. For "transfer 100" it does. So servers accept 0-RTT only for requests that are safe to repeat. A server can answer such a request with status **425 Too Early**, and the client sends it again after the full handshake.
? {0-1} What happens inside a web server between the arrival of bytes and your handler function?
! 1. The kernel completes the TCP handshake, and the server calls `accept()`.
2. The server reads bytes into a buffer until it finds the empty line that ends the headers.
3. It parses the request line and the headers, and checks limits.
4. It uses `Content-Length` or chunked encoding to find the end of the body.
5. It compares the method and the path with the routes and calls the handler.
6. It writes the status line, headers and body, and keeps the connection open for the next request.

A framework hides this, but the errors come from here: 400 for a request it cannot read, 413 for a body that is too large, 431 for headers that are too large.
? {0-1} What is jitter, and how is it different from latency?
! Latency is how long a packet needs. Jitter is how much this time **changes** from packet to packet. A stable 150 ms is fine for a call. A delay that jumps between 30 and 150 ms is worse, because the sound does not arrive evenly.

The receiver uses a jitter buffer. It holds packets for a short time and plays them at an even speed. This removes the variation and adds a little delay. For a file download, jitter hardly matters.
? {1-2} How would you load test a service before a big sale?
! I start with a goal, for example 300 requests per second with p99 under 200 ms. Then I copy the real mix of requests and a realistic amount of data.

I send requests at a **fixed arrival rate** from other machines, and I raise the rate in steps. A test where each user waits for the answer slows down together with the server and hides the overload.

I watch p99, errors, CPU, pool wait time and queues. When p99 bends upward, I look for the resource that is full, change one thing and repeat. Finally I run a long test to find leaks. I also agree on what happens above the limit, such as a waiting page or a clear 503.
? {1-2} CPU is at 20%, but the service is slow under load. Where do you look?
! Low CPU with high latency means that requests are **waiting**, not working. I check the possible queues in order:

1. The connection pool: how long do requests wait for a connection?
2. A slow dependency: database, cache or another service.
3. Locks, or a fixed number of worker threads that are all busy.
4. The accept queue: `Recv-Q` close to `Send-Q` in `ss -ltn`.
5. A CPU limit on the container. Then the average looks low, but the process is stopped for short times. Also one full core out of eight shows as about 12%.

A trace of one slow request usually shows which one it is. Adding servers does not help if they all wait for the same database.
? {1-2} How can two phones behind home routers send UDP to each other directly?
! With hole punching. Both phones ask a public STUN server which address and port it sees for them. They exchange these addresses through a server. Then both send packets to each other at nearly the same time. The outgoing packet opens each router for the answer.

If one router uses a different public port for each destination, the known address is wrong and this fails. Then a TURN relay forwards the packets. The phones also send a small packet every 15 to 25 seconds, because routers forget quiet UDP mappings. WebRTC does all of this for you with ICE.
? {2-3} What is a Slowloris attack, and how does a server defend itself?
! The attacker opens many connections and sends each request very slowly, for example one header line every few seconds. The requests never finish. If the server has a limited number of workers or connections, all of them are busy with the attacker, although there is almost no traffic.

A timeout for silence does not help, because a byte arrives before it ends. The defence is a limit for the time of the **complete** headers and body, a minimum data rate, a limit of connections for each client address, and an event-driven proxy in front that sends only complete requests to the application.
? {2-3} One client of your chat server reads very slowly. What happens on the server, and what do you do?
! The client's receive window becomes zero, so the kernel's send buffer on my server fills. After that, my program stores the waiting messages in memory. In Node, `write()` returns `false`, but it still accepts the data. With a few such clients in a busy room, memory grows until the process dies.

So I set a maximum of waiting bytes for each client. Above it, I either drop old messages that no longer matter, or disconnect the client and let it load the history when it returns. I also stop reading from a source that is faster than the reader. This is called **backpressure**.
? {2-3} A colleague wants to apply a list of kernel network settings from a blog. What do you say?
! I ask which measured problem each line solves. Defaults on current Linux are good, and buffers adapt by themselves.

I would accept a change when there is evidence. For example, `ListenOverflows` grows during bursts, so we raise the backlog in the program and in the kernel. Or bandwidth times round trip is larger than the maximum buffer, so we raise that maximum.

I would refuse old advice such as `tcp_tw_recycle`, which broke clients behind NAT and no longer exists. Then I change one setting at a time, on one server, compare p99 and errors with the others, and write down why we changed it.
? {1-2} How does TCP choose its retransmission timeout?
! It measures the round trip with each ACK and keeps two values, a smoothed average and a smoothed variation. The timeout is the average plus four times the variation. If the samples jump, the timer grows.

There are three extra rules. Samples from segments that were sent twice are ignored, unless timestamps show which copy arrived. Every timeout in a row doubles the timer. And there is a floor: 1 second in the RFC, about 200 ms in Linux. For small requests in a data centre that floor matters more than the formula.
? {2-3} How does Linux tell a lost packet from a packet that is only late?
! It uses RACK. The kernel stores the time at which each segment was sent. When an ACK or a SACK shows that a segment sent **later** has arrived, the earlier one is suspicious. It is marked lost if it was sent more than one round trip plus a small reordering window ago.

The window starts at a quarter of the smallest round trip and grows if the receiver reports duplicates. The old rule, three duplicate ACKs, counts packets, so it fails with strong reordering and with very few packets in flight.
? {2-3} Latency has a second peak about 200 ms above the normal one. What do you check?
! 200 ms is close to the minimum retransmission timeout of Linux, so I suspect lost packets on short messages. I compare `TcpExtTCPTimeouts` and `TcpRetransSegs` from `nstat` during the slow period, and `ss -ti` for the affected peers. If they grow, I look for drops: network card counters, switch ports, or a limit on the instance.

If they do **not** grow, I look at 40 to 200 ms timers in other places, such as delayed ACK together with Nagle, or a timer in the application.
? {2-3} Explain how BBR differs from CUBIC and when you would test it.
! CUBIC uses packet loss as its signal. It grows until a queue overflows, cuts the window to 70%, and climbs back on a curve that is flat near the old maximum. So it fills queues, and random loss makes it slow.

BBR builds a model. It measures the highest delivery rate and the lowest round trip, multiplies them to get the size of the pipe, and paces packets at that rate. From time to time it sends a little faster to find more bandwidth, and a little less to see the true round trip.

I would test it for large transfers to distant or mobile users, on the sending side, with a random half of the connections. I would compare speed, retransmissions and the effect on other traffic, because version 1 in mainline Linux can cause many losses on paths with small queues.
? {2-3} Ping between two offices is 50 ms at night and 180 ms during the backup, but the link has no errors. What is happening?
! The backup fills the queue in front of the slowest link. A loss-based sender such as CUBIC increases its window until that queue overflows, so the queue stays almost full. The extra 130 ms is waiting time in the queue. This is called bufferbloat.

More bandwidth only helps until the next large transfer. Better solutions are a fair queue with early drops on the router (`fq_codel`, `cake`), a rate limit for the backup just below the line speed, or a different time for it.
? {1-2} What is the difference between the SYN queue and the accept queue?
! The SYN queue holds half-open connections: the server has answered the SYN and waits for the final ACK. An entry is a small record. The accept queue holds finished connections that wait until the program calls `accept()`.

A full SYN queue suggests a flood or lost replies, and Linux then uses SYN cookies. A full accept queue means that the program is too slow. In that case Linux drops new SYNs and ignores final ACKs without telling the client.
? {2-3} Connect times show peaks at exactly 1 second and 3 seconds. What do you conclude?
! These are the retry times of a SYN (1, 3 and 7 seconds with plain doubling), so the first SYN, or its answer, was lost. A slow program would give a smooth spread, not fixed steps.

I check three places. On the server I look at `ListenOverflows` for a full accept queue. On the path I check firewalls and connection tracking tables, which drop new connections when they are full. On the client side I check whether a NAT has run out of ports. A capture on both ends shows quickly whether the SYN arrives.
? {1-2} Is a read timeout enough to protect a service from a slow dependency?
! No. A read timeout limits the wait for the **next bytes**. A peer that sends a little data from time to time never reaches it. It also does not cover connecting, waiting for a pool connection, writing, or several retries.

I set a connect timeout, a read timeout and one total deadline for the call. I also limit how many calls to this dependency may run at the same time, because even correct timeouts use up all workers if every call waits the full time.
? {2-3} What does SO_REUSEPORT do, and what is the price?
! It lets several sockets listen on the same address and port. Each has its own accept queue, and the kernel chooses one by a hash of the connection's addresses and ports. This removes the fight for one queue and spreads connections evenly across workers. It also allows a new process to start listening before the old one stops.

The price: a connection is tied to one worker before that worker is known to be free. If the worker is blocked, its queue waits while others are idle, so the worst latency can grow. When a socket is closed, connections in its accept queue are lost, so a restart needs care.
? {2-3} A proxy gets "address already in use" for outgoing connections, although only 28,000 are open to many different servers. Why?
! The proxy probably calls `bind()` with a source address before `connect()`. At that moment the kernel does not know the destination, so it reserves the port for all destinations. The whole proxy then shares one range of about 28,000 ports for each source address.

With `IP_BIND_ADDRESS_NO_PORT` the kernel chooses the port at `connect()`, and the same port can be used for different destinations. More source addresses and connection reuse also help.
@@sources
- Networking interview questions, GeeksforGeeks | https://www.geeksforgeeks.org/computer-networks/networking-interview-questions/
- TCP/UDP interview questions, Climb the Ladder | https://climbtheladder.com/tcp-udp-interview-questions
- TCP/IP interview questions, Climb the Ladder | https://climbtheladder.com/tcp-ip-interview-questions/
- TCP/IP interview questions, PapersAdda | https://papersadda.com/article/tcp-ip-interview-questions-2026/
- TCP/IP interview questions, Final Round AI | https://www.finalroundai.com/blog/tcp-ip-interview-questions
- Networking interview questions, TechInterview | https://www.techinterview.org/post/3233460383/networking-interview-questions/
- RFC 9293, Transmission Control Protocol, RFC Editor | https://www.rfc-editor.org/rfc/rfc9293.txt
- RFC 6298, Computing TCP's Retransmission Timer, RFC Editor | https://www.rfc-editor.org/rfc/rfc6298.txt
- RFC 8985, The RACK-TLP Loss Detection Algorithm for TCP, RFC Editor | https://www.rfc-editor.org/rfc/rfc8985.txt
- RFC 2018, TCP Selective Acknowledgment Options, RFC Editor | https://www.rfc-editor.org/rfc/rfc2018.txt
- RFC 9002, QUIC Loss Detection and Congestion Control, RFC Editor | https://www.rfc-editor.org/rfc/rfc9002.txt
- RFC 9438, CUBIC for Fast and Long-Distance Networks, RFC Editor | https://www.rfc-editor.org/rfc/rfc9438.txt
- BBR Congestion Control, Internet-Draft, IETF | https://datatracker.ietf.org/doc/draft-ietf-ccwg-bbr/
- IP sysctl settings, Linux kernel documentation | https://docs.kernel.org/networking/ip-sysctl.html
- listen(2), Linux manual pages | https://man7.org/linux/man-pages/man2/listen.2.html
- tcp(7), Linux manual pages | https://man7.org/linux/man-pages/man7/tcp.7.html
- socket(7), Linux manual pages | https://man7.org/linux/man-pages/man7/socket.7.html
- ip(7), Linux manual pages | https://man7.org/linux/man-pages/man7/ip.7.html
- Using SO_REUSEADDR and SO_EXCLUSIVEADDRUSE, Microsoft Learn | https://learn.microsoft.com/en-us/windows/win32/winsock/using-so-reuseaddr-and-so-exclusiveaddruse
