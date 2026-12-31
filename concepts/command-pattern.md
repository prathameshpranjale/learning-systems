short: The command pattern turns an action into an object with everything needed to run it. The action can then wait in a queue, be written to a log, be repeated, or be undone.
lessons: lld-patterns/6, lld-patterns/7, lld-patterns/8
---
## In plain words
In a restaurant you do not walk into the kitchen and cook with the chef. The waiter writes your order on a slip of paper. The slip can wait in a line. Any cook can take it. In the evening the slips show what was sold, and one of them can be cancelled.

The **command pattern** does this in code. A normal method call happens and is gone. A command is an object that *describes* the call: what to do, on which object, with which values. It has a method to run it, often called `execute`, and sometimes a second one that takes it back, `undo`.

## Why it exists
A spreadsheet has a button, a menu entry and a keyboard shortcut that all set a cell. With direct calls, each of them contains the same code. That can be solved with one shared method.

Then somebody asks for **undo**. After `sheet.set("A1", 15)` the old value is gone. The call left no trace, so nothing can be taken back. The same problem appears with other wishes:

- Run this action later, or in another thread.
- Run it again after an error.
- Record what the user did, and play it back.

All of them need the same thing: the action must exist as *data* between the moment when it is asked for and the moment when it runs. A method call does not exist as data. An object does.

## How it works
```graph
node Button 0 0 user
node History 1 0
node Command 2 0
node Sheet 3 0
node Done stack 1 1 store
Button -> History: run(command)
History -> Command: execute()
Command -> Sheet: set A1 to 15
History -> Done stack: push
```

Each part has a small job:

1. **The command** knows the action and its values. All commands have the same methods, so the history can treat them alike. This is [[polymorphism]].
2. **The receiver**, here the sheet, does the real work and knows nothing about commands.
3. **The invoker**, here the history, runs commands and keeps them. It does not know what they do.

Undo and redo need two stacks (see [[queue-stack]]):

1. **Run**: execute the command, push it on `done`, and empty `undone`.
2. **Undo**: pop from `done`, call `undo`, push it on `undone`.
3. **Redo**: pop from `undone`, call `execute`, push it on `done`.

Why does a new action empty `undone`? The commands in it were made for an older situation. After a different change, they may no longer fit.

### Two ways to go back
- **Reverse step.** The command keeps the little that it needs for the way back, such as the old value of one cell. It must read that value *when it runs*, not when it is created, because other commands may run in between.
- **Snapshot.** Save the whole state before each step, and restore it. This is the memento pattern. It is simple and hard to get wrong, but it needs more memory.

## Worked example
The history keeps at most 2 commands. The cells start empty. `15 (was 10)` means: the command sets 15 and remembers 10.

| Step | A1 | B1 | done | undone |
|---|---|---|---|---|
| set A1 10 | 10 | empty | A1=10 (was empty) | |
| set A1 15 | 15 | empty | A1=10 (was empty), A1=15 (was 10) | |
| set B1 7 | 15 | 7 | A1=15 (was 10), B1=7 (was empty) | |
| undo | 15 | empty | A1=15 (was 10) | B1=7 |
| undo | 10 | empty | | B1=7, A1=15 |
| undo: nothing to undo | 10 | empty | | B1=7, A1=15 |
| redo | 15 | empty | A1=15 (was 10) | B1=7 |
| set B1 9 | 15 | 9 | A1=15 (was 10), B1=9 (was empty) | |

The newest command is on the right in both stacks. That is why redo takes A1=15 before B1=7. The last step empties `undone`, so B1=7 is lost.

In step 3 the oldest command fell out, so the user can never return to the empty sheet.

**Memory.** A document has 2 MB, and the user makes 1,000 changes. A command needs about 100 bytes.

- Snapshots: 1,000 × 2 MB = 2,000 MB.
- Commands: 1,000 × 100 bytes = 100,000 bytes, or 0.1 MB.
- A mix, with one snapshot per 100 changes: 10 × 2 MB + 0.1 MB = 20.1 MB. To reach any point, load a snapshot and replay at most 99 commands.

## In code
The program runs the table above and then tries one more redo. The command reads the old value inside `execute`. After each step the program prints both cells, and `-` stands for an empty cell.

