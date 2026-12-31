short: A message queue stores small work orders between two programs. The sender does not wait, workers take the messages when they have time, and a message is deleted only after its work is confirmed.
lessons: microservices/12, system-design/7, distributed-systems/12, microservices/1
---
## In plain words
In a restaurant kitchen, the waiter does not stand next to the cook and wait. The waiter hangs a paper order on a rail and goes back to the guests. Any free cook takes the next order. When many guests come at once, the rail gets longer, but no order is lost. The paper goes into the bin only when the dish is ready.

A **message queue** is this rail between programs. A **producer** puts in a message, a short piece of data such as "make the PDF for ticket 17". A **consumer**, also called a worker, takes it out and does the work. The program that stores the messages in between is the **broker**, for example RabbitMQ or Amazon SQS.

## Why it exists
A shop sells a ticket. It must save the sale, create a PDF and send an email. If one request does all this directly, three things go wrong:

- **The user waits** for work that nobody needs at this moment.
- **Failure spreads.** The mail server is down, so the sale fails too, although the money is already paid.
- **Peaks hit everything.** When a famous concert opens, each step must handle the full peak.

A queue separates the two sides in time. The consumer may be slow, restarting or not yet written. This fits well at a [[service-boundary|service boundary]].

You pay for it. The work is finished later, the sender does not see the result, and there is one more system to run.

## How it works
```graph
node Shop 0 1 user
node Queue 1 1 queue
node Worker A 2 0
node Worker B 2 2
Shop -> Queue: publish
Queue -> Worker A: message 1
Queue -> Worker B: message 2
```

1. The producer **publishes**. The broker stores the message and confirms it. In RabbitMQ the producer must switch these confirms on. Before this confirmation, the producer must assume that the message may be lost.
2. The broker **delivers** the message to *one* worker. The message does not disappear. It is now **in flight**: hidden from the others, but still stored.
3. The worker does the work.
4. The worker sends an **acknowledgement** (ack). Only now does the broker delete the message.
5. If no ack comes, the message becomes visible again, and another worker gets it.

```cells
Published: m1, m2, m3, m4
m1 and m2 delivered: *m1 in flight, *m2 in flight, m3, m4
m1 acked: *m2 in flight, m3, m4
Worker of m2 crashes: m2 again, m3, m4
```

How does the broker know that a worker is gone? The two well-known systems do it differently. **RabbitMQ** has an open connection to each worker. When it closes, all messages without an ack return to the queue. **SQS** has no such connection. It uses a clock, the **visibility timeout**: 30 seconds by default. If the message is not deleted by then, it is visible again, even if the first worker is still busy.

### When to send the ack
- **Before the work**: a crash loses the message. This is **at most once**.
- **After the work**: a crash between the work and the ack repeats the message. This is **at least once**, the normal choice.

No order of these two steps gives exactly one execution. So the worker must be able to see a message twice without harm. This is called [[idempotency]].

## Worked example
Workers create ticket PDFs. One PDF takes 0.2 s, so one worker makes 5 per second. On a normal day 30 tickets per second arrive. Then a concert opens, and for 10 minutes 80 per second arrive.

| | 10 workers | 15 workers |
|---|---|---|
| Capacity | 50 per s | 75 per s |
| The queue grows by | 80 - 50 = 30 per s | 80 - 75 = 5 per s |
| Length after 600 s | 18,000 | 3,000 |
| Wait of the last message | 18,000 / 50 = 360 s | 3,000 / 75 = 40 s |
| Afterwards it shrinks by | 50 - 30 = 20 per s | 75 - 30 = 45 per s |
| Empty again after | 18,000 / 20 = 900 s | 3,000 / 45 = 67 s |

With 10 workers, no ticket is lost, but some users wait 6 minutes for the PDF. The queue needs 15 minutes to recover from a peak of 10. With 50% more workers, the wait falls to one ninth.

If 80 per second came all day, no queue would help. A queue moves work from a peak to a quiet time, and it does not create capacity.

## In code
This is a simulation of a broker with one worker. Four messages each add 10 points to an account, so 40 is correct. The worker crashes once, while it handles `m2`. The crash closes the connection, and the broker puts the message back if it has no ack.

