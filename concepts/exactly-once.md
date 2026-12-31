short: A message can be delivered at most once or at least once. Exactly once cannot be promised for the delivery, but it can be reached for the effect: deliver again when in doubt, and ignore repeats.
lessons: distributed-systems/11, distributed-systems/12, microservices/9, system-design/7
---
## In plain words
You send a letter: "Please transfer 50 euros to Ben." No answer comes. Was the letter lost, or only the reply? If you do nothing, Ben may get no money. If you write again, he may get it twice. No kind of envelope solves this. But you can write "order number 812" on every copy. The bank carries out order 812 once and puts other copies aside.

**Delivery guarantees** say how often a message can arrive. **At most once**: never twice, but it can be lost. **At least once**: never lost, but it can come twice. **Exactly once** means in practice that the message may arrive several times, while its **effect** happens once.

## Why it exists
A consumer takes a message from a [[message-queue]], does some work, and confirms the message with an **ack**, short for acknowledgement. The queue then forgets it or moves on. Work and ack are two separate actions, in two separate systems. A process can die between them.

The sender has the same problem. When a [[timeout]] ends its waiting, the message may be lost, or stored with only the reply missing. Both look the same.

More confirmations do not help. The confirmation can be lost too, and so can the confirmation of the confirmation. In every protocol somebody sends the last message and does not know whether it arrived. So the choice is only: risk a loss, or risk a repeat.

## How it works
```graph
node Queue 0 1 queue
node Consumer 1 1
node Totals 2 0 store
node Seen IDs 2 2 store
Queue -> Consumer: message c2
Consumer -> Totals: 1. add 20 minutes
Consumer -> Seen IDs: 1. save c2
Consumer -> Queue: 2. ack
```

- **At most once:** ack first, then work. A crash in between loses the message.
- **At least once:** work first, then ack. After a crash in between, the queue sends the message again.
- **Effect once:** at least once, plus a consumer with [[idempotency]], so that a repeat changes nothing.

The usual recipe for the third one:

1. The **producer** gives each message a fixed ID. A second attempt uses the same ID.
2. The consumer opens a [[transaction]] in its own database.
3. It inserts the ID into a table with a unique constraint. If the ID exists already, it skips the change, but still sends the ack. In PostgreSQL, `INSERT ... ON CONFLICT DO NOTHING` does this: 0 inserted rows mean "known".
4. It makes its change and commits. The ID and the change are now saved together, or neither of them is.
5. Only then does it send the ack.

## Worked example
A phone company adds up call minutes. Three messages wait: c1 with 30 minutes, c2 with 20, c3 with 10. The right total is 60. The consumer crashes once, while it handles c2, exactly after its first step.

| Order of the steps | State after the crash | After the restart | Total |
|---|---|---|---|
| ack, add | c2 confirmed, not added | c2 never comes again | **40** |
| add, ack | c2 added, not confirmed | c2 comes again, is added again | **80** |
| save ID, add, ack | ID saved, not added | c2 comes again, "known", is skipped | **40** |
| add and save ID together, ack | both saved, not confirmed | c2 comes again, is skipped | **60** |

The third row is the interesting one. This consumer does check for repeats, and still loses a message, because the ID and the effect were not saved in the same step.

How many repeats can one crash cause? Many consumers confirm in groups. If a consumer handles 400 messages per second and confirms every 5 seconds, a crash repeats up to 400 × 5 = **2,000** messages.

## In code
A simulation of the table. `position` belongs to the queue, the other values belong to the consumer's database. The step `add + save id` stands for one database transaction.

```python
MESSAGES = [("c1", 30), ("c2", 20), ("c3", 10)]        # call id, minutes

def run(steps):
    position = 0                    # belongs to the queue: the next message to deliver
    minutes, seen = 0, set()        # belongs to the database of the consumer
    crashed, trace = False, []
    while position < len(MESSAGES):
        call, length = MESSAGES[position]
        trace.append(call)
        new = call not in seen      # stays true if the consumer never saves an ID
        if not new:
            trace.append("(repeat)")
        for number, step in enumerate(steps):
            if step == "ack":
                position += 1
            if "add" in step and new:
                minutes += length
            if "save id" in step:
                seen.add(call)      # "add + save id" is one step: one database commit
            if call == "c2" and number == 0 and not crashed:
                crashed = True      # the process dies after its first step, only once
                trace.append("CRASH")
                break
    print(", ".join(steps))
    print("  deliveries:", *trace)
    print(f"  billed: {minutes} of 60 minutes")

run(["ack", "add"])
run(["add", "ack"])
run(["save id", "add", "ack"])
run(["add + save id", "ack"])
```

