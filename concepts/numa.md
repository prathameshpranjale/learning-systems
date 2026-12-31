short: Two CPUs of a server are not always equal. Hyper-threads share one core, and with NUMA each part of the memory is near to some cores and far from others. Both decide what a "64 CPU" machine can really do.
lessons: cpu-memory/12, cpu-memory/17
---
## In plain words
A company has two offices, each with its own archive. Everybody may use both archives. The one in your own building is a short walk. For the other you need a taxi. If all files are in building A, the people from B travel all day, and there is a queue at A.

That is **NUMA**, non-uniform memory access: every core can reach all memory, but some of it is nearer. A group of cores with its own memory is a **node**.

**Hyper-threading** is about one desk. Two people share it and take turns with the pen. They finish more than one person, but not twice as much.

## Why it exists
**NUMA.** Imagine 128 cores that share one memory controller, the circuit that talks to the memory chips. All cores would wait in one line. So each processor chip got its own controller and its own memory, and a fast link connects the chips. The total bandwidth grows with each chip. The price is that distance now matters.

**Hyper-threads.** A core that waits for main memory loses about 300 cycles (see [[memory-hierarchy]]). Its arithmetic circuits have nothing to do in this time. A second program could use them. The general name is **SMT**, simultaneous multithreading. Hyper-Threading is the name that Intel uses.

In both cases the operating system shows a flat list of CPUs. Programs run correctly without knowing more. They are only slower.

## How it works
```graph
node Cores of node 0 0 0
node Cores of node 1 2 0
node Memory 0 0 1 store
node Memory 1 2 1 store
Cores of node 0 -> Memory 0: about 100 ns
Cores of node 1 -> Memory 1: about 100 ns
Cores of node 0 -> Cores of node 1: link, 50 to 100 ns more
```

### Where does a page of memory go?
`malloc` returns addresses, but no real memory yet. The kernel chooses the place at the first access, one page at a time (usually 4 KB). The normal rule on Linux is **first touch**: the page comes from the node of the CPU that writes to it first.

So the thread that fills an array with zeros decides where the array lives. The threads that work with it later have no vote.

There are other policies:

- **Interleave**: page 0 on node 0, page 1 on node 1, and so on. Nobody is very near, but no controller gets all the traffic.
- **Bind**: use only the memory of certain nodes.
- **Automatic balancing**: the kernel watches which node uses a page and moves the page there. This costs some page faults.

### What two hyper-threads share
| Own copy for each thread | Shared by both |
|---|---|
| Registers, program counter | L1 and L2 cache |
| State of the program | Arithmetic circuits, load and store units |

If thread A waits for memory, B uses the circuits. If both only calculate, they fight for the same circuits, and the gain is small.

## Worked example
**Memory.** A server has two nodes. Each memory controller delivers 200 GB per second. A job reads 400 GB with threads on both nodes.

| Placement | Traffic at controller 0 | Traffic at controller 1 | Time at least |
|---|---|---|---|
| One thread filled the array | 400 GB | 0 | 400 / 200 = 2 s |
| Interleave | 200 GB | 200 GB | 200 / 200 = 1 s |
| Each thread filled its own part | 200 GB | 200 GB | 200 / 200 = 1 s |

In the first row, half of the machine's bandwidth is never used. In the second row the bandwidth is fine, but half of the traffic must still cross the link. The third row has neither problem.

**Hyper-threads.** One thread alone on a core handles 3,000 requests per second. Two threads on the same core handle 1,950 each, so 3,900 together: 30% more. A server has 16 such cores, and Linux shows 32 CPUs.

- 16 busy threads, one per core: 48,000 requests per second. The dashboard shows **50%** CPU.
- All 32 threads busy: 16 × 3,900 = 62,400.
- So at "50%", the machine already gives 48,000 / 62,400 = **77%** of its maximum.

## In code
Normal code cannot see nodes, so this is a simulation. There are two nodes with four workers each, and 64 pages. Worker `w` reads pages `8w` to `8w + 7`. A local read costs 100 ns, a remote one 160 ns. The four runs differ only in who touched the pages first, and where the workers run later.

```python
WORKERS, PER_WORKER, LOCAL, REMOTE = 8, 8, 100, 160
PAGES = WORKERS * PER_WORKER

def node_of(worker):
    return worker // 4                      # workers 0 to 3 on node 0, 4 to 7 on node 1

def run(name, home, moved=False):
    """home[p] is the node that holds page p"""
    local, traffic = 0, [0, 0]
    for worker in range(WORKERS):
        node = 1 - node_of(worker) if moved else node_of(worker)   # the scheduler swapped them
        for page in range(worker * PER_WORKER, (worker + 1) * PER_WORKER):
            traffic[home[page]] += 1        # the controller of the home node does the work
            local += home[page] == node
    remote = PAGES - local
    average = (local * LOCAL + remote * REMOTE) // PAGES
    print(f"{name}: local {local}, remote {remote}, traffic {traffic[0]}/{traffic[1]}, "
          f"average {average} ns")

own_part = [node_of(page // PER_WORKER) for page in range(PAGES)]
run("main thread fills all", [0] * PAGES)
run("each worker fills its part", own_part)
run("interleave", [page % 2 for page in range(PAGES)])
run("own part, then moved", own_part, moved=True)
```

