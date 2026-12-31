short: A socket is the object a program uses to talk to the network. The program reads and writes it almost like a file, and the kernel does the handshake, the resending and the buffering.
lessons: tcp-udp/5, tcp-udp/17, tcp-udp/18, networks/10
---
## In plain words
Think of a hotel. Guests call one public number, and the reception answers. The reception never talks with a guest for an hour. It connects each caller to a free room phone and is ready for the next call. The room phone belongs to one caller only.

A **socket** is such a phone inside your program: one end of a network conversation, managed by the kernel, that your program holds as a small number. A server has one **listening socket**, the reception, and one more socket for each client. When people say "a WebSocket" or "a socket connection", there is always one of these below.

## Why it exists
Network cards deliver packets, and packets are lost, repeated and mixed. If each program had to handle this alone, every program would contain its own TCP. Two programs would also fight for the same card.

So the kernel owns the network. A program needs a simple way to say "connect me to this address", "give me the next bytes" and "I am finished". The socket interface from BSD Unix (1983) did this so well that Linux, Windows and macOS all still use almost the same calls. Java, Python, Go and Node wrap them.

On Unix a socket is a [[file-descriptor]]. So `read()`, `write()` and `close()` work on it as on a file, and one program can wait for files, pipes and sockets together.

## How it works
### The calls of a server
1. `socket()` creates the object and returns a number, for example 3.
2. `bind()` reserves an address and a port, for example `0.0.0.0:80`.
3. `listen(backlog)` turns it into a listening socket. From now on the kernel answers handshakes by itself.
4. `accept()` returns a **new** socket for one finished [[tcp-connection]]. The listening socket stays as it was.
5. `recv()` and `send()` copy bytes from and to buffers in the kernel. If the send buffer is full, because the other side reads too slowly, `send()` waits.
6. `close()` gives the number back. For the last user of the socket, the kernel sends a FIN.

A client needs only `socket()`, `connect()`, then `send()`, `recv()` and `close()`. A [[udp]] socket is simpler: it has no `listen()` and no `accept()`, and one socket can receive from everybody.

```graph
node Network 0 1 user
node Accept queue 1 0 queue
node Receive buffers 1 2 queue
node Your program 2 1
Network -> Accept queue: finished handshake
Network -> Receive buffers: data
Accept queue -> Your program: accept()
Receive buffers -> Your program: recv()
```

### The accept queue
The handshake is finished **before** your program calls `accept()`. Finished connections wait in the **accept queue**. Its size is the **listen backlog**: the number that you give to `listen()`, but at most `net.core.somaxconn` (4,096 since Linux 5.4, 128 before). If the queue is full, Linux ignores new SYN packets. The client waits and tries again after about one second.

### How a packet finds its socket
All client sockets of a web server use the same local port 80. The kernel looks at **four** values together: source address, source port, destination address, destination port. First it searches a connection with exactly these four. If there is none, it searches a listening socket for the port.

If nothing fits, the kernel answers with RST, a packet that means "no such connection". This happens in two cases. A SYN goes to a port without a listener, and the client sees "connection refused". Or data arrives for an unknown connection. Then an open port does not help, because a listening socket can use only packets of a handshake.

## Worked example
A server at 10.0.0.9 has these sockets:

| Descriptor | Local | Remote | State |
|---|---|---|---|
| 3 | 0.0.0.0:80 | any | LISTEN |
| 4 | 10.0.0.9:80 | 10.0.0.5:51000 | ESTABLISHED |
| 5 | 10.0.0.9:80 | 10.0.0.6:51000 | ESTABLISHED |

Three packets arrive for port 80:

| From | Type | Goes to |
|---|---|---|
| 10.0.0.6:51000 | data | Descriptor 5. The port 51000 exists twice, but the address decides |
| 10.0.0.5:51001 | SYN | Listening socket 3, because no connection has these four values |
| 10.0.0.7:40000 | data | No connection matches, and the listening socket cannot use data. The kernel sends RST |

**How large must the backlog be?** The queue must hold what arrives while your program does not call `accept()`. With 3,000 new connections per second and a pause of 150 ms, that is 3,000 x 0.15 = **450**. A backlog of 50, the default of Java's `ServerSocket`, is full after 17 ms.

## In code
This is a small model of the kernel side, not a real network. It has one listening socket with backlog 1. To stay short, one "SYN" stands for the whole handshake of three packets. Linux lets the queue hold one more than the backlog, so two connections fit.

