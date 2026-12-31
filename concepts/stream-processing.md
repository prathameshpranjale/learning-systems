short: Calculating results from events while they arrive, and not once per night. Windows cut the endless stream into pieces, and a watermark decides when a piece is complete enough to publish its result.
lessons: case-studies/22, system-design/17, distributed-systems/12, distributed-systems/11
---
## In plain words
A teacher counts exam papers in piles, one pile for each hour. Each paper carries the time when it was finished. The papers come by post, not in order. When may she write the final number for 10:00 to 11:00? If she waits for ever, nobody gets a result. If she closes too early, papers are missing. She decides: "When I see a paper from 11:03 or later, I assume that all papers from before 11:00 are here. Then I close that pile." She looks at the times on the papers, not at the clock on the wall.

**Stream processing** is this kind of work: a program reads events without end and keeps results up to date. A pile is a **window**. Her decision that it is complete is the **watermark**.

## Why it exists
The classic way is a batch job that reads all events of the day at night. It is simple and exact, but the answer is up to a day old. For fraud or an alarm, that is far too late.

You can run the small batch job every minute. But events of one minute arrive in the next one, so each run misses some. And each run must know which events it has already counted, also after a crash. A stream processor solves these two problems, **time** and **state**, once for all jobs.

## How it works
The events come from an [[event-log]], split into partitions. Order exists only inside a partition.

```graph
node Partition A 0 0 queue
node Partition B 0 2 queue
node Stream job 1 1
node Results 2 1 store
node Checkpoints 1 2 store
Partition A -> Stream job
Partition B -> Stream job
Stream job -> Results: closed windows
Stream job -> Checkpoints: state + offsets
```

### Two kinds of time
**Event time** is when something happened. **Processing time** is when the job sees it. Count by event time. Otherwise a network problem at 09:00 becomes a wrong peak at 09:10.

### Windows
| Window | Rule | Example |
|---|---|---|
| Tumbling | Fixed length, no overlap. Each event is in one window | Orders per minute |
| Sliding | Fixed length, starts every few seconds, so windows overlap | Errors of the last 5 minutes, every 30 s |
| Session | Ends after a gap without events, for each key | One visit of a user |

### The watermark
A watermark with the value T says: "I expect no more events from before T." It is a guess, usually made like this:

1. For each partition, remember the highest event time so far.
2. Subtract the time that you are ready to wait, for example 3 seconds.
3. The watermark of the job is the **minimum** over all partitions, because the slowest one may still bring old events.
4. When the watermark reaches the end of a window, publish the result and free the memory.

An event for a window that is already closed is **late**. You can drop it, store it in another place, or publish a corrected result.

## Worked example
Windows of 10 seconds, waiting time 3 seconds, two partitions. "Time" is the event time.

| Arrives | Partition | Time | Highest A | Highest B | Watermark | What happens |
|---|---|---|---|---|---|---|
| 2, 4 | A, B | 1, 3 | 1 | 3 | -2 | Both in 0-10 |
| 9 | A | 8 | 8 | 3 | 0 | In 0-10 |
| 13 | A | 12 | 12 | 3 | 0 | In 10-20 |
| 14 | B | 6 | 12 | 6 | 3 | In 0-10 |
| 16 | B | 13 | 12 | 13 | 9 | In 10-20 |
| 17 | A | 9 | 12 | 13 | 9 | Out of order, but in time for 0-10 |
| 19 | A | 18 | 18 | 13 | 10 | **0-10 closes with 5** |
| 21 | B | 7 | 18 | 13 | 10 | Late: 0-10 is closed |
| 27 | A | 26 | 26 | 13 | 10 | In 20-30, nothing closes |

In the last row, A is at 26, but the job still waits for B. If B never sends again, **no window ever closes**. The cure is an idle rule: a partition that was silent for 15 seconds does not count for the minimum.

## In code
The table as a program, with one more event at the end. It runs twice: with the idle rule and without it. This simulation checks the rule only when an event arrives. A real system also uses a timer.

