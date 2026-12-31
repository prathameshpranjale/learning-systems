short: A graceful shutdown means: after the request to stop, a program takes no new work, finishes or returns what it has, and exits before the deadline. In a container, PID 1 gets this request.
lessons: containers/11, linux/19, microservices/8
---
## In plain words
A shop closes at eight. A good shop locks the entrance at eight, serves the people who are inside, counts the money, and switches off the light. A bad shop cuts the power at eight, with customers at the till.

A **graceful shutdown** is the good way. The platform sends the signal **SIGTERM**, which means "please end". The program stops taking new work, finishes or gives back the open work, and exits. If it is too slow, the platform sends **SIGKILL**, which ends it at once. In a container, the first process, **PID 1**, receives the SIGTERM.

## Why it exists
Programs stop all the time, and mostly nothing is wrong: a release, fewer copies at night, a new version of the operating system. With 20 copies and 6 releases a day, that is 120 stops per day.

If each stop simply kills the program, open requests end with an error. A payment may be charged but not saved. A lock stays taken until it times out.

Containers add a second problem. On a normal Linux machine, PID 1 is an init program such as systemd. In a container it is whatever you start, and the kernel treats PID 1 in a special way. Many programs that stopped well on a server ignore SIGTERM in a container.

## How it works
```seq
Platform -> Program: SIGTERM
Program -> Balancer: health check answers "not ready"
Balancer --> Program: last requests still arrive
Program -> Program: close the listener
Program -> Program: finish open requests
Program -> Database: close connections
Program --> Platform: exit code 0
note: If the grace period ends first: SIGKILL, code 137
```

1. The program has a handler for SIGTERM, see [[signals]]. The handler only sets a flag.
2. The [[health-check|readiness check]] now fails, so callers will go elsewhere. Kubernetes also takes a stopping Pod out of the list by itself. Both need time, so the program still accepts requests for some seconds.
3. It closes the listening socket. No new connection can start.
4. It waits for the open requests, with a time limit of its own.
5. Work that does not fit into the limit goes back, for example to the [[message-queue|queue]].
6. It closes connections, writes buffers, and exits.

The time limit of the platform is the **grace period**: 10 seconds for `docker stop`, 30 seconds in Kubernetes.

### Why PID 1 is special
Every signal has a default action. For SIGTERM it is "end the process". For PID 1 of a container, the kernel **does not apply default actions**. Without a handler, SIGTERM has no effect. The only exceptions are SIGKILL and SIGSTOP, if they are sent from outside the container. The program runs on until the SIGKILL.

PID 1 also inherits every process whose parent has died, and it must collect their exit codes. If it does not, they stay as **zombies** and use up process numbers.

A small init such as **tini** solves both. `docker run --init` starts it as PID 1. It passes signals to your program and collects zombies.

## Worked example
A service runs in Kubernetes. When a Pod stops, two things start at the same moment: the Pod gets SIGTERM, and its address is removed from all nodes. Say the second takes 3 seconds, and the Pod gets 120 requests per second.

**Closing at once.** New connections are refused for 3 seconds: 3 × 120 = 360 errors per stop. With 120 stops a day, that is 43,200 errors a day, although no program ever crashed.

**Waiting first.** A `preStop` step sleeps 5 seconds before the SIGTERM is sent. The longest request takes 8 seconds, and closing the database connections takes 2.

```timeline
unit s
New connections: 0-3 still arrive
preStop sleep: 0-5 works as normal
Open requests: 5-13 worst case
Cleanup: 13-15 close connections
Grace period: 0-30 SIGKILL at the end
```

After second 3, no new connections come. But a client that already has an open connection can send one more request on it, even at second 5. So the worst case is 5 + 8 + 2 = 15 seconds, which is less than 30. The sleep counts as part of the grace period. If one export request takes 40 seconds, the sum is 5 + 40 + 2 = 47. Then you must raise the grace period above 47 seconds, or make the export a background job.

