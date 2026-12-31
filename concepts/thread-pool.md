short: A thread pool is a fixed group of threads that take tasks from a queue. It saves the cost of a new thread for each task, and it limits how much work runs at the same time.
lessons: concurrency/10, concurrency/20, java/12, python/16
---
## In plain words
A post office has three counters and one waiting line. The office does not hire a new clerk for each customer and dismiss them afterwards. The three clerks stay, and each one calls the next customer when they are ready. If the line reaches the street, the door closes for a while.

A **thread pool** is this office. The clerks are **worker threads**. The customers are **tasks**: small pieces of work, usually functions. The line is a queue. The pool runs many tasks on few threads, and its two sizes, workers and queue, decide what happens under load.

## Why it exists
The simple way is a new [[thread]] for each task. This has two problems.

**Each thread costs something.** The operating system must create it, give it a stack and remove it again. This takes tens to hundreds of microseconds, depending on the system. For a task of 5 microseconds, the wrapping is more expensive than the content.

**Nothing limits the number.** This problem is worse. When 10,000 requests arrive together, the program starts 10,000 threads. They all want memory, a processor core and a database connection. The machine is busy with switching, every request becomes slow, and at some point no new thread can be created. The program fails exactly when most people need it.

A pool solves both. Threads are used again, and the number of tasks in progress has an upper limit that you choose.

## How it works
A pool is a [[producer-consumer]] system. The callers produce tasks, the workers consume them.

```graph
node Caller 0 1
node Bounded queue 1 1 queue
node Worker 1 2 0
node Worker 2 2 2
node Future 3 1 store
node Rejected 1 2
Caller -> Bounded queue: submit
Bounded queue -> Worker 1: take
Bounded queue -> Worker 2: take
Worker 1 -> Future: result
Worker 2 -> Future: result
Caller --> Rejected: queue is full
```

1. At the start, each worker runs a loop: take a task, run it, repeat. If the queue is empty, the worker sleeps.
2. `submit(task)` puts the task into the queue and wakes a worker. The caller immediately gets a **future**, an object that will hold the result later.
3. A worker runs the task. It stores the result **or the error** in the future.
4. The caller asks the future. If the task is not finished, the caller waits there.
5. If the queue is full, the pool must decide: refuse the task, let the caller run it, or let the caller wait.
6. On shutdown, the pool takes no new tasks, finishes the queue and ends the workers.

### Two kinds of work
- **Work that computes**, such as resizing images: about one worker per core. More threads only take the cores away from each other.
- **Work that waits**, such as database calls: more workers than cores, because a waiting thread uses no core. A good first value is `cores × (1 + waiting time / computing time)`.

## Worked example
**Size.** A machine has 4 cores. A request computes for 20 ms and waits 60 ms for the database.

- Workers: 4 × (1 + 60 / 20) = **16**.
- Highest rate: 4 cores / 0.020 s = 200 requests per second.
- Check with [[littles-law]]: 200 per second × 0.080 s = 16 in progress. It agrees.
- Queue: if a request may wait at most 100 ms, then 200 × 0.1 = 20 places. More places only produce answers that come too late.

**Under load.** A small pool has 2 workers and 2 places in the queue. Each task takes 100 ms, and a new one arrives every 10 ms:

```timeline
unit ms
Task 1: 0-100 worker 1
Task 2: 10-110 worker 2
Task 3: 20-100! in the queue; 100-200 worker 1
Task 4: 30-110! in the queue; 110-210 worker 2
Task 5: 40-50! rejected
```

Tasks 3 and 4 wait for 80 ms each. Task 5 gets an error at once. This sounds hard, but it is honest: the caller knows it now and can try elsewhere.

## In code
A pool with 2 workers and 2 places. The first two tasks occupy the workers until a gate opens. So tasks 3 and 4 must queue, and task 5 finds no place. Task 4 also fails while it runs, to show where the error goes.

