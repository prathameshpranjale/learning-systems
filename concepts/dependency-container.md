short: A dependency injection container creates the objects of a program, passes each one the objects it needs, and closes them at the end. It can also wrap them, which is how @Transactional works in Spring.
lessons: java/15, lld-patterns/2, java/18
---
## In plain words
A theatre has a stage manager. An actor says only "I need a sword and a horse". The manager finds the sword, gives the same horse to everybody who needs it, prepares everything in the right order, and clears up after the show. The actor never runs through the building to look for things.

A **dependency injection container** is the stage manager of a program. Each class states in its constructor what it needs. The container reads this, creates the objects in the right order, and passes them in. A managed object is called a **bean** in Spring.

## Why it exists
[[dependency-inversion]] says that a class should receive its helpers from outside. So somebody outside must create them. In a small program this is a few lines in `main`:

```java
var config = new Config();
var database = new Database(config);
var users = new Users(database);
```

This is called **manual wiring**, and it is a good solution. With 300 classes, it hurts. The lines must stand in the right order. A new parameter in one constructor changes the wiring code. Every object that opens something must be closed in reverse order. And work that belongs around many methods, such as "open a transaction", would have to be written by hand each time.

A container does this from the information that already stands in the constructors. The general name is **inversion of control** (IoC): your code no longer calls "give me a database". The framework calls your constructor.

## How it works
The needs of all classes form a graph. An arrow means "needs":

```graph
node Signup 0 1
node Users 1 0
node Mailer 1 2
node Database 2 0 store
node Config 3 1
Signup -> Users
Signup -> Mailer
Users -> Database
Database -> Config
Mailer -> Config
```

1. **Register.** The container learns which classes exist. Spring scans packages for `@Component`, `@Service` and similar marks, and reads `@Bean` methods.
2. **Resolve.** To create `Signup`, it looks at the parameters of the constructor. For each one it does the same again: Users, then Database, then Config. The order is a [[topological-sort]] of the graph.
3. **Remember.** By default each object exists once per container (scope **singleton**). Mailer and Database get the same Config.
4. **Check for circles.** If A needs B and B needs A, no order works. The container stops with an error.
5. **Wrap.** It may hand out a **proxy** in place of the object: an object with the same methods that does something before and after the call.
6. **Close.** At the end it closes the objects in the reverse order of creation. Users may still need the database while it shuts down.

The container works mainly at the start. After that, `signup.users` is a normal field, and calling a method costs what it always costs. Only a proxy adds a little.

### What happens behind @Transactional
Spring sees the annotation, and in step 5 it puts a proxy in front of the bean. This is a [[decorator-pattern|decorator]] that is made at run time.

```seq
Controller -> Proxy: transfer()
Proxy -> Database: BEGIN
Proxy -> Service: transfer()
Service -> Database: two UPDATE statements
Service --> Proxy: returns
Proxy -> Database: COMMIT
Proxy --> Controller: returns
```

The class contains no [[transaction]] code. But the magic lives in the proxy and not in your object. Every call that does not pass the proxy has no transaction.

## Worked example
The container is asked for `Signup`. Follow the stack by hand:

| Step | Asked for | In progress | Finished so far |
|---|---|---|---|
| 1 | Signup | Signup | |
| 2 | Users | Signup, Users | |
| 3 | Database | Signup, Users, Database | |
| 4 | Config | Signup, Users, Database, Config | Config |
| 5 | back in Database, Users | Signup | Config, Database, Users |
| 6 | Mailer, needs Config | Signup, Mailer | Config is there already, use it |
| 7 | back in Signup | | Config, Database, Users, Mailer, Signup |

Five objects, five constructor calls. Config was needed twice and created once. Closing runs backwards: Signup, Mailer, Users, Database, Config.

If a class is asked for while it is still in the column "In progress", there is a circle. That is the complete test.

## In code
A small container with these steps: resolve, remember, find circles, close in reverse order. The classes do nothing except state their needs.

