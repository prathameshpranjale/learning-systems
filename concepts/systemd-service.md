short: systemd is the first process on most Linux systems. A service unit is a small text file that tells it how to start, watch, restart and stop one program.
lessons: linux/12, linux/2, linux/5
---
## In plain words
Think of the manager of a theatre. Each actor has a card: when to enter, who must be on stage before, and what to do if the actor falls ill. The manager reads the cards and watches the stage. The actors do not manage themselves.

On most Linux distributions **systemd** is that manager. It is the process with number 1 (PID 1), and it lives as long as the system runs. The card is a **unit file**. A **service** is the kind of unit that describes a program: the command, the user, the order at boot, and the reaction to a crash. **journalctl** is the command that reads the log that systemd collects from all of them.

## Why it exists
You can start a server from your shell with `node server.js &`. Then you meet four problems:

- It may end when your session ends, and it does not come back after a reboot.
- If it crashes at 3 am, nobody starts it again.
- Its output goes to a terminal that no longer exists.
- To stop it, you must find its [[process]] and all its children yourself.

Older systems solved this with one shell script per service in `/etc/init.d`. The script put the program in the background and wrote its PID into a file. After a crash the file was wrong, and the number could belong to another program. The scripts also ran mostly one after another, so the boot was slow.

systemd replaces the scripts with a description. You say **what** you want, and one program does the work in the same way for every service.

## How it works
### The unit file
```bash
# /etc/systemd/system/orders.service
[Unit]
Wants=network-online.target
After=network-online.target

[Service]
User=orders
ExecStart=/opt/orders/bin/server --port 8080
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
```

- `[Unit]` holds the relations to other units. `network-online.target` is a unit without a program, a named point in the boot: "the network is up".
- `[Service]` holds the command and the rules for its life.
- `[Install]` is used only by `systemctl enable`. It creates a link, so that the service starts at boot.

### Start, watch, stop
1. systemd forks. The child joins a new [[cgroup]], a kernel group that contains this service and every process that it starts later.
2. The child sets the user, the limits and the output, and then executes your program.
3. When the main process ends, the kernel tells its parent with SIGCHLD, one of the [[signals]]. systemd therefore knows about a crash at once and needs no PID file.
4. It compares the exit status with `Restart=`. If a restart is wanted, it waits `RestartSec=` first. If not, the unit ends as inactive (clean exit) or failed.
5. On `systemctl stop` it sends SIGTERM to the whole cgroup. After `TimeoutStopSec=` (90 seconds by default) it sends SIGKILL to the rest.

```graph
node inactive 0 0
node active 1 0
node waiting 2 0 queue
node start limit check 2 1
node failed 1 1 store
inactive -> active: start
active -> waiting: crash, Restart= set
waiting -> start limit check: after RestartSec
start limit check -> active: allowed
start limit check -> failed: too many
```

### Need and order are two things
`Requires=` and `Wants=` say **which** other units must start too. `After=` says only **when**. With `Requires=db.service` alone, both start at the same time. With `After=db.service` alone, nobody starts the database. You normally write both lines.

`After=` waits until the other unit counts as started. With `Type=simple`, that is right after the fork. With `Type=notify`, it is when the program itself reports that it is ready.

## Worked example
A typing error in the configuration makes a program exit with code 1 after 0.2 seconds. The unit has `Restart=on-failure` and the default `RestartSec=100ms`. The default start limit is 5 starts in 10 seconds.

| Start | Time | Starts in this window |
|---|---|---|
| 1 | 0.0 s | 1 |
| 2 | 0.3 s | 2 |
| 3 | 0.6 s | 3 |
| 4 | 0.9 s | 4 |
| 5 | 1.2 s | 5 |
| 6 | 1.5 s | refused, the unit is **failed** |

The service had 1.5 seconds to recover. If the cause was a database that restarts in 8 seconds, your service stays down although the database is back.

Now set `RestartSec=5`. One round takes 5.2 seconds, so the starts are at 0, 5.2 and 10.4 seconds. Only two fall into the first 10 seconds. The limit is never reached, and the service comes back by itself.

The rule: five rounds must take longer than the window. With the defaults, one round of run time plus `RestartSec` must be longer than 2 seconds.

## In code
A simulation of the restart logic with a clock that we move by hand. It copies the counting of systemd, a window that begins with the first start, but it starts no real process.

