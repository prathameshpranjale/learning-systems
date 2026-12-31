short: A namespace gives a group of processes its own copy of one kernel list, such as process numbers, mounts or network ports. It is how a container sees a small private machine although all containers share one kernel.
lessons: containers/2, containers/3, linux/10, containers/12
---
## In plain words
An office building has three companies in it. Each company has its own phone system, and in each one the number 1 calls the boss. Nobody is confused, because a call to 1 stays inside the company. The building manager knows every phone by a second number.

A **Linux namespace** is such a private phone list. It wraps one kind of global resource of the kernel, and the processes inside see only their own copy of it. Two processes can both have the number 1, and two programs can both listen on port 80.

A namespace decides what a process can **see and name**. It does not decide how much it may use. That is the job of a [[cgroup]].

## Why it exists
Classic Unix has one list of everything: one table of processes, one file tree, one set of ports. Two applications on one machine disturb each other. Both want port 80. Both want their own `/etc/app.conf`. Every user can list every [[process]] of all others.

The older answer was a virtual machine for each application. It separates well, but each one boots its own kernel and keeps its own memory for it.

`chroot` was an earlier, smaller step. It gives a process another root folder. Processes and ports stay shared, and a process with root rights can escape from it.

Namespaces do the separation inside one kernel. The price is that the kernel itself stays shared.

## How it works
The kernel keeps a small set of pointers for each process, one for each kind of namespace. When a process asks for "port 80" or "process 1", the kernel follows the pointer of **the caller** and looks in that list.

```graph
node web A 0 0
node web B 0 2
node Network list A 2 0 store
node Mount list A 2 1 store
node Network list B 2 2 store
node Kernel code 4 1
web A -> Network list A: port 80
web A -> Mount list A: /etc/app.conf
web B -> Network list B: port 80
Network list A --> Kernel code: same code
Network list B --> Kernel code: same code
```

There are eight kinds: mount, PID, network, user, UTS (the host name), IPC (shared memory and message queues), cgroup and time.

### Three system calls
1. `clone` with a flag such as `CLONE_NEWPID` starts a child in a new namespace.
2. `unshare` gives the calling process a new one. The PID kind is special: only the **children** made later are inside. The time kind works the same way.
3. `setns` joins one that exists. `docker exec` works like this.

### PID namespaces form a tree
A new PID namespace is a child of the one it was made in. A process inside gets one number **in every level**, from its own up to the host. So a parent namespace sees all processes below it. The child has no number for anything outside, so it cannot even name such a process, and it cannot send it a signal.

The first process inside is number 1. When it ends, the kernel sends SIGKILL to all others in the namespace. This is why a container stops when its main program stops.

The kernel also protects number 1. From inside, it receives only signals for which it has a handler, so even `kill -9 1` does nothing. From a parent namespace, SIGKILL always works.

### User namespaces translate numbers
A user namespace has a table in `/proc/PID/uid_map`. A line `0 100000 65536` means: the IDs 0 to 65535 inside are 100000 to 165535 outside. Root inside is then an ordinary user on the host.

## Worked example
A CI job runs in a container inside another container. Each level has its own user table:

- outer container: `0 100000 65536`, seen from the host
- inner container: `0 1000 10`, seen from the outer container

Who is user 3 of the inner container?

| Step | Calculation | Result |
|---|---|---|
| Inner to outer | 1000 + (3 - 0) | 1003 |
| Outer to host | 100000 + (1003 - 0) | 101003 |

A file that this job creates belongs to user **101003** on the host disk.

Now user 20 of the inner container. The inner table has only 10 entries, 0 to 9. So 20 has no meaning outside, and the kernel refuses to switch to it. The other direction has a gap too: a file owned by host user 500 is in no table. Inside, it is shown with the owner **65534**, usually named `nobody`.

## In code
This is a simulation of PID namespaces, because Windows has none. A host starts a container, and the container starts one inside itself. Each new process gets a number in every level. The number 3 then means nothing in the inner container, but on the host it is `web`.

