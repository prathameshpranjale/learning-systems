short: Multiprocessing splits work over several processes, each with its own memory and its own interpreter. In Python it lets pure Python code use all CPU cores. The price is that data must be copied between them.
lessons: python/13, python/11, python/16
---
## In plain words
Four cooks share one kitchen with a single knife. Only one of them can cut at a time, so four cooks are not faster than one. Now give each cook a whole kitchen with its own knife. All four cut at the same time. But nobody can reach into the fridge of another kitchen. Everything travels by courier, packed and unpacked.

**Multiprocessing** means that one program starts several processes and divides its work between them. Each [[process]] has its own memory. The processes exchange data as messages, not through shared variables.

## Why it exists
A modern server has many CPU cores. The usual way to use them is threads: several paths of execution that share the memory of one process.

In standard Python this does not help with calculations. The [[gil]] is a lock inside the interpreter. Only the thread that holds it may run Python bytecode. So four threads that calculate take turns, and are about as fast as one.

Each process has its own interpreter and GIL. Four processes really calculate at the same time.

The second reason is valid in every language: **isolation**. If one process crashes or uses too much memory, the operating system can end it, and the others continue.

## How it works
```seq
Parent -> Worker: start the process
Parent -> Worker: arguments as bytes
note: The worker calculates in its own memory
Worker --> Parent: result as bytes
Parent -> Worker: join: wait for the end
```

1. The parent asks the operating system for a new process.
2. The child gets a Python interpreter and the code of your program.
3. The parent turns the arguments into bytes. This is [[serialization]], and Python's own format for it is called **pickle**. The bytes go through a pipe, a one-way channel that the operating system offers.
4. The child builds new objects from the bytes. They are **copies**. A change to them is invisible to the parent.
5. The child calculates, and the result travels back in the same way.
6. The parent waits for the end of the child. This is **join**.

### How the child gets its code
- **spawn**: start a fresh interpreter and import your module again. This is slow but clean. It is the default on Windows and macOS.
- **fork** (only on Unix): copy the running parent, so the arguments of a new `Process` need no pickle. This is fast, but a lock that another thread holds in the parent at this moment stays locked in the child forever.
- **forkserver**: a small helper process without other threads does the fork. It is the default on Linux since Python 3.14. Before that it was fork.

Because spawn and forkserver import your main file in the child, the start of the work must stand under `if __name__ == "__main__":`. Otherwise the import in each child would try to start the work again, and Python stops with a `RuntimeError`.

### A pool
Starting a process for each task is expensive. A **pool** starts a fixed number of workers once and gives them one task after another. It is a [[thread-pool]] with processes. In Python: `ProcessPoolExecutor().map(is_prime, numbers, chunksize=500)`. The `chunksize` is the number of tasks per message, and the default is 1.

## Worked example
You have 40,000 small tasks. Each needs 0.05 ms of CPU time, so one process needs 40,000 × 0.05 ms = **2.0 s**. Assume these costs: starting the pool takes 0.2 s, and one message with a single task costs the parent 0.1 ms, including its result. A larger message with 500 tasks costs 1 ms. The parent sends one message after another.

| Plan | Start | Messages | Calculation | Total |
|---|---|---|---|---|
| One process | 0 | 0 | 2.0 s | 2.0 s |
| 4 workers, 1 task per message | 0.2 s | 40,000 × 0.1 ms = 4.0 s | runs at the same time | over 4 s |
| 4 workers, 500 tasks per message | 0.2 s | 80 × 1 ms = 0.08 s | 2.0 / 4 = 0.5 s | about 0.78 s |
| 16 workers, 500 tasks per message | 0.2 s | 0.08 s | 2.0 / 16 = 0.125 s | about 0.41 s |

The second plan is slower than no pool: the parent spends 4 s on messages. The third plan is 2.6 times faster than one process, and 16 workers are about 4.9 times faster, not 16. This is **Amdahl's law**: the part that you cannot divide decides how much more cores can help.

