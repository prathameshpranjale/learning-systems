short: Kubernetes runs containers on many machines. You write down the state that you want, and small programs compare it with reality again and again and repair the difference.
lessons: microservices/8, containers/6, microservices/7
---
## In plain words
A heating system has a thermostat. You do not tell it "burn gas for ten minutes". You set 21 degrees. It measures the room, compares, and heats or stops. If somebody opens a window, nobody has to call the thermostat. It sees a colder room at the next look and acts.

**Kubernetes** does this for containers on a group of machines, called a **cluster**. You write the wanted state, for example "three copies of the web shop, version 1.4". **Controllers** compare it with reality in an endless loop and start, stop or replace containers until both are the same.

## Why it exists
Docker starts containers on one machine. With 40 services on 20 machines, somebody must answer new questions. Which machine has room? What happens at 3 in the morning when a machine dies? How do callers find a container that has moved?

Before, teams wrote scripts: log in to a machine, stop the old container, start the new one. A script is a list of **commands**, and it assumes a starting point. If it breaks in the middle, or if a machine was replaced yesterday, the assumption is wrong. A person must look and repair.

A wanted state has no starting point. "Three copies" is correct whether zero, two or five are running now. So the same loop does the first start, the repair and the scaling.

## How it works
The smallest unit is the **Pod**: one or more containers that are placed together on one machine and share one IP address. A machine is a **node**.

```graph
node Controllers 0 0
node Scheduler 2 0
node API server 1 1
node etcd 0 1 store
node kubelet 2 1
node Containers 3 1
node kubectl 1 2 user
kubectl -> API server: wanted state
API server -> etcd: saves
Controllers -> API server: watch, write
Scheduler -> API server: picks a node
kubelet -> API server: watch, report
kubelet -> Containers: starts, checks
```

The **control plane** is the brain: the API server, the database **etcd**, the scheduler and the controllers. The **kubelet** is a program on every node.

What happens after `kubectl apply` with three replicas:

1. The API server checks the request and saves a **Deployment** in etcd.
2. The Deployment controller sees it and creates a **ReplicaSet**, one for each version of the Pod.
3. The ReplicaSet controller counts zero Pods, wants three, and creates three Pod objects. They have no node.
4. The **scheduler** sees Pods without a node. It drops the nodes that do not fit, gives points to the others, and writes the best name into the Pod.
5. The kubelet of that node sees a Pod with its name. It asks the container runtime to start the containers, with the limits as a [[cgroup]].
6. The kubelet runs the [[health-check|health checks]] and reports the state back.

No part calls the next one. Each watches the API server and does its own small job.

### Finding the Pods
A Pod gets a new address each time it is replaced. A **Service** has a stable name and address, and it leads to all ready Pods with a certain label. A controller keeps the list of these Pods and their readiness in **EndpointSlice** objects. On each node, a program such as **kube-proxy** turns the list into forwarding rules. This is [[service-discovery]]. A change of version replaces Pods step by step, see [[deployment-strategies]].

## Worked example
**Does it fit?** The scheduler adds up the **requests**, not the real use. A node offers 3,800m CPU (m = thousandth of a core). System Pods request 300m. Each shop Pod requests 850m.

(3,800 - 300) / 850 = 4.1, so 4 shop Pods fit on a node. A fifth stays `Pending`, even if the node is idle.

**A node dies.** Three nodes run 2 shop Pods each. The shop gets 300 requests per second, so 50 per Pod. One node loses its power at second 0. Two defaults matter: 50 seconds without a sign of life until the node counts as lost (40 in older versions), and 300 seconds until its Pods are given up.

| Second | What happens | Load per living Pod |
|---|---|---|
| 0 | 2 of 6 Pods are gone, and nobody knows it | 50 |
| 50 | The node is marked. Its Pods leave the Service | 300 / 4 = 75 |
| 350 | The Pods are given up, 2 new ones are created | 75 |
| about 370 | The new Pods are ready (20 s start time) | 50 |

In the first 50 seconds, a third of the requests goes to dead Pods: 100 × 50 = 5,000 failed tries. After that, four Pods must carry the load of six for more than five minutes. The room is there: each of the two nodes can hold 4 Pods and has 2.

## In code
This is a simulation of two controllers, a ReplicaSet controller and a scheduler. They share only the state. Each node offers 1,000m CPU, and each Pod requests 400m. Before the fifth look, two things change while the controllers are off.