```python
class Namespace:
    def __init__(self, name, parent=None):
        self.name, self.parent = name, parent
        self.next, self.table, self.dead = 1, {}, False   # table: number -> process

class Process:
    def __init__(self, name, ns):
        self.name, self.ids = name, []        # ids: (namespace, number), innermost first
        while ns:
            self.ids.append((ns, ns.next))
            ns.table[ns.next] = self
            ns.next += 1
            ns = ns.parent

def spawn(ns, name):
    if ns.dead:
        print(f"fork in {ns.name}: error, PID 1 is gone")
        return
    p = Process(name, ns)
    print(name, "NSpid:", *[n for _, n in reversed(p.ids)])

def ps(ns):
    print(f"{ns.name} sees:", *[f"{n}={p.name}" for n, p in ns.table.items()])

def kill(ns, number):
    p = ns.table.get(number)
    if not p:
        print(f"kill {number} in {ns.name}: no such process")
        return
    print(f"kill {number} in {ns.name}: {p.name} ends")
    home, own = p.ids[0]
    home.dead = home.dead or own == 1
    victims = list(home.table.values()) if own == 1 else [p]   # PID 1 takes all with it
    for v in victims:
        for level, n in v.ids:
            del level.table[n]

host = Namespace("host")
box = Namespace("box", host)
inner = Namespace("inner", box)
for ns, name in [(host, "init"), (host, "runtime"), (box, "web"), (box, "worker"), (inner, "job")]:
    spawn(ns, name)
for ns in (host, box, inner):
    ps(ns)
kill(inner, 3)
kill(host, 3)                            # web, which is PID 1 of box
ps(host)
spawn(box, "shell")
```

```java
import java.util.*;

public class Main {
    static class Namespace {
        final String name; final Namespace parent;
        int next = 1; boolean dead;
        final TreeMap<Integer, Process> table = new TreeMap<>(); // number -> process
        Namespace(String name, Namespace parent) { this.name = name; this.parent = parent; }
    }
    record Id(Namespace ns, int number) {}
    record Process(String name, List<Id> ids) {}   // ids: innermost first

    static void spawn(Namespace ns, String name) {
        if (ns.dead) {
            System.out.println("fork in " + ns.name + ": error, PID 1 is gone");
            return;
        }
        var p = new Process(name, new ArrayList<>());
        for (var n = ns; n != null; n = n.parent) {
            p.ids.add(new Id(n, n.next));
            n.table.put(n.next++, p);
        }
        var line = new StringBuilder(name + " NSpid:");
        for (Id id : p.ids.reversed()) line.append(" ").append(id.number);
        System.out.println(line);
    }

    static void ps(Namespace ns) {
        var line = new StringBuilder(ns.name + " sees:");
        ns.table.forEach((n, p) -> line.append(" " + n + "=" + p.name));
        System.out.println(line);
    }

    static void kill(Namespace ns, int number) {
        Process p = ns.table.get(number);
        String head = "kill " + number + " in " + ns.name + ": ";
        if (p == null) { System.out.println(head + "no such process"); return; }
        System.out.println(head + p.name + " ends");
        Id own = p.ids.getFirst();
        List<Process> victims = List.of(p);
        if (own.number == 1) {                       // PID 1 takes all with it
            own.ns.dead = true;
            victims = List.copyOf(own.ns.table.values());
        }
        for (Process v : victims) for (Id id : v.ids) id.ns.table.remove(id.number);
    }

    public static void main(String[] args) {
        var host = new Namespace("host", null);
        var box = new Namespace("box", host);
        var inner = new Namespace("inner", box);
        spawn(host, "init"); spawn(host, "runtime");
        spawn(box, "web"); spawn(box, "worker"); spawn(inner, "job");
        ps(host); ps(box); ps(inner);
        kill(inner, 3);
        kill(host, 3);                               // web, which is PID 1 of box
        ps(host);
        spawn(box, "shell");
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <memory>
#include <string>
#include <vector>

struct Process;
struct Namespace {
    std::string name;
    Namespace* parent = nullptr;
    int next = 1;
    bool dead = false;
    std::map<int, std::shared_ptr<Process>> table{};   // number -> process
};
struct Id { Namespace* ns; int number; };
struct Process { std::string name; std::vector<Id> ids; };   // ids: innermost first

void spawn(Namespace& ns, const std::string& name) {
    if (ns.dead) {
        std::cout << "fork in " << ns.name << ": error, PID 1 is gone\n";
        return;
    }
    auto p = std::make_shared<Process>(Process{name, {}});
    for (auto* n = &ns; n; n = n->parent) {
        p->ids.push_back({n, n->next});
        n->table[n->next++] = p;
    }
    std::cout << name << " NSpid:";
    for (auto it = p->ids.rbegin(); it != p->ids.rend(); ++it) std::cout << " " << it->number;
    std::cout << "\n";
}

void ps(const Namespace& ns) {
    std::cout << ns.name << " sees:";
    for (auto& [n, p] : ns.table) std::cout << " " << n << "=" << p->name;
    std::cout << "\n";
}

void kill(Namespace& ns, int number) {
    std::cout << "kill " << number << " in " << ns.name << ": ";
    auto it = ns.table.find(number);
    if (it == ns.table.end()) { std::cout << "no such process\n"; return; }
    auto p = it->second;
    std::cout << p->name << " ends\n";
    Id own = p->ids.front();
    std::vector<std::shared_ptr<Process>> victims{p};
    if (own.number == 1) {                           // PID 1 takes all with it
        own.ns->dead = true;
        victims.clear();
        for (auto& [n, v] : own.ns->table) victims.push_back(v);
    }
    for (auto& v : victims) for (auto& id : v->ids) id.ns->table.erase(id.number);
}

int main() {
    Namespace host{"host"}, box{"box", &host}, inner{"inner", &box};
    spawn(host, "init"); spawn(host, "runtime");
    spawn(box, "web"); spawn(box, "worker"); spawn(inner, "job");
    ps(host); ps(box); ps(inner);
    kill(inner, 3);
    kill(host, 3);                                   // web, which is PID 1 of box
    ps(host);
    spawn(box, "shell");
}
```

