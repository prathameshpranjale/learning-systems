short: When Linux needs memory and cannot free any, the out-of-memory killer ends one process with SIGKILL so that the rest can go on. It mostly picks the largest process, not the guilty one.
lessons: linux/21, containers/4, linux/24
---
## In plain words
A lifeboat for ten people has eleven people in it and begins to sink. Somebody must go, or all are lost. The captain has no time to ask who came last. He picks the heaviest person, because that helps most.

Linux does the same with memory. **OOM** means "out of memory". The **OOM killer** is a function in the kernel. It runs when a request for memory cannot be met and nothing more can be freed. It gives each process points, mainly for the memory it uses, and sends SIGKILL to the one with the most. The process cannot clean up or write a last log line.

## Why it exists
Linux promises more memory than it has. `malloc` only reserves addresses. RAM is taken later, at the first write to each page, through a [[page-fault]]. This is called **overcommit**.

It is useful. Programs often reserve far more than they touch. After a `fork`, parent and child share their pages until one of them writes. Without overcommit, a process of 6 GB on a machine with 8 GB could not start even a tiny child by `fork`, because the kernel would have to keep another 6 GB ready.

The price comes later. When all promises are used at the same time, there is no RAM left. At that moment, no function call can return an error: the program is only writing to memory that it already "owns". The kernel has three choices: wait forever, stop the whole machine, or end one process. The third does the least damage.

## How it works
### The way to the kill
1. A process touches a new page, and free memory is very low.
2. The kernel tries to free pages: it drops file pages that it can read again, writes changed file pages to disk, and moves program data to [[swap]]. This work is called **reclaim**. **Swapping** is the last part, the movement of pages between RAM and disk.
3. If reclaim makes no progress in up to 16 rounds, the kernel calls the OOM killer.

```flow
Page fault > No free page > Reclaim > No progress > Points for each process > SIGKILL to the highest
```

### The points
The function `oom_badness` counts in pages of 4 kB:

`points = pages in RAM + pages in swap + page tables + oom_score_adj x (total / 1000)`

*Total* is RAM plus swap. **`oom_score_adj`** is a number from -1000 to 1000 that you can set for each process. One unit is worth one thousandth of the total memory. The value -1000 is special: such a process is never chosen. Children inherit the value.

Process number 1 of the host and the threads of the kernel are never chosen either. The first process of a container has number 1 only inside the container, so it can be chosen.

### After the choice
The victim gets SIGKILL, one of the [[signals]] that a program cannot catch. A dying process needs time, and it may even wait for a lock. So a kernel thread named `oom_reaper` takes back its private memory early, without waiting for the exit.

### Two kinds of "out"
A [[cgroup]] can have its own limit, `memory.max`. If a group reaches it, the same steps run, but only processes **inside** the group are candidates. The host may have 50 GB free. This is what happens when a container is "OOMKilled".

## Worked example
A machine has 1,000,000 pages in total (about 4 GB) and no swap. One unit of `oom_score_adj` is therefore worth 1,000 pages. A report job has a leak and grows by the minute. The web server asks for one more page, and nothing is left.

| Process | RAM + page tables | adj | Points |
|---|---|---|---|
| sshd | 1,520 | -1000 | never chosen |
| database | 431,000 | 0 | **431,000** |
| report (leaks) | 380,800 | 0 | 380,800 |
| web | 90,250 | 0 | 90,250 |

The four processes hold about 903,600 pages. The rest belongs to the kernel and to small processes that are not in the table.

The database dies. It did nothing wrong. It was only the largest.

Now you set -500 for the database and +300 for the report:

- database: 431,000 - 500 x 1,000 = **-69,000**
- report: 380,800 + 300 x 1,000 = **680,800**

The report dies, and about 1.5 GB are free again. Only the order changed.

## In code
A simulation of the choice with the numbers of the table. It also prints the value that Linux shows in `/proc/PID/oom_score`. This is the same result pressed into a scale from 0 to 2000. The real kernel reads the counters of live processes and really sends the signal.

```python
TOTAL = 1_000_000                       # pages of RAM and swap together

def badness(rss, swap, tables, adj):
    if adj == -1000:
        return None                     # never a candidate
    return rss + swap + tables + adj * (TOTAL // 1000)

def shown_score(points):                # what /proc/PID/oom_score prints
    return 0 if points is None else (1000 + points * 1000 // TOTAL) * 2 // 3

def choose(title, processes):
    print(title)
    victim, most = None, None
    for name, *memory in processes:
        points = badness(*memory)
        text = "never" if points is None else points
        print(f"  {name}: points {text}, oom_score {shown_score(points)}")
        if points is not None and (most is None or points > most):
            victim, most = name, points
    print("  killed:", victim)

def machine(db_adj, report_adj):        # name, RAM, swap, page tables, oom_score_adj
    return [("sshd", 1_500, 0, 20, -1000), ("database", 430_100, 0, 900, db_adj),
            ("report", 380_000, 0, 800, report_adj), ("web", 90_000, 0, 250, 0)]

choose("default", machine(0, 0))
choose("with oom_score_adj", machine(-500, 300))
```