```python
SIZE, WAIT, IDLE = 10, 3, 15                     # seconds
EVENTS = [(2, "A", 1), (4, "B", 3), (9, "A", 8), (13, "A", 12), (14, "B", 6), (16, "B", 13),
          (17, "A", 9), (19, "A", 18), (21, "B", 7), (27, "A", 26), (36, "A", 34)]

def run(idle_rule):
    print("idle rule on" if idle_rule else "idle rule off")
    highest = {"A": None, "B": None}             # highest event time of each partition
    last_seen = {"A": 0, "B": 0}                 # when it sent something, for the idle rule
    counts, watermark = {}, 0
    for now, part, time in EVENTS:
        start = time - time % SIZE
        if start + SIZE <= watermark:
            print(f"  at {now}: event {time} is late")
        else:
            counts[start] = counts.get(start, 0) + 1
        highest[part] = max(time, highest[part] or 0)
        last_seen[part] = now
        active = [p for p in highest if not idle_rule or now - last_seen[p] < IDLE]
        if all(highest[p] is not None for p in active):
            slowest = min(highest[p] for p in active)
            watermark = max(watermark, slowest - WAIT)      # it never goes back
        for w in sorted(counts):
            if w + SIZE <= watermark:
                print(f"  at {now}: window {w}-{w + SIZE} has {counts.pop(w)}")
    print("  still open:", *sorted(counts))

run(True)
run(False)
```

```java
import java.util.*;

public class Main {
    static final int SIZE = 10, WAIT = 3, IDLE = 15;    // seconds
    record Event(int now, int part, int time) {}         // partition 0 is A, 1 is B
    static final List<Event> EVENTS = List.of(
        new Event(2, 0, 1), new Event(4, 1, 3), new Event(9, 0, 8), new Event(13, 0, 12),
        new Event(14, 1, 6), new Event(16, 1, 13), new Event(17, 0, 9), new Event(19, 0, 18),
        new Event(21, 1, 7), new Event(27, 0, 26), new Event(36, 0, 34));

    static void run(boolean idleRule) {
        System.out.println(idleRule ? "idle rule on" : "idle rule off");
        int[] highest = {-1, -1}, lastSeen = {0, 0};     // for each partition, -1 = nothing yet
        var counts = new TreeMap<Integer, Integer>();    // sorted by the start of the window
        int watermark = 0;
        for (Event e : EVENTS) {
            int start = e.time - e.time % SIZE;
            if (start + SIZE <= watermark)
                System.out.println("  at " + e.now + ": event " + e.time + " is late");
            else counts.merge(start, 1, Integer::sum);
            highest[e.part] = Math.max(highest[e.part], e.time);
            lastSeen[e.part] = e.now;
            int slowest = Integer.MAX_VALUE;
            for (int p = 0; p < 2; p++)
                if (!idleRule || e.now - lastSeen[p] < IDLE)
                    slowest = Math.min(slowest, highest[p]);
            watermark = Math.max(watermark, slowest - WAIT);          // it never goes back
            while (!counts.isEmpty() && counts.firstKey() + SIZE <= watermark) {
                var w = counts.pollFirstEntry();
                System.out.println("  at " + e.now + ": window " + w.getKey() + "-"
                        + (w.getKey() + SIZE) + " has " + w.getValue());
            }
        }
        System.out.print("  still open:");
        counts.keySet().forEach(w -> System.out.print(" " + w));
        System.out.println();
    }

    public static void main(String[] args) {
        run(true);
        run(false);
    }
}
```