```python
class SetCell:
    def __init__(self, sheet, cell, value):
        self.sheet, self.cell, self.value, self.old = sheet, cell, value, None

    def execute(self):
        self.old = self.sheet.get(self.cell)      # read it now, not in the constructor
        self.sheet[self.cell] = self.value

    def undo(self):
        if self.old is None:
            del self.sheet[self.cell]             # the cell was empty before
        else:
            self.sheet[self.cell] = self.old

class History:
    def __init__(self, limit):
        self.limit, self.done, self.undone = limit, [], []

    def run(self, command):
        command.execute()
        self.done.append(command)
        self.undone.clear()                       # a new action ends the old future
        if len(self.done) > self.limit:
            self.done.pop(0)

    def undo(self):
        if not self.done:
            return "nothing to undo"
        self.undone.append(self.done.pop())
        self.undone[-1].undo()

    def redo(self):
        if not self.undone:
            return "nothing to redo"
        self.done.append(self.undone.pop())
        self.done[-1].execute()

sheet, history = {}, History(2)

def show(title, message=None):
    print(f"{title}: {message or f'A1={sheet.get("A1", "-")} B1={sheet.get("B1", "-")}'}")

for cell, value in (("A1", 10), ("A1", 15), ("B1", 7)):
    show(f"set {cell} {value}", history.run(SetCell(sheet, cell, value)))
for _ in range(3):
    show("undo", history.undo())
show("redo", history.redo())
show("set B1 9", history.run(SetCell(sheet, "B1", 9)))
show("redo", history.redo())
```

```java
import java.util.*;

public class Main {
    interface Command { void execute(); void undo(); }

    static class SetCell implements Command {
        final Map<String, Integer> sheet; final String cell; final int value;
        Integer old;
        SetCell(Map<String, Integer> s, String c, int v) { sheet = s; cell = c; value = v; }
        public void execute() { old = sheet.put(cell, value); }  // put returns the old value
        public void undo() { if (old == null) sheet.remove(cell); else sheet.put(cell, old); }
    }

    static class History {
        final int limit;
        final Deque<Command> done = new ArrayDeque<>(), undone = new ArrayDeque<>();
        History(int limit) { this.limit = limit; }

        void run(Command c) {
            c.execute();
            done.push(c);
            undone.clear();                                  // a new action ends the old future
            if (done.size() > limit) done.removeLast();      // the oldest
        }
        boolean undo() {
            if (done.isEmpty()) return false;
            undone.push(done.pop()); undone.peek().undo();
            return true;
        }
        boolean redo() {
            if (undone.isEmpty()) return false;
            done.push(undone.pop()); done.peek().execute();
            return true;
        }
    }

    static final Map<String, Integer> sheet = new HashMap<>();
    static final History history = new History(2);

    static void set(String cell, int value) {
        history.run(new SetCell(sheet, cell, value));
        show("set " + cell + " " + value, true);
    }
    static void show(String title, boolean ok) {
        Object a = sheet.containsKey("A1") ? sheet.get("A1") : "-";
        Object b = sheet.containsKey("B1") ? sheet.get("B1") : "-";
        System.out.println(title + ": " + (ok ? "A1=" + a + " B1=" + b : "nothing to " + title));
    }
    public static void main(String[] args) {
        set("A1", 10); set("A1", 15); set("B1", 7);
        for (int i = 0; i < 3; i++) show("undo", history.undo());
        show("redo", history.redo()); set("B1", 9); show("redo", history.redo());
    }
}
```

