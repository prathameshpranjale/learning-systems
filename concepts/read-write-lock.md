short: A lock with two modes. Any number of threads may hold it for reading at the same time, but a writer must be alone. It helps when reads are many and long, and writes are rare.
lessons: concurrency/8, concurrency/20, java/11, concurrency/3
---
## In plain words
Think of a notice board in an office. Ten people can read it together, and nobody disturbs anybody. When somebody wants to change the notices, the readers must step back first. During the change nobody may look, because half of the text is old and half is new.

A **readers-writer lock** makes this rule for threads. It can be held in **shared mode** by any number of readers, or in **exclusive mode** by exactly one writer, but never in both modes at once.

## Why it exists
Two threads that only read the same data cannot harm each other. A [[race-condition]] needs at least one write. A plain [[mutex]] does not know this. It lets one thread in, even if all of them only want to look.

Take a table of prices in memory. A lookup walks through a list and needs 200 µs. Sixteen threads look things up all the time, and the table changes once per minute. With a mutex, the lookups stand in one line: at most 5,000 per second, however many cores you have. With a readers-writer lock, sixteen cores can give up to about 80,000 per second.

## How it works
The state is small: the number of readers inside, a flag for a writer inside, and usually the number of waiting writers.

| Wants | Nobody inside | Readers inside | Writer inside |
|---|---|---|---|
| Read lock | enters | enters (but see below) | waits |
| Write lock | enters | waits | waits |

1. **Read lock**: wait while a writer is inside. Then add 1 to the readers.
2. **Read unlock**: subtract 1. The last reader wakes a waiting writer.
3. **Write lock**: wait until there is no reader and no writer. Then set the flag.
4. **Write unlock**: clear the flag, and wake the waiting threads.

### Who goes first?
Readers R1 and R2 are inside, and writer W waits. Now reader R3 arrives. Should it enter?

- **Reader preference**: yes. Reads stay fast, but if a new reader always arrives before the last one leaves, W waits forever. This is [[lock-ordering-livelock|starvation]].
- **Writer preference**: no. R3 waits behind W. Now an endless line of writers can starve the readers.
- **Fair**: everybody enters in the order of arrival. Readers that stand next to each other enter together. Nobody starves, but fewer readers overlap.

```timeline
unit ms
R1: 0-6 reads
R2: 2-9 reads
W: 4-9! waits; 9-12 writes
R3: 5-12 waits behind W; 12-16 reads
```

The picture shows writer preference. R3 could have read from 5 ms on without harm, but then W might never see zero readers.

## Worked example
Does the lock pay for itself? Suppose that taking and giving back a lock costs 0.1 µs, and that four threads read without a pause. The work inside takes T.

A mutex allows one reader at a time: 1 / (T + 0.1 µs) reads per µs. With a readers-writer lock the work runs in parallel, but each lock and unlock still changes one shared counter. Only one core can do that at a time. So the limit is the smaller of 4 / (T + 0.1) and 1 / 0.1.

| T | Mutex, reads per second | Readers-writer lock, at most | Gain |
|---|---|---|---|
| 100 µs | 10,000 | 40,000 | 4.0 times |
| 1 µs | 0.91 million | 3.6 million | 4.0 times |
| 0.02 µs (one map lookup) | 8.3 million | 10 million | 1.2 times |

This is a model with friendly numbers. In reality the counter costs more when several cores fight for it. For very short work this lock is therefore often **slower** than a mutex.

## In code
Three readers take the lock and stay inside until all three are there. With a mutex this would hang forever. While they are inside, a writer tries to enter. Then two writers and three readers work on a pair of numbers that must always be equal.

Python has no such lock in its standard library, so the program builds one with writer preference. JavaScript has none either. Its version works with async tasks, and `await` in the middle of a write gives the others a chance to look.