## In code
The handlers and hooks are the real ones of each language, the work is a simulation. Python and C++ raise a real SIGTERM in their own process. Java, Go and Node only start the same code themselves, because sending the signal does not work in the same way on every system. Time runs in ticks, and each request needs some ticks. SIGTERM comes in tick 2. The program accepts requests for one more tick and has 6 ticks in total to finish. Request D is too long.

```python
import signal

ARRIVALS = {1: {"A": 1, "B": 3}, 2: {"C": 2, "D": 9}, 3: {"E": 1}, 4: {"F": 1}}
LAG, LIMIT = 1, 6                       # ticks after the signal
stopping = False

def on_term(signum, frame):
    global stopping
    stopping = True                     # only a flag, the loop does the rest

def tick(t, closed):
    for name, ticks in ARRIVALS.get(t, {}).items():
        if closed:
            print(f"tick {t}: refuse {name}")
        else:
            print(f"tick {t}: accept {name}")
            open_work[name] = ticks
    for name in list(open_work):        # a copy, because we remove from the original
        open_work[name] -= 1
        if open_work[name] == 0:
            del open_work[name]
            print(f"tick {t}: finish {name}")

signal.signal(signal.SIGTERM, on_term)
open_work, t = {}, 0
while not stopping:
    t += 1
    tick(t, closed=False)
    if t == 2:
        signal.raise_signal(signal.SIGTERM)

end, close = t + LIMIT, t + LAG
print(f"tick {t}: SIGTERM, not ready any more")
while t < end and (t <= close or open_work):
    t += 1
    tick(t, closed=t > close)
for name in open_work:
    print(f"tick {t}: limit reached, give {name} back to the queue")
print("clean exit")
```

```java
import java.util.*;

public class Main {
    static final int LAG = 1, LIMIT = 6;                     // ticks after the signal
    static final Map<Integer, String> ARRIVALS =             // name and ticks of work
        Map.of(1, "A1 B3", 2, "C2 D9", 3, "E1", 4, "F1");
    static final Map<String, Integer> open = new TreeMap<>();
    static int t = 0;

    static void tick(boolean closed) {
        t++;
        for (String r : ARRIVALS.getOrDefault(t, "").split(" ")) {
            if (r.isEmpty()) continue;
            String name = r.substring(0, 1);
            System.out.println("tick " + t + (closed ? ": refuse " : ": accept ") + name);
            if (!closed) open.put(name, r.charAt(1) - '0');
        }
        open.replaceAll((name, left) -> left - 1);
        open.entrySet().removeIf(e -> {
            if (e.getValue() == 0) System.out.println("tick " + t + ": finish " + e.getKey());
            return e.getValue() == 0;
        });
    }

    static void drain() {
        int end = t + LIMIT, close = t + LAG;
        System.out.println("tick " + t + ": SIGTERM, not ready any more");
        while (t < end && (t <= close || !open.isEmpty())) tick(t + 1 > close);
        for (String name : open.keySet())
            System.out.println("tick " + t + ": limit reached, give " + name
                + " back to the queue");
        System.out.println("clean exit");
    }

    public static void main(String[] args) {
        // The JVM runs this thread on SIGTERM and also on System.exit
        Runtime.getRuntime().addShutdownHook(new Thread(Main::drain));
        tick(false);
        tick(false);
        System.exit(0);                                      // stands for the SIGTERM
    }
}
```