```python
ROOM, NEED = 1000, 400                       # per node and per Pod, in millicores
up = {"a": True, "b": True, "c": True}
pods = []                                    # [name, node], node "" = not placed yet
want = made = 0

def free(node):
    return ROOM - NEED * sum(p[1] == node for p in pods)

def reconcile(event):
    global made
    done = []
    while len(pods) < want:                  # controller 1: only compares two numbers
        made += 1
        pods.append([f"web-{made}", ""])
        done.append(f"create web-{made}")
    while len(pods) > want:
        done.append("delete " + pods.pop()[0])
    for p in pods:                           # controller 2: gives a node to homeless Pods
        fits = [n for n in up if up[n] and free(n) >= NEED]
        if not p[1] and fits:
            p[1] = max(fits, key=free)       # the first of the emptiest nodes
            done.append(f"{p[0]} to {p[1]}")
    print(f"{event}: {', '.join(done) or 'nothing to do'}")

def world(event, new_want, gone, c_up):       # something changes, then the loop looks
    global want
    want, up["c"] = new_want, c_up
    pods[:] = [p for p in pods if p[0] != gone and (c_up or p[1] != "c")]
    reconcile(event)

world("want 3", 3, "", True)
world("look again", 3, "", True)
world("web-2 deleted", 3, "web-2", True)
world("node c lost", 3, "", False)
world("back after a break", 5, "web-1", False)   # two changes without the controllers
world("node c is back", 5, "", True)
world("want 2", 2, "", True)
```

```java
import java.util.*;

public class Main {
    static final int ROOM = 1000, NEED = 400;           // per node and per Pod, in millicores
    static final class Pod {
        final String name;
        String node = "";                               // "" = not placed yet
        Pod(String name) { this.name = name; }
    }
    static final Set<String> up = new TreeSet<>(List.of("a", "b", "c"));
    static final List<Pod> pods = new ArrayList<>();
    static int want, made;

    static int free(String node) {
        return ROOM - NEED * (int) pods.stream().filter(p -> p.node.equals(node)).count();
    }
    static void reconcile(String event) {
        var done = new ArrayList<String>();
        while (pods.size() < want) {                    // controller 1: only compares two numbers
            pods.add(new Pod("web-" + ++made));
            done.add("create web-" + made);
        }
        while (pods.size() > want) done.add("delete " + pods.removeLast().name);
        for (Pod p : pods) {                            // controller 2: places homeless Pods
            if (!p.node.isEmpty()) continue;
            for (String n : up)                         // the first of the emptiest nodes
                if (free(n) >= NEED && (p.node.isEmpty() || free(n) > free(p.node) + NEED))
                    p.node = n;                         // + NEED: p itself counts there already
            if (!p.node.isEmpty()) done.add(p.name + " to " + p.node);
        }
        System.out.println(event + ": "
            + (done.isEmpty() ? "nothing to do" : String.join(", ", done)));
    }
    static void world(String event, int newWant, String gone, boolean cUp) {
        want = newWant;                                 // something changes, then the loop looks
        if (cUp) up.add("c"); else up.remove("c");
        pods.removeIf(p -> p.name.equals(gone) || !cUp && p.node.equals("c"));
        reconcile(event);
    }

    public static void main(String[] args) {
        world("want 3", 3, "", true);
        world("look again", 3, "", true);
        world("web-2 deleted", 3, "web-2", true);
        world("node c lost", 3, "", false);
        world("back after a break", 5, "web-1", false);   // two changes without the controllers
        world("node c is back", 5, "", true);
        world("want 2", 2, "", true);
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <set>
#include <string>
#include <vector>

struct Pod { std::string name, node; };                 // node "" = not placed yet

constexpr int ROOM = 1000, NEED = 400;                  // per node and per Pod, in millicores
std::set<std::string> up = {"a", "b", "c"};
std::vector<Pod> pods;
std::size_t want = 0;
int made = 0;

int free_on(const std::string& node) {
    return ROOM - NEED * static_cast<int>(std::count_if(pods.begin(), pods.end(),
        [&](const Pod& p) { return p.node == node; }));
}
void reconcile(const std::string& event) {
    std::string done;
    auto log = [&](const std::string& s) { done += (done.empty() ? "" : ", ") + s; };
    while (pods.size() < want) {                        // controller 1: only compares two numbers
        pods.push_back({"web-" + std::to_string(++made), ""});
        log("create " + pods.back().name);
    }
    while (pods.size() > want) {
        log("delete " + pods.back().name);
        pods.pop_back();
    }
    for (auto& p : pods) {                              // controller 2: places homeless Pods
        if (!p.node.empty()) continue;
        std::string best;
        for (auto& n : up)                              // the first of the emptiest nodes
            if (free_on(n) >= NEED && (best.empty() || free_on(n) > free_on(best))) best = n;
        if (!best.empty()) log(p.name + " to " + best);
        p.node = best;
    }
    std::cout << event << ": " << (done.empty() ? "nothing to do" : done) << "\n";
}
void world(const std::string& event, std::size_t new_want, const std::string& gone, bool c_up) {
    want = new_want;                                    // something changes, then the loop looks
    if (c_up) up.insert("c"); else up.erase("c");
    std::erase_if(pods, [&](const Pod& p) { return p.name == gone || (!c_up && p.node == "c"); });
    reconcile(event);
}
int main() {
    world("want 3", 3, "", true);
    world("look again", 3, "", true);
    world("web-2 deleted", 3, "web-2", true);
    world("node c lost", 3, "", false);
    world("back after a break", 5, "web-1", false);   // two changes without the controllers
    world("node c is back", 5, "", true);
    world("want 2", 2, "", true);
}
```

