short: A TCP connection is a record that two machines keep about one conversation. They agree on starting numbers in a three-way handshake, track a state, and close each direction separately.
lessons: tcp-udp/7, tcp-udp/1, tcp-udp/17, tcp-udp/3
---
## In plain words
You call a friend. You say "Can you hear me?" The friend answers "Yes, can you hear me?" You say "Yes." Now both of you know that both directions work, and you start to talk. At the end, each of you says goodbye, because one may finish earlier than the other.

A TCP connection works the same way. There is no wire or reserved path between the machines. A **TCP connection** is a record in the memory of two kernels, one on each side, that stores who the partner is, which byte comes next, and which state the conversation is in.

## Why it exists
The network below TCP moves single [[packet|packets]]. Each one travels alone. It can get lost, arrive twice, or arrive minutes late. A router does not know which packets belong together.

A program wants something else: one ordered stream of bytes in each direction. For that, both sides must remember things, and they must begin with the same facts. The handshake creates this common starting point. It answers three questions:

- Is somebody there, and can packets travel in **both** directions?
- From which number does each side start to count its bytes?
- Which options do both sides support, for example the largest segment size?

The states exist because the two machines never see the same moment. One side may think that the connection is open while the other has already rebooted. A clear set of states tells each side what to do with any packet that arrives.

## How it works
### Opening: three messages
A **SYN** is a packet with the flag "synchronize". It carries the sender's initial sequence number, a start value that is hard to guess.

```seq
Client -> Server: SYN, seq=300
Server --> Client: SYN-ACK, seq=800, ack=301
Client -> Server: ACK, ack=801
note: Both sides are ESTABLISHED
```

1. `connect()` sends the SYN. The client is now in SYN_SENT.
2. The server answers with its own number and confirms the client's number. It is in SYN_RECEIVED.
3. The client confirms the server's number. This third packet may already carry data.

Two messages are not enough. After two, the server would not know that its own number arrived. An old SYN that was delayed in the network could also open a connection that nobody wants. With three messages, the client answers such a wrong SYN-ACK with a reset (RST).

### Closing: each direction alone
A **FIN** means "I will send no more bytes". It does not mean "I stop reading". So each side sends its own FIN, and each FIN gets an ACK.

```graph
node ESTABLISHED 1 0
node FIN_WAIT_1 0 1
node FIN_WAIT_2 0 2
node TIME_WAIT 0 3
node CLOSE_WAIT 2 1
node LAST_ACK 2 2
node CLOSED 2 3
ESTABLISHED -> FIN_WAIT_1: we close first
ESTABLISHED -> CLOSE_WAIT: the peer closed first
FIN_WAIT_1 -> FIN_WAIT_2: ACK arrives
FIN_WAIT_2 -> TIME_WAIT: FIN arrives
CLOSE_WAIT -> LAST_ACK: app: close()
LAST_ACK -> CLOSED: ACK arrives
TIME_WAIT -> CLOSED: 60 s
```

The left path belongs to the side that closes first. It ends in **TIME_WAIT**, a waiting time of 60 seconds on Linux. If the last ACK was lost, the peer sends its FIN again, and somebody must still be there to answer. The wait also gives old packets time to disappear before the same addresses and ports are used again.

The right path has one step that no kernel can do alone: CLOSE_WAIT ends when **your program** calls `close()`.

## Worked example
The round trip between a client and a server is 30 ms. The server needs 10 ms for a request.

| Time | New connection | Open connection |
|---|---|---|
| 0 ms | SYN leaves | Request leaves |
| 15 ms | SYN arrives, SYN-ACK leaves | Request arrives |
| 25 ms | | Answer leaves |
| 30 ms | ACK and request leave | |
| 40 ms | | **Answer arrives** |
| 45 ms | Request arrives | |
| 55 ms | Answer leaves | |
| 70 ms | **Answer arrives** | |

