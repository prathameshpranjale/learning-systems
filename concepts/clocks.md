short: Every computer has two clocks. The wall clock tells the time of day and can jump. The monotonic clock only measures how much time has passed. Clocks of two machines never agree exactly, so timestamps alone cannot order events.
lessons: distributed-systems/2, distributed-systems/9, system-design/3
---
## In plain words
You have a watch and a kitchen timer. The watch shows the time of day. When you see that it is wrong, you turn it, forwards or backwards. The timer has no idea what time it is, but it counts ten minutes correctly, because nobody turns it while it runs.

A computer has both. The **wall clock** answers "what time is it?" and is corrected again and again. The **monotonic clock** answers "how much time has passed?" and never goes back. And as with two people's watches, the wall clocks of two servers always differ a little. That difference is called **clock skew**.

## Why it exists
Inside a computer, a small quartz crystal swings, and a counter counts the swings. No crystal is perfect. An error of 50 parts per million (ppm) is ordinary, and it changes with the temperature. The error adds up: 50 ppm are about 4.3 seconds per day.

So each machine needs a correction from outside. The correction creates the next problem: a clock that is corrected can jump. A program that computes `end - start` with such a clock can get a negative duration.

One clock cannot do both jobs. To show the right date it must accept corrections. To measure a timeout it must refuse jumps. That is why every operating system offers two.

## How it works
**NTP** (Network Time Protocol) corrects the wall clock. The client asks a time server and notes four times:

```seq
Client -> Server: request, sent at t0 (client clock)
note: The server receives it at t1 and answers at t2 (server clock)
Server --> Client: answer with t1 and t2, arrives at t3 (client clock)
```

Two formulas follow:

- Round trip = `(t3 - t0) - (t2 - t1)`: the whole wait minus the work of the server.
- Offset = `((t1 - t0) + (t2 - t3)) / 2`: how far the client is behind.

The offset formula **assumes that both directions take the same time**. The client cannot check this. It only knows the sum of both ways. If the ways differ, the offset is wrong by half of the difference, so at most by half of the round trip. This is why a near time server gives a better clock.

### Slew or step
Now the client knows its error. It can remove it in two ways:

- **Slew**: let the clock run a little faster or slower until the error is gone. Time never goes back.
- **Step**: set the clock to the right value at once. Time jumps, sometimes backwards.

```timeline
unit ms
Real time: 0-300 the job runs
Wall clock: 0-100 normal; 100-300! set back by 500 at 100, then runs on
Monotonic clock: 0-300 counts on without a jump
```

The monotonic clock is never stepped. Its zero point is arbitrary, on Linux about the moment of the boot. So a value from one machine means nothing on another machine, and nothing after a restart.

## Worked example
A client is exactly 30 ms behind the server. The server needs 4 ms for its answer. The round trip on the network is 20 ms in both cases, but it is divided differently:

| | Equal ways: 10 and 10 ms | Unequal ways: 18 and 2 ms |
|---|---|---|
| t0, client | 5000 | 5000 |
| t1, server | 5000 + 10 + 30 = 5040 | 5000 + 18 + 30 = 5048 |
| t2, server | 5044 | 5052 |
| t3, client | 5024 | 5024 |
| Round trip | 24 - 4 = 20 | 24 - 4 = 20 |
| Offset | (40 + 20) / 2 = **30** | (48 + 28) / 2 = **38** |

The second answer is wrong by (18 - 2) / 2 = 8 ms. The round trip looks the same, so the client cannot notice it.

How good can the clock stay between two questions? With 50 ppm of drift and one question every 1,024 s, the clock can move by 1,024 x 0.00005 = 0.051 s, about 51 ms. Real clients therefore also learn the drift of their crystal and correct it all the time.

## In code
A simulation, so that the result is always the same: the NTP formula, a job that runs while the clock is set back, and two writes that are compared by their timestamps.

```python
def ntp(name, t0, t1, t2, t3):
    offset = ((t1 - t0) + (t2 - t3)) // 2
    round_trip = (t3 - t0) - (t2 - t1)
    print(f"{name}: offset {offset} ms, round trip {round_trip} ms")

class Machine:
    def __init__(self, wall):
        self.wall, self.mono = wall, 0

    def run(self, ms):          # both clocks move
        self.wall += ms
        self.mono += ms

    def step(self, ms):         # a correction touches only the wall clock
        self.wall += ms

ntp("equal ways", 5000, 5040, 5044, 5024)
ntp("unequal ways", 5000, 5048, 5052, 5024)

m = Machine(10_000)
wall, mono = m.wall, m.mono
m.run(100)
m.step(-500)
m.run(200)
print(f"job by wall clock: {m.wall - wall} ms")
print(f"job by monotonic clock: {m.mono - mono} ms")

# (value, real time, error of the clock that stamps it)
writes = [("blue", 100, 50), ("green", 120, 0)]
winner = max(writes, key=lambda w: w[1] + w[2])
newest = max(writes, key=lambda w: w[1])
print(f"last write wins keeps {winner[0]}, the newest is {newest[0]}")
```

