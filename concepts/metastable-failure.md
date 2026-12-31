short: A metastable failure is an overload that keeps itself alive. A short problem pushes the system over an edge, and it stays down after the problem is gone, because a loop such as retries makes new load.
lessons: caching/9, distributed-systems/15, distributed-systems/17, system-design/11
---
## In plain words
A motorway is almost full, but the cars move well. Then one driver brakes hard for two seconds. The car behind brakes too, then the next one. An hour later there is still a traffic jam, although the first driver has been home for a long time. The road carried the same cars in the morning without a problem. It is stuck in a bad state, and only fewer cars will end it.

A **metastable failure** is this state in software: a short event, the **trigger**, pushes a system into overload, and a loop, the **sustaining effect**, keeps it there after the trigger has gone.

## Why it exists
Normally a system heals when the cause is removed. The network works again, so the service works again.

With a metastable failure this is not true. The cause was repaired an hour ago, all machines are healthy, the traffic from users is normal, and still almost every request fails. The search for the broken part finds nothing. The load is the problem, and the system makes it itself.

A study of public incident reports, *Metastable Failures in the Wild* (OSDI 2022), found that at least 4 of 15 major AWS outages in the previous decade had this form.

### Not the same as a cascading failure
In a **cascading failure**, the fault spreads: server A falls, B gets its traffic and falls too, then C. *Metastable* means that the state **stays**. One outage can be both.

## How it works
Three things must come together.

1. **A vulnerable state.** The system runs well, but above the load at which it could recover by itself. Good efficiency often brings it there: a cache with a high hit rate, or servers that are 80% busy.
2. **A trigger.** A slow disk, a deployment, a lost cache node, a traffic peak.
3. **A sustaining effect.** A loop in which overload makes more work, or makes each piece of work more expensive.

```graph
node Trigger 0 0
node Overload 1 0
node Late answers 3 0
node Retries 2 1
Trigger -> Overload: starts it
Overload -> Late answers: long queue
Late answers -> Retries: clients give up
Retries -> Overload: extra load
```

After the first round, the loop at the right feeds itself.

### The common loops
| Loop | Why overload makes it worse |
|---|---|
| [[retry-backoff]] | One failed request becomes two or three |
| Empty cache | The database is too slow to answer, so nothing is stored in the cache, and all requests go to the database again. A [[cache-stampede]] that does not end |
| Connections | After a timeout, clients connect again. The new [[tls-handshake]] costs more than the request |
| Failover | Slow servers look dead, are removed, and the rest gets their work |

## Worked example
A server does 60 requests per second. Clients give up after 3 seconds and send each request at most 3 times.

**In good times**, nearly every first attempt succeeds. A load of 45 means 45 attempts per second: 75% busy.

**In the bad state**, every answer comes too late, so all three attempts are sent. A load of 45 becomes 45 × 3 = 135 attempts per second. The server can do 60. The queue never becomes shorter.

So the same load has two stable states, one good and one bad. Now calculate where the danger begins:

```
safe load = capacity / attempts = 60 / 3 = 20 per second
```

| Load | Worst case | What happens after a trigger |
|---|---|---|
| Below 20 | Below 60 attempts | The queue shrinks. It recovers alone |
| 20 to 60 | 60 to 180 attempts | It can stay down: vulnerable |
| Above 60 | Above 180 attempts | Normal overload, even without a trigger |

To get out, the load must fall below **20**, not below 60.

## In code
A simulation of this server, one step per second. From second 20 to 29 the server is slow and does only 10 requests per second. This is the trigger. The queue holds at most 600 requests. In the last three lines somebody acts at second 60: a restart that empties the queue, or a lower load for one minute. The numbers are the useful answers in that second.

