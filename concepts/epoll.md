short: With blocking I/O, one thread waits for one connection. epoll is the Linux interface that lets one thread wait for many thousands of sockets and learn which of them have data.
lessons: concurrency/11, concurrency/12, java/14, c-cpp/12
---
## In plain words
A waiter could stand next to one table until the guests have decided. Then the restaurant needs one waiter per table, and most of them only stand there. Or each table gets a button. The waiter rests, a light shows "table 7 and table 12", and the waiter goes only there.

The first way is **blocking I/O**: a thread asks one connection for data and sleeps until something arrives. The second way is **epoll**, a part of the Linux kernel. A program tells it once which connections are interesting. Then one thread sleeps for all of them, and wakes up with a list of those that are ready.

## Why it exists
A server with 20,000 open chat connections has little to do. At any moment, perhaps 50 of them send something. Still, it must notice each one quickly.

**One thread per connection** is simple, but 20,000 threads need stacks, kernel memory and care from the scheduler, and nearly all of them sleep.

**Asking in a loop** needs only one thread. A socket can be **non-blocking**: `read()` returns at once with the error `EAGAIN` if there is no data. But asking 20,000 sockets again and again burns a whole core, also at night.

**`select` and `poll`** were the first better answers. One [[system-call]] asks for many sockets and sleeps until one is ready. But the program hands over the full list on each call, and the kernel looks at every entry. The work grows with the number of **open** connections, although only the **active** ones matter. `select` also cannot handle descriptor numbers of 1024 and above.

## How it works
epoll splits the question into two parts: "what am I interested in" changes rarely, "what is ready" changes all the time. The kernel keeps a list for each.

```graph
node Program 0 0
node Interest list 1 0 store
node Ready list 1 1 queue
node Socket buffers 2 1 store
node Network 3 1
Program -> Interest list: epoll_ctl, once
Network -> Socket buffers: data
Socket buffers -> Ready list: is ready
Ready list -> Program: epoll_wait
```

1. `epoll_create1()` creates an epoll object. The program gets a [[file-descriptor]] for it.
2. `epoll_ctl(ADD)` registers a [[socket]] once. The kernel stores it in a search tree and connects a small callback to the socket.
3. Data arrives from the network. The kernel puts it into the receive buffer of the socket and calls the callback. The callback adds the socket to the **ready list**.
4. `epoll_wait()` returns the sockets from the ready list. If the list is empty, the thread sleeps.
5. The program calls `read()` on these sockets. The data is already there, so it does not have to wait.

Nobody searches through the 20,000 sockets. Each active one reports itself.

### Level and edge
There are two ways to report:

- **Level triggered**, the default: "there **is** data". As long as something is left in the buffer, each `epoll_wait` reports the socket again.
- **Edge triggered**, with the flag `EPOLLET`: "**new** data arrived". You hear it once. If you leave a rest in the buffer, there is no second message until more data comes.

With edge triggering, the rule is therefore: make the socket non-blocking and read until `EAGAIN`.

## Worked example
20,000 connections are open, and 50 have data at each call. The server makes 1,000 calls per second.

| | poll | epoll |
|---|---|---|
| List given to the kernel per call | 20,000 entries × 8 bytes = 160 KB | nothing |
| Sockets the program must check after it | 20,000 | 50 |
| Sockets the kernel looks at per call | 20,000 | 50 |
| Sockets the kernel looks at per second | 20,000,000 | 50,000 |
| If one look costs 20 ns | 0.4 s, 40% of a core | 0.001 s, 0.1% of a core |

The 20 ns are an assumption. The ratio of 400 is not: it is open connections divided by active ones. This also shows when epoll brings little. With 20 connections that are all busy, both look at the same 20 sockets.

## In code
The interface exists only on Linux, so this is a simulation of the kernel side: buffers, interest list and ready list. 1,000 sockets are registered, and 3,000 bytes arrive for socket 7. The program reads at most 1,024 bytes at a time, in three styles. When nothing is ready, `wait` returns an empty list and the run ends. The real `epoll_wait` would sleep there. The number for poll is simply the same count of waits × 1,000 sockets. It compares the work, not the behaviour: poll is always level triggered.

