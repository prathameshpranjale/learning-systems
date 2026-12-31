short: A cgroup is a group of processes with a shared budget. The kernel counts the memory, CPU time and tasks of the group and enforces its limits. Every container limit ends up as a number in a cgroup file.
lessons: containers/4, containers/5, containers/6, linux/10
---
## In plain words
A family shares one mobile phone contract. Each person makes calls as they like, but all minutes go into one account. When the account is empty, nobody in the family can call. The company next door has another account and notices nothing.

A **cgroup** (control group) is such an account for processes. It is a node in a tree that the kernel keeps. The kernel adds up what all processes in the node use, and it acts when a limit is reached.

A cgroup says how much a group may **use**. What the group can **see** is decided by [[namespaces]]. A container is mainly these two things together.

## Why it exists
Before cgroups, Linux had limits for a single [[process]], set with `ulimit`. That does not help much. A service with a limit of 1 GB per process can start 50 processes and use 50 GB. A child that is started later belongs to the same service, but nothing adds the two together.

Priorities have the same gap. The [[cpu-scheduler]] shares time between threads. A program with 100 threads then gets far more than a program with one.

Engineers at Google began work on "process containers" in 2006, and the feature entered Linux 2.6.24 in 2008 under the name cgroups. It counts and limits **groups**, and a child cannot leave the account by forking.

## How it works
Version 2, the current one, shows the tree as folders under `/sys/fs/cgroup`. There is no special command:

1. `mkdir` creates a group.
2. Writing a number into a file such as `memory.max` sets a limit.
3. Writing a process number into `cgroup.procs` moves that process into the group. Children that it starts later are born there.

```tree
/sys/fs/cgroup | root, the whole machine
  shop.slice | memory.max 600M
    app.service | memory.max 500M
    sidecar.service | memory.max 300M
  system.slice | other services
```

A **controller** is the part of the kernel that manages one resource. A parent chooses which controllers its children get, in `cgroup.subtree_control`.

| File | Meaning | When it is reached |
|---|---|---|
| `memory.max` | Hard limit in bytes | Free cache, then kill |
| `memory.high` | Soft limit | Slow the group down, never kill |
| `cpu.weight` | Share when CPUs are busy, 1 to 10000 | Others go first |
| `cpu.max` | Hard limit of CPU time per period | Wait, see [[cpu-throttling]] |
| `pids.max` | Number of processes and threads | `fork` fails |

### How one page is charged
1. A process writes to a new page of memory.
2. The kernel adds the page to its group **and to every group above it**, up to the root.
3. If one of them would go over its `memory.max`, the kernel stops there and tries to free memory in that part of the tree. It drops cached file data first.
4. If that is not enough, the [[oom-killer]] ends a process somewhere below the group that is full.

```flow
new page > count in app > count in shop > shop is full? > free cache in shop > still full? > kill in shop
```

Limits are therefore hierarchical. A child can never use more than its parent allows, whatever its own file says.

## Worked example
A machine has 8 CPUs, and all groups have endless work. No group has a hard limit yet.

| Group | `cpu.weight` | Part of its level | CPUs |
|---|---|---|---|
| system | 100 | 100 / 400 = 1/4 | 2 |
| apps | 300 | 300 / 400 = 3/4 | 6 |
| apps/web | 200 | 200 / 300 of 6 | 4 |
| apps/job | 100 | 100 / 300 of 6 | 2 |

Weights are compared **only between brothers and sisters**. `job` and `system` both have weight 100 and both get 2 CPUs, but that is chance. If `web` becomes idle, `job` gets all 6 CPUs of `apps`, and `system` still gets 2.

Now set `cpu.max` of `web` to `300000 100000`, which means at most 3 CPUs. The CPU that it gives back stays inside `apps` first:

- web: **3**, stopped by its limit
- job: **3**
- system: **2**, as before

A weight never wastes CPU time. A hard limit can: if `web` is the only busy group, it still gets only 3 of 8 CPUs.

## In code
A simulation of memory charging with the tree from above. All sizes are in MB. The rules are those of the kernel, but simpler: one number stands for all processes of a group, and the largest one is killed.