```java
import java.util.*;

public class Main {
    record Write(String value, int realTime, int clockError) {
        int stamp() { return realTime + clockError; }
    }

    static class Machine {
        long wall, mono;
        Machine(long wall) { this.wall = wall; }
        void run(long ms) { wall += ms; mono += ms; }   // both clocks move
        void step(long ms) { wall += ms; }              // touches only the wall clock
    }

    static void ntp(String name, long t0, long t1, long t2, long t3) {
        long offset = ((t1 - t0) + (t2 - t3)) / 2;
        long roundTrip = (t3 - t0) - (t2 - t1);
        System.out.println(name + ": offset " + offset + " ms, round trip " + roundTrip + " ms");
    }

    public static void main(String[] args) {
        ntp("equal ways", 5000, 5040, 5044, 5024);
        ntp("unequal ways", 5000, 5048, 5052, 5024);

        var m = new Machine(10_000);
        long wall = m.wall, mono = m.mono;
        m.run(100);
        m.step(-500);
        m.run(200);
        System.out.println("job by wall clock: " + (m.wall - wall) + " ms");
        System.out.println("job by monotonic clock: " + (m.mono - mono) + " ms");

        var writes = List.of(new Write("blue", 100, 50), new Write("green", 120, 0));
        var winner = Collections.max(writes, Comparator.comparingInt(Write::stamp));
        var newest = Collections.max(writes, Comparator.comparingInt(Write::realTime));
        System.out.println("last write wins keeps " + winner.value()
            + ", the newest is " + newest.value());
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <string>
#include <vector>

struct Write { std::string value; int real_time, clock_error; };

struct Machine {
    long wall, mono = 0;
    explicit Machine(long w) : wall(w) {}
    void run(long ms) { wall += ms; mono += ms; }   // both clocks move
    void step(long ms) { wall += ms; }              // touches only the wall clock
};

void ntp(const std::string& name, long t0, long t1, long t2, long t3) {
    long offset = ((t1 - t0) + (t2 - t3)) / 2;
    long round_trip = (t3 - t0) - (t2 - t1);
    std::cout << name << ": offset " << offset << " ms, round trip " << round_trip << " ms\n";
}

int main() {
    ntp("equal ways", 5000, 5040, 5044, 5024);
    ntp("unequal ways", 5000, 5048, 5052, 5024);

    Machine m(10'000);
    long wall = m.wall, mono = m.mono;
    m.run(100);
    m.step(-500);
    m.run(200);
    std::cout << "job by wall clock: " << m.wall - wall << " ms\n";
    std::cout << "job by monotonic clock: " << m.mono - mono << " ms\n";

    std::vector<Write> writes{{"blue", 100, 50}, {"green", 120, 0}};
    auto stamp = [](const Write& w) { return w.real_time + w.clock_error; };
    auto winner = std::ranges::max(writes, {}, stamp);
    auto newest = std::ranges::max(writes, {}, &Write::real_time);
    std::cout << "last write wins keeps " << winner.value
              << ", the newest is " << newest.value << "\n";
}
```

```go
package main

import "fmt"

type Write struct {
	value                string
	realTime, clockError int
}

type Machine struct{ wall, mono int }

func (m *Machine) Run(ms int)  { m.wall += ms; m.mono += ms } // both clocks move
func (m *Machine) Step(ms int) { m.wall += ms }               // touches only the wall clock

func ntp(name string, t0, t1, t2, t3 int) {
	offset := ((t1 - t0) + (t2 - t3)) / 2
	roundTrip := (t3 - t0) - (t2 - t1)
	fmt.Printf("%s: offset %d ms, round trip %d ms\n", name, offset, roundTrip)
}

func main() {
	ntp("equal ways", 5000, 5040, 5044, 5024)
	ntp("unequal ways", 5000, 5048, 5052, 5024)

	m := &Machine{wall: 10_000}
	start := *m // a copy of both clocks
	m.Run(100)
	m.Step(-500)
	m.Run(200)
	fmt.Printf("job by wall clock: %d ms\n", m.wall-start.wall)
	fmt.Printf("job by monotonic clock: %d ms\n", m.mono-start.mono)

	writes := []Write{{"blue", 100, 50}, {"green", 120, 0}}
	winner, newest := writes[0], writes[0]
	for _, w := range writes {
		if w.realTime+w.clockError > winner.realTime+winner.clockError {
			winner = w
		}
		if w.realTime > newest.realTime {
			newest = w
		}
	}
	fmt.Printf("last write wins keeps %s, the newest is %s\n", winner.value, newest.value)
}
```