```python
AGAIN = -1                                    # "nothing now, try later"

class Kernel:
    def __init__(self):
        self.buffer, self.interest, self.ready, self.looks = {}, {}, [], 0

    def add(self, fd, edge):                  # epoll_ctl: once per socket
        self.buffer[fd], self.interest[fd] = 0, edge

    def deliver(self, fd, size):              # the network card brought data
        self.buffer[fd] += size
        if fd not in self.ready: self.ready.append(fd)

    def wait(self):                           # epoll_wait: looks only at the ready list
        candidates, self.ready, events = self.ready, [], []
        for fd in candidates:
            self.looks += 1
            if self.buffer[fd] == 0: continue
            events.append(fd)
            if not self.interest[fd]: self.ready.append(fd)    # level: check it again next time
        return events

    def read(self, fd, limit):
        if self.buffer[fd] == 0: return AGAIN
        size = min(limit, self.buffer[fd])
        self.buffer[fd] -= size
        return size

def run(name, edge, drain):
    k, sizes, waits = Kernel(), [], 1
    for fd in range(1000): k.add(fd, edge)
    k.deliver(7, 3000)
    while events := k.wait():
        waits += 1
        for fd in events:
            while (size := k.read(fd, 1024)) != AGAIN:
                sizes.append(size)
                if not drain: break           # one read per event
    print(f"{name}: read {' '.join(map(str, sizes))}, left {k.buffer[7]}")
    print(f"  {waits} waits, epoll looked at {k.looks} sockets, poll would look at {waits * 1000}")

run("level, one read", False, False)
run("edge, one read", True, False)
run("edge, until EAGAIN", True, True)
```

```java
import java.util.*;
import java.util.stream.Collectors;

public class Main {
    static final int AGAIN = -1;                       // "nothing now, try later"

    static class Kernel {
        final Map<Integer, Integer> buffer = new HashMap<>();
        final Map<Integer, Boolean> interest = new HashMap<>();
        Set<Integer> ready = new LinkedHashSet<>();
        int looks = 0;

        void add(int fd, boolean edge) {               // epoll_ctl: once per socket
            buffer.put(fd, 0);
            interest.put(fd, edge);
        }
        void deliver(int fd, int size) {               // the network card brought data
            buffer.merge(fd, size, Integer::sum);
            ready.add(fd);
        }
        List<Integer> await() {                        // epoll_wait: only the ready list
            var candidates = ready;
            ready = new LinkedHashSet<>();
            var events = new ArrayList<Integer>();
            for (int fd : candidates) {
                looks++;
                if (buffer.get(fd) == 0) continue;
                events.add(fd);
                if (!interest.get(fd)) ready.add(fd);  // level: check it again next time
            }
            return events;
        }
        int read(int fd, int limit) {
            int size = Math.min(limit, buffer.get(fd));
            if (size == 0) return AGAIN;
            buffer.merge(fd, -size, Integer::sum);
            return size;
        }
    }

    static void run(String name, boolean edge, boolean drain) {
        var k = new Kernel();
        var sizes = new ArrayList<Integer>();
        for (int fd = 0; fd < 1000; fd++) k.add(fd, edge);
        k.deliver(7, 3000);
        int waits = 1;
        for (var events = k.await(); !events.isEmpty(); events = k.await(), waits++)
            for (int fd : events)
                for (int size; (size = k.read(fd, 1024)) != AGAIN; ) {
                    sizes.add(size);
                    if (!drain) break;                 // one read per event
                }
        String list = sizes.stream().map(String::valueOf).collect(Collectors.joining(" "));
        System.out.println(name + ": read " + list + ", left " + k.buffer.get(7));
        System.out.println("  " + waits + " waits, epoll looked at " + k.looks
            + " sockets, poll would look at " + waits * 1000);
    }

    public static void main(String[] args) {
        run("level, one read", false, false);
        run("edge, one read", true, false);
        run("edge, until EAGAIN", true, true);
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <string>
#include <utility>
#include <vector>

constexpr int AGAIN = -1;                              // "nothing now, try later"

struct Socket { int buffer = 0; bool edge = false; bool listed = false; };

struct Kernel {
    std::vector<Socket> sockets;                       // the index is the descriptor
    std::vector<int> ready;
    int looks = 0;

    void add(bool edge) { sockets.push_back({0, edge, false}); }   // epoll_ctl: once per socket

    void enqueue(int fd) {
        if (!std::exchange(sockets[fd].listed, true)) ready.push_back(fd);
    }
    void deliver(int fd, int size) {                   // the network card brought data
        sockets[fd].buffer += size;
        enqueue(fd);
    }
    std::vector<int> wait() {                          // epoll_wait: only the ready list
        std::vector<int> events;
        for (int fd : std::exchange(ready, {})) {
            looks++;
            sockets[fd].listed = false;
            if (sockets[fd].buffer == 0) continue;
            events.push_back(fd);
            if (!sockets[fd].edge) enqueue(fd);        // level: check it again next time
        }
        return events;
    }
    int read(int fd, int limit) {
        int size = std::min(limit, sockets[fd].buffer);
        sockets[fd].buffer -= size;
        return size == 0 ? AGAIN : size;
    }
};

void run(const std::string& name, bool edge, bool drain) {
    Kernel k;
    for (int fd = 0; fd < 1000; fd++) k.add(edge);
    k.deliver(7, 3000);
    std::cout << name << ": read";
    int waits = 1;
    for (auto events = k.wait(); !events.empty(); events = k.wait(), waits++)
        for (int fd : events)
            for (int size; (size = k.read(fd, 1024)) != AGAIN;) {
                std::cout << " " << size;
                if (!drain) break;                     // one read per event
            }
    std::cout << ", left " << k.sockets[7].buffer << "\n  " << waits << " waits, epoll looked at "
              << k.looks << " sockets, poll would look at " << waits * 1000 << "\n";
}

int main() {
    run("level, one read", false, false);
    run("edge, one read", true, false);
    run("edge, until EAGAIN", true, true);
}
```