```cpp
#include <algorithm>
#include <array>
#include <climits>
#include <iostream>
#include <map>

constexpr int SIZE = 10, WAIT = 3, IDLE = 15;    // seconds
struct Event { int now; size_t part; int time; };   // partition 0 is A, 1 is B
constexpr Event EVENTS[] = {{2, 0, 1}, {4, 1, 3}, {9, 0, 8}, {13, 0, 12}, {14, 1, 6}, {16, 1, 13},
                            {17, 0, 9}, {19, 0, 18}, {21, 1, 7}, {27, 0, 26}, {36, 0, 34}};

void run(bool idle_rule) {
    std::cout << (idle_rule ? "idle rule on\n" : "idle rule off\n");
    std::array<int, 2> highest{-1, -1}, last_seen{0, 0};   // for each partition, -1 = nothing yet
    std::map<int, int> counts;                   // sorted by the start of the window
    int watermark = 0;
    for (const auto& [now, part, time] : EVENTS) {
        int start = time - time % SIZE;
        if (start + SIZE <= watermark)
            std::cout << "  at " << now << ": event " << time << " is late\n";
        else
            counts[start]++;
        highest[part] = std::max(highest[part], time);
        last_seen[part] = now;
        int slowest = INT_MAX;
        for (size_t p = 0; p < 2; p++)
            if (!idle_rule || now - last_seen[p] < IDLE) slowest = std::min(slowest, highest[p]);
        watermark = std::max(watermark, slowest - WAIT);        // it never goes back
        while (!counts.empty() && counts.begin()->first + SIZE <= watermark) {
            auto [w, n] = *counts.begin();
            std::cout << "  at " << now << ": window " << w << "-" << w + SIZE
                      << " has " << n << "\n";
            counts.erase(counts.begin());        // the memory is free again
        }
    }
    std::cout << "  still open:";
    for (const auto& entry : counts) std::cout << " " << entry.first;
    std::cout << "\n";
}

int main() {
    run(true);
    run(false);
}
```

```go
package main

import (
	"fmt"
	"maps"
	"slices"
)

const size, wait, idle = 10, 3, 15 // seconds

type event struct{ now, part, time int } // partition 0 is A, 1 is B

var events = []event{{2, 0, 1}, {4, 1, 3}, {9, 0, 8}, {13, 0, 12}, {14, 1, 6}, {16, 1, 13},
	{17, 0, 9}, {19, 0, 18}, {21, 1, 7}, {27, 0, 26}, {36, 0, 34}}

func run(name string, idleRule bool) {
	fmt.Println(name)
	highest, lastSeen := [2]int{-1, -1}, [2]int{} // for each partition, -1 = nothing yet
	counts, watermark := map[int]int{}, 0
	for _, e := range events {
		start := e.time - e.time%size
		if start+size <= watermark {
			fmt.Printf("  at %d: event %d is late\n", e.now, e.time)
		} else {
			counts[start]++
		}
		highest[e.part] = max(highest[e.part], e.time)
		lastSeen[e.part] = e.now
		slowest := highest[e.part] // this partition is active for sure
		for p := range highest {
			if !idleRule || e.now-lastSeen[p] < idle {
				slowest = min(slowest, highest[p])
			}
		}
		watermark = max(watermark, slowest-wait) // it never goes back
		for _, w := range slices.Sorted(maps.Keys(counts)) {
			if w+size <= watermark {
				fmt.Printf("  at %d: window %d-%d has %d\n", e.now, w, w+size, counts[w])
				delete(counts, w) // the memory is free again
			}
		}
	}
	fmt.Print("  still open:")
	for _, w := range slices.Sorted(maps.Keys(counts)) {
		fmt.Print(" ", w)
	}
	fmt.Println()
}

func main() {
	run("idle rule on", true)
	run("idle rule off", false)
}
```

```js
const SIZE = 10, WAIT = 3, IDLE = 15;             // seconds
const EVENTS = [[2, 'A', 1], [4, 'B', 3], [9, 'A', 8], [13, 'A', 12], [14, 'B', 6], [16, 'B', 13],
  [17, 'A', 9], [19, 'A', 18], [21, 'B', 7], [27, 'A', 26], [36, 'A', 34]];

function run(idleRule) {
  console.log(idleRule ? 'idle rule on' : 'idle rule off');
  const highest = { A: -1, B: -1 };               // of each partition, -1 = nothing yet
  const lastSeen = { A: 0, B: 0 };                // when it sent something, for the idle rule
  const counts = new Map();
  const open = () => [...counts.keys()].sort((a, b) => a - b);
  let watermark = 0;
  for (const [now, part, time] of EVENTS) {
    const start = time - time % SIZE;
    if (start + SIZE <= watermark) console.log(`  at ${now}: event ${time} is late`);
    else counts.set(start, (counts.get(start) ?? 0) + 1);
    highest[part] = Math.max(highest[part], time);
    lastSeen[part] = now;
    const active = Object.keys(highest).filter(p => !idleRule || now - lastSeen[p] < IDLE);
    const slowest = Math.min(...active.map(p => highest[p]));
    watermark = Math.max(watermark, slowest - WAIT);            // it never goes back
    for (const w of open().filter(w => w + SIZE <= watermark)) {
      console.log(`  at ${now}: window ${w}-${w + SIZE} has ${counts.get(w)}`);
      counts.delete(w);                           // the memory is free again
    }
  }
  console.log('  still open:', ...open());
}

run(true);
run(false);
```