The handshake costs exactly one round trip. A [[tls-handshake|TLS handshake]] in version 1.3 adds another one, so the first HTTPS answer arrives after 100 ms.

Now the end of the connection. Your service opens and closes 200 connections each second, and it closes first. Each one stays in TIME_WAIT for 60 seconds. So `200 x 60 = 12,000` sockets are in TIME_WAIT at any moment. This is normal and costs little memory. The limit is the client's ports: Linux offers 28,232 by default (32768 to 60999) for one destination. `28,232 / 60` gives about 470 new connections per second.

## In code
This is a simulation of the state machine with no real network. Each segment that one side sends becomes an event for the other side. The first run closes correctly. In the second run the server program forgets `close()`. Two things are simplified. A real listening socket stays in LISTEN and gets a new socket for each client. And if both sides close at the same moment, they pass through one more state, CLOSING.

```python
RULES = {  # (state, event) -> (new state, segment to send)
    ("CLOSED", "listen"): ("LISTEN", None),
    ("CLOSED", "connect"): ("SYN_SENT", "SYN"),
    ("LISTEN", "SYN"): ("SYN_RECEIVED", "SYN-ACK"),
    ("SYN_SENT", "SYN-ACK"): ("ESTABLISHED", "ACK"),
    ("SYN_RECEIVED", "ACK"): ("ESTABLISHED", None),
    ("ESTABLISHED", "close"): ("FIN_WAIT_1", "FIN"),
    ("ESTABLISHED", "FIN"): ("CLOSE_WAIT", "ACK"),
    ("FIN_WAIT_1", "ACK"): ("FIN_WAIT_2", None),
    ("FIN_WAIT_2", "FIN"): ("TIME_WAIT", "ACK"),
    ("CLOSE_WAIT", "close"): ("LAST_ACK", "FIN"),
    ("LAST_ACK", "ACK"): ("CLOSED", None),
    ("TIME_WAIT", "timer"): ("CLOSED", None),
    ("FIN_WAIT_2", "timer"): ("CLOSED", None),  # Linux: tcp_fin_timeout
}
NAMES = ["client", "server"]

def step(state, who, event, trace):
    while event:  # a segment from one side is an event for the other side
        state[who], sent = RULES[state[who], event]
        if trace:
            print(f"{NAMES[who]}: {event} -> {state[who]}")
        who, event = 1 - who, sent

def run(server_closes, trace):
    state = ["CLOSED", "CLOSED"]
    step(state, 1, "listen", trace)
    step(state, 0, "connect", trace)
    step(state, 0, "close", trace)
    if server_closes:
        step(state, 1, "close", trace)
    step(state, 0, "timer", trace)
    print(f"end: client {state[0]}, server {state[1]}")

run(True, True)
run(False, False)
```

```java
import java.util.*;

public class Main {
    record Next(String state, String send) {}

    static final Map<String, Next> RULES = new HashMap<>(); // "state event" -> what happens
    static final String[] NAMES = {"client", "server"};

    static void rule(String from, String event, String to, String send) {
        RULES.put(from + " " + event, new Next(to, send));
    }

    static void step(String[] state, int who, String event, boolean trace) {
        while (event != null) { // a segment from one side is an event for the other side
            Next n = RULES.get(state[who] + " " + event);
            state[who] = n.state();
            if (trace) System.out.println(NAMES[who] + ": " + event + " -> " + n.state());
            who = 1 - who;
            event = n.send();
        }
    }

    static void run(boolean serverCloses, boolean trace) {
        String[] state = {"CLOSED", "CLOSED"};
        step(state, 1, "listen", trace);
        step(state, 0, "connect", trace);
        step(state, 0, "close", trace);
        if (serverCloses) step(state, 1, "close", trace);
        step(state, 0, "timer", trace);
        System.out.println("end: client " + state[0] + ", server " + state[1]);
    }

    public static void main(String[] args) {
        rule("CLOSED", "listen", "LISTEN", null);
        rule("CLOSED", "connect", "SYN_SENT", "SYN");
        rule("LISTEN", "SYN", "SYN_RECEIVED", "SYN-ACK");
        rule("SYN_SENT", "SYN-ACK", "ESTABLISHED", "ACK");
        rule("SYN_RECEIVED", "ACK", "ESTABLISHED", null);
        rule("ESTABLISHED", "close", "FIN_WAIT_1", "FIN");
        rule("ESTABLISHED", "FIN", "CLOSE_WAIT", "ACK");
        rule("FIN_WAIT_1", "ACK", "FIN_WAIT_2", null);
        rule("FIN_WAIT_2", "FIN", "TIME_WAIT", "ACK");
        rule("CLOSE_WAIT", "close", "LAST_ACK", "FIN");
        rule("LAST_ACK", "ACK", "CLOSED", null);
        rule("TIME_WAIT", "timer", "CLOSED", null);
        rule("FIN_WAIT_2", "timer", "CLOSED", null); // Linux: tcp_fin_timeout
        run(true, true);
        run(false, false);
    }
}
```