```python
import inspect

class Config: pass
class Database:
    def __init__(self, config: Config): self.config = config
class Users:
    def __init__(self, database: Database): self.database = database
class Mailer:
    def __init__(self, config: Config): self.config = config
class Signup:
    def __init__(self, users: Users, mailer: Mailer): self.users, self.mailer = users, mailer
class Egg:
    def __init__(self, hen: Hen): self.hen = hen      # annotations are lazy since Python 3.14
class Hen:
    def __init__(self, egg: Egg): self.egg = egg

class Container:
    def __init__(self):
        self.made = {}                    # class -> its only object, in order of creation
        self.in_progress = []

    def get(self, cls):
        if cls in self.made:
            return self.made[cls]
        if cls in self.in_progress:
            names = [c.__name__ for c in self.in_progress + [cls]]
            raise RuntimeError(" -> ".join(names))
        self.in_progress.append(cls)
        needs = [] if cls.__init__ is object.__init__ else [
            p.annotation for p in inspect.signature(cls).parameters.values()]
        result = cls(*[self.get(need) for need in needs])   # first the needs, then the object
        self.in_progress.pop()
        self.made[cls] = result
        print("create", cls.__name__)
        return result

    def close(self):
        for cls in reversed(self.made):
            print("close", cls.__name__)

box = Container()
signup = box.get(Signup)
same = signup.users.database.config is signup.mailer.config
print("one shared Config:", "yes" if same else "no")
box.close()
try:
    Container().get(Egg)
except RuntimeError as circle:
    print("circle:", circle)
```

```java
import java.util.*;

public class Main {
    record Config() {}
    record Database(Config config) {}
    record Users(Database database) {}
    record Mailer(Config config) {}
    record Signup(Users users, Mailer mailer) {}
    record Egg(Hen hen) {}
    record Hen(Egg egg) {}

    static class Container {
        private final Map<Class<?>, Object> made = new LinkedHashMap<>();   // in order of creation
        private final List<Class<?>> inProgress = new ArrayList<>();

        <T> T get(Class<T> type) throws ReflectiveOperationException {
            if (made.containsKey(type)) return type.cast(made.get(type));
            boolean circle = inProgress.contains(type);
            inProgress.add(type);
            if (circle) throw new IllegalStateException(String.join(" -> ",
                    inProgress.stream().map(Class::getSimpleName).toList()));

            var constructor = type.getDeclaredConstructors()[0];            // reflection
            var needs = new ArrayList<Object>();
            for (Class<?> need : constructor.getParameterTypes()) needs.add(get(need));
            T result = type.cast(constructor.newInstance(needs.toArray()));

            inProgress.removeLast();
            made.put(type, result);
            System.out.println("create " + type.getSimpleName());
            return result;
        }

        void close() {
            for (Class<?> type : new ArrayList<>(made.keySet()).reversed())
                System.out.println("close " + type.getSimpleName());
        }
    }

    public static void main(String[] args) throws ReflectiveOperationException {
        var box = new Container();
        Signup signup = box.get(Signup.class);
        boolean same = signup.users().database().config() == signup.mailer().config();
        System.out.println("one shared Config: " + (same ? "yes" : "no"));
        box.close();
        try {
            new Container().get(Egg.class);
        } catch (IllegalStateException circle) {
            System.out.println("circle: " + circle.getMessage());
        }
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <map>
#include <memory>
#include <stdexcept>
#include <string>
#include <vector>

class Container {
    std::map<std::string, std::shared_ptr<void>> made;
    std::vector<std::string> order, in_progress;
public:
    template <class T> std::shared_ptr<T> get() {
        const std::string name = T::name;
        if (made.contains(name)) return std::static_pointer_cast<T>(made[name]);
        bool circle = std::ranges::find(in_progress, name) != in_progress.end();
        in_progress.push_back(name);
        if (circle) {
            std::string path;
            for (auto& n : in_progress) path += (path.empty() ? "" : " -> ") + n;
            throw std::runtime_error(path);
        }
        auto result = std::make_shared<T>(*this);      // C++20 cannot read constructor parameters,
        in_progress.pop_back();                        // so each class asks for its needs itself
        made[name] = result;
        order.push_back(name);
        std::cout << "create " << name << "\n";
        return result;
    }
    void close() {
        for (auto it = order.rbegin(); it != order.rend(); ++it) {
            std::cout << "close " << *it << "\n";
            made.erase(*it);
        }
        order.clear();
    }
};
using C = Container;
template <class T> using Ptr = std::shared_ptr<T>;

struct Config { static constexpr auto name = "Config"; explicit Config(C&) {} };
struct Database {
    static constexpr auto name = "Database";
    Ptr<Config> config;
    explicit Database(C& c) : config(c.get<Config>()) {}
};
struct Users {
    static constexpr auto name = "Users";
    Ptr<Database> database;
    explicit Users(C& c) : database(c.get<Database>()) {}
};
struct Mailer {
    static constexpr auto name = "Mailer";
    Ptr<Config> config;
    explicit Mailer(C& c) : config(c.get<Config>()) {}
};
struct Signup {
    static constexpr auto name = "Signup";
    Ptr<Users> users;
    Ptr<Mailer> mailer;
    explicit Signup(C& c) : users(c.get<Users>()), mailer(c.get<Mailer>()) {}
};
struct Hen;
struct Egg { static constexpr auto name = "Egg"; Ptr<Hen> hen; explicit Egg(C& c); };
struct Hen { static constexpr auto name = "Hen"; Ptr<Egg> egg; explicit Hen(C& c); };
Egg::Egg(C& c) : hen(c.get<Hen>()) {}
Hen::Hen(C& c) : egg(c.get<Egg>()) {}

int main() {
    Container box;
    auto signup = box.get<Signup>();
    bool same = signup->users->database->config == signup->mailer->config;
    std::cout << "one shared Config: " << (same ? "yes" : "no") << "\n";
    box.close();
    try { Container().get<Egg>(); }
    catch (const std::runtime_error& circle) { std::cout << "circle: " << circle.what() << "\n"; }
}
```

