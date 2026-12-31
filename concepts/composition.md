short: Composition builds an object from smaller parts that it holds and calls. It replaces deep inheritance when behaviour varies in several directions or must change at run time.
lessons: lld-patterns/0, lld-patterns/5, lld-patterns/6
---
## In plain words
A camera with a fixed lens is one piece. If you want another lens, you buy another camera. A camera with a lens mount is different. You hold one body and three lenses, and you change them in seconds. A new lens fits the body you already own.

**Inheritance** is the fixed lens: a class *is a* special version of its parent. **Composition** is the mount: an object *has* parts and passes work to them. "Composition over inheritance" is the advice to use parts first, and to inherit only when a class truly is a kind of its parent.

## Why it exists
Inheritance looks like the easy way to reuse code. You write `extends`, and all methods are there. The price comes later.

- **One direction only.** A class tree can split by one question at each level. Real objects vary by several questions at once.
- **Fixed for life.** In Java, C++ and Go an object cannot change its type while the program runs. Python and JavaScript allow it, but it surprises every reader.
- **Tight coupling.** The child depends on how the parent works inside, for example which of its methods calls which other method. If the parent's `addAll` calls `add` inside, that call lands in the child's version of `add`. If the parent changes such a detail, the child can break without any edit. This is the **fragile base class** problem.
- **You inherit everything.** `java.util.Stack` extends `Vector`. So a stack also has `add(index, element)`, and any caller can put an element in the middle.

The book *Design Patterns* from 1994 already said: "Favor object composition over class inheritance." Many of its patterns are ways to do this.

## How it works
Take a logger. A log line passes three decisions. Is it important enough? How is the text written? Where does it go?

```graph
node Your code 0 0 user
node Logger 1 0
node Filter 2 0
node Format 2 1
node Sink 2 2
node Screen 3 1
node Memory 3 2 store
node Both 3 3
Your code -> Logger: log()
Logger -> Filter: 1 keep it?
Logger -> Format: 2 make text
Logger -> Sink: 3 write
Screen --> Sink: implements
Memory --> Sink: implements
Both --> Sink: implements
```

### The steps
1. Find what varies. Here there are three independent questions.
2. Describe each one with a small interface or a function type. This is where [[polymorphism]] comes in: the logger calls the part and does not know which one it is.
3. Give the parts to the object, usually in the constructor.
4. The object **delegates**: its own method calls the methods of its parts and combines the results.

Notice the box `Both`. It is a sink that holds two other sinks. The logger needs no list and no special case, because a part can itself be built from parts. The [[decorator-pattern]] uses the same trick: it wraps one part and adds behaviour.

## Worked example
The team wants 2 filters (all, only warnings), 3 formats (plain, key=value, JSON) and 4 sinks (screen, file, memory, network).

| | With inheritance | With composition |
|---|---|---|
| Classes for all combinations | 2 × 3 × 4 = 24 | 2 + 3 + 4 = 9 parts, 1 logger |
| Add one more format | 2 × 1 × 4 = 8 new classes | 1 new part |
| Total after that | 32 | 10 parts, 1 logger |
| Change the format while running | not possible, new object needed | assign another part |

With inheritance the numbers **multiply**. With composition they **add**. Nobody writes 24 classes, of course. In practice people write six of them, copy code between them, and then a customer asks for the seventh.

## In code
The filter and the format are plain functions. The sink is an object, because it can have state. The program changes two parts while the logger is in use.

```python
class Screen:
    def write(self, text):
        print("screen:", text)

class Memory:
    def __init__(self):
        self.lines = []
    def write(self, text):
        self.lines.append(text)

class Both:                              # a sink made of two sinks
    def __init__(self, a, b):
        self.a, self.b = a, b
    def write(self, text):
        self.a.write(text)
        self.b.write(text)

def at_least(limit):
    return lambda level: level >= limit

def plain(level, msg):
    return f"[{level}] {msg}"

def pairs(level, msg):
    return f"level={level} msg={msg}"

class Logger:                            # has parts, extends nothing
    def __init__(self, keep, fmt, sink):
        self.keep, self.fmt, self.sink = keep, fmt, sink
    def log(self, level, msg):
        if self.keep(level):
            self.sink.write(self.fmt(level, msg))

memory = Memory()
logger = Logger(at_least(2), plain, Screen())
logger.log(1, "started")                 # below the limit
logger.log(2, "disk 91%")
logger.fmt = pairs                       # new behaviour, same object
logger.sink = Both(Screen(), memory)
logger.log(3, "disk full")
print("in memory:", len(memory.lines))
```