```python
class Group:
    def __init__(self, name, limit, parent=None):
        self.name, self.limit, self.parent = name, limit, parent
        self.anon = self.cache = self.kills = 0
        self.children = []
        if parent:
            parent.children.append(self)

    def tree(self):
        return [self] + [g for c in self.children for g in c.tree()]

    def used(self):
        return sum(g.anon + g.cache for g in self.tree())

def charge(group, kind, mb):
    print(f"{group.name} +{mb} {kind}")
    level = group
    while level:                                   # the group itself, then every parent
        over = level.used() + mb - level.limit
        for g in level.tree():                     # cache can be read again: free it first
            freed = max(0, min(over, g.cache))
            if freed:
                g.cache -= freed
                over -= freed
                print(f"  {level.name} is full: freed {freed} cache of {g.name}")
        if over > 0:
            victim = max(level.tree(), key=lambda g: g.anon)
            print(f"  {level.name} is full: killed {victim.name} ({victim.anon})")
            victim.anon, up = 0, victim
            while up:                              # like memory.events: parents count it too
                up.kills += 1
                up = up.parent
            if victim is group:
                return                             # the process that asked is dead
        level = level.parent
    setattr(group, kind, getattr(group, kind) + mb)

shop = Group("shop", 600)
app = Group("app", 500, shop)
sidecar = Group("sidecar", 300, shop)
charge(app, "anon", 400)
charge(sidecar, "cache", 100)
charge(sidecar, "anon", 150)
charge(sidecar, "anon", 100)
charge(sidecar, "anon", 100)
for g in shop.tree():
    print(f"{g.name}: used {g.used()} of {g.limit}, oom_kill {g.kills}")
```

```java
import java.util.*;

public class Main {
    static class Group {
        final String name; final int limit; final Group parent;
        final List<Group> children = new ArrayList<>();
        int anon, cache, kills;
        Group(String name, int limit, Group parent) {
            this.name = name; this.limit = limit; this.parent = parent;
            if (parent != null) parent.children.add(this);
        }
        List<Group> tree() {
            var all = new ArrayList<>(List.of(this));
            for (Group c : children) all.addAll(c.tree());
            return all;
        }
        int used() { return tree().stream().mapToInt(g -> g.anon + g.cache).sum(); }
    }

    static void charge(Group group, String kind, int mb) {
        System.out.println(group.name + " +" + mb + " " + kind);
        for (Group level = group; level != null; level = level.parent) { // itself, then parents
            int over = level.used() + mb - level.limit;
            for (Group g : level.tree()) {          // cache can be read again: free it first
                int freed = Math.max(0, Math.min(over, g.cache));
                if (freed == 0) continue;
                g.cache -= freed;
                over -= freed;
                System.out.printf("  %s is full: freed %d cache of %s%n",
                        level.name, freed, g.name);
            }
            if (over > 0) {
                Group victim = level.tree().getFirst();
                for (Group g : level.tree()) if (g.anon > victim.anon) victim = g;
                System.out.printf("  %s is full: killed %s (%d)%n",
                        level.name, victim.name, victim.anon);
                victim.anon = 0;
                for (Group g = victim; g != null; g = g.parent) g.kills++; // parents count too
                if (victim == group) return;        // the process that asked is dead
            }
        }
        if (kind.equals("anon")) group.anon += mb; else group.cache += mb;
    }

    public static void main(String[] args) {
        var shop = new Group("shop", 600, null);
        var app = new Group("app", 500, shop);
        var sidecar = new Group("sidecar", 300, shop);
        charge(app, "anon", 400);
        charge(sidecar, "cache", 100);
        charge(sidecar, "anon", 150);
        charge(sidecar, "anon", 100);
        charge(sidecar, "anon", 100);
        for (Group g : shop.tree())
            System.out.printf("%s: used %d of %d, oom_kill %d%n",
                    g.name, g.used(), g.limit, g.kills);
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <string>
#include <vector>

struct Group {
    std::string name;
    int limit;
    Group* parent;
    int anon = 0, cache = 0, kills = 0;
    std::vector<Group*> children{};

    Group(std::string n, int l, Group* p) : name(std::move(n)), limit(l), parent(p) {
        if (p) p->children.push_back(this);
    }
    std::vector<Group*> tree() {
        std::vector<Group*> all{this};
        for (auto* c : children) for (auto* g : c->tree()) all.push_back(g);
        return all;
    }
    int used() {
        int sum = 0;
        for (auto* g : tree()) sum += g->anon + g->cache;
        return sum;
    }
};

void charge(Group& group, const std::string& kind, int mb) {
    std::cout << group.name << " +" << mb << " " << kind << "\n";
    for (Group* level = &group; level; level = level->parent) {   // itself, then every parent
        int over = level->used() + mb - level->limit;
        auto all = level->tree();
        for (auto* g : all) {                       // cache can be read again: free it first
            int freed = std::max(0, std::min(over, g->cache));
            if (freed == 0) continue;
            g->cache -= freed;
            over -= freed;
            std::cout << "  " << level->name << " is full: freed " << freed
                      << " cache of " << g->name << "\n";
        }
        if (over > 0) {
            auto* victim = *std::max_element(all.begin(), all.end(),
                [](auto* a, auto* b) { return a->anon < b->anon; });
            std::cout << "  " << level->name << " is full: killed " << victim->name
                      << " (" << victim->anon << ")\n";
            victim->anon = 0;
            for (Group* g = victim; g; g = g->parent) g->kills++;   // parents count it too
            if (victim == &group) return;           // the process that asked is dead
        }
    }
    (kind == "anon" ? group.anon : group.cache) += mb;
}

int main() {
    Group shop("shop", 600, nullptr), app("app", 500, &shop), sidecar("sidecar", 300, &shop);
    charge(app, "anon", 400);
    charge(sidecar, "cache", 100);
    charge(sidecar, "anon", 150);
    charge(sidecar, "anon", 100);
    charge(sidecar, "anon", 100);
    for (auto* g : shop.tree())
        std::cout << g->name << ": used " << g->used() << " of " << g->limit
                  << ", oom_kill " << g->kills << "\n";
}
```