```go
package main

import (
	"fmt"
	"reflect"
	"slices"
	"strings"
)

type Config struct{ url string }
type Database struct{ config *Config }
type Users struct{ database *Database }
type Mailer struct{ config *Config }
type Signup struct {
	users  *Users
	mailer *Mailer
}
type Egg struct{ hen *Hen }
type Hen struct{ egg *Egg }

type Container struct {
	makers     map[reflect.Type]reflect.Value // result type -> function that makes it
	made       map[reflect.Type]reflect.Value
	order      []string
	inProgress []string
}

func NewContainer(makers ...any) *Container {
	c := &Container{makers: map[reflect.Type]reflect.Value{}, made: map[reflect.Type]reflect.Value{}}
	for _, maker := range makers {
		f := reflect.ValueOf(maker)
		c.makers[f.Type().Out(0)] = f
	}
	return c
}

func (c *Container) get(t reflect.Type) reflect.Value {
	if v, ok := c.made[t]; ok {
		return v
	}
	name := t.Elem().Name()
	circle := slices.Contains(c.inProgress, name)
	c.inProgress = append(c.inProgress, name)
	if circle {
		panic(strings.Join(c.inProgress, " -> "))
	}
	maker := c.makers[t]
	var needs []reflect.Value
	for i := range maker.Type().NumIn() { // the parameters say what is needed
		needs = append(needs, c.get(maker.Type().In(i)))
	}
	result := maker.Call(needs)[0]
	c.inProgress = c.inProgress[:len(c.inProgress)-1]
	c.made[t] = result
	c.order = append(c.order, name)
	fmt.Println("create", name)
	return result
}

func Get[T any](c *Container) *T { return c.get(reflect.TypeFor[*T]()).Interface().(*T) }

func (c *Container) Close() {
	for _, name := range slices.Backward(c.order) {
		fmt.Println("close", name)
	}
}

func main() {
	box := NewContainer(
		func() *Config { return &Config{"db.internal"} },
		func(c *Config) *Database { return &Database{c} },
		func(d *Database) *Users { return &Users{d} },
		func(c *Config) *Mailer { return &Mailer{c} },
		func(u *Users, m *Mailer) *Signup { return &Signup{u, m} })
	signup := Get[Signup](box)
	same := "no"
	if signup.users.database.config == signup.mailer.config {
		same = "yes"
	}
	fmt.Println("one shared Config:", same)
	box.Close()

	defer func() { fmt.Println("circle:", recover()) }()
	Get[Egg](NewContainer(func(h *Hen) *Egg { return &Egg{h} }, func(e *Egg) *Hen { return &Hen{e} }))
}
```

```js
// JavaScript keeps no parameter types, so each class lists its needs in a static function.
class Config { static needs = () => []; }
class Database { static needs = () => [Config]; constructor(config) { this.config = config; } }
class Users { static needs = () => [Database]; constructor(database) { this.database = database; } }
class Mailer { static needs = () => [Config]; constructor(config) { this.config = config; } }
class Signup {
  static needs = () => [Users, Mailer];
  constructor(users, mailer) { this.users = users; this.mailer = mailer; }
}
class Egg { static needs = () => [Hen]; constructor(hen) { this.hen = hen; } }
class Hen { static needs = () => [Egg]; constructor(egg) { this.egg = egg; } }

class Container {
  made = new Map();                    // class -> its only object, in order of creation
  inProgress = [];

  get(cls) {
    if (this.made.has(cls)) return this.made.get(cls);
    const circle = this.inProgress.includes(cls);
    this.inProgress.push(cls);
    if (circle) throw new Error(this.inProgress.map(c => c.name).join(' -> '));
    const needs = cls.needs().map(need => this.get(need)); // first the needs, then the object
    const result = new cls(...needs);
    this.inProgress.pop();
    this.made.set(cls, result);
    console.log('create', cls.name);
    return result;
  }
  close() {
    for (const cls of [...this.made.keys()].reverse()) console.log('close', cls.name);
  }
}

const box = new Container();
const signup = box.get(Signup);
const same = signup.users.database.config === signup.mailer.config;
console.log('one shared Config:', same ? 'yes' : 'no');
box.close();
try {
  new Container().get(Egg);
} catch (circle) {
  console.log('circle:', circle.message);
}
```

