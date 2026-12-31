short: Autoscaling adds servers when a measured load rises and removes them when it falls. It saves money and work, but it reacts minutes late, so it never replaces spare capacity.
lessons: system-design/11, system-design/20, microservices/8, containers/17
---
## In plain words
A supermarket watches its queues. When more than five people wait at each checkout, the manager calls more staff from the back room. When it is quiet, they go back to other work. But the new cashier needs a few minutes to arrive. If a full tourist bus stops at the door, the first people wait anyway.

**Autoscaling** is this manager for servers: a loop that measures a value again and again, compares it with a target, and changes the number of instances so that the value comes back to the target.

## Why it exists
Load is seldom flat. A shop may have ten times more visitors at 20:00 than at 04:00. With a fixed number of servers you have two bad choices: pay for the evening all night, or be too small in the evening.

Autoscaling does this routine work for you, also at 03:00. Replacing a crashed instance is a different job: in Kubernetes the Deployment does it, because it keeps the wanted number running.

It works only if instances are equal and easy to add. So it needs horizontal [[scaling]] with [[stateless]] services.

## How it works
```graph
node Requests 0 0 user
node Pods 1 0
node Metrics 2 0 store
node Autoscaler 2 1
node Deployment 1 1
Requests -> Pods
Pods -> Metrics: CPU, queue
Metrics -> Autoscaler: every 15 s
Autoscaler -> Deployment: want 8
Deployment -> Pods: start 3
```

The best known example is the Horizontal Pod Autoscaler (HPA) of Kubernetes. A **Pod** is one running instance. Every 15 seconds, the HPA does this:

1. Read the metric, for example the average CPU use of all Pods.
2. Calculate the wanted number, rounded **up**:

```
wanted = ceil(current number x current value / target value)
```

3. If current / target is between 0.9 and 1.1, do nothing. This **tolerance** of 10% stops constant small changes.
4. Keep the result between the minimum and the maximum that you configured.
5. To go **up**, act at once. To go **down**, look at all results of the last 300 seconds and take the **highest**. So a short quiet moment removes nothing.

The CPU value is a percentage of what the Pod **requested**, not of the machine. A Pod that requests half a core and uses half a core is at 100%.

### From the peak to the first help
```timeline
unit s
Traffic: 0-30 normal; 30-240 high
Measure and decide: 30-60 metric rises, loop runs
New Pods: 60-110! start and warm up; 110-240 help
```

The numbers are an example. If no machine has room, a second autoscaler must first start a new machine, and that adds one or more minutes.

## Worked example
The target is 60% CPU. The maximum is 20 Pods.

| Pods | CPU | Calculation | Result |
|---|---|---|---|
| 5 | 84% | 5 × 84 / 60 = 7 | 7 Pods, at once |
| 7 | 65% | 65 / 60 = 1.08, inside the tolerance | Stay at 7 |
| 7 | 20% | 7 × 20 / 60 = 2.33, so 3 | 3 Pods, but only after 5 minutes |

Now the gap. Ready Pods can serve 1,200 requests per second. The traffic jumps from 1,000 to 1,500, and new Pods help after 90 seconds. In this time 300 requests per second are too many: 300 × 90 = **27,000 requests** wait or fail. No setting of the autoscaler removes this gap. Only spare capacity does, and the target decides how much you have (if a Pod cannot use more than its request):

| Target | Load can jump by this factor before 100% |
|---|---|
| 50% | 2.0 |
| 60% | 1.67 |
| 80% | 1.25 |

A high target saves money, but the reserve is smaller.

## In code
A simulation of the rule with one decision per minute. One Pod serves 100 requests per second at 100% CPU, and it cannot use more CPU than it requested. New Pods help from the next minute. The load jumps from 240 to 600 and falls back. The window for going down covers the last 5 decisions. The real controller works in shorter steps and also limits how many Pods it adds at once.

```python
TARGET, LOW, HIGH, WINDOW = 60, 2, 20, 5
loads = [240, 240, 600, 600, 600, 240, 240, 240, 240, 240, 240]

pods, history = 4, []
for minute, load in enumerate(loads):
    cpu = min(100, load // pods)                 # one Pod: 100 requests/s = 100% CPU
    rejected = max(0, load - pods * 100)
    wanted = pods                                # inside the tolerance: no change
    if abs(cpu - TARGET) * 10 > TARGET:
        wanted = -(-pods * cpu // TARGET)        # integer division, rounded up
    wanted = max(LOW, min(HIGH, wanted))
    history.append(wanted)
    following = wanted                           # up: at once
    if wanted < pods:                            # down: slowly
        following = min(pods, max(history[-WINDOW:]))
    print(f"min {minute}: load {load}, pods {pods}, cpu {cpu}%, rejected {rejected}, "
          f"wanted {wanted}, next {following}")
    pods = following
```