```go
package main

import "fmt"

type Group struct {
	name               string
	limit              int
	parent             *Group
	children           []*Group
	anon, cache, kills int
}

func newGroup(name string, limit int, parent *Group) *Group {
	g := &Group{name: name, limit: limit, parent: parent}
	if parent != nil {
		parent.children = append(parent.children, g)
	}
	return g
}

func (g *Group) tree() []*Group {
	all := []*Group{g}
	for _, c := range g.children {
		all = append(all, c.tree()...)
	}
	return all
}

func (g *Group) used() (sum int) {
	for _, x := range g.tree() {
		sum += x.anon + x.cache
	}
	return
}

func charge(group *Group, kind string, mb int) {
	fmt.Printf("%s +%d %s\n", group.name, mb, kind)
	for level := group; level != nil; level = level.parent { // itself, then every parent
		over := level.used() + mb - level.limit
		victim := level
		for _, g := range level.tree() { // cache can be read again: free it first
			if freed := max(0, min(over, g.cache)); freed > 0 {
				g.cache -= freed
				over -= freed
				fmt.Printf("  %s is full: freed %d cache of %s\n", level.name, freed, g.name)
			}
			if g.anon > victim.anon {
				victim = g
			}
		}
		if over > 0 {
			fmt.Printf("  %s is full: killed %s (%d)\n", level.name, victim.name, victim.anon)
			victim.anon = 0
			for g := victim; g != nil; g = g.parent {
				g.kills++ // like memory.events: every parent counts it too
			}
			if victim == group {
				return // the process that asked is dead
			}
		}
	}
	if kind == "anon" {
		group.anon += mb
	} else {
		group.cache += mb
	}
}

func main() {
	shop := newGroup("shop", 600, nil)
	app := newGroup("app", 500, shop)
	sidecar := newGroup("sidecar", 300, shop)
	charge(app, "anon", 400)
	charge(sidecar, "cache", 100)
	charge(sidecar, "anon", 150)
	charge(sidecar, "anon", 100)
	charge(sidecar, "anon", 100)
	for _, g := range shop.tree() {
		fmt.Printf("%s: used %d of %d, oom_kill %d\n", g.name, g.used(), g.limit, g.kills)
	}
}
```

```js
class Group {
  constructor(name, limit, parent = null) {
    Object.assign(this, { name, limit, parent, children: [], anon: 0, cache: 0, kills: 0 });
    parent?.children.push(this);
  }
  tree() { return [this, ...this.children.flatMap(c => c.tree())]; }
  used() { return this.tree().reduce((sum, g) => sum + g.anon + g.cache, 0); }
}

function charge(group, kind, mb) {
  console.log(`${group.name} +${mb} ${kind}`);
  for (let level = group; level; level = level.parent) { // the group itself, then every parent
    let over = level.used() + mb - level.limit;
    for (const g of level.tree()) { // cache can be read again: free it first
      const freed = Math.max(0, Math.min(over, g.cache));
      if (!freed) continue;
      g.cache -= freed;
      over -= freed;
      console.log(`  ${level.name} is full: freed ${freed} cache of ${g.name}`);
    }
    if (over > 0) {
      const victim = level.tree().reduce((a, b) => (b.anon > a.anon ? b : a));
      console.log(`  ${level.name} is full: killed ${victim.name} (${victim.anon})`);
      victim.anon = 0;
      for (let g = victim; g; g = g.parent) g.kills++; // parents count it too
      if (victim === group) return; // the process that asked is dead
    }
  }
  group[kind] += mb;
}

const shop = new Group('shop', 600);
const app = new Group('app', 500, shop);
const sidecar = new Group('sidecar', 300, shop);
charge(app, 'anon', 400);
charge(sidecar, 'cache', 100);
charge(sidecar, 'anon', 150);
charge(sidecar, 'anon', 100);
charge(sidecar, 'anon', 100);
for (const g of shop.tree()) {
  console.log(`${g.name}: used ${g.used()} of ${g.limit}, oom_kill ${g.kills}`);
}
```

