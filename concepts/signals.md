short: A signal is a small numbered notice from the kernel or another process, such as "please stop" or "a child has ended". The program can handle, ignore or block most signals, but never SIGKILL.
lessons: linux/19, linux/2, linux/13, linux/12
---
## In plain words
A cook works in a kitchen, and on the wall there is a panel with small lamps. Each lamp has one meaning: "a delivery is here", "close the kitchen". Somebody outside presses a button, and a lamp goes on. The cook looks at the panel at the next good moment and reacts. If the button is pressed five times before the cook looks, there is still only one lamp.

A **signal** is such a lamp for a [[process]]: a small number that the kernel marks as "arrived", and that interrupts the normal flow of the program. It says **that** something happened, with nearly no details.

## Why it exists
A program that computes for an hour does not read the keyboard. How can you stop it with Ctrl+C? A server waits for network data. How does it learn that the machine will shut down, or that a child process has ended?

Without signals, each program would have to ask again and again: "is there news?" That costs time, and a badly written program would never ask. You would also have no way to end it.

So the kernel must be able to interrupt a program from the outside. It must also have one way to end a process that does not cooperate.

## How it works
```seq
Operator -> Kernel: kill(4321, SIGTERM)
note: allowed? same user or root
Kernel -> Process 4321: set bit in "pending"
note: the process next returns from kernel to user code
Kernel -> Process 4321: run the handler
Process 4321 -> Kernel: handler has ended
note: the program continues where it was
```

1. **Send.** The call `kill(pid, number)` only sends. Despite its name, it does not have to end anything. The kernel itself sends signals too, for example after an illegal memory access (SIGSEGV).
2. **Pending.** The kernel sets one bit in the process. If the process sleeps in a wait that may be interrupted, it wakes up.
3. **Check the mask.** Each thread has a set of **blocked** signals. A blocked signal stays pending until it is unblocked.
4. **Deliver.** Just before the process returns to its own code, the kernel acts: it calls the **handler** that the program registered, ignores the signal, or does the default action. For many signals, the default is to end the process.

| Signal | Number on x86 and ARM | Meaning | Can be handled? |
|---|---|---|---|
| SIGHUP | 1 | Terminal closed. For servers often "read the configuration again" | Yes |
| SIGINT | 2 | Ctrl+C | Yes |
| SIGKILL | 9 | End now | **No** |
| SIGTERM | 15 | Please end. The default of `kill` | Yes |
| SIGCHLD | 17 | A child has ended. Ignored by default | Yes |
| SIGSTOP | 19 | Pause | **No** |

SIGKILL needs no cooperation, because the kernel ends the process itself. For the same reason, the program gets no chance to save data or to remove its lock file.

## Worked example
A process has blocked SIGHUP and SIGCHLD for a moment. In this time, one SIGHUP arrives, and three children end.

Signal number n uses bit n - 1. The masks in hexadecimal:

| Event | Pending | Why |
|---|---|---|
| Start | 0 | |
| SIGHUP (1) | 1 | Bit 0 |
| SIGCHLD (17) | 10001 | Bit 16 has the value 10000 |
| SIGCHLD again | 10001 | The bit is already set |
| SIGCHLD again | 10001 | The bit is already set |
| Unblock | 0 | Two handlers run, one time each |

Three children ended, but the SIGCHLD handler runs **once**. If it calls wait only once, two zombies remain. So it must repeat until there is nothing to collect: `waitpid(-1, &status, WNOHANG)`.

You can read these masks on a real system. `/proc/PID/status` has the lines `SigBlk` (blocked), `SigIgn` (ignored) and `SigCgt` (has a handler). If `SigCgt` is `0000000000004002`, then bits 1 and 14 are set, so the program handles signals 2 and 15.

## In code
This is a **simulation** of the masks in the kernel. The first process does the steps from the example. Then it gets a SIGKILL. The second process has no handler for SIGTERM.

