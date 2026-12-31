short: Ways to replace a running version with a new one without downtime: step by step (rolling), all at once between two environments (blue-green), or first for a small share of the users (canary).
lessons: microservices/4, microservices/16, microservices/8, system-design/25
---
## In plain words
A restaurant wants a new menu. It can change the menus table by table while guests are eating. It can prepare a second dining room and send all guests there at one moment. Or it can give the new menu to two tables first and listen to what they say.

These are the three classic ways to release software. A **rolling update** replaces the running copies a few at a time. **Blue-green** runs the old and the new version as two complete environments and switches the traffic. A **canary release** sends a small share of real traffic to the new version, compares it with the old one, and grows the share only if the numbers are good.

## Why it exists
The simple way is to stop the old version and start the new one. Users see errors in between. If the start takes 40 seconds, every release costs 40 seconds of downtime, so teams release at night and seldom. Then each release holds many changes, and nobody knows which one caused the problem.

There is a second reason. Tests do not find everything. Some faults appear only with real users, data and load, so the question is not only "how do I avoid downtime" but also "how many users meet the fault, and how fast can I go back?"

## How it works
All three need two things: a [[load-balancer]] that decides which copy gets a request, and a [[health-check]] that says when a new copy is ready.

### Rolling
```cells
Start: old, old, old, old
Step 1: *new, old, old, old
Step 2: *new, *new, old, old
Step 3: *new, *new, *new, old
End: *new, *new, *new, *new
```

1. Start a few new copies next to the old ones.
2. Wait until their health check says "ready". Only then do they get traffic.
3. Tell the same number of old copies to finish their open requests and stop. See [[graceful-shutdown]].
4. Repeat until no old copy is left.

### Blue-green
Blue is live. You install the new version on green and test it there, without users. Then the load balancer sends all new requests to green. Blue stays ready, so going back is the same switch in the other direction.

### Canary
```graph
node Users 0 0.5 user
node Load balancer 1 0.5
node Old version 2 0
node New version 2 1
node Metrics 3 0.5 store
Users -> Load balancer
Load balancer -> Old version: 95%
Load balancer -> New version: 5%
Old version -> Metrics
New version -> Metrics
```

Compare error rate and response time of both versions in the same minutes. If the canary is as good as the old version, raise the share, for example 5%, 25%, 100%. If not, set it to 0%.

A **feature flag** is a different tool. It separates *deploying* code from *releasing* a feature. The new code is on every server but switched off, and a setting turns it on for some users. Going back needs no deployment.

## Worked example
**How many copies run during a rolling update?** Kubernetes has two settings, both 25% by default. `maxSurge` is how many copies may exist above the target, rounded **up**. `maxUnavailable` is how many may be missing, rounded **down**.

| Replicas | Surge | Unavailable | At most | At least available |
|---|---|---|---|---|
| 4 | 1 | 1 | 5 | 3 |
| 10 | 2.5 → 3 | 2.5 → 2 | 13 | 8 |
| 3 | 0.75 → 1 | 0.75 → 0 | 4 | 3 |

With 10 replicas you may fall to 8. If 10 are just enough at noon, a release at noon overloads the remaining 8. Then set `maxUnavailable: 0`. "At most" does not include old copies that are still shutting down, so plan a little more memory.

**How long must a canary run?** The service gets 400 requests per second, the canary 5% of them, which is 20 per second. The old version has 0.2% errors. Suppose the new one really has 0.5%.

| Canary time | Requests | Errors if as good as old | Errors with the fault |
|---|---|---|---|
| 1 minute | 1,200 | 2.4 | 6 |
| 10 minutes | 12,000 | 24 | 60 |

For rare random errors, the usual spread is about the square root of the expected number. After 1 minute that is 2.4 ± 1.5, so 6 is suspicious but can be chance. After 10 minutes it is 24 ± 5, and 60 is clearly bad. The fault has then hit about 36 extra requests. A direct release would have caused 20 times as many in the same time, about 720.

## In code
A simulation of a rolling update with 4 replicas. In each step, new copies that started in the step before become ready, old copies stop if enough copies are available, and new ones start if there is room. The third run releases a version whose health check never succeeds.

```python
REPLICAS = 4

def rollout(surge, unavailable, works):
    quality = "works" if works else "is broken"
    print(f"surge {surge}, unavailable {unavailable}, new version {quality}")
    old, ready, starting, before = REPLICAS, 0, 0, None
    step = 0
    while (old, ready, starting) != before:      # stop when a step changes nothing
        before = (old, ready, starting)
        if works:
            ready, starting = ready + starting, 0        # the health checks succeed
        while old > 0 and old + ready > REPLICAS - unavailable:
            old -= 1                             # enough others can serve
        while old + ready + starting < REPLICAS + surge and ready + starting < REPLICAS:
            starting += 1                        # there is room for one more
        if (old, ready, starting) != before:
            step += 1
            print(f"  step {step}: old {old}, new ready {ready}, new starting {starting}")
    print("  finished" if ready == REPLICAS else f"  stuck, {old + ready} copies still serve")

rollout(1, 0, True)
rollout(1, 1, True)
rollout(1, 0, False)
```