```java
import java.util.ArrayDeque;
import java.util.Collections;

public class Main {
    static final int TARGET = 60, LOW = 2, HIGH = 20, WINDOW = 5;

    public static void main(String[] args) {
        int[] loads = {240, 240, 600, 600, 600, 240, 240, 240, 240, 240, 240};
        int pods = 4;
        var history = new ArrayDeque<Integer>();
        for (int minute = 0; minute < loads.length; minute++) {
            int load = loads[minute];
            int cpu = Math.min(100, load / pods);        // one Pod: 100 requests/s = 100% CPU
            int rejected = Math.max(0, load - pods * 100);
            int wanted = pods;                           // inside the tolerance: no change
            if (Math.abs(cpu - TARGET) * 10 > TARGET) {
                wanted = Math.ceilDiv(pods * cpu, TARGET);
            }
            wanted = Math.clamp(wanted, LOW, HIGH);
            history.addLast(wanted);
            if (history.size() > WINDOW) history.removeFirst();
            int next = wanted;                           // up: at once
            if (wanted < pods) next = Math.min(pods, Collections.max(history));   // down: slowly
            System.out.println("min " + minute + ": load " + load + ", pods " + pods + ", cpu "
                    + cpu + "%, rejected " + rejected + ", wanted " + wanted + ", next " + next);
            pods = next;
        }
    }
}
```

```cpp
#include <algorithm>
#include <cstdlib>
#include <deque>
#include <iostream>

int main() {
    constexpr int kTarget = 60, kLow = 2, kHigh = 20;
    constexpr std::size_t kWindow = 5;
    int pods = 4, minute = 0;
    std::deque<int> history;
    for (int load : {240, 240, 600, 600, 600, 240, 240, 240, 240, 240, 240}) {
        const int cpu = std::min(100, load / pods);      // one Pod: 100 requests/s = 100% CPU
        const int rejected = std::max(0, load - pods * 100);
        int wanted = pods;                               // inside the tolerance: no change
        if (std::abs(cpu - kTarget) * 10 > kTarget) {
            wanted = (pods * cpu + kTarget - 1) / kTarget;   // integer division, rounded up
        }
        wanted = std::clamp(wanted, kLow, kHigh);
        history.push_back(wanted);
        if (history.size() > kWindow) history.pop_front();
        int next = wanted;                               // up: at once
        if (wanted < pods) {                             // down: slowly
            next = std::min(pods, *std::max_element(history.begin(), history.end()));
        }
        std::cout << "min " << minute++ << ": load " << load << ", pods " << pods << ", cpu "
                  << cpu << "%, rejected " << rejected << ", wanted " << wanted
                  << ", next " << next << '\n';
        pods = next;
    }
}
```

```go
package main

import (
	"fmt"
	"slices"
)

const (
	target = 60
	low    = 2
	high   = 20
	window = 5
)

func main() {
	loads := []int{240, 240, 600, 600, 600, 240, 240, 240, 240, 240, 240}
	pods := 4
	var history []int
	for minute, load := range loads {
		cpu := min(100, load/pods) // one Pod: 100 requests/s = 100% CPU
		rejected := max(0, load-pods*100)
		wanted := pods // inside the tolerance: no change
		if max(cpu-target, target-cpu)*10 > target {
			wanted = (pods*cpu + target - 1) / target // integer division, rounded up
		}
		wanted = max(low, min(high, wanted))
		history = append(history, wanted)
		if len(history) > window {
			history = history[1:]
		}
		next := wanted // up: at once
		if wanted < pods {
			next = min(pods, slices.Max(history)) // down: slowly
		}
		fmt.Printf("min %d: load %d, pods %d, cpu %d%%, rejected %d, wanted %d, next %d\n",
			minute, load, pods, cpu, rejected, wanted, next)
		pods = next
	}
}
```

```js
const TARGET = 60, LOW = 2, HIGH = 20, WINDOW = 5;
const loads = [240, 240, 600, 600, 600, 240, 240, 240, 240, 240, 240];

let pods = 4;
const history = [];
loads.forEach((load, minute) => {
  const cpu = Math.min(100, Math.floor(load / pods));   // one Pod: 100 requests/s = 100% CPU
  const rejected = Math.max(0, load - pods * 100);
  let wanted = pods;                                    // inside the tolerance: no change
  if (Math.abs(cpu - TARGET) * 10 > TARGET) wanted = Math.ceil(pods * cpu / TARGET);
  wanted = Math.max(LOW, Math.min(HIGH, wanted));
  history.push(wanted);
  if (history.length > WINDOW) history.shift();
  let next = wanted;                                    // up: at once
  if (wanted < pods) next = Math.min(pods, Math.max(...history));   // down: slowly
  console.log(`min ${minute}: load ${load}, pods ${pods}, cpu ${cpu}%, rejected ${rejected}, ` +
    `wanted ${wanted}, next ${next}`);
  pods = next;
});
```

