short: A health check is a small question that a machine asks a program again and again: do you still work? The answer decides if the program gets traffic, or if it is restarted.
lessons: microservices/8, distributed-systems/13, networks/3, system-design/4
---
## In plain words
A swimming teacher asks a pupil every few minutes: "All fine?" There are two different bad answers. "I need a short break" means: do not give me the next exercise, I will come back. No answer at all means: pull me out of the water now. The teacher must not mix them up.

A **health check** is this repeated question between machines. A checker, such as a [[load-balancer]] or Kubernetes, sends a small request to each copy of a program. After several bad answers it acts. It either stops sending work to this copy, or it restarts it.

## Why it exists
The operating system knows if a process exists. That is not enough. A process can exist and still be useless:

- All threads wait for each other in a [[deadlock]].
- It has started, but it still loads its data for 40 seconds.
- Its connection to an important system is broken, and every answer is an error.

Without checks, users find the ill copy. With four copies, one that hangs makes every fourth request fail, until a person sees it and restarts it by hand. At night this may take an hour. A machine can notice it in half a minute.

## How it works
The program offers a small address, often `/health` or `/ready`. The checker sends an [[http-request|HTTP request]] at a fixed interval. In Kubernetes every status from 200 to 399 counts as healthy. Any other status, or no answer in time, is a failure.

```seq
Checker -> Program: GET /ready
Program --> Checker: 200
Checker -> Program: GET /ready
note: No answer within the timeout: failure 1
Checker -> Program: GET /ready
note: No answer: failure 2, still in service
Checker -> Program: GET /ready
note: Failure 3: the threshold is reached, now act
```

One failure proves little. A packet was lost, or the program paused for a moment. So the checker waits for several failures **in a row**. One success sets the count back to zero.

### Three questions, three actions
Kubernetes calls its checks **probes**:

| Probe | Question | Action after the threshold |
|---|---|---|
| Startup | Has it finished starting? | Restart. The other two wait until it succeeds |
| Liveness | Is it stuck, so that only a restart helps? | Restart the container |
| Readiness | Can it take requests now? | Take it out of the traffic. No restart |

The defaults are the same for all three: ask every 10 seconds, wait 1 second for the answer, act after 3 failures.

### Active and passive
These are **active** checks: they send extra requests. A **passive** check watches the real traffic instead and removes a server that returns many errors. Active checks also work at night without users. Passive checks see errors that `/health` does not see. Good balancers use both.

## Worked example
A program hangs right after a good check at second 0. It gets 50 requests per second. How long do users see errors?

| Setting | Failed checks end at | Out of traffic after | Lost requests |
|---|---|---|---|
| Every 10 s, timeout 1 s, 3 failures | 11, 21, 31 | 31 s | 31 × 50 = 1,550 |
| Every 5 s, timeout 1 s, 2 failures | 6, 11 | 11 s | 11 × 50 = 550 |
| Every 2 s, timeout 1 s, 1 failure | 3 | 3 s | 3 × 50 = 150 |

The last line looks best, but one pause of a little more than a second is enough to remove a healthy copy. Under heavy load, all copies become slow together. Then this setting removes them one after another.

Now the restart. A liveness probe with the defaults acts at second 31. Kubernetes first sends `SIGTERM` and waits up to 30 seconds. The hanging program does not react, so it is killed at second 61. If it needs 20 seconds to start, it works again at about second 81.

```timeline
unit s
Program: 0-31! hangs; 31-61! ignores SIGTERM; 61-81 starts; 81-95 works
Traffic: 0-31! errors; 31-81 the other copies; 81-95 all copies
```

## In code
This is a simulation. One step is one round of checks. Four copies run for 24 steps. The database is down in steps 3 to 8, and copy 2 hangs in step 13. A restart takes 6 steps. Three designs differ only in who asks the database. The digits show how many copies get traffic in each step.