```python
WINDOW, BURST, END = 10_000, 5, 60_000      # milliseconds, starts, end of the test

def simulate(name, run, restart_sec, exit_code):
    now, begin, count, starts = 0, None, 0, 0
    while True:
        if now >= END:
            state = "still restarting"
            break
        if begin is None or now - begin > WINDOW:
            begin, count = now, 1           # a new window
        else:
            count += 1
        if count > BURST:
            state = f"failed at {now} ms"
            break
        starts += 1
        now += run                          # the program works, then it ends
        if exit_code == 0:                  # Restart=on-failure ignores a clean exit
            state = f"inactive at {now} ms"
            break
        now += restart_sec
    print(f"{name}: starts={starts}, {state}")

simulate("bad config, RestartSec=100ms", 200, 100, 1)
simulate("bad config, RestartSec=5", 200, 5000, 1)
simulate("crash after 3 s, RestartSec=100ms", 3000, 100, 1)
simulate("exit code 0", 200, 100, 0)
```

```java
public class Main {
    static final int WINDOW = 10_000, BURST = 5, END = 60_000; // milliseconds, starts, end

    static void simulate(String name, int run, int restartSec, int exitCode) {
        int now = 0, begin = -1, count = 0, starts = 0;
        String state;
        while (true) {
            if (now >= END) { state = "still restarting"; break; }
            if (begin < 0 || now - begin > WINDOW) {
                begin = now;                 // a new window
                count = 1;
            } else {
                count++;
            }
            if (count > BURST) { state = "failed at " + now + " ms"; break; }
            starts++;
            now += run;                      // the program works, then it ends
            if (exitCode == 0) {             // Restart=on-failure ignores a clean exit
                state = "inactive at " + now + " ms";
                break;
            }
            now += restartSec;
        }
        System.out.println(name + ": starts=" + starts + ", " + state);
    }

    public static void main(String[] args) {
        simulate("bad config, RestartSec=100ms", 200, 100, 1);
        simulate("bad config, RestartSec=5", 200, 5000, 1);
        simulate("crash after 3 s, RestartSec=100ms", 3000, 100, 1);
        simulate("exit code 0", 200, 100, 0);
    }
}
```

```cpp
#include <iostream>
#include <optional>
#include <string>

constexpr int window_ms = 10'000, burst = 5, end_ms = 60'000;

std::string simulate(int run, int restart_sec, int exit_code) {
    int now = 0, count = 0, starts = 0;
    std::optional<int> begin;
    auto result = [&](const std::string& state) {
        return "starts=" + std::to_string(starts) + ", " + state;
    };
    while (now < end_ms) {
        if (!begin || now - *begin > window_ms) {
            begin = now;                     // a new window
            count = 1;
        } else {
            ++count;
        }
        if (count > burst) return result("failed at " + std::to_string(now) + " ms");
        ++starts;
        now += run;                          // the program works, then it ends
        if (exit_code == 0)                  // Restart=on-failure ignores a clean exit
            return result("inactive at " + std::to_string(now) + " ms");
        now += restart_sec;
    }
    return result("still restarting");
}

int main() {
    std::cout << "bad config, RestartSec=100ms: " << simulate(200, 100, 1) << "\n";
    std::cout << "bad config, RestartSec=5: " << simulate(200, 5000, 1) << "\n";
    std::cout << "crash after 3 s, RestartSec=100ms: " << simulate(3000, 100, 1) << "\n";
    std::cout << "exit code 0: " << simulate(200, 100, 0) << "\n";
}
```

```go
package main

import "fmt"

const (
	window = 10_000 // milliseconds
	burst  = 5
	end    = 60_000
)

func simulate(run, restartSec, exitCode int) (starts int, state string) {
	now, begin, count := 0, -1, 0
	for now < end {
		if begin < 0 || now-begin > window {
			begin, count = now, 1 // a new window
		} else {
			count++
		}
		if count > burst {
			return starts, fmt.Sprintf("failed at %d ms", now)
		}
		starts++
		now += run         // the program works, then it ends
		if exitCode == 0 { // Restart=on-failure ignores a clean exit
			return starts, fmt.Sprintf("inactive at %d ms", now)
		}
		now += restartSec
	}
	return starts, "still restarting"
}

func main() {
	tests := []struct {
		name                      string
		run, restartSec, exitCode int
	}{
		{"bad config, RestartSec=100ms", 200, 100, 1},
		{"bad config, RestartSec=5", 200, 5000, 1},
		{"crash after 3 s, RestartSec=100ms", 3000, 100, 1},
		{"exit code 0", 200, 100, 0},
	}
	for _, t := range tests {
		starts, state := simulate(t.run, t.restartSec, t.exitCode)
		fmt.Printf("%s: starts=%d, %s\n", t.name, starts, state)
	}
}
```

