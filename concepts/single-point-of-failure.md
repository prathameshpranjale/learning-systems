short: A single point of failure is a part whose loss stops the whole service. Redundancy means a second part that can take over. It helps only if the copies do not fail together.
lessons: system-design/4, system-design/23, distributed-systems/16, distributed-systems/4
---
## In plain words
A village has one bridge. There are many roads and many cars, but when the bridge closes, nobody gets out. A second bridge helps. It does not help much if it stands ten metres from the first, because the same flood takes both.

A **single point of failure** is a component whose failure stops the whole service, because nothing else can do its job. **Redundancy** is the cure: more than one component for the same job, with a way to switch to the one that still works.

## Why it exists
Every machine fails at some time: a power supply, a full disk, a kernel update. With one server at 99.5% availability, you are down for 0.5% of 8,760 hours, which is about **44 hours per year**.

A chain makes it worse. If a request needs a balancer, an app and a database, all three must work at the same moment. Three parts with 99.5% each give 0.995 × 0.995 × 0.995 = 98.5%.

Better hardware moves the number a little. Only a second box covers the loss of the first, and it brings a new problem: something must notice the failure and switch.

## How it works
A design with several weak points, although it has two app servers:

```graph
node Users 0 0.5 user
node Balancer (one) 1 0.5
node App 1, zone A 2 0
node App 2, zone A 2 1
node Database (one) 3 0.5 store
Users -> Balancer (one)
Balancer (one) -> App 1, zone A
Balancer (one) -> App 2, zone A
App 1, zone A -> Database (one)
App 2, zone A -> Database (one)
```

Go through each box and ask four questions:

1. **What stops if it is gone?** If the answer is "everything", you have found one.
2. **Is there a copy that shares nothing with it?** Not the same machine, rack or **zone**. A zone is one or more data centres with their own power and network.
3. **Who notices, and who switches?** For servers without state, the [[load-balancer]] does it with a [[health-check]]. For a database it is a [[failover]], which is much harder.
4. **Can the rest carry the load?** Two servers at 70% are not redundant. After a loss, one would need 140%. Plan one more than you need, called **N+1**. See [[scaling]].

### Two ways to use a copy
| | Active-active | Active-passive |
|---|---|---|
| Copies | All work all the time | One works, one waits |
| Switch | Send no more traffic to the dead one | Promote the waiting one |
| Risk | Too little capacity after a loss | The waiting one is broken, and nobody knows |
| Typical for | App servers, balancers | Primary database and standby |

### Two numbers for the data
- **RPO**, recovery point objective: how much data you may lose, measured in time.
- **RTO**, recovery time objective: how long the service may be down.

```timeline
unit min
Service: 0-50 runs; 50-52! switch (RTO); 52-70 runs on the standby
Standby data: 0-49 copied; 49-50! not copied yet, lost; 50-70 new writes
```

Here the copy was one minute behind. So one minute of writes is lost, and the service is down for two minutes. A nightly backup alone would give an RPO of up to 24 hours.

## Worked example
One server has 99.5%. Its chance to be down is 0.005. How much does a second one bring?

| Design | Chance of an outage | Down per year |
|---|---|---|
| 1 server | 0.005 | 43.8 hours |
| 2 servers, independent | 0.005 × 0.005 = 0.000025 | 13 minutes |
| 3 servers, independent | 0.000000125 | 4 seconds |

This looks fantastic, and it is wrong in practice. The copies share causes: the same release, the same configuration, the same certificate that expires. Suppose that such a shared cause stops all of them for 0.1% of the time, which is 8.8 hours per year:

| Design | Independent part | Shared part | Total |
|---|---|---|---|
| 1 server | 43.8 h | 8.8 h | about 53 h |
| 2 servers | 0.2 h | 8.8 h | about 9 h |
| 3 servers | 0 h | 8.8 h | 8.8 h |

The second server is worth a lot. The third one saves 13 minutes per year. From there on, better releases bring more than more servers.

## In code
Each role needs a number of living boxes. A box is written as `name@zone`. The program removes each box and then each whole zone, and reports what stops. Its first design is already better than the drawing above: it has a third app server and a second database in zone B.

```python
def stopped(design, dead):                    # dead is a box "db1@A" or a zone "@A"
    return [role for role, need, boxes in design
            if sum(not b.endswith(dead) for b in boxes) < need]

def check(name, design):
    failures = [b for _, _, boxes in design for b in boxes] + ["@A", "@B"]
    print(name)
    found = False
    for dead in failures:
        roles = stopped(design, dead)
        if roles:
            found = True
            print(f"  without {dead}: no {', '.join(roles)}")
    if not found:
        print("  no single point of failure")

db = ("database", 1, ["db1@A", "db2@B"])
app4 = ("app", 2, ["app1@A", "app2@A", "app3@B", "app4@B"])
lb2 = ("balancer", 1, ["lb1@A", "lb2@B"])

check("first design", [("balancer", 1, ["lb1@A"]),
                       ("app", 2, ["app1@A", "app2@A", "app3@B"]), db])
check("second design", [lb2, app4, db])
check("with a new login service", [lb2, app4, db, ("login", 1, ["login1@B"])])
```