```go
package main

import "fmt"

type Namespace struct {
	name   string
	parent *Namespace
	next   int
	dead   bool
	table  map[int]*Process // number -> process
}
type ID struct {
	ns     *Namespace
	number int
}
type Process struct {
	name string
	ids  []ID // innermost first
}

func newNS(name string, parent *Namespace) *Namespace {
	return &Namespace{name: name, parent: parent, next: 1, table: map[int]*Process{}}
}

func spawn(ns *Namespace, name string) {
	if ns.dead {
		fmt.Printf("fork in %s: error, PID 1 is gone\n", ns.name)
		return
	}
	p := &Process{name: name}
	for n := ns; n != nil; n = n.parent {
		p.ids = append(p.ids, ID{n, n.next})
		n.table[n.next] = p
		n.next++
	}
	fmt.Print(name, " NSpid:")
	for i := len(p.ids) - 1; i >= 0; i-- {
		fmt.Print(" ", p.ids[i].number)
	}
	fmt.Println()
}

func ps(ns *Namespace) {
	fmt.Print(ns.name, " sees:")
	for n := 1; n < ns.next; n++ { // a Go map has no order, so count up
		if p := ns.table[n]; p != nil {
			fmt.Printf(" %d=%s", n, p.name)
		}
	}
	fmt.Println()
}

func kill(ns *Namespace, number int) {
	p := ns.table[number]
	if p == nil {
		fmt.Printf("kill %d in %s: no such process\n", number, ns.name)
		return
	}
	fmt.Printf("kill %d in %s: %s ends\n", number, ns.name, p.name)
	own, victims := p.ids[0], []*Process{p}
	if own.number == 1 { // PID 1 takes all with it
		own.ns.dead, victims = true, nil
		for _, v := range own.ns.table {
			victims = append(victims, v)
		}
	}
	for _, v := range victims {
		for _, id := range v.ids {
			delete(id.ns.table, id.number)
		}
	}
}

func main() {
	host := newNS("host", nil)
	box := newNS("box", host)
	inner := newNS("inner", box)
	spawn(host, "init")
	spawn(host, "runtime")
	spawn(box, "web")
	spawn(box, "worker")
	spawn(inner, "job")
	ps(host)
	ps(box)
	ps(inner)
	kill(inner, 3)
	kill(host, 3) // web, which is PID 1 of box
	ps(host)
	spawn(box, "shell")
}
```

```js
class Namespace {
  constructor(name, parent = null) {
    Object.assign(this, { name, parent, next: 1, dead: false });
    this.table = new Map(); // number -> process
  }
}

function spawn(ns, name) {
  if (ns.dead) return console.log(`fork in ${ns.name}: error, PID 1 is gone`);
  const p = { name, ids: [] }; // ids: innermost first
  for (let n = ns; n; n = n.parent) {
    p.ids.push({ ns: n, number: n.next });
    n.table.set(n.next++, p);
  }
  console.log(name, 'NSpid:', ...p.ids.map(id => id.number).reverse());
}

function ps(ns) {
  console.log(`${ns.name} sees:`, ...[...ns.table].map(([n, p]) => `${n}=${p.name}`));
}

function kill(ns, number) {
  const p = ns.table.get(number);
  if (!p) return console.log(`kill ${number} in ${ns.name}: no such process`);
  console.log(`kill ${number} in ${ns.name}: ${p.name} ends`);
  const own = p.ids[0];
  let victims = [p];
  if (own.number === 1) { // PID 1 takes all with it
    own.ns.dead = true;
    victims = [...own.ns.table.values()];
  }
  for (const v of victims) for (const id of v.ids) id.ns.table.delete(id.number);
}

const host = new Namespace('host');
const box = new Namespace('box', host);
const inner = new Namespace('inner', box);
spawn(host, 'init'); spawn(host, 'runtime');
spawn(box, 'web'); spawn(box, 'worker'); spawn(inner, 'job');
[host, box, inner].forEach(ps);
kill(inner, 3);
kill(host, 3); // web, which is PID 1 of box
ps(host);
spawn(box, 'shell');
```