```java
import java.util.*;

public class Main {
    static final long TOTAL = 1_000_000;    // pages of RAM and swap together

    record Proc(String name, long rss, long swap, long tables, int adj) {
        OptionalLong badness() {
            if (adj == -1000) return OptionalLong.empty();   // never a candidate
            return OptionalLong.of(rss + swap + tables + adj * (TOTAL / 1000));
        }
    }

    static long shownScore(OptionalLong points) {            // /proc/PID/oom_score
        if (points.isEmpty()) return 0;
        return (1000 + points.getAsLong() * 1000 / TOTAL) * 2 / 3;
    }

    static void choose(String title, List<Proc> processes) {
        System.out.println(title);
        String victim = "nobody";
        long most = Long.MIN_VALUE;
        for (Proc p : processes) {
            OptionalLong points = p.badness();
            String text = points.isEmpty() ? "never" : "" + points.getAsLong();
            System.out.println("  " + p.name() + ": points " + text
                + ", oom_score " + shownScore(points));
            if (points.isPresent() && points.getAsLong() > most) {
                victim = p.name();
                most = points.getAsLong();
            }
        }
        System.out.println("  killed: " + victim);
    }

    static List<Proc> machine(int dbAdj, int reportAdj) {
        return List.of(new Proc("sshd", 1_500, 0, 20, -1000),
            new Proc("database", 430_100, 0, 900, dbAdj),
            new Proc("report", 380_000, 0, 800, reportAdj),
            new Proc("web", 90_000, 0, 250, 0));
    }

    public static void main(String[] args) {
        choose("default", machine(0, 0));
        choose("with oom_score_adj", machine(-500, 300));
    }
}
```

```cpp
#include <iostream>
#include <optional>
#include <string>
#include <vector>

constexpr long long total = 1'000'000;      // pages of RAM and swap together

struct Proc {
    std::string name;
    long long rss, swap, tables;
    int adj;

    std::optional<long long> badness() const {
        if (adj == -1000) return std::nullopt;               // never a candidate
        return rss + swap + tables + adj * (total / 1000);
    }
};

long long shown_score(std::optional<long long> points) {     // /proc/PID/oom_score
    return points ? (1000 + *points * 1000 / total) * 2 / 3 : 0;
}

void choose(const std::string& title, const std::vector<Proc>& processes) {
    std::cout << title << "\n";
    const Proc* victim = nullptr;
    for (const Proc& p : processes) {
        auto points = p.badness();
        std::cout << "  " << p.name << ": points "
                  << (points ? std::to_string(*points) : "never")
                  << ", oom_score " << shown_score(points) << "\n";
        if (points && (!victim || *points > *victim->badness())) victim = &p;
    }
    std::cout << "  killed: " << (victim ? victim->name : "nobody") << "\n";
}

std::vector<Proc> machine(int db_adj, int report_adj) {
    return {{"sshd", 1'500, 0, 20, -1000},
            {"database", 430'100, 0, 900, db_adj},
            {"report", 380'000, 0, 800, report_adj},
            {"web", 90'000, 0, 250, 0}};
}

int main() {
    choose("default", machine(0, 0));
    choose("with oom_score_adj", machine(-500, 300));
}
```

```go
package main

import "fmt"

const total = 1_000_000 // pages of RAM and swap together

type proc struct {
	name                   string
	rss, swap, tables, adj int
}

func (p proc) badness() (points int, candidate bool) {
	if p.adj == -1000 {
		return 0, false // never a candidate
	}
	return p.rss + p.swap + p.tables + p.adj*(total/1000), true
}

func shownScore(points int) int { // what /proc/PID/oom_score prints
	return (1000 + points*1000/total) * 2 / 3
}

func choose(title string, processes []proc) {
	fmt.Println(title)
	victim, most := "", 0
	for _, p := range processes {
		points, candidate := p.badness()
		if !candidate {
			fmt.Printf("  %s: points never, oom_score 0\n", p.name)
			continue
		}
		fmt.Printf("  %s: points %d, oom_score %d\n", p.name, points, shownScore(points))
		if victim == "" || points > most {
			victim, most = p.name, points
		}
	}
	fmt.Println("  killed:", victim)
}

func machine(dbAdj, reportAdj int) []proc {
	return []proc{
		{"sshd", 1_500, 0, 20, -1000},
		{"database", 430_100, 0, 900, dbAdj},
		{"report", 380_000, 0, 800, reportAdj},
		{"web", 90_000, 0, 250, 0},
	}
}

func main() {
	choose("default", machine(0, 0))
	choose("with oom_score_adj", machine(-500, 300))
}
```