```cpp
#include <csignal>
#include <iostream>
#include <map>
#include <string>

constexpr int LAG = 1, LIMIT = 6;                    // ticks after the signal
const std::map<int, std::map<char, int>> arrivals = {
    {1, {{'A', 1}, {'B', 3}}}, {2, {{'C', 2}, {'D', 9}}}, {3, {{'E', 1}}}, {4, {{'F', 1}}}};
std::map<char, int> open_work;                       // name -> ticks of work left
int t = 0;

volatile std::sig_atomic_t stopping = 0;             // safe to write in a handler
extern "C" void on_term(int) { stopping = 1; }       // only a flag, the loop does the rest

void tick(bool closed) {
    ++t;
    if (auto now = arrivals.find(t); now != arrivals.end())
        for (auto [name, ticks] : now->second) {
            std::cout << "tick " << t << (closed ? ": refuse " : ": accept ") << name << "\n";
            if (!closed) open_work[name] = ticks;
        }
    for (auto it = open_work.begin(); it != open_work.end();) {
        if (--it->second > 0) { ++it; continue; }
        std::cout << "tick " << t << ": finish " << it->first << "\n";
        it = open_work.erase(it);
    }
}

int main() {
    std::signal(SIGTERM, on_term);
    while (!stopping) {
        tick(false);
        if (t == 2) std::raise(SIGTERM);
    }
    const int end = t + LIMIT, close = t + LAG;
    std::cout << "tick " << t << ": SIGTERM, not ready any more\n";
    while (t < end && (t <= close || !open_work.empty())) tick(t + 1 > close);
    for (auto& [name, left] : open_work)
        std::cout << "tick " << t << ": limit reached, give " << name << " back to the queue\n";
    std::cout << "clean exit\n";
}
```

```go
package main

import (
	"fmt"
	"os"
	"os/signal"
	"syscall"
)

type request struct {
	name string
	left int // ticks of work
}
const lag, limit = 1, 6 // ticks after the signal
var arrivals = map[int][]request{1: {{"A", 1}, {"B", 3}}, 2: {{"C", 2}, {"D", 9}},
	3: {{"E", 1}}, 4: {{"F", 1}}}
var open, t = []request{}, 0

func tick(closed bool) {
	t++
	for _, r := range arrivals[t] {
		if closed {
			fmt.Printf("tick %d: refuse %s\n", t, r.name)
		} else {
			fmt.Printf("tick %d: accept %s\n", t, r.name)
			open = append(open, r)
		}
	}
	var rest []request
	for _, r := range open {
		if r.left--; r.left > 0 {
			rest = append(rest, r)
		} else {
			fmt.Printf("tick %d: finish %s\n", t, r.name)
		}
	}
	open = rest
}

func main() {
	stop := make(chan os.Signal, 1) // room for one, or the signal can be lost
	signal.Notify(stop, syscall.SIGTERM)
	tick(false)
	tick(false)
	stop <- syscall.SIGTERM // stands for the signal from outside
	<-stop
	end, closing := t+limit, t+lag
	fmt.Printf("tick %d: SIGTERM, not ready any more\n", t)
	for t < end && (t <= closing || len(open) > 0) {
		tick(t+1 > closing)
	}
	for _, r := range open {
		fmt.Printf("tick %d: limit reached, give %s back to the queue\n", t, r.name)
	}
	fmt.Println("clean exit")
}
```

```js
const ARRIVALS = { 1: { A: 1, B: 3 }, 2: { C: 2, D: 9 }, 3: { E: 1 }, 4: { F: 1 } };
const LAG = 1, LIMIT = 6;                    // ticks after the signal
const open = new Map();                      // name -> ticks of work left
let t = 0, stopping = false;

process.on('SIGTERM', () => { stopping = true; }); // only a flag, the loop does the rest

function tick(closed) {
  t++;
  for (const [name, ticks] of Object.entries(ARRIVALS[t] ?? {})) {
    console.log(`tick ${t}: ${closed ? 'refuse' : 'accept'} ${name}`);
    if (!closed) open.set(name, ticks);
  }
  for (const [name, left] of open) {         // a Map allows changes during the loop
    if (left > 1) {
      open.set(name, left - 1);
    } else {
      open.delete(name);
      console.log(`tick ${t}: finish ${name}`);
    }
  }
}

while (!stopping) {
  tick(false);
  if (t === 2) process.emit('SIGTERM');      // calls the handler, like a signal from outside
}

const end = t + LIMIT, close = t + LAG;
console.log(`tick ${t}: SIGTERM, not ready any more`);
while (t < end && (t <= close || open.size)) tick(t + 1 > close);
for (const name of open.keys()) {
  console.log(`tick ${t}: limit reached, give ${name} back to the queue`);
}
console.log('clean exit');
```