```java
public class Main {
    static final int REPLICAS = 4;
    record State(int old, int ready, int starting) {}

    static State next(State s, int surge, int unavailable, boolean works) {
        int old = s.old(), ready = s.ready(), starting = s.starting();
        if (works) {                                     // the health checks succeed
            ready += starting;
            starting = 0;
        }
        while (old > 0 && old + ready > REPLICAS - unavailable) old--;   // enough others can serve
        while (old + ready + starting < REPLICAS + surge && ready + starting < REPLICAS)
            starting++;                                  // there is room for one more
        return new State(old, ready, starting);
    }

    static void rollout(int surge, int unavailable, boolean works) {
        System.out.printf("surge %d, unavailable %d, new version %s%n",
                surge, unavailable, works ? "works" : "is broken");
        var state = new State(REPLICAS, 0, 0);
        for (int step = 1; ; step++) {
            var after = next(state, surge, unavailable, works);
            if (after.equals(state)) break;              // a step that changes nothing
            state = after;
            System.out.printf("  step %d: old %d, new ready %d, new starting %d%n",
                    step, state.old(), state.ready(), state.starting());
        }
        System.out.println(state.ready() == REPLICAS ? "  finished"
                : "  stuck, " + (state.old() + state.ready()) + " copies still serve");
    }

    public static void main(String[] args) {
        rollout(1, 0, true);
        rollout(1, 1, true);
        rollout(1, 0, false);
    }
}
```

```cpp
#include <iostream>

constexpr int REPLICAS = 4;

struct State {
    int old = REPLICAS, ready = 0, starting = 0;
    bool operator==(const State&) const = default;
};

State next(State s, int surge, int unavailable, bool works) {
    if (works) {                                         // the health checks succeed
        s.ready += s.starting;
        s.starting = 0;
    }
    while (s.old > 0 && s.old + s.ready > REPLICAS - unavailable) s.old--;  // enough can serve
    while (s.old + s.ready + s.starting < REPLICAS + surge && s.ready + s.starting < REPLICAS)
        s.starting++;                                    // there is room for one more
    return s;
}

void rollout(int surge, int unavailable, bool works) {
    std::cout << "surge " << surge << ", unavailable " << unavailable << ", new version "
              << (works ? "works" : "is broken") << "\n";
    State state;
    for (int step = 1;; step++) {
        const State after = next(state, surge, unavailable, works);
        if (after == state) break;                       // a step that changes nothing
        state = after;
        std::cout << "  step " << step << ": old " << state.old << ", new ready " << state.ready
                  << ", new starting " << state.starting << "\n";
    }
    if (state.ready == REPLICAS) std::cout << "  finished\n";
    else std::cout << "  stuck, " << state.old + state.ready << " copies still serve\n";
}

int main() {
    rollout(1, 0, true);
    rollout(1, 1, true);
    rollout(1, 0, false);
}
```

```go
package main

import "fmt"

const replicas = 4

type State struct{ old, ready, starting int }

func next(s State, surge, unavailable int, works bool) State {
	if works { // the health checks succeed
		s.ready, s.starting = s.ready+s.starting, 0
	}
	for s.old > 0 && s.old+s.ready > replicas-unavailable {
		s.old-- // enough others can serve
	}
	for s.old+s.ready+s.starting < replicas+surge && s.ready+s.starting < replicas {
		s.starting++ // there is room for one more
	}
	return s
}

func rollout(surge, unavailable int, works bool) {
	quality := map[bool]string{true: "works", false: "is broken"}[works]
	fmt.Printf("surge %d, unavailable %d, new version %s\n", surge, unavailable, quality)
	state := State{old: replicas}
	for step := 1; ; step++ {
		after := next(state, surge, unavailable, works)
		if after == state { // a step that changes nothing
			break
		}
		state = after
		fmt.Printf("  step %d: old %d, new ready %d, new starting %d\n",
			step, state.old, state.ready, state.starting)
	}
	if state.ready == replicas {
		fmt.Println("  finished")
	} else {
		fmt.Printf("  stuck, %d copies still serve\n", state.old+state.ready)
	}
}

func main() {
	rollout(1, 0, true)
	rollout(1, 1, true)
	rollout(1, 0, false)
}
```