```js
function ntp(name, t0, t1, t2, t3) {
  const offset = ((t1 - t0) + (t2 - t3)) / 2;
  const roundTrip = (t3 - t0) - (t2 - t1);
  console.log(`${name}: offset ${offset} ms, round trip ${roundTrip} ms`);
}

class Machine {
  constructor(wall) { this.wall = wall; this.mono = 0; }
  run(ms) { this.wall += ms; this.mono += ms; } // both clocks move
  step(ms) { this.wall += ms; }                 // touches only the wall clock
}

ntp('equal ways', 5000, 5040, 5044, 5024);
ntp('unequal ways', 5000, 5048, 5052, 5024);

const m = new Machine(10_000);
const { wall, mono } = m;
m.run(100);
m.step(-500);
m.run(200);
console.log(`job by wall clock: ${m.wall - wall} ms`);
console.log(`job by monotonic clock: ${m.mono - mono} ms`);

const writes = [
  { value: 'blue', realTime: 100, clockError: 50 },
  { value: 'green', realTime: 120, clockError: 0 },
];
const maxBy = (list, f) => list.reduce((a, b) => (f(b) > f(a) ? b : a));
const winner = maxBy(writes, w => w.realTime + w.clockError);
const newest = maxBy(writes, w => w.realTime);
console.log(`last write wins keeps ${winner.value}, the newest is ${newest.value}`);
```

```output
equal ways: offset 30 ms, round trip 20 ms
unequal ways: offset 38 ms, round trip 20 ms
job by wall clock: -200 ms
job by monotonic clock: 300 ms
last write wins keeps blue, the newest is green
```

**What differs between the languages.** The real monotonic clocks have different names: `time.monotonic()` in Python, `System.nanoTime()` in Java, `std::chrono::steady_clock` in C++, `performance.now()` in JavaScript. Avoid `high_resolution_clock` in C++: the standard lets it be either kind. In Go, `time.Now()` holds both values, and `time.Since` uses the monotonic one. But the monotonic part is lost when you store the time as JSON or call `UTC()` or `Round(0)` on it.

## What goes wrong
| Symptom | Cause | Fix |
|---|---|---|
| A duration is negative or hours long | `end - start` with the wall clock | Use the monotonic clock for every duration, [[timeout]] and lease |
| A newer change disappears without an error | **Last write wins** between servers with skew | A version number from one owner, or a [[vector-clock]] to see the conflict |
| A fresh token is "not valid yet" | The clock of the checking server is behind | Allow a small tolerance, for example 60 s, and repair the clock |
| Two rows get the same ID | A time-based ID generator ran again through the same milliseconds | The generator must wait or refuse when time goes back, see [[id-generation]] |
| A saved timer value is nonsense after a restart | A monotonic value was written to disk or sent to another machine | Store wall time for people, send **remaining** time between machines |

Watch the offset of each server and raise an alarm on it. A broken time service gives no error. The clock simply drifts away.

## One level deeper
**Linux has more than two clocks.** `CLOCK_MONOTONIC` never jumps, but NTP may change its speed a little. `CLOCK_MONOTONIC_RAW` ignores NTP. Neither counts while the machine is suspended. `CLOCK_BOOTTIME` does. This matters on a laptop: after a night of sleep, a monotonic timer has hardly moved.

**chrony**, the usual time client on many Linux systems, only slews by default. The common line `makestep 1.0 3` allows a step if the error is more than 1 second, and only in the first three updates after the start. So the jump happens at boot, before your programs depend on the clock.

**Leap seconds** are a planned jump. Many cloud providers hide it with a **smear**: the extra second is spread over a whole day. Do not mix smeared and normal time servers, because they differ by up to about half a second during that day.

**Databases treat skew as an error with a limit.** CockroachDB expects at most 500 ms by default. A node stops itself when it is more than 80% of that away from at least half of the others. A dead node is better than wrong data. Google's Spanner uses TrueTime, which returns an interval in place of one number, and waits until the interval has surely passed before a commit becomes visible.

The very good answer in an interview: better clocks make the error smaller, but never zero. So use wall time for **people**, monotonic time for **durations**, and logical clocks or one sequence for **order**. If correctness depends on synchronised clocks, name the limit and say what happens when a machine breaks it.

## Check yourself
? What is the difference between a wall clock and a monotonic clock?
! The wall clock gives the date and time and can be corrected, also backwards. The monotonic clock only counts forward from an arbitrary point. Use the first for showing time and the second for measuring it.

? Server A logs an event at 12:00:00.100 and server B logs one at 12:00:00.105. Which was first?
! You cannot know. A normal skew of a few milliseconds is as large as the difference. If the order matters, let one place give out numbers, or use a logical clock.

? NTP reports a round trip of 40 ms. How wrong can the offset be?
! At most 20 ms, half of the round trip. That would be the case if one direction took all the time and the other none.

? A service reports that one request in a million took minus 480 ms. What happened, and how do you prove it?
! The program subtracts two wall-clock times, and the clock was set back during the request. Compare the time of the event with the log of the time client on that server. Then change the measurement to the monotonic clock.

? Two servers have clocks that are both slewed and never stepped. Is it now safe to keep the write with the highest timestamp?
! No. Slewing prevents jumps, but the clocks still differ. A server that is 50 ms ahead still beats newer writes from the others for 50 ms.