```python
class Conn:
    def __init__(self, peer):
        self.peer, self.buffer, self.closed = peer, "", False

BACKLOG, PORT = 1, 80
conns, queue, fds = {}, [], {}      # by address, waiting for accept(), by descriptor

def packet(peer, kind, port=PORT, text=""):
    if peer in conns:                       # 1. an exact connection
        conns[peer].buffer += text
        conns[peer].closed |= kind == "FIN"
        result = "stored in its socket"
    elif kind != "SYN" or port != PORT:     # 2. not a SYN, or no listener
        result = "RST"
    elif len(queue) > BACKLOG:              # 3. a listener, but the queue is full
        result = "dropped, accept queue full"
    else:
        conns[peer] = Conn(peer)
        queue.append(conns[peer])
        result = f"connected, {len(queue)} waiting"
    print(f"{peer} {kind} to {port}: {result}")

def accept():
    fd = 4 + len(fds)                       # 0 to 2 are taken, 3 is the listening socket
    fds[fd] = queue.pop(0)
    print(f"accept: fd {fd} for {fds[fd].peer}")

def recv(fd):
    c = fds[fd]
    text, c.buffer = c.buffer, ""
    print(f"recv fd {fd}:", text or ("0 bytes, peer closed" if c.closed else "would block"))

packet("A:5001", "SYN")
packet("A:5002", "SYN")
packet("B:5001", "SYN")
packet("A:5002", "data", text="hello")      # before accept(): the kernel keeps it
accept()
accept()
recv(5)
recv(4)
packet("B:5001", "SYN")                     # the client tries again
packet("A:5001", "FIN")
recv(4)
packet("C:9999", "data")
packet("A:5003", "SYN", 81)
```

```java
import java.util.*;

public class Main {
    static class Conn {
        final String peer; String buffer = ""; boolean closed;
        Conn(String peer) { this.peer = peer; }
    }
    static final int BACKLOG = 1, PORT = 80;
    static final Map<String, Conn> conns = new HashMap<>();     // by address
    static final Deque<Conn> queue = new ArrayDeque<>();        // waiting for accept()
    static final Map<Integer, Conn> fds = new HashMap<>();      // by descriptor

    static void packet(String peer, String kind, int port, String text) {
        String result;
        Conn c = conns.get(peer);
        if (c != null) {                                        // 1. an exact connection
            c.buffer += text;
            c.closed |= kind.equals("FIN");
            result = "stored in its socket";
        } else if (!kind.equals("SYN") || port != PORT) {       // 2. not a SYN, or no listener
            result = "RST";
        } else if (queue.size() > BACKLOG) {                    // 3. a listener with a full queue
            result = "dropped, accept queue full";
        } else {
            conns.put(peer, c = new Conn(peer));
            queue.add(c);
            result = "connected, " + queue.size() + " waiting";
        }
        System.out.println(peer + " " + kind + " to " + port + ": " + result);
    }
    static void accept() {
        int fd = 4 + fds.size();                // 0 to 2 are taken, 3 is the listening socket
        fds.put(fd, queue.remove());
        System.out.println("accept: fd " + fd + " for " + fds.get(fd).peer);
    }
    static void recv(int fd) {
        Conn c = fds.get(fd);
        String text = !c.buffer.isEmpty() ? c.buffer
            : c.closed ? "0 bytes, peer closed" : "would block";
        c.buffer = "";
        System.out.println("recv fd " + fd + ": " + text);
    }
    public static void main(String[] args) {
        for (String peer : List.of("A:5001", "A:5002", "B:5001")) packet(peer, "SYN", PORT, "");
        packet("A:5002", "data", PORT, "hello");    // before accept(): the kernel keeps it
        accept(); accept();
        recv(5); recv(4);
        packet("B:5001", "SYN", PORT, "");          // the client tries again
        packet("A:5001", "FIN", PORT, "");
        recv(4);
        packet("C:9999", "data", PORT, "");
        packet("A:5003", "SYN", 81, "");
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <memory>
#include <queue>
#include <string>

struct Conn { std::string peer, buffer{}; bool closed = false; };
constexpr int PORT = 80;
constexpr size_t BACKLOG = 1;
std::map<std::string, std::shared_ptr<Conn>> conns;    // by address
std::queue<std::shared_ptr<Conn>> waiting;             // finished, before accept()
std::map<int, std::shared_ptr<Conn>> fds;              // by descriptor

void packet(const std::string& peer, const std::string& kind, int port = PORT,
            const std::string& text = "") {
    std::string result;
    if (auto it = conns.find(peer); it != conns.end()) {     // 1. an exact connection
        it->second->buffer += text;
        if (kind == "FIN") it->second->closed = true;
        result = "stored in its socket";
    } else if (kind != "SYN" || port != PORT) {              // 2. not a SYN, or no listener
        result = "RST";
    } else if (waiting.size() > BACKLOG) {                   // 3. a listener with a full queue
        result = "dropped, accept queue full";
    } else {
        conns[peer] = std::make_shared<Conn>(Conn{peer});
        waiting.push(conns[peer]);
        result = "connected, " + std::to_string(waiting.size()) + " waiting";
    }
    std::cout << peer << " " << kind << " to " << port << ": " << result << "\n";
}
void accept_one() {
    int fd = 4 + static_cast<int>(fds.size());    // 0 to 2 are taken, 3 is the listening socket
    fds[fd] = waiting.front();
    waiting.pop();
    std::cout << "accept: fd " << fd << " for " << fds[fd]->peer << "\n";
}
void recv_all(int fd) {
    Conn& c = *fds.at(fd);
    std::string text = !c.buffer.empty() ? c.buffer
                       : c.closed ? "0 bytes, peer closed" : "would block";
    c.buffer.clear();
    std::cout << "recv fd " << fd << ": " << text << "\n";
}
int main() {
    for (auto peer : {"A:5001", "A:5002", "B:5001"}) packet(peer, "SYN");
    packet("A:5002", "data", PORT, "hello");      // before accept(): the kernel keeps it
    accept_one(); accept_one();
    recv_all(5); recv_all(4);
    packet("B:5001", "SYN");                      // the client tries again
    packet("A:5001", "FIN");
    recv_all(4);
    packet("C:9999", "data");
    packet("A:5003", "SYN", 81);
}
```