```output
app +400 anon
sidecar +100 cache
sidecar +150 anon
  shop is full: freed 50 cache of sidecar
sidecar +100 anon
  shop is full: freed 50 cache of sidecar
  shop is full: killed app (400)
sidecar +100 anon
  sidecar is full: killed sidecar (250)
shop: used 0 of 600, oom_kill 2
app: used 0 of 500, oom_kill 1
sidecar: used 0 of 300, oom_kill 1
```

Look at the first kill. `app` stood still at 400 of 500, and the sidecar grew. But the wall that was hit belongs to `shop`, so everybody below `shop` is a candidate. The second kill happens at the sidecar's own limit and cannot touch anybody else. `shop` reports 2 kills, because the real `memory.events` also adds up all groups below. The file `memory.events.local` counts only the group itself.

**What differs between the languages.** The limit is the same for all, but the runtimes know different things about it. The JVM reads `memory.max` at the start and takes 25% of it as the largest heap by default. Go adapts its number of running threads to `cpu.max` since version 1.25, but it does not read the memory limit. There you set `GOMEMLIMIT`. Node chooses its default heap size from the cgroup limit (version 2 since Node 20.3). Python and C++ read nothing. `os.cpu_count()` and `std::thread::hardware_concurrency()` can report all CPUs of the host.

## What goes wrong
- **Exit code 137 without a log line.** The code only says SIGKILL. Often the group reached `memory.max`. Confirm it with `oom_kill` in `memory.events`.
- **The dashboard shows 98% memory, but nothing is wrong.** `memory.current` contains the [[page-cache]]. Compare `anon` and `file` in `memory.stat` before you raise the limit.
- **A file in `/dev/shm` kills the container.** It looks like a file, but it is memory without a disk behind it. It counts and cannot be dropped.
- **`mkdir` works, but the limit files are missing.** The parent has not passed the controller on. Write `+memory` into its `cgroup.subtree_control`.
- **"Device or resource busy" at that step.** A group that holds processes cannot pass memory control to children. Move the processes into a child group first.

| Choose | When |
|---|---|
| `cpu.weight` | Your own services share a machine, and idle CPU should be used |
| `cpu.max` | A customer pays for a fixed size, or results must be repeatable |
| `memory.max` | Always. Memory cannot be taken back by waiting |

## One level deeper
**The first toucher pays.** A page is charged to the group that caused it to be loaded, and it stays there until it is freed. If two containers read the same file, only the first one is charged for the cache. If you move a process into another group, its old memory does **not** move with it. So put a process into its group before it starts to work. Container runtimes do this before `execve`.

**Counting is cheap because it is not exact.** One shared counter for each page would be slow on many CPUs. The kernel charges in batches and keeps a small reserve on each CPU. For this reason `memory.current` can be a little higher than the sum of the pages.

**Version 1 had one tree per controller.** A process could be in one group for memory and in another for disk. So the kernel could not connect a delayed disk write with the group that had changed the page. Version 2 has a single tree, and this is what makes `io.max` work for normal, buffered writes.

**Pressure is better than usage.** `memory.pressure` shows for how much of the time tasks waited for memory. 95% usage with no pressure is a healthy cache. 80% with pressure is a problem.

## Check yourself
? Why is `ulimit` not enough to limit a service?
! Its memory limits apply to a single process. A service can start many processes, and nobody adds them up. A cgroup counts all of them together, and children stay in the group.

? Group A has `cpu.weight` 100 and group B has 300. How much CPU time does A get?
! It depends on B. If both are busy, A gets a quarter. If B is idle, A can use everything. A weight is only a rule for sharing, not a limit.

? A container was OOM-killed, but it never reached its own limit. How is that possible?
! A group above it reached its limit, or the whole machine was out of memory. Then the kernel chooses among all processes below that point. Go up the tree and read `oom` in `memory.events.local`: it grows in the group whose limit was hit. The kernel log names that group (`oom_memcg=`), and its `constraint=` field tells whether a group or the whole machine was full.

? You move a running process with 2 GB of memory into a group with a limit of 1 GB. What happens?
! At first nothing. In version 2 the 2 GB stay charged to the old group. Only new pages count in the new one. This is why a limit should be set before the program starts.