```output
tick 1: accept A
tick 1: accept B
tick 1: finish A
tick 2: accept C
tick 2: accept D
tick 2: SIGTERM, not ready any more
tick 3: accept E
tick 3: finish B
tick 3: finish C
tick 3: finish E
tick 4: refuse F
tick 8: limit reached, give D back to the queue
clean exit
```

E came after the signal and was still served. F came later and was refused, so by then no caller should send anything. D did not fit, but it is not lost.

**What differs between the languages.** Java has no handler in its official API. The JVM catches SIGTERM itself and starts the shutdown hooks. After a real SIGTERM its exit code is 143, not 0. Python, Go and Node need a handler from you. In C++ the handler may do almost nothing safely, so it sets a flag of the type `sig_atomic_t`.

## What goes wrong
- **A shell is PID 1.** `CMD node server.js` starts `/bin/sh -c`, and the shell may not pass the signal on. Write `CMD ["node", "server.js"]`. End a start script with `exec "$@"`.
- **Every stop takes exactly 10 or 30 seconds, and the code is 137.** Nobody reacted to SIGTERM. 137 is 128 + 9, the number of SIGKILL. Check the handler and PID 1.
- **Errors at each release, although the program stops cleanly.** It closes the listener before the callers know. Wait a few seconds first.
- **The program never finishes.** A [[websocket-sse|WebSocket]] stays open for hours. Tell the clients to connect again, and close after your own limit.

| Situation | Do |
|---|---|
| The program handles SIGTERM and starts no others | Run it directly as PID 1 |
| No handler, or it starts other programs | Add tini or `--init` |
| Jobs longer than the grace period | Save progress, or return the job to the queue |

## One level deeper
**You can see the handler from outside.** The line `SigCgt` in `/proc/PID/status` is a bit mask of all signals with a handler. Signal 15 is bit 14, so the bit `0x4000` must be set. In `0000000000004002` it is set, together with the bit of signal 2. If it is missing for PID 1, SIGTERM will do nothing.

**An init makes the stop fast, not graceful.** With tini, your program is not PID 1, so the default action works again and SIGTERM kills it at once. Open requests are still lost. Only your own handler can finish them.

**Idle connections must be closed too.** With HTTP keep-alive, a client can send its next request on an old connection, although the listener is closed. HTTP/1.1 servers answer with `Connection: close`, and HTTP/2 servers send a `GOAWAY` frame. Go's `Shutdown` closes idle connections and waits for active ones, but it does not wait for WebSockets.

**A clean stop is only an optimization.** A power failure sends no signal. So the system must stay correct after a SIGKILL at any line: [[idempotency|idempotent]] jobs, a [[transaction]] around related changes, and messages that are confirmed only after the work. The graceful shutdown then makes the normal case cheap and invisible. If your data is right only after a clean stop, the design has a fault.

## Check yourself
? What is the difference between SIGTERM and SIGKILL?
! A program can handle SIGTERM and clean up before it exits. SIGKILL cannot be handled or ignored. The kernel ends the process at once.

? Why should a server continue to accept requests for a few seconds after SIGTERM?
! Load balancers and other nodes need time to learn that this copy is leaving. Until then they still send requests, and a closed listener would refuse them.

? A Python script without a handler stops at once with Ctrl+C on your laptop. In a container, `docker stop` takes 10 seconds. Why?
! Python installs a handler for SIGINT (Ctrl+C) but not for SIGTERM. In the container the script is PID 1, and there the kernel does not apply the default action. After 10 seconds comes SIGKILL.

? The grace period is 30 seconds, `preStop` sleeps 20, and requests take up to 15. What happens?
! The sleep counts too, so only 10 seconds are left after SIGTERM. A request that arrives on an open connection near the end of the sleep and needs 15 seconds is cut by SIGKILL. Shorten the sleep or raise the grace period above 35 seconds plus the cleanup.