```java
import java.util.ArrayList;
import java.util.List;

public class Main {
    record Role(String name, int need, List<String> boxes) {}

    static List<String> stopped(List<Role> design, String dead) {   // a box "db1@A" or a zone "@A"
        return design.stream()
                .filter(r -> r.boxes().stream().filter(b -> !b.endsWith(dead)).count() < r.need())
                .map(Role::name).toList();
    }

    static void check(String name, List<Role> design) {
        var failures = new ArrayList<String>();
        for (Role r : design) failures.addAll(r.boxes());
        failures.addAll(List.of("@A", "@B"));
        System.out.println(name);
        boolean found = false;
        for (String dead : failures) {
            var roles = stopped(design, dead);
            if (roles.isEmpty()) continue;
            found = true;
            System.out.println("  without " + dead + ": no " + String.join(", ", roles));
        }
        if (!found) System.out.println("  no single point of failure");
    }

    public static void main(String[] args) {
        var db = new Role("database", 1, List.of("db1@A", "db2@B"));
        var app3 = new Role("app", 2, List.of("app1@A", "app2@A", "app3@B"));
        var app4 = new Role("app", 2, List.of("app1@A", "app2@A", "app3@B", "app4@B"));
        var lb1 = new Role("balancer", 1, List.of("lb1@A"));
        var lb2 = new Role("balancer", 1, List.of("lb1@A", "lb2@B"));
        var login = new Role("login", 1, List.of("login1@B"));

        check("first design", List.of(lb1, app3, db));
        check("second design", List.of(lb2, app4, db));
        check("with a new login service", List.of(lb2, app4, db, login));
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <string>
#include <vector>

struct Role {
    std::string name;
    int need;
    std::vector<std::string> boxes;
};

// dead is a box "db1@A" or a zone "@A"
std::string stopped(const std::vector<Role>& design, const std::string& dead) {
    std::string out;
    for (const Role& r : design) {
        const auto alive = std::count_if(r.boxes.begin(), r.boxes.end(),
                                         [&](const auto& b) { return !b.ends_with(dead); });
        if (alive < r.need) out += (out.empty() ? "" : ", ") + r.name;
    }
    return out;
}

void check(const std::string& name, const std::vector<Role>& design) {
    std::vector<std::string> failures;
    for (const Role& r : design) failures.insert(failures.end(), r.boxes.begin(), r.boxes.end());
    failures.insert(failures.end(), {"@A", "@B"});
    std::cout << name << '\n';
    bool found = false;
    for (const auto& dead : failures) {
        const std::string roles = stopped(design, dead);
        if (roles.empty()) continue;
        found = true;
        std::cout << "  without " << dead << ": no " << roles << '\n';
    }
    if (!found) std::cout << "  no single point of failure\n";
}

int main() {
    const Role db{"database", 1, {"db1@A", "db2@B"}};
    const Role app3{"app", 2, {"app1@A", "app2@A", "app3@B"}};
    const Role app4{"app", 2, {"app1@A", "app2@A", "app3@B", "app4@B"}};
    const Role lb1{"balancer", 1, {"lb1@A"}}, lb2{"balancer", 1, {"lb1@A", "lb2@B"}};
    const Role login{"login", 1, {"login1@B"}};

    check("first design", {lb1, app3, db});
    check("second design", {lb2, app4, db});
    check("with a new login service", {lb2, app4, db, login});
}
```

```go
package main

import (
	"fmt"
	"strings"
)

type role struct {
	name  string
	need  int
	boxes []string
}

func stopped(design []role, dead string) (out []string) { // a box "db1@A" or a zone "@A"
	for _, r := range design {
		alive := 0
		for _, b := range r.boxes {
			if !strings.HasSuffix(b, dead) {
				alive++
			}
		}
		if alive < r.need {
			out = append(out, r.name)
		}
	}
	return out
}

func check(name string, design ...role) {
	var failures []string
	for _, r := range design {
		failures = append(failures, r.boxes...)
	}
	fmt.Println(name)
	found := false
	for _, dead := range append(failures, "@A", "@B") {
		if roles := stopped(design, dead); len(roles) > 0 {
			found = true
			fmt.Printf("  without %s: no %s\n", dead, strings.Join(roles, ", "))
		}
	}
	if !found {
		fmt.Println("  no single point of failure")
	}
}

func main() {
	db := role{"database", 1, []string{"db1@A", "db2@B"}}
	app3 := role{"app", 2, []string{"app1@A", "app2@A", "app3@B"}}
	app4 := role{"app", 2, []string{"app1@A", "app2@A", "app3@B", "app4@B"}}
	lb1 := role{"balancer", 1, []string{"lb1@A"}}
	lb2 := role{"balancer", 1, []string{"lb1@A", "lb2@B"}}

	check("first design", lb1, app3, db)
	check("second design", lb2, app4, db)
	check("with a new login service", lb2, app4, db, role{"login", 1, []string{"login1@B"}})
}
```