```go
package main

import (
	"cmp"
	"fmt"
	"slices"
	"strings"
)

type pod struct{ name, node string } // node "" = not placed yet
const room, need = 1000, 400         // per node and per Pod, in millicores
var pods, made = []pod{}, 0

func reconcile(event string, want int, up ...string) {
	done, used := []string{}, map[string]int{}
	for ; len(pods) < want; made++ { // controller 1: only compares two numbers
		pods = append(pods, pod{fmt.Sprint("web-", made+1), ""})
		done = append(done, "create "+pods[len(pods)-1].name)
	}
	for ; len(pods) > want; pods = pods[:len(pods)-1] {
		done = append(done, "delete "+pods[len(pods)-1].name)
	}
	for i, p := range pods { // controller 2: gives a node to homeless Pods
		used[p.node] += need // the homeless are always last, so the sums are complete by then
		best := ""
		for _, n := range up { // the first of the emptiest nodes
			if p.node == "" && used[n]+need <= room && (best == "" || used[n] < used[best]) {
				best = n
			}
		}
		if best != "" {
			pods[i].node = best // p is only a copy
			used[best] += need
			done = append(done, p.name+" to "+best)
		}
	}
	fmt.Println(event+":", cmp.Or(strings.Join(done, ", "), "nothing to do"))
}

func lose(x string) { // a Pod is lost with its own name or with its node
	pods = slices.DeleteFunc(pods, func(p pod) bool { return p.name == x || p.node == x })
}

func main() {
	reconcile("want 3", 3, "a", "b", "c")
	reconcile("look again", 3, "a", "b", "c")
	lose("web-2")
	reconcile("web-2 deleted", 3, "a", "b", "c")
	lose("c")
	reconcile("node c lost", 3, "a", "b")
	lose("web-1") // and the wish changes to 5, both without the controllers
	reconcile("back after a break", 5, "a", "b")
	reconcile("node c is back", 5, "a", "b", "c")
	reconcile("want 2", 2, "a", "b", "c")
}
```

```js
const ROOM = 1000, NEED = 400;               // per node and per Pod, in millicores
let up = [], pods = [];                      // a Pod is { name, node }, node '' = not placed yet
let want = 0, made = 0;

const free = node => ROOM - NEED * pods.filter(p => p.node === node).length;

function reconcile(event) {
  const done = [];
  while (pods.length < want) {               // controller 1: only compares two numbers
    pods.push({ name: `web-${++made}`, node: '' });
    done.push(`create web-${made}`);
  }
  while (pods.length > want) done.push(`delete ${pods.pop().name}`);
  for (const p of pods.filter(p => !p.node)) { // controller 2: gives a node to homeless Pods
    const fits = up.filter(n => free(n) >= NEED).sort((x, y) => free(y) - free(x));
    if (!fits.length) continue;              // stays Pending until the next look
    p.node = fits[0];                        // the sort is stable: the first of the emptiest
    done.push(`${p.name} to ${p.node}`);
  }
  console.log(`${event}: ${done.join(', ') || 'nothing to do'}`);
}
function world(event, newWant, gone, cUp) {  // something changes, then the loop looks
  want = newWant;
  up = cUp ? ['a', 'b', 'c'] : ['a', 'b'];
  pods = pods.filter(p => p.name !== gone && (cUp || p.node !== 'c'));
  reconcile(event);
}

world('want 3', 3, '', true);
world('look again', 3, '', true);
world('web-2 deleted', 3, 'web-2', true);
world('node c lost', 3, '', false);
world('back after a break', 5, 'web-1', false);   // two changes without the controllers
world('node c is back', 5, '', true);
world('want 2', 2, '', true);
```

