short: A separate queue for messages that failed too often. It takes a bad message out of the way, so the others can continue, and keeps it with its error until somebody repairs the cause.
lessons: microservices/14, microservices/12, microservices/9, distributed-systems/12
---
## In plain words
A post office sorts thousands of letters per hour. One letter has an address that nobody can read. The sorter does not stop the belt, and she does not throw the letter away. She puts it into a special box with a note: "street unreadable". Later a colleague opens the box and solves the cases one by one.

A **dead letter queue** (DLQ) is that box: a second queue that receives a message after a fixed number of failed tries, together with the reason. A message that fails every time, however often you try, is called a **poison message**.

## Why it exists
A [[message-queue]] normally promises: a message is delivered again until a worker confirms it. This protects you when a worker crashes. But the promise has a dark side. If the message itself is the problem, "again" never ends.

- In a queue, the message comes back at once, fails, and comes back. It can do this thousands of times per minute. It burns CPU and fills the error log.
- In a partition of an [[event-log]], the reader cannot step over a record without losing it. One bad record stops everything behind it.
- If the message crashes the whole worker, for example with too much memory, it kills one worker after the other.

The two simple answers are both bad. Trying for ever blocks the work. Dropping the message loses data, and nobody knows. The DLQ is the third way: stop trying, lose nothing, tell a person.

## How it works
```graph
node Producer 0 0 user
node Work queue 1 0 queue
node Worker 2 0
node Dead letter queue 2 1 queue
node Person 1 1 user
Producer -> Work queue
Work queue -> Worker: try 1, 2, 3
Worker -> Dead letter queue: limit reached
Dead letter queue -> Person: alert
Person -> Work queue: redrive
```

1. The worker takes a message and tries to handle it.
2. On success it confirms, and the message is gone.
3. On failure it asks: can another try help? A **temporary** error, such as a timeout, gets another try after a pause. See [[retry-backoff]]. A **permanent** error, such as invalid JSON, goes to the DLQ directly.
4. A counter limits the tries. At the limit, the message moves to the DLQ.
5. An alert fires. A person reads the error and repairs the cause.
6. The person sends the messages back to the work queue. This is called a **redrive**.

### What to store with the message
The content alone is not enough. Add the error text, the number of tries, the time of the first and last failure, the original queue, and the version of the worker. Without them, the person in step 5 can only guess.

### The order of the move
Write to the DLQ first, and confirm the original after that. A crash between the two gives a copy too many. The other order gives a lost message.

## Worked example
Workers send receipts through an email provider. 20 messages arrive per second. The queue allows 5 tries, and a failed message is visible again after 30 seconds. So one message is tried at 0, 30, 60, 90 and 120 seconds.

At 14:00 the provider goes down for 10 minutes, which is 600 seconds. A message that arrives at second *t* has its last try at *t* + 120. It dies if this is still inside the outage: *t* + 120 < 600, so *t* < 480.

20 x 480 = **9,600 healthy messages** end in the DLQ. Nothing was wrong with them.

Now the pauses grow: 10 seconds, 1 minute, 10 minutes, 30 minutes.

| Try | Fixed pause | Growing pause |
|---|---|---|
| 1 | 0 s | 0 s |
| 2 | 30 s | 10 s |
| 3 | 60 s | 70 s |
| 4 | 90 s | 670 s |
| 5 | 120 s | 2,470 s |

Even a message from the first second gets its fourth try after 670 seconds, when the provider is back. Dead messages: **0**. The price: a true poison message now needs 41 minutes to reach the DLQ. That is why permanent errors should skip the tries.

## In code
This simulation reads values from electricity meters. `m2` has a comma that the parser does not know, so it is the poison message. `m3` fails once, because the database is busy. Failed messages go to the end of the queue. The pause between tries is left out. To show the counter, this worker does not sort errors. A real one would send the parse error of `m2` to the DLQ at once.

