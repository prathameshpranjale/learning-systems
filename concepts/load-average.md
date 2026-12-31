short: Load average is the smoothed number of threads that run, wait for a CPU, or are stuck in a wait such as disk I/O. It shows the demand on a machine. CPU use shows only how busy the cores are.
lessons: linux/3, linux/4, linux/22
---
## In plain words
Look at a supermarket with four checkouts. You count the people who are being served and the people in the queue. That count is the demand. "All four cashiers are busy" is a different fact: it is true with 4 customers and also with 40.

**CPU use** tells you how busy the cashiers are. **Load average** is the count of people. In Linux, it is the average number of threads that run, are ready to run, or are in **uninterruptible sleep**. This last state means that a thread waits inside the kernel, mostly for a disk, and normal signals do not wake it. Linux smooths the count over about 1, 5 and 15 minutes, so you see three numbers.

## Why it exists
CPU use has an upper end. At 100% on 4 cores you cannot see whether 4 threads want to run or 400. In the first case the machine is well used. In the second case each request waits a long time for its turn.

The number of waiting threads changes many times per second, so one single look at it is nearly random. An average makes it readable, and three averages show the direction: is it getting better or worse?

The first load averages counted only the demand for the CPU, and early Linux did the same. In 1993 a change to Linux added threads in uninterruptible sleep. The author's argument: with a slower swap disk the machine gets slower, but its load average goes down. So the Linux number describes the demand on the **system**, not only on the CPU.

## How it works
Each thread is in one state. `ps` shows it as a letter.

| State | Meaning | Counted in the load? |
|---|---|---|
| R | Runs on a core, or waits for one | yes |
| D | Uninterruptible sleep: disk, a dead network file system, some kernel locks | yes |
| S | Interruptible sleep: waits for a request, a timer, a program lock | no |

The [[cpu-scheduler]] knows how many threads are in R. About every 5 seconds the kernel does this:

1. It adds up the threads in R and D over all cores. Call the sum *n*.
2. It moves each of the three averages a small step towards *n*.

```graph
node Threads in R 0 0
node Threads in D 0 2 store
node Sum n 1 1
node 1 min average 2 0
node 5 min average 2 1
node 15 min average 2 2
Threads in R -> Sum n
Threads in D -> Sum n
Sum n -> 1 min average: 8%
Sum n -> 5 min average: 1.7%
Sum n -> 15 min average: 0.5%
```

The formula for one step is `new = old x f + n x (1 - f)`. For the 1-minute value, *f* is about 0.92. For 5 minutes it is about 0.983, for 15 minutes about 0.995. This is an **exponential** average. It needs only the old value, not a list of samples. It also means that "1 minute" is not a window with a hard edge: older samples still count, only less and less.

## Worked example
A machine with 4 cores was idle. At second 0, six threads start to calculate without a pause. So *n* = 6, and each step adds 6 x 0.08 = 0.48.

| Time | Calculation | 1-minute load |
|---|---|---|
| 5 s | 0 x 0.92 + 0.48 | 0.48 |
| 10 s | 0.48 x 0.92 + 0.48 | 0.92 |
| 15 s | 0.92 x 0.92 + 0.48 | 1.33 |
| 60 s | after 12 steps | 3.79 |

After a whole minute, `uptime` shows about 3.8 (the kernel rounds up a little). You might think "below 4 cores, all is fine". In truth, 6 threads share 4 cores, and each gets only two thirds of a core.

At the same time the 5-minute value is about 1.1 and the 15-minute value about 0.4. Read this from left to right: a high first number and a low last number mean that the problem is **new**. The opposite order, such as `0.6 2.9 4.8`, means that it is already over.

## In code
A simulation with the integer formula and the constants of the kernel. The kernel stores the averages as whole numbers in which 2048 means 1.0. We compare two loads on 4 cores: six threads that calculate, and one that calculates next to five that wait for a disk. The I/O wait is the largest possible value: each idle core is blamed on one waiting thread.

```python
ONE = 2048                      # 1.0 in the kernel's fixed-point numbers
FACTORS = (1884, 2014, 2037)    # 1, 5 and 15 minutes, for one step of 5 seconds
CORES = 4

def step(load, factor, active):
    new = load * factor + active * (ONE - factor)
    if active >= load:
        new += ONE - 1          # round up while the load rises
    return new // ONE

def show(load):
    load += ONE // 200          # round to two decimals, as /proc/loadavg does
    return f"{load // ONE}.{load % ONE * 100 // ONE:02d}"

def test(name, running, disk):
    loads = [0, 0, 0]
    busy = min(running, CORES)
    wait = min(disk, CORES - busy)
    print(f"{name}: cpu {busy * 100 // CORES}%, iowait {wait * 100 // CORES}%")
    for second in range(5, 121, 5):
        active = (running + disk) * ONE if second <= 60 else 0
        loads = [step(l, f, active) for l, f in zip(loads, FACTORS)]
        if second in (5, 60, 120):
            print(f"  after {second} s:", *map(show, loads))

test("6 calculate", 6, 0)
test("1 calculates, 5 wait for disk", 1, 5)
```