```output
idle rule on
  at 19: window 0-10 has 5
  at 21: event 7 is late
  at 36: window 10-20 has 3
  at 36: window 20-30 has 1
  still open: 30
idle rule off
  at 19: window 0-10 has 5
  at 21: event 7 is late
  still open: 10 20 30
```

**What differs between the languages.** The job must find the oldest window again and again. `TreeMap` in Java and `std::map` in C++ are always sorted, so this is cheap. Python, Go and JavaScript sort the few open windows each time. In Go the order of a map is random on purpose, so without the sort the output would change from run to run.

## What goes wrong
- **All results stop, without any error.** One partition has no events, so the minimum does not move. Set an idle time (`withIdleness` in Flink), or send a small heartbeat event into each partition.
- **One wrong clock breaks the watermark.** A device sends an event "from next year", and the highest time of its partition jumps. This partition no longer holds the minimum back, so its own slower events can be late. If it is the only active partition, all windows close and all normal events are late. Reject such events at the entrance.
- **The state grows without end.** One key per session ID adds up. Give each state a time to live. For approximate frequencies, use a [[count-min-sketch]].
- **A restart counts twice.** The job wrote "plus 5", crashed, and read the events again. Write the total for a window key, so that a repeat changes nothing. See [[idempotency]].

| Choose | When |
|---|---|
| Nightly batch | Yesterday's result is enough |
| Small batch every few minutes | Minutes are enough |
| Stream processor | Seconds matter |

## One level deeper
**State and position belong together.** The counts live in the memory of the job. Flink regularly sends a marker, a **barrier**, through the stream. An operator saves its state when the barrier has arrived on all inputs. So the saved counts and log offsets describe the same moment. After a crash, the job loads both and reads on from there. This is what "[[exactly-once]]" means here: each event changes the **state** once. A mail that you send from inside the job can still go out twice.

**A longer wait has a price.** Waiting 10 minutes catches nearly all late events, but every result is 10 minutes old and more windows stay open. Often it is best to publish early and correct later. In Flink, `allowedLateness` keeps a closed window and publishes again when a late event comes. The default is 0, and late events are dropped silently. Count them.

**Other systems, other rules.** Kafka Streams has no watermark that travels through the job. Each task follows the highest event time it has seen, and a window has a grace period. Time moves only when a new event arrives, so the last window of a quiet topic stays open. Do not mix this up with the **high watermark** of Kafka, which marks how far a partition is safely replicated.

**The subtle point:** a watermark is not a fact about the data. It is your choice between complete and quick. For money, use the stream for the dashboard, and let a batch job over the raw events make the final number.

## Check yourself
? What is the difference between event time and processing time?
! Event time is when the thing happened, and it is stored in the event. Processing time is when the job reads it. Results by event time do not depend on how fast the job runs, except for late events.

? Which windows does an event at second 47 belong to, with a length of 30 s and a new window every 10 s?
! The windows that start at 20, 30 and 40. Each event is in 30 / 10 = 3 windows.

? Why is the watermark of a job the minimum over its partitions and not the maximum?
! The slowest partition may still deliver old events. With the maximum, the fastest partition would close windows, and all events of the others would be late.

? Every night at 03:00 the results stop, and at 06:00 they all appear at once. The job is running and has no errors. What do you suspect?
! At least one partition gets no events at night. It holds back the minimum. Its first event in the morning closes all waiting windows. Mark silent partitions as idle, or send heartbeats.
