short: A way to do one business action across several services without a shared transaction. Each step commits alone. If a later step fails, compensating actions undo the earlier ones.
lessons: microservices/11, distributed-systems/10, microservices/2, microservices/13
---
## In plain words
You plan a workshop. You book a room, then a trainer, then a projector. Each is a separate phone call to a separate company. No projector is free, so the workshop cannot happen. Nobody can press "undo" for all three. You call the trainer and cancel, then you call the room and cancel.

A **saga** is a chain of local transactions in several services. When a step fails for good, the saga runs a **compensating transaction** for each step that already succeeded: a new action that reverses the business effect of the old one.

## Why it exists
In one database this problem has an easy answer: a [[transaction]]. All changes commit together, or none does.

With one database per service, no transaction covers all of them. The classic tool for this is [[two-phase-commit]]: every database promises first, and then all commit. But it holds locks in all services until the slowest one has answered. If the coordinator dies at the wrong moment, the locks stay. And an outside company, such as a card provider, will not take part in it.

Without any plan, a failure in step 3 leaves the results of steps 1 and 2 behind: a booked room for a workshop that does not exist. The saga accepts that the steps commit separately, and adds a planned way back.

## How it works
```seq
Coordinator -> Rooms: reserve
Rooms --> Coordinator: ok
Coordinator -> Trainers: reserve
Trainers --> Coordinator: ok
Coordinator -> Projectors: reserve
Projectors --> Coordinator: refused
note: No way forward. Undo in reverse order
Coordinator -> Trainers: release
Coordinator -> Rooms: release
note: Saga is CANCELLED
```

### Two ways to steer
- **Orchestration:** one coordinator sends the commands and knows the whole path. It is easy to follow and to test. Good for longer flows.
- **Choreography:** there is no coordinator. Each service reacts to the event of the one before, usually through a [[message-queue]]. Good for two or three steps. With more, nobody can say where a case is stuck.

### Rules that make it safe
1. **Save progress first.** The coordinator writes "now doing step 2" to its database before it sends the command. After a crash it reads the row and continues.
2. **Every command has an ID,** such as `w1-do-room`. A lost reply means that the command is sent again. The receiver sees the known ID and returns the old result. This is [[idempotency]].
3. **A compensation may not be refused.** It is repeated until it works. If it still fails after many tries, a person must act.
4. **Order the steps by how hard they are to undo.** First come steps that can be compensated. Then comes the **pivot**, the point of no return. After it come only steps that succeed if you repeat them, such as sending an email.

## Worked example
A saga has no isolation: other work happens between its steps. Here a gift card has a balance of 200. Saga A buys something for 50. In the middle, another purchase B uses 30. Then saga A fails and must give the money back.

| Time | What happens | Balance |
|---|---|---|
| 1 | Start | 200 |
| 2 | Saga A takes 50 | 150 |
| 3 | Purchase B takes 30 | 120 |
| 4 | Saga A fails, compensation runs | ? |

Two ways to write the compensation:

- "Set the balance back to 200." Now the balance is **200**, although B really spent 30. The shop has lost 30.
- "Add 50." The balance is **170** = 200 - 30. Correct.

So a compensation is written as a **difference**, never as "restore the old value". A database rollback may restore the old row, because locks kept B away. A saga has no such lock.

## In code
A simulation with three services in memory. The trainer service always does its work, but its first reply gets lost, so the coordinator must ask again. In a real system, `seen` is a table in each service, and the progress is a row in the coordinator's database. The simulation notes a step only after its answer. A real coordinator also saves the step **before** it sends (rule 1): otherwise a crash in between leaves a booking that nobody undoes.

```python
stock = {"room": 5, "trainer": 2, "projector": 0}
seen = {}                                     # command ID -> result

def send(cmd, service, delta):
    while True:                               # repeat until there is an answer
        first = cmd not in seen
        if first:                             # a known ID changes nothing
            ok = stock[service] + delta >= 0
            if ok:
                stock[service] += delta
            seen[cmd] = "ok" if ok else "refused"
        if service == "trainer" and first:
            print(f"  {cmd}: no reply, send again")
            continue
        print(f"  {cmd}: {seen[cmd]}")
        return seen[cmd] == "ok"

def saga(name):
    print("saga", name)
    done = []
    for service in ["room", "trainer", "projector"]:
        if send(f"{name}-do-{service}", service, -1):
            done.append(service)
            continue
        for s in reversed(done):              # the newest step is undone first
            send(f"{name}-undo-{s}", s, +1)   # a difference, not an old value
        return "CANCELLED"
    return "DONE"

def show(result):
    print(result, *(f"{s}={n}" for s, n in stock.items()))

show(saga("w1"))
stock["projector"] = 1                        # the company buys a projector
show(saga("w2"))
```