```python
import threading

class ReadWriteLock:
    def __init__(self):
        self.changed = threading.Condition()
        self.readers = self.waiting_writers = 0
        self.writing = False

    def lock_read(self):
        with self.changed:
            # a waiting writer goes first
            self.changed.wait_for(lambda: not self.writing and not self.waiting_writers)
            self.readers += 1

    def unlock_read(self):
        with self.changed:
            self.readers -= 1
            self.changed.notify_all()

    def try_lock_write(self):               # never waits, so it never blocks new readers
        with self.changed:
            if self.writing or self.readers: return False
            self.writing = True
            return True

    def lock_write(self):
        with self.changed:
            self.waiting_writers += 1
            self.changed.wait_for(lambda: not self.writing and not self.readers)
            self.waiting_writers -= 1
            self.writing = True

    def unlock_write(self):
        with self.changed:
            self.writing = False
            self.changed.notify_all()

rw = ReadWriteLock()
meet, pair, torn = threading.Barrier(4), [0, 0], []

def visitor():
    rw.lock_read()
    meet.wait()                         # returns only when all three are inside
    meet.wait()                         # stay until the main thread has tried
    rw.unlock_read()

def writer():
    for _ in range(500):
        rw.lock_write()
        pair[0] += 1                    # between these lines the pair is wrong
        pair[1] += 1
        rw.unlock_write()

def reader():
    for _ in range(500):
        rw.lock_read()
        if pair[0] != pair[1]: torn.append(1)
        rw.unlock_read()

def start(*jobs):
    threads = [threading.Thread(target=job) for job in jobs]
    for t in threads: t.start()
    return threads

visitors = start(visitor, visitor, visitor)
meet.wait()
print("3 readers inside together: yes")
print("a writer can enter now:", "yes" if rw.try_lock_write() else "no")
meet.wait()
for t in visitors: t.join()
for t in start(writer, reader, reader, writer, reader): t.join()
print("pair:", *pair, "half-written pairs seen:", len(torn))
```

```java
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.locks.ReentrantReadWriteLock;
import java.util.stream.Stream;

public class Main {
    static final ReentrantReadWriteLock rw = new ReentrantReadWriteLock();
    static int a = 0, b = 0;                        // guarded by rw
    static final AtomicInteger torn = new AtomicInteger();

    static void writer() {
        for (int i = 0; i < 500; i++) {
            rw.writeLock().lock();
            try { a++; b++; } finally { rw.writeLock().unlock(); }
        }
    }
    static void reader() {
        for (int i = 0; i < 500; i++) {
            rw.readLock().lock();
            try { if (a != b) torn.incrementAndGet(); } finally { rw.readLock().unlock(); }
        }
    }

    public static void main(String[] args) throws InterruptedException {
        var inside = new CountDownLatch(3);
        var leave = new CountDownLatch(1);
        Runnable visitor = () -> {
            rw.readLock().lock();
            try { inside.countDown(); leave.await(); }
            catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            finally { rw.readLock().unlock(); }
        };
        for (int i = 0; i < 3; i++) new Thread(visitor).start();
        inside.await();                             // returns only when all three are inside
        System.out.println("3 readers inside together: yes");
        System.out.println("a writer can enter now: " + (rw.writeLock().tryLock() ? "yes" : "no"));
        leave.countDown();

        Runnable w = Main::writer, r = Main::reader;
        var threads = Stream.of(w, r, r, w, r).map(Thread::new).toList();
        threads.forEach(Thread::start);
        for (var t : threads) t.join();
        System.out.println("pair: " + a + " " + b + " half-written pairs seen: " + torn);
    }
}
```