```python
from collections import deque

CAPACITY, PATIENCE, TRIES, ROOM, END = 60, 3, 3, 600, 200
SHOW = [10, 25, 50, 62, 110, 150]

def simulate(name, load, action_load, restart=False):
    queue, size, line = deque(), 0, name        # groups: [sent at, attempt, requests]
    unanswered = [[0] * TRIES for _ in range(END)]       # [sent at][attempt]
    for t in range(PATIENCE, END):
        capacity = 10 if 20 <= t < 30 else CAPACITY      # the trigger
        if restart and t == 60:
            queue.clear()
            size = 0
        for a in range(TRIES):                  # attempt 0 = new, others = gave up, again
            if a == 0:
                n = action_load if 60 <= t < 120 else load
            else:
                n = unanswered[t - PATIENCE][a - 1]
            unanswered[t][a] = n
            n = min(n, ROOM - size)             # no room: the request is lost
            queue.append([t, a, n])
            size += n
        useful = 0
        while capacity > 0 and queue:
            sent, a, n = queue[0]
            k = min(capacity, n)
            capacity -= k
            size -= k
            queue[0][2] -= k
            if t - sent < PATIENCE:             # otherwise: work for nobody
                useful += k
                unanswered[sent][a] -= k
            if k == n:
                queue.popleft()
        if t in SHOW:
            line += f"{useful:5}"
    print(line)

print("second            " + "".join(f"{t:5}" for t in SHOW))
simulate("load 15           ", 15, 15)
simulate("load 45           ", 45, 45)
simulate("load 45, restart  ", 45, 45, True)
simulate("load 45, cut to 30", 45, 30)
simulate("load 45, cut to 15", 45, 15)
```

```java
import java.util.*;

public class Main {
    static final int CAPACITY = 60, PATIENCE = 3, TRIES = 3, ROOM = 600, END = 200;
    static final List<Integer> SHOW = List.of(10, 25, 50, 62, 110, 150);

    static void simulate(String name, int load, int actionLoad, boolean restart) {
        var queue = new ArrayDeque<int[]>();            // groups: {sent at, attempt, requests}
        int[][] unanswered = new int[END][TRIES];       // [sent at][attempt]
        int size = 0;
        var line = new StringBuilder(name);
        for (int t = PATIENCE; t < END; t++) {
            int capacity = t >= 20 && t < 30 ? 10 : CAPACITY;   // the trigger
            if (restart && t == 60) { queue.clear(); size = 0; }
            for (int a = 0; a < TRIES; a++) {           // attempt 0 = new, others = gave up, again
                int n = a > 0 ? unanswered[t - PATIENCE][a - 1]
                        : t >= 60 && t < 120 ? actionLoad : load;
                unanswered[t][a] = n;
                n = Math.min(n, ROOM - size);           // no room: the request is lost
                queue.addLast(new int[] { t, a, n });
                size += n;
            }
            int useful = 0;
            while (capacity > 0 && !queue.isEmpty()) {
                int[] group = queue.peekFirst();
                int k = Math.min(capacity, group[2]);
                capacity -= k;
                size -= k;
                group[2] -= k;
                if (t - group[0] < PATIENCE) {          // otherwise: work for nobody
                    useful += k;
                    unanswered[group[0]][group[1]] -= k;
                }
                if (group[2] == 0) queue.removeFirst();
            }
            if (SHOW.contains(t)) line.append(String.format("%5d", useful));
        }
        System.out.println(line);
    }

    public static void main(String[] args) {
        System.out.print("second            ");
        SHOW.forEach(t -> System.out.printf("%5d", t));
        System.out.println();
        simulate("load 15           ", 15, 15, false);
        simulate("load 45           ", 45, 45, false);
        simulate("load 45, restart  ", 45, 45, true);
        simulate("load 45, cut to 30", 45, 30, false);
        simulate("load 45, cut to 15", 45, 15, false);
    }
}
```