```java
import java.util.*;

public class Main {
    static final Map<String, Integer> stock = new LinkedHashMap<>();
    static final Map<String, String> seen = new HashMap<>();        // command ID -> result

    static boolean send(String cmd, String service, int delta) {
        while (true) {                                              // until there is an answer
            boolean first = !seen.containsKey(cmd);
            if (first) {                                            // a known ID changes nothing
                boolean ok = stock.get(service) + delta >= 0;
                if (ok) stock.merge(service, delta, Integer::sum);
                seen.put(cmd, ok ? "ok" : "refused");
            }
            if (service.equals("trainer") && first) {
                System.out.println("  " + cmd + ": no reply, send again");
                continue;
            }
            System.out.println("  " + cmd + ": " + seen.get(cmd));
            return seen.get(cmd).equals("ok");
        }
    }

    static String saga(String name) {
        System.out.println("saga " + name);
        var done = new ArrayDeque<String>();                        // used as a stack
        for (String service : List.of("room", "trainer", "projector")) {
            if (send(name + "-do-" + service, service, -1)) {
                done.push(service);
                continue;
            }
            for (String s : done)                                   // newest step first
                send(name + "-undo-" + s, s, +1);                   // a difference, no old value
            return "CANCELLED";
        }
        return "DONE";
    }

    static void show(String result) {
        var line = new StringJoiner(" ").add(result);
        stock.forEach((s, n) -> line.add(s + "=" + n));
        System.out.println(line);
    }

    public static void main(String[] args) {
        stock.put("room", 5); stock.put("trainer", 2); stock.put("projector", 0);
        show(saga("w1"));
        stock.put("projector", 1);                                  // the company buys a projector
        show(saga("w2"));
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <string>
#include <vector>

const std::vector<std::string> steps = {"room", "trainer", "projector"};
std::map<std::string, int> stock = {{"room", 5}, {"trainer", 2}, {"projector", 0}};
std::map<std::string, std::string> seen;              // command ID -> result

bool send(const std::string& cmd, const std::string& service, int delta) {
    while (true) {                                    // repeat until there is an answer
        bool first = !seen.contains(cmd);
        if (first) {                                  // a known ID changes nothing
            bool ok = stock[service] + delta >= 0;
            if (ok) stock[service] += delta;
            seen[cmd] = ok ? "ok" : "refused";
        }
        if (service == "trainer" && first) {
            std::cout << "  " << cmd << ": no reply, send again\n";
            continue;
        }
        std::cout << "  " << cmd << ": " << seen[cmd] << "\n";
        return seen[cmd] == "ok";
    }
}

std::string saga(const std::string& name) {
    std::cout << "saga " << name << "\n";
    std::vector<std::string> done;
    for (auto& service : steps) {
        if (send(name + "-do-" + service, service, -1)) {
            done.push_back(service);
            continue;
        }
        for (auto s = done.rbegin(); s != done.rend(); ++s)   // the newest step first
            send(name + "-undo-" + *s, *s, +1);               // a difference, not an old value
        return "CANCELLED";
    }
    return "DONE";
}

void show(const std::string& result) {
    std::cout << result;
    for (auto& s : steps) std::cout << " " << s << "=" << stock[s];
    std::cout << "\n";
}

int main() {
    show(saga("w1"));
    stock["projector"] = 1;                           // the company buys a projector
    show(saga("w2"));
}
```

```go
package main

import "fmt"

var steps = []string{"room", "trainer", "projector"}
var stock = map[string]int{"room": 5, "trainer": 2, "projector": 0}
var seen = map[string]string{} // command ID -> result

func send(cmd, service string, delta int) bool {
	for { // repeat until there is an answer
		_, known := seen[cmd]
		if !known { // a known ID changes nothing
			seen[cmd] = "refused"
			if stock[service]+delta >= 0 {
				stock[service] += delta
				seen[cmd] = "ok"
			}
		}
		if service == "trainer" && !known {
			fmt.Printf("  %s: no reply, send again\n", cmd)
			continue
		}
		fmt.Printf("  %s: %s\n", cmd, seen[cmd])
		return seen[cmd] == "ok"
	}
}

func saga(name string) string {
	fmt.Println("saga", name)
	for i, service := range steps {
		if send(name+"-do-"+service, service, -1) {
			continue
		}
		for j := i - 1; j >= 0; j-- { // the newest step is undone first
			send(name+"-undo-"+steps[j], steps[j], +1) // a difference, not an old value
		}
		return "CANCELLED"
	}
	return "DONE"
}

func show(result string) {
	fmt.Print(result)
	for _, s := range steps { // not "range stock": map order is random
		fmt.Printf(" %s=%d", s, stock[s])
	}
	fmt.Println()
}

func main() {
	show(saga("w1"))
	stock["projector"] = 1 // the company buys a projector
	show(saga("w2"))
}
```