```python
import queue, threading
from concurrent.futures import Future

class Pool:
    def __init__(self, workers, places):
        self.tasks = queue.Queue(maxsize=places)
        self.threads = [threading.Thread(target=self._work) for _ in range(workers)]
        for t in self.threads: t.start()

    def _work(self):
        while (item := self.tasks.get()) is not None:   # None means: go home
            future, f, arg = item
            try: future.set_result(f(arg))
            except Exception as e: future.set_exception(e)

    def submit(self, f, arg):
        future = Future()
        self.tasks.put_nowait((future, f, arg))         # raises queue.Full
        return future

    def close(self):
        for _ in self.threads: self.tasks.put(None)
        for t in self.threads: t.join()

gate, started = threading.Event(), threading.Semaphore(0)

def job(n):
    started.release()
    gate.wait()
    if n == 4: raise ValueError("bad input")
    return n * n

pool, futures = Pool(2, 2), []
for n in range(1, 6):
    try:
        futures.append(pool.submit(job, n))
        print(f"task {n}: accepted")
    except queue.Full:
        print(f"task {n}: rejected")
    if n <= 2: started.acquire()                        # wait until a worker has taken it
gate.set()
for n, future in enumerate(futures, 1):
    try: print(f"result {n}: {future.result()}")
    except ValueError as e: print(f"result {n}: error, {e}")
pool.close()
```

```java
import java.util.*;
import java.util.concurrent.*;

public class Main {
    static final CountDownLatch gate = new CountDownLatch(1);

    static int job(int n) throws InterruptedException {
        gate.await();
        if (n == 4) throw new IllegalArgumentException("bad input");
        return n * n;
    }

    public static void main(String[] args) throws InterruptedException {
        // 2 workers, 2 places. The first two tasks each start a worker and skip the queue
        var pool = new ThreadPoolExecutor(2, 2, 0, TimeUnit.SECONDS,
            new ArrayBlockingQueue<>(2), new ThreadPoolExecutor.AbortPolicy());
        var futures = new ArrayList<Future<Integer>>();
        for (int i = 1; i <= 5; i++) {
            int n = i;
            try {
                futures.add(pool.submit(() -> job(n)));
                System.out.println("task " + n + ": accepted");
            } catch (RejectedExecutionException e) {
                System.out.println("task " + n + ": rejected");
            }
        }
        gate.countDown();
        for (int i = 0; i < futures.size(); i++) {
            String text;
            try {
                text = "" + futures.get(i).get();
            } catch (ExecutionException e) {              // the real error is inside
                text = "error, " + e.getCause().getMessage();
            }
            System.out.println("result " + (i + 1) + ": " + text);
        }
        pool.shutdown();
    }
}
```

```cpp
#include <condition_variable>
#include <future>
#include <iostream>
#include <mutex>
#include <optional>
#include <queue>
#include <semaphore>
#include <stdexcept>
#include <thread>
#include <vector>

class Pool {
    std::mutex m;
    std::condition_variable wake;
    std::queue<std::packaged_task<int()>> tasks;
    size_t places;
    bool closed = false;
    std::vector<std::jthread> threads;               // last member: it is joined first

    void work() {
        while (true) {
            std::unique_lock lock(m);
            wake.wait(lock, [this] { return closed || !tasks.empty(); });
            if (tasks.empty()) return;               // closed, and nothing left to do
            auto task = std::move(tasks.front());
            tasks.pop();
            lock.unlock();                           // never run a task while holding the lock
            task();                                  // stores the result or the exception
        }
    }
public:
    Pool(int workers, size_t n) : places(n) {
        for (int i = 0; i < workers; i++) threads.emplace_back([this] { work(); });
    }
    ~Pool() {
        { std::lock_guard lock(m); closed = true; }
        wake.notify_all();
    }
    template <class F>
    std::optional<std::future<int>> submit(F f) {
        std::lock_guard lock(m);
        if (tasks.size() == places) return std::nullopt;
        tasks.emplace(std::move(f));
        wake.notify_one();
        return tasks.back().get_future();
    }
};

int main() {
    std::promise<void> gate;
    auto open = gate.get_future().share();
    std::counting_semaphore<8> started(0);
    Pool pool(2, 2);
    std::vector<std::future<int>> futures;
    for (int n = 1; n <= 5; n++) {
        auto future = pool.submit([n, open, &started] {
            started.release();
            open.wait();
            if (n == 4) throw std::invalid_argument("bad input");
            return n * n;
        });
        std::cout << "task " << n << ": " << (future ? "accepted" : "rejected") << "\n";
        if (future) futures.push_back(std::move(*future));
        if (n <= 2) started.acquire();               // wait until a worker has taken it
    }
    gate.set_value();
    for (size_t i = 0; i < futures.size(); i++) {
        std::cout << "result " << i + 1 << ": ";
        try { std::cout << futures[i].get() << "\n"; }
        catch (const std::exception& e) { std::cout << "error, " << e.what() << "\n"; }
    }
}
```