```js
const TOTAL = 1_000_000;            // pages of RAM and swap together

function badness({ rss, swap, tables, adj }) {
  if (adj === -1000) return null;   // never a candidate
  return rss + swap + tables + adj * (TOTAL / 1000);
}

function shownScore(points) {       // what /proc/PID/oom_score prints
  if (points === null) return 0;
  return Math.trunc((1000 + Math.trunc(points * 1000 / TOTAL)) * 2 / 3);
}

function choose(title, processes) {
  console.log(title);
  let victim = null, most = -Infinity;
  for (const p of processes) {
    const points = badness(p);
    console.log(`  ${p.name}: points ${points ?? 'never'}, oom_score ${shownScore(points)}`);
    if (points !== null && points > most) {
      victim = p.name;
      most = points;
    }
  }
  console.log('  killed:', victim);
}

const machine = (dbAdj, reportAdj) => [
  { name: 'sshd', rss: 1_500, swap: 0, tables: 20, adj: -1000 },
  { name: 'database', rss: 430_100, swap: 0, tables: 900, adj: dbAdj },
  { name: 'report', rss: 380_000, swap: 0, tables: 800, adj: reportAdj },
  { name: 'web', rss: 90_000, swap: 0, tables: 250, adj: 0 },
];

choose('default', machine(0, 0));
choose('with oom_score_adj', machine(-500, 300));
```

```output
default
  sshd: points never, oom_score 0
  database: points 431000, oom_score 954
  report: points 380800, oom_score 920
  web: points 90250, oom_score 726
  killed: database
with oom_score_adj
  sshd: points never, oom_score 0
  database: points -69000, oom_score 620
  report: points 680800, oom_score 1120
  web: points 90250, oom_score 726
  killed: report
```

**What differs between the languages.** Points can be negative, so "no candidate" needs its own value: `None`, an empty `OptionalLong`, `std::optional`, a second result, or `null`. Division also differs. For negative numbers, `//` in Python rounds down, but Java, C++ and Go cut towards zero. Here -69,000 divides exactly, so all agree.

A Java heap stops at `-Xmx` with an `OutOfMemoryError`. That error comes from the JVM, not from the kernel. A C++, Go or Python program has no such default limit and usually grows until the kernel kills it.

## What goes wrong
- **The process disappears without a log line.** Look into the kernel log with `journalctl -k | grep -i "killed process"`. In a container, the exit code is usually 137, which is 128 + 9 for SIGKILL. That alone is no proof, because others send SIGKILL too.
- **You repair the wrong program.** The victim is the largest process, not always the one that grew. Compare the memory of all processes over time.
- **The container dies, but the host has free memory.** The report says `CONSTRAINT_MEMCG`: the limit of the group was reached. Raise the limit or reduce the use. More RAM in the host does not help.
- **A child dies, and the service looks healthy.** The kernel may kill one worker and leave the parent alive. Watch the counter `oom_kill` in `memory.events`. Set `memory.oom.group` to 1 if a half-dead group is useless.
- **Everything is protected with -1000.** Then a leak in a protected process kills all others first. If no candidate is left on the host, the kernel panics. Protect only what you need to repair the machine.

## One level deeper
**It often comes late.** The OOM killer waits until reclaim makes no progress. If each round still frees a few file pages, there is "progress", although the machine only reads the same program code again and again. It can hang for minutes like this. `systemd-oomd` and similar programs therefore watch `/proc/pressure/memory`, the share of time that tasks lose waiting for memory. They end a group earlier, by rules that you write.

**The score you see is scaled.** `/proc/PID/oom_score` is `(1000 + points x 1000 / total) x 2 / 3`. So a tiny process with no adjustment shows about 666, not 0. Use the number to compare processes, not as a percentage.

**In a group, the unit changes.** For a kill inside a cgroup, *total* comes from the limit of the group. With a limit of 1 GB and no swap, an `oom_score_adj` of 100 is worth about 100 MB. On a host with 64 GB, the same value is worth about 6.4 GB.

**Kubernetes** sets the value for you: 1000 for pods without requests and limits (BestEffort), -997 for Guaranteed pods, and something between for the others, lower if they request more memory.

**Can you turn overcommit off?** With `vm.overcommit_memory=2`, the kernel counts promises and refuses those above a limit. `malloc` can then really fail. A kill on the host becomes much less likely, but programs that reserve a lot fail earlier. The limits of cgroups still apply.

## Check yourself
? Why does `malloc` not simply return an error when memory is short?
! By default it only reserves addresses, and that nearly always succeeds. RAM is needed later, at the first write. A write to memory has no return value that could report an error.

? Which process does the OOM killer choose?
! The one with the most points: pages in RAM, pages in swap and page tables, plus the adjustment `oom_score_adj`. A process with -1000 is never chosen.

? A pod restarts every few hours with exit code 137. The node has 20 GB free. What do you check?
! The memory limit of the container. I look for `OOMKilled` in the pod status and for `CONSTRAINT_MEMCG` in the kernel log. Then I compare the use over time with the limit. A steady rise suggests a leak. A jump under load suggests that the limit is too small.

? At night a backup script fills the memory, and PostgreSQL is killed. What do you change?
! I give the script its own cgroup with a limit, for example `systemd-run -p MemoryMax=1G`, so that it fails alone. I also lower `oom_score_adj` for the main process of the database. Then I correct the script so that it reads the data in parts.