```java
import java.util.function.IntUnaryOperator;

public class Main {
    static final int WORKERS = 8, PER_WORKER = 8, PAGES = WORKERS * PER_WORKER;
    static final int LOCAL = 100, REMOTE = 160;

    static int nodeOf(int worker) { return worker / 4; }    // 0 to 3 on node 0, 4 to 7 on node 1

    // home gives the node that holds a page
    static void run(String name, IntUnaryOperator home, boolean moved) {
        int local = 0;
        int[] traffic = new int[2];
        for (int worker = 0; worker < WORKERS; worker++) {
            int node = moved ? 1 - nodeOf(worker) : nodeOf(worker);  // the scheduler swapped them
            for (int i = 0; i < PER_WORKER; i++) {
                int at = home.applyAsInt(worker * PER_WORKER + i);
                traffic[at]++;              // the controller of the home node does the work
                if (at == node) local++;
            }
        }
        int remote = PAGES - local;
        System.out.printf("%s: local %d, remote %d, traffic %d/%d, average %d ns%n", name, local,
            remote, traffic[0], traffic[1], (local * LOCAL + remote * REMOTE) / PAGES);
    }

    public static void main(String[] args) {
        IntUnaryOperator ownPart = page -> nodeOf(page / PER_WORKER);
        run("main thread fills all", page -> 0, false);
        run("each worker fills its part", ownPart, false);
        run("interleave", page -> page % 2, false);
        run("own part, then moved", ownPart, true);
    }
}
```

```cpp
#include <functional>
#include <iostream>
#include <string>

constexpr int workers = 8, per_worker = 8, pages = workers * per_worker;
constexpr int local_ns = 100, remote_ns = 160;

int node_of(int worker) { return worker / 4; }      // 0 to 3 on node 0, 4 to 7 on node 1

// home gives the node that holds a page
void run(const std::string& name, const std::function<int(int)>& home, bool moved = false) {
    int local = 0, traffic[2] = {0, 0};
    for (int worker = 0; worker < workers; worker++) {
        int node = moved ? 1 - node_of(worker) : node_of(worker);   // the scheduler swapped them
        for (int i = 0; i < per_worker; i++) {
            int at = home(worker * per_worker + i);
            traffic[at]++;                  // the controller of the home node does the work
            if (at == node) local++;
        }
    }
    int remote = pages - local;
    std::cout << name << ": local " << local << ", remote " << remote << ", traffic "
              << traffic[0] << "/" << traffic[1] << ", average "
              << (local * local_ns + remote * remote_ns) / pages << " ns\n";
}

int main() {
    auto own_part = [](int page) { return node_of(page / per_worker); };
    run("main thread fills all", [](int) { return 0; });
    run("each worker fills its part", own_part);
    run("interleave", [](int page) { return page % 2; });
    run("own part, then moved", own_part, true);
}
```

```go
package main

import "fmt"

const (
	workers, perWorker = 8, 8
	pages              = workers * perWorker
	localNs, remoteNs  = 100, 160
)

func nodeOf(worker int) int { return worker / 4 } // 0 to 3 on node 0, 4 to 7 on node 1

// home gives the node that holds a page
func run(name string, home func(page int) int, moved bool) {
	local, traffic := 0, [2]int{}
	for worker := range workers {
		node := nodeOf(worker)
		if moved { // the scheduler swapped the two groups
			node = 1 - node
		}
		for i := range perWorker {
			at := home(worker*perWorker + i)
			traffic[at]++ // the controller of the home node does the work
			if at == node {
				local++
			}
		}
	}
	remote := pages - local
	fmt.Printf("%s: local %d, remote %d, traffic %d/%d, average %d ns\n", name, local, remote,
		traffic[0], traffic[1], (local*localNs+remote*remoteNs)/pages)
}

func main() {
	ownPart := func(page int) int { return nodeOf(page / perWorker) }
	run("main thread fills all", func(int) int { return 0 }, false)
	run("each worker fills its part", ownPart, false)
	run("interleave", func(page int) int { return page % 2 }, false)
	run("own part, then moved", ownPart, true)
}
```

