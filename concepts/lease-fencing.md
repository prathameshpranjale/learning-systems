short: A distributed lock gives one machine the right to work. A lease is such a lock with an end time. A fencing token is a growing number that lets the storage refuse an owner that has been replaced.
lessons: distributed-systems/8, caching/14, distributed-systems/17, distributed-systems/7
---
## In plain words
You rent a meeting room from 10 to 11. You fall asleep inside. At 11 the next group gets the room and starts to write on the whiteboard. At 11:20 you wake up, do not look at the clock, and wipe the board to write your own notes. The booking system did nothing wrong. You simply did not know that your time was over.

A **distributed lock** lets one of several machines do a job. A **lease** is a lock that ends by itself after a fixed time, unless the owner renews it. A **fencing token** is a number that grows with every new owner. The resource checks the number and refuses writes from an owner that has already been replaced.

## Why it exists
Inside one process, a [[mutex]] protects shared data. If the process dies, the mutex and the data in memory die together. Between machines this is different: the owner can die while the lock lives on in another machine. Without an end time, everybody waits for ever.

So the lock gets a time limit. This solves the first problem and creates a second one. The lock service cannot tell a dead owner from a slow one. The owner may be stopped by a long garbage collection, a paused virtual machine or a broken network. The lease ends, a second owner starts, and then the first one wakes up. Now two machines believe that they own the lock.

No choice of the time limit removes this. A longer lease makes it rarer, but a real crash then blocks the work for longer.

## How it works
### The lease
1. A client asks the lock service for the lock, for example with a lease of 10 seconds.
2. If the lock is free or its lease is over, the service raises a counter, stores the new owner, and returns the counter as the **token**.
3. The owner renews in the background, for example every 3 seconds.
4. If renewing fails, the owner must stop its work **before** the lease ends.

The lock service must not forget the lock when one server dies. etcd, ZooKeeper and Consul therefore store it on a majority of servers, with [[raft|Raft]] or a similar protocol.

### The fence
1. The owner sends its token with every request to the storage.
2. The storage remembers the highest token that it has seen. A lower token is refused. An equal token is fine, because one owner writes many times.

```seq
Worker A -> Lock: acquire
Lock --> Worker A: token 1
note: A pauses, its lease ends
Worker B -> Lock: acquire
Lock --> Worker B: token 2
Worker B -> Storage: write with token 2
Storage --> Worker B: ok
note: A wakes up
Worker A -> Storage: write with token 1
Storage --> Worker A: refused, 2 was here
```

The storage does not need to know the time or the lease. The order of the numbers is enough. A is refused only after the storage has seen token 2. So B must show its token before it reads. The section "One level deeper" shows why.

## Worked example
A shop has 10 bikes in stock. Two workers book sales. Each one takes the lock (10 seconds), reads the stock, subtracts, and writes the result. A has sold 3 bikes, B has sold 2. The right result is 10 - 3 - 2 = 5.

| Second | Event | Stock without a fence | Stock with a fence |
|---|---|---|---|
| 0 | A gets token 1, reads 10, then stops | 10 | 10 |
| 10 | The lease of A ends | 10 | 10 |
| 11 | B gets token 2, reads 10 | 10 | 10 |
| 12 | B writes 10 - 2 | 8 | 8 |
| 14 | A wakes up, writes 10 - 3 | **7** | 8, A is refused |
| 22 | A gets token 3, reads 8 | | 8 |
| 23 | A writes 8 - 3 | | **5** |

Without the fence, the sale of B is lost, and no program reports an error. With the fence, A learns that it is too late, and starts again with fresh data.

## In code
A simulation of the table above. Time is a plain number, so the pause is always the same. The program runs the story once without the check and once with it.