```cpp
#include <deque>
#include <iostream>
#include <map>
#include <memory>
#include <optional>
#include <string>

using Sheet = std::map<std::string, int>;
struct Command {
    virtual ~Command() = default;
    virtual void execute() = 0;
    virtual void undo() = 0;
};
struct SetCell : Command {
    Sheet& sheet; std::string cell; int value; std::optional<int> old;
    SetCell(Sheet& s, std::string c, int v) : sheet(s), cell(std::move(c)), value(v) {}
    void execute() override {
        auto it = sheet.find(cell);               // read it now, not in the constructor
        old = it == sheet.end() ? std::nullopt : std::optional(it->second);
        sheet[cell] = value;
    }
    void undo() override { if (old) sheet[cell] = *old; else sheet.erase(cell); }
};
class History {
    using Stack = std::deque<std::unique_ptr<Command>>;
    Stack done, undone;
    size_t limit;
    static bool move(Stack& from, Stack& to, void (Command::*act)()) {
        if (from.empty()) return false;
        ((*from.back()).*act)();
        to.push_back(std::move(from.back())); from.pop_back();
        return true;
    }
public:
    explicit History(size_t n) : limit(n) {}
    void run(std::unique_ptr<Command> c) {
        c->execute();
        done.push_back(std::move(c));
        undone.clear();                           // a new action ends the old future
        if (done.size() > limit) done.pop_front();
    }
    bool undo() { return move(done, undone, &Command::undo); }
    bool redo() { return move(undone, done, &Command::execute); }
};
int main() {
    Sheet sheet;
    History history(2);
    auto at = [&](const char* c) { return sheet.count(c) ? std::to_string(sheet[c]) : "-"; };
    auto show = [&](const std::string& title, bool ok) {
        auto cells = "A1=" + at("A1") + " B1=" + at("B1");
        std::cout << title << ": " << (ok ? cells : "nothing to " + title) << "\n";
    };
    auto set = [&](const std::string& cell, int value) {
        history.run(std::make_unique<SetCell>(sheet, cell, value));
        show("set " + cell + " " + std::to_string(value), true);
    };
    set("A1", 10); set("A1", 15); set("B1", 7);
    for (int i = 0; i < 3; ++i) show("undo", history.undo());
    show("redo", history.redo()); set("B1", 9); show("redo", history.redo());
}
```

```go
package main

import (
	"cmp"
	"fmt"
)

type Command interface {
	Execute()
	Undo()
}

type SetCell struct {
	sheet            map[string]string
	cell, value, old string
}

func (c *SetCell) Execute() { // read the old value now, not when the command is created
	c.old = c.sheet[c.cell] // "" if the cell is empty
	c.sheet[c.cell] = c.value
}
func (c *SetCell) Undo() { c.sheet[c.cell] = c.old }

type History struct {
	limit        int
	done, undone []Command
}

func (h *History) Run(c Command) {
	c.Execute()
	h.done, h.undone = append(h.done, c), nil // a new action ends the old future
	if len(h.done) > h.limit {
		h.done = h.done[1:]
	}
}
func (h *History) Undo() bool { return move(&h.done, &h.undone, Command.Undo) }
func (h *History) Redo() bool { return move(&h.undone, &h.done, Command.Execute) }

func move(from, to *[]Command, act func(Command)) bool {
	n := len(*from)
	if n == 0 {
		return false
	}
	c := (*from)[n-1]
	act(c)
	*from, *to = (*from)[:n-1], append(*to, c)
	return true
}

func main() {
	sheet, history := map[string]string{}, &History{limit: 2}
	show := func(title string, ok bool) {
		text := "nothing to " + title
		if ok {
			text = "A1=" + cmp.Or(sheet["A1"], "-") + " B1=" + cmp.Or(sheet["B1"], "-")
		}
		fmt.Println(title+":", text)
	}
	set := func(cell, value string) {
		history.Run(&SetCell{sheet: sheet, cell: cell, value: value})
		show("set "+cell+" "+value, true)
	}
	set("A1", "10")
	set("A1", "15")
	set("B1", "7")
	for range 3 {
		show("undo", history.Undo())
	}
	show("redo", history.Redo())
	set("B1", "9")
	show("redo", history.Redo())
}
```

```js
class SetCell {
  constructor(sheet, cell, value) { Object.assign(this, { sheet, cell, value }); }
  execute() {
    this.old = this.sheet.get(this.cell);         // read it now, not in the constructor
    this.sheet.set(this.cell, this.value);
  }
  undo() {
    if (this.old === undefined) this.sheet.delete(this.cell);
    else this.sheet.set(this.cell, this.old);
  }
}

class History {
  done = []; undone = [];
  constructor(limit) { this.limit = limit; }
  run(command) {
    command.execute();
    this.done.push(command);
    this.undone = [];                             // a new action ends the old future
    if (this.done.length > this.limit) this.done.shift();
  }
  undo() {
    const command = this.done.pop();
    if (!command) return false;
    command.undo();
    this.undone.push(command);
    return true;
  }
  redo() {
    const command = this.undone.pop();
    if (!command) return false;
    command.execute();
    this.done.push(command);
    return true;
  }
}

const sheet = new Map(), history = new History(2);
const at = cell => sheet.get(cell) ?? '-';
const show = (title, ok) =>
  console.log(`${title}: ${ok ? `A1=${at('A1')} B1=${at('B1')}` : `nothing to ${title}`}`);
const set = (cell, value) => {
  history.run(new SetCell(sheet, cell, value));
  show(`set ${cell} ${value}`, true);
};

set('A1', 10); set('A1', 15); set('B1', 7);
for (let i = 0; i < 3; i++) show('undo', history.undo());
show('redo', history.redo());
set('B1', 9);
show('redo', history.redo());
```