```java
public class Main {
    static final int ONE = 2048;                    // 1.0 in the kernel's fixed-point numbers
    static final int[] FACTORS = {1884, 2014, 2037}; // 1, 5 and 15 minutes, for a 5 s step
    static final int CORES = 4;

    static int step(int load, int factor, int active) {
        int next = load * factor + active * (ONE - factor);
        if (active >= load) next += ONE - 1;        // round up while the load rises
        return next / ONE;
    }

    static String show(int load) {
        load += ONE / 200;                          // round to two decimals
        return String.format("%d.%02d", load / ONE, load % ONE * 100 / ONE);
    }

    static void test(String name, int running, int disk) {
        int[] loads = new int[3];
        int busy = Math.min(running, CORES), wait = Math.min(disk, CORES - busy);
        System.out.printf("%s: cpu %d%%, iowait %d%%\n",
            name, busy * 100 / CORES, wait * 100 / CORES);
        for (int second = 5; second <= 120; second += 5) {
            int active = second <= 60 ? (running + disk) * ONE : 0;
            for (int i = 0; i < 3; i++) loads[i] = step(loads[i], FACTORS[i], active);
            if (second == 5 || second == 60 || second == 120)
                System.out.printf("  after %d s: %s %s %s\n",
                    second, show(loads[0]), show(loads[1]), show(loads[2]));
        }
    }

    public static void main(String[] args) {
        test("6 calculate", 6, 0);
        test("1 calculates, 5 wait for disk", 1, 5);
    }
}
```

```cpp
#include <algorithm>
#include <array>
#include <cstdio>

constexpr int one = 2048;                              // 1.0 in the kernel's numbers
constexpr std::array<int, 3> factors{1884, 2014, 2037}; // 1, 5 and 15 minutes, 5 s step
constexpr int cores = 4;

int step(int load, int factor, int active) {
    int next = load * factor + active * (one - factor);
    if (active >= load) next += one - 1;               // round up while the load rises
    return next / one;
}

void show(int load) {
    load += one / 200;                                 // round to two decimals
    std::printf(" %d.%02d", load / one, load % one * 100 / one);
}

void test(const char* name, int running, int disk) {
    std::array<int, 3> loads{};
    int busy = std::min(running, cores), wait = std::min(disk, cores - busy);
    std::printf("%s: cpu %d%%, iowait %d%%\n",
                name, busy * 100 / cores, wait * 100 / cores);
    for (int second = 5; second <= 120; second += 5) {
        int active = second <= 60 ? (running + disk) * one : 0;
        for (size_t i = 0; i < loads.size(); i++)
            loads[i] = step(loads[i], factors[i], active);
        if (second == 5 || second == 60 || second == 120) {
            std::printf("  after %d s:", second);
            for (int load : loads) show(load);
            std::printf("\n");
        }
    }
}

int main() {
    test("6 calculate", 6, 0);
    test("1 calculates, 5 wait for disk", 1, 5);
}
```

```go
package main

import "fmt"

const (
	one   = 2048 // 1.0 in the kernel's fixed-point numbers
	cores = 4
)

var factors = [3]int{1884, 2014, 2037} // 1, 5 and 15 minutes, for one step of 5 seconds

func step(load, factor, active int) int {
	next := load*factor + active*(one-factor)
	if active >= load {
		next += one - 1 // round up while the load rises
	}
	return next / one
}

func show(load int) string {
	load += one / 200 // round to two decimals, as /proc/loadavg does
	return fmt.Sprintf("%d.%02d", load/one, load%one*100/one)
}

func test(name string, running, disk int) {
	var loads [3]int
	busy := min(running, cores)
	wait := min(disk, cores-busy)
	fmt.Printf("%s: cpu %d%%, iowait %d%%\n", name, busy*100/cores, wait*100/cores)
	for second := 5; second <= 120; second += 5 {
		active := 0
		if second <= 60 {
			active = (running + disk) * one
		}
		for i := range loads {
			loads[i] = step(loads[i], factors[i], active)
		}
		if second == 5 || second == 60 || second == 120 {
			fmt.Printf("  after %d s: %s %s %s\n",
				second, show(loads[0]), show(loads[1]), show(loads[2]))
		}
	}
}

func main() {
	test("6 calculate", 6, 0)
	test("1 calculates, 5 wait for disk", 1, 5)
}
```