```output
min 0: load 240, pods 4, cpu 60%, rejected 0, wanted 4, next 4
min 1: load 240, pods 4, cpu 60%, rejected 0, wanted 4, next 4
min 2: load 600, pods 4, cpu 100%, rejected 200, wanted 7, next 7
min 3: load 600, pods 7, cpu 85%, rejected 0, wanted 10, next 10
min 4: load 600, pods 10, cpu 60%, rejected 0, wanted 10, next 10
min 5: load 240, pods 10, cpu 24%, rejected 0, wanted 4, next 10
min 6: load 240, pods 10, cpu 24%, rejected 0, wanted 4, next 10
min 7: load 240, pods 10, cpu 24%, rejected 0, wanted 4, next 10
min 8: load 240, pods 10, cpu 24%, rejected 0, wanted 4, next 10
min 9: load 240, pods 10, cpu 24%, rejected 0, wanted 4, next 4
min 10: load 240, pods 4, cpu 60%, rejected 0, wanted 4, next 4
```

**What differs between the languages.** The rule must round up. Java has `Math.ceilDiv` since version 18, and `Math.clamp` since 21. C++ and Go have no function for it, so you write `(a + b - 1) / b`. In Python, `-(-a // b)` works because `//` rounds down also for negative numbers. Start times differ too: a Go or C++ binary is often ready in well under a second. A large Java service may need 30 seconds, and its first requests run slowly until the [[jit]] has compiled the hot code.

Look at minute 2. The value stops at 100%, so the loop asks for 7 Pods although 10 are needed, and it needs a second round. In Kubernetes, a Pod whose limit is higher than its request can show more than 100%, and then the loop sees more of the gap.

## What goes wrong
- **The metric does not follow the load.** The threads wait for a slow database, CPU stands at 15%, and the autoscaler **removes** Pods during the incident. For services that wait a lot, scale on requests in progress, and for workers on the age of the oldest message in the queue.
- **More Pods hurt the part behind them.** Each new Pod opens database connections. If the database is the limit, autoscaling makes the problem worse. Set a maximum that the database can survive.
- **It cannot be faster than a sale.** For a known event, raise the minimum before it starts. For a sudden one, use [[load-shedding]] until the new Pods are ready.
- **New Pods stay in `Pending`.** The machines are full, and nobody adds machines. You need a node autoscaler and a few spare places.
- **No useful maximum.** A bug or an attack then scales your bill. Choose a maximum, and send an alert when it is reached.

| Metric | Fits |
|---|---|
| CPU | Work that calculates |
| Requests in progress per Pod | Work that waits for other services |
| Age or length of the queue | Background workers |
| Memory | Seldom: many runtimes do not give memory back after a peak |

## One level deeper
**It is a control loop with a delay.** The effect of a decision is visible only when the new Pods work. If the loop decides again before that, it adds more and more, and then removes too many. This swinging is called flapping. The HPA has several brakes against it: the tolerance, the 300-second window, and the rule that Pods which are not ready yet count as 0% when it scales up. An example with a target of 60%: 4 ready Pods are at 90%, and 3 more are starting. The ready ones alone say "add more". With the starting ones, the average is 4 × 90 / 7 = 51%. That points down, the opposite direction, and in this case the HPA does nothing. It waits for the Pods that are already starting.

**Up is limited too.** By default, the HPA may add 4 Pods or 100% of the current number every 15 seconds, whichever is more.

**Averages hide.** The average CPU can be 50% while one Pod is at 100% because of a [[hot-key]]. Latency such as the p99 ([[metrics-percentiles]]) shows the pain, but it is a poor metric for the loop: it also rises when a dependency is slow, and more Pods do not repair that. Scale on a cause, alert on the symptom.

**Autoscaling can take part in an outage.** On 4 January 2021, Slack had overloaded network links. Threads waited, so CPU fell and servers were removed. Then the use of threads rose, and the system tried to add 1,200 servers in 14 minutes. The service that prepares new servers hit its limit of open files and a quota of the cloud provider ([their report](https://slack.engineering/slacks-outage-on-january-4th-2021/)).

Do not depend on autoscaling to survive a failure. If a zone dies, every customer there asks for new machines in the same minute. Run enough instances **before** the failure, and let autoscaling handle the daily rhythm.

## Check yourself
? What does an autoscaler do, in one sentence?
! It measures a value such as CPU, compares it with a target, and changes the number of instances so that the value returns to the target.

? There are 6 Pods at 80% CPU, and the target is 50%. How many Pods does the HPA want?
! 6 × 80 / 50 = 9.6, rounded up to 10.

? Why is scaling down slower than scaling up?
! A missing server causes errors, and an extra server costs only a little money. Load also moves up and down in short waves. If each small valley removed servers, the next wave would find too few.

? The response time is 8 seconds, CPU is at 12%, and the autoscaler has just gone down to the minimum. What happened?
! The requests wait for something else, for example a slow database or a full connection pool. Waiting needs no CPU, so the metric says "quiet". Stop the scaling down, repair the slow dependency, and choose a metric such as requests in progress.