```js
const stock = { room: 5, trainer: 2, projector: 0 };
const seen = new Map();                         // command ID -> result

function send(cmd, service, delta) {
  while (true) {                                // repeat until there is an answer
    const first = !seen.has(cmd);
    if (first) {                                // a known ID changes nothing
      const ok = stock[service] + delta >= 0;
      if (ok) stock[service] += delta;
      seen.set(cmd, ok ? 'ok' : 'refused');
    }
    if (service === 'trainer' && first) {
      console.log(`  ${cmd}: no reply, send again`);
      continue;
    }
    console.log(`  ${cmd}: ${seen.get(cmd)}`);
    return seen.get(cmd) === 'ok';
  }
}

function saga(name) {
  console.log('saga', name);
  const done = [];
  for (const service of ['room', 'trainer', 'projector']) {
    if (send(`${name}-do-${service}`, service, -1)) {
      done.push(service);
      continue;
    }
    for (const s of done.reverse()) {           // the newest step is undone first
      send(`${name}-undo-${s}`, s, +1);         // a difference, not an old value
    }
    return 'CANCELLED';
  }
  return 'DONE';
}

const show = result =>
  console.log(result, ...Object.entries(stock).map(([s, n]) => `${s}=${n}`));

show(saga('w1'));
stock.projector = 1;                            // the company buys a projector
show(saga('w2'));
```

```output
saga w1
  w1-do-room: ok
  w1-do-trainer: no reply, send again
  w1-do-trainer: ok
  w1-do-projector: refused
  w1-undo-trainer: no reply, send again
  w1-undo-trainer: ok
  w1-undo-room: ok
CANCELLED room=5 trainer=2 projector=0
saga w2
  w2-do-room: ok
  w2-do-trainer: no reply, send again
  w2-do-trainer: ok
  w2-do-projector: ok
DONE room=4 trainer=1 projector=0
```

**What differs between the languages.** The logic is the same, and so is the trap, only with other keywords. People write the compensation into an error handler: `except` in Python, `catch` in Java, C++ and JavaScript, `defer` in Go. That code never runs when the process dies. A real saga must be able to continue from its saved row, so the state belongs in a database, not on the call stack.

## What goes wrong
- **A timeout is treated as "no".** The payment call gets no answer, so the saga cancels. But the money was taken. After a [[timeout]], the result is unknown: ask for the status, or send the same command ID again.
- **"Release" overtakes "reserve".** A slow reserve arrives after its own compensation and blocks the room for ever. The receiver must remember the release and refuse the late reserve.
- **Others see the middle.** A report counts a booking that is cancelled a second later. Use a visible state such as `PENDING`.
- **The saga stops between two steps.** The coordinator saved its row but crashed before sending. A job must look for open sagas that are too old and continue them.

| Choose | When |
|---|---|
| One database transaction | All data can live in one database. Check this first |
| Two-phase commit | Few databases, all support it, short waits are fine |
| Saga | Different services or companies, or steps that take minutes |

## One level deeper
The word comes from a paper by Garcia-Molina and Salem from 1987. They wanted to split very long transactions inside **one** database, so that locks are free earlier. Microservices use the same idea for a different reason.

**Hold instead of do.** Many business systems have a softer first step. A card can be *authorized* now and *captured* later. A seat can be held for 15 minutes. Compensation is then invisible to the customer: the hold ends, and no refund appears on the bank statement. The hold also has an expiry time, so a dead coordinator does not block it for ever.

**Workflow engines** such as Temporal, Camunda or AWS Step Functions save the progress after each step and can repeat failed steps. Check the default: Temporal repeats a failed activity without a limit on the number of tries, while Step Functions ends the whole run unless you add a `Retry` rule. You still write the compensations.

**The subtle point: the gap between saving and sending.** Rule 1 says "save, then send". In between, a crash is possible, so the coordinator must send again after a restart. With events in place of commands, the state change and the event must be stored in one local transaction. That is the [[outbox]] pattern, and most sagas need it.

In the letters ACID, a saga keeps atomicity in a weak form (all steps, or all undone in the end) and gives up isolation. Compare this with the promises in [[isolation-levels]].

## Check yourself
? What is a compensating transaction?
! A new local transaction that reverses the business effect of an earlier one, for example a refund after a charge. It is not a rollback: both actions stay visible in the history.

? Why are compensations run in reverse order?
! Later steps can depend on earlier ones. Undoing the newest first means that no step loses something that it still needs.

? Where in the chain do you put "send the confirmation email", and why?
! At the end, after the pivot. An email cannot be taken back. Once all steps that can fail have succeeded, sending can simply be repeated until it works.

? A customer was charged, but the booking says "cancelled" and there is no refund. What probably happened?
! The payment call timed out, and the saga treated this as a failure. It did not compensate the payment step, because it believed that it never happened. The step must count as "unknown": ask the payment service for the status by command ID, and then refund if needed.