```go
package main

import "fmt"

const again = -1 // "nothing now, try later"

type socket struct {
	buffer       int
	edge, listed bool
}

type Kernel struct {
	sockets []socket // the index is the descriptor
	ready   []int
	looks   int
}

// Add is epoll_ctl: once per socket
func (k *Kernel) Add(edge bool) { k.sockets = append(k.sockets, socket{edge: edge}) }

func (k *Kernel) enqueue(fd int) {
	if s := &k.sockets[fd]; !s.listed {
		s.listed = true
		k.ready = append(k.ready, fd)
	}
}

// Deliver: the network card brought data
func (k *Kernel) Deliver(fd, size int) {
	k.sockets[fd].buffer += size
	k.enqueue(fd)
}

// Wait is epoll_wait: it looks only at the ready list
func (k *Kernel) Wait() (events []int) {
	candidates := k.ready
	k.ready = nil
	for _, fd := range candidates {
		k.looks++
		s := &k.sockets[fd]
		s.listed = false
		if s.buffer == 0 {
			continue
		}
		events = append(events, fd)
		if !s.edge {
			k.enqueue(fd) // level: check it again next time
		}
	}
	return events
}

func (k *Kernel) Read(fd, limit int) int {
	size := min(limit, k.sockets[fd].buffer)
	if size == 0 {
		return again
	}
	k.sockets[fd].buffer -= size
	return size
}

func run(name string, edge, drain bool) {
	k := &Kernel{}
	for fd := 0; fd < 1000; fd++ {
		k.Add(edge)
	}
	k.Deliver(7, 3000)
	fmt.Print(name, ": read")
	waits := 1
	for events := k.Wait(); len(events) > 0; events = k.Wait() {
		waits++
		for _, fd := range events {
			for size := k.Read(fd, 1024); size != again; size = k.Read(fd, 1024) {
				fmt.Print(" ", size)
				if !drain { // one read per event
					break
				}
			}
		}
	}
	fmt.Printf(", left %d\n", k.sockets[7].buffer)
	fmt.Printf("  %d waits, epoll looked at %d sockets, poll would look at %d\n",
		waits, k.looks, waits*1000)
}

func main() {
	run("level, one read", false, false)
	run("edge, one read", true, false)
	run("edge, until EAGAIN", true, true)
}
```

```js
const AGAIN = -1;                             // "nothing now, try later"

class Kernel {
  constructor() {
    this.buffer = new Map(); this.interest = new Map(); this.ready = new Set(); this.looks = 0;
  }
  add(fd, edge) { this.buffer.set(fd, 0); this.interest.set(fd, edge); } // epoll_ctl: once

  deliver(fd, size) {                         // the network card brought data
    this.buffer.set(fd, this.buffer.get(fd) + size);
    this.ready.add(fd);
  }
  wait() {                                    // epoll_wait: looks only at the ready list
    const candidates = this.ready, events = [];
    this.ready = new Set();
    for (const fd of candidates) {
      this.looks++;
      if (this.buffer.get(fd) === 0) continue;
      events.push(fd);
      if (!this.interest.get(fd)) this.ready.add(fd);   // level: check it again next time
    }
    return events;
  }
  read(fd, limit) {
    const size = Math.min(limit, this.buffer.get(fd));
    if (size === 0) return AGAIN;
    this.buffer.set(fd, this.buffer.get(fd) - size);
    return size;
  }
}

function run(name, edge, drain) {
  const k = new Kernel(), sizes = [];
  for (let fd = 0; fd < 1000; fd++) k.add(fd, edge);
  k.deliver(7, 3000);
  let waits = 1;
  for (let events = k.wait(); events.length; events = k.wait(), waits++) {
    for (const fd of events) {
      let size;
      while ((size = k.read(fd, 1024)) !== AGAIN) {
        sizes.push(size);
        if (!drain) break;                    // one read per event
      }
    }
  }
  console.log(`${name}: read ${sizes.join(' ')}, left ${k.buffer.get(7)}`);
  console.log(`  ${waits} waits, epoll looked at ${k.looks} sockets, ` +
    `poll would look at ${waits * 1000}`);
}

run('level, one read', false, false);
run('edge, one read', true, false);
run('edge, until EAGAIN', true, true);
```