```cpp
#include <atomic>
#include <iostream>
#include <latch>
#include <mutex>
#include <shared_mutex>
#include <thread>
#include <vector>

int main() {
    std::shared_mutex rw;
    int a = 0, b = 0;                               // guarded by rw
    std::atomic<int> torn = 0;

    std::latch inside(3), leave(1);
    std::vector<std::thread> visitors;
    for (int i = 0; i < 3; i++) visitors.emplace_back([&] {
        std::shared_lock lock(rw);                  // shared mode
        inside.count_down();
        leave.wait();
    });
    inside.wait();                                  // returns only when all three are inside
    std::cout << "3 readers inside together: yes\n";
    {
        std::unique_lock attempt(rw, std::try_to_lock);     // exclusive mode
        std::cout << "a writer can enter now: " << (attempt ? "yes" : "no") << "\n";
    }
    leave.count_down();
    for (auto& t : visitors) t.join();

    auto writer = [&] {
        for (int i = 0; i < 500; i++) { std::unique_lock lock(rw); a++; b++; }
    };
    auto reader = [&] {
        for (int i = 0; i < 500; i++) { std::shared_lock lock(rw); if (a != b) torn++; }
    };
    std::vector<std::thread> threads;
    for (int i = 0; i < 2; i++) threads.emplace_back(writer);
    for (int i = 0; i < 3; i++) threads.emplace_back(reader);
    for (auto& t : threads) t.join();
    std::cout << "pair: " << a << " " << b << " half-written pairs seen: " << torn << "\n";
}
```

```go
package main

import (
	"fmt"
	"sync"
	"sync/atomic"
)

func main() {
	var rw sync.RWMutex
	a, b := 0, 0 // guarded by rw
	var torn atomic.Int64

	var inside, visitors, all sync.WaitGroup
	leave := make(chan struct{})
	inside.Add(3)
	for range 3 {
		visitors.Go(func() {
			rw.RLock()
			defer rw.RUnlock()
			inside.Done()
			<-leave
		})
	}
	inside.Wait() // returns only when all three are inside
	fmt.Println("3 readers inside together: yes")
	answer := "no"
	if rw.TryLock() {
		answer = "yes"
	}
	fmt.Println("a writer can enter now:", answer)
	close(leave)
	visitors.Wait()

	writer := func() { rw.Lock(); a++; b++; rw.Unlock() }
	reader := func() {
		rw.RLock()
		if a != b {
			torn.Add(1)
		}
		rw.RUnlock()
	}
	for _, step := range []func(){writer, reader, reader, writer, reader} {
		all.Go(func() {
			for range 500 {
				step()
			}
		})
	}
	all.Wait()
	fmt.Println("pair:", a, b, "half-written pairs seen:", torn.Load())
}
```

```js
class ReadWriteLock {
  constructor() { this.readers = this.waitingWriters = 0; this.writing = false; this.asleep = []; }

  wait() { return new Promise(wake => this.asleep.push(wake)); }
  wakeAll() { this.asleep.splice(0).forEach(wake => wake()); }

  async lockRead() {
    while (this.writing || this.waitingWriters) await this.wait();  // a waiting writer goes first
    this.readers++;
  }
  unlockRead() { this.readers--; this.wakeAll(); }

  tryLockWrite() { return this.writing || this.readers > 0 ? false : (this.writing = true); }
  async lockWrite() {
    this.waitingWriters++;
    while (!this.tryLockWrite()) await this.wait();
    this.waitingWriters--;
  }
  unlockWrite() { this.writing = false; this.wakeAll(); }
}

const rw = new ReadWriteLock(), pause = () => new Promise(setImmediate);
let a = 0, b = 0, torn = 0;

async function writer() {
  for (let i = 0; i < 500; i++) {
    await rw.lockWrite();
    a++;
    await pause();                       // other tasks run while the pair is wrong
    b++;
    rw.unlockWrite();
  }
}
async function reader() {
  for (let i = 0; i < 500; i++) {
    await rw.lockRead();
    if (a !== b) torn++;
    await pause();
    rw.unlockRead();
  }
}

async function main() {
  await Promise.all([rw.lockRead(), rw.lockRead(), rw.lockRead()]); // three readers, all inside
  console.log('3 readers inside together: yes');
  console.log('a writer can enter now:', rw.tryLockWrite() ? 'yes' : 'no');
  for (let i = 0; i < 3; i++) rw.unlockRead();
  await Promise.all([writer(), reader(), reader(), writer(), reader()]);
  console.log('pair:', a, b, 'half-written pairs seen:', torn);
}
main();
```