```python
class Lock:
    def __init__(self):
        self.token, self.until = 0, 0

    def acquire(self, now):
        if now < self.until:
            return None                       # somebody holds the lease
        self.token, self.until = self.token + 1, now + 10
        return self.token

class Storage:
    def __init__(self, fenced):
        self.fenced, self.highest, self.stock = fenced, 0, 10

    def allowed(self, token):                 # an equal token is the same owner
        if self.fenced and token < self.highest:
            return False
        self.highest = max(self.highest, token)
        return True

    def read(self, token):                    # reading also registers the token
        return self.stock if self.allowed(token) else None

    def write(self, token, value):
        if not self.allowed(token):
            return f"refused, {token} < {self.highest}"
        self.stock = value
        return "ok"

for fenced in (False, True):
    print("fencing", "on" if fenced else "off")
    lock, store = Lock(), Storage(fenced)
    a = lock.acquire(0)
    seen_a = store.read(a)                    # A reads, then pauses for 14 s
    print("  t=5  B gets the lock:", "yes" if lock.acquire(5) else "no")
    b = lock.acquire(11)                      # the lease of A ended at 10
    seen_b = store.read(b)
    print("  t=12 B writes:", store.write(b, seen_b - 2))
    result = store.write(a, seen_a - 3)
    print("  t=14 A writes:", result)
    if result != "ok":
        a = lock.acquire(22)                  # start again: new token, new read
        print("  t=23 A writes:", store.write(a, store.read(a) - 3))
    print("  stock:", store.stock)
```

```java
public class Main {
    static class Lock {
        int token = 0, until = 0;

        int acquire(int now) {
            if (now < until) return 0;                 // 0 = somebody holds the lease
            until = now + 10;
            return ++token;
        }
    }

    static class Storage {
        final boolean fenced;
        int highest = 0, stock = 10;
        Storage(boolean fenced) { this.fenced = fenced; }

        boolean allowed(int token) {                   // an equal token is the same owner
            if (fenced && token < highest) return false;
            highest = Math.max(highest, token);
            return true;
        }
        int read(int token) {                          // reading also registers the token
            if (!allowed(token)) throw new IllegalStateException("old token");
            return stock;
        }
        String write(int token, int value) {
            if (!allowed(token)) return "refused, " + token + " < " + highest;
            stock = value;
            return "ok";
        }
    }

    public static void main(String[] args) {
        for (boolean fenced : new boolean[] {false, true}) {
            System.out.println("fencing " + (fenced ? "on" : "off"));
            var lock = new Lock();
            var store = new Storage(fenced);
            int a = lock.acquire(0);
            int seenA = store.read(a);                 // A reads, then pauses for 14 s
            System.out.println("  t=5  B gets the lock: " + (lock.acquire(5) > 0 ? "yes" : "no"));
            int b = lock.acquire(11);                  // the lease of A ended at 10
            int seenB = store.read(b);
            System.out.println("  t=12 B writes: " + store.write(b, seenB - 2));
            String result = store.write(a, seenA - 3);
            System.out.println("  t=14 A writes: " + result);
            if (!result.equals("ok")) {
                a = lock.acquire(22);                  // start again: new token, new read
                System.out.println("  t=23 A writes: " + store.write(a, store.read(a) - 3));
            }
            System.out.println("  stock: " + store.stock);
        }
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <stdexcept>
#include <string>

struct Lock {
    int token = 0, until = 0;
    int acquire(int now) {
        if (now < until) return 0;                     // 0 = somebody holds the lease
        until = now + 10;
        return ++token;
    }
};

struct Storage {
    bool fenced;
    int highest = 0, stock = 10;
    explicit Storage(bool f) : fenced(f) {}

    bool allowed(int token) {                          // an equal token is the same owner
        if (fenced && token < highest) return false;
        highest = std::max(highest, token);
        return true;
    }
    int read(int token) {                              // reading also registers the token
        if (!allowed(token)) throw std::runtime_error("old token");
        return stock;
    }
    std::string write(int token, int value) {
        if (!allowed(token))
            return "refused, " + std::to_string(token) + " < " + std::to_string(highest);
        stock = value;
        return "ok";
    }
};

int main() {
    for (bool fenced : {false, true}) {
        std::cout << "fencing " << (fenced ? "on" : "off") << "\n";
        Lock lock;
        Storage store(fenced);
        int a = lock.acquire(0);
        int seen_a = store.read(a);                    // A reads, then pauses for 14 s
        std::cout << "  t=5  B gets the lock: " << (lock.acquire(5) ? "yes" : "no") << "\n";
        int b = lock.acquire(11);                      // the lease of A ended at 10
        int seen_b = store.read(b);
        std::cout << "  t=12 B writes: " << store.write(b, seen_b - 2) << "\n";
        std::string result = store.write(a, seen_a - 3);
        std::cout << "  t=14 A writes: " << result << "\n";
        if (result != "ok") {
            a = lock.acquire(22);                      // start again: new token, new read
            int fresh = store.read(a);
            std::cout << "  t=23 A writes: " << store.write(a, fresh - 3) << "\n";
        }
        std::cout << "  stock: " << store.stock << "\n";
    }
}
```