```java
import java.util.*;

public class Main {
    record Message(String call, int minutes) {}

    static final List<Message> MESSAGES =
        List.of(new Message("c1", 30), new Message("c2", 20), new Message("c3", 10));

    static void run(String... steps) {
        int position = 0;                     // belongs to the queue: the next message to deliver
        int minutes = 0;                      // these two belong to the consumer's database
        var seen = new HashSet<String>();
        boolean crashed = false;
        var trace = new ArrayList<String>();
        while (position < MESSAGES.size()) {
            var m = MESSAGES.get(position);
            trace.add(m.call());
            boolean isNew = !seen.contains(m.call());  // always true if no ID is ever saved
            if (!isNew) trace.add("(repeat)");
            for (int i = 0; i < steps.length; i++) {
                if (steps[i].equals("ack")) position++;
                if (steps[i].contains("add") && isNew) minutes += m.minutes();
                if (steps[i].contains("save id")) seen.add(m.call());
                // "add + save id" is one step: it stands for one database commit
                if (m.call().equals("c2") && i == 0 && !crashed) {
                    crashed = true;           // the process dies after its first step, only once
                    trace.add("CRASH");
                    break;
                }
            }
        }
        System.out.println(String.join(", ", steps));
        System.out.println("  deliveries: " + String.join(" ", trace));
        System.out.println("  billed: " + minutes + " of 60 minutes");
    }

    public static void main(String[] args) {
        run("ack", "add");
        run("add", "ack");
        run("save id", "add", "ack");
        run("add + save id", "ack");
    }
}
```

```cpp
#include <iostream>
#include <set>
#include <string>
#include <vector>

struct Message { std::string call; int minutes; };
const std::vector<Message> MESSAGES{{"c1", 30}, {"c2", 20}, {"c3", 10}};

void run(const std::vector<std::string>& steps) {
    size_t position = 0;                  // belongs to the queue: the next message to deliver
    int minutes = 0;                      // these two belong to the consumer's database
    std::set<std::string> seen;
    bool crashed = false;
    std::string trace;
    while (position < MESSAGES.size()) {
        const auto& [call, length] = MESSAGES[position];
        trace += " " + call;
        bool is_new = !seen.contains(call);         // always true if no ID is ever saved
        if (!is_new) trace += " (repeat)";
        for (size_t i = 0; i < steps.size(); i++) {
            auto has = [&](const char* word) { return steps[i].find(word) != std::string::npos; };
            if (has("ack")) position++;
            if (has("add") && is_new) minutes += length;
            if (has("save id")) seen.insert(call);  // "add + save id" is one database commit
            if (call == "c2" && i == 0 && !crashed) {
                crashed = true;           // the process dies after its first step, only once
                trace += " CRASH";
                break;
            }
        }
    }
    for (size_t i = 0; i < steps.size(); i++) std::cout << (i ? ", " : "") << steps[i];
    std::cout << "\n  deliveries:" << trace << "\n  billed: " << minutes << " of 60 minutes\n";
}

int main() {
    run({"ack", "add"});
    run({"add", "ack"});
    run({"save id", "add", "ack"});
    run({"add + save id", "ack"});
}
```

```go
package main

import (
	"fmt"
	"strings"
)

type message struct {
	call    string
	minutes int
}

var messages = []message{{"c1", 30}, {"c2", 20}, {"c3", 10}}

func run(steps ...string) {
	position := 0                         // belongs to the queue: the next message to deliver
	minutes, seen := 0, map[string]bool{} // belongs to the database of the consumer
	crashed, trace := false, []string{}
	for position < len(messages) {
		m := messages[position]
		trace = append(trace, m.call)
		isNew := !seen[m.call] // always true if the consumer never saves an ID
		if !isNew {
			trace = append(trace, "(repeat)")
		}
		for i, step := range steps {
			if step == "ack" {
				position++
			}
			if strings.Contains(step, "add") && isNew {
				minutes += m.minutes
			}
			if strings.Contains(step, "save id") {
				seen[m.call] = true // "add + save id" is one step: one database commit
			}
			if m.call == "c2" && i == 0 && !crashed {
				crashed = true // the process dies after its first step, only once
				trace = append(trace, "CRASH")
				break
			}
		}
	}
	fmt.Println(strings.Join(steps, ", "))
	fmt.Println("  deliveries:", strings.Join(trace, " "))
	fmt.Printf("  billed: %d of 60 minutes\n", minutes)
}

func main() {
	run("ack", "add")
	run("add", "ack")
	run("save id", "add", "ack")
	run("add + save id", "ack")
}
```