```js
const REPLICAS = 4;

function next({ old, ready, starting }, surge, unavailable, works) {
  if (works) {                                         // the health checks succeed
    ready += starting;
    starting = 0;
  }
  while (old > 0 && old + ready > REPLICAS - unavailable) old--;   // enough others can serve
  while (old + ready + starting < REPLICAS + surge && ready + starting < REPLICAS) {
    starting++;                                        // there is room for one more
  }
  return { old, ready, starting };
}

function rollout(surge, unavailable, works) {
  const quality = works ? 'works' : 'is broken';
  console.log(`surge ${surge}, unavailable ${unavailable}, new version ${quality}`);
  let state = { old: REPLICAS, ready: 0, starting: 0 };
  for (let step = 1; ; step++) {
    const after = next(state, surge, unavailable, works);
    // Objects are compared by identity, so compare the numbers
    if (Object.keys(state).every(k => state[k] === after[k])) break;
    state = after;
    const { old, ready, starting } = state;
    console.log(`  step ${step}: old ${old}, new ready ${ready}, new starting ${starting}`);
  }
  console.log(state.ready === REPLICAS ? '  finished'
    : `  stuck, ${state.old + state.ready} copies still serve`);
}

rollout(1, 0, true);
rollout(1, 1, true);
rollout(1, 0, false);
```

```output
surge 1, unavailable 0, new version works
  step 1: old 4, new ready 0, new starting 1
  step 2: old 3, new ready 1, new starting 1
  step 3: old 2, new ready 2, new starting 1
  step 4: old 1, new ready 3, new starting 1
  step 5: old 0, new ready 4, new starting 0
  finished
surge 1, unavailable 1, new version works
  step 1: old 3, new ready 0, new starting 2
  step 2: old 1, new ready 2, new starting 2
  step 3: old 0, new ready 4, new starting 0
  finished
surge 1, unavailable 0, new version is broken
  step 1: old 4, new ready 0, new starting 1
  stuck, 4 copies still serve
```

The second run is faster, 3 steps instead of 5, but only 3 copies serve during the change. In the third run the users notice nothing: the broken version never gets traffic.

**What differs between the languages.** The loop must notice that a step changed nothing. A Python tuple, a Java `record`, a C++ struct with a defaulted `==` and a Go struct compare their values. Two JavaScript objects with the same content are not equal, so the code compares each number.

## What goes wrong
- **Old and new do not fit together.** Release 2 renames a database column, and the copies of release 1 crash. In all these strategies both versions run at the same time, or you want to be able to go back. Change the schema in steps: [[expand-contract]].
- **"Ready" too early.** The health check only says that the process runs, not that it can reach its database. The rollout then replaces every good copy with a bad one. Let the new copy prove once, before it reports ready, that its settings and connections work.
- **Errors at each stop.** The load balancer learns a little late that a copy is leaving, so new requests still arrive. Wait a few seconds before the stop, then finish the open requests.
- **Blue-green over DNS.** Some clients keep the old address longer than the [[dns-ttl]] says, so they stay on blue. Switch at the load balancer.
- **The canary is compared with yesterday.** Traffic was different then. Compare with old copies in the same minutes. Best of all, start fresh copies of the old version for this, because a new process has cold caches.

| Choose | When |
|---|---|
| Rolling | The normal case. Needs little extra capacity |
| Blue-green | You must be able to go back within seconds, and can pay for double capacity |
| Canary | Much traffic and good metrics, and a fault would be expensive |

## One level deeper
**What Kubernetes really does.** A Deployment owns one ReplicaSet per version. A rolling update raises the number of the new ReplicaSet and lowers the old one. The old one stays with 0 copies, 10 of them by default, so `kubectl rollout undo` only has to change the numbers back. If there is no progress for 600 seconds, the Deployment is marked as failed. Kubernetes does **not** go back by itself.

**`minReadySeconds` is 0 by default.** A copy counts as available in the moment it is ready. A version that crashes after 20 seconds can therefore replace all copies. With 30 seconds, it stops at the first ones.

**A plain Deployment is a poor canary.** One new copy among 19 old ones gets about 5% of the traffic, but only because there are 20 copies. For 1% you would need 100. A proxy or service mesh that splits by weight does it without extra copies.

**Requests or users?** If each *request* is assigned at random, one user can see the new page, then the old one. Use a hash of the user ID, so that each user stays on one side.

**Going back is not always possible.** The switch takes seconds, but the data that the new version wrote stays. If the old version cannot read it, blue-green gives no safety. A very good answer to "how do you roll back?" starts with the data.

## Check yourself
? What is the main difference between blue-green and canary?
! Blue-green moves all users at one moment and can move them back at once. Canary moves a small share first and decides with real measurements. A fault meets all users in the first case and a few in the second.

? 8 replicas, `maxSurge: 25%`, `maxUnavailable: 25%`. How many copies can exist, and how many are always available?
! 25% of 8 is 2. At most 10 exist, and at least 6 are available.

? The new version never becomes ready. What do users notice in a rolling update with `maxUnavailable: 0`?
! Nothing. The new copies get no traffic, and no old copy is stopped. The rollout is stuck until somebody fixes the version or goes back.

? The canary shows no errors after 5 minutes with 200 requests. The old version has 0.5% errors. Do you continue?
! Not yet. You would expect only one error in 200 requests, so zero says very little. Wait for more requests or raise the share a little, and also compare the response time.