```js
const WINDOW = 10_000, BURST = 5, END = 60_000; // milliseconds, starts, end of the test

function simulate(run, restartSec, exitCode) {
  let now = 0, begin = null, count = 0, starts = 0;
  while (now < END) {
    if (begin === null || now - begin > WINDOW) {
      begin = now;                 // a new window
      count = 1;
    } else {
      count++;
    }
    if (count > BURST) return { starts, state: `failed at ${now} ms` };
    starts++;
    now += run;                    // the program works, then it ends
    if (exitCode === 0) return { starts, state: `inactive at ${now} ms` }; // a clean exit
    now += restartSec;
  }
  return { starts, state: 'still restarting' };
}

const tests = [
  ['bad config, RestartSec=100ms', 200, 100, 1],
  ['bad config, RestartSec=5', 200, 5000, 1],
  ['crash after 3 s, RestartSec=100ms', 3000, 100, 1],
  ['exit code 0', 200, 100, 0],
];
for (const [name, ...args] of tests) {
  const { starts, state } = simulate(...args);
  console.log(`${name}: starts=${starts}, ${state}`);
}
```

```output
bad config, RestartSec=100ms: starts=5, failed at 1500 ms
bad config, RestartSec=5: starts=12, still restarting
crash after 3 s, RestartSec=100ms: starts=20, still restarting
exit code 0: starts=1, inactive at 200 ms
```

**What differs between the languages.** The logic is the same, but real programs react differently to SIGTERM. Go, Node.js, Python and C++ programs without a handler are killed by the signal, and systemd counts that as a clean end. A JVM catches the signal, runs its shutdown hooks and exits with code 143. systemd then shows the stopped service as `failed`. Add `SuccessExitStatus=143` to the unit of a Java program.

## What goes wrong
- **"Start request repeated too quickly."** The start limit was reached. The message is not the cause. Read the first crash with `journalctl -u orders -n 100`, correct it, then run `systemctl reset-failed orders` and start again.
- **It works in the shell but not as a service.** systemd does not read your `.bashrc`. The `PATH` is short, the working directory is `/`, and your variables are missing. Use absolute paths, `WorkingDirectory=` and `EnvironmentFile=`.
- **The new setting has no effect.** systemd still uses the old text. Run `systemctl daemon-reload`, then restart the service. A reload of the files does not touch the running process.
- **The first connection to the database fails at boot.** `After=` waited for the process, not for the open port. Let the program retry with [[retry-backoff|growing pauses]].
- **Each stop takes 90 seconds.** The program ignores SIGTERM, and systemd waits before it kills. Write a handler for a [[graceful-shutdown]].

| `Restart=` | Restarts after | Use it for |
|---|---|---|
| `no` (default) | nothing | Jobs that run once |
| `on-failure` | a non-zero exit code, a crash signal, a timeout, a missed watchdog | Most servers |
| `always` | also after exit code 0 | Workers that must never be absent |

## One level deeper
**The window is fixed, not sliding.** systemd stores two values: the begin of the window and a counter. The first start after the window has passed resets both. This costs almost no memory. The same counter also includes starts that you type by hand.

**Pauses that grow.** Since version 254, `RestartSteps=` and `RestartMaxDelaySec=` raise the pause step by step up to a maximum. Before that, the pause was always the same.

**Why the cgroup matters.** A process can fork twice and lose the connection to its parent. A PID file or a process tree then misses it. It cannot leave the cgroup of its service without special rights, so `systemctl stop` finds it. The same group carries limits such as `MemoryMax=` and `CPUQuota=`, the mechanism that containers use as well.

**Sockets that wait.** With a `.socket` unit, systemd opens the port and hands it to the service as an open [[file-descriptor]]. The port stays open during a restart, so new connections wait in the queue of the kernel and are not refused.

**"Running" is not "healthy".** systemd sees that a process exists. It does not see a deadlock. With `WatchdogSec=30`, the program must send the message `WATCHDOG=1` to systemd at least every 30 seconds. If it does not, systemd ends it with SIGABRT and treats this as a failure. The manual advises to send it every half interval. Send it from the loop that does the real work, because a separate timer thread stays alive in a deadlock.

## Check yourself
? What is the difference between `systemctl start` and `systemctl enable`?
! `start` runs the service now and changes nothing for the next boot. `enable` creates the link for the boot and does not start anything now. `systemctl enable --now` does both.

? A unit has `After=redis.service` and nothing else about Redis. Redis is not running. What happens when you start the unit?
! The unit starts without Redis. `After=` gives only an order for the case that both are started. Add `Wants=` or `Requires=` to pull Redis in.

? A service with only `Restart=on-failure` set was down all night. The database was away for only 20 seconds. Explain it.
! The service crashed at once on each start. With pauses of 100 ms, it used its 5 starts in a few seconds or less, and systemd gave up. When the database came back, nobody tried again. Raise `RestartSec=` so that five rounds take more than 10 seconds, and let the program itself retry the connection.

? Why can systemd stop all children of a service, although a shell script with a PID file often cannot?
! The kernel puts each new child into the cgroup of its parent. systemd reads the members of the group, so it needs no list of its own. A PID file names only one process.