```python
from collections import deque

def run(name, ack_first, check_id):
    ready = deque(["m1", "m2", "m3", "m4"])
    done, points, crashed, deliveries = set(), 0, False, []
    while ready:
        message = ready.popleft()                # in flight: no longer visible to others
        deliveries.append(message)
        acked = ack_first
        crash = message == "m2" and not crashed

        if not (crash and ack_first):            # here the crash comes right after the early ack
            if not (check_id and message in done):
                points += 10                     # in a real system: one transaction
                done.add(message)                # for the points and for the ID
        if crash:
            crashed = True                       # a new worker starts afterwards
            if not acked:
                ready.appendleft(message)        # the broker delivers it again
    print(f"{name}: {' '.join(deliveries)} -> {points} points")

run("ack before the work", True, False)
run("ack after the work", False, False)
run("ack after the work, ID check", False, True)
```

```java
import java.util.*;

public class Main {
    static void run(String name, boolean ackFirst, boolean checkId) {
        var ready = new ArrayDeque<>(List.of("m1", "m2", "m3", "m4"));
        var done = new HashSet<String>();
        var deliveries = new ArrayList<String>();
        int points = 0;
        boolean crashed = false;
        while (!ready.isEmpty()) {
            String message = ready.pollFirst();      // in flight: no longer visible to others
            deliveries.add(message);
            boolean acked = ackFirst;
            boolean crash = message.equals("m2") && !crashed;

            if (!(crash && ackFirst)) {              // here the crash comes after the early ack
                boolean isNew = done.add(message);   // in a real system: one transaction
                if (isNew || !checkId) points += 10; // for the points and for the ID
            }
            if (crash) {
                crashed = true;                      // a new worker starts afterwards
                if (!acked) ready.addFirst(message); // the broker delivers it again
            }
        }
        System.out.println(name + ": " + String.join(" ", deliveries)
            + " -> " + points + " points");
    }

    public static void main(String[] args) {
        run("ack before the work", true, false);
        run("ack after the work", false, false);
        run("ack after the work, ID check", false, true);
    }
}
```

```cpp
#include <deque>
#include <iostream>
#include <set>
#include <string>

void run(const std::string& name, bool ack_first, bool check_id) {
    std::deque<std::string> ready = {"m1", "m2", "m3", "m4"};
    std::set<std::string> done;
    int points = 0;
    bool crashed = false;
    std::cout << name << ":";
    while (!ready.empty()) {
        const std::string message = ready.front();   // a copy, because pop destroys the original
        ready.pop_front();                           // in flight: no longer visible to others
        std::cout << " " << message;
        const bool acked = ack_first;
        const bool crash = message == "m2" && !crashed;

        if (!(crash && ack_first)) {                 // here the crash comes after the early ack
            const bool is_new = done.insert(message).second;   // in a real system:
            if (is_new || !check_id) points += 10;             // one transaction for both
        }
        if (crash) {
            crashed = true;                          // a new worker starts afterwards
            if (!acked) ready.push_front(message);   // the broker delivers it again
        }
    }
    std::cout << " -> " << points << " points\n";
}

int main() {
    run("ack before the work", true, false);
    run("ack after the work", false, false);
    run("ack after the work, ID check", false, true);
}
```

```go
package main

import "fmt"

func run(name string, ackFirst, checkID bool) {
	ready := []string{"m1", "m2", "m3", "m4"}
	done := map[string]bool{}
	points, crashed := 0, false
	fmt.Print(name, ":")
	for len(ready) > 0 {
		message := ready[0] // in flight: no longer visible to others
		ready = ready[1:]
		fmt.Print(" ", message)
		acked := ackFirst
		crash := message == "m2" && !crashed

		if !(crash && ackFirst) { // here the crash comes right after the early ack
			if !checkID || !done[message] {
				points += 10 // in a real system: one transaction
			}
			done[message] = true // for the points and for the ID
		}
		if crash {
			crashed = true // a new worker starts afterwards
			if !acked {
				ready = append([]string{message}, ready...) // the broker delivers it again
			}
		}
	}
	fmt.Println(" ->", points, "points")
}

func main() {
	run("ack before the work", true, false)
	run("ack after the work", false, false)
	run("ack after the work, ID check", false, true)
}
```