```python
HUP, KILL, TERM, CHLD = 1, 9, 15, 17

class Process:
    def __init__(self, handlers):
        self.handlers, self.pending, self.blocked, self.end = handlers, 0, 0, 0

    def block(self, *signals):
        self.blocked = 0
        for n in signals:
            if n != KILL:                       # the kernel ignores this wish
                self.blocked |= 1 << (n - 1)
        self.deliver()

    def send(self, n):
        self.pending |= 1 << (n - 1)            # a bit, not a counter
        self.deliver()

    def deliver(self):
        for n in range(1, 32):
            bit = 1 << (n - 1)
            if self.pending & ~self.blocked & bit:
                self.pending &= ~bit
                if n in self.handlers:
                    self.handlers[n]()
                elif n != CHLD:                 # SIGCHLD is ignored by default
                    self.end = n

ended, calls = 3, 0

def on_child():
    global ended, calls
    calls += 1
    while ended:                                # collect all, not only one
        ended -= 1

p = Process({HUP: lambda: print("reload"), CHLD: on_child})
p.block(HUP, CHLD, KILL)
print(f"blocked {p.blocked:x}")
for n in (HUP, CHLD, CHLD, CHLD):
    p.send(n)
print(f"pending {p.pending:x}")
p.block()
print(f"SIGCHLD sent 3, handled {calls}, zombies left {ended}")
p.block(TERM, KILL)
p.send(TERM)
print(f"pending {p.pending:x}, ended by {p.end}")
p.send(KILL)
print("ended by", p.end)
q = Process({})
q.send(TERM)
print("no handler: ended by", q.end, "and the shell shows", 128 + q.end)
```

```java
import java.util.Map;

public class Main {
    static final int HUP = 1, KILL = 9, TERM = 15, CHLD = 17;
    static int ended = 3, calls = 0;

    static class Process {
        final Map<Integer, Runnable> handlers;
        int pending, blocked, end;
        Process(Map<Integer, Runnable> handlers) { this.handlers = handlers; }

        void block(int... signals) {
            blocked = 0;
            for (int n : signals) if (n != KILL) blocked |= 1 << (n - 1); // KILL: wish ignored
            deliver();
        }
        void send(int n) {
            pending |= 1 << (n - 1);                    // a bit, not a counter
            deliver();
        }
        void deliver() {
            for (int n = 1; n < 32; n++) {
                int bit = 1 << (n - 1);
                if ((pending & ~blocked & bit) == 0) continue;
                pending &= ~bit;
                if (handlers.containsKey(n)) handlers.get(n).run();
                else if (n != CHLD) end = n;            // SIGCHLD is ignored by default
            }
        }
    }

    static void onChild() {
        calls++;
        while (ended > 0) ended--;                      // collect all, not only one
    }

    public static void main(String[] args) {
        var p = new Process(Map.of(HUP, () -> System.out.println("reload"), CHLD, Main::onChild));
        p.block(HUP, CHLD, KILL);
        System.out.printf("blocked %x%n", p.blocked);
        for (int n : new int[] {HUP, CHLD, CHLD, CHLD}) p.send(n);
        System.out.printf("pending %x%n", p.pending);
        p.block();
        System.out.println("SIGCHLD sent 3, handled " + calls + ", zombies left " + ended);
        p.block(TERM, KILL);
        p.send(TERM);
        System.out.printf("pending %x, ended by %d%n", p.pending, p.end);
        p.send(KILL);
        System.out.println("ended by " + p.end);
        var q = new Process(Map.of());
        q.send(TERM);
        System.out.printf("no handler: ended by %d and the shell shows %d%n", q.end, 128 + q.end);
    }
}
```