```go
package main

import (
	"errors"
	"fmt"
	"sync"
)

type result struct {
	value int
	err   error
}

type task struct {
	run  func() (int, error)
	done chan result // plays the future
}

type Pool struct {
	tasks chan task
	wg    sync.WaitGroup
}

func NewPool(workers, places int) *Pool {
	p := &Pool{tasks: make(chan task, places)}
	for i := 0; i < workers; i++ {
		p.wg.Add(1)
		go func() {
			defer p.wg.Done()
			for t := range p.tasks {
				v, err := t.run()
				t.done <- result{v, err}
			}
		}()
	}
	return p
}

func (p *Pool) Submit(run func() (int, error)) (chan result, bool) {
	t := task{run, make(chan result, 1)} // one place, so the worker never waits here
	select {
	case p.tasks <- t:
		return t.done, true
	default: // the queue is full
		return nil, false
	}
}

func main() {
	gate, started := make(chan struct{}), make(chan struct{}, 5)
	pool := NewPool(2, 2)
	var futures []chan result
	for n := 1; n <= 5; n++ {
		future, ok := pool.Submit(func() (int, error) {
			started <- struct{}{}
			<-gate
			if n == 4 {
				return 0, errors.New("bad input")
			}
			return n * n, nil
		})
		if ok {
			fmt.Printf("task %d: accepted\n", n)
			futures = append(futures, future)
		} else {
			fmt.Printf("task %d: rejected\n", n)
		}
		if n <= 2 {
			<-started // wait until a worker has taken it
		}
	}
	close(gate)
	for i, future := range futures {
		if r := <-future; r.err != nil {
			fmt.Printf("result %d: error, %v\n", i+1, r.err)
		} else {
			fmt.Printf("result %d: %d\n", i+1, r.value)
		}
	}
	close(pool.tasks)
	pool.wg.Wait()
}
```

```js
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');

class Pool {
  constructor(workers, places, data) {
    this.queue = [];
    this.places = places;
    this.workers = Array.from({ length: workers },
      () => new Worker(__filename, { workerData: data }));
    this.idle = [...this.workers];
  }
  submit(n) {                              // a promise, or null when there is no place
    if (!this.idle.length && this.queue.length === this.places) return null;
    return new Promise((resolve, reject) => {
      this.queue.push({ n, resolve, reject });
      this.next();
    });
  }
  next() {
    if (!this.idle.length || !this.queue.length) return;
    const worker = this.idle.pop(), { n, resolve, reject } = this.queue.shift();
    worker.once('message', ({ value, error }) => {
      if (error) reject(new Error(error)); else resolve(value);
      this.idle.push(worker);              // free again: take the next task
      this.next();
    });
    worker.postMessage(n);
  }
  close() { return Promise.all(this.workers.map((w) => w.terminate())); }
}

async function main() {
  const gate = new Int32Array(new SharedArrayBuffer(4));
  const pool = new Pool(2, 2, gate), futures = [];
  for (let n = 1; n <= 5; n++) {
    const future = pool.submit(n);
    console.log(`task ${n}: ${future ? 'accepted' : 'rejected'}`);
    if (future) futures.push(future);
  }
  Atomics.store(gate, 0, 1);
  Atomics.notify(gate, 0);                 // open the gate for all
  (await Promise.allSettled(futures)).forEach((r, i) =>
    console.log(`result ${i + 1}: ${r.value ?? 'error, ' + r.reason.message}`));
  await pool.close();
}

if (isMainThread) main();
else parentPort.on('message', (n) => {
  Atomics.wait(workerData, 0, 0);          // sleep while the gate is closed
  parentPort.postMessage(n === 4 ? { error: 'bad input' } : { value: n * n });
});
```