```js
function run(name, { ackFirst, checkId }) {
  const ready = ['m1', 'm2', 'm3', 'm4'];
  const done = new Set(), deliveries = [];
  let points = 0, crashed = false;
  while (ready.length > 0) {
    const message = ready.shift();               // in flight: no longer visible to others
    deliveries.push(message);
    const acked = ackFirst;
    const crash = message === 'm2' && !crashed;

    if (!(crash && ackFirst)) {                  // here the crash comes right after the early ack
      if (!(checkId && done.has(message))) points += 10; // in a real system: one transaction
      done.add(message);                                 // for the points and for the ID
    }
    if (crash) {
      crashed = true;                            // a new worker starts afterwards
      if (!acked) ready.unshift(message);        // the broker delivers it again
    }
  }
  console.log(`${name}: ${deliveries.join(' ')} -> ${points} points`);
}

run('ack before the work', { ackFirst: true, checkId: false });
run('ack after the work', { ackFirst: false, checkId: false });
run('ack after the work, ID check', { ackFirst: false, checkId: true });
```

```output
ack before the work: m1 m2 m3 m4 -> 30 points
ack after the work: m1 m2 m2 m3 m4 -> 50 points
ack after the work, ID check: m1 m2 m2 m3 m4 -> 40 points
```

**What differs between the languages.** Python, Java and C++ have a queue with two cheap ends. A Go slice and a JavaScript array are fine here, but `unshift` and the `append` trick copy the whole list, so do not use them for long queues. All these queues live in memory, so they are gone after a crash of the process. They fit between threads, see [[producer-consumer|producer and consumer]].

## What goes wrong
- **Everything twice.** The work takes 45 seconds, but the visibility timeout is 30. A second worker starts the same job while the first one still runs. Set the timeout well above the slowest job, or extend it while you work.
- **One message kills all workers.** It is broken, so each worker crashes and the message returns. Limit the tries and move it to a [[dead-letter-queue]]. Since version 4.0, RabbitMQ quorum queues allow 20 redeliveries by default. After that they *delete* the message if no dead letter target is set.
- **The queue is long, and nobody knows.** All servers look healthy, but emails are three hours late. Alert on the **age of the oldest message**. The length alone says little.
- **One worker has everything.** RabbitMQ sends messages in advance, without a limit by default. Set the **prefetch**, the number of messages without an ack per worker.
- **Order is an illusion.** "Address changed" and "address deleted" go to two workers, and the second one finishes first. Put a version number into the message and ignore older versions, or give all messages of one customer to one worker.

| Choose | When |
|---|---|
| A direct call | The caller needs the answer now |
| A job table in your database | Moderate load, and the job must be saved together with the data |
| A message queue | Independent jobs, many workers, retries for each message |
| An event log such as Kafka | Several readers need the same events, or must read old ones again |

## One level deeper
**Saved is not one thing.** In RabbitMQ a message survives a restart only if the queue is durable *and* the message is persistent. To survive the loss of a machine, use a **quorum queue**. It copies each message to several nodes with [[raft|Raft]] and confirms it when a majority has it. SQS stores copies in several data centres by itself. It keeps messages for 4 days by default and 14 at most, then it deletes them without a word.

**A slow worker can look dead.** RabbitMQ also has a time limit for an ack, 30 minutes by default. Then the message is delivered again. Since version 4.3 only quorum queues have this limit.

**The gap before the queue.** The shop commits the sale and crashes before it publishes. The message never exists, and no broker can repair that. The [[outbox|outbox]] pattern writes the message into the same database transaction as the sale.

**A queue hides overload.** It takes everything, so the producer never notices that the workers are too slow. If each user gives up after 10 seconds and retries, the workers spend their time on requests that nobody waits for. So give a queue a maximum length or messages a lifetime, and refuse new work when it is full. This is [[backpressure]].

## Check yourself
? What does an ack mean, and who sends it?
! The consumer sends it to the broker after the work. It means: I am finished, you can delete the message. Without it, the broker delivers the message again.

? Why does at-least-once delivery need an idempotent consumer?
! The worker can crash after the work and before the ack. The broker cannot know that the work was done, so it sends the message again. The second run must not change the result.

? 200 messages per second arrive, and the workers handle 250. After a failure, 90,000 messages wait. How long does the queue need to be empty again?
! The queue shrinks by 250 - 200 = 50 per second. 90,000 / 50 = 1,800 seconds, or 30 minutes. Doubling the workers gives 500 - 200 = 300 per second, so 5 minutes.

? Since a new version, some customers get the same email two or three times. The new version also creates a large attachment. What do you suspect?
! The work now takes longer than the visibility timeout, so the message becomes visible while the first worker is still busy. Extend the timeout, and store the IDs of messages that were sent, so that a repeat is noticed.