```output
level, one read: read 1024 1024 952, left 0
  4 waits, epoll looked at 4 sockets, poll would look at 4000
edge, one read: read 1024, left 1976
  2 waits, epoll looked at 1 sockets, poll would look at 2000
edge, until EAGAIN: read 1024 1024 952, left 0
  2 waits, epoll looked at 1 sockets, poll would look at 2000
```

**What differs between the languages.** You seldom call epoll yourself. Python offers it as `select.epoll`, and in a portable way as `selectors`. Java has `Selector`. Go hides it completely: you write blocking code, and the runtime parks the goroutine and uses epoll below. Node.js uses it through the library libuv. In C and C++ you call the Linux functions directly or take a library such as Asio.

## What goes wrong
- **Edge triggered and only one read.** The second run shows it: 1,976 bytes stay in the buffer and nobody is told. The connection hangs until the client sends more. Read until `EAGAIN`, or use level triggering.
- **A blocking socket in the loop.** "Read until there is nothing" on a blocking socket puts the thread to sleep at the last read. All other connections then wait too. Set `O_NONBLOCK`, also with level triggering: in rare cases a socket is reported as ready and the read would still wait.
- **Always interested in writing.** A socket is nearly always ready for writing, so level-triggered `epoll_wait` returns at once, again and again, and one core runs at 100%. Register `EPOLLOUT` only after a write returned `EAGAIN`, and remove it afterwards.
- **Slow work in the loop.** While one thread computes for 200 ms, nobody calls `epoll_wait`. Give such work to a [[thread-pool]].

| Choose | When |
|---|---|
| Blocking threads | Up to some hundred connections, simple code |
| epoll in a framework | Many connections that are mostly idle |
| Goroutines or a [[virtual-thread]] | Many connections, and you want to write simple blocking code |

## One level deeper
**Ready is not finished.** epoll tells you that a read will not wait. Your thread still copies the data itself. In a **completion** model you hand over a buffer, and the system reports when it is filled. Windows has this with I/O completion ports, and Linux with **io_uring** since version 5.1.

**Files on disk do not fit.** `epoll_ctl` refuses a regular file with the error `EPERM`. For the kernel, a file is always "ready", even if the disk needs 10 ms. This is why event loops send file access to a few helper threads.

**A closed socket can stay registered.** epoll watches the open file behind the number, not the number itself. If a copy of the descriptor exists, for example in a child process, then `close()` does not remove the registration, and events for a closed number appear. Remove it with `epoll_ctl(DEL)` first.

**Several threads on one epoll object.** Two threads may get the same socket and read parts of one message in a mixed order. With level triggering, this happens while data is left. With edge triggering, it happens when more data arrives while the first thread is still reading. The flag `EPOLLONESHOT` turns a socket off after one event, until the thread turns it on again. Many servers avoid the problem: one [[event-loop]] with its own epoll object per core.

**Cost.** Each registered socket needs about 160 bytes in the kernel for epoll. The socket buffers and your own data per connection are far larger, and they usually set the limit.

## Check yourself
? What is the difference between a blocking and a non-blocking read?
! If no data is there, a blocking read puts the thread to sleep. A non-blocking read returns at once with `EAGAIN`, and the program can do something else.

? Why does epoll scale better than poll?
! With poll, the kernel checks the full list on every call. With epoll, the sockets are registered once, and each one that gets data puts itself on the ready list. The cost follows the active connections, not the open ones.

? Is a server with epoll always faster than one with threads?
! No. For a few busy connections, there is no gain, because nearly all sockets are active. epoll wins when many connections are open and most of them are idle.

? Short messages always work. With long ones, the server sometimes stops in the middle, until the client sends something else. What do you suspect?
! Edge triggering with only one read per event. A short message is read completely. A long one leaves a rest in the buffer, and no new event comes for it. Read in a loop until `EAGAIN`.