```js
const MESSAGES = [['c1', 30], ['c2', 20], ['c3', 10]];   // call id, minutes

function run(...steps) {
  let position = 0;                       // belongs to the queue: the next message to deliver
  let minutes = 0;                        // these two belong to the consumer's database
  const seen = new Set();
  let crashed = false;
  const trace = [];
  while (position < MESSAGES.length) {
    const [call, length] = MESSAGES[position];
    trace.push(call);
    const isNew = !seen.has(call);        // always true if the consumer never saves an ID
    if (!isNew) trace.push('(repeat)');
    for (const [i, step] of steps.entries()) {
      if (step === 'ack') position++;
      if (step.includes('add') && isNew) minutes += length;
      if (step.includes('save id')) seen.add(call);   // "add + save id" is one database commit
      if (call === 'c2' && i === 0 && !crashed) {
        crashed = true;                   // the process dies after its first step, only once
        trace.push('CRASH');
        break;
      }
    }
  }
  console.log(steps.join(', '));
  console.log('  deliveries:', ...trace);
  console.log(`  billed: ${minutes} of 60 minutes`);
}

run('ack', 'add');
run('add', 'ack');
run('save id', 'add', 'ack');
run('add + save id', 'ack');
```

```output
ack, add
  deliveries: c1 c2 CRASH c3
  billed: 40 of 60 minutes
add, ack
  deliveries: c1 c2 CRASH c2 c3
  billed: 80 of 60 minutes
save id, add, ack
  deliveries: c1 c2 CRASH c2 (repeat) c3
  billed: 40 of 60 minutes
add + save id, ack
  deliveries: c1 c2 CRASH c2 (repeat) c3
  billed: 60 of 60 minutes
```

**What differs between the languages.** Nothing here protects you by language: a `finally`, a destructor or a `defer` does not run when the process is killed. The client library matters more. The Java client for Kafka confirms in the background every 5 seconds by default (`enable.auto.commit`). If you hand messages to other threads, an offset can be confirmed before the work is done. Turn this off, and confirm after your commit.

## What goes wrong
- **IDs in Redis, effect in PostgreSQL.** A crash between the two brings back row three of the table, or its opposite. Keep the IDs in the same database as the effect.
- **The producer creates a new ID for each attempt.** The consumer then sees two different messages. Create the ID once, together with the business change. The [[outbox]] pattern does this.
- **IDs are deleted too early.** You keep them for one day, but somebody replays messages of last week. Keep them longer than the longest possible replay.
- **First SELECT, then INSERT.** Two consumers get the same message at the same time, both find no ID, and both do the work. Let the unique constraint decide, not an earlier read.
- **The effect leaves your database.** An email or a card payment cannot be part of your transaction. Give the provider a stable key. If it does not support one, choose between a rare loss and a rare repeat.

| Choose | When |
|---|---|
| At most once | A lost value does not matter: live positions, metrics |
| At least once, naturally idempotent | "Set the status to paid", "store version 9" |
| At least once, with saved IDs | The effect adds up: money, counters, stock |

## One level deeper
**What Kafka promises.** Three different things have similar names:

- The **idempotent producer** numbers its batches per partition, so the broker drops repeats that come from lost replies. It is on by default in current versions, unless another setting conflicts with it. It does not recognize a message that your program sends again after a restart.
- **Transactions** write to several partitions and save the consumer's offsets, all together. So "read from Kafka, calculate, write to Kafka" happens once. Readers must set `isolation.level=read_committed`. The default is `read_uncommitted`.
- **Kafka Streams** uses these transactions when `processing.guarantee` is `exactly_once_v2`. The default is `at_least_once`.

All three end at the border of Kafka. A row in your database or an HTTP call is outside. See [[event-log]].

**Store the position with the effect.** Instead of an ID per message, the consumer can save the offset of each partition in the same transaction as its result. After a restart it asks for the messages from this offset on. One row per partition replaces millions of IDs. This works only for messages in a fixed order. Change the offset only if it still has the value that you expect: an old consumer may still be running after its partition has moved to another one, see [[lease-fencing|fencing]].

**What IDs cost.** 500 messages per second for 7 days are 500 × 86,400 × 7 = about 302 million IDs. With about 50 bytes each, this is 15 GB before indexes. So people split the table by day and drop old parts. Amazon SQS FIFO queues remember an ID for only 5 minutes. That covers a quick retry of the sender, not a replay.

**The subtle point.** A good answer does not say "we use exactly once". It names the border: "Inside this database the effect happens once, because the ID and the change share one commit. Outside of it, we rely on the key of the provider."

## Check yourself
? What is the difference between at most once and at least once?
! It is the order of work and ack. Ack first can lose a message and never repeats it. Work first can repeat a message and never loses it.

? Why can no protocol guarantee exactly-once delivery?
! The last message of any protocol can be lost, and its sender does not learn about it. So the sender must choose: stop and risk a loss, or send again and risk a repeat.

? Is "set the balance to 70" safe to repeat? And "subtract 30"?
! The first gives the same result every time, so an immediate repeat does no harm. But a late repeat could overwrite a newer balance, so add a version. The second changes the balance each time and needs a saved ID.

? A consumer saves the ID of each message first, commits, and then updates the totals in a second transaction. Once a month a total is too low. Why?
! The process died between the two transactions. The ID was saved, the total was not. The message came again and was skipped as known. Put both into one transaction.
