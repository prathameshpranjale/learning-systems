short: A state machine lists the phases of an object and the allowed moves between them. The state pattern gives each phase its own object, so the same call behaves differently in each phase.
lessons: lld-patterns/6, lld-patterns/8, lld-patterns/14, lld-patterns/9
---
## In plain words
Press the power button of a phone. If the phone is off, it starts. If the screen is dark, the screen lights up. If the screen is on, it goes dark. One button, three results, because the phone is in a different phase each time.

A **state machine** describes such a thing completely. It has a fixed set of *states*, a set of *events*, and a rule for each pair: what happens, and which state comes next. The object is in exactly one state at any time.

The **state pattern** is one way to write it in code. Each state is an object with one method per event. The main object keeps a reference to its current state and passes every event to it.

## Why it exists
Most objects with a life start with flags: `isPaid`, `isShipped`, `isCancelled`. Three flags have 2 × 2 × 2 = 8 combinations. Perhaps four of them make sense. Nothing stops the code from creating the others, for example "cancelled and shipped".

One field `status` removes the impossible combinations. But then every method starts with the same question:

```js
if (status === 'waiting') { /* ... */ }
else if (status === 'ready') { /* ... */ }
```

Five methods and four states give up to 20 branches, spread over the whole class. A new state means a visit to all five methods. If you forget one, the object does something wrong and reports no error. A state machine makes the full list visible, and the pattern puts all rules of one state in one place.

## How it works
Our example is a drinks machine. A can costs 30. The events are `coin`, `press` and `refund`.

```graph
node Waiting 0 0
node Ready 2 0
node Sold out 2 1
Waiting -> Ready: 30 or more paid
Ready -> Waiting: press or refund
Ready -> Sold out: press, last can
```

1. **List states and events.** Write them down before any code.
2. **Fill in the table.** Each pair of state and event needs an answer, also the strange ones.
3. **Send each event to the current state.** The machine itself contains no `if` about the state.
4. **The state does the work and names the next state.** The machine stores it, or the state writes it into the machine.

| State | coin | press | refund |
|---|---|---|---|
| Waiting | add; at 30 go to Ready | "pay more" | give the money back |
| Ready | give the coin back | give can and change; go to Waiting or Sold out | give the money back; go to Waiting |
| Sold out | give the coin back | "sold out" | nothing to give back |

Data that all states need, such as the credit and the stock, belongs to the machine. The states only read and change it. Rules such as "enough money?" are called *guards*: the same event leads to different states, depending on the data.

### Two ways to write it
- **A table of moves.** A map from (state, event) to the next state. It is best when the states differ only in *which* moves are allowed.
- **State objects.** Best when the states really *behave* differently, as here, where a coin is kept in one state and returned in the others.

The class diagram is the same as for the [[strategy-pattern|strategy pattern]]: an object holds an interface and delegates to it. The purpose is different. A strategy is chosen from outside, and strategies do not know each other. A state is replaced from inside, and each state knows which one can follow.

## Worked example
The machine starts with 2 cans and no credit. Follow it with a pencil.

| Event | State before | Answer | Credit | Cans | State after |
|---|---|---|---|---|---|
| coin 20 | Waiting | credit 20 | 20 | 2 | Waiting |
| refund | Waiting | 20 back | 0 | 2 | Waiting |
| coin 50 | Waiting | credit 50 | 50 | 2 | Ready |
| coin 10 | Ready | coin returned | 50 | 2 | Ready |
| press | Ready | can and 20 change | 0 | 1 | Waiting |
| press | Waiting | pay 30 more | 0 | 1 | Waiting |
| coin 30 | Waiting | credit 30 | 30 | 1 | Ready |
| press | Ready | can and 0 change | 0 | 0 | Sold out |

`press` appears three times. In Ready it sells a can, and in Waiting it only asks for more money. The coin that arrives in Ready does not fit either, and it is returned. No event is a surprise, because each pair of state and event has a defined answer.

## In code
The same machine with one can. Each state handles `coin` and `press` in its own way and decides the next state. `refund` is left out to keep the program short.

```python
PRICE = 30

class Machine:
    def __init__(self, cans):
        self.cans, self.credit, self.state = cans, 0, Waiting()

    def send(self, event, *args):       # no "if" about the state in this class
        answer, self.state = getattr(self.state, event)(self, *args)
        print(f"{' '.join([event, *map(str, args)])}: {answer} -> {type(self.state).__name__}")

class Waiting:
    def coin(self, m, value):
        m.credit += value
        return f"credit {m.credit}", Ready() if m.credit >= PRICE else self
    def press(self, m):
        return f"pay {PRICE - m.credit} more", self

class Ready:
    def coin(self, m, value):
        return "coin returned", self
    def press(self, m):
        change, m.credit = m.credit - PRICE, 0
        m.cans -= 1
        return f"can and {change} change", Waiting() if m.cans else SoldOut()

class SoldOut:
    def coin(self, m, value):
        return "coin returned", self
    def press(self, m):
        return "sold out", self

m = Machine(1)
m.send("coin", 20)
m.send("press")
m.send("coin", 20)
m.send("coin", 10)
m.send("press")
m.send("coin", 20)
m.send("press")
```