```output
create Config
create Database
create Users
create Mailer
create Signup
one shared Config: yes
close Signup
close Mailer
close Users
close Database
close Config
circle: Egg -> Hen -> Egg
```

**What differs between the languages.** Java, Python and Go can read the parameter types at run time, which is called **reflection**. C++20 cannot, so the classes there ask the container themselves. That is the weaker **service locator** style: every class now depends on the container. In Go, most teams wire by hand in `main`. In Java web services, a container is the normal case.

## What goes wrong
- **A call inside the object.** `importAll()` calls `this.save()`, and `save` has `@Transactional`. The call does not pass the proxy, so there is no transaction. Move `save` to another bean.
- **State in a singleton.** All request threads share the object. A field `currentUser` mixes the data of two customers, which is a [[race-condition]]. Keep request data in parameters.
- **A short life inside a long life.** A singleton gets a `prototype` bean, meant to be new for each use, but it is injected only once. Inject `ObjectProvider<T>` and call `getObject()` for each use.
- **An object made with `new`.** The container does not know it. It has no injected fields and no proxy, and `@Transactional` on it does nothing.
- **A circle.** With constructors, Spring cannot start. With injected fields it can pass on a half-finished object, but Spring Boot forbids this by default since 2.6. Usually one class does two jobs. Move the shared part into a third class. `@Lazy` only hides the problem.

| Choose | When |
|---|---|
| Wiring by hand in `main` | Up to some dozens of classes, a library, a command-line tool |
| Container with reflection (Spring, Guice) | A large service that also wants transactions, security and configuration |
| Wiring at compile time (Dagger, Micronaut) | Fast start matters, and errors should appear in the build |

## One level deeper
**When does an error show up?** By default Spring creates all singletons at the start. A missing bean therefore stops the deployment, not a request at night. Lazy creation starts faster and gives this safety up.

**Two kinds of proxies.** Spring can use a JDK proxy, which implements the same interfaces, or a generated subclass (CGLIB). Spring Boot uses subclasses by default. A subclass can only change methods that it may override, so `final` and `private` methods run without the extra work, and no error tells you. A `final` method has a second trap. It runs on the proxy object itself, not on your object behind it. Spring normally creates the proxy without calling a constructor, so the injected fields there are `null`.

**The order inside a bean.** Constructor first, then other injected fields, then `@PostConstruct`, and the proxy usually last. So a transaction does not work in `@PostConstruct`, because no proxy stands in front yet.

**Testing.** With constructor injection, a unit test needs no container: `new Signup(fakeUsers, fakeMailer)`. With injected private fields, it needs reflection. A test that starts the full container takes seconds, so use it to check the wiring and the transactions, not the business rules.

**The subtle point.** The container is a tool, and dependency injection is the design. A class with 12 constructor parameters is still a class with too many jobs. The container makes that easy to write and easy to overlook. Good code with a container would also work without it.

## Check yourself
? What is the difference between dependency injection and a container?
! Dependency injection means that an object receives its helpers from outside. You can do it with plain constructors. A container is a tool that does this work for many classes, and also manages their life.

? In which order does a container close its objects, and why?
! In the reverse order of creation. An object was created after the things it needs, so it must be closed before them. The database closes after everything that uses it.

? How does a container find a circle?
! It keeps a list of the classes that are being created. If it is asked for a class that is on this list, the class needs itself through others, and no order can work.

? A method has `@Transactional`, but after an error half of the data is still saved. Name three reasons.
! The method was called from inside the same object, so the proxy was skipped. Or it threw a checked exception, and Spring commits in that case by default. Or the exception was caught inside the method, so the proxy saw success.

? Under load, customers sometimes see the data of others. The code runs in Spring. Where do you look first?
! In fields of singleton beans that change during a request. All threads share the one object. Make all fields `final`, and pass request data as parameters.