```cpp
#include <array>
#include <iostream>
#include <map>
#include <string>
#include <utility>

using Pair = std::pair<std::string, std::string>;
using State = std::array<std::string, 2>;

const std::map<Pair, Pair> RULES = {  // {state, event} -> {new state, segment to send}
    {{"CLOSED", "listen"}, {"LISTEN", ""}},
    {{"CLOSED", "connect"}, {"SYN_SENT", "SYN"}},
    {{"LISTEN", "SYN"}, {"SYN_RECEIVED", "SYN-ACK"}},
    {{"SYN_SENT", "SYN-ACK"}, {"ESTABLISHED", "ACK"}},
    {{"SYN_RECEIVED", "ACK"}, {"ESTABLISHED", ""}},
    {{"ESTABLISHED", "close"}, {"FIN_WAIT_1", "FIN"}},
    {{"ESTABLISHED", "FIN"}, {"CLOSE_WAIT", "ACK"}},
    {{"FIN_WAIT_1", "ACK"}, {"FIN_WAIT_2", ""}},
    {{"FIN_WAIT_2", "FIN"}, {"TIME_WAIT", "ACK"}},
    {{"CLOSE_WAIT", "close"}, {"LAST_ACK", "FIN"}},
    {{"LAST_ACK", "ACK"}, {"CLOSED", ""}},
    {{"TIME_WAIT", "timer"}, {"CLOSED", ""}},
    {{"FIN_WAIT_2", "timer"}, {"CLOSED", ""}},  // Linux: tcp_fin_timeout
};

void step(State& state, size_t who, std::string event, bool trace) {
    while (!event.empty()) {  // a segment from one side is an event for the other side
        const auto& [next, send] = RULES.at({state[who], event});
        state[who] = next;
        if (trace) std::cout << (who ? "server: " : "client: ") << event << " -> " << next << "\n";
        who = 1 - who;
        event = send;
    }
}

void run(bool serverCloses, bool trace) {
    State state{"CLOSED", "CLOSED"};
    step(state, 1, "listen", trace);
    step(state, 0, "connect", trace);
    step(state, 0, "close", trace);
    if (serverCloses) step(state, 1, "close", trace);
    step(state, 0, "timer", trace);
    std::cout << "end: client " << state[0] << ", server " << state[1] << "\n";
}

int main() {
    run(true, true);
    run(false, false);
}
```