```python
from collections import deque

MAX_TRIES = 3
work = deque([("m1", "230", 1), ("m2", "41,5", 1), ("m3", "415", 1), ("m4", "120", 1)])
dead = []                                 # (id, value, tries, reason)
parser_fixed = False

def handle(mid, value, tries):
    if mid == "m3" and tries == 1:
        raise RuntimeError("database busy")        # temporary
    if "," in value and not parser_fixed:
        raise RuntimeError("not a number")         # fails every time
    return value.replace(",", ".")

def run():
    while work:
        mid, value, tries = work.popleft()
        try:
            print(f"{mid} try {tries}: saved {handle(mid, value, tries)}")
        except RuntimeError as err:
            if tries < MAX_TRIES:
                print(f"{mid} try {tries}: {err}, again later")
                work.append((mid, value, tries + 1))
            else:
                print(f"{mid} try {tries}: {err}, dead")
                dead.append((mid, value, tries, str(err)))

run()
for mid, value, tries, reason in dead:
    print(f"in the DLQ: {mid} [{value}] after {tries} tries: {reason}")
parser_fixed = True                       # first repair the cause, then send back
print("parser repaired, redrive")
while dead:
    mid, value, _, _ = dead.pop(0)
    work.append((mid, value, 1))          # the counter starts again
run()
print("left in the DLQ:", len(dead))
```

```java
import java.util.*;

public class Main {
    static final int MAX_TRIES = 3;
    record Msg(String id, String value, int tries) {}
    record Dead(Msg msg, String reason) {}

    static final Deque<Msg> work = new ArrayDeque<>(List.of(
        new Msg("m1", "230", 1), new Msg("m2", "41,5", 1),
        new Msg("m3", "415", 1), new Msg("m4", "120", 1)));
    static final Deque<Dead> dead = new ArrayDeque<>();
    static boolean parserFixed = false;

    static String handle(Msg m) {
        if (m.id().equals("m3") && m.tries() == 1)
            throw new IllegalStateException("database busy");        // temporary
        if (m.value().contains(",") && !parserFixed)
            throw new IllegalStateException("not a number");         // fails every time
        return m.value().replace(",", ".");
    }

    static void run() {
        while (!work.isEmpty()) {
            Msg m = work.poll();
            String head = m.id() + " try " + m.tries() + ": ";
            try {
                System.out.println(head + "saved " + handle(m));
            } catch (IllegalStateException e) {
                if (m.tries() < MAX_TRIES) {
                    System.out.println(head + e.getMessage() + ", again later");
                    work.add(new Msg(m.id(), m.value(), m.tries() + 1));
                } else {
                    System.out.println(head + e.getMessage() + ", dead");
                    dead.add(new Dead(m, e.getMessage()));
                }
            }
        }
    }

    public static void main(String[] args) {
        run();
        for (Dead d : dead) System.out.printf("in the DLQ: %s [%s] after %d tries: %s%n",
            d.msg().id(), d.msg().value(), d.msg().tries(), d.reason());
        parserFixed = true;               // first repair the cause, then send back
        System.out.println("parser repaired, redrive");
        while (!dead.isEmpty()) {
            Msg m = dead.poll().msg();
            work.add(new Msg(m.id(), m.value(), 1));                 // the counter starts again
        }
        run();
        System.out.println("left in the DLQ: " + dead.size());
    }
}
```