```go
package main

import "fmt"

type conn struct {
	peer, buffer string
	closed       bool
}

const port, backlog = 80, 1

var conns = map[string]*conn{} // by address
var queue []*conn              // finished, waiting for accept()
var fds = map[int]*conn{}      // by descriptor

func packet(peer, kind string, to int, text string) {
	result := "stored in its socket"
	if c := conns[peer]; c != nil { // 1. an exact connection
		c.buffer += text
		c.closed = c.closed || kind == "FIN"
	} else if kind != "SYN" || to != port { // 2. not a SYN, or no listener
		result = "RST"
	} else if len(queue) > backlog { // 3. a listener, but the queue is full
		result = "dropped, accept queue full"
	} else {
		conns[peer] = &conn{peer: peer}
		queue = append(queue, conns[peer])
		result = fmt.Sprintf("connected, %d waiting", len(queue))
	}
	fmt.Printf("%s %s to %d: %s\n", peer, kind, to, result)
}
func accept() {
	fd := 4 + len(fds) // 0 to 2 are taken, 3 is the listening socket
	fds[fd], queue = queue[0], queue[1:]
	fmt.Printf("accept: fd %d for %s\n", fd, fds[fd].peer)
}
func recv(fd int) {
	c, text := fds[fd], "would block"
	if c.closed {
		text = "0 bytes, peer closed"
	}
	if c.buffer != "" {
		text, c.buffer = c.buffer, ""
	}
	fmt.Printf("recv fd %d: %s\n", fd, text)
}
func main() {
	packet("A:5001", "SYN", port, "")
	packet("A:5002", "SYN", port, "")
	packet("B:5001", "SYN", port, "")
	packet("A:5002", "data", port, "hello") // before accept(): the kernel keeps it
	accept()
	accept()
	recv(5)
	recv(4)
	packet("B:5001", "SYN", port, "") // the client tries again
	packet("A:5001", "FIN", port, "")
	recv(4)
	packet("C:9999", "data", port, "")
	packet("A:5003", "SYN", 81, "")
}
```