```go
package main

import "fmt"

type Lock struct{ token, until int }

func (l *Lock) Acquire(now int) (int, bool) {
	if now < l.until {
		return 0, false // somebody holds the lease
	}
	l.token, l.until = l.token+1, now+10
	return l.token, true
}

type Storage struct {
	fenced         bool
	highest, stock int
}

func (s *Storage) allowed(token int) bool { // an equal token is the same owner
	if s.fenced && token < s.highest {
		return false
	}
	s.highest = max(s.highest, token)
	return true
}

func (s *Storage) Read(token int) (int, bool) { // reading also registers the token
	return s.stock, s.allowed(token)
}

func (s *Storage) Write(token, value int) string {
	if !s.allowed(token) {
		return fmt.Sprintf("refused, %d < %d", token, s.highest)
	}
	s.stock = value
	return "ok"
}

func main() {
	for _, fenced := range []bool{false, true} {
		fmt.Println("fencing", map[bool]string{false: "off", true: "on"}[fenced])
		lock, store := &Lock{}, &Storage{fenced: fenced, stock: 10}
		a, _ := lock.Acquire(0)
		seenA, _ := store.Read(a) // A reads, then pauses for 14 s
		_, ok := lock.Acquire(5)
		fmt.Println("  t=5  B gets the lock:", map[bool]string{false: "no", true: "yes"}[ok])
		b, _ := lock.Acquire(11) // the lease of A ended at 10
		seenB, _ := store.Read(b)
		fmt.Println("  t=12 B writes:", store.Write(b, seenB-2))
		result := store.Write(a, seenA-3)
		fmt.Println("  t=14 A writes:", result)
		if result != "ok" {
			a, _ = lock.Acquire(22) // start again: new token, new read
			fresh, _ := store.Read(a)
			fmt.Println("  t=23 A writes:", store.Write(a, fresh-3))
		}
		fmt.Println("  stock:", store.stock)
	}
}
```

```js
class Lock {
  token = 0;
  until = 0;
  acquire(now) {
    if (now < this.until) return null;      // somebody holds the lease
    this.until = now + 10;
    return ++this.token;
  }
}

class Storage {
  highest = 0;
  stock = 10;
  constructor(fenced) { this.fenced = fenced; }

  allowed(token) {                          // an equal token is the same owner
    if (this.fenced && token < this.highest) return false;
    this.highest = Math.max(this.highest, token);
    return true;
  }
  read(token) {                             // reading also registers the token
    if (!this.allowed(token)) throw new Error('old token');
    return this.stock;
  }
  write(token, value) {
    if (!this.allowed(token)) return `refused, ${token} < ${this.highest}`;
    this.stock = value;
    return 'ok';
  }
}

for (const fenced of [false, true]) {
  console.log('fencing', fenced ? 'on' : 'off');
  const lock = new Lock(), store = new Storage(fenced);
  let a = lock.acquire(0);
  const seenA = store.read(a);              // A reads, then pauses for 14 s
  console.log('  t=5  B gets the lock:', lock.acquire(5) ? 'yes' : 'no');
  const b = lock.acquire(11);               // the lease of A ended at 10
  const seenB = store.read(b);
  console.log('  t=12 B writes:', store.write(b, seenB - 2));
  const result = store.write(a, seenA - 3);
  console.log('  t=14 A writes:', result);
  if (result !== 'ok') {
    a = lock.acquire(22);                   // start again: new token, new read
    console.log('  t=23 A writes:', store.write(a, store.read(a) - 3));
  }
  console.log('  stock:', store.stock);
}
```