```java
public class Main {
    static final int PRICE = 30;

    static class Machine {                          // no "if" about the state in this class
        int cans, credit = 0;
        State state = State.Waiting;
        Machine(int cans) { this.cans = cans; }

        void coin(int value) { show("coin " + value, state.coin(this, value)); }
        void press() { show("press", state.press(this)); }
        void show(String event, String answer) {
            System.out.println(event + ": " + answer + " -> " + state);
        }
    }

    enum State {                              // each state exists once and has its own methods
        Waiting {
            String coin(Machine m, int value) {
                m.credit += value;
                if (m.credit >= PRICE) m.state = Ready;
                return "credit " + m.credit;
            }
            String press(Machine m) { return "pay " + (PRICE - m.credit) + " more"; }
        },
        Ready {
            String press(Machine m) {
                int change = m.credit - PRICE;
                m.credit = 0;
                m.state = --m.cans > 0 ? Waiting : SoldOut;
                return "can and " + change + " change";
            }
        },
        SoldOut {
            String press(Machine m) { return "sold out"; }
        };

        String coin(Machine m, int value) { return "coin returned"; }   // the safe default
        abstract String press(Machine m);
    }

    public static void main(String[] args) {
        var m = new Machine(1);
        m.coin(20);
        m.press();
        m.coin(20);
        m.coin(10);
        m.press();
        m.coin(20);
        m.press();
    }
}
```

```cpp
#include <iostream>
#include <string>

constexpr int PRICE = 30;
struct Machine;

struct State {
    virtual ~State() = default;
    virtual std::string name() const = 0;
    virtual std::string coin(Machine&, int) const { return "coin returned"; }  // the safe default
    virtual std::string press(Machine&) const = 0;
};
struct Waiting : State {
    std::string name() const override { return "Waiting"; }
    std::string coin(Machine& m, int value) const override;
    std::string press(Machine& m) const override;
};
struct Ready : State {
    std::string name() const override { return "Ready"; }
    std::string press(Machine& m) const override;
};
struct SoldOut : State {
    std::string name() const override { return "SoldOut"; }
    std::string press(Machine&) const override { return "sold out"; }
};
const Waiting waiting; const Ready ready; const SoldOut sold_out;   // no data, so one of each

struct Machine {                                    // no "if" about the state here
    int cans, credit = 0;
    const State* state = &waiting;
    explicit Machine(int n) : cans(n) {}
    void coin(int v) { show("coin " + std::to_string(v), state->coin(*this, v)); }
    void press() { show("press", state->press(*this)); }
    void show(const std::string& event, const std::string& answer) const {
        std::cout << event << ": " << answer << " -> " << state->name() << "\n";
    }
};
std::string Waiting::coin(Machine& m, int value) const {
    if ((m.credit += value) >= PRICE) m.state = &ready;
    return "credit " + std::to_string(m.credit);
}
std::string Waiting::press(Machine& m) const {
    return "pay " + std::to_string(PRICE - m.credit) + " more";
}
std::string Ready::press(Machine& m) const {
    int change = m.credit - PRICE;
    m.credit = 0;
    m.state = --m.cans > 0 ? static_cast<const State*>(&waiting) : &sold_out;
    return "can and " + std::to_string(change) + " change";
}
int main() {
    Machine m(1);
    m.coin(20); m.press(); m.coin(20); m.coin(10); m.press(); m.coin(20); m.press();
}
```

```go
package main

import "fmt"

const price = 30

type State interface { // each method returns the answer and may replace m.state
	coin(m *Machine, value int) string
	press(m *Machine) string
}
type Machine struct {
	cans, credit int
	state        State // no "if" about it in the methods below
}

func (m *Machine) Coin(value int) { m.show(fmt.Sprint("coin ", value), m.state.coin(m, value)) }
func (m *Machine) Press()         { m.show("press", m.state.press(m)) }
func (m *Machine) show(event, answer string) {
	name := fmt.Sprintf("%T", m.state)[len("main."):] // the type is the name of the state
	fmt.Printf("%s: %s -> %s\n", event, answer, name)
}

type Waiting struct{}
type Ready struct{}
type SoldOut struct{}

func (Waiting) coin(m *Machine, value int) string {
	if m.credit += value; m.credit >= price {
		m.state = Ready{}
	}
	return fmt.Sprint("credit ", m.credit)
}
func (Waiting) press(m *Machine) string { return fmt.Sprintf("pay %d more", price-m.credit) }
func (Ready) coin(*Machine, int) string { return "coin returned" }
func (Ready) press(m *Machine) string {
	change := m.credit - price
	m.credit, m.state = 0, SoldOut{}
	if m.cans--; m.cans > 0 {
		m.state = Waiting{}
	}
	return fmt.Sprintf("can and %d change", change)
}
func (SoldOut) coin(*Machine, int) string { return "coin returned" }
func (SoldOut) press(*Machine) string     { return "sold out" }

func main() {
	m := &Machine{cans: 1, state: Waiting{}}
	m.Coin(20)
	m.Press()
	m.Coin(20)
	m.Coin(10)
	m.Press()
	m.Coin(20)
	m.Press()
}
```