```js
const stopped = (design, dead) => design      // dead is a box "db1@A" or a zone "@A"
  .filter(([, need, boxes]) => boxes.filter(b => !b.endsWith(dead)).length < need)
  .map(([role]) => role);

function check(name, design) {
  const failures = [...design.flatMap(([, , boxes]) => boxes), '@A', '@B'];
  console.log(name);
  let found = false;
  for (const dead of failures) {
    const roles = stopped(design, dead);
    if (roles.length === 0) continue;
    found = true;
    console.log(`  without ${dead}: no ${roles.join(', ')}`);
  }
  if (!found) console.log('  no single point of failure');
}

const db = ['database', 1, ['db1@A', 'db2@B']];
const app4 = ['app', 2, ['app1@A', 'app2@A', 'app3@B', 'app4@B']];
const lb2 = ['balancer', 1, ['lb1@A', 'lb2@B']];

check('first design', [['balancer', 1, ['lb1@A']],
  ['app', 2, ['app1@A', 'app2@A', 'app3@B']], db]);
check('second design', [lb2, app4, db]);
check('with a new login service', [lb2, app4, db, ['login', 1, ['login1@B']]]);
```

```output
first design
  without lb1@A: no balancer
  without @A: no balancer, app
second design
  no single point of failure
with a new login service
  without login1@B: no login
  without @B: no login
```

**What differs between the languages.** The check is the same, but one process fails in different ways. In C++, one bad pointer usually ends the whole process with all its requests. In Go, a panic that nobody recovers in any goroutine does the same. In Java, an exception that nobody catches ends only its thread. In Node.js, an uncaught error ends the process by default. So one process is a single point of failure too. Run at least two.

The first design had three app servers. It still failed with zone A, because only one of the two needed servers was left. So N+1 covers the loss of one server. To survive the loss of a zone, the reserve must be as big as the largest share in one zone.

## What goes wrong
- **Two copies, one cause.** Both servers stand in one zone, use one DNS account, or get the same bad release in the same minute. Spread the copies, and release step by step.
- **The standby does not work.** Nobody has tried it for a year: the password is old, or the disk is too small. Practise the failover on a normal working day.
- **A backup that nobody has restored.** Restore it regularly, and measure the time. This is your real RTO.
- **Replication is taken for a backup.** A wrong `DELETE` reaches the standby within a second. You need both: a copy against broken machines, and backups against broken data.
- **The hidden boxes.** Outages also come from the domain, the certificate, the secret store, a payment provider, or the one person who knows the password.

| Choose | When |
|---|---|
| Several zones, and the rest can carry the load without any one zone | The normal case for servers |
| Standby with automatic failover | A database that must be back in a minute or two |
| Backup only | An internal tool that may be away for hours |
| Make it optional | The page is still useful without this part |

The last line is often the cheapest: a shop can sell without recommendations.

## One level deeper
**Redundancy can lower availability.** Take PostgreSQL with one synchronous standby. A commit waits until the standby has the data, so the RPO is zero. But if the standby dies, every commit on the healthy primary waits too. You built two points of failure. With two standbys and `synchronous_standby_names = 'ANY 1 (s1, s2)'`, one of them may be missing.

**Two is a bad number for a vote.** If two nodes lose contact, neither knows if the other one is dead. If both go on, you have two primaries. A majority solves it, and that needs three nodes to survive one loss. See [[quorum]].

**The switch is a part that can fail.** In October 2018, GitHub lost the connection between two sites for 43 seconds. The automatic failover moved the database primaries to the other coast. Both sides then had writes that the other did not have, and the service was degraded for 24 hours and 11 minutes ([their report](https://blog.github.com/news-insights/company-news/oct21-post-incident-analysis/)). The redundancy worked as configured. The configuration did not fit the case.

**Static stability** is the strongest form: after a failure, the system needs no new action. Three zones each run half of the needed servers. One zone dies, and the other two already carry 100%. Nothing must start, so [[autoscaling]] or a control service may be broken at that moment.

How much of this you buy is a business question. The [[slo]] tells you which outage is still acceptable.

## Check yourself
? What is a single point of failure?
! A part whose loss stops the whole service, because no other part can take over its job.

? Two app servers run at 65% CPU behind one balancer. Name two weak points.
! The balancer is alone. And after the loss of one app server, the other needs 130%, so it fails too. You need a second balancer and at least one more server.

? What is the difference between RPO and RTO? A copy runs every 15 minutes, and a restore takes 40 minutes.
! RPO is about lost data, and RTO is about time without service. This plan can lose up to 15 minutes of data and is down for at least 40 minutes, plus the time to notice.

? Your service has three copies in three zones, but all three stopped in the same second. What do you look for?
! A shared cause: a configuration change or release that went everywhere at once, an expired certificate, a shared database or DNS, or a request that crashes each server that receives it. Roll out changes in steps.