```output
task 1: accepted
task 2: accepted
task 3: accepted
task 4: accepted
task 5: rejected
result 1: 1
result 2: 4
result 3: 9
result 4: error, bad input
```

**What differs between the languages.** Java has a complete pool, `ThreadPoolExecutor`. Python has one with the same name, but its queue has no limit, so the program builds its own. C++ has no pool in the standard library. Go needs pools less for the thread cost, because goroutines are cheap, but often as a limit. JavaScript needs workers only for heavy computing.

## What goes wrong
- **A queue without a limit.** Java's `Executors.newFixedThreadPool` has one. When tasks arrive faster than they finish, the queue grows until the memory is full. Before that, each answer comes minutes too late. Set a limit and decide what happens at the limit.
- **Tasks that wait for tasks.** A task submits a second one to the same pool and waits for its result. If all workers do this, nobody is left to run the second ones. This is a [[deadlock]]. Use another pool, or do not wait inside a task.
- **Lost errors.** The error waits in the future. If nobody asks the future, nobody sees it. Log errors inside the task.
- **One pool for everything.** One slow service holds all workers, and requests that do not need it wait too. Give each slow dependency its own limit, see [[bulkhead]].
- **Old thread-local data.** A worker serves many users one after the other. A user name left in a thread-local variable appears in the next request. Clear it in a `finally` block.

| When the queue is full | Fits |
|---|---|
| Refuse with an error (Java: `AbortPolicy`) | Web requests, for example with status 503 |
| The caller runs the task (Java: `CallerRunsPolicy`) | Batch jobs: the caller slows down by itself |
| The caller waits | Pipelines inside one process |

## One level deeper
**Real defaults.** Tomcat uses up to 200 request threads (`maxThreads`). Python's `ThreadPoolExecutor` takes `min(32, processors + 4)` workers. Node.js runs file access and some cryptography on a hidden pool of only 4 threads, which you change with `UV_THREADPOOL_SIZE`. Four slow file reads can therefore hold up a password hash.

**Java's surprising order.** With a core size and a larger maximum size, `ThreadPoolExecutor` fills the **queue** first. It starts threads above the core size only when the queue is full. With an unlimited queue, the maximum never has an effect.

**Work stealing.** One shared queue has one lock. With very many tiny tasks, the workers fight for it. In Java's `ForkJoinPool`, each worker has its own queue with two ends. For tasks that split themselves, the owner takes its newest task, whose data is probably still in the cache. An idle worker steals the oldest one from the other end. So the two seldom meet, and the oldest task is often the largest, so one theft brings much work.

**The subtle point.** Pool size is not only a question of speed. It also protects what lies **behind** the pool. If the database works best with 20 queries at a time, a pool of 200 only moves the waiting line into the database, where each query holds locks and memory. And if threads become nearly free, as with a [[virtual-thread]], you no longer need a pool to save threads. You still need a limit, and a semaphore does that job.

## Check yourself
? Which two problems does a thread pool solve?
! It saves the cost of creating and removing a thread for each task. And it limits how many tasks run at the same time, so a burst cannot overload the machine.

? A machine has 8 cores. How many workers do you take for image resizing, and how many for calls that wait 90% of the time?
! For resizing about 8, because every worker needs a core. For the calls, waiting is 9 times as long as computing, so 8 × (1 + 9) = 80 as a first value. Then measure, and check whether the called service can take 80 calls at once.

? Why is a very long queue not a safe choice?
! It hides the overload. With 200 tasks per second, 10,000 waiting tasks mean 50 seconds of waiting. The callers have given up, but the workers still compute the old answers.

? A service stops answering. The CPU is idle. A thread dump shows that all 50 workers wait in `future.get()`. What happened?
! The workers wait for tasks that were submitted to the same pool. Those tasks sit in the queue, and no worker is free to run them. Move the inner tasks to another pool, or chain the next step without waiting.