```js
const WORKERS = 8, PER_WORKER = 8, PAGES = WORKERS * PER_WORKER;
const LOCAL = 100, REMOTE = 160;

const nodeOf = worker => Math.floor(worker / 4);    // 0 to 3 on node 0, 4 to 7 on node 1

// home gives the node that holds a page
function run(name, home, moved = false) {
  let local = 0;
  const traffic = [0, 0];
  for (let worker = 0; worker < WORKERS; worker++) {
    const node = moved ? 1 - nodeOf(worker) : nodeOf(worker);   // the scheduler swapped them
    for (let i = 0; i < PER_WORKER; i++) {
      const at = home(worker * PER_WORKER + i);
      traffic[at]++;                        // the controller of the home node does the work
      if (at === node) local++;
    }
  }
  const remote = PAGES - local;
  const average = (local * LOCAL + remote * REMOTE) / PAGES;
  console.log(`${name}: local ${local}, remote ${remote}, traffic ${traffic.join('/')}, ` +
    `average ${average} ns`);
}

const ownPart = page => nodeOf(Math.floor(page / PER_WORKER));
run('main thread fills all', () => 0);
run('each worker fills its part', ownPart);
run('interleave', page => page % 2);
run('own part, then moved', ownPart, true);
```

```output
main thread fills all: local 32, remote 32, traffic 64/0, average 130 ns
each worker fills its part: local 64, remote 0, traffic 32/32, average 100 ns
interleave: local 32, remote 32, traffic 32/32, average 130 ns
own part, then moved: local 0, remote 64, traffic 32/32, average 160 ns
```

**What differs between the languages.** On a real server, C++ has the most control: each thread initialises its own part, and `libnuma` can place memory directly. In Java, `-XX:+UseNUMA` tells the collector to place new objects near the thread that creates them. Go, Python and Node.js offer no switch for placement. There, start one process per node and bind it from outside.

Lines 1 and 3 of the output have the same average, but line 1 sends all traffic to one controller. Line 4 shows that good placement is lost if the threads do not stay on their node.

## What goes wrong
- **One thread initialises, many threads work.** All pages land on one node. Let each worker fill its own part, or use `numactl --interleave=all`.
- **A big database on a two-node server swaps, although memory is free.** One node is full, the other is not. MySQL users called this "swap insanity". Interleave the large shared pool (`innodb_numa_interleave` in MySQL, on by default since 8.4 where the system supports it).
- **The CPU looks half empty, but latency rises.** At 50% with SMT, each core may already have one busy thread. Test the real maximum with load.
- **Two instance types with 8 vCPUs are not equal.** On most Intel types in the cloud, a vCPU is one hyper-thread, so 8 vCPUs are 4 cores. On AWS Graviton, a vCPU is a full core. Compare the price per request.

| Choose | When |
|---|---|
| Local, by first touch | The data splits cleanly between threads |
| Interleave | One big pool that all threads use |
| One process per node, bound | Several independent instances, or a runtime without control |
| Do nothing | The machine has one node, as most small cloud instances do |

## One level deeper
**Look at your machine.** `lscpu` shows threads per core and the number of nodes. `numactl --hardware` shows the memory of each node and a table of distances. There, 10 means local. A value such as 21 is a relative number from the firmware, not nanoseconds. `numastat -p PID` shows on which nodes the memory of a process lies.

**One chip can have several nodes.** AMD EPYC servers have a firmware setting that divides one processor into 1, 2 or 4 nodes. Some Intel server chips offer something similar. So "one socket" does not prove "one node".

**The kernel balances two goals.** The [[cpu-scheduler]] wants to keep all cores busy, so it may move a thread to the other node. Its memory stays behind, as in line 4 of the output. In Kubernetes, the Topology Manager with the policy `single-numa-node` accepts a pod only if its CPUs and devices fit on one node. For the CPUs, this needs the static CPU manager, which reserves whole CPUs for containers of *Guaranteed* pods that ask for a whole number.

**SMT is also a security question.** Two hyper-threads share caches, so one can observe the other through timing. See [[speculative-execution]]. OpenBSD switched SMT off by default in 2018. Cloud providers usually avoid putting two customers on one core.

**Locks suffer from distance.** The [[cache-line]] of a hot lock travels between the chips at each change of owner.

The very good answer separates two effects. Remote access costs *latency*, perhaps 1.5 to 2 times. One overloaded controller costs *bandwidth*, and that can hurt more. Interleaving repairs only the second.

## Check yourself
? What is the difference between two cores and two hyper-threads?
! Two cores have their own arithmetic circuits and their own L1 caches. Two hyper-threads share them. The second thread often adds something like 15 to 30% throughput, not 100%.

? What does "first touch" mean?
! The kernel gives a page real memory when somebody writes to it for the first time, and takes it from the node of that CPU. The call to `malloc` decides nothing.

? A program runs with 32 threads on one node in 10 seconds. With 64 threads on two nodes it needs 11. What do you check first?
! Where the memory lies, with `numastat -p`. If all of it is on node 0, the new threads read from far away and all share one controller. Initialise in the workers or interleave, and measure again.

? The average CPU use is 55%, and the team wants to double the traffic on the same machine. SMT is on. What do you say?
! It will not work. At about 50%, each core may already have one thread. The second half of the "CPUs" gives only a small part of the first half. Measure the maximum with a load test.