```output
3 readers inside together: yes
a writer can enter now: no
pair: 1000 1000 half-written pairs seen: 0
```

**What differs between the languages.** Java's lock is reentrant: the thread that holds it may take it again. It is not fair unless you write `new ReentrantReadWriteLock(true)`. `sync.RWMutex` in Go and `std::shared_mutex` are not reentrant. In Go, a waiting `Lock` blocks new readers, so a goroutine that calls `RLock` twice can hang when a writer arrives in between. C++ leaves the preference to the implementation.

## What goes wrong
- **Upgrade from read to write.** A thread holds the read lock, sees that a value is missing, and asks for the write lock. The writer part waits until all readers are gone, and the thread itself is one of them: a [[deadlock]]. Release the read lock, take the write lock, and **check again**, because another thread may have filled the value in between.
- **A "read" that writes.** `get` on an [[lru]] cache moves the entry to the front. Under a read lock, several threads then change the list at once and break it. Use the exclusive mode, or another design.
- **One slow reader stops everybody.** A report holds the read lock for 2 seconds. A writer arrives and waits. New readers wait behind it. Copy what you need, unlock, then do the slow work.
- **No gain, more cost.** The critical section is a single map lookup. Measure first. A plain mutex is often faster there.

| Choose | When |
|---|---|
| Mutex | The work inside is short, or writes are common |
| Readers-writer lock | Reads are long and at least ten times as common as writes |
| Immutable copy behind one atomic pointer | Reads are very common, and a complete copy per write is affordable |

## One level deeper
**The counter is the bottleneck.** Readers do not block each other, but every one of them writes to the reader count. That [[cache-line]] travels from core to core, and each move costs tens of nanoseconds. So more readers can even make short reads slower.

**One number is enough.** Go's `RWMutex` keeps the reader count in one atomic number. `RLock` adds 1 and is usually done. A writer subtracts 2^30, so the number becomes negative. A new reader sees this after its own add and goes to sleep. So "add me" and "is a writer there?" are one atomic step.

**Reading without writing.** Several designs remove the shared counter:

- `StampedLock` in Java has an **optimistic read**. It takes a version number, copies the fields, and checks that the number is unchanged. If a writer came in between, the reader tries again or takes the real lock.
- **RCU** (read-copy-update) in the Linux kernel lets readers run with almost no cost. A writer makes a changed copy, swaps a pointer, and frees the old version only after all earlier readers are finished.
- Databases use [[mvcc]]. A writer creates a new version of the row, and readers continue with the old one.

**Real defaults.** The rwlock of glibc prefers readers by default, so writers can starve under steady reading. In Linux, `mmap_lock` protects the memory map of a process and is a readers-writer lock. A page fault took it for reading, and `mmap` takes it for writing, so programs with many threads waited there. Since version 6.4, the kernel can handle a growing share of page faults with a smaller lock per memory area.

**Downgrade is allowed.** In Java, a thread that holds the write lock may take the read lock and then release the write lock. It continues to read its own change, and no other writer can come in between.

## Check yourself
? Who may be inside at the same time?
! Any number of readers, or exactly one writer. Never a reader together with a writer, and never two writers.

? Why can a readers-writer lock be slower than a mutex, although readers run in parallel?
! Each reader changes the shared reader count twice. The cores pass this cache line around, and the lock itself needs more instructions. If the work inside takes only some nanoseconds, this cost is larger than the gain.

? Two threads hold the read lock, and both now ask for the write lock without releasing. What happens?
! Each one waits until the other stops reading. Neither will, so it is a deadlock. The fix is to release the read lock first, take the write lock, and check the condition again.

? Reads normally take 1 ms. Every few minutes all of them take 3 seconds. The data is protected by a lock with writer preference. What do you look for?
! A reader that holds the lock for about 3 seconds, such as an export, and a writer that arrives during that time. The writer waits for the slow reader, and all new readers wait behind the writer. Shorten the slow read by copying the data out, or use immutable snapshots.