```cpp
#include <functional>
#include <iostream>
#include <map>
#include <vector>

constexpr int HUP = 1, KILL = 9, TERM = 15, CHLD = 17;

struct Process {
    std::map<int, std::function<void()>> handlers = {};
    unsigned pending = 0, blocked = 0;
    int end = 0;

    void block(const std::vector<int>& signals) {
        blocked = 0;
        for (int n : signals) if (n != KILL) blocked |= 1u << (n - 1);   // KILL: wish ignored
        deliver();
    }
    void send(int n) {
        pending |= 1u << (n - 1);                    // a bit, not a counter
        deliver();
    }
    void deliver() {
        for (int n = 1; n < 32; n++) {
            unsigned bit = 1u << (n - 1);
            if (!(pending & ~blocked & bit)) continue;
            pending &= ~bit;
            if (handlers.count(n)) handlers[n]();
            else if (n != CHLD) end = n;             // SIGCHLD is ignored by default
        }
    }
};

int main() {
    int ended = 3, calls = 0;
    Process p;
    p.handlers[HUP] = [] { std::cout << "reload\n"; };
    p.handlers[CHLD] = [&] {
        calls++;
        while (ended > 0) ended--;                   // collect all, not only one
    };
    p.block({HUP, CHLD, KILL});
    std::cout << std::hex << "blocked " << p.blocked << "\n";
    for (int n : {HUP, CHLD, CHLD, CHLD}) p.send(n);
    std::cout << "pending " << p.pending << "\n";
    p.block({});
    std::cout << "SIGCHLD sent 3, handled " << calls << ", zombies left " << ended << "\n";
    p.block({TERM, KILL});
    p.send(TERM);
    std::cout << "pending " << p.pending << std::dec << ", ended by " << p.end << "\n";
    p.send(KILL);
    std::cout << "ended by " << p.end << "\n";
    Process q;
    q.send(TERM);
    std::cout << "no handler: ended by " << q.end << " and the shell shows " << 128 + q.end << "\n";
}
```

```go
package main

import "fmt"

const HUP, KILL, TERM, CHLD = 1, 9, 15, 17

type process struct {
	handlers         map[int]func()
	pending, blocked uint32
	end              int
}

func (p *process) block(signals ...int) {
	p.blocked = 0
	for _, n := range signals {
		p.blocked |= 1 << (n - 1)
	}
	p.blocked &^= 1 << (KILL - 1) // the kernel ignores this wish
	p.deliver()
}
func (p *process) send(n int) {
	p.pending |= 1 << (n - 1) // a bit, not a counter
	p.deliver()
}
func (p *process) deliver() {
	for n := 1; n < 32; n++ {
		bit := uint32(1) << (n - 1)
		if p.pending&^p.blocked&bit != 0 {
			p.pending &^= bit
			if handler := p.handlers[n]; handler != nil {
				handler()
			} else if n != CHLD { // SIGCHLD is ignored by default
				p.end = n
			}
		}
	}
}
func main() {
	ended, calls := 3, 0
	onChild := func() { calls, ended = calls+1, 0 } // collect all, not only one
	p := &process{handlers: map[int]func(){HUP: func() { fmt.Println("reload") }, CHLD: onChild}}
	p.block(HUP, CHLD, KILL)
	fmt.Printf("blocked %x\n", p.blocked)
	for _, n := range []int{HUP, CHLD, CHLD, CHLD} {
		p.send(n)
	}
	fmt.Printf("pending %x\n", p.pending)
	p.block()
	fmt.Printf("SIGCHLD sent 3, handled %d, zombies left %d\n", calls, ended)
	p.block(TERM, KILL)
	p.send(TERM)
	fmt.Printf("pending %x, ended by %d\n", p.pending, p.end)
	p.send(KILL)
	fmt.Println("ended by", p.end)
	q := &process{}
	q.send(TERM)
	fmt.Println("no handler: ended by", q.end, "and the shell shows", 128+q.end)
}
```

```js
const HUP = 1, KILL = 9, TERM = 15, CHLD = 17;

class Process {
  constructor(handlers) { Object.assign(this, { handlers, pending: 0, blocked: 0, end: 0 }); }

  block(...signals) {
    this.blocked = 0;
    for (const n of signals) if (n !== KILL) this.blocked |= 1 << (n - 1); // KILL: wish ignored
    this.deliver();
  }
  send(n) {
    this.pending |= 1 << (n - 1); // a bit, not a counter
    this.deliver();
  }
  deliver() {
    for (let n = 1; n < 32; n++) {
      const bit = 1 << (n - 1);
      if (!(this.pending & ~this.blocked & bit)) continue;
      this.pending &= ~bit;
      if (this.handlers[n]) this.handlers[n]();
      else if (n !== CHLD) this.end = n; // SIGCHLD is ignored by default
    }
  }
}

let ended = 3, calls = 0;
const p = new Process({
  [HUP]: () => console.log('reload'),
  [CHLD]: () => {
    calls++;
    while (ended > 0) ended--; // collect all, not only one
  },
});
p.block(HUP, CHLD, KILL);
console.log('blocked', p.blocked.toString(16));
for (const n of [HUP, CHLD, CHLD, CHLD]) p.send(n);
console.log('pending', p.pending.toString(16));
p.block();
console.log(`SIGCHLD sent 3, handled ${calls}, zombies left ${ended}`);
p.block(TERM, KILL);
p.send(TERM);
console.log(`pending ${p.pending.toString(16)}, ended by ${p.end}`);
p.send(KILL);
console.log('ended by', p.end);
const q = new Process({});
q.send(TERM);
console.log('no handler: ended by', q.end, 'and the shell shows', 128 + q.end);
```