## In code
The program counts prime numbers below 30,000 with three real processes. Each worker also counts its work in a global variable. The parent has the same variable and never sees a change. In Java, C++, Go and JavaScript the program starts itself again with the argument `worker`.

```python
from multiprocessing import Pipe, Process

tested = 0                              # each process has its own copy

def is_prime(n):
    global tested
    tested += 1
    if n < 2:
        return False
    d = 2
    while d * d <= n:
        if n % d == 0:
            return False
        d += 1
    return True

def worker(low, high, out):
    primes = sum(is_prime(n) for n in range(low, high))
    out.send((primes, tested))          # pickled, then written into the pipe
    out.close()

if __name__ == "__main__":              # a spawned child imports this file and must not start here
    jobs = []
    for low in (0, 10000, 20000):
        receiver, sender = Pipe(duplex=False)
        p = Process(target=worker, args=(low, low + 10000, sender))
        p.start()                       # all three run at the same time
        sender.close()                  # the parent only reads
        jobs.append((low, p, receiver))

    total = 0
    for low, p, receiver in jobs:       # fixed order, whoever finishes first
        primes, count = receiver.recv()
        p.join()
        print(f"worker {low}-{low + 9999}: primes={primes} tested={count} exit={p.exitcode}")
        total += primes
    print(f"parent: primes={total} tested={tested}")
```

```java
import java.nio.file.Path;
import java.util.*;

public class Main {                     // save it as Main.java and start it with: java Main.java
    static int tested = 0;              // each process has its own copy

    static boolean isPrime(int n) {
        tested++;
        if (n < 2) return false;
        for (int d = 2; d * d <= n; d++) if (n % d == 0) return false;
        return true;
    }

    static void worker(int low, int high) {
        int primes = 0;
        for (int n = low; n < high; n++) if (isPrime(n)) primes++;
        System.out.println(primes + " " + tested);   // goes into the pipe to the parent
    }

    record Job(int low, Process process) {}

    public static void main(String[] args) throws Exception {
        if (args.length > 0) {
            worker(Integer.parseInt(args[1]), Integer.parseInt(args[2]));
            return;
        }
        String java = Path.of(System.getProperty("java.home"), "bin", "java").toString();
        List<Job> jobs = new ArrayList<>();
        for (int low = 0; low < 30000; low += 10000)
            jobs.add(new Job(low, new ProcessBuilder(java, "Main.java", "worker",
                "" + low, "" + (low + 10000))
                .redirectError(ProcessBuilder.Redirect.INHERIT).start()));

        int total = 0;
        for (Job job : jobs) {          // fixed order, whoever finishes first
            try (var in = new Scanner(job.process().getInputStream())) {
                int primes = in.nextInt(), count = in.nextInt();
                System.out.println("worker " + job.low() + "-" + (job.low() + 9999) + ": primes="
                    + primes + " tested=" + count + " exit=" + job.process().waitFor());
                total += primes;
            }
        }
        System.out.println("parent: primes=" + total + " tested=" + tested);
    }
}
```