```output
set A1 10: A1=10 B1=-
set A1 15: A1=15 B1=-
set B1 7: A1=15 B1=7
undo: A1=15 B1=-
undo: A1=10 B1=-
undo: nothing to undo
redo: A1=15 B1=-
set B1 9: A1=15 B1=9
redo: nothing to redo
```

**What differs between the languages.** "The cell was empty" needs its own mark. Python uses `None`, Java `null`, JavaScript `undefined`, C++ an `optional`. The Go version stores text, so the empty string is the mark. With numbers and 0 as the mark, undo would write a 0 into an empty cell. If you only need to run an action later and never undo it, a plain function or lambda is enough in all five languages.

## What goes wrong
- **The old value is read too early.** The constructor reads it, but the command runs later. Undo then restores a value that was already replaced. Fix: read it in `execute`.
- **A change goes around the history.** One button writes directly into the sheet. The next undo restores a wrong state. Fix: all changes go through commands.
- **The history grows without end.** A program that runs for days keeps every command, and all objects that the commands point to. Fix: set a limit.
- **A command runs twice.** A worker crashes after the action but before it reports success, and the queue delivers the command again. Fix: give it an id and make it safe to repeat. See [[idempotency]].

| Situation | Way back |
|---|---|
| Small change with a clear reverse | Reverse step in the command |
| Reverse step is hard, state is small | Snapshot |
| Mail sent, money paid | No undo. Run a new, opposite action, or wait some seconds before sending |

## One level deeper
**One key press is a bad unit.** Nobody wants to press undo 40 times for one sentence. Editors join small commands. The Emacs Lisp manual describes that typed characters are grouped, with a boundary after every 20th. Vim makes undo a tree: a new change after an undo starts a branch, and the old future is still reachable, for example with `g-`.

**Logs of commands.** Redis can write each changing command to a file, the AOF, and run the file again after a restart. See [[persistence-redis]]. Replay is only safe if the result does not depend on the moment. `EXPIRE key 60` replayed one hour later would give 60 new seconds. So Redis logs the absolute time instead, as `PEXPIREAT`. The rule for your own commands: before you log one, replace "now" and random values with fixed ones.

**Between processes** a command must be plain data: a type name, ids and values, never a pointer to an object. A command says "do this" and has one receiver, which may refuse. An event says "this has happened", and many may listen. Both travel through a [[message-queue]], and mixing them up is a common design error.

**Several users** break the simple stack. If Ana undoes her change, Ben's later changes must stay. Undoing the newest command of the document is then wrong. Each user needs a separate history, and the reverse step must be adjusted to what others did since. See [[operational-transform]].

## Check yourself
? What does a command object contain?
! Everything that is needed to run the action later: the receiver or its id, the values, and a method to execute it. For undo it also keeps the old values.

? Why does a new action clear the redo stack?
! The commands in it belong to a situation that no longer exists. Running them after a different change could give a state that the user never had.

? A user sets a cell, then undoes it, and the cell shows an old value that he never saw there. What do you suspect?
! The command read the old value when it was created, for example when a dialog opened. Another change came before it ran. Read the value inside `execute`. A second possibility is a change that did not go through the history.

? When do you choose snapshots over reverse steps?
! When the state is small, or when the reverse step is hard to write, for example after a filter on a picture that loses information. For large states, combine them: some snapshots and commands in between.

? How do you handle undo for "send mail"?
! You cannot take it back. Wait for some seconds before you really send it, and let undo cancel the waiting command. After that, only a second mail with a correction is possible.