```cpp
#include <deque>
#include <iostream>
#include <stdexcept>
#include <string>

struct Msg { std::string id, value; int tries; std::string reason; };
const int MAX_TRIES = 3;
std::deque<Msg> work = {{"m1", "230", 1, ""}, {"m2", "41,5", 1, ""},
                        {"m3", "415", 1, ""}, {"m4", "120", 1, ""}};
std::deque<Msg> dead;
bool parser_fixed = false;

std::string handle(const Msg& m) {
    if (m.id == "m3" && m.tries == 1) throw std::runtime_error("database busy");   // temporary
    auto comma = m.value.find(',');
    if (comma == std::string::npos) return m.value;
    if (!parser_fixed) throw std::runtime_error("not a number");                   // every time
    return std::string(m.value).replace(comma, 1, ".");
}

void run() {
    while (!work.empty()) {
        Msg m = work.front();
        work.pop_front();
        std::cout << m.id << " try " << m.tries << ": ";
        try {
            std::cout << "saved " + handle(m) + "\n";   // one string: nothing printed on failure
        } catch (const std::runtime_error& e) {
            std::cout << e.what() << (m.tries < MAX_TRIES ? ", again later\n" : ", dead\n");
            m.reason = e.what();
            if (m.tries < MAX_TRIES) { m.tries++; work.push_back(m); }
            else dead.push_back(m);
        }
    }
}

int main() {
    run();
    for (auto& m : dead)
        std::cout << "in the DLQ: " << m.id << " [" << m.value << "] after " << m.tries
                  << " tries: " << m.reason << "\n";
    parser_fixed = true;                                // first repair the cause, then send back
    std::cout << "parser repaired, redrive\n";
    for (; !dead.empty(); dead.pop_front()) {
        work.push_back(dead.front());
        work.back().tries = 1;                          // the counter starts again
    }
    run();
    std::cout << "left in the DLQ: " << dead.size() << "\n";
}
```

```go
package main

import (
	"fmt"
	"strings"
)

type msg struct {
	id, value string
	tries     int
	err       error
}

var maxTries, parserFixed = 3, false
var dead, work = []msg{}, []msg{{"m1", "230", 1, nil}, {"m2", "41,5", 1, nil},
	{"m3", "415", 1, nil}, {"m4", "120", 1, nil}}

func handle(m msg) (string, error) {
	if m.id == "m3" && m.tries == 1 {
		return "", fmt.Errorf("database busy") // temporary
	} else if strings.Contains(m.value, ",") && !parserFixed {
		return "", fmt.Errorf("not a number") // fails every time
	}
	return strings.Replace(m.value, ",", ".", 1), nil
}

func run() {
	for len(work) > 0 {
		m := work[0]
		work = work[1:]
		var saved string
		fmt.Printf("%s try %d: ", m.id, m.tries)
		if saved, m.err = handle(m); m.err == nil {
			fmt.Println("saved", saved)
		} else if m.tries < maxTries {
			fmt.Printf("%v, again later\n", m.err)
			work = append(work, msg{m.id, m.value, m.tries + 1, nil})
		} else {
			fmt.Printf("%v, dead\n", m.err)
			dead = append(dead, m)
		}
	}
}

func main() {
	run()
	for i, m := range dead {
		fmt.Printf("in the DLQ: %s [%s] after %d tries: %v\n", m.id, m.value, m.tries, m.err)
		dead[i].tries = 1 // the counter starts again
	}
	work, dead, parserFixed = dead, nil, true // repair the cause, then send back
	fmt.Println("parser repaired, redrive")
	run()
	fmt.Println("left in the DLQ:", len(dead))
}
```

```js
const MAX_TRIES = 3;
const work = [['m1', '230'], ['m2', '41,5'], ['m3', '415'], ['m4', '120']]
  .map(([id, value]) => ({ id, value, tries: 1 }));
const dead = [];
let parserFixed = false;

function handle({ id, value, tries }) {
  if (id === 'm3' && tries === 1) throw new Error('database busy');              // temporary
  if (value.includes(',') && !parserFixed) throw new Error('not a number');      // every time
  return value.replace(',', '.');
}

function run() {
  while (work.length) {
    const m = work.shift();
    try {
      console.log(`${m.id} try ${m.tries}: saved ${handle(m)}`);
    } catch (err) {
      if (m.tries < MAX_TRIES) {
        console.log(`${m.id} try ${m.tries}: ${err.message}, again later`);
        work.push({ ...m, tries: m.tries + 1 });
      } else {
        console.log(`${m.id} try ${m.tries}: ${err.message}, dead`);
        dead.push({ ...m, reason: err.message });
      }
    }
  }
}

run();
for (const m of dead) {
  console.log(`in the DLQ: ${m.id} [${m.value}] after ${m.tries} tries: ${m.reason}`);
}
parserFixed = true;                        // first repair the cause, then send back
console.log('parser repaired, redrive');
while (dead.length) work.push({ ...dead.shift(), tries: 1 });   // the counter starts again
run();
console.log('left in the DLQ:', dead.length);
```