```cpp
#include <algorithm>
#include <cstdio>
#include <deque>
#include <vector>

constexpr int CAPACITY = 60, PATIENCE = 3, TRIES = 3, ROOM = 600, END = 200;
const std::vector<int> SHOW = {10, 25, 50, 62, 110, 150};
struct Group { int sent, attempt, requests; };

void simulate(const char* name, int load, int action_load, bool restart = false) {
    std::deque<Group> queue;
    std::vector<std::vector<int>> unanswered(END, std::vector<int>(TRIES, 0));
    int size = 0;
    std::printf("%s", name);
    for (int t = PATIENCE; t < END; ++t) {
        int capacity = t >= 20 && t < 30 ? 10 : CAPACITY;   // the trigger
        if (restart && t == 60) { queue.clear(); size = 0; }
        for (int a = 0; a < TRIES; ++a) {       // attempt 0 = new, others = gave up, again
            int n = a > 0 ? unanswered[t - PATIENCE][a - 1]
                  : t >= 60 && t < 120 ? action_load : load;
            unanswered[t][a] = n;
            n = std::min(n, ROOM - size);       // no room: the request is lost
            queue.push_back({t, a, n});
            size += n;
        }
        int useful = 0;
        while (capacity > 0 && !queue.empty()) {
            Group& g = queue.front();
            int k = std::min(capacity, g.requests);
            capacity -= k;
            size -= k;
            g.requests -= k;
            if (t - g.sent < PATIENCE) {        // otherwise: work for nobody
                useful += k;
                unanswered[g.sent][g.attempt] -= k;
            }
            if (g.requests == 0) queue.pop_front();
        }
        if (std::ranges::count(SHOW, t)) std::printf("%5d", useful);
    }
    std::printf("\n");
}

int main() {
    std::printf("second            ");
    for (int t : SHOW) std::printf("%5d", t);
    std::printf("\n");
    simulate("load 15           ", 15, 15);
    simulate("load 45           ", 45, 45);
    simulate("load 45, restart  ", 45, 45, true);
    simulate("load 45, cut to 30", 45, 30);
    simulate("load 45, cut to 15", 45, 15);
}
```

```go
package main

import "fmt"

const normal, patience, tries, room, end = 60, 3, 3, 600, 200

type group struct{ sent, attempt, requests int }

func simulate(name string, load, actionLoad int, restart bool) {
	var queue []group
	var unanswered [end][tries]int // [sent at][attempt]
	size := 0
	fmt.Print(name)
	for t := patience; t < end; t++ {
		capacity, fresh := normal, load
		if t >= 20 && t < 30 {
			capacity = 10 // the trigger
		}
		if t >= 60 && t < 120 {
			fresh = actionLoad
		}
		if restart && t == 60 {
			queue, size = nil, 0
		}
		gaveUp := unanswered[t-patience] // these clients send again
		for a, n := range [tries]int{fresh, gaveUp[0], gaveUp[1]} {
			unanswered[t][a] = n
			n = min(n, room-size) // no room: the request is lost
			queue = append(queue, group{t, a, n})
			size += n
		}
		useful := 0
		for capacity > 0 && len(queue) > 0 {
			g := &queue[0]
			k := min(capacity, g.requests)
			capacity, size, g.requests = capacity-k, size-k, g.requests-k
			if t-g.sent < patience { // otherwise: work for nobody
				useful += k
				unanswered[g.sent][g.attempt] -= k
			}
			if g.requests == 0 {
				queue = queue[1:]
			}
		}
		switch t {
		case 10, 25, 50, 62, 110, 150:
			fmt.Printf("%5d", useful)
		}
	}
	fmt.Println()
}

func main() {
	fmt.Println("second               10   25   50   62  110  150")
	simulate("load 15           ", 15, 15, false)
	simulate("load 45           ", 45, 45, false)
	simulate("load 45, restart  ", 45, 45, true)
	simulate("load 45, cut to 30", 45, 30, false)
	simulate("load 45, cut to 15", 45, 15, false)
}
```

```js
const CAPACITY = 60, PATIENCE = 3, TRIES = 3, ROOM = 600, END = 200;
const SHOW = [10, 25, 50, 62, 110, 150];
const pad = (n) => String(n).padStart(5);

function simulate(name, load, actionLoad, restart = false) {
  let queue = [], size = 0, line = name;        // groups: { sent, attempt, requests }
  const unanswered = Array.from({ length: END }, () => Array(TRIES).fill(0));
  for (let t = PATIENCE; t < END; t++) {
    let capacity = t >= 20 && t < 30 ? 10 : CAPACITY;    // the trigger
    if (restart && t === 60) { queue = []; size = 0; }
    for (let attempt = 0; attempt < TRIES; attempt++) {
      const fresh = t >= 60 && t < 120 ? actionLoad : load;
      const n = attempt > 0 ? unanswered[t - PATIENCE][attempt - 1] : fresh;
      unanswered[t][attempt] = n;               // attempt 0 = new, others = gave up, again
      const requests = Math.min(n, ROOM - size);         // no room: the request is lost
      queue.push({ sent: t, attempt, requests });
      size += requests;
    }
    let useful = 0;
    while (capacity > 0 && queue.length > 0) {
      const g = queue[0], k = Math.min(capacity, g.requests);
      capacity -= k;
      size -= k;
      g.requests -= k;
      if (t - g.sent < PATIENCE) {              // otherwise: work for nobody
        useful += k;
        unanswered[g.sent][g.attempt] -= k;
      }
      if (g.requests === 0) queue.shift();
    }
    if (SHOW.includes(t)) line += pad(useful);
  }
  console.log(line);
}

console.log('second            ' + SHOW.map(pad).join(''));
simulate('load 15           ', 15, 15);
simulate('load 45           ', 45, 45);
simulate('load 45, restart  ', 45, 45, true);
simulate('load 45, cut to 30', 45, 30);
simulate('load 45, cut to 15', 45, 15);
```