```output
want 3: create web-1, create web-2, create web-3, web-1 to a, web-2 to b, web-3 to c
look again: nothing to do
web-2 deleted: create web-4, web-4 to b
node c lost: create web-5, web-5 to a
back after a break: create web-6, create web-7, create web-8, web-6 to a, web-7 to b
node c is back: web-8 to c
want 2: delete web-8, delete web-7, delete web-6
```

After the break the controller does not know what it missed. It counts 2, wants 5, and creates 3. One Pod finds no room and waits until node c returns.

**What differs between the languages.** The order of the nodes must be fixed, or a tie gives a different node each time. A Python dict keeps the order of insertion, `TreeSet` and `std::set` are sorted, and Go uses a slice because the order of its maps is random. In Go, `range` gives a copy of each Pod, so the change goes through `pods[i]`.

## What goes wrong
- **`Pending` on an idle cluster.** The requests are larger than the real use, and no node has room on paper. Measure the use and lower the requests.
- **`CrashLoopBackOff`.** The program ends soon after each start. The kubelet waits 10, 20, 40 seconds and so on, up to 5 minutes, before the next try. Read `kubectl logs --previous`.
- **A Pod created by hand does not come back.** No controller counts it. If its node dies, it is gone. Always use a Deployment, a StatefulSet or a Job.
- **A manual fix disappears.** You delete a Pod, and a new one appears. You edit a running Pod, and nobody reverts it, because the ReplicaSet only counts Pods with its label. But the next replacement comes from the template, and your edit is lost. Change the Deployment, not the Pod.
- **The Service reaches nothing.** Its label does not match the Pods, or no Pod is ready. Look at `kubectl get endpointslices -o yaml`. No addresses: the label is wrong. Addresses with `ready: false`: the readiness check fails.

| Choose | When |
|---|---|
| Deployment | Copies are equal: web servers, APIs |
| StatefulSet | Each copy has its own name and disk: databases |
| DaemonSet | One Pod on each node: log collectors |
| Job | The work ends: a migration, a report |

## One level deeper
**Events are only a hint.** Controllers are **level-triggered**: they act on the state as it is now, not on the message that something changed. A watch message only wakes the loop. If a message is lost or a controller restarts, it reads the state and continues. This makes the work [[idempotency|idempotent]]: a second run does nothing.

**Two writers cannot overwrite each other silently.** Every object has a `resourceVersion`. An update with an old version gets the status 409, and the controller reads again and retries. This is [[optimistic-locking]].

**The control plane can fail while the shop works.** etcd uses [[raft|Raft]], so with three members it survives the loss of one. Without a control plane, running containers continue, and the kubelet still restarts a crashed container. But nothing new is scheduled, and a dead node is not replaced.

**A lost node may be alive.** The control plane sees only silence. Perhaps just the network is cut and the containers still run. For a Deployment, an extra copy does little harm. A StatefulSet promises at most one Pod per name, so Kubernetes does not start the replacement until the old Pod is confirmed gone. A person or a tool must confirm that the node is really off.

## Check yourself
? What is the difference between a container, a Pod and a Deployment?
! A container is one isolated program. A Pod is one or more containers on the same node with one shared IP address. A Deployment is a wanted state: this version, this many Pods. Controllers create and replace the Pods for it.

? Who decides where a Pod runs, and who starts it?
! The scheduler writes the name of a node into the Pod object. The kubelet on that node sees this and starts the containers through the container runtime.

? A controller was down for ten minutes. Must it replay all events from this time?
! No. It reads the current state, compares it with the wanted state and repairs the difference. What happened in between does not matter.

? A node loses power. Users see errors for almost a minute, and new Pods appear only after about six minutes. Is this a fault?
! No, these are the defaults: 50 seconds until the node counts as lost, then 300 seconds until its Pods are given up. Retries in the callers hide the first part. Enough spare copies on other nodes cover the second.