```js
const PRICE = 30;
const returned = () => ['coin returned'];           // no second value: stay in this state

const Waiting = {
  name: 'Waiting',
  coin(m, value) {
    m.credit += value;
    return [`credit ${m.credit}`, m.credit >= PRICE ? Ready : Waiting];
  },
  press: m => [`pay ${PRICE - m.credit} more`],
};
const Ready = {
  name: 'Ready',
  coin: returned,
  press(m) {
    const change = m.credit - PRICE;
    m.credit = 0;
    m.cans--;
    return [`can and ${change} change`, m.cans > 0 ? Waiting : SoldOut];
  },
};
const SoldOut = { name: 'SoldOut', coin: returned, press: () => ['sold out'] };

class Machine {                                     // no "if" about the state in this class
  credit = 0;
  state = Waiting;
  constructor(cans) { this.cans = cans; }
  send(event, ...args) {
    const [answer, next = this.state] = this.state[event](this, ...args);
    this.state = next;
    console.log(`${[event, ...args].join(' ')}: ${answer} -> ${next.name}`);
  }
}

const m = new Machine(1);
m.send('coin', 20);
m.send('press');
m.send('coin', 20);
m.send('coin', 10);
m.send('press');
m.send('coin', 20);
m.send('press');
```

```output
coin 20: credit 20 -> Waiting
press: pay 10 more -> Waiting
coin 20: credit 40 -> Ready
coin 10: coin returned -> Ready
press: can and 10 change -> SoldOut
coin 20: coin returned -> SoldOut
press: sold out -> SoldOut
```

**What differs between the languages.** A Java enum can give each value its own methods, and the compiler reports a state without `press`. C++ does this too. But `coin` has a default answer in both, so there a forgotten `coin` is not reported. Go has no such default here, so the compiler asks for both methods. In Python and JavaScript a missing method fails only when the event arrives, so test every pair. In these two, the state *returns* its follower and the machine stores it. In the other three, the state writes `m.state` itself. No state holds data, so one shared object per state is enough. Python creates a new one each time, which gives the same result.

## What goes wrong
- **Somebody writes the status directly.** `order.status = "PAID"` in a repair script skips all rules. Fix: make the field private and allow changes only through events.
- **Two requests move the same object.** Both read `NEW`, one pays and one cancels, and the last write wins. Fix: put the expected state into the update, as shown below. See [[optimistic-locking]].
- **The state is saved, but the side effect is lost.** The order becomes `PAID`, the process crashes, and the mail is never sent. Fix: store the message in the same transaction, with an [[outbox]].
- **States without an exit.** An order waits in `PAYMENT_PENDING` for ever, because the answer never came. Fix: give every waiting state a time limit that is an event too.

| Choose | When |
|---|---|
| Enum and `if` | Two or three states, one or two methods |
| Table of moves | Many states, simple steps |
| State objects | The behaviour differs in several methods |
| Workflow engine | The process runs for days over several services |

## One level deeper
**In a database**, the state machine is often one careful statement:

```sql
UPDATE orders SET status = 'PAID' WHERE id = 7 AND status = 'NEW';
```

The database locks the row, checks the condition and changes it as one step. If the count of changed rows is 0, another request was faster or the move is not allowed. In a system with several servers, state objects in memory cannot give this guarantee.

**TCP** is a famous state machine. RFC 9293 names 11 states, among them LISTEN, ESTABLISHED and TIME-WAIT. One of them, CLOSED, only means that no connection exists. The command `ss -tan` on Linux shows the state of each [[tcp-connection]]. A [[circuit-breaker]] is a small one with three states.

**Compilers** build state machines too. Rust, C# and Kotlin turn an `async` or `suspend` function into an object that remembers at which waiting point it stopped. See [[async-await]].

**Too many states** are the limit of the flat model. If a machine can also be "door open" or "door closed", 3 states become 6. Two small independent machines are better than one machine with every combination. *Statecharts*, described by David Harel in 1987, add nested and parallel states for this problem.

## Check yourself
? What is the difference between a state machine and the state pattern?
! The state machine is the model: states, events and allowed moves. The state pattern is one way to write it, with one object per state. A table or a `switch` can implement the same model.

? Strategy and state have the same class diagram. How do you tell them apart?
! Ask who changes the inner object. In strategy, somebody outside chooses it, and it usually stays. In state, the events of the object's own life replace it, and the states know their followers.

? An object has the flags `active`, `blocked` and `deleted`. Why is one status field better?
! Three flags allow 8 combinations, and some are nonsense, such as active and deleted. One field with a fixed list of values makes the impossible combinations impossible to store.

? Once a week an order is shipped although it was cancelled. The code checks the status before each step. What do you suspect?
! A race between check and write. Both requests read the old status, and both checks pass. Make the check part of the write, with `WHERE status = ...`, and treat 0 changed rows as "not allowed".