```output
fencing off
  t=5  B gets the lock: no
  t=12 B writes: ok
  t=14 A writes: ok
  stock: 7
fencing on
  t=5  B gets the lock: no
  t=12 B writes: ok
  t=14 A writes: refused, 1 < 2
  t=23 A writes: ok
  stock: 5
```

**What differs between the languages.** Not the danger: every runtime can be paused by the operating system. To measure your own lease, use a clock that never jumps: `time.monotonic()` in Python, `System.nanoTime()` in Java, `std::chrono::steady_clock` in C++, `performance.now()` in Node. In Go, `time.Since` uses the monotonic part of a `time.Now()` value. The normal date clock can be set back, see [[clocks]]. But on Linux, the usual monotonic clock stands still while the machine sleeps. After waking up, an old lease can look fresh. This is one more reason to let the storage decide.

## What goes wrong
- **"I check the lease just before I write."** The pause can come between the check and the write. Only a check inside the storage, in the same atomic step as the write, is safe.
- **Release deletes another owner's lock.** A wakes up and deletes the lock, which now belongs to B. Store a random value or the token with the lock, and delete only if it is still yours.
- **The owner counts its time from the reply.** The service started the lease earlier. Count from the moment **before** you sent the request.
- **The token is created but nobody checks it.** A number in a log file protects nothing. The resource itself must refuse.
- **The lock lives in one Redis with a replica.** Redis copies to the replica after it has answered. If the primary dies in between, the new primary does not know the lock, and a second client gets it.

| Choose | When |
|---|---|
| One Redis key with an expiry time | Two owners only waste work, such as building a report twice |
| Lease from etcd or ZooKeeper, plus a token | Two owners damage data, and the storage can compare numbers |
| No lock: unique constraint or version check | All data is in one database, see [[optimistic-locking]] |

## One level deeper
**The token must arrive before the read.** Suppose the storage looks at tokens only on writes. A reads 10 with token 1. Its lease ends, B gets token 2 and also reads 10. Now A writes 7 with token 1. The storage has never seen token 2, so it accepts. Then B writes 8 and destroys the sale of A. Every write followed the rule, and the data is still wrong. The cure: a new owner first **registers** its token at the storage, and only then reads. In the program, `read` does this. A new [[raft|Raft]] leader does the same with its term number: it announces the higher number, and the others refuse the old leader.

**Real sources of tokens.** In etcd, use the revision at which the lock key was created. In ZooKeeper, use the `czxid` of the lock node. Google's Chubby puts such a number into a *sequencer*, a string that the owner sends along. For resources that cannot check one, Chubby also has a *lock-delay*: after a failed owner, the lock stays closed for up to one minute, so that late requests can arrive first. That lowers the risk but does not remove it.

**Kubernetes** components such as the scheduler elect a leader with a `Lease` object. The usual defaults are 15 seconds for the lease, 10 seconds as the limit for renewing, and 2 seconds between attempts. The 5 seconds between 15 and 10 are the safety distance. The documentation of the Go library says openly that it does not guarantee a single active leader. Kubernetes relies on version checks when objects are written.

**Lock or no lock?** If the storage can compare numbers, it already protects the data. The lock then saves useless work, and the fence gives the safety. That sentence is a strong answer in an interview.

## Check yourself
? Why does a distributed lock need an end time?
! The owner can crash or lose its network, and then it can never unlock. The lease ends without its help, so another machine can continue.

? Why does the storage accept a token that is equal to the highest one?
! The same owner usually writes several times with one token. Only a lower number proves that a newer owner exists.

? The target of the work is an external email service that cannot check tokens. What can you do?
! No lock can guarantee a single email. Give each email a fixed ID and let the service ignore repeats, if it supports this. If it does not, choose between a rare duplicate and a rare missing email.

? A nightly job sometimes produces a file with old content. The logs show two leaders for 20 seconds, always after a long garbage collection. What happened, and what do you change?
! The pause was longer than the lease. A second leader started, and the first one woke up and overwrote the new file. A longer lease only makes this rarer. Write each file under a name with the token, and move the pointer to the current file only if the token is not lower.