```output
blocked 10001
pending 10001
reload
SIGCHLD sent 3, handled 1, zombies left 0
pending 4000, ended by 0
ended by 9
no handler: ended by 15 and the shell shows 143
```

**What differs between the languages.** In C++ the real handler runs in the middle of any line, so it may do almost nothing safely. Python calls it later, in the main thread, between two steps of the interpreter. Go sends the signal into a channel with `signal.Notify`. Node calls a normal callback from the [[event-loop]], so a long computation delays it. Java has no official API for handlers: SIGTERM starts the shutdown hooks (`Runtime.addShutdownHook`).

## What goes wrong
- **Real work in the handler.** In C or C++, the signal can arrive inside `malloc`, while its lock is held. If the handler allocates memory or calls `printf`, the program can hang. Set a flag, and let the normal code do the work.
- **`kill -9` as a habit.** Buffers are not written, temporary files stay, and children keep running. Send SIGTERM, wait, and use SIGKILL last.
- **SIGTERM never reaches the app in a container.** A shell is PID 1 and does not pass the signal on. After the grace period comes SIGKILL. Start the app with `exec`. See [[graceful-shutdown]].
- **Lost events.** Someone uses SIGUSR1 to count jobs. Equal signals merge, so the count is too low. Use a pipe or a queue for data.
- **`kill -9` has no effect.** The process is a zombie (state Z), or it waits in the kernel for a disk (state D). Repair the parent or the storage.

## One level deeper
PID 1 is special, also the PID 1 of a container, which has its own PID namespace (see [[namespaces]]). A signal reaches it only if it has a handler for it. The default action is not applied, wherever the signal comes from. So an app that runs as PID 1 without a SIGTERM handler simply ignores `docker stop`. There is one exception: SIGKILL and SIGSTOP from **outside** the namespace always work. From inside, even `kill -9 1` does nothing.

Linux keeps two pending sets: one for each thread and one for the whole process (`SigPnd` and `ShdPnd` in `/proc/PID/status`). A signal to a whole process goes to **one** of its threads that does not block it. A common design blocks the signals in all threads, and one thread waits for them with `sigwait`. Linux also offers `signalfd`, which turns signals into a [[file-descriptor]] that [[epoll]] can watch. Both ways avoid the limits of handlers.

If a signal arrives during a blocking call such as `read`, the call may stop with the error `EINTR`. The flag `SA_RESTART` repeats many calls, but not `poll` or `epoll_wait`.

At exec, handlers go back to the default, because the old code is gone. **Ignored** signals stay ignored, and the mask stays too. `nohup` uses this: it ignores SIGHUP and then starts your program. The same rule can also surprise you, when a program inherits a blocked SIGTERM from its parent.

Real-time signals (from `SIGRTMIN` on) are different: they are queued, and each one is delivered.

## Check yourself
? What is the difference between SIGTERM and SIGKILL?
! SIGTERM is a request. The program can handle it, finish its work and close files. SIGKILL is carried out by the kernel. It cannot be handled, blocked or ignored, so there is no cleanup.

? Why does a handler only set a flag?
! It can interrupt the program at any point, also in the middle of `malloc` or while a lock is held. A flag is safe. The main loop reads it at a point where the data is in order.

? Ten children end at nearly the same time, and three zombies remain. Where is the mistake?
! The handler for SIGCHLD calls wait once per signal. Equal pending signals merge, so there were fewer signals than children. Call `waitpid` with `WNOHANG` in a loop until it finds no more.

? A container always needs exactly 10 seconds to stop, and its exit code is 137. Explain both numbers.
! Docker sends SIGTERM and waits 10 seconds by default. The app did not react, for example because it is PID 1 without a handler, or because a shell did not pass the signal on. Then Docker sends SIGKILL, and 137 is 128 + 9.