```python
COPIES, STEPS, THRESHOLD, START_TIME = 4, 24, 3, 6

def run(name, live_asks_db, ready_asks_db):
    copies = [{"hung": False, "ready": True, "starting": 0, "live_bad": 0, "ready_bad": 0}
              for _ in range(COPIES)]
    restarts, line = 0, ""
    for step in range(1, STEPS + 1):
        db_ok = not 3 <= step <= 8
        if step == 13:
            copies[1]["hung"] = True
        for c in copies:
            if c["starting"] > 0:
                c["starting"] -= 1
                c["ready"] = c["starting"] == 0
                continue
            live = not c["hung"] and (db_ok or not live_asks_db)
            ready = not c["hung"] and (db_ok or not ready_asks_db)
            c["live_bad"] = 0 if live else c["live_bad"] + 1      # only failures in a row count
            c["ready_bad"] = 0 if ready else c["ready_bad"] + 1
            c["ready"] = ready or (c["ready"] and c["ready_bad"] < THRESHOLD)
            if c["live_bad"] == THRESHOLD:                        # a restart also cures a hang
                c.update(hung=False, ready=False, starting=START_TIME, live_bad=0, ready_bad=0)
                restarts += 1
        line += str(sum(c["ready"] for c in copies))
    print(f"{name}: {line} restarts {restarts}")

run("both ask the database ", True, True)
run("only readiness asks it", False, True)
run("nobody asks it        ", False, False)
```

```java
public class Main {
    static final int COPIES = 4, STEPS = 24, THRESHOLD = 3, START_TIME = 6;

    static class Copy {
        boolean hung, ready = true;
        int starting, liveBad, readyBad;
    }

    static void run(String name, boolean liveAsksDb, boolean readyAsksDb) {
        var copies = new Copy[COPIES];
        for (int i = 0; i < COPIES; i++) copies[i] = new Copy();
        int restarts = 0;
        var line = new StringBuilder();
        for (int step = 1; step <= STEPS; step++) {
            boolean dbOk = step < 3 || step > 8;
            if (step == 13) copies[1].hung = true;
            int inTraffic = 0;
            for (Copy c : copies) {
                if (c.starting > 0) {
                    c.ready = --c.starting == 0;
                } else {
                    boolean live = !c.hung && (dbOk || !liveAsksDb);
                    boolean ready = !c.hung && (dbOk || !readyAsksDb);
                    c.liveBad = live ? 0 : c.liveBad + 1;         // only failures in a row count
                    c.readyBad = ready ? 0 : c.readyBad + 1;
                    c.ready = ready || (c.ready && c.readyBad < THRESHOLD);
                    if (c.liveBad == THRESHOLD) {                 // a restart also cures a hang
                        c.hung = c.ready = false;
                        c.liveBad = c.readyBad = 0;
                        c.starting = START_TIME;
                        restarts++;
                    }
                }
                if (c.ready) inTraffic++;
            }
            line.append(inTraffic);
        }
        System.out.println(name + ": " + line + " restarts " + restarts);
    }

    public static void main(String[] args) {
        run("both ask the database ", true, true);
        run("only readiness asks it", false, true);
        run("nobody asks it        ", false, false);
    }
}
```