```output
second               10   25   50   62  110  150
load 15              15   10   15   15   15   15
load 45              45    0    0    0    0    0
load 45, restart     45    0    0   60    0    0
load 45, cut to 30   45    0    0    0    0    0
load 45, cut to 15   45    0    0    0   15   45
```

Load 15 recovers alone. Load 45 is still at zero 120 seconds after the trigger. The restart helps for a few seconds, then the retries of the waiting clients fill the queue again. The cut to 30 fails, because 30 × 3 = 90 is still more than 60. Only the cut to 15 works. Afterwards the full load of 45 is no problem.

**What differs between the languages.** Look at what your HTTP client does without being asked. Go's `net/http` can repeat a request by itself when a reused connection breaks, if the request is safe to repeat. Python's `requests` does not retry by default. SDKs above them often do, and their attempts multiply with yours.

## What goes wrong
- **Repairing only the trigger.** The team rolls back the deployment and waits. If attempts are far above user requests, break the loop.
- **Restarting everything.** The queues are empty, but so are the caches and [[connection-pool|connection pools]]. Restart *and* reduce the load.
- **Letting everybody back at once.** After ten quiet minutes someone opens the gate from 10% to 100%. Go up in steps and wait at each one.
- **Adding servers that need the broken part.** New servers start with cold caches and load their data from the overloaded database.
- **Testing only up to the peak.** Also test this: at 80% load, make the system slow for 30 seconds, then stop. Does it come back alone?

| To break the loop | Example |
|---|---|
| Less work from retries | A retry budget: at most 10% extra attempts. [[circuit-breaker]] |
| No work for nobody | Drop requests whose deadline has passed. [[load-shedding]] |
| Protect the source | Only N cache loads at a time, serve old values meanwhile |
| Less traffic | Refuse users at the edge, switch off features |

## One level deeper
**What the study says.** In the OSDI 2022 paper, retries were the sustaining effect in more than half of the incidents. About 45% of the triggers were mistakes by engineers, such as a wrong configuration. About 35% of the incidents had a load peak as a trigger, and many had more than one trigger. In more than half of the cases, reducing the load directly was part of the repair.

**Good engineering makes it more likely.** A cache raises a system from 300 to 3,000 requests per second. But the recovery must run on the slow path, with cold caches and new connections. The more you gain in good times, the larger the distance between the load that you *serve* and the load that you can *recover from*. Few teams know the second number.

**A budget changes the arithmetic.** With at most 10% retries, the worst case for load 45 is 45 × 1.1 = 50 attempts, which is below 60. The bad state cannot last. Backoff only delays the attempts. The total stays the same.

**The subtle point: the trigger is not the root cause.** The same system may survive the same trigger many times and fall at the next one, because the load was a little higher that day. The next trigger will be a different one. So ask which loop kept the system down, and remove that.

## Check yourself
? What are the three parts of a metastable failure?
! A vulnerable state (high load that depends on good conditions), a trigger, and a sustaining effect that keeps the overload alive without the trigger.

? A service does 1,000 requests per second. Clients try up to 4 times. Up to which load does it recover by itself in the worst case?
! 1,000 / 4 = 250 per second. Above this, a trigger can leave it in the bad state.

? A cache cluster restarted for one minute. It is healthy again, but the hit rate stays at 5% and the database is at 100%. Why, and what do you do?
! The queries time out, so no values are stored, and each request goes to the database again. Reduce the traffic until the queries finish in time. Then let users back in steps.

? A colleague says: "The outage lasted three hours because the network was bad for 20 seconds." What is missing in this explanation?
! The network was only the trigger. The three hours need a sustaining effect. Find the loop, for example retries in several layers.