```output
m1 try 1: saved 230
m2 try 1: not a number, again later
m3 try 1: database busy, again later
m4 try 1: saved 120
m2 try 2: not a number, again later
m3 try 2: saved 415
m2 try 3: not a number, dead
in the DLQ: m2 [41,5] after 3 tries: not a number
parser repaired, redrive
m2 try 1: saved 41.5
left in the DLQ: 0
```

**What differs between the languages.** The programs catch only the kind of error that they throw themselves. A real loop must catch more, because no message may end it. Python's `except Exception` also catches bugs such as a `KeyError`. Java's `catch (Exception e)` misses an `OutOfMemoryError`. In Go, the error is a normal return value, but a bug such as a bad index causes a *panic*, which ends the program unless you call `recover`. Some messages will still kill the worker, so the counter must live in the broker, not in the worker's memory.

## What goes wrong
- **Nobody looks.** The most common failure. The DLQ fills for months, and customers find the problem first. Alert when it is not empty, and give it an owner.
- **Redrive before the repair.** All messages fail again. First repair, then send back ten messages, then the rest slowly.
- **Redrive repeats work.** A message may have failed after half of its work, for example after the charge but before the email. Handlers need [[idempotency]].
- **The order breaks.** "Address changed" waits in the DLQ while a later change passes. The redrive then brings the old address back. Put a version into each message and ignore older ones.
- **An outage fills it.** If every message fails, the messages are not the problem. Pause the worker with a [[circuit-breaker]].

| The error | Do this |
|---|---|
| Timeout, 503, lock conflict | Try again with growing pauses |
| Invalid format, unknown type | DLQ at once |
| Every message fails | Stop reading, alert |

## One level deeper
**Amazon SQS** counts for you. `maxReceiveCount` sets how often a message may be received before it moves. For standard queues, the message keeps its original age: after 1 day in the work queue, a DLQ with 4 days of storage deletes it after 3. So give the DLQ a longer storage time. FIFO queues reset the age.

**RabbitMQ** uses a dead letter exchange, a routing rule for rejected and expired messages. Quorum queues, the replicated queue type, have a delivery limit of 20 since version 4.0. Without a configured dead letter exchange, the message is **dropped** at the limit. Since 4.3, giving a message back with `nack` and requeue no longer counts, so it can loop for ever. A `reject` or a crash of the worker does count.

**Kafka** has no counter for ordinary consumer groups, because the broker only knows an offset. The client library does the work. Spring Kafka makes 10 attempts without a pause by default, and then only logs the error. You must add the part that writes to a dead letter topic, by default named after the original topic plus `-dlt`.

**The subtle point: a DLQ is a decision about order.** The moment one message steps aside, the ones behind it overtake it. For independent jobs this does not matter. For "deposit, then withdraw" on one account it does. Then park **all** later messages of that account too, until the first is solved. If even this is not allowed, do not use a DLQ. Stop and call a person.

## Check yourself
? What is a poison message?
! A message that fails on every try, because the problem lies in the message or in the code that reads it. More tries cannot help.

? Why not simply delete a message after five failures?
! The data would be gone without a trace. The DLQ keeps the message and its error, so you can repair the cause and process it later.

? A worker moves a message to the DLQ. Should it confirm the original before or after the write to the DLQ?
! After. If it crashes between the two steps, you have one copy too many, which a careful handler can ignore. In the other order, the message is lost.

? The DLQ received 9,000 messages between 14:00 and 14:10, all with "connection refused". What happened, and what do you change?
! A service behind the worker was down, and the tries were used up before it returned. The messages are healthy, so send them back slowly. Then use growing pauses that last longer than a normal outage, and pause the worker when everything fails.