```js
const ONE = 2048;                    // 1.0 in the kernel's fixed-point numbers
const FACTORS = [1884, 2014, 2037];  // 1, 5 and 15 minutes, for one step of 5 seconds
const CORES = 4;

function step(load, factor, active) {
  let next = load * factor + active * (ONE - factor);
  if (active >= load) next += ONE - 1;  // round up while the load rises
  return Math.floor(next / ONE);
}

function show(load) {
  load += Math.floor(ONE / 200);        // round to two decimals, as /proc/loadavg does
  const hundredths = Math.floor((load % ONE) * 100 / ONE);
  return `${Math.floor(load / ONE)}.${String(hundredths).padStart(2, '0')}`;
}

function test(name, running, disk) {
  let loads = [0, 0, 0];
  const busy = Math.min(running, CORES);
  const wait = Math.min(disk, CORES - busy);
  console.log(`${name}: cpu ${busy * 100 / CORES}%, iowait ${wait * 100 / CORES}%`);
  for (let second = 5; second <= 120; second += 5) {
    const active = second <= 60 ? (running + disk) * ONE : 0;
    loads = loads.map((load, i) => step(load, FACTORS[i], active));
    if ([5, 60, 120].includes(second)) {
      console.log(`  after ${second} s:`, ...loads.map(show));
    }
  }
}

test('6 calculate', 6, 0);
test('1 calculates, 5 wait for disk', 1, 5);
```

```output
6 calculate: cpu 100%, iowait 0%
  after 5 s: 0.48 0.10 0.03
  after 60 s: 3.80 1.09 0.38
  after 120 s: 1.39 0.89 0.35
1 calculates, 5 wait for disk: cpu 25%, iowait 75%
  after 5 s: 0.48 0.10 0.03
  after 60 s: 3.80 1.09 0.38
  after 120 s: 1.39 0.89 0.35
```

**What differs between the languages.** The result is the same, but the way to read the real value is not. Python has `os.getloadavg()`, Node.js has `os.loadavg()`, and Java has `getSystemLoadAverage()` in `OperatingSystemMXBean`, for the 1-minute value only. The standard libraries of Go and C++ have no such function, so programs read `/proc/loadavg`. On Windows, Python has no such function, Node.js returns three zeros and Java returns a negative number.

## What goes wrong
- **"Load 8 is too high."** Without the number of cores this says nothing. On 32 cores it is light work. On 2 cores it is four times too much. Compare with `nproc`.
- **The load is high, and the CPU is idle.** Many threads are in state D. Do not add cores. List the threads with `ps -eLo state,pid,comm | grep '^D'`, then look at the disk with `iostat -xz 1`.
- **An alert on the 1-minute value rings all night.** Short peaks are normal. Alert on what users feel, such as response time, and use the load to find the cause.
- **Low iowait is taken as proof of a fast disk.** **iowait** is the time in which a core was idle while a thread that last ran there waited for I/O. If another program uses the core, iowait falls, although the disk is as slow as before.

| Load | CPU use | It suggests |
|---|---|---|
| High | High | Too many busy threads: profile, or add cores |
| High | Low | Threads in D: disk, network file system |
| Low | High | A few busy threads, for example one endless loop |
| Low | Low, but slow | Waiting in state S: a remote service, a lock, a pool |

## One level deeper
**The load follows Little's law.** [[littles-law]] says: number in the system = arrival rate x time in the system. Take 200 requests per second. Each needs 20 ms of CPU and 10 ms of disk. That gives 200 x 0.030 = **6** threads in R or D on average, if nothing has to queue. The CPU part alone is 200 x 0.020 = 4 cores. On a machine with 4 cores this cannot work well: the queue grows, the time grows, and the load grows with it.

**What the number does not contain.** A [[thread]] that waits for a network reply sleeps in S. So does a thread that waits for a lock in your program. A service can be completely stuck behind a slow database with a load of 0.1. Some idle threads of the kernel itself sleep in a variant of D that is left out of the count. `ps` shows them as I.

**In a container.** `/proc/loadavg` normally shows the whole host, not your container. A container with a limit of 2 cores can see a load of 40 that belongs to its neighbours. Look at [[cpu-throttling]] in its own [[cgroup]] in place of the load.

**A better question.** Newer kernels measure lost time directly. `/proc/pressure/cpu` tells you in which part of the time at least one task waited for a core. `/proc/pressure/io` does the same for the disk. These values separate the two causes that the load average mixes, and you do not have to divide by the number of cores.

## Check yourself
? What do the three numbers of `uptime` mean?
! They are smoothed counts of threads that run, wait for a core, or are in uninterruptible sleep. The smoothing uses about 1, 5 and 15 minutes. By comparing them you see whether the load rises or falls.

? The load is 12 on 8 cores, and CPU use is 100%. What does that tell you?
! If no thread is in state D, about 12 threads want to run and 8 can. About 4 wait at any moment, so requests take longer than their own CPU time.

? The load is 60 on 8 cores, CPU use is 3%, and `ls` on one folder hangs. What do you suspect?
! Threads in uninterruptible sleep, probably on a network file system whose server does not answer. Each process that touches the folder gets stuck in D and adds 1 to the load. Check the state with `ps` and the mounts.

? A batch job ended two minutes ago, but the load is still 2. Is something still running?
! Not necessarily. The value falls by only about 8% per step of 5 seconds. After two minutes, about 13% of the old value is left. If the load was 15 before, 2 is what you expect. `vmstat 1` shows the present state.