```cpp
#include <array>
#include <iostream>
#include <string>

constexpr int copies_n = 4, steps = 24, threshold = 3, start_time = 6;

struct Copy {
    bool hung = false, ready = true;
    int starting = 0, live_bad = 0, ready_bad = 0;
};

void run(const std::string& name, bool live_asks_db, bool ready_asks_db) {
    std::array<Copy, copies_n> copies{};
    int restarts = 0;
    std::string line;
    for (int step = 1; step <= steps; step++) {
        const bool db_ok = step < 3 || step > 8;
        if (step == 13) copies[1].hung = true;
        int in_traffic = 0;
        for (Copy& c : copies) {
            if (c.starting > 0) {
                c.ready = --c.starting == 0;
            } else {
                const bool live = !c.hung && (db_ok || !live_asks_db);
                const bool ready = !c.hung && (db_ok || !ready_asks_db);
                c.live_bad = live ? 0 : c.live_bad + 1;           // only failures in a row count
                c.ready_bad = ready ? 0 : c.ready_bad + 1;
                c.ready = ready || (c.ready && c.ready_bad < threshold);
                if (c.live_bad == threshold) {                    // a restart also cures a hang
                    c = Copy{};
                    c.ready = false;
                    c.starting = start_time;
                    restarts++;
                }
            }
            in_traffic += c.ready;
        }
        line += std::to_string(in_traffic);
    }
    std::cout << name << ": " << line << " restarts " << restarts << "\n";
}

int main() {
    run("both ask the database ", true, true);
    run("only readiness asks it", false, true);
    run("nobody asks it        ", false, false);
}
```

```go
package main

import "fmt"

const steps, threshold, startTime = 24, 3, 6

type Copy struct {
	hung, ready                 bool
	starting, liveBad, readyBad int
}

func count(ok bool, bad int) int { // only failures in a row count
	if ok {
		return 0
	}
	return bad + 1
}

func run(name string, liveAsksDb, readyAsksDb bool) {
	copies := []Copy{{ready: true}, {ready: true}, {ready: true}, {ready: true}}
	restarts, line := 0, ""
	for step := 1; step <= steps; step++ {
		dbOk := step < 3 || step > 8
		copies[1].hung = copies[1].hung || step == 13
		inTraffic := 0
		for i := range copies {
			c := &copies[i] // a pointer: "for _, c" would change a copy only
			if c.starting > 0 {
				c.starting--
				c.ready = c.starting == 0
			} else {
				ready := !c.hung && (dbOk || !readyAsksDb)
				c.liveBad = count(!c.hung && (dbOk || !liveAsksDb), c.liveBad)
				c.readyBad = count(ready, c.readyBad)
				c.ready = ready || (c.ready && c.readyBad < threshold)
				if c.liveBad == threshold { // a restart also cures a hang
					*c = Copy{starting: startTime}
					restarts++
				}
			}
			if c.ready {
				inTraffic++
			}
		}
		line += fmt.Sprint(inTraffic)
	}
	fmt.Printf("%s: %s restarts %d\n", name, line, restarts)
}

func main() {
	run("both ask the database ", true, true)
	run("only readiness asks it", false, true)
	run("nobody asks it        ", false, false)
}
```

```js
const COPIES = 4, STEPS = 24, THRESHOLD = 3, START_TIME = 6;
const fresh = () => ({ hung: false, ready: true, starting: 0, liveBad: 0, readyBad: 0 });

function run(name, liveAsksDb, readyAsksDb) {
  const copies = Array.from({ length: COPIES }, fresh); // fill(fresh()) would share one object
  let restarts = 0, line = '';
  for (let step = 1; step <= STEPS; step++) {
    const dbOk = step < 3 || step > 8;
    if (step === 13) copies[1].hung = true;
    for (const c of copies) {
      if (c.starting > 0) {
        c.ready = --c.starting === 0;
        continue;
      }
      const live = !c.hung && (dbOk || !liveAsksDb);
      const ready = !c.hung && (dbOk || !readyAsksDb);
      c.liveBad = live ? 0 : c.liveBad + 1;             // only failures in a row count
      c.readyBad = ready ? 0 : c.readyBad + 1;
      c.ready = ready || (c.ready && c.readyBad < THRESHOLD);
      if (c.liveBad === THRESHOLD) {                    // a restart also cures a hang
        Object.assign(c, fresh(), { ready: false, starting: START_TIME });
        restarts++;
      }
    }
    line += copies.filter(c => c.ready).length;
  }
  console.log(`${name}: ${line} restarts ${restarts}`);
}

run('both ask the database ', true, true);
run('only readiness asks it', false, true);
run('nobody asks it        ', false, false);
```