```cpp
#include <cstdio>
#include <iostream>
#include <string>
#include <vector>
#ifdef _WIN32
#define popen _popen
#define pclose _pclose
#endif

int tested = 0;                         // each process has its own copy

bool is_prime(int n) {
    tested++;
    if (n < 2) return false;
    for (int d = 2; d * d <= n; d++)
        if (n % d == 0) return false;
    return true;
}

void worker(int low, int high) {
    int primes = 0;
    for (int n = low; n < high; n++) primes += is_prime(n);
    std::cout << primes << " " << tested << "\n";      // goes into the pipe to the parent
}

int main(int argc, char** argv) {
    if (argc == 4) {
        worker(std::stoi(argv[2]), std::stoi(argv[3]));
        return 0;
    }
    std::vector<FILE*> pipes;
    for (int low = 0; low < 30000; low += 10000) {
        std::string cmd = "\"" + std::string(argv[0]) + "\" worker " + std::to_string(low) + " "
                        + std::to_string(low + 10000);
#ifdef _WIN32
        cmd = "\"" + cmd + "\"";        // cmd.exe removes one outer pair of quotes
#endif
        pipes.push_back(popen(cmd.c_str(), "r"));      // starts it and returns at once
    }
    int total = 0;
    for (size_t i = 0; i < pipes.size(); i++) {        // fixed order, whoever finishes first
        int primes = 0, count = 0, low = static_cast<int>(i) * 10000;
        if (!pipes[i] || std::fscanf(pipes[i], "%d %d", &primes, &count) != 2) return 1;
        int code = pclose(pipes[i]);                   // waits for the end of the child
        std::cout << "worker " << low << "-" << low + 9999 << ": primes=" << primes
                  << " tested=" << count << " exit=" << code << "\n";
        total += primes;
    }
    std::cout << "parent: primes=" << total << " tested=" << tested << "\n";
}
```

```go
package main

import (
	"bytes"
	"fmt"
	"os"
	"os/exec"
)

var tested = 0 // each process has its own copy

func worker(low, high int) {
	primes := 0
	for n := low; n < high; n++ {
		tested++
		d := 2
		for d*d <= n && n%d != 0 {
			d++
		}
		if n >= 2 && d*d > n { // no divisor found
			primes++
		}
	}
	fmt.Println(primes, tested) // goes into the pipe to the parent
}

func main() {
	if len(os.Args) == 4 {
		var low, high int
		fmt.Sscan(os.Args[2]+" "+os.Args[3], &low, &high)
		worker(low, high)
		return
	}
	self, err := os.Executable()
	if err != nil {
		panic(err)
	}
	var cmds [3]*exec.Cmd
	var outs [3]bytes.Buffer
	for i := range cmds {
		cmds[i] = exec.Command(self, "worker", fmt.Sprint(i*10000), fmt.Sprint(i*10000+10000))
		cmds[i].Stdout = &outs[i]
		if err := cmds[i].Start(); err != nil { // does not wait
			panic(err)
		}
	}
	total := 0
	for i, cmd := range cmds { // fixed order, whoever finishes first
		if err := cmd.Wait(); err != nil {
			panic(err)
		}
		var primes, count int
		fmt.Fscan(&outs[i], &primes, &count)
		fmt.Printf("worker %d-%d: primes=%d tested=%d exit=%d\n",
			i*10000, i*10000+9999, primes, count, cmd.ProcessState.ExitCode())
		total += primes
	}
	fmt.Printf("parent: primes=%d tested=%d\n", total, tested)
}
```

```js
const { fork } = require('node:child_process');

let tested = 0;                         // each process has its own copy

function isPrime(n) {
  tested++;
  if (n < 2) return false;
  for (let d = 2; d * d <= n; d++) if (n % d === 0) return false;
  return true;
}

function worker(low, high) {
  let primes = 0;
  for (let n = low; n < high; n++) if (isPrime(n)) primes++;
  process.send({ primes, tested });     // becomes JSON and goes to the parent
}

function start(low) {                   // this "fork" starts a fresh Node, it copies no memory
  return new Promise((resolve, reject) => {
    const child = fork(__filename, ['worker', low, low + 10000].map(String));
    let result;
    child.on('message', m => { result = m; });
    child.on('error', reject);
    child.on('close', code => resolve({ low, code, ...result }));
  });
}

async function main() {
  const results = await Promise.all([0, 10000, 20000].map(start));   // keeps the order
  let total = 0;
  for (const r of results) {
    console.log(`worker ${r.low}-${r.low + 9999}: primes=${r.primes} ` +
      `tested=${r.tested} exit=${r.code}`);
    total += r.primes;
  }
  console.log(`parent: primes=${total} tested=${tested}`);
}

if (process.argv[2] === 'worker') worker(Number(process.argv[3]), Number(process.argv[4]));
else main();
```