```go
package main

import "fmt"

type key struct{ state, event string }
type next struct{ state, send string }

var rules = map[key]next{
	{"CLOSED", "listen"}:      {"LISTEN", ""},
	{"CLOSED", "connect"}:     {"SYN_SENT", "SYN"},
	{"LISTEN", "SYN"}:         {"SYN_RECEIVED", "SYN-ACK"},
	{"SYN_SENT", "SYN-ACK"}:   {"ESTABLISHED", "ACK"},
	{"SYN_RECEIVED", "ACK"}:   {"ESTABLISHED", ""},
	{"ESTABLISHED", "close"}:  {"FIN_WAIT_1", "FIN"},
	{"ESTABLISHED", "FIN"}:    {"CLOSE_WAIT", "ACK"},
	{"FIN_WAIT_1", "ACK"}:     {"FIN_WAIT_2", ""},
	{"FIN_WAIT_2", "FIN"}:     {"TIME_WAIT", "ACK"},
	{"CLOSE_WAIT", "close"}:   {"LAST_ACK", "FIN"},
	{"LAST_ACK", "ACK"}:       {"CLOSED", ""},
	{"TIME_WAIT", "timer"}:    {"CLOSED", ""},
	{"FIN_WAIT_2", "timer"}:   {"CLOSED", ""}, // Linux: tcp_fin_timeout
}

var names = [2]string{"client", "server"}

func step(state *[2]string, who int, event string, trace bool) {
	for event != "" { // a segment from one side is an event for the other side
		n := rules[key{state[who], event}]
		state[who] = n.state
		if trace {
			fmt.Printf("%s: %s -> %s\n", names[who], event, n.state)
		}
		who, event = 1-who, n.send
	}
}

func run(serverCloses, trace bool) {
	state := [2]string{"CLOSED", "CLOSED"}
	step(&state, 1, "listen", trace)
	step(&state, 0, "connect", trace)
	step(&state, 0, "close", trace)
	if serverCloses {
		step(&state, 1, "close", trace)
	}
	step(&state, 0, "timer", trace)
	fmt.Printf("end: client %s, server %s\n", state[0], state[1])
}

func main() {
	run(true, true)
	run(false, false)
}
```

```js
const RULES = { // state -> event -> [new state, segment to send]
  CLOSED: { listen: ['LISTEN'], connect: ['SYN_SENT', 'SYN'] },
  LISTEN: { SYN: ['SYN_RECEIVED', 'SYN-ACK'] },
  SYN_SENT: { 'SYN-ACK': ['ESTABLISHED', 'ACK'] },
  SYN_RECEIVED: { ACK: ['ESTABLISHED'] },
  ESTABLISHED: { close: ['FIN_WAIT_1', 'FIN'], FIN: ['CLOSE_WAIT', 'ACK'] },
  FIN_WAIT_1: { ACK: ['FIN_WAIT_2'] },
  FIN_WAIT_2: { FIN: ['TIME_WAIT', 'ACK'], timer: ['CLOSED'] }, // Linux: tcp_fin_timeout
  CLOSE_WAIT: { close: ['LAST_ACK', 'FIN'] },
  LAST_ACK: { ACK: ['CLOSED'] },
  TIME_WAIT: { timer: ['CLOSED'] },
};
const NAMES = ['client', 'server'];

function step(state, who, event, trace) {
  while (event) { // a segment from one side is an event for the other side
    const [next, send] = RULES[state[who]][event];
    state[who] = next;
    if (trace) console.log(`${NAMES[who]}: ${event} -> ${next}`);
    who = 1 - who;
    event = send;
  }
}

function run(serverCloses, trace) {
  const state = ['CLOSED', 'CLOSED'];
  step(state, 1, 'listen', trace);
  step(state, 0, 'connect', trace);
  step(state, 0, 'close', trace);
  if (serverCloses) step(state, 1, 'close', trace);
  step(state, 0, 'timer', trace);
  console.log(`end: client ${state[0]}, server ${state[1]}`);
}

run(true, true);
run(false, false);
```