```output
both ask the database : 444400000044443333334444 restarts 5
only readiness asks it: 444400004444443333334444 restarts 1
nobody asks it        : 444444444444443333334444 restarts 1
```

The digits count copies in the traffic, not good answers. In steps 3 to 8, a request that needs the database fails in every design. In the third design the program still answers, so it can show an error page and serve the pages that need no database.

In the first line the database is back in step 9, but the copies are still starting. The restarts made the outage longer. The later restart of copy 2 is a good one: only a restart helps a program that hangs.

**What differs between the languages.** The traps are about copies of objects. In Go, `for _, c := range copies` gives you a copy of each struct, and changes are lost. In C++ the same happens without the `&`. In JavaScript, `Array(4).fill(fresh())` puts one shared object into all four places. In real services, use what exists: Spring Boot Actuator has separate liveness and readiness addresses, and gRPC defines a standard health service.

## What goes wrong
- **Liveness asks the database.** The database is slow for a minute, and all copies restart at once. They come back with empty caches and open all connections at the same moment. Liveness may check only things that a restart can repair.
- **The slow start.** A program needs 60 seconds to start, but liveness gives up after about 30. It is killed again and again and never becomes ready. Use a startup probe with enough time, for example 30 tries every 5 seconds.
- **The check is a lie.** `/health` always returns 200 from a separate thread, while all worker threads hang. Let the check go through the same path as normal requests.
- **The redirect to the login page.** `/health` needs a login by mistake and answers `302`. For Kubernetes this is a success: it follows a redirect on the same host and gets 200 from the login page, and it counts a redirect to another host as healthy without following it. The check is green for ever. Exclude the address from the login and test it with a broken program.

## One level deeper
**Shared dependencies.** Should readiness ask the database? If only *this copy* can lose its connection, yes. If the database is the same for all, then all copies leave the traffic together. The user gets a connection error or a bare 503 and not your friendly error page, and pages that need no database are gone too. Many teams therefore check only local things, and handle a broken database per request with a [[circuit-breaker]].

**When all are ill, doubt the check.** Balancers have a brake for this. Envoy ignores the health status when fewer than 50% of the servers are healthy. An AWS Application Load Balancer sends requests to all targets if no target is healthy. A plain Kubernetes Service has no such brake: with no ready Pod, nothing receives traffic.

**The place of the checker matters.** The kubelet asks from the same machine on which the Pod runs. So a green probe says nothing about the network between users and the Pod. An external check from another network finds that.

**Gray failure.** A copy can answer `/health` in 1 ms and still fail 5% of real requests, for example because one disk is bad. No yes-or-no question finds this. You need the error rate and the latency of real traffic for each copy, see [[metrics-percentiles|metrics and percentiles]].

**It is always a guess.** A slow program and a dead one look the same from outside. Short timeouts give false alarms, and long ones give long outages. Every [[failure-detection|failure detection]] has this conflict. So choose by the cost of a mistake: leaving the traffic is cheap, so readiness may be quick. A restart is expensive, so liveness should be patient.

## Check yourself
? What is the difference between liveness and readiness?
! Liveness asks if the program is stuck, and a failure restarts it. Readiness asks if it can take requests now, and a failure only takes it out of the traffic until it answers well again.

? Why does a checker wait for several failures in a row?
! One failure can be a lost packet or a short pause. Acting on it would remove healthy copies. The price is time: with 3 failures every 10 seconds, the reaction takes about 30 seconds.

? During a sale, copies restart one after another, although nothing is broken. The logs say "liveness probe failed: timeout". Explain it.
! The copies are overloaded and answer the probe too late. Each restart moves its load to the others, which then become slower too. Give liveness a longer timeout and a higher threshold, and reject extra work early. More copies help too.

? A service is ready in every check, but users report errors on one page only. Is the check wrong?
! Not necessarily. The check says that the copy can take requests, not that every feature works. Errors of one page belong to monitoring and alerts. If the check tested every feature, one broken page would remove the whole service.