```output
worker 0-9999: primes=1229 tested=10000 exit=0
worker 10000-19999: primes=1033 tested=10000 exit=0
worker 20000-29999: primes=983 tested=10000 exit=0
parent: primes=3245 tested=0
```

**What differs between the languages.** Only Python's standard library lets you call a function in the child with normal objects and get the result back as an object. (It sends the name of the function, not its code.) Node sends messages, as JSON by default. In Java, C++ and Go you would normally use threads or goroutines here, because they run on several cores. There, processes are for isolation. Node has one JavaScript thread by default. It also offers `worker_threads`, but they do not share normal objects.

## What goes wrong
- **"Can't pickle ..."** Python pickles a function by its name. A `lambda` or an inner function has no name that the child can import. Use a function at the top level of a module. Database connections, thread locks and open files cannot travel either. Create them in each worker with `initializer=`.
- **The pool is slower than the loop.** Tasks are too small or data is too large. Raise `chunksize`. Send a file path or an ID instead of the data.
- **The program hangs at `join`.** A child has put much data into a `Queue`. The pipe below it holds only a little (64 KB on Linux by default), so the child waits until somebody reads. The parent waits for the child. This is a [[deadlock]]. Read all results first, then call `join`.
- **A worker disappears.** Often the [[oom-killer]] ended it. `ProcessPoolExecutor` then raises `BrokenProcessPool`, and you need a new pool.
- **Too many processes.** Eight workers with a numeric library of eight threads each make 64 threads. Limit them, for example with `OMP_NUM_THREADS=1`.

| Choose | When |
|---|---|
| Processes | Heavy calculation in pure Python, or isolation |
| Threads | Waiting for a network or a disk, or libraries that release the GIL |
| `asyncio` | Thousands of connections that mostly wait |

## One level deeper
**Shared memory still exists.** The operating system can show the same physical memory to two processes. Python offers this as `multiprocessing.shared_memory`. Only the name of the block travels through the pipe, not the data. Two writers then need a lock, as with threads.

**Fork does not copy everything at once.** On Linux, parent and child first share all memory pages. A page is copied when one of them writes to it. This is [[copy-on-write]]. In Python even reading an object usually changes its count in [[reference-counting]], which is a write. So a child that only reads a large list still copies much of it.

**Real systems choose this model on purpose.** PostgreSQL starts one server process per client connection. The processes share the [[buffer-pool]] through shared memory. nginx runs several worker processes, each with its own [[event-loop]].

**Python has new alternatives.** Since 3.13 there is a separate build without the GIL. Version 3.14 added `InterpreterPoolExecutor`: several interpreters in one process, each with its own GIL. Some extension modules do not support them yet.

**The subtle point: count more than cores.** Eight workers that each load a model of 1.5 GB need about 12 GB. With 10 database connections each, they open 80.

## Check yourself
? Why do four threads not speed up a calculation in standard Python, while four processes do?
! All threads of a process share one GIL, and only its holder runs Python bytecode. Each process has its own interpreter with its own GIL.

? A worker appends results to a global list. After the pool has finished, the list in the parent is empty. Why?
! The worker changed its own copy. Processes do not share normal variables. Return the results, and let the parent collect them.

? With 8 workers, a job is only 3 times faster than with one. Where do you look?
! At the parts that do not run in parallel: the start of the workers, packing and unpacking in the parent, and reading the input. Then check if one long task lets the other workers wait, and if the machine really has 8 free cores.

? After an upgrade to Python 3.14 on Linux, workers fail because a global model is `None`. It worked before. What changed?
! The default start method changed from fork to forkserver. A forked child had the loaded model of the parent. Now the child imports the module new, and the code that loads the model runs only in the parent. Load it in an `initializer`.