```output
server: listen -> LISTEN
client: connect -> SYN_SENT
server: SYN -> SYN_RECEIVED
client: SYN-ACK -> ESTABLISHED
server: ACK -> ESTABLISHED
client: close -> FIN_WAIT_1
server: FIN -> CLOSE_WAIT
client: ACK -> FIN_WAIT_2
server: close -> LAST_ACK
client: FIN -> TIME_WAIT
server: ACK -> CLOSED
client: timer -> CLOSED
end: client CLOSED, server CLOSED
end: client CLOSED, server CLOSE_WAIT
```

**What differs between the languages.** The simulation is the same, but real sockets are closed in different ways. Use `with` in Python, try-with-resources in Java, a destructor in C++ ([[raii|RAII]]) and `defer conn.Close()` in Go. In Node, a `net` server ends its own side automatically when the client's FIN arrives, unless you set `allowHalfOpen: true`. Without these habits, one early `return` leaves a socket in CLOSE_WAIT.

## What goes wrong
| Symptom | Cause | Fix |
|---|---|---|
| CLOSE_WAIT grows for days, then "too many open files" | Your program received the FIN but never calls `close()` | Close on every path, also after errors |
| Thousands of TIME_WAIT, then "cannot assign requested address" | One new connection per request uses up the client's ports | Reuse connections with a connection pool |
| Many SYN_SENT, calls hang | No reply: a firewall drops the packets or the host is down | Check the path. Set a connect timeout |
| "Connection refused" at once | The host answered with RST: nothing listens on this port | Start the process, check port and address |
| "Connection reset by peer" | The peer crashed, or a middlebox forgot the idle connection | Retry safe requests, close idle connections earlier |

A common wrong fix is to lower `tcp_fin_timeout` against TIME_WAIT. This setting limits FIN_WAIT_2 for sockets that the program has already closed. TIME_WAIT is a constant in the Linux source, so the setting has no effect on it.

## One level deeper
**A dead peer is invisible.** If the other machine loses power, no FIN and no RST is sent. Your side stays ESTABLISHED. When you send, Linux tries again for about 15 minutes with the default `tcp_retries2` of 15. When you only wait for data, nothing happens at all. TCP keepalive can detect this, but it is off by default, and its first probe comes after 2 hours. So every read needs a time limit.

**The connect timeout is long.** Linux repeats an unanswered SYN after 1 second. Older kernels sent 6 copies with doubling pauses and gave up after 127 seconds. Current ones first send 4 copies one second apart, then 6 with doubling pauses, and give up after about 131 seconds. Your user has left long before.

**Memory differs by state.** A half-open connection on the server is a small request record. A full [[socket|socket]] with its buffers is created only after the final ACK. An attacker can still fill the queue of half-open connections. That is a [[syn-flood|SYN flood]].

**TIME_WAIT can be reused safely.** With TCP timestamps, a new outgoing connection may take a port that is still in TIME_WAIT, because old packets carry an older timestamp. Linux controls this with `tcp_tw_reuse`. The default value 2 allows it only for loopback traffic.

**The peer can finish first without a problem.** One side sends FIN with `shutdown(SHUT_WR)` and continues to read. This half-close is useful for "here is my whole input, now send me the result".

## Check yourself
? Why does the handshake need three messages and not two?
! Each side must send its starting number and learn that it arrived. After two messages the server does not know whether its SYN-ACK arrived. The third message also protects against an old SYN that arrives late.

? Which side gets TIME_WAIT, and why does it wait?
! The side that closes first. It must be able to repeat the last ACK if that packet is lost, and old packets must disappear before the same addresses and ports are used again.

? `ss` shows 9,000 sockets in CLOSE_WAIT on your server. Is the network the problem?
! No. The clients closed, and the kernel confirmed it. Your program did not call `close()`. Search for a path that skips it, often an exception or an early return.

? You pull the network cable of a database server. The application waits for an answer and shows no error for a long time. Why?
! No packet tells the application's machine that the peer is gone. The connection is still ESTABLISHED in its memory. A reader without a time limit waits until keepalive notices, which is off by default. Set a read timeout.