```java
import java.util.*;
import java.util.function.*;

public class Main {
    interface Sink { void write(String text); }

    static class Memory implements Sink {
        final List<String> lines = new ArrayList<>();
        public void write(String text) { lines.add(text); }
    }
    record Both(Sink a, Sink b) implements Sink {        // a sink made of two sinks
        public void write(String text) { a.write(text); b.write(text); }
    }

    static class Logger {                                // has parts, extends nothing
        IntPredicate keep;
        BiFunction<Integer, String, String> format;
        Sink sink;
        Logger(IntPredicate keep, BiFunction<Integer, String, String> format, Sink sink) {
            this.keep = keep; this.format = format; this.sink = sink;
        }
        void log(int level, String msg) {
            if (keep.test(level)) sink.write(format.apply(level, msg));
        }
    }

    static String plain(int level, String msg) { return "[" + level + "] " + msg; }
    static String pairs(int level, String msg) { return "level=" + level + " msg=" + msg; }

    public static void main(String[] args) {
        Sink screen = text -> System.out.println("screen: " + text);
        Memory memory = new Memory();
        Logger logger = new Logger(level -> level >= 2, Main::plain, screen);
        logger.log(1, "started");                        // below the limit
        logger.log(2, "disk 91%");
        logger.format = Main::pairs;                     // new behaviour, same object
        logger.sink = new Both(screen, memory);
        logger.log(3, "disk full");
        System.out.println("in memory: " + memory.lines.size());
    }
}
```

```cpp
#include <functional>
#include <iostream>
#include <memory>
#include <string>
#include <utility>
#include <vector>

struct Sink {
    virtual ~Sink() = default;
    virtual void write(const std::string& text) = 0;
};
struct Screen : Sink {
    void write(const std::string& text) override { std::cout << "screen: " << text << "\n"; }
};
struct Memory : Sink {
    std::vector<std::string> lines;
    void write(const std::string& text) override { lines.push_back(text); }
};
struct Both : Sink {                                     // a sink made of two sinks
    std::shared_ptr<Sink> a, b;
    Both(std::shared_ptr<Sink> x, std::shared_ptr<Sink> y) : a(std::move(x)), b(std::move(y)) {}
    void write(const std::string& text) override { a->write(text); b->write(text); }
};

struct Logger {                                          // has parts, extends nothing
    std::function<bool(int)> keep;
    std::function<std::string(int, const std::string&)> format;
    std::shared_ptr<Sink> sink;
    void log(int level, const std::string& msg) {
        if (keep(level)) sink->write(format(level, msg));
    }
};

std::string plain(int level, const std::string& msg) {
    return "[" + std::to_string(level) + "] " + msg;
}
std::string pairs(int level, const std::string& msg) {
    return "level=" + std::to_string(level) + " msg=" + msg;
}

int main() {
    auto screen = std::make_shared<Screen>();
    auto memory = std::make_shared<Memory>();
    Logger logger{[](int level) { return level >= 2; }, plain, screen};
    logger.log(1, "started");                            // below the limit
    logger.log(2, "disk 91%");
    logger.format = pairs;                               // new behaviour, same object
    logger.sink = std::make_shared<Both>(screen, memory);
    logger.log(3, "disk full");
    std::cout << "in memory: " << memory->lines.size() << "\n";
}
```

```go
package main

import "fmt"

type Sink interface{ Write(text string) }

type Screen struct{}
type Memory struct{ lines []string }
type Both struct{ a, b Sink } // a sink made of two sinks

func (Screen) Write(text string)    { fmt.Println("screen:", text) }
func (m *Memory) Write(text string) { m.lines = append(m.lines, text) }
func (s Both) Write(text string) {
	s.a.Write(text)
	s.b.Write(text)
}

type Logger struct { // has parts
	keep   func(level int) bool
	format func(level int, msg string) string
	sink   Sink
}

func (l *Logger) Log(level int, msg string) {
	if l.keep(level) {
		l.sink.Write(l.format(level, msg))
	}
}

func plain(level int, msg string) string { return fmt.Sprintf("[%d] %s", level, msg) }
func pairs(level int, msg string) string { return fmt.Sprintf("level=%d msg=%s", level, msg) }

func main() {
	memory := &Memory{}
	atLeast2 := func(level int) bool { return level >= 2 }
	logger := &Logger{atLeast2, plain, Screen{}}
	logger.Log(1, "started") // below the limit
	logger.Log(2, "disk 91%")
	logger.format = pairs // new behaviour, same object
	logger.sink = Both{Screen{}, memory}
	logger.Log(3, "disk full")
	fmt.Println("in memory:", len(memory.lines))
}
```