```js
const BACKLOG = 1, PORT = 80;
const conns = new Map();   // by address
const queue = [];          // finished, waiting for accept()
const fds = new Map();     // by descriptor

function packet(peer, kind, port = PORT, text = '') {
  let result;
  const c = conns.get(peer);
  if (c) {                                       // 1. an exact connection
    c.buffer += text;
    c.closed ||= kind === 'FIN';
    result = 'stored in its socket';
  } else if (kind !== 'SYN' || port !== PORT) {  // 2. not a SYN, or no listener
    result = 'RST';
  } else if (queue.length > BACKLOG) {           // 3. a listener, but the queue is full
    result = 'dropped, accept queue full';
  } else {
    const fresh = { peer, buffer: '', closed: false };
    conns.set(peer, fresh);
    queue.push(fresh);
    result = `connected, ${queue.length} waiting`;
  }
  console.log(`${peer} ${kind} to ${port}: ${result}`);
}
function accept() {
  const fd = 4 + fds.size;                       // 0 to 2 are taken, 3 is the listening socket
  fds.set(fd, queue.shift());
  console.log(`accept: fd ${fd} for ${fds.get(fd).peer}`);
}
function recv(fd) {
  const c = fds.get(fd);
  console.log(`recv fd ${fd}: ${c.buffer || (c.closed ? '0 bytes, peer closed' : 'would block')}`);
  c.buffer = '';
}

packet('A:5001', 'SYN');
packet('A:5002', 'SYN');
packet('B:5001', 'SYN');
packet('A:5002', 'data', PORT, 'hello');         // before accept(): the kernel keeps it
accept(); accept();
recv(5); recv(4);
packet('B:5001', 'SYN');                         // the client tries again
packet('A:5001', 'FIN');
recv(4);
packet('C:9999', 'data');
packet('A:5003', 'SYN', 81);
```

```output
A:5001 SYN to 80: connected, 1 waiting
A:5002 SYN to 80: connected, 2 waiting
B:5001 SYN to 80: dropped, accept queue full
A:5002 data to 80: stored in its socket
accept: fd 4 for A:5001
accept: fd 5 for A:5002
recv fd 5: hello
recv fd 4: would block
B:5001 SYN to 80: connected, 1 waiting
A:5001 FIN to 80: stored in its socket
recv fd 4: 0 bytes, peer closed
C:9999 data to 80: RST
A:5003 SYN to 81: RST
```

Look at `hello`: it arrived before `accept()`, and nothing was lost.

**What differs between the languages.** The end of a connection looks different everywhere. Python returns `b""`, Java's `InputStream.read()` returns -1, C returns 0, Go returns the error `io.EOF`, and Node sends an `end` event. "Would block" also differs: Java, Python and C wait by default and block the thread. Go stops only the goroutine. Node never waits.

## What goes wrong
- **"0 bytes" is ignored.** The peer has closed, but the loop calls `recv()` again and again. One processor core runs at 100%. Treat 0 bytes as the end and close the socket.
- **One `recv()` is taken for one message.** TCP is a stream of bytes. You need [[message-framing]].
- **Sockets are not closed on the error path.** Each one keeps a descriptor. A common limit is 1,024 for each process, and then the program fails with "too many open files".
- **The server listens on 127.0.0.1.** Inside a container or on another machine nobody can reach it, and clients usually see "connection refused". Bind to `0.0.0.0` or to the right address.
- **No time limits.** `connect()` to a dead host can wait about two minutes on Linux, and `recv()` can wait forever. Set a [[timeout]] for both.

## One level deeper
**A successful `send()` proves little.** It says that the bytes are in the send buffer of your own kernel. The other program may never read them. Only an answer from that program is a proof.

**A descriptor is a reference, not the socket.** After `fork()` or `dup()`, several descriptors point to one socket. `close()` removes only one reference. The FIN leaves when the last one is gone. This explains a puzzling bug: the server "closed" the connection, but a child process still holds a copy, so the client waits forever. `shutdown()` acts on the socket itself, at once, for all holders.

**Closing too early can destroy your answer.** If unread data is still in the receive buffer, `close()` on Linux sends RST in place of FIN. The client may then throw away the end of the response. Servers that refuse a large upload therefore first send the answer, call `shutdown()` for writing, and read the rest for a short time.

**One thread for each socket has a price.** With 10,000 mostly silent clients you do not want 10,000 waiting threads. Set the sockets to non-blocking mode and ask the kernel which ones are ready. That is [[epoll]].

## Check yourself
? What does `accept()` return, and what happens to the listening socket?
! A new socket for one client. The listening socket does not change and continues to receive new connections.

? How can 50,000 clients all be connected to port 443 of one server?
! A connection is identified by four values. The clients differ in address or port, so each has its own entry. The real limits are memory and the number of descriptors.

? A client logs "connected in 5 ms" but never gets an answer, and the server's own log shows nothing. What could it be?
! The kernel finished the handshake and the connection waits in the accept queue. The program is too slow or blocked and does not call `accept()`. Check `Recv-Q` of the listening socket with `ss -ltn`.

? The program calls `close()`, but the peer sees no end of the connection. Why?
! Probably another descriptor for the same socket is open, for example in a child process. The FIN is sent only after the last `close()`. Use `shutdown()`, or mark descriptors as close-on-exec.