```output
init NSpid: 1
runtime NSpid: 2
web NSpid: 3 1
worker NSpid: 4 2
job NSpid: 5 3 1
host sees: 1=init 2=runtime 3=web 4=worker 5=job
box sees: 1=web 2=worker 3=job
inner sees: 1=job
kill 3 in inner: no such process
kill 3 in host: web ends
host sees: 1=init 2=runtime
fork in box: error, PID 1 is gone
```

**What differs between the languages.** On real Linux, C and C++ call `unshare` directly. Python has `os.unshare` and `os.setns` since 3.12. Go sets `Cloneflags` in `syscall.SysProcAttr`, so that a new process starts inside. Most namespaces belong to a **thread**. So in Go you must call `runtime.LockOSThread` before `setns`, or the next line may run on a thread that is still in the old namespace. Java and Node have no such call in the standard library and usually start `nsenter`.

## What goes wrong
- **`ps` in a new PID namespace still shows the whole host.** `ps` reads `/proc`, and the old mount of `/proc` belongs to the old namespace. Mount a new one: `unshare --pid --fork --mount-proc`.
- **You think that root in a container is harmless.** Docker does not create a user namespace by default, so user 0 inside is user 0 on the host. Run as another user, or use rootless mode or `userns-remap`.
- **Every file in a mounted folder belongs to `nobody`.** The owner is not in the user table. Change the owner to a mapped number, or change the mapping.
- **A disk is "busy" although the host has unmounted it.** Another mount namespace still has the mount. Search with `grep -l /mnt/data /proc/*/mountinfo`.
- **`free` shows 64 GB in a container of 512 MB.** No namespace covers the memory total. Read `memory.max` of the cgroup.

| You want to separate | Use |
|---|---|
| Ports, addresses, routes | Network namespace |
| Files | Mount namespace, usually with [[overlayfs]] |
| The power of root | User namespace |
| Memory and CPU use | Not a namespace: a cgroup |
| Code that you do not trust | A virtual machine |

## One level deeper
**Where the pointers are.** In the kernel, a task points to a `struct nsproxy`, which holds most of its namespaces. The PID namespace is different. It is part of the process number itself: `struct pid` holds an array with one number per level. That is why a process can never change its own PID namespace. PID namespaces can be nested 32 levels deep.

**Namespaces have an owner.** For a network, mount, PID or other namespace it is the user namespace in which it was created. When a process wants to add a network interface, the kernel asks: does it have `CAP_NET_ADMIN` **in the user namespace that owns this network namespace**? So an ordinary user can be root over a private network and have no power over the network of the host. Rootless containers are built on this rule.

**Lifetime.** A namespace lives while a process, an open file or a bind mount of `/proc/PID/ns/...` uses it. Kubernetes uses this: a tiny `pause` process holds the network namespace of a pod, so the pod keeps its address when the application restarts.

**A very good answer names the limit.** Namespaces hide things, but all containers call the same kernel. One kernel bug that can be reached through a [[system-call]] can open all walls at once. For this reason containers add seccomp filters and drop capabilities.

## Check yourself
? What is the difference between a namespace and a cgroup?
! A namespace limits what a process can see and name: processes, mounts, ports. A cgroup limits and counts what it uses: memory, CPU time, number of tasks. A container normally uses both.

? A process in a container has PID 1. Which PID does it have on the host?
! Another one, for example 4211. A process has one number in each PID namespace from its own up to the host. The line `NSpid` in `/proc/4211/status` shows all of them, the outermost first.

? Two containers both listen on port 80, and nothing fails. Why?
! A port belongs to a network namespace. Each container has its own list of ports. A conflict appears only when both should be published on the same port of the host.

? A container stops at once, although its start script put the server into the background. Explain it.
! The script was PID 1. When it reached its end, PID 1 ended, and the kernel killed all other processes of the PID namespace, the server too. Start the server in the foreground, best with `exec`, so that it becomes PID 1 itself.