```js
const screen = { write: text => console.log('screen:', text) };

class Memory {
  lines = [];
  write(text) { this.lines.push(text); }
}

const both = (a, b) => ({                // a sink made of two sinks
  write(text) { a.write(text); b.write(text); },
});

const atLeast = limit => level => level >= limit;
const plain = (level, msg) => `[${level}] ${msg}`;
const pairs = (level, msg) => `level=${level} msg=${msg}`;

class Logger {                           // has parts, extends nothing
  constructor(keep, format, sink) { Object.assign(this, { keep, format, sink }); }
  log(level, msg) {
    if (this.keep(level)) this.sink.write(this.format(level, msg));
  }
}

const memory = new Memory();
const logger = new Logger(atLeast(2), plain, screen);
logger.log(1, 'started');                // below the limit
logger.log(2, 'disk 91%');
logger.format = pairs;                   // new behaviour, same object
logger.sink = both(screen, memory);
logger.log(3, 'disk full');
console.log('in memory:', memory.lines.length);
```

```output
screen: [2] disk 91%
screen: level=3 msg=disk full
in memory: 1
```

**What differs between the languages.** Go has no class inheritance at all. It has **embedding**: a struct inside a struct, whose methods you can call directly. This is still composition. If a method of the inner struct calls another of its methods, it never lands in the outer struct, so the fragile base class problem does not appear in this form. In C++ you must also decide who owns a part. Here `shared_ptr` is used because `Both` and `main` hold the same `memory` object. With one owner, `unique_ptr` is the better choice.

## What goes wrong
- **Inheritance to save typing.** `class Order extends DatabaseConnection` gives an order a `rollback()` method. Fix: ask "is an order a connection?" If not, make it a field.
- **Parts that know their owner.** The sink reads fields of the logger, and the logger calls the sink. Now neither works alone. Fix: pass the needed values as parameters. See [[coupling]].
- **Too many tiny parts.** A class takes nine parts, and eight of them have only one version. The reader jumps through ten files to follow one call. Fix: make a part only for what varies today, or what a test must replace.
- **A part changed while another thread uses it.** One thread swaps the sink while another one reads it, which is a [[race-condition]]. Fix: set the parts once in the constructor, and build a new object for a new setup.

| Choose | When |
|---|---|
| Composition | Behaviour varies in two or more directions, or changes at run time |
| Inheritance | A true "is a", the child can replace the parent, and the parent was designed for it |
| Interface plus composition | You want one common type for callers, but no shared code |

## One level deeper
**Real loggers have this shape.** In Log4j 2, an appender (where) has a layout (how) and filters (whether). In Python's `logging` module, a handler has a formatter and filters. You combine them in a configuration file and write no class.

**The one thing that is lost.** With inheritance, the parent can call a method that the child has overridden. With plain delegation, `this` inside the part is the part, not the outer object. This is called the *self problem*. If the part needs the outer object, you must pass it as a parameter. It is the reason why delegation is safe, and also why some designs need inheritance. The template method pattern lives from this call back into the child.

**Boilerplate.** If you wrap an interface with 25 methods to change one, you write 24 methods that only forward the call. Kotlin solves this with the `by` keyword, and Go with embedding. In Java, Guava offers ready classes such as `ForwardingList`.

**Inheritance is not wrong.** It works well inside one package, where the same people change parent and child together. If a class was not designed as a parent, close it: `final` in Java and C++. A *very good* answer in an interview therefore names the cost of both sides, and does not call inheritance bad.

A part that can be exchanged is also the core of the [[strategy-pattern]].

## Check yourself
? What does "has a" and "is a" mean?
! "Has a" means that an object holds another object and uses it: a logger has a sink. "Is a" means that an object can be used everywhere its parent type is expected: a memory sink is a sink.

? You have 3 shapes, 4 colours and 2 border styles. How many classes do you need with inheritance only, and how many parts with composition?
! Inheritance needs 3 × 4 × 2 = 24 classes for all combinations. Composition needs 3 + 4 + 2 = 9 parts. In practice colour is probably only a value, so even fewer.

? After an update of a library, your subclass counts every item twice. You changed nothing. What happened?
! The parent method that adds many items probably now calls the method that adds one. You override both, so each item is counted in both places. Hold the library object as a field and count in your own wrapper, which uses only its public methods.

? When would you still choose inheritance?
! When the child is truly a kind of the parent, keeps all its promises, and the parent was designed for subclasses. A typical case is a framework class with a few documented methods to override.
